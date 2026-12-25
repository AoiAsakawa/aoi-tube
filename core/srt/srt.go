package srt

import (
	"bytes"
	"context"
	"crypto/subtle"
	"encoding/binary"
	"errors"
	"fmt"
	"io"
	"math"
	"os/exec"
	"strings"
	"sync"
	"time"

	"github.com/aoiasakawa/aoitube/core/data"
	"github.com/aoiasakawa/aoitube/core/ingest"
	"github.com/aoiasakawa/aoitube/models"
	"github.com/aoiasakawa/aoitube/utils"
	gosrt "github.com/datarhei/gosrt"
	"github.com/nareix/joy5/format/flv/flvio"
	log "github.com/sirupsen/logrus"
)

const (
	// srtReadChunkBytes matches typical MPEG-TS packet multiples (7 * 188 = 1316).
	srtReadChunkBytes = 4096
	// srtQueueCapacity bounds buffered MPEG-TS data (~2 MiB max) so a stalled
	// downstream consumer never causes unbounded memory growth.
	srtQueueCapacity    = 512
	srtBackpressureWait = 2 * time.Second
	srtStatsLogInterval = 30 * time.Second
)

// ServerConfig holds runtime configuration for an encrypted SRT listener.
type ServerConfig struct {
	Addr       string
	Passphrase string
	StreamID   string
	LatencyMS  int
	FFmpegPath string
	OnConnect  func(uint64, *io.PipeReader)
	OnMeta     func(models.Broadcaster)
}

// Start launches the encrypted SRT listener when enabled in persistent config.
// Refuses to start without a valid AES passphrase (10-79 ASCII chars) so
// plaintext SRT ingest is never exposed accidentally.
func Start(setStreamAsConnected func(uint64, *io.PipeReader), setBroadcaster func(models.Broadcaster)) {
	if !data.GetSRTEnabled() {
		return
	}

	passphrase := data.GetSRTPassphrase()
	if len(passphrase) < 10 || len(passphrase) > 79 {
		log.Errorln("SRT is enabled but passphrase is not configured (must be 10-79 ASCII characters); refusing to start unencrypted SRT listener")
		return
	}

	cfg := ServerConfig{
		Addr:       fmt.Sprintf(":%d", data.GetSRTPortNumber()),
		Passphrase: passphrase,
		StreamID:   data.GetSRTStreamID(),
		LatencyMS:  data.GetSRTLatencyMS(),
		FFmpegPath: utils.ValidatedFfmpegPath(data.GetFfMpegPath()),
		OnConnect:  setStreamAsConnected,
		OnMeta:     setBroadcaster,
	}

	ln, err := Listen(cfg)
	if err != nil {
		log.Errorf("Failed to start SRT server on %s: %v", cfg.Addr, err)
		return
	}

	log.Infof("SRT (encrypted, AES-256) is accepting inbound streams on UDP %s (latency=%dms).", ln.Addr().String(), clampLatencyMS(cfg.LatencyMS))
	Serve(context.Background(), ln, cfg)
}

func clampLatencyMS(ms int) int {
	if ms < 120 {
		return 120
	}
	if ms > 2000 {
		return 2000
	}
	return ms
}

// Listen binds an encrypted gosrt listener on cfg.Addr.
func Listen(cfg ServerConfig) (gosrt.Listener, error) {
	if len(cfg.Passphrase) < 10 || len(cfg.Passphrase) > 79 {
		return nil, errors.New("srt passphrase must be 10-79 characters")
	}
	latency := time.Duration(clampLatencyMS(cfg.LatencyMS)) * time.Millisecond

	sc := gosrt.DefaultConfig()
	sc.Passphrase = cfg.Passphrase
	sc.PBKeylen = 32 // AES-256
	sc.EnforcedEncryption = true
	sc.Latency = latency
	sc.ReceiverLatency = latency
	sc.PeerIdleTimeout = 5 * time.Second
	sc.ReceiverBufferSize = 8 << 20
	sc.UDPReceiveBufferSize = 8 << 20
	sc.TooLatePacketDrop = true
	sc.NAKReport = true
	sc.TransmissionType = "live"

	return gosrt.Listen("srt", cfg.Addr, sc)
}

