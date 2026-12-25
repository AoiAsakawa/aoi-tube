package transcoder

import (
	"strings"
	"testing"

	"github.com/aoiasakawa/aoitube/config"
)

func TestDiskMirrorOutput(t *testing.T) {
	origPort := config.InternalHLSListenerPort
	t.Cleanup(func() { config.InternalHLSListenerPort = origPort })

	transcoder := &LLHLSTranscoder{Transcoder: new(Transcoder)}
	transcoder.segmentIdentifier = "abc"
	transcoder.startNumber = 1794810000

	config.InternalHLSListenerPort = ""
	if out := transcoder.diskMirrorOutput(); out != "" {
		t.Errorf("without a file-writer listener the mirror should be off, got %q", out)
	}

	config.InternalHLSListenerPort = "8123"
	out := transcoder.diskMirrorOutput()

	for _, want := range []string{
		"-c copy",
		"-f hls",
		"-start_number 1794810000",
		"-hls_segment_filename http://127.0.0.1:8123/0/stream-abc-%d.ts",
		"-method PUT http://127.0.0.1:8123/0/stream.m3u8",
	} {
		if !strings.Contains(out, want) {
			t.Errorf("disk mirror output lacks %q:\n%s", want, out)
		}
	}

	// The file-writer listener answers anything but PUT with 400. append_list
	// makes ffmpeg GET the playlist when it starts, which only ever produced an
	// error in the log.
	if strings.Contains(out, "append_list") {
		t.Errorf("disk mirror output uses append_list, which issues a GET the listener rejects:\n%s", out)
	}
}

func TestLLHLSMpegtsSteppedScalingAndThreads(t *testing.T) {
	tr := &LLHLSTranscoder{Transcoder: new(Transcoder)}
	tr.ffmpegPath = "/usr/bin/ffmpeg"
	tr.codec = &Libx264Codec{}
	tr.variants = []HLSVariant{
		{index: 0, isVideoPassthrough: true},
		{index: 1, videoSize: VideoSize{Width: 640, Height: 360}, videoBitrate: 700, cpuUsageLevel: 2},
		{index: 2, videoSize: VideoSize{Width: 1280, Height: 720}, videoBitrate: 2500, cpuUsageLevel: 2},
	}

	cmd := tr.getLLHLSMpegtsString([]int{10001, 10002, 10003})
	for _, want := range []string{
		"-threads 2",
		"-filter_threads 1",
		"-filter_complex_threads 1",
		`[0:v]scale=1280:720:flags=fast_bilinear,split=2[v2][s2];[s2]scale=640:360:flags=fast_bilinear[v1]`,
		"-map [v1] -map 0:a:0?",
		"-map [v2] -map 0:a:0?",
		"-preset ultrafast",
		"-preset superfast",
		"-threads:v 1",
		"-threads:v 2",
		"-bf 0",
		"-force_key_frames source",
	} {
		if !strings.Contains(cmd, want) {
			t.Errorf("command missing %q:\n%s", want, cmd)
		}
	}
}
