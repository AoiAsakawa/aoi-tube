package webrtc

import (
	"context"
	"encoding/json"
	"io"
	"net"
	"os"
	"strconv"
	"strings"
	"sync"
	"sync/atomic"
	"time"

	"github.com/aoiasakawa/aoitube/core/data"
	"github.com/pion/interceptor"
	"github.com/pion/logging"
	"github.com/pion/webrtc/v4"
	log "github.com/sirupsen/logrus"
)

// defaultWebRTCUDPPort is the single UDP port all WebRTC media (ICE) is muxed
// onto by default.
const defaultWebRTCUDPPort = 52000

const (
	defaultIdleGrace        = 15 * time.Second
	defaultPendingTTL       = 10 * time.Second
	defaultDisconnectGrace  = 3 * time.Second
	defaultEndClipMaxWait   = 30 * time.Second
	defaultEncoderDrainWait = 3 * time.Second
)

// SessionState describes the on-demand WebRTC encoder lifecycle for the
// current broadcast generation.
type SessionState string

const (
	StateNoDemand  SessionState = "NO_DEMAND"
	StateStarting  SessionState = "STARTING"
	StateRunning   SessionState = "RUNNING"
	StateIdleGrace SessionState = "IDLE_GRACE"
	StateEnding    SessionState = "ENDING"
	StateClosed    SessionState = "CLOSED"
)

// activeEncoder represents a running on-demand encoder (real FFmpeg pipeline
// or test fake).
type activeEncoder interface {
	Stop()
	Done() <-chan struct{}
}

type realEncoder struct {
	pipeline   *mediaPipeline
	cancelFeed context.CancelFunc
	feedDone   chan struct{}
	done       chan struct{}
}

func (e *realEncoder) Stop() {
	if e.cancelFeed != nil {
		e.cancelFeed()
	}
	e.pipeline.stop()
	if e.feedDone != nil {
		<-e.feedDone
	}
}

func (e *realEncoder) Done() <-chan struct{} {
	return e.done
}

// SFU represents the WebRTC Selective Forwarding Unit with demand-driven
// encoding decoupled from persistent broadcast tracks.
type SFU struct {
	mu            sync.RWMutex
	viewers       map[string]*ViewerConnection
	pending       map[string]*time.Timer
	disconnects   map[string]*time.Timer
	videoTrack    *webrtc.TrackLocalStaticRTP
	audioTrack    *webrtc.TrackLocalStaticRTP
	videoRelay    *rtpRelay
	audioRelay    *rtpRelay
	pipeline      *mediaPipeline // used only by legacy StartMedia path
	encoder       activeEncoder
	cache         *GOPCache
	parser        *FLVParser
	ffmpegPath    string
	generation    uint64
	state         SessionState
	inputEnded    bool
	idleTimer     *time.Timer
	endClipCancel context.CancelFunc
	api           *webrtc.API
	maxViewers    int
	enabled       bool
	iceServers    []webrtc.ICEServer

	// Configurable timings & factory (overridable in tests).
	idleGrace       time.Duration
	pendingTTL      time.Duration
	disconnectGrace time.Duration
	encoderFactory  func(gen uint64, cache *GOPCache, ffmpegPath string, vr, ar *rtpRelay) (activeEncoder, error)

	// Metrics / observability.
	encoderStarts atomic.Uint64
	pliCount      atomic.Uint64
	encoderActive atomic.Bool
}

// ViewerConnection represents a connected WebRTC viewer.
type ViewerConnection struct {
	ID             string
	PeerConnection *webrtc.PeerConnection
	ConnectedAt    time.Time
	ClientIP       string
	UserAgent      string
	rtcpCancel     context.CancelFunc
}

// SessionDescription is a wrapper for WebRTC session descriptions.
type SessionDescription struct {
	Type string `json:"type"`
	SDP  string `json:"sdp"`
}

// ICECandidateMessage represents an ICE candidate for signaling.
type ICECandidateMessage struct {
	Candidate     string `json:"candidate"`
	SDPMid        string `json:"sdpMid"`
	SDPMLineIndex uint16 `json:"sdpMLineIndex"`
}

var (
	sfu     *SFU
	sfuOnce sync.Once
)

// GetSFU returns the singleton SFU instance.
func GetSFU() *SFU {
	sfuOnce.Do(func() {
		sfu = newSFU()
		sfu.api = buildWebRTCAPI()
		sfu.loadConfig()
	})
	return sfu
}

func newSFU() *SFU {
	s := &SFU{
		viewers:         make(map[string]*ViewerConnection),
		pending:         make(map[string]*time.Timer),
		disconnects:     make(map[string]*time.Timer),
		state:           StateNoDemand,
		idleGrace:       defaultIdleGrace,
		pendingTTL:      defaultPendingTTL,
		disconnectGrace: defaultDisconnectGrace,
	}
	s.encoderFactory = s.defaultEncoderFactory
	return s
}

// webRTCUDPPort returns the fixed UDP port WebRTC media is muxed onto.
func webRTCUDPPort() int {
	if v := os.Getenv("OWNCAST_WEBRTC_UDP_PORT"); v != "" {
		if p, err := strconv.Atoi(v); err == nil && p > 0 && p < 65536 {
			return p
		}
	}
	if p := data.GetStreamProtocolConfig().WebRTCUDPPort; p > 0 && p < 65536 {
		return p
	}
	return defaultWebRTCUDPPort
}