// parseStreamID extracts the logical resource ID and validates publish mode.
// Supports both plain "<id>" and SRT Access Control "#!::r=<res>,m=publish"
// (including optional "live/" prefix). Rejects subscribe/request modes.
func parseStreamID(raw string) (resourceID string, ok bool) {
	s := strings.TrimSpace(raw)
	if s == "" {
		return "", false
	}
	if strings.HasPrefix(s, "#!::") {
		kv := strings.TrimPrefix(s, "#!::")
		var res, mode string
		for _, part := range strings.Split(kv, ",") {
			k, v, found := strings.Cut(part, "=")
			if !found {
				continue
			}
			switch strings.TrimSpace(k) {
			case "r":
				res = strings.TrimSpace(v)
			case "m":
				mode = strings.ToLower(strings.TrimSpace(v))
			}
		}
		if mode != "" && mode != "publish" {
			return "", false
		}
		s = res
	}
	s = strings.TrimPrefix(s, "live/")
	s = strings.TrimPrefix(s, "/")
	if s == "" {
		return "", false
	}
	return s, true
}

func matchStreamID(raw, expected string) bool {
	got, ok := parseStreamID(raw)
	if !ok || expected == "" {
		return false
	}
	return subtle.ConstantTimeCompare([]byte(got), []byte(expected)) == 1
}

// Serve accepts encrypted SRT publisher connections until ctx is canceled or ln closes.
func Serve(ctx context.Context, ln gosrt.Listener, cfg ServerConfig) {
	go func() {
		<-ctx.Done()
		ln.Close()
	}()

	for {
		req, err := ln.Accept2()
		if err != nil {
			if errors.Is(err, gosrt.ErrListenerClosed) || ctx.Err() != nil {
				return
			}
			log.Debugf("SRT accept error: %v", err)
			continue
		}

		// Enforce encryption before accepting any handshake.
		if !req.IsEncrypted() {
			log.Warnf("SRT: rejecting unencrypted connection from %s", req.RemoteAddr())
			req.Reject(gosrt.REJ_UNSECURE)
			continue
		}
		if err := req.SetPassphrase(cfg.Passphrase); err != nil {
			log.Warnf("SRT: rejecting connection from %s (bad passphrase)", req.RemoteAddr())
			req.Reject(gosrt.REJ_BADSECRET)
			continue
		}
		// Never log raw streamid on failure in case a broadcaster mistakenly
		// passed a secret key in the plaintext handshake extension.
		if !matchStreamID(req.StreamId(), cfg.StreamID) {
			log.Warnf("SRT: rejecting connection from %s (invalid streamid)", req.RemoteAddr())
			req.Reject(gosrt.REJ_PEER)
			continue
		}

		conn, err := req.Accept()
		if err != nil {
			log.Debugf("SRT accept finalize error from %s: %v", req.RemoteAddr(), err)
			continue
		}
		go handleConn(ctx, conn, cfg)
	}
}

