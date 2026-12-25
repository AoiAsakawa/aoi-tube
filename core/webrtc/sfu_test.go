package webrtc

import (
	"fmt"
	"runtime"
	"sync"
	"sync/atomic"
	"testing"
	"time"

	"github.com/pion/webrtc/v4"
)

type fakeEncoder struct {
	stopOnce sync.Once
	done     chan struct{}
	stops    *atomic.Int32
}

func (f *fakeEncoder) Stop() {
	f.stopOnce.Do(func() {
		if f.stops != nil {
			f.stops.Add(1)
		}
		close(f.done)
	})
}

func (f *fakeEncoder) Done() <-chan struct{} {
	return f.done
}

func newTestSFU(idleGrace, pendingTTL time.Duration) (*SFU, *atomic.Int32, *atomic.Int32) {
	s := newSFU()
	s.enabled = true
	s.idleGrace = idleGrace
	s.pendingTTL = pendingTTL
	s.disconnectGrace = 20 * time.Millisecond
	starts := &atomic.Int32{}
	stops := &atomic.Int32{}
	s.encoderFactory = func(uint64, *GOPCache, string, *rtpRelay, *rtpRelay) (activeEncoder, error) {
		starts.Add(1)
		return &fakeEncoder{done: make(chan struct{}), stops: stops}, nil
	}
	return s, starts, stops
}

func makeViewerOffer(t *testing.T) SessionDescription {
	t.Helper()
	pc, err := webrtc.NewPeerConnection(webrtc.Configuration{})
	if err != nil {
		t.Fatalf("NewPeerConnection: %v", err)
	}
	defer pc.Close()
	if _, err := pc.AddTransceiverFromKind(webrtc.RTPCodecTypeVideo,
		webrtc.RTPTransceiverInit{Direction: webrtc.RTPTransceiverDirectionRecvonly}); err != nil {
		t.Fatalf("add video transceiver: %v", err)
	}
	if _, err := pc.AddTransceiverFromKind(webrtc.RTPCodecTypeAudio,
		webrtc.RTPTransceiverInit{Direction: webrtc.RTPTransceiverDirectionRecvonly}); err != nil {
		t.Fatalf("add audio transceiver: %v", err)
	}
	offer, err := pc.CreateOffer(nil)
	if err != nil {
		t.Fatalf("CreateOffer: %v", err)
	}
	return SessionDescription{Type: "offer", SDP: offer.SDP}
}

func TestSFUOnDemandSingleEncoderAndIdleGrace(t *testing.T) {
	s, starts, stops := newTestSFU(120*time.Millisecond, 2*time.Second)
	defer s.Stop()

	gen := s.BeginBroadcast("/usr/bin/ffmpeg")
	if gen == 0 {
		t.Fatal("expected non-zero generation")
	}
	if starts.Load() != 0 || s.IsEncoderActive() || s.SessionState() != StateNoDemand {
		t.Fatalf("encoder must stay idle with 0 viewers: starts=%d active=%v state=%s", starts.Load(), s.IsEncoderActive(), s.SessionState())
	}

	// 20 concurrent offers must trigger AT MOST 1 encoder start.
	offer := makeViewerOffer(t)
	var wg sync.WaitGroup
	for i := 0; i < 20; i++ {
		wg.Add(1)
		go func(idx int) {
			defer wg.Done()
			id := fmt.Sprintf("v-%d", idx)
			if _, err := s.CreateViewerConnection(id, offer, "127.0.0.1", "test"); err != nil {
				t.Errorf("CreateViewerConnection(%s): %v", id, err)
			}
		}(i)
	}
	wg.Wait()

	// Wait briefly for async encoder start goroutine.
	deadline := time.Now().Add(time.Second)
	for starts.Load() == 0 && time.Now().Before(deadline) {
		time.Sleep(10 * time.Millisecond)
	}
	if got := starts.Load(); got != 1 {
		t.Fatalf("encoder starts = %d, want 1", got)
	}
	if !s.IsEncoderActive() {
		t.Fatal("expected encoder active")
	}

	// Disconnect all viewers; during idleGrace a reconnect cancels shutdown.
	s.DisconnectAllViewers()
	if s.SessionState() != StateIdleGrace {
		t.Fatalf("state = %s, want IDLE_GRACE", s.SessionState())
	}
	time.Sleep(40 * time.Millisecond)
	if _, err := s.CreateViewerConnection("rejoin", offer, "127.0.0.1", "test"); err != nil {
		t.Fatalf("rejoin failed: %v", err)
	}
	time.Sleep(150 * time.Millisecond)
	if stops.Load() != 0 || starts.Load() != 1 {
		t.Fatalf("rejoin during grace must reuse encoder: starts=%d stops=%d", starts.Load(), stops.Load())
	}

	// Final disconnect -> encoder stops after idleGrace.
	s.RemoveViewer("rejoin")
	deadline = time.Now().Add(time.Second)
	for stops.Load() == 0 && time.Now().Before(deadline) {
		time.Sleep(10 * time.Millisecond)
	}
	if stops.Load() != 1 || s.IsEncoderActive() || s.SessionState() != StateNoDemand {
		t.Fatalf("encoder failed to stop after idle grace: stops=%d active=%v state=%s", stops.Load(), s.IsEncoderActive(), s.SessionState())
	}
}

func TestSFUZeroViewerEndClipDoesNotStartEncoderAndRapidCycles(t *testing.T) {
	s, starts, _ := newTestSFU(40*time.Millisecond, 50*time.Millisecond)
	defer s.Stop()

	before := runtime.NumGoroutine()
	for i := 0; i < 50; i++ {
		gen := s.BeginBroadcast("/usr/bin/ffmpeg")
		s.SignalBroadcastInputEnded(gen)
		s.PlayEndClipAndStopForGeneration(gen, "/nonexistent/ffmpeg", "/nonexistent/clip.ts")
	}
	if starts.Load() != 0 {
		t.Fatalf("end clip with 0 viewers started encoder %d times", starts.Load())
	}
	time.Sleep(80 * time.Millisecond)
	after := runtime.NumGoroutine()
	if after > before+4 {
		t.Fatalf("goroutine leak after 50 cycles: before=%d after=%d", before, after)
	}
}

func TestSFUStaleGenerationCannotStopNewBroadcast(t *testing.T) {
	s, _, _ := newTestSFU(100*time.Millisecond, 2*time.Second)
	defer s.Stop()

	oldGen := s.BeginBroadcast("/usr/bin/ffmpeg")
	newGen := s.BeginBroadcast("/usr/bin/ffmpeg")
	if newGen <= oldGen {
		t.Fatalf("expected strictly increasing generation: old=%d new=%d", oldGen, newGen)
	}
	s.PlayEndClipAndStopForGeneration(oldGen, "", "")
	if s.SessionState() != StateNoDemand {
		t.Fatalf("stale generation closed new broadcast: state=%s", s.SessionState())
	}
}