// buildWebRTCAPI builds a webrtc.API that muxes all ICE traffic onto a single
// UDP port and registers constrained-baseline H.264 + stereo Opus codecs.
func buildWebRTCAPI() *webrtc.API {
	m := &webrtc.MediaEngine{}
	videoRTCPFeedback := []webrtc.RTCPFeedback{
		{Type: "goog-remb", Parameter: ""},
		{Type: "ccm", Parameter: "fir"},
		{Type: "nack", Parameter: ""},
		{Type: "nack", Parameter: "pli"},
	}
	codecs := []struct {
		params webrtc.RTPCodecParameters
		typ    webrtc.RTPCodecType
	}{
		{webrtc.RTPCodecParameters{
			RTPCodecCapability: webrtc.RTPCodecCapability{MimeType: webrtc.MimeTypeOpus, ClockRate: 48000, Channels: 2, SDPFmtpLine: "minptime=10;useinbandfec=1;stereo=1;sprop-stereo=1"},
			PayloadType:        111,
		}, webrtc.RTPCodecTypeAudio},
		{webrtc.RTPCodecParameters{
			RTPCodecCapability: webrtc.RTPCodecCapability{MimeType: webrtc.MimeTypeH264, ClockRate: 90000, SDPFmtpLine: "level-asymmetry-allowed=1;packetization-mode=1;profile-level-id=42e01f", RTCPFeedback: videoRTCPFeedback},
			PayloadType:        102,
		}, webrtc.RTPCodecTypeVideo},
		{webrtc.RTPCodecParameters{
			RTPCodecCapability: webrtc.RTPCodecCapability{MimeType: "video/rtx", ClockRate: 90000, SDPFmtpLine: "apt=102"},
			PayloadType:        103,
		}, webrtc.RTPCodecTypeVideo},
	}
	for _, c := range codecs {
		if err := m.RegisterCodec(c.params, c.typ); err != nil {
			log.Errorln("WebRTC: failed to register codec:", err)
			return nil
		}
	}

	i := &interceptor.Registry{}
	if err := webrtc.RegisterDefaultInterceptors(m, i); err != nil {
		log.Errorln("WebRTC: failed to register default interceptors:", err)
		return nil
	}

	settingEngine := webrtc.SettingEngine{}
	port := webRTCUDPPort()
	udpConn, err := net.ListenUDP("udp", &net.UDPAddr{IP: net.IPv4zero, Port: port})
	if err != nil {
		log.Warnf("WebRTC: could not bind UDP mux port %d (%v); falling back to ephemeral ports", port, err)
		return webrtc.NewAPI(webrtc.WithMediaEngine(m), webrtc.WithInterceptorRegistry(i))
	}

	udpMux := webrtc.NewICEUDPMux(logging.NewDefaultLoggerFactory().NewLogger("ice"), udpConn)
	settingEngine.SetICEUDPMux(udpMux)
	log.Infof("WebRTC: ICE media muxed on UDP port %d — this port must be open inbound in the firewall", port)

	return webrtc.NewAPI(
		webrtc.WithMediaEngine(m),
		webrtc.WithInterceptorRegistry(i),
		webrtc.WithSettingEngine(settingEngine),
	)
}

type iceServerRaw struct {
	URLs       interface{} `json:"urls"`
	Username   string      `json:"username,omitempty"`
	Credential string      `json:"credential,omitempty"`
}

func (s *SFU) loadConfig() {
	config := data.GetStreamProtocolConfig()
	s.enabled = config.WebRTCEnabled
	s.maxViewers = data.GetWebRTCMaxViewers()
	s.iceServers = parseICEServers(data.GetWebRTCICEServers())
}

func parseICEServers(jsonStr string) []webrtc.ICEServer {
	defaultServers := []webrtc.ICEServer{
		{URLs: []string{"stun:stun.l.google.com:19302"}},
	}
	if jsonStr == "" {
		return defaultServers
	}
	var rawServers []iceServerRaw
	if err := json.Unmarshal([]byte(jsonStr), &rawServers); err != nil {
		log.Warnln("Failed to parse ICE servers JSON, using default:", err)
		return defaultServers
	}
	if len(rawServers) == 0 {
		return defaultServers
	}
	servers := make([]webrtc.ICEServer, 0, len(rawServers))
	for _, raw := range rawServers {
		var urls []string
		switch v := raw.URLs.(type) {
		case string:
			if v != "" {
				urls = []string{v}
			}
		case []interface{}:
			for _, u := range v {
				if str, ok := u.(string); ok && str != "" {
					urls = append(urls, str)
				}
			}
		}
		if len(urls) > 0 {
			servers = append(servers, webrtc.ICEServer{
				URLs:       urls,
				Username:   raw.Username,
				Credential: raw.Credential,
			})
		}
	}
	if len(servers) == 0 {
		return defaultServers
	}
	return servers
}

// ReloadConfig reloads the WebRTC configuration.
func (s *SFU) ReloadConfig() {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.loadConfig()
}

