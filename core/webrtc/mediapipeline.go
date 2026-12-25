package webrtc

import (
	"context"
	"encoding/binary"
	"fmt"
	"io"
	"net"
	"os/exec"
	"sync"
	"syscall"
	"time"

	"github.com/pion/webrtc/v4"
	log "github.com/sirupsen/logrus"
)

// rtpReadBufferBytes is large enough for a full MTU-sized RTP packet. FFmpeg is
// told to keep packets under pkt_size (1200), so 1500 always fits one datagram.
const rtpReadBufferBytes = 1500

// udpSocketReadBufferBytes enlarges the kernel receive buffer so 1080p60 IDR
// bursts from FFmpeg are not dropped before the read loop drains them.
const udpSocketReadBufferBytes = 4 << 20 // 4 MiB

// encoderStopGrace bounds how long stop() waits for FFmpeg to exit gracefully
// after stdin closes before sending Kill.
const encoderStopGrace = 2 * time.Second

// rtpRelay forwards RTP packets into a persistent TrackLocalStaticRTP while
// rewriting sequence numbers and timestamps across encoder restarts and
// end-of-stream clip transitions so browser decoders see continuous media.
type rtpRelay struct {
	mu          sync.Mutex
	track       *webrtc.TrackLocalStaticRTP
	tsStep      uint32
	initialized bool
	needRebase  bool
	seqOffset   uint16
	tsOffset    uint32
	lastOutSeq  uint16
	lastOutTS   uint32
}

func newRTPRelay(track *webrtc.TrackLocalStaticRTP, tsStep uint32) *rtpRelay {
	return &rtpRelay{
		track:  track,
		tsStep: tsStep,
	}
}

// ResetEpoch marks the next incoming packet as the start of a new RTP source
// (e.g. after an on-demand FFmpeg restart or before an end-of-stream clip).
func (r *rtpRelay) ResetEpoch() {
	r.mu.Lock()
	if r.initialized {
		r.needRebase = true
	}
	r.mu.Unlock()
}

// WritePacket rewrites RTP sequence/timestamp continuity in-place on pkt and
// forwards it to the underlying Pion track.
func (r *rtpRelay) WritePacket(pkt []byte) (int, error) {
	if len(pkt) < 12 {
		return 0, nil
	}
	origSeq := binary.BigEndian.Uint16(pkt[2:4])
	origTS := binary.BigEndian.Uint32(pkt[4:8])

	r.mu.Lock()
	if !r.initialized {
		r.initialized = true
		r.seqOffset = 0
		r.tsOffset = 0
	} else if r.needRebase {
		r.seqOffset = (r.lastOutSeq + 1) - origSeq
		r.tsOffset = (r.lastOutTS + r.tsStep) - origTS
		r.needRebase = false
	}
	outSeq := origSeq + r.seqOffset
	outTS := origTS + r.tsOffset
	r.lastOutSeq = outSeq
	r.lastOutTS = outTS
	track := r.track
	r.mu.Unlock()

	binary.BigEndian.PutUint16(pkt[2:4], outSeq)
	binary.BigEndian.PutUint32(pkt[4:8], outTS)

	return track.Write(pkt)
}

// newBroadcastTracks creates the persistent H.264 constrained-baseline video
// and stereo Opus audio tracks for one broadcast generation. Their lifetime is
// decoupled from any individual FFmpeg encoder process.
func newBroadcastTracks() (*webrtc.TrackLocalStaticRTP, *webrtc.TrackLocalStaticRTP, error) {
	videoTrack, err := webrtc.NewTrackLocalStaticRTP(
		webrtc.RTPCodecCapability{
			MimeType:    webrtc.MimeTypeH264,
			ClockRate:   90000,
			SDPFmtpLine: "level-asymmetry-allowed=1;packetization-mode=1;profile-level-id=42e02a",
		},
		"video",
		"aoitube-webrtc",
	)
	if err != nil {
		return nil, nil, fmt.Errorf("creating webrtc video track: %w", err)
	}

	audioTrack, err := webrtc.NewTrackLocalStaticRTP(
		webrtc.RTPCodecCapability{
			MimeType:  webrtc.MimeTypeOpus,
			ClockRate: 48000,
			Channels:  2,
		},
		"audio",
		"aoitube-webrtc",
	)
	if err != nil {
		return nil, nil, fmt.Errorf("creating webrtc audio track: %w", err)
	}

	return videoTrack, audioTrack, nil
}

