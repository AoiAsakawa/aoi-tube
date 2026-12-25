package core

import (
	"io"
	"sync"

	log "github.com/sirupsen/logrus"

	"github.com/aoiasakawa/aoitube/core/webrtc"
)

// flvTeeQueueDepth bounds how many raw FLV chunks are buffered between the
// RTMP tee (which feeds LL-HLS at full priority) and the WebRTC GOP cache
// parser. If the queue fills, chunks are dropped cleanly and the parser resets
// so LL-HLS is never back-pressured and half-tags never corrupt FFmpeg.
const flvTeeQueueDepth = 256

type flvTeeFeeder struct {
	gen       uint64
	ch        chan []byte
	done      chan struct{}
	closeOnce sync.Once
	sfu       *webrtc.SFU
}

func newFLVTeeFeeder(gen uint64) *flvTeeFeeder {
	f := &flvTeeFeeder{
		gen:  gen,
		ch:   make(chan []byte, flvTeeQueueDepth),
		done: make(chan struct{}),
		sfu:  webrtc.GetSFU(),
	}
	go f.drain()
	return f
}

func (f *flvTeeFeeder) Write(p []byte) (int, error) {
	if len(p) == 0 {
		return 0, nil
	}
	// Non-blocking check before allocating so full queues do zero heap churn.
	select {
	case <-f.done:
		return len(p), nil
	default:
	}

	b := make([]byte, len(p))
	copy(b, p)
	select {
	case f.ch <- b:
	default:
		// Reset parser on discontinuity so partial tags are never fed onward.
		f.sfu.ResetFLVParser(f.gen)
	}
	return len(p), nil
}

func (f *flvTeeFeeder) drain() {
	for {
		select {
		case b := <-f.ch:
			f.sfu.FeedFLV(f.gen, b)
		case <-f.done:
			return
		}
	}
}

func (f *flvTeeFeeder) close() {
	f.closeOnce.Do(func() { close(f.done) })
}

// startWebRTCMediaTee feeds incoming RTMP/FLV bytes to the LL-HLS transcoder
// at full priority while mirroring chunks asynchronously into the WebRTC GOP
// cache for generation gen. No WebRTC FFmpeg process is started here; FFmpeg
// spawns lazily only when a WebRTC viewer actually connects.
func startWebRTCMediaTee(rtmpOut *io.PipeReader, gen uint64) *io.PipeReader {
	if gen == 0 {
		return rtmpOut
	}

	transcoderReader, transcoderWriter := io.Pipe()
	feeder := newFLVTeeFeeder(gen)

	go func() {
		mw := io.MultiWriter(transcoderWriter, feeder)
		if _, err := io.Copy(mw, rtmpOut); err != nil {
			log.Debugln("RTMP tee copy ended:", err)
		}
		_ = transcoderWriter.Close()
		feeder.close()
		// Signal input EOF without tearing down active tracks so end-of-stream
		// clip playback in PlayEndClipAndStopForGeneration cannot race EOF.
		webrtc.GetSFU().SignalBroadcastInputEnded(gen)
	}()

	return transcoderReader
}
