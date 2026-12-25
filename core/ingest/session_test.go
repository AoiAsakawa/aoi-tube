package ingest

import (
	"sync"
	"sync/atomic"
	"testing"
)

func TestSessionMutualExclusionAndStaleGuards(t *testing.T) {
	ResetForTest()
	defer ResetForTest()

	var disc1 atomic.Int32
	gen1, ok := TryAcquire("rtmp", func() { disc1.Add(1) })
	if !ok || gen1 == 0 {
		t.Fatalf("expected acquire to succeed, got gen=%d ok=%v", gen1, ok)
	}
	if got := ActiveProtocol(); got != "rtmp" {
		t.Fatalf("expected protocol rtmp, got %q", got)
	}

	// Second concurrent acquire must fail.
	if _, ok2 := TryAcquire("srt", func() {}); ok2 {
		t.Fatal("expected second acquire to be rejected while active")
	}

	// Stale generation Disconnect/Release must be no-ops.
	Disconnect(gen1 + 99)
	Release(gen1 + 99)
	if disc1.Load() != 0 || ActiveGeneration() != gen1 {
		t.Fatal("stale generation affected active session")
	}

	// Disconnect runs once.
	Disconnect(gen1)
	Disconnect(gen1)
	if disc1.Load() != 1 {
		t.Fatalf("expected disconnect called once, got %d", disc1.Load())
	}

	// Still locked until Release(gen1) completes.
	if _, ok2 := TryAcquire("srt", func() {}); ok2 {
		t.Fatal("expected slot to remain held until Release")
	}

	Release(gen1)
	if ActiveGeneration() != 0 || ActiveProtocol() != "" {
		t.Fatal("expected idle state after Release")
	}

	// Next session acquires a higher generation token.
	var disc2 atomic.Int32
	gen2, ok := TryAcquire("srt", func() { disc2.Add(1) })
	if !ok || gen2 <= gen1 {
		t.Fatalf("expected gen2 > gen1, got gen1=%d gen2=%d ok=%v", gen1, gen2, ok)
	}

	// Late release of gen1 must NOT release gen2.
	Release(gen1)
	if ActiveGeneration() != gen2 {
		t.Fatal("late release of gen1 cleared gen2")
	}

	DisconnectActive()
	if disc2.Load() != 1 {
		t.Fatalf("expected DisconnectActive to call gen2 disconnect once, got %d", disc2.Load())
	}
	Release(gen2)
}

func TestSessionConcurrentAcquire(t *testing.T) {
	ResetForTest()
	defer ResetForTest()

	var won atomic.Int32
	var wg sync.WaitGroup
	for i := 0; i < 32; i++ {
		wg.Add(1)
		go func(i int) {
			defer wg.Done()
			proto := "rtmp"
			if i%2 == 0 {
				proto = "srt"
			}
			if _, ok := TryAcquire(proto, func() {}); ok {
				won.Add(1)
			}
		}(i)
	}
	wg.Wait()
	if won.Load() != 1 {
		t.Fatalf("expected exactly 1 winner, got %d", won.Load())
	}
}