// IsEnabled returns whether WebRTC streaming is enabled.
func (s *SFU) IsEnabled() bool {
	s.mu.RLock()
	defer s.mu.RUnlock()
	return s.enabled
}

// IsEncoderActive reports whether the on-demand WebRTC encoder is currently running.
func (s *SFU) IsEncoderActive() bool {
	return s.encoderActive.Load()
}

// SessionState returns the current on-demand state machine state.
func (s *SFU) SessionState() SessionState {
	s.mu.RLock()
	defer s.mu.RUnlock()
	return s.state
}

// Generation returns the active broadcast generation ID.
func (s *SFU) Generation() uint64 {
	s.mu.RLock()
	defer s.mu.RUnlock()
	return s.generation
}

// GetViewerCount returns the current number of connected WebRTC viewers.
func (s *SFU) GetViewerCount() int {
	s.mu.RLock()
	defer s.mu.RUnlock()
	return len(s.viewers)
}

// CanAcceptViewer checks if another viewer can be accepted.
func (s *SFU) CanAcceptViewer() bool {
	s.mu.RLock()
	defer s.mu.RUnlock()
	if s.maxViewers == 0 {
		return true
	}
	return len(s.viewers)+len(s.pending) < s.maxViewers
}

// BeginBroadcast initializes a new broadcast generation with persistent Pion
// tracks and an empty FLV GOP cache WITHOUT starting FFmpeg. FFmpeg starts
// lazily only when the first viewer connects.
func (s *SFU) BeginBroadcast(ffmpegPath string) uint64 {
	videoTrack, audioTrack, err := newBroadcastTracks()
	if err != nil {
		log.Errorln("WebRTC: failed to create broadcast tracks:", err)
		return 0
	}

	s.mu.Lock()
	// Cancel any previous session's timers / end-clip immediately.
	s.generation++
	gen := s.generation
	oldEndCancel := s.endClipCancel
	s.endClipCancel = nil
	oldEnc := s.encoder
	s.encoder = nil
	oldPipe := s.pipeline
	s.pipeline = nil
	oldCache := s.cache
	s.stopIdleTimerLocked()
	oldPending := s.pending
	s.pending = make(map[string]*time.Timer)
	oldDisc := s.disconnects
	s.disconnects = make(map[string]*time.Timer)
	oldViewers := s.drainViewersLocked()

	s.ffmpegPath = ffmpegPath
	s.videoTrack = videoTrack
	s.audioTrack = audioTrack
	s.videoRelay = newRTPRelay(videoTrack, 3000)
	s.audioRelay = newRTPRelay(audioTrack, 960)
	s.cache = NewGOPCache()
	s.parser = NewFLVParser(s.cache)
	s.inputEnded = false
	s.state = StateNoDemand
	s.mu.Unlock()

	if oldEndCancel != nil {
		oldEndCancel()
	}
	stopTimers(oldPending)
	stopTimers(oldDisc)
	if oldCache != nil {
		oldCache.CloseAll()
	}
	if oldEnc != nil {
		oldEnc.Stop()
		s.encoderActive.Store(false)
	}
	if oldPipe != nil {
		oldPipe.stop()
	}
	closeViewers(oldViewers)

	log.Infof("WebRTC broadcast session ready (generation=%d, encoder=on-demand)", gen)
	return gen
}

// FeedFLV parses raw FLV chunks into the active generation's GOP cache.
// Never blocks on FFmpeg; stale generation chunks are safely ignored.
func (s *SFU) FeedFLV(gen uint64, chunk []byte) {
	s.mu.RLock()
	if s.generation != gen || s.inputEnded || s.parser == nil {
		s.mu.RUnlock()
		return
	}
	parser := s.parser
	s.mu.RUnlock()

	if err := parser.Feed(chunk); err != nil {
		log.Warnf("WebRTC FLV parser reset (gen=%d): %v", gen, err)
		parser.Reset()
	}
}

// ResetFLVParser clears any partial tag bytes after a tee queue drop so the
// parser does not consume corrupted bytes.
func (s *SFU) ResetFLVParser(gen uint64) {
	s.mu.RLock()
	if s.generation != gen || s.parser == nil {
		s.mu.RUnlock()
		return
	}
	parser := s.parser
	s.mu.RUnlock()
	parser.Reset()
}

// SignalBroadcastInputEnded marks the live FLV input for gen as finished
// without tearing down an active pipeline so PlayEndClipAndStopForGeneration
// can play the end-of-stream clip cleanly.
func (s *SFU) SignalBroadcastInputEnded(gen uint64) {
	s.mu.Lock()
	if s.generation != gen {
		s.mu.Unlock()
		return
	}
	s.inputEnded = true
	cache := s.cache
	s.mu.Unlock()
	if cache != nil {
		cache.CloseAll()
	}
}