// mediaPipeline owns one FFmpeg encoder process and its localhost UDP RTP
// receive loops. Exactly one goroutine calls cmd.Wait() and closes done.
type mediaPipeline struct {
	videoConn  *net.UDPConn
	audioConn  *net.UDPConn
	videoTrack *webrtc.TrackLocalStaticRTP
	audioTrack *webrtc.TrackLocalStaticRTP
	videoRelay *rtpRelay
	audioRelay *rtpRelay

	ctx    context.Context
	cancel context.CancelFunc

	cmd       *exec.Cmd
	stdinPipe io.WriteCloser
	waitOnce  sync.Once
	stopOnce  sync.Once
	closed    chan struct{}
	done      chan struct{}
	loopsWG   sync.WaitGroup
}

// newMediaPipeline binds localhost UDP sockets for RTP ingest from FFmpeg.
// When relays are nil (standalone test mode), fresh tracks and relays are
// allocated automatically.
func newMediaPipeline(videoRelay, audioRelay *rtpRelay) (*mediaPipeline, error) {
	var videoTrack, audioTrack *webrtc.TrackLocalStaticRTP
	if videoRelay == nil || audioRelay == nil {
		var err error
		videoTrack, audioTrack, err = newBroadcastTracks()
		if err != nil {
			return nil, err
		}
		videoRelay = newRTPRelay(videoTrack, 1500) // ~16.7ms at 90kHz (60fps)
		audioRelay = newRTPRelay(audioTrack, 960)  // 20ms at 48kHz
	} else {
		videoTrack = videoRelay.track
		audioTrack = audioRelay.track
	}

	videoConn, err := listenRTP()
	if err != nil {
		return nil, fmt.Errorf("binding webrtc video rtp socket: %w", err)
	}

	audioConn, err := listenRTP()
	if err != nil {
		_ = videoConn.Close()
		return nil, fmt.Errorf("binding webrtc audio rtp socket: %w", err)
	}

	ctx, cancel := context.WithCancel(context.Background())
	return &mediaPipeline{
		videoConn:  videoConn,
		audioConn:  audioConn,
		videoTrack: videoTrack,
		audioTrack: audioTrack,
		videoRelay: videoRelay,
		audioRelay: audioRelay,
		ctx:        ctx,
		cancel:     cancel,
		closed:     make(chan struct{}),
		done:       make(chan struct{}),
	}, nil
}

// listenRTP binds a UDP socket on an OS-assigned localhost port to receive RTP.
func listenRTP() (*net.UDPConn, error) {
	conn, err := net.ListenUDP("udp4", &net.UDPAddr{IP: net.IPv4(127, 0, 0, 1), Port: 0})
	if err != nil {
		return nil, err
	}
	_ = conn.SetReadBuffer(udpSocketReadBufferBytes)
	return conn, nil
}

func (p *mediaPipeline) videoPort() int {
	return p.videoConn.LocalAddr().(*net.UDPAddr).Port
}

func (p *mediaPipeline) audioPort() int {
	return p.audioConn.LocalAddr().(*net.UDPAddr).Port
}

// ffmpegArgs builds the FFmpeg argument vector for live FLV stdin ingest.
func (p *mediaPipeline) ffmpegArgs(ffmpegPath string) []string {
	return p.ffmpegArgsWithInput(ffmpegPath, []string{
		"-threads", "2",
		"-filter_threads", "1",
		"-fflags", "+genpts+discardcorrupt",
		"-f", "flv",
		"-i", "pipe:0",
	})
}