func handleConn(parentCtx context.Context, conn gosrt.Conn, cfg ServerConfig) {
	ctx, cancel := context.WithCancel(parentCtx)
	var closeOnce sync.Once
	closeConn := func() {
		closeOnce.Do(func() {
			cancel()
			_ = conn.Close()
		})
	}
	defer closeConn()

	gen, ok := ingest.TryAcquire("srt", closeConn)
	if !ok {
		log.Errorf("SRT: stream already running; rejecting inbound stream from %s", conn.RemoteAddr())
		return
	}

	remoteAddr := conn.RemoteAddr().String()
	log.Infof("Inbound SRT (encrypted) stream connected from %s", remoteAddr)

	ffmpegPath := cfg.FFmpegPath
	if ffmpegPath == "" {
		ffmpegPath = utils.ValidatedFfmpegPath("")
	}

	// Zero-transcode MPEG-TS -> FLV remuxer so existing LL-HLS/WebRTC/recording
	// pipeline works unchanged with minimal CPU (<1%).
	// #nosec G204 -- ffmpegPath is validated; arguments are static.
	cmd := exec.CommandContext(ctx, ffmpegPath,
		"-hide_banner",
		"-loglevel", "warning",
		"-probesize", "500000",
		"-analyzeduration", "500000",
		"-fflags", "+genpts+discardcorrupt",
		"-f", "mpegts",
		"-i", "pipe:0",
		"-map", "0:v:0",
		"-map", "0:a:0?",
		"-c:v", "copy",
		"-c:a", "copy",
		"-bsf:a", "aac_adtstoasc",
		"-flvflags", "no_duration_filesize",
		"-flush_packets", "1",
		"-f", "flv",
		"pipe:1",
	)

	ffStdin, err := cmd.StdinPipe()
	if err != nil {
		log.Errorf("SRT: failed to open remux stdin pipe: %v", err)
		ingest.Release(gen)
		return
	}
	ffStdout, err := cmd.StdoutPipe()
	if err != nil {
		_ = ffStdin.Close()
		log.Errorf("SRT: failed to open remux stdout pipe: %v", err)
		ingest.Release(gen)
		return
	}

	if err := cmd.Start(); err != nil {
		_ = ffStdin.Close()
		_ = ffStdout.Close()
		log.Errorf("SRT: failed to start MPEG-TS->FLV remuxer: %v", err)
		ingest.Release(gen)
		return
	}

	// Bounded queue between SRT UDP reader and FFmpeg stdin prevents unbounded
	// memory growth if downstream stalls.
	pktCh := make(chan []byte, srtQueueCapacity)
	var wg sync.WaitGroup

	// FFmpeg stdin writer.
	wg.Add(1)
	go func() {
		defer wg.Done()
		defer ffStdin.Close()
		for {
			select {
			case <-ctx.Done():
				return
			case chunk, ok := <-pktCh:
				if !ok {
					return
				}
				if _, err := ffStdin.Write(chunk); err != nil {
					closeConn()
					return
				}
			}
		}
	}()

	// Track the initial broadcaster metadata so periodic SRT telemetry can
	// publish live measured video bitrate without resetting Time or dimensions.
	var metaMu sync.Mutex
	var lastMeta models.Broadcaster
	hasMeta := false

	// Periodic SRT link telemetry logger + live measured bitrate updater.
	statsDone := make(chan struct{})
	go func() {
		updateTicker := time.NewTicker(5 * time.Second)
		defer updateTicker.Stop()
		ticks := 0
		for {
			select {
			case <-statsDone:
				return
			case <-ctx.Done():
				return
			case <-updateTicker.C:
				ticks++
				var st gosrt.Statistics
				conn.Stats(&st)
				if cfg.OnMeta != nil && st.Instantaneous.MbpsRecvRate > 0 {
					metaMu.Lock()
					if hasMeta {
						totalKbps := int(math.Round(st.Instantaneous.MbpsRecvRate * 1000.0))
						videoKbps := totalKbps - lastMeta.StreamDetails.AudioBitrate
						if videoKbps < 0 {
							videoKbps = totalKbps
						}
						if videoKbps > 0 {
							lastMeta.StreamDetails.VideoBitrate = videoKbps
							snapshot := lastMeta
							metaMu.Unlock()
							cfg.OnMeta(snapshot)
						} else {
							metaMu.Unlock()
						}
					} else {
						metaMu.Unlock()
					}
				}
				if ticks%6 == 0 { // Log every 30s
					log.Infof("SRT stats: rtt=%.1fms recv=%.2fMbps loss=%d retrans=%d drop=%d late=%d undecrypt=%d",
						st.Instantaneous.MsRTT,
						st.Instantaneous.MbpsRecvRate,
						st.Accumulated.PktRecvLoss,
						st.Accumulated.PktRecvRetrans,
						st.Accumulated.PktRecvDrop,
						st.Accumulated.PktRecvLate,
						st.Accumulated.PktRecvUndecrypt,
					)
				}
			}
		}
	}()

	// FLV stdout pipe -> metadata inspector -> existing pipeline.
	pipeReader, pipeWriter := io.Pipe()
	connected := false
	onMetaTracked := func(b models.Broadcaster) {
		metaMu.Lock()
		lastMeta = b
		hasMeta = true
		metaMu.Unlock()
		if cfg.OnMeta != nil {
			cfg.OnMeta(b)
		}
	}
	wg.Add(1)
	go func() {
		defer wg.Done()
		defer pipeWriter.Close()
		forwardFLVWithMeta(ffStdout, pipeWriter, remoteAddr, onMetaTracked, closeConn)
	}()

	if cfg.OnConnect != nil {
		cfg.OnConnect(gen, pipeReader)
		connected = true
	}

	// SRT read loop.
	buf := make([]byte, srtReadChunkBytes)
	for {
		if ctx.Err() != nil {
			break
		}
		_ = conn.SetReadDeadline(time.Now().Add(5 * time.Second))
		n, err := conn.Read(buf)
		if n > 0 {
			chunk := make([]byte, n)
			copy(chunk, buf[:n])
			select {
			case pktCh <- chunk:
			default:
				// Bounded backpressure window before tearing down stalled ingest.
				timer := time.NewTimer(srtBackpressureWait)
				select {
				case pktCh <- chunk:
					timer.Stop()
				case <-ctx.Done():
					timer.Stop()
					err = ctx.Err()
				case <-timer.C:
					log.Warnln("SRT: downstream remuxer stalled; disconnecting ingest")
					err = errors.New("srt downstream backpressure timeout")
				}
			}
		}
		if err != nil {
			if !errors.Is(err, io.EOF) && ctx.Err() == nil {
				log.Debugf("SRT read ended from %s: %v (reason=%v)", remoteAddr, err, conn.CloseReason())
			}
			break
		}
	}

	close(pktCh)
	close(statsDone)
	closeConn()

	// Wait briefly for FFmpeg to exit gracefully before forcing kill.
	waitDone := make(chan struct{})
	go func() {
		_ = cmd.Wait()
		close(waitDone)
	}()
	select {
	case <-waitDone:
	case <-time.After(2 * time.Second):
		if cmd.Process != nil {
			_ = cmd.Process.Kill()
		}
		<-waitDone
	}

	wg.Wait()
	if !connected {
		_ = pipeReader.Close()
		ingest.Release(gen)
	}
	log.Infof("Inbound SRT stream disconnected from %s (reason=%v)", remoteAddr, conn.CloseReason())
}

