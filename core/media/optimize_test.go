package media

import (
	"image"
	"image/color"
	"image/png"
	"os"
	"os/exec"
	"path/filepath"
	"testing"
)

func TestOptimizeAndResolvePublicImage(t *testing.T) {
	ffmpegPath, err := exec.LookPath("ffmpeg")
	if err != nil {
		t.Skip("ffmpeg not installed")
	}

	tmpDir := t.TempDir()
	origOverride := derivedDirOverride
	derivedDirOverride = filepath.Join(tmpDir, "derived")
	t.Cleanup(func() {
		derivedDirOverride = origOverride
		ClearAsset("offline")
		ClearAsset("notification")
	})

	// Create a synthetic 1600x900 PNG.
	src := filepath.Join(tmpDir, "offline-media.png")
	img := image.NewRGBA(image.Rect(0, 0, 1600, 900))
	for y := 0; y < 900; y++ {
		for x := 0; x < 1600; x++ {
			img.Set(x, y, color.RGBA{R: uint8(x % 256), G: uint8(y % 256), B: 180, A: 255})
		}
	}
	f, err := os.Create(src)
	if err != nil {
		t.Fatal(err)
	}
	if err := png.Encode(f, img); err != nil {
		t.Fatal(err)
	}
	_ = f.Close()

	// Notification thumbnail must produce 1200x630 JPEG.
	nMeta, err := OptimizePublicImage(ffmpegPath, src, "notification")
	if err != nil {
		t.Fatalf("optimize notification: %v", err)
	}
	if nMeta.ContentType != "image/jpeg" || nMeta.Width != 1200 || nMeta.Height != 630 {
		t.Fatalf("unexpected notification meta: %+v", nMeta)
	}

	if SupportsLibWebP(ffmpegPath) {
		oMeta, err := OptimizePublicImage(ffmpegPath, src, "offline")
		if err != nil {
			t.Fatalf("optimize offline: %v", err)
		}
		if oMeta.ContentType != "image/webp" || oMeta.Width != 1280 || oMeta.Height != 720 {
			t.Fatalf("unexpected offline meta: %+v", oMeta)
		}
		if _, ok := ResolvePublicFile(oMeta.Filename); !ok {
			t.Fatalf("ResolvePublicFile rejected valid filename %q", oMeta.Filename)
		}
	}

	// Traversal & invalid names must always fail.
	for _, bad := range []string{"../owncast.db", "offline-../../../etc/passwd.webp", "thumbnail.jpg", "offline-badhash.webp"} {
		if _, ok := ResolvePublicFile(bad); ok {
			t.Fatalf("ResolvePublicFile allowed bad filename %q", bad)
		}
	}
}