// ffmpegArgsWithInput builds the argument vector with caller-supplied input
// flags. Encodes constrained-baseline H.264 up to 1080p60 (level 4.2, superfast,
// 3 threads, 5000k/5500k, safe prev_forced_t 1s keyframes) + stereo Opus 128k.
// Arguments are passed directly to exec.CommandContext without a shell.
func (p *mediaPipeline) ffmpegArgsWithInput(ffmpegPath string, inputArgs []string) []string {
	args := []string{
		ffmpegPath,
		"-hide_banner",
		"-loglevel", "warning",
	}
	args = append(args, inputArgs...)
	args = append(args,
		// Video: up to 1080p60 constrained-baseline H.264, RTP payload type 96.
		"-map", "0:v:0",
		"-an",
		"-vf", "scale='min(1920,iw)':-2:flags=fast_bilinear",
		"-fpsmax", "60",
		"-c:v", "libx264",
		"-profile:v", "baseline",
		"-level:v", "4.2",
		"-pix_fmt", "yuv420p",
		"-preset", "superfast",
		"-tune", "zerolatency",
		"-threads:v", "3",
		"-bf", "0",
		"-g", "60",
		"-sc_threshold", "0",
		"-force_key_frames", "expr:if(isnan(prev_forced_t),1,gte(t,prev_forced_t+1))",
		"-b:v", "5000k",
		"-maxrate", "5500k",
		"-bufsize", "3500k",
		"-f", "rtp",
		"-payload_type", "96",
		fmt.Sprintf("rtp://127.0.0.1:%d?pkt_size=1200", p.videoPort()),

		// Audio: stereo Opus 128k constrained VBR with in-band FEC.
		"-map", "0:a:0?",
		"-vn",
		"-af", "aresample=async=1",
		"-c:a", "libopus",
		"-application", "audio",
		"-fec:a", "1",
		"-packet_loss:a", "15",
		"-vbr:a", "constrained",
		"-b:a", "128k",
		"-ar", "48000",
		"-ac", "2",
		"-f", "rtp",
		"-payload_type", "111",
		fmt.Sprintf("rtp://127.0.0.1:%d?pkt_size=1200", p.audioPort()),
	)
	return args
}

// startWithStream launches FFmpeg reading FLV bytes from stdin.
func (p *mediaPipeline) start(ffmpegPath string, stdin io.Reader) error {
	args := p.ffmpegArgs(ffmpegPath)
	p.videoRelay.ResetEpoch()
	p.audioRelay.ResetEpoch()

	// #nosec G204 -- ffmpegPath is validated; dynamic args are local integer ports.
	cmd := exec.CommandContext(p.ctx, args[0], args[1:]...)
	cmd.Stdin = stdin
	return p.launch(cmd)
}

// startWithStdinPipe launches FFmpeg with a writable stdin pipe so the caller
// (e.g. GOP cache feeder) can stream FLV header + sequence headers + tags
// directly and close stdin deterministically.
func (p *mediaPipeline) startWithStdinPipe(ffmpegPath string) (io.WriteCloser, error) {
	args := p.ffmpegArgs(ffmpegPath)
	p.videoRelay.ResetEpoch()
	p.audioRelay.ResetEpoch()

	// #nosec G204 -- ffmpegPath is validated; dynamic args are local integer ports.
	cmd := exec.CommandContext(p.ctx, args[0], args[1:]...)
	stdinPipe, err := cmd.StdinPipe()
	if err != nil {
		return nil, fmt.Errorf("creating webrtc ffmpeg stdin pipe: %w", err)
	}
	p.stdinPipe = stdinPipe
	if err := p.launch(cmd); err != nil {
		_ = stdinPipe.Close()
		p.stdinPipe = nil
		return nil, err
	}
	return stdinPipe, nil
}

// startClip launches FFmpeg to play a local clip file (end-of-stream) paced in
// real time into this pipeline's RTP ports.
func (p *mediaPipeline) startClip(ctx context.Context, ffmpegPath, clipPath string) error {
	args := p.ffmpegArgsWithInput(ffmpegPath, []string{
		"-threads", "1",
		"-filter_threads", "1",
		"-re",
		"-i", clipPath,
	})
	p.videoRelay.ResetEpoch()
	p.audioRelay.ResetEpoch()

	// Cancel pipeline context when caller context cancels.
	go func() {
		select {
		case <-ctx.Done():
			p.cancel()
		case <-p.done:
		}
	}()

	// #nosec G204 -- ffmpegPath is validated; clipPath is server-generated.
	cmd := exec.CommandContext(p.ctx, args[0], args[1:]...)
	return p.launch(cmd)
}