func (s *SFU) ensureEncoderLocked() {
	if !s.enabled || s.inputEnded || s.ffmpegPath == "" || s.cache == nil {
		return
	}
	if s.state == StateEnding || s.state == StateClosed {
		return
	}
	if s.state == StateIdleGrace {
		s.stopIdleTimerLocked()
		s.state = StateRunning
		return
	}
	if s.state == StateStarting || s.state == StateRunning {
		return
	}
	if s.state != StateNoDemand {
		return
	}

	s.state = StateStarting
	gen := s.generation
	cache := s.cache
	ffmpegPath := s.ffmpegPath
	vr := s.videoRelay
	ar := s.audioRelay
	factory := s.encoderFactory

	go func() {
		enc, err := factory(gen, cache, ffmpegPath, vr, ar)
		if err != nil {
			log.Warnf("WebRTC on-demand encoder failed to start (gen=%d): %v", gen, err)
			s.mu.Lock()
			if s.generation == gen && s.state == StateStarting {
				s.state = StateNoDemand
			}
			s.mu.Unlock()
			return
		}

		s.mu.Lock()
		if s.generation != gen || s.state == StateEnding || s.state == StateClosed || s.inputEnded {
			s.mu.Unlock()
			enc.Stop()
			return
		}
		s.encoder = enc
		s.encoderStarts.Add(1)
		s.encoderActive.Store(true)
		hasDemand := len(s.viewers)+len(s.pending) > 0
		if hasDemand {
			s.state = StateRunning
		} else {
			s.state = StateIdleGrace
			s.startIdleTimerLocked(gen)
		}
		s.mu.Unlock()

		// Monitor unexpected encoder exit cleanly.
		go func(g uint64, e activeEncoder) {
			<-e.Done()
			s.mu.Lock()
			if s.generation != g || s.encoder != e {
				s.mu.Unlock()
				return
			}
			s.encoder = nil
			s.encoderActive.Store(false)
			if s.state == StateRunning || s.state == StateStarting {
				s.state = StateNoDemand
				if len(s.viewers)+len(s.pending) > 0 && !s.inputEnded {
					// Cleanly re-spawn on next tick if viewers remain.
					s.ensureEncoderLocked()
				}
			}
			s.mu.Unlock()
		}(gen, enc)
	}()
}

func (s *SFU) defaultEncoderFactory(gen uint64, cache *GOPCache, ffmpegPath string, vr, ar *rtpRelay) (activeEncoder, error) {
	pipe, err := newMediaPipeline(vr, ar)
	if err != nil {
		return nil, err
	}
	stdin, err := pipe.startWithStdinPipe(ffmpegPath)
	if err != nil {
		pipe.stop()
		return nil, err
	}

	snap, sub := cache.Subscribe()
	feedCtx, cancelFeed := context.WithCancel(context.Background())
	feedDone := make(chan struct{})
	done := make(chan struct{})

	go func() {
		defer close(feedDone)
		defer cache.Unsubscribe(sub)
		defer stdin.Close()

		writeTag := func(raw []byte) bool {
			if len(raw) == 0 {
				return true
			}
			_, err := stdin.Write(raw)
			return err == nil
		}

		// Feed FLV header + sequence headers + fresh GOP snapshot with monotonic
		// zero-based timestamps, then continue seamlessly with live tags.
		var tsBase uint32
		hasBase := false
		writeRebased := func(tag *FLVTag) bool {
			if tag == nil {
				return true
			}
			if !hasBase {
				tsBase = tag.Timestamp
				hasBase = true
			}
			var ts uint32
			if tag.Timestamp >= tsBase {
				ts = tag.Timestamp - tsBase
			}
			return writeTag(tag.RebasedBytes(ts))
		}

		if len(snap.Header) > 0 && !writeTag(snap.Header) {
			return
		}
		if snap.Metadata != nil && !writeTag(snap.Metadata.RebasedBytes(0)) {
			return
		}
		if snap.AVCConfig != nil && !writeTag(snap.AVCConfig.RebasedBytes(0)) {
			return
		}
		if snap.AACConfig != nil && !writeTag(snap.AACConfig.RebasedBytes(0)) {
			return
		}
		for _, tag := range snap.Tags {
			if !writeRebased(tag) {
				return
			}
		}

		for {
			select {
			case <-feedCtx.Done():
				return
			case <-pipe.done:
				return
			case tag, ok := <-sub.C():
				if !ok {
					if sub.Overflowed() {
						log.Warnf("WebRTC encoder subscriber overflowed (gen=%d); restarting for clean IDR resync", gen)
					}
					return
				}
				if tag.IsSeqHdr {
					if !writeTag(tag.RebasedBytes(0)) {
						return
					}
					continue
				}
				if !writeRebased(tag) {
					return
				}
			}
		}
	}()

	go func() {
		defer close(done)
		<-pipe.done
		cancelFeed()
	}()

	return &realEncoder{
		pipeline:   pipe,
		cancelFeed: cancelFeed,
		feedDone:   feedDone,
		done:       done,
	}, nil
}

func (s *SFU) startIdleTimerLocked(gen uint64) {
	s.stopIdleTimerLocked()
	s.idleTimer = time.AfterFunc(s.idleGrace, func() {
		s.mu.Lock()
		if s.generation != gen || s.state != StateIdleGrace {
			s.mu.Unlock()
			return
		}
		if len(s.viewers)+len(s.pending) > 0 {
			s.state = StateRunning
			s.mu.Unlock()
			return
		}
		enc := s.encoder
		s.encoder = nil
		s.state = StateNoDemand
		s.idleTimer = nil
		s.mu.Unlock()

		if enc != nil {
			log.Infof("WebRTC idle grace elapsed; stopping on-demand encoder (gen=%d)", gen)
			enc.Stop()
			s.encoderActive.Store(false)
		}
	})
}