// forwardFLVWithMeta copies FLV bytes from src to dst while inspecting the
// initial header and AMF0 onMetaData tag to populate Broadcaster metadata and
// reject unsupported non-H.264 video codecs.
func forwardFLVWithMeta(src io.Reader, dst io.Writer, remoteAddr string, onMeta func(models.Broadcaster), onUnsupported func()) {
	const flvHeaderSize = 9
	var header [flvHeaderSize + 4]byte
	if _, err := io.ReadFull(src, header[:]); err != nil {
		return
	}
	if _, err := dst.Write(header[:]); err != nil {
		return
	}

	metaSent := false
	codecChecked := false
	var tagHeader [11]byte
	var prevSize [4]byte

	for {
		if _, err := io.ReadFull(src, tagHeader[:]); err != nil {
			return
		}
		tagType := tagHeader[0]
		dataSize := int(tagHeader[1])<<16 | int(tagHeader[2])<<8 | int(tagHeader[3])
		if dataSize < 0 || dataSize > 16<<20 {
			log.Warnf("SRT: invalid FLV tag size %d; ending stream", dataSize)
			return
		}
		payload := make([]byte, dataSize)
		if dataSize > 0 {
			if _, err := io.ReadFull(src, payload); err != nil {
				return
			}
		}
		if _, err := io.ReadFull(src, prevSize[:]); err != nil {
			return
		}

		// Inspect script metadata once for broadcaster dimensions/fps/bitrate.
		if !metaSent && tagType == flvio.TAG_AMF0 && onMeta != nil {
			if b, ok := broadcasterFromAMF0(payload, remoteAddr); ok {
				metaSent = true
				onMeta(b)
			}
		}
		// Reject non-H.264 video codecs explicitly (e.g. HEVC).
		if !codecChecked && tagType == flvio.TAG_VIDEO && len(payload) > 0 {
			codecChecked = true
			codecID := payload[0] & 0x0f
			if codecID != flvio.VIDEO_H264 {
				log.Errorf("SRT: unsupported video codec id=%d (only H.264/AVC is supported); disconnecting", codecID)
				if onUnsupported != nil {
					onUnsupported()
				}
				return
			}
		}

		if _, err := dst.Write(tagHeader[:]); err != nil {
			return
		}
		if len(payload) > 0 {
			if _, err := dst.Write(payload); err != nil {
				return
			}
		}
		if _, err := dst.Write(prevSize[:]); err != nil {
			return
		}
	}
}

