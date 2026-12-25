package webrtc

import (
	"bytes"
	"encoding/binary"
	"errors"
	"testing"
)

func buildFLVHeader() []byte {
	hdr := make([]byte, 13)
	copy(hdr[0:3], "FLV")
	hdr[3] = 1
	hdr[4] = 0x05 // audio + video
	binary.BigEndian.PutUint32(hdr[5:9], 9)
	binary.BigEndian.PutUint32(hdr[9:13], 0)
	return hdr
}

func buildFLVTag(tagType uint8, ts uint32, payload []byte) []byte {
	n := len(payload)
	out := make([]byte, 11+n+4)
	out[0] = tagType
	out[1] = byte(n >> 16)
	out[2] = byte(n >> 8)
	out[3] = byte(n)
	out[4] = byte(ts >> 16)
	out[5] = byte(ts >> 8)
	out[6] = byte(ts)
	out[7] = byte(ts >> 24)
	copy(out[11:11+n], payload)
	binary.BigEndian.PutUint32(out[11+n:], uint32(11+n))
	return out
}

func TestFLVParserSplitReadsAndGOPCache(t *testing.T) {
	cache := NewGOPCache()
	parser := NewFLVParser(cache)

	var stream bytes.Buffer
	stream.Write(buildFLVHeader())
	stream.Write(buildFLVTag(flvTagTypeScript, 0, []byte{0x02, 0x00, 0x00}))
	stream.Write(buildFLVTag(flvTagTypeVideo, 0, []byte{0x17, 0x00, 0x00, 0x00, 0x00, 0x01})) // AVC seq hdr
	stream.Write(buildFLVTag(flvTagTypeAudio, 0, []byte{0xaf, 0x00, 0x11, 0x90}))             // AAC seq hdr
	stream.Write(buildFLVTag(flvTagTypeVideo, 100, []byte{0x17, 0x01, 0x00, 0x00, 0x00, 0xaa}))
	stream.Write(buildFLVTag(flvTagTypeVideo, 133, []byte{0x27, 0x01, 0x00, 0x00, 0x00, 0xbb}))
	stream.Write(buildFLVTag(flvTagTypeAudio, 140, []byte{0xaf, 0x01, 0xcc}))

	// Feed 3 bytes at a time to exercise arbitrary chunk splitting.
	all := stream.Bytes()
	for i := 0; i < len(all); i += 3 {
		end := i + 3
		if end > len(all) {
			end = len(all)
		}
		if err := parser.Feed(all[i:end]); err != nil {
			t.Fatalf("Feed failed at offset %d: %v", i, err)
		}
	}

	snap, sub := cache.Subscribe()
	defer cache.Unsubscribe(sub)

	if len(snap.Header) != 13 {
		t.Fatalf("header len = %d, want 13", len(snap.Header))
	}
	if snap.AVCConfig == nil || !snap.AVCConfig.IsSeqHdr {
		t.Fatal("missing AVC sequence header")
	}
	if snap.AACConfig == nil || !snap.AACConfig.IsSeqHdr {
		t.Fatal("missing AAC sequence header")
	}
	if len(snap.Tags) != 3 || !snap.Tags[0].Keyframe {
		t.Fatalf("unexpected GOP tags: len=%d firstKey=%v", len(snap.Tags), len(snap.Tags) > 0 && snap.Tags[0].Keyframe)
	}

	// Next live tag must appear strictly after watermark on subscriber.
	if err := parser.Feed(buildFLVTag(flvTagTypeVideo, 166, []byte{0x27, 0x01, 0x00, 0x00, 0x00, 0xdd})); err != nil {
		t.Fatalf("Feed live tag: %v", err)
	}
	got := <-sub.C()
	if got.Seq != snap.Watermark+1 || got.Timestamp != 166 {
		t.Fatalf("live tag seq=%d ts=%d, want seq=%d ts=166", got.Seq, got.Timestamp, snap.Watermark+1)
	}
}

func TestFLVParserOversizedTagAndCapEnforcement(t *testing.T) {
	cache := NewGOPCache()
	parser := NewFLVParser(cache)
	if err := parser.Feed(buildFLVHeader()); err != nil {
		t.Fatal(err)
	}

	// Oversized tag header must return ErrFLVTagTooLarge immediately.
	bad := make([]byte, 11)
	bad[0] = flvTagTypeVideo
	tooBig := maxFLVTagSize + 1
	bad[1] = byte(tooBig >> 16)
	bad[2] = byte(tooBig >> 8)
	bad[3] = byte(tooBig)
	if err := parser.Feed(bad); !errors.Is(err, ErrFLVTagTooLarge) {
		t.Fatalf("got err=%v, want ErrFLVTagTooLarge", err)
	}

	// Duration cap (> 3000ms without new IDR) clears incomplete GOP.
	cache.AppendTag(&FLVTag{Type: flvTagTypeVideo, Timestamp: 1000, Keyframe: true, Raw: make([]byte, 16)})
	cache.AppendTag(&FLVTag{Type: flvTagTypeVideo, Timestamp: 4500, Keyframe: false, Raw: make([]byte, 16)})
	if b, n, _ := cache.Stats(); b != 0 || n != 0 {
		t.Fatalf("expected GOP dropped on duration cap, got bytes=%d tags=%d", b, n)
	}
}