func (s *SFU) stopIdleTimerLocked() {
	if s.idleTimer != nil {
		s.idleTimer.Stop()
		s.idleTimer = nil
	}
}

func (s *SFU) releasePendingLocked(viewerID string) {
	if timer, ok := s.pending[viewerID]; ok {
		timer.Stop()
		delete(s.pending, viewerID)
	}
	s.checkIdleLocked()
}

func (s *SFU) checkIdleLocked() {
	if s.state == StateRunning && len(s.viewers) == 0 && len(s.pending) == 0 && !s.inputEnded {
		s.state = StateIdleGrace
		s.startIdleTimerLocked(s.generation)
	}
}

// CreateViewerConnection reserves pending demand (TTL 10s), triggers the
// on-demand encoder if idle, attaches the broadcast's persistent tracks,
// gathers ICE unlocked, and registers the viewer.
func (s *SFU) CreateViewerConnection(viewerID string, offer SessionDescription, clientIP, userAgent string) (*SessionDescription, error) {
	s.mu.Lock()
	if !s.enabled {
		s.mu.Unlock()
		return nil, ErrWebRTCDisabled
	}
	if s.inputEnded || s.state == StateEnding || s.state == StateClosed {
		s.mu.Unlock()
		return nil, ErrWebRTCDisabled
	}
	if s.maxViewers > 0 && len(s.viewers)+len(s.pending) >= s.maxViewers {
		s.mu.Unlock()
		return nil, ErrMaxViewersReached
	}

	// Reserve pending slot with TTL so offer floods cannot pin the encoder open.
	if s.pending == nil {
		s.pending = make(map[string]*time.Timer)
	}
	if s.disconnects == nil {
		s.disconnects = make(map[string]*time.Timer)
	}
	if s.pendingTTL <= 0 {
		s.pendingTTL = defaultPendingTTL
	}
	if s.idleGrace <= 0 {
		s.idleGrace = defaultIdleGrace
	}
	if s.disconnectGrace <= 0 {
		s.disconnectGrace = defaultDisconnectGrace
	}
	gen := s.generation
	pendingTimer := time.AfterFunc(s.pendingTTL, func() {
		s.mu.Lock()
		defer s.mu.Unlock()
		if s.generation != gen {
			return
		}
		if _, ok := s.pending[viewerID]; ok {
			delete(s.pending, viewerID)
			log.Debugf("WebRTC pending offer %s expired", viewerID)
			s.checkIdleLocked()
		}
	})
	s.pending[viewerID] = pendingTimer
	s.ensureEncoderLocked()

	config := webrtc.Configuration{ICEServers: s.iceServers}
	api := s.api
	videoTrack := s.videoTrack
	audioTrack := s.audioTrack
	s.mu.Unlock()

	cleanupPending := func() {
		s.mu.Lock()
		if s.generation == gen {
			s.releasePendingLocked(viewerID)
		}
		s.mu.Unlock()
	}

	var peerConnection *webrtc.PeerConnection
	var err error
	if api != nil {
		peerConnection, err = api.NewPeerConnection(config)
	} else {
		peerConnection, err = webrtc.NewPeerConnection(config)
	}
	if err != nil {
		cleanupPending()
		return nil, err
	}

	rtcpCtx, rtcpCancel := context.WithCancel(context.Background())
	if videoTrack != nil {
		sender, err := peerConnection.AddTrack(videoTrack)
		if err != nil {
			rtcpCancel()
			_ = peerConnection.Close()
			cleanupPending()
			return nil, err
		}
		go s.drainRTCP(rtcpCtx, sender, true)
	}
	if audioTrack != nil {
		sender, err := peerConnection.AddTrack(audioTrack)
		if err != nil {
			rtcpCancel()
			_ = peerConnection.Close()
			cleanupPending()
			return nil, err
		}
		go s.drainRTCP(rtcpCtx, sender, false)
	}

	peerConnection.OnConnectionStateChange(func(state webrtc.PeerConnectionState) {
		log.Debugf("WebRTC viewer %s connection state: %s", viewerID, state.String())
		switch state {
		case webrtc.PeerConnectionStateConnected:
			s.cancelDisconnectTimer(viewerID)
		case webrtc.PeerConnectionStateDisconnected:
			s.scheduleDisconnectRemoval(viewerID)
		case webrtc.PeerConnectionStateFailed, webrtc.PeerConnectionStateClosed:
			s.RemoveViewer(viewerID)
		}
	})

	sdpType := webrtc.SDPTypeOffer
	if offer.Type == "answer" {
		sdpType = webrtc.SDPTypeAnswer
	}
	if err = peerConnection.SetRemoteDescription(webrtc.SessionDescription{Type: sdpType, SDP: offer.SDP}); err != nil {
		rtcpCancel()
		_ = peerConnection.Close()
		cleanupPending()
		return nil, err
	}

	answer, err := peerConnection.CreateAnswer(nil)
	if err != nil {
		rtcpCancel()
		_ = peerConnection.Close()
		cleanupPending()
		return nil, err
	}
	if err = peerConnection.SetLocalDescription(answer); err != nil {
		rtcpCancel()
		_ = peerConnection.Close()
		cleanupPending()
		return nil, err
	}

	gatherComplete := webrtc.GatheringCompletePromise(peerConnection)
	<-gatherComplete

	s.mu.Lock()
	if s.generation != gen || !s.enabled || s.inputEnded || s.state == StateEnding || s.state == StateClosed {
		s.mu.Unlock()
		rtcpCancel()
		_ = peerConnection.Close()
		cleanupPending()
		return nil, ErrWebRTCDisabled
	}
	if timer, ok := s.pending[viewerID]; ok {
		timer.Stop()
		delete(s.pending, viewerID)
	}
	if s.maxViewers > 0 && len(s.viewers) >= s.maxViewers {
		s.checkIdleLocked()
		s.mu.Unlock()
		rtcpCancel()
		_ = peerConnection.Close()
		return nil, ErrMaxViewersReached
	}
	s.viewers[viewerID] = &ViewerConnection{
		ID:             viewerID,
		PeerConnection: peerConnection,
		ConnectedAt:    time.Now(),
		ClientIP:       clientIP,
		UserAgent:      userAgent,
		rtcpCancel:     rtcpCancel,
	}
	if s.state == StateIdleGrace {
		s.stopIdleTimerLocked()
		s.state = StateRunning
	}
	total := len(s.viewers)
	s.mu.Unlock()

	log.Infof("WebRTC viewer connected: %s (total: %d)", viewerID, total)
	return &SessionDescription{
		Type: "answer",
		SDP:  forceOpusStereo(peerConnection.LocalDescription().SDP),
	}, nil
}

