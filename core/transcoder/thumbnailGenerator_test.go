package transcoder

import (
	"context"
	"os"
	"path/filepath"
	"runtime"
	"testing"
	"time"
)

func TestSelectThumbnailInputsLimitsToTwoNewest(t *testing.T) {
	dir := t.TempDir()
	base := time.Now().Add(-10 * time.Minute)
	names := []string{"seg-1.ts", "seg-2.ts", "seg-3.ts", "seg-4.ts", "offline.ts", "init-0.mp4"}
	for i, n := range names {
		p := filepath.Join(dir, n)
		if err := os.WriteFile(p, []byte("data"), 0o600); err != nil {
			t.Fatal(err)
		}
		mt := base.Add(time.Duration(i) * time.Second)
		_ = os.Chtimes(p, mt, mt)
	}

	got, err := selectThumbnailInputs(dir, 0)
	if err != nil {
		t.Fatalf("selectThumbnailInputs: %v", err)
	}
	if len(got) != 2 {
		t.Fatalf("got %d segments %v, want 2", len(got), got)
	}
	if filepath.Base(got[0]) != "seg-3.ts" || filepath.Base(got[1]) != "seg-4.ts" {
		t.Fatalf("got %v, want [seg-3.ts seg-4.ts]", got)
	}
}

func TestThumbnailGeneratorStopsCleanlyNoLeak(t *testing.T) {
	before := runtime.NumGoroutine()
	dir := t.TempDir()
	for i := 0; i < 20; i++ {
		StartThumbnailGenerator(dir, 0)
		StopThumbnailGenerator()
	}
	time.Sleep(50 * time.Millisecond)
	after := runtime.NumGoroutine()
	if after > before+2 {
		t.Fatalf("goroutine leak detected: before=%d after=%d", before, after)
	}

	// Ensure runThumbnailLoop honors immediate cancellation.
	ctx, cancel := context.WithCancel(context.Background())
	cancel()
	thumbWG.Add(1)
	called := false
	runThumbnailLoop(ctx, dir, 0, func(context.Context, string, int) error {
		called = true
		return nil
	})
	if called {
		t.Fatal("callback ran after context cancellation")
	}
}
