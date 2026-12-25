package webrtc

import (
	"encoding/binary"
	"errors"
	"sync"
)

const (
	flvTagTypeAudio  uint8 = 8
	flvTagTypeVideo  uint8 = 9
	flvTagTypeScript uint8 = 18

	// Bounds to prevent unbounded memory growth on high-bitrate or IDR-less inputs.
	maxFLVTagSize     = 8 * 1024 * 1024 // 8 MiB single tag cap
	maxGOPCacheBytes  = 8 * 1024 * 1024 // 8 MiB GOP cache cap
	maxGOPDurationMS  = uint32(3000)    // 3 seconds max GOP span
	subscriberBufSize = 512             // bounded per-subscriber FLV tag queue
)

var (
	ErrFLVTagTooLarge  = errors.New("flv tag exceeds maximum allowed size")
	ErrFLVInvalidHdr   = errors.New("invalid flv header")
	ErrFLVInvalidPrev  = errors.New("invalid flv previous tag size")
)

// FLVTag holds one complete, boundary-validated FLV tag (header + payload +
// trailing 4-byte PreviousTagSize).
type FLVTag struct {
	Seq       uint64
	Type      uint8
	Timestamp uint32 // 32-bit FLV timestamp (ms)
	Keyframe  bool
	IsSeqHdr  bool
	Raw       []byte // full wire bytes: 11-byte header + data + 4-byte PreviousTagSize
}

// RebasedBytes returns a copy of the tag's wire bytes with its timestamp set to
// ts (preserving stream ID and payload).
func (t *FLVTag) RebasedBytes(ts uint32) []byte {
	out := make([]byte, len(t.Raw))
	copy(out, t.Raw)
	if len(out) >= 8 {
		out[4] = byte(ts >> 16)
		out[5] = byte(ts >> 8)
		out[6] = byte(ts)
		out[7] = byte(ts >> 24)
	}
	return out
}

// GOPSnapshot is an immutable snapshot captured atomically with a live
// subscriber watermark so starting an encoder never misses or duplicates tags.
type GOPSnapshot struct {
	Header    []byte
	Metadata  *FLVTag
	AVCConfig *FLVTag
	AACConfig *FLVTag
	Tags      []*FLVTag
	Watermark uint64
}

// GOPSubscriber receives strictly tag-aligned FLV tags after Watermark.
type GOPSubscriber struct {
	ch       chan *FLVTag
	overflow bool
	closed   bool
	mu       sync.Mutex
}

// C returns the channel of incoming FLV tags. It is closed when the subscriber
// is removed or overflows.
func (s *GOPSubscriber) C() <-chan *FLVTag {
	return s.ch
}

// Overflowed reports whether this subscriber fell behind and was disconnected
// for clean IDR resynchronization (arbitrary bytes are never dropped).
func (s *GOPSubscriber) Overflowed() bool {
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.overflow
}

func (s *GOPSubscriber) trySend(tag *FLVTag) bool {
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.closed {
		return false
	}
	select {
	case s.ch <- tag:
		return true
	default:
		s.overflow = true
		s.closed = true
		close(s.ch)
		return false
	}
}

func (s *GOPSubscriber) close() {
	s.mu.Lock()
	defer s.mu.Unlock()
	if !s.closed {
		s.closed = true
		close(s.ch)
	}
}

// GOPCache maintains the FLV header, latest sequence headers, and the current
// GOP of complete FLV tags, plus atomic fan-out to active WebRTC encoder
// subscribers.
type GOPCache struct {
	mu          sync.RWMutex
	header      []byte
	metadata    *FLVTag
	avcConfig   *FLVTag
	aacConfig   *FLVTag
	tags        []*FLVTag
	bytes       int
	nextSeq     uint64
	subscribers map[*GOPSubscriber]struct{}
}

// NewGOPCache creates an empty GOPCache.
func NewGOPCache() *GOPCache {
	return &GOPCache{
		subscribers: make(map[*GOPSubscriber]struct{}),
	}
}