// drainRTCP reads RTCP packets from an RTPSender so Pion interceptors (NACK,
// sender reports) function properly and PLI feedback is counted.
func (s *SFU) drainRTCP(ctx context.Context, sender *webrtc.RTPSender, isVideo bool) {
	for {
		pkts, _, err := sender.ReadRTCP()
		if err != nil || ctx.Err() != nil {
			return
		}
		if isVideo {
			for _, p := range pkts {
				if _, ok := p.(interface{ PictureLossIndication() }); ok {
					s.pliCount.Add(1)
				}
			}
		}
	}
}

func (s *SFU) scheduleDisconnectRemoval(viewerID string) {
	s.mu.Lock()
	defer s.mu.Unlock()
	if _, exists := s.viewers[viewerID]; !exists {
		return
	}
	if _, already := s.disconnects[viewerID]; already {
		return
	}
	gen := s.generation
	s.disconnects[viewerID] = time.AfterFunc(s.disconnectGrace, func() {
		s.mu.RLock()
		stillSame := s.generation == gen
		s.mu.RUnlock()
		if stillSame {
			s.RemoveViewer(viewerID)
		}
	})
}

func (s *SFU) cancelDisconnectTimer(viewerID string) {
	s.mu.Lock()
	defer s.mu.Unlock()
	if t, ok := s.disconnects[viewerID]; ok {
		t.Stop()
		delete(s.disconnects, viewerID)
	}
}

// forceOpusStereo rewrites an answer SDP so every Opus fmtp advertises stereo.
func forceOpusStereo(sdp string) string {
	lines := strings.Split(sdp, "\n")
	opusPT := map[string]bool{}
	for _, l := range lines {
		t := strings.TrimRight(l, "\r")
		if strings.HasPrefix(t, "a=rtpmap:") && strings.Contains(strings.ToLower(t), " opus/") {
			f := strings.TrimPrefix(t, "a=rtpmap:")
			if i := strings.IndexByte(f, ' '); i > 0 {
				opusPT[f[:i]] = true
			}
		}
	}
	if len(opusPT) == 0 {
		return sdp
	}
	seen := map[string]bool{}
	for i, l := range lines {
		cr := strings.HasSuffix(l, "\r")
		t := strings.TrimRight(l, "\r")
		if strings.HasPrefix(t, "a=fmtp:") {
			f := strings.TrimPrefix(t, "a=fmtp:")
			pt := f
			if j := strings.IndexByte(f, ' '); j > 0 {
				pt = f[:j]
			}
			if opusPT[pt] {
				seen[pt] = true
				if !strings.Contains(t, "stereo=1") {
					t += ";stereo=1;sprop-stereo=1"
				}
			}
		}
		if cr {
			lines[i] = t + "\r"
		} else {
			lines[i] = t
		}
	}
	for pt := range opusPT {
		if seen[pt] {
			continue
		}
		for i, l := range lines {
			if strings.HasPrefix(strings.TrimRight(l, "\r"), "a=rtpmap:"+pt+" ") {
				nl := "a=fmtp:" + pt + " minptime=10;useinbandfec=1;stereo=1;sprop-stereo=1"
				if strings.HasSuffix(l, "\r") {
					nl += "\r"
				}
				lines = append(lines[:i+1], append([]string{nl}, lines[i+1:]...)...)
				break
			}
		}
	}
	return strings.Join(lines, "\n")
}

