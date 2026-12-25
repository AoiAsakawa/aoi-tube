package srt

import (
	"bytes"
	"context"
	"fmt"
	"io"
	"os/exec"
	"sync"
	"testing"
	"time"

	"github.com/aoiasakawa/aoitube/core/ingest"
	"github.com/aoiasakawa/aoitube/models"
	gosrt "github.com/datarhei/gosrt"
)

func TestParseAndMatchStreamID(t *testing.T) {
	cases := []struct {
		raw      string
		expected string
		wantOK   bool
	}{
		{"live", "live", true},
		{"my_stream-1", "my_stream-1", true},
		{"#!::r=live,m=publish", "live", true},
		{"#!::r=live/my_stream,m=publish", "my_stream", true},
		{"#!::r=live/live,m=publish", "live", true},
		{"#!::r=live,m=request", "live", false},
		{"#!::r=other,m=publish", "live", false},
		{"wrong", "live", false},
		{"", "live", false},
	}

	for _, tc := range cases {
		if got := matchStreamID(tc.raw, tc.expected); got != tc.wantOK {
			t.Errorf("matchStreamID(%q, %q) = %v, want %v", tc.raw, tc.expected, got, tc.wantOK)
		}
	}
}

func TestEncryptedSRTEndToEnd(t *testing.T) {
	ffmpegPath, err := exec.LookPath("ffmpeg")
	if err != nil {
		t.Skip("ffmpeg not installed")
	}

	ingest.ResetForTest()
	defer ingest.ResetForTest()

	passphrase := "AoiTubeTestPassphraseAES256Key01"
	var mu sync.Mutex
	var gotFLV bytes.Buffer
	var gotMeta *models.Broadcaster
	doneRead := make(chan struct{})

	cfg := ServerConfig{
		Addr:       "127.0.0.1:0",
		Passphrase: passphrase,
		StreamID:   "studio",
		LatencyMS:  200,
		FFmpegPath: ffmpegPath,
		OnMeta: func(b models.Broadcaster) {
			mu.Lock()
			cp := b
			gotMeta = &cp
			mu.Unlock()
		},
		OnConnect: func(gen uint64, r *io.PipeReader) {
			go func() {
				defer close(doneRead)
				defer ingest.Release(gen)
				buf := make([]byte, 8192)
				for {
					n, err := r.Read(buf)
					if n > 0 {
						mu.Lock()
						gotFLV.Write(buf[:n])
						mu.Unlock()
					}
					if err != nil {
						return
					}
				}
			}()
		},
	}

	ln, err := Listen(cfg)
	if err != nil {
		t.Fatalf("Listen failed: %v", err)
	}
	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()

	var srvWG sync.WaitGroup
	srvWG.Add(1)
	go func() {
		defer srvWG.Done()
		Serve(ctx, ln, cfg)
	}()

	addr := ln.Addr().String()

	// 1. Plaintext (unencrypted) caller must be rejected.
	plainCfg := gosrt.DefaultConfig()
	plainCfg.StreamId = "studio"
	plainCfg.ConnectionTimeout = 2 * time.Second
	if c, err := gosrt.Dial("srt", addr, plainCfg); err == nil {
		_ = c.Close()
		t.Fatal("expected unencrypted SRT caller to be rejected")
	}

	// 2. Wrong passphrase must be rejected.
	badPassCfg := gosrt.DefaultConfig()
	badPassCfg.StreamId = "studio"
	badPassCfg.Passphrase = "WrongPassphrase1234567890"
	badPassCfg.PBKeylen = 32
	badPassCfg.ConnectionTimeout = 2 * time.Second
	if c, err := gosrt.Dial("srt", addr, badPassCfg); err == nil {
		_ = c.Close()
		t.Fatal("expected wrong passphrase SRT caller to be rejected")
	}

	// 3. Wrong streamid must be rejected.
	badIDCfg := gosrt.DefaultConfig()
	badIDCfg.StreamId = "wrongid"
	badIDCfg.Passphrase = passphrase
	badIDCfg.PBKeylen = 32
	badIDCfg.ConnectionTimeout = 2 * time.Second
	if c, err := gosrt.Dial("srt", addr, badIDCfg); err == nil {
		_ = c.Close()
		t.Fatal("expected wrong streamid SRT caller to be rejected")
	}

	// 4. Valid encrypted AES-256 H.264+AAC push via FFmpeg.
	srtURL := fmt.Sprintf("srt://%s?mode=caller&latency=200000&pbkeylen=32&passphrase=%s&streamid=studio", addr, passphrase)
	pushCtx, pushCancel := context.WithTimeout(context.Background(), 15*time.Second)
	defer pushCancel()

	cmd := exec.CommandContext(pushCtx, ffmpegPath,
		"-hide_banner", "-loglevel", "error",
		"-re",
		"-f", "lavfi", "-i", "testsrc2=size=640x360:rate=30:duration=2",
		"-f", "lavfi", "-i", "sine=frequency=440:sample_rate=48000:duration=2",
		"-c:v", "libx264", "-preset", "ultrafast", "-tune", "zerolatency", "-pix_fmt", "yuv420p", "-g", "30",
		"-c:a", "aac", "-b:a", "96k",
		"-f", "mpegts",
		srtURL,
	)
	if out, err := cmd.CombinedOutput(); err != nil {
		t.Fatalf("ffmpeg SRT push failed: %v\n%s", err, string(out))
	}

	select {
	case <-doneRead:
	case <-time.After(10 * time.Second):
		t.Fatal("timed out waiting for SRT stream to close and release")
	}

	cancel()
	srvWG.Wait()

	mu.Lock()
	defer mu.Unlock()
	if gotFLV.Len() < 1024 || !bytes.HasPrefix(gotFLV.Bytes(), []byte("FLV")) {
		t.Fatalf("expected valid FLV output from SRT remux, got %d bytes", gotFLV.Len())
	}
	if gotMeta == nil {
		t.Fatal("expected onMetaData broadcaster info to be populated")
	}
	if gotMeta.StreamDetails.Width != 640 || gotMeta.StreamDetails.Height != 360 {
		t.Fatalf("unexpected broadcaster dimensions: %dx%d", gotMeta.StreamDetails.Width, gotMeta.StreamDetails.Height)
	}
	if ingest.ActiveGeneration() != 0 {
		t.Fatalf("expected ingest slot released after disconnect, got gen=%d", ingest.ActiveGeneration())
	}
}