// SetHeader records the FLV header (9 bytes + optional extension + 4-byte PreviousTagSize0).
func (c *GOPCache) SetHeader(hdr []byte) {
	cp := make([]byte, len(hdr))
	copy(cp, hdr)
	c.mu.Lock()
	c.header = cp
	c.mu.Unlock()
}

// AppendTag stores a complete FLV tag in the cache and fans it out to all
// live subscribers without ever splitting a tag boundary.
func (c *GOPCache) AppendTag(tag *FLVTag) {
	c.mu.Lock()
	c.nextSeq++
	tag.Seq = c.nextSeq

	switch tag.Type {
	case flvTagTypeScript:
		c.metadata = tag
	case flvTagTypeVideo:
		if tag.IsSeqHdr {
			c.avcConfig = tag
			// SPS/PPS changed: invalidate old GOP so subscribers never mix configs.
			c.tags = nil
			c.bytes = 0
		} else if tag.Keyframe {
			c.tags = []*FLVTag{tag}
			c.bytes = len(tag.Raw)
		} else if len(c.tags) > 0 {
			c.appendGOPTagLocked(tag)
		}
	case flvTagTypeAudio:
		if tag.IsSeqHdr {
			c.aacConfig = tag
		} else if len(c.tags) > 0 {
			c.appendGOPTagLocked(tag)
		}
	}

	var dead []*GOPSubscriber
	for sub := range c.subscribers {
		if !sub.trySend(tag) {
			dead = append(dead, sub)
		}
	}
	for _, sub := range dead {
		delete(c.subscribers, sub)
	}
	c.mu.Unlock()
}

func (c *GOPCache) appendGOPTagLocked(tag *FLVTag) {
	// Enforce both byte and duration caps: if exceeded, drop the incomplete GOP
	// and wait for the next IDR keyframe instead of keeping broken dependencies.
	firstTS := c.tags[0].Timestamp
	durExceeded := tag.Timestamp >= firstTS && (tag.Timestamp-firstTS) > maxGOPDurationMS
	if durExceeded || c.bytes+len(tag.Raw) > maxGOPCacheBytes {
		c.tags = nil
		c.bytes = 0
		return
	}
	c.tags = append(c.tags, tag)
	c.bytes += len(tag.Raw)
}

// Subscribe atomically captures the latest GOP snapshot and registers a live
// subscriber that receives strictly every tag with Seq > snapshot.Watermark.
func (c *GOPCache) Subscribe() (GOPSnapshot, *GOPSubscriber) {
	c.mu.Lock()
	defer c.mu.Unlock()

	sub := &GOPSubscriber{
		ch: make(chan *FLVTag, subscriberBufSize),
	}
	c.subscribers[sub] = struct{}{}

	var hdrCopy []byte
	if len(c.header) > 0 {
		hdrCopy = make([]byte, len(c.header))
		copy(hdrCopy, c.header)
	}
	var tagsCopy []*FLVTag
	if len(c.tags) > 0 {
		tagsCopy = make([]*FLVTag, len(c.tags))
		copy(tagsCopy, c.tags)
	}
	snap := GOPSnapshot{
		Header:    hdrCopy,
		Metadata:  c.metadata,
		AVCConfig: c.avcConfig,
		AACConfig: c.aacConfig,
		Tags:      tagsCopy,
		Watermark: c.nextSeq,
	}
	return snap, sub
}

// Unsubscribe detaches and closes a subscriber.
func (c *GOPCache) Unsubscribe(sub *GOPSubscriber) {
	if sub == nil {
		return
	}
	c.mu.Lock()
	delete(c.subscribers, sub)
	c.mu.Unlock()
	sub.close()
}

// CloseAll disconnects all active subscribers (called on broadcast end).
func (c *GOPCache) CloseAll() {
	c.mu.Lock()
	subs := make([]*GOPSubscriber, 0, len(c.subscribers))
	for sub := range c.subscribers {
		subs = append(subs, sub)
		delete(c.subscribers, sub)
	}
	c.mu.Unlock()
	for _, sub := range subs {
		sub.close()
	}
}