// AddICECandidate adds an ICE candidate to a viewer's peer connection.
func (s *SFU) AddICECandidate(viewerID string, candidate ICECandidateMessage) error {
	s.mu.RLock()
	viewer, exists := s.viewers[viewerID]
	s.mu.RUnlock()
	if !exists {
		return ErrViewerNotFound
	}
	return viewer.PeerConnection.AddICECandidate(webrtc.ICECandidateInit{
		Candidate:     candidate.Candidate,
		SDPMid:        &candidate.SDPMid,
		SDPMLineIndex: &candidate.SDPMLineIndex,
	})
}

// RemoveViewer detaches a viewer under lock and closes its PeerConnection
// outside the lock to prevent callback deadlocks.
func (s *SFU) RemoveViewer(viewerID string) {
	s.mu.Lock()
	if t, ok := s.disconnects[viewerID]; ok {
		t.Stop()
		delete(s.disconnects, viewerID)
	}
	viewer, exists := s.viewers[viewerID]
	if exists {
		delete(s.viewers, viewerID)
	}
	remaining := len(s.viewers)
	if exists {
		s.checkIdleLocked()
	}
	s.mu.Unlock()

	if exists {
		if viewer.rtcpCancel != nil {
			viewer.rtcpCancel()
		}
		_ = viewer.PeerConnection.Close()
		log.Infof("WebRTC viewer disconnected: %s (total: %d)", viewerID, remaining)
	}
}

// PlayEndClipAndStop preserves the legacy signature targeting the current generation.
func (s *SFU) PlayEndClipAndStop(ffmpegPath, clipPath string) {
	s.PlayEndClipAndStopForGeneration(s.Generation(), ffmpegPath, clipPath)
}

// PlayEndClipAndStopForGeneration plays the end-of-stream clip ONLY if viewers
// are connected for gen, re-using the persistent broadcast tracks via RTP
// continuity relays, then closes viewers and session resources cleanly.
func (s *SFU) PlayEndClipAndStopForGeneration(gen uint64, ffmpegPath, clipPath string) {
	s.mu.Lock()
	if s.generation != gen || s.state == StateClosed {
		s.mu.Unlock()
		return
	}
	s.inputEnded = true
	s.state = StateEnding
	s.stopIdleTimerLocked()
	oldPending := s.pending
	s.pending = make(map[string]*time.Timer)
	oldDisc := s.disconnects
	s.disconnects = make(map[string]*time.Timer)
	enc := s.encoder
	s.encoder = nil
	cache := s.cache
	vr := s.videoRelay
	ar := s.audioRelay
	hasViewers := len(s.viewers) > 0
	clipCtx, clipCancel := context.WithTimeout(context.Background(), defaultEndClipMaxWait)
	s.endClipCancel = clipCancel
	s.mu.Unlock()

	stopTimers(oldPending)
	stopTimers(oldDisc)
	if cache != nil {
		cache.CloseAll()
	}
	if enc != nil {
		enc.Stop()
		s.encoderActive.Store(false)
	}

	if hasViewers && vr != nil && ar != nil && ffmpegPath != "" && clipPath != "" {
		log.Infoln("WebRTC: playing end-of-stream clip to connected viewers")
		clipPipe, err := newMediaPipeline(vr, ar)
		if err == nil {
			if err := clipPipe.startClip(clipCtx, ffmpegPath, clipPath); err == nil {
				select {
				case <-clipPipe.done:
				case <-clipCtx.Done():
				}
			}
			clipPipe.stop()
		}
	}
	clipCancel()

	s.mu.Lock()
	if s.generation != gen {
		s.mu.Unlock()
		return
	}
	s.endClipCancel = nil
	oldPipe := s.pipeline
	s.pipeline = nil
	s.videoTrack = nil
	s.audioTrack = nil
	s.videoRelay = nil
	s.audioRelay = nil
	s.state = StateClosed
	viewers := s.drainViewersLocked()
	s.mu.Unlock()

	if oldPipe != nil {
		oldPipe.stop()
	}
	closeViewers(viewers)
	log.Infof("WebRTC session closed cleanly (gen=%d)", gen)
}

// SetVideoTrack sets the video track to forward to viewers.
func (s *SFU) SetVideoTrack(track *webrtc.TrackLocalStaticRTP) {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.videoTrack = track
	if track != nil {
		s.videoRelay = newRTPRelay(track, 3000)
	}
}

// SetAudioTrack sets the audio track to forward to viewers.
func (s *SFU) SetAudioTrack(track *webrtc.TrackLocalStaticRTP) {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.audioTrack = track
	if track != nil {
		s.audioRelay = newRTPRelay(track, 960)
	}
}