func broadcasterFromAMF0(payload []byte, remoteAddr string) (models.Broadcaster, bool) {
	vals, err := flvio.ParseAMFVals(payload, false)
	if err != nil || len(vals) == 0 {
		return models.Broadcaster{}, false
	}
	var m flvio.AMFMap
	for _, v := range vals {
		if amfMap, ok := v.(flvio.AMFMap); ok {
			m = amfMap
			break
		}
	}
	if len(m) == 0 {
		return models.Broadcaster{}, false
	}

	toFloat := func(v interface{}) float64 {
		switch n := v.(type) {
		case float64:
			return n
		case int:
			return float64(n)
		case int64:
			return float64(n)
		default:
			return 0
		}
	}
	getField := func(name string) interface{} {
		for _, kv := range m {
			if kv.K == name {
				return kv.V
			}
		}
		return nil
	}

	width := int(toFloat(getField("width")))
	height := int(toFloat(getField("height")))
	fps := float32(toFloat(getField("framerate")))
	vBitrate := int(toFloat(getField("videodatarate")))
	aBitrate := int(toFloat(getField("audiodatarate")))
	hasAudio := getField("audiocodecid") != nil

	vCodec := "H.264"
	if vc := getField("videocodecid"); vc != nil {
		if int(toFloat(vc)) != flvio.VIDEO_H264 {
			vCodec = fmt.Sprintf("codec-%v", vc)
		}
	}
	aCodec := "No audio"
	if hasAudio {
		aCodec = "AAC"
	}

	// Ensure even non-empty bytes are safe in case of unexpected metadata.
	if width == 0 && height == 0 && fps == 0 && vBitrate == 0 {
		return models.Broadcaster{}, false
	}
	_ = binary.BigEndian
	_ = bytes.Equal

	return models.Broadcaster{
		RemoteAddr: remoteAddr,
		Time:       time.Now(),
		StreamDetails: models.InboundStreamDetails{
			Width:          width,
			Height:         height,
			VideoBitrate:   vBitrate,
			VideoCodec:     vCodec,
			VideoFramerate: fps,
			AudioBitrate:   aBitrate,
			AudioCodec:     aCodec,
			Encoder:        "SRT (encrypted)",
			VideoOnly:      !hasAudio,
		},
	}, true
}
