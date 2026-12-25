package transcoder

import (
	"fmt"
	"net/http"
	"net/http/httptest"
	"os/exec"
	"regexp"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/aoiasakawa/aoitube/models"
)

func TestLLHLSPartTargetStableAt490ms(t *testing.T) {
	if _, err := exec.LookPath("ffmpeg"); err != nil {
		t.Skip("ffmpeg not available")
	}

	rates := []struct {
		name string
		fps  string
		gop  string
	}{
		{"60fps", "60", "60"},
		{"59.94fps", "60000/1001", "60"},
		{"30fps", "30", "30"},
		{"29.97fps", "30000/1001", "30"},
	}

	partTargetRe := regexp.MustCompile(`PART-TARGET=([0-9.]+)`)
	for _, tc := range rates {
		t.Run(tc.name, func(t *testing.T) {
			variants := []models.StreamOutputVariant{{IsVideoPassthrough: true}}
			mgr, err := NewLLHLSMuxerManager(variants, 2, 490)
			if err != nil {
				t.Fatalf("NewLLHLSMuxerManager: %v", err)
			}
			mgr.Start()
			defer mgr.Stop()

			port := mgr.Ports()[0]
			args := []string{
				"-hide_banner", "-loglevel", "error", "-nostdin",
				"-f", "lavfi", "-i", fmt.Sprintf("testsrc=size=320x180:rate=%s:duration=8", tc.fps),
				"-f", "lavfi", "-i", "anullsrc=r=48000:cl=stereo",
				"-t", "8",
				"-c:v", "libx264", "-preset", "ultrafast", "-tune", "zerolatency",
				"-pix_fmt", "yuv420p", "-bf", "0", "-g", tc.gop, "-keyint_min", tc.gop, "-sc_threshold", "0",
				"-c:a", "aac", "-b:a", "64k",
				"-flush_packets", "1", "-f", "mpegts", fmt.Sprintf("tcp://127.0.0.1:%d", port),
			}
			cmd := exec.Command("ffmpeg", args...)
			var stderr strings.Builder
			cmd.Stderr = &stderr
			if err := cmd.Start(); err != nil {
				t.Fatalf("ffmpeg start: %v", err)
			}

			var (
				seen       = map[string]bool{}
				mu         sync.Mutex
				stopPoll   = make(chan struct{})
				pollDone   = make(chan struct{})
				videoPath  string
			)
			go func() {
				defer close(pollDone)
				tick := time.NewTicker(40 * time.Millisecond)
				defer tick.Stop()
				for {
					select {
					case <-stopPoll:
						return
					case <-tick.C:
						if videoPath == "" {
							rec := httptest.NewRecorder()
							mgr.Serve(rec, httptest.NewRequest(http.MethodGet, "/hls/stream.m3u8", nil), "stream.m3u8")
							if rec.Code == http.StatusOK {
								for _, l := range strings.Split(rec.Body.String(), "\n") {
									l = strings.TrimSpace(l)
									if strings.HasSuffix(l, ".m3u8") && !strings.HasPrefix(l, "#") {
										videoPath = l
										break
									}
								}
							}
						}
						if videoPath != "" {
							rec := httptest.NewRecorder()
							mgr.Serve(rec, httptest.NewRequest(http.MethodGet, "/hls/"+videoPath, nil), videoPath)
							if rec.Code == http.StatusOK {
								if m := partTargetRe.FindStringSubmatch(rec.Body.String()); len(m) == 2 {
									mu.Lock()
									seen[m[1]] = true
									mu.Unlock()
								}
							}
						}
					}
				}
			}()

			if err := cmd.Wait(); err != nil {
				close(stopPoll)
				<-pollDone
				t.Fatalf("ffmpeg failed: %v stderr=%s", err, stderr.String())
			}
			// Give the muxer a moment to publish its final segment/part playlist.
			time.Sleep(250 * time.Millisecond)
			close(stopPoll)
			<-pollDone
			if videoPath != "" {
				rec := httptest.NewRecorder()
				mgr.Serve(rec, httptest.NewRequest(http.MethodGet, "/hls/"+videoPath, nil), videoPath)
				if rec.Code == http.StatusOK {
					if m := partTargetRe.FindStringSubmatch(rec.Body.String()); len(m) == 2 {
						mu.Lock()
						seen[m[1]] = true
						mu.Unlock()
					}
				}
			}

			mu.Lock()
			vals := make([]string, 0, len(seen))
			for k := range seen {
				vals = append(vals, k)
			}
			mu.Unlock()

			if len(vals) == 0 {
				t.Fatalf("no PART-TARGET observed for %s", tc.name)
			}
			t.Logf("%s PART-TARGET values observed: %v", tc.name, vals)
			if len(vals) > 1 {
				t.Errorf("%s PART-TARGET changed during broadcast: %v", tc.name, vals)
			}
		})
	}
}

func TestSanitizeHLSQuery(t *testing.T) {
	cases := []struct {
		name string
		raw  string
		want string
	}{
		{"empty", "", ""},
		{"strips cachebust keeps token and hls", "accessToken=abc123&cachebust=deadbeef&_HLS_msn=42&_HLS_part=3&_HLS_skip=YES&foo=bar", "_HLS_msn=42&_HLS_part=3&_HLS_skip=YES&accessToken=abc123"},
		{"strips only cachebust", "cachebust=12345678&_=999", ""},
		{"keeps duplicate first value", "accessToken=first&accessToken=second&t=123", "accessToken=first"},
		{"handles empty token", "accessToken=&_HLS_msn=7", "_HLS_msn=7"},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			if got := sanitizeHLSQuery(tc.raw); got != tc.want {
				t.Fatalf("sanitizeHLSQuery(%q) = %q, want %q", tc.raw, got, tc.want)
			}
		})
	}
}