// StartMedia launches a direct FFmpeg→RTP pipeline (kept for standalone tests
// and legacy callers). Production live broadcasts use BeginBroadcast + FeedFLV
// for zero-idle-CPU on-demand encoding.
func (s *SFU) StartMedia(ffmpegPath string, stream io.Reader) error {
	s.mu.Lock()
	if !s.enabled {
		s.mu.Unlock()
		return ErrWebRTCDisabled
	}
	oldPipe := s.pipeline
	s.pipeline = nil
	s.mu.Unlock()

	if oldPipe != nil {
		oldPipe.stop()
	}

	pipe, err := newMediaPipeline(nil, nil)
	if err != nil {
		return err
	}
	if err := pipe.start(ffmpegPath, stream); err != nil {
		pipe.stop()
		return err
	}

	s.mu.Lock()
	s.pipeline = pipe
	s.videoTrack = pipe.videoTrack
	s.audioTrack = pipe.audioTrack
	s.videoRelay = pipe.videoRelay
	s.audioRelay = pipe.audioRelay
	s.inputEnded = false
	s.state = StateRunning
	s.encoderActive.Store(true)
	s.mu.Unlock()
	return nil
}

// StopMedia tears down the media pipeline and clears forwarded tracks.
func (s *SFU) StopMedia() {
	s.mu.Lock()
	oldPipe := s.pipeline
	s.pipeline = nil
	oldEnc := s.encoder
	s.encoder = nil
	s.videoTrack = nil
	s.audioTrack = nil
	s.videoRelay = nil
	s.audioRelay = nil
	s.stopIdleTimerLocked()
	s.state = StateClosed
	s.mu.Unlock()

	if oldEnc != nil {
		oldEnc.Stop()
	}
	if oldPipe != nil {
		oldPipe.stop()
	}
	s.encoderActive.Store(false)
}

// DisconnectAllViewers closes every viewer connection outside the mutex.
func (s *SFU) DisconnectAllViewers() {
	s.mu.Lock()
	viewers := s.drainViewersLocked()
	oldDisc := s.disconnects
	s.disconnects = make(map[string]*time.Timer)
	s.checkIdleLocked()
	s.mu.Unlock()

	stopTimers(oldDisc)
	closeViewers(viewers)
	log.Infoln("WebRTC all viewers disconnected")
}

// Stop stops the media pipeline, cancels timers, and closes all viewers outside lock.
func (s *SFU) Stop() {
	s.mu.Lock()
	s.generation++
	oldEndCancel := s.endClipCancel
	s.endClipCancel = nil
	oldEnc := s.encoder
	s.encoder = nil
	oldPipe := s.pipeline
	s.pipeline = nil
	oldCache := s.cache
	s.cache = nil
	s.parser = nil
	s.stopIdleTimerLocked()
	oldPending := s.pending
	s.pending = make(map[string]*time.Timer)
	oldDisc := s.disconnects
	s.disconnects = make(map[string]*time.Timer)
	s.videoTrack = nil
	s.audioTrack = nil
	s.videoRelay = nil
	s.audioRelay = nil
	s.state = StateClosed
	viewers := s.drainViewersLocked()
	s.mu.Unlock()

	if oldEndCancel != nil {
		oldEndCancel()
	}
	stopTimers(oldPending)
	stopTimers(oldDisc)
	if oldCache != nil {
		oldCache.CloseAll()
	}
	if oldEnc != nil {
		oldEnc.Stop()
	}
	if oldPipe != nil {
		oldPipe.stop()
	}
	s.encoderActive.Store(false)
	closeViewers(viewers)
	log.Infoln("WebRTC SFU stopped")
}

func (s *SFU) drainViewersLocked() []*ViewerConnection {
	out := make([]*ViewerConnection, 0, len(s.viewers))
	for id, v := range s.viewers {
		out = append(out, v)
		delete(s.viewers, id)
	}
	return out
}

func closeViewers(viewers []*ViewerConnection) {
	for _, v := range viewers {
		if v.rtcpCancel != nil {
			v.rtcpCancel()
		}
		_ = v.PeerConnection.Close()
	}
}

func stopTimers(timers map[string]*time.Timer) {
	for _, t := range timers {
		t.Stop()
	}
}

// GetStats returns statistics about WebRTC connections.
func (s *SFU) GetStats() WebRTCStats {
	s.mu.RLock()
	defer s.mu.RUnlock()

	viewers := make([]ViewerStats, 0, len(s.viewers))
	for _, v := range s.viewers {
		viewers = append(viewers, ViewerStats{
			ID:          v.ID,
			ConnectedAt: v.ConnectedAt,
			ClientIP:    v.ClientIP,
		})
	}

	return WebRTCStats{
		Enabled:       s.enabled,
		ViewerCount:   len(s.viewers),
		MaxViewers:    s.maxViewers,
		Viewers:       viewers,
		EncoderActive: s.encoderActive.Load(),
		State:         string(s.state),
	}
}

// WebRTCStats contains statistics about WebRTC streaming.
type WebRTCStats struct {
	Enabled       bool          `json:"enabled"`
	ViewerCount   int           `json:"viewerCount"`
	MaxViewers    int           `json:"maxViewers"`
	Viewers       []ViewerStats `json:"viewers"`
	EncoderActive bool          `json:"encoderActive"`
	State         string        `json:"state"`
}

// ViewerStats contains information about a single viewer.
type ViewerStats struct {
	ID          string    `json:"id"`
	ConnectedAt time.Time `json:"connectedAt"`
	ClientIP    string    `json:"clientIp"`
}