// Stats returns the current cached GOP bytes and tag count.
func (c *GOPCache) Stats() (bytes, tags int, hasHeader bool) {
	c.mu.RLock()
	defer c.mu.RUnlock()
	return c.bytes, len(c.tags), len(c.header) > 0
}

// FLVParser incrementally parses raw byte chunks into complete FLV tags and
// pushes them into a GOPCache. Arbitrary Read()/Write() chunk boundaries are
// handled cleanly.
type FLVParser struct {
	cache     *GOPCache
	buf       []byte
	headerGot bool
	headerLen int
}

// NewFLVParser returns a parser feeding complete FLV tags into cache.
func NewFLVParser(cache *GOPCache) *FLVParser {
	return &FLVParser{cache: cache}
}

// Reset discards buffered partial bytes so parsing can recover cleanly after
// an upstream discontinuity (waiting for the next FLV header or valid tag).
func (p *FLVParser) Reset() {
	p.buf = nil
}

// Feed consumes raw FLV bytes and emits every complete header/tag parsed.
func (p *FLVParser) Feed(chunk []byte) error {
	if len(chunk) == 0 {
		return nil
	}
	p.buf = append(p.buf, chunk...)

	for {
		if !p.headerGot {
			if len(p.buf) < 9 {
				return nil
			}
			if p.buf[0] != 'F' || p.buf[1] != 'L' || p.buf[2] != 'V' {
				return ErrFLVInvalidHdr
			}
			dataOffset := int(binary.BigEndian.Uint32(p.buf[5:9]))
			if dataOffset < 9 || dataOffset > 4096 {
				return ErrFLVInvalidHdr
			}
			totalHdr := dataOffset + 4 // includes PreviousTagSize0
			if len(p.buf) < totalHdr {
				return nil
			}
			p.headerLen = totalHdr
			p.cache.SetHeader(p.buf[:totalHdr])
			p.buf = p.buf[totalHdr:]
			p.headerGot = true
			continue
		}

		if len(p.buf) < 11 {
			return nil
		}
		tagType := p.buf[0]
		dataSize := int(p.buf[1])<<16 | int(p.buf[2])<<8 | int(p.buf[3])
		if dataSize < 0 || dataSize > maxFLVTagSize {
			p.buf = nil
			return ErrFLVTagTooLarge
		}
		totalLen := 11 + dataSize + 4
		if len(p.buf) < totalLen {
			return nil
		}

		ts := uint32(p.buf[4])<<16 | uint32(p.buf[5])<<8 | uint32(p.buf[6]) | (uint32(p.buf[7]) << 24)
		raw := make([]byte, totalLen)
		copy(raw, p.buf[:totalLen])
		p.buf = p.buf[totalLen:]

		// Compact buffer when drained to release large backing arrays.
		if len(p.buf) == 0 {
			p.buf = nil
		}

		payload := raw[11 : 11+dataSize]
		keyframe, isSeqHdr := classifyFLVPayload(tagType, payload)

		p.cache.AppendTag(&FLVTag{
			Type:      tagType,
			Timestamp: ts,
			Keyframe:  keyframe,
			IsSeqHdr:  isSeqHdr,
			Raw:       raw,
		})
	}
}

func classifyFLVPayload(tagType uint8, payload []byte) (keyframe, isSeqHdr bool) {
	switch tagType {
	case flvTagTypeVideo:
		if len(payload) < 2 {
			return false, false
		}
		frameType := (payload[0] >> 4) & 0x0f
		codecID := payload[0] & 0x0f
		if codecID == 7 { // AVC (H.264)
			avcPacketType := payload[1]
			if avcPacketType == 0 {
				return false, true
			}
			return frameType == 1 && avcPacketType == 1, false
		}
		return frameType == 1, false
	case flvTagTypeAudio:
		if len(payload) < 2 {
			return false, false
		}
		soundFormat := (payload[0] >> 4) & 0x0f
		if soundFormat == 10 && payload[1] == 0 { // AAC sequence header
			return false, true
		}
	}
	return false, false
}