func (p *mediaPipeline) launch(cmd *exec.Cmd) error {
	stderr, err := cmd.StderrPipe()
	if err != nil {
		return fmt.Errorf("creating webrtc ffmpeg stderr pipe: %w", err)
	}
	if err := cmd.Start(); err != nil {
		return fmt.Errorf("starting webrtc ffmpeg: %w", err)
	}
	// Favor the primary LL-HLS transcoder over on-demand WebRTC encoding under CPU contention.
	_ = syscall.Setpriority(syscall.PRIO_PROCESS, cmd.Process.Pid, 5)
	p.cmd = cmd

	log.Infof("WebRTC media pipeline started (video rtp :%d, audio rtp :%d)", p.videoPort(), p.audioPort())

	p.loopsWG.Add(3)
	go p.logStderr(stderr)
	go p.readLoop(p.videoConn, p.videoRelay, "video")
	go p.readLoop(p.audioConn, p.audioRelay, "audio")
	go p.waitOwner()
	return nil
}

func (p *mediaPipeline) readLoop(conn *net.UDPConn, relay *rtpRelay, kind string) {
	defer p.loopsWG.Done()
	buf := make([]byte, rtpReadBufferBytes)
	for {
		n, _, err := conn.ReadFrom(buf)
		if err != nil {
			select {
			case <-p.closed:
			default:
				log.Debugf("WebRTC %s rtp read ended: %v", kind, err)
			}
			return
		}
		if n == 0 {
			continue
		}
		if _, err := relay.WritePacket(buf[:n]); err != nil {
			log.Tracef("WebRTC %s track write: %v", kind, err)
		}
	}
}

func (p *mediaPipeline) logStderr(stderr io.Reader) {
	defer p.loopsWG.Done()
	buf := make([]byte, 4096)
	for {
		n, err := stderr.Read(buf)
		if n > 0 {
			log.Debugf("WebRTC ffmpeg: %s", buf[:n])
		}
		if err != nil {
			return
		}
	}
}

// waitOwner is the SINGLE goroutine permitted to call cmd.Wait(). It closes
// p.done once the process is reaped and tears down sockets so read loops exit.
func (p *mediaPipeline) waitOwner() {
	p.waitOnce.Do(func() {
		err := p.cmd.Wait()
		select {
		case <-p.closed:
		default:
			if err != nil {
				log.Warnf("WebRTC media pipeline FFmpeg exited: %v", err)
			} else {
				log.Infoln("WebRTC media pipeline FFmpeg exited")
			}
		}
		p.closeResources()
		close(p.done)
	})
}

func (p *mediaPipeline) closeResources() {
	p.stopOnce.Do(func() {
		close(p.closed)
		p.cancel()
		if p.stdinPipe != nil {
			_ = p.stdinPipe.Close()
		}
		if p.videoConn != nil {
			_ = p.videoConn.Close()
		}
		if p.audioConn != nil {
			_ = p.audioConn.Close()
		}
	})
}

// stop cancels the encoder, waits briefly for clean exit, force-kills if still
// running, and waits for the single waitOwner goroutine and UDP read loops.
// It never calls cmd.Wait() directly.
func (p *mediaPipeline) stop() {
	if p == nil {
		return
	}
	if p.cmd == nil || p.cmd.Process == nil {
		p.closeResources()
		p.loopsWG.Wait()
		return
	}

	if p.stdinPipe != nil {
		_ = p.stdinPipe.Close()
	}
	p.cancel()

	select {
	case <-p.done:
	case <-time.After(encoderStopGrace):
		_ = p.cmd.Process.Kill()
		<-p.done
	}
	p.closeResources()
	p.loopsWG.Wait()
	log.Infoln("WebRTC media pipeline stopped")
}
