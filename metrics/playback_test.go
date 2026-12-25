package metrics

import (
	"testing"
	"time"

	"github.com/aoiasakawa/aoitube/core/data"
	"github.com/aoiasakawa/aoitube/models"
)

func setupMetricsTestEnv(t *testing.T) {
	t.Helper()
	dbFile := t.TempDir() + "/metrics_test.db"
	if err := data.SetupPersistence(dbFile); err != nil {
		t.Fatalf("SetupPersistence: %v", err)
	}
	_getStatus = func() models.Status {
		return models.Status{Online: true, ViewerCount: 1}
	}
	ensureMetricsInitialized()
	metrics.m.Lock()
	resetPlaybackStateLocked()
	playbackWasOnline = true
	metrics.m.Unlock()
}

func TestPlaybackErrorAndVariantDeltaSummation(t *testing.T) {
	setupMetricsTestEnv(t)

	RecordPlaybackSample("client-1", PlaybackSample{
		Protocol:              "ll-hls",
		Bandwidth:             floatPtr(5200),
		Latency:               floatPtr(2.4),
		DownloadDuration:      floatPtr(0.65),
		Errors:                1,
		QualityVariantChanges: 2,
	})
	RecordPlaybackSample("client-1", PlaybackSample{
		Protocol:              "ll-hls",
		Bandwidth:             floatPtr(6100),
		Latency:               floatPtr(2.1),
		DownloadDuration:      floatPtr(0.55),
		Errors:                2,
		QualityVariantChanges: 1,
	})

	handlePlaybackPolling()

	errs := GetPlaybackErrorCountOverTime()
	if len(errs) != 1 || errs[0].Value != 3 {
		t.Fatalf("errorCount = %+v, want single bucket with value 3", errs)
	}
	changes := GetQualityVariantChangesOverTime()
	if len(changes) != 1 || changes[0].Value != 3 {
		t.Fatalf("qualityVariantChanges = %+v, want single bucket with value 3", changes)
	}

	// Next tick without new errors must not double-count previous errors.
	handlePlaybackPolling()
	errs = GetPlaybackErrorCountOverTime()
	if len(errs) != 2 || errs[1].Value != 0 {
		t.Fatalf("second tick errorCount = %+v, want second bucket 0", errs)
	}
}

func TestDownloadRateGettersReturnBandwidthNotLatency(t *testing.T) {
	setupMetricsTestEnv(t)

	RecordPlaybackSample("c1", PlaybackSample{
		Protocol:  "ll-hls",
		Bandwidth: floatPtr(1200),
		Latency:   floatPtr(2.2),
	})
	RecordPlaybackSample("c2", PlaybackSample{
		Protocol:  "ll-hls",
		Bandwidth: floatPtr(4800),
		Latency:   floatPtr(3.8),
	})
	handlePlaybackPolling()

	minRate := GetMinimumDownloadRateOverTime()
	maxRate := GetMaximumDownloadRateOverTime()
	if len(minRate) != 1 || minRate[0].Value != 1200 {
		t.Fatalf("GetMinimumDownloadRateOverTime = %+v, want 1200", minRate)
	}
	if len(maxRate) != 1 || maxRate[0].Value != 4800 {
		t.Fatalf("GetMaximumDownloadRateOverTime = %+v, want 4800", maxRate)
	}
}

func TestRepresentationPersistsAfterTick(t *testing.T) {
	setupMetricsTestEnv(t)

	RecordPlaybackSample("c1", PlaybackSample{
		Protocol:  "ll-hls",
		Bandwidth: floatPtr(4500),
	})
	handlePlaybackPolling()

	rep := GetPlaybackMetricsRepresentation()
	if rep != 100 {
		t.Fatalf("representation right after tick = %d, want 100", rep)
	}
}

func TestHealthOverviewSingleViewerAndWebRTCExemption(t *testing.T) {
	setupMetricsTestEnv(t)

	// Configure variants including passthrough (bitrate 0) and 700/2500 kbps.
	if err := data.SetStreamOutputVariants([]models.StreamOutputVariant{
		{Name: "Source", IsVideoPassthrough: true, VideoBitrate: 0},
		{Name: "360p", VideoBitrate: 700},
		{Name: "720p", VideoBitrate: 2500},
	}); err != nil {
		t.Fatalf("SetStreamOutputVariants: %v", err)
	}

	// Single WebRTC viewer receiving 500kbps (< 700*1.15) must NOT be flagged
	// as slow HLS bandwidth because WebRTC receive rate is not link capacity.
	RecordPlaybackSample("rtc-1", PlaybackSample{
		Protocol:  "webrtc",
		Bandwidth: floatPtr(500),
		Latency:   floatPtr(0.35),
	})
	ov := GetStreamHealthOverview()
	if ov == nil {
		t.Fatalf("expected non-nil health overview for 1 reporting viewer")
	}
	if !ov.Healthy || ov.HealthyPercentage != 100 {
		t.Fatalf("WebRTC single viewer health = %+v, want healthy 100%%", ov)
	}
	if len(GetMinimumDownloadDurationsOverTime()) != 0 {
		t.Fatalf("WebRTC must not populate segment download durations")
	}

	// Add slow HLS viewer (500kbps < 700*1.15) and verify health reacts immediately.
	metrics.m.Lock()
	resetPlaybackStateLocked()
	playbackWasOnline = true
	metrics.m.Unlock()

	RecordPlaybackSample("hls-1", PlaybackSample{
		Protocol:  "ll-hls",
		Bandwidth: floatPtr(500),
		Latency:   floatPtr(2.5),
	})
	ov = GetStreamHealthOverview()
	if ov == nil || ov.Healthy || ov.HealthyPercentage != 0 {
		t.Fatalf("slow single HLS viewer health = %+v, want unhealthy 0%%", ov)
	}

	// Expire client beyond TTL -> representation drops to 0.
	metrics.m.Lock()
	c := activePlaybackClients["hls-1"]
	c.UpdatedAt = time.Now().Add(-playbackClientTTL - time.Second)
	activePlaybackClients["hls-1"] = c
	metrics.m.Unlock()
	if rep := GetPlaybackMetricsRepresentation(); rep != 0 {
		t.Fatalf("representation after TTL expiry = %d, want 0", rep)
	}
}
