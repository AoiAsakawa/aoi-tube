package metrics

import (
	"math"
	"time"

	"github.com/aoiasakawa/aoitube/utils"
)

const (
	playbackClientTTL        = 45 * time.Second
	playbackErrorWindow      = 60 * time.Second
	maxPlaybackHistoryValues = 240 // 1 hour at 15s intervals
)

// PlaybackSample represents a single validated client telemetry report.
// Optional numeric pointers distinguish omitted/unmeasured fields (nil) from 0.
type PlaybackSample struct {
	Protocol              string
	Bandwidth             *float64
	Latency               *float64
	DownloadDuration      *float64
	Errors                float64
	QualityVariantChanges float64
}

// CurrentPlaybackSnapshot holds live values derived from active clients in the
// rolling window so dashboards update immediately without waiting for a tick.
type CurrentPlaybackSnapshot struct {
	ReportingViewers       int      `json:"reportingViewers"`
	MedianBandwidth        *float64 `json:"medianBandwidth,omitempty"`
	MedianLatency          *float64 `json:"medianLatency,omitempty"`
	MedianDownloadDuration *float64 `json:"medianDownloadDuration,omitempty"`
	RecentErrors           float64  `json:"recentErrors"`
	RecentQualityChanges   float64  `json:"recentQualityChanges"`
	Protocols              []string `json:"protocols"`
}

type playbackClientSnapshot struct {
	UpdatedAt        time.Time
	Protocol         string
	Bandwidth        *float64
	Latency          *float64
	DownloadDuration *float64
}

type clientErrorEvent struct {
	At       time.Time
	ClientID string
	Count    float64
}

type clientVariantChangeEvent struct {
	At       time.Time
	ClientID string
	Count    float64
}

var (
	activePlaybackClients        = map[string]playbackClientSnapshot{}
	pendingErrorCounts           = map[string]float64{}
	pendingQualityVariantChanges = map[string]float64{}
	recentErrorEvents            = []clientErrorEvent{}
	recentVariantChangeEvents    = []clientVariantChangeEvent{}
	playbackWasOnline            = false
)

func floatPtr(v float64) *float64 {
	c := v
	return &c
}

func appendCapped(series []TimestampedValue, val TimestampedValue) []TimestampedValue {
	series = append(series, val)
	if len(series) > maxPlaybackHistoryValues {
		series = series[len(series)-maxPlaybackHistoryValues:]
	}
	return series
}

func ensureMetricsInitialized() {
	if metrics == nil {
		metrics = new(CollectedMetrics)
	}
}

func resetPlaybackStateLocked() {
	activePlaybackClients = map[string]playbackClientSnapshot{}
	pendingErrorCounts = map[string]float64{}
	pendingQualityVariantChanges = map[string]float64{}
	recentErrorEvents = nil
	recentVariantChangeEvents = nil
	if metrics != nil {
		metrics.errorCount = nil
		metrics.lowestBitrate = nil
		metrics.medianBitrate = nil
		metrics.highestBitrate = nil
		metrics.medianSegmentDownloadSeconds = nil
		metrics.minimumSegmentDownloadSeconds = nil
		metrics.maximumSegmentDownloadSeconds = nil
		metrics.minimumLatency = nil
		metrics.maximumLatency = nil
		metrics.medianLatency = nil
		metrics.qualityVariantChanges = nil
		metrics.streamHealthOverview = nil
	}
}

func prunePlaybackStateLocked(now time.Time) {
	clientCutoff := now.Add(-playbackClientTTL)
	for id, c := range activePlaybackClients {
		if c.UpdatedAt.Before(clientCutoff) {
			delete(activePlaybackClients, id)
		}
	}

	windowCutoff := now.Add(-playbackErrorWindow)
	keptErr := recentErrorEvents[:0]
	for _, ev := range recentErrorEvents {
		if !ev.At.Before(windowCutoff) {
			keptErr = append(keptErr, ev)
		}
	}
	recentErrorEvents = keptErr

	keptChanges := recentVariantChangeEvents[:0]
	for _, ev := range recentVariantChangeEvents {
		if !ev.At.Before(windowCutoff) {
			keptChanges = append(keptChanges, ev)
		}
	}
	recentVariantChangeEvents = keptChanges
}

func isOnline() bool {
	if _getStatus == nil {
		return false
	}
	return _getStatus().Online
}

func knownViewerCount() int {
	if _getStatus == nil {
		return 0
	}
	return _getStatus().ViewerCount
}

// RecordPlaybackSample records a validated playback telemetry sample for a
// client, updates the live snapshot immediately, and refreshes health status.
func RecordPlaybackSample(clientID string, sample PlaybackSample) {
	ensureMetricsInitialized()
	metrics.m.Lock()
	defer metrics.m.Unlock()

	now := time.Now()
	online := isOnline()
	if online && !playbackWasOnline {
		resetPlaybackStateLocked()
	}
	playbackWasOnline = online

	prunePlaybackStateLocked(now)

	snap := activePlaybackClients[clientID]
	snap.UpdatedAt = now
	if sample.Protocol != "" {
		snap.Protocol = sample.Protocol
	} else if snap.Protocol == "" {
		snap.Protocol = "hls"
	}
	if sample.Bandwidth != nil {
		snap.Bandwidth = floatPtr(*sample.Bandwidth)
	}
	if sample.Latency != nil {
		snap.Latency = floatPtr(*sample.Latency)
	}
	if sample.DownloadDuration != nil {
		snap.DownloadDuration = floatPtr(*sample.DownloadDuration)
	}
	activePlaybackClients[clientID] = snap

	if sample.Errors > 0 {
		pendingErrorCounts[clientID] += sample.Errors
		recentErrorEvents = append(recentErrorEvents, clientErrorEvent{
			At:       now,
			ClientID: clientID,
			Count:    sample.Errors,
		})
	}
	if sample.QualityVariantChanges > 0 {
		pendingQualityVariantChanges[clientID] += sample.QualityVariantChanges
		recentVariantChangeEvents = append(recentVariantChangeEvents, clientVariantChangeEvent{
			At:       now,
			ClientID: clientID,
			Count:    sample.QualityVariantChanges,
		})
	}

	if online {
		generateStreamHealthOverviewLocked(now)
	}
}

func handlePlaybackPolling() {
	ensureMetricsInitialized()
	metrics.m.Lock()
	defer metrics.m.Unlock()

	now := time.Now()
	online := isOnline()
	if online && !playbackWasOnline {
		resetPlaybackStateLocked()
	}
	playbackWasOnline = online

	prunePlaybackStateLocked(now)

	if !online {
		metrics.streamHealthOverview = nil
		pendingErrorCounts = map[string]float64{}
		pendingQualityVariantChanges = map[string]float64{}
		return
	}

	// Update health overview before draining pending tick counters.
	generateStreamHealthOverviewLocked(now)

	if len(activePlaybackClients) == 0 && len(pendingErrorCounts) == 0 && len(pendingQualityVariantChanges) == 0 {
		return
	}

	collectPlaybackErrorCountLocked(now)
	collectQualityVariantChangesLocked(now)
	collectLatencyValuesLocked(now)
	collectSegmentDownloadDurationLocked(now)
	collectBandwidthLocked(now)
}

// RegisterPlaybackErrorCount accumulates error counts for the client.
func RegisterPlaybackErrorCount(clientID string, count float64) {
	if count <= 0 {
		return
	}
	RecordPlaybackSample(clientID, PlaybackSample{Errors: count})
}

// RegisterQualityVariantChangesCount accumulates quality variant changes.
func RegisterQualityVariantChangesCount(clientID string, count float64) {
	if count <= 0 {
		return
	}
	RecordPlaybackSample(clientID, PlaybackSample{QualityVariantChanges: count})
}

// RegisterPlayerBandwidth records the client's latest bandwidth estimate (kbps).
func RegisterPlayerBandwidth(clientID string, kbps float64) {
	if kbps <= 0 {
		return
	}
	RecordPlaybackSample(clientID, PlaybackSample{Bandwidth: floatPtr(kbps)})
}

// RegisterPlayerLatency records the client's latest latency estimate (seconds).
func RegisterPlayerLatency(clientID string, seconds float64) {
	if seconds < 0 {
		return
	}
	RecordPlaybackSample(clientID, PlaybackSample{Latency: floatPtr(seconds)})
}

// RegisterPlayerSegmentDownloadDuration records the client's latest segment download duration (seconds).
func RegisterPlayerSegmentDownloadDuration(clientID string, seconds float64) {
	if seconds <= 0 {
		return
	}
	RecordPlaybackSample(clientID, PlaybackSample{DownloadDuration: floatPtr(seconds)})
}

func collectPlaybackErrorCountLocked(now time.Time) {
	valueSlice := utils.Float64MapToSlice(pendingErrorCounts)
	count := utils.Sum(valueSlice)
	pendingErrorCounts = map[string]float64{}

	metrics.errorCount = appendCapped(metrics.errorCount, TimestampedValue{
		Time:  now,
		Value: count,
	})

	if playbackErrorCount != nil {
		playbackErrorCount.Set(count)
	}
}

func collectQualityVariantChangesLocked(now time.Time) {
	valueSlice := utils.Float64MapToSlice(pendingQualityVariantChanges)
	count := utils.Sum(valueSlice)
	pendingQualityVariantChanges = map[string]float64{}

	metrics.qualityVariantChanges = appendCapped(metrics.qualityVariantChanges, TimestampedValue{
		Time:  now,
		Value: count,
	})
}

func collectSegmentDownloadDurationLocked(now time.Time) {
	var vals []float64
	for _, c := range activePlaybackClients {
		if c.DownloadDuration != nil && c.Protocol != "webrtc" {
			vals = append(vals, *c.DownloadDuration)
		}
	}
	if len(vals) == 0 {
		return
	}
	median := utils.Median(vals)
	minVal, maxVal := utils.MinMax(vals)

	metrics.medianSegmentDownloadSeconds = appendCapped(metrics.medianSegmentDownloadSeconds, TimestampedValue{
		Time:  now,
		Value: median,
	})
	metrics.minimumSegmentDownloadSeconds = appendCapped(metrics.minimumSegmentDownloadSeconds, TimestampedValue{
		Time:  now,
		Value: minVal,
	})
	metrics.maximumSegmentDownloadSeconds = appendCapped(metrics.maximumSegmentDownloadSeconds, TimestampedValue{
		Time:  now,
		Value: maxVal,
	})
}

func collectLatencyValuesLocked(now time.Time) {
	var vals []float64
	for _, c := range activePlaybackClients {
		if c.Latency != nil {
			vals = append(vals, *c.Latency)
		}
	}
	if len(vals) == 0 {
		return
	}
	median := utils.Median(vals)
	minVal, maxVal := utils.MinMax(vals)

	metrics.medianLatency = appendCapped(metrics.medianLatency, TimestampedValue{
		Time:  now,
		Value: median,
	})
	metrics.minimumLatency = appendCapped(metrics.minimumLatency, TimestampedValue{
		Time:  now,
		Value: minVal,
	})
	metrics.maximumLatency = appendCapped(metrics.maximumLatency, TimestampedValue{
		Time:  now,
		Value: maxVal,
	})
}

func collectBandwidthLocked(now time.Time) {
	var vals []float64
	for _, c := range activePlaybackClients {
		if c.Bandwidth != nil {
			vals = append(vals, *c.Bandwidth)
		}
	}
	if len(vals) == 0 {
		return
	}
	minVal, maxVal := utils.MinMax(vals)
	median := utils.Median(vals)

	metrics.lowestBitrate = appendCapped(metrics.lowestBitrate, TimestampedValue{
		Time:  now,
		Value: math.Round(minVal),
	})
	metrics.medianBitrate = appendCapped(metrics.medianBitrate, TimestampedValue{
		Time:  now,
		Value: math.Round(median),
	})
	metrics.highestBitrate = appendCapped(metrics.highestBitrate, TimestampedValue{
		Time:  now,
		Value: math.Round(maxVal),
	})
}

func copySeries(in []TimestampedValue) []TimestampedValue {
	if len(in) == 0 {
		return []TimestampedValue{}
	}
	out := make([]TimestampedValue, len(in))
	copy(out, in)
	return out
}

// GetMedianDownloadDurationsOverTime returns median segment download durations.
func GetMedianDownloadDurationsOverTime() []TimestampedValue {
	ensureMetricsInitialized()
	metrics.m.Lock()
	defer metrics.m.Unlock()
	return copySeries(metrics.medianSegmentDownloadSeconds)
}

// GetMaximumDownloadDurationsOverTime returns maximum segment download durations.
func GetMaximumDownloadDurationsOverTime() []TimestampedValue {
	ensureMetricsInitialized()
	metrics.m.Lock()
	defer metrics.m.Unlock()
	return copySeries(metrics.maximumSegmentDownloadSeconds)
}

// GetMinimumDownloadDurationsOverTime returns minimum segment download durations.
func GetMinimumDownloadDurationsOverTime() []TimestampedValue {
	ensureMetricsInitialized()
	metrics.m.Lock()
	defer metrics.m.Unlock()
	return copySeries(metrics.minimumSegmentDownloadSeconds)
}

// GetPlaybackErrorCountOverTime returns playback errors over time.
func GetPlaybackErrorCountOverTime() []TimestampedValue {
	ensureMetricsInitialized()
	metrics.m.Lock()
	defer metrics.m.Unlock()
	return copySeries(metrics.errorCount)
}

// GetMedianLatencyOverTime returns median latency values over time.
func GetMedianLatencyOverTime() []TimestampedValue {
	ensureMetricsInitialized()
	metrics.m.Lock()
	defer metrics.m.Unlock()
	return copySeries(metrics.medianLatency)
}

// GetMinimumLatencyOverTime returns minimum latency values over time.
func GetMinimumLatencyOverTime() []TimestampedValue {
	ensureMetricsInitialized()
	metrics.m.Lock()
	defer metrics.m.Unlock()
	return copySeries(metrics.minimumLatency)
}

// GetMaximumLatencyOverTime returns maximum latency values over time.
func GetMaximumLatencyOverTime() []TimestampedValue {
	ensureMetricsInitialized()
	metrics.m.Lock()
	defer metrics.m.Unlock()
	return copySeries(metrics.maximumLatency)
}

// GetSlowestDownloadRateOverTime returns lowest bandwidth values over time.
func GetSlowestDownloadRateOverTime() []TimestampedValue {
	ensureMetricsInitialized()
	metrics.m.Lock()
	defer metrics.m.Unlock()
	return copySeries(metrics.lowestBitrate)
}

// GetMedianDownloadRateOverTime returns median bandwidth values over time.
func GetMedianDownloadRateOverTime() []TimestampedValue {
	ensureMetricsInitialized()
	metrics.m.Lock()
	defer metrics.m.Unlock()
	return copySeries(metrics.medianBitrate)
}

// GetMaximumDownloadRateOverTime returns highest bandwidth values over time.
func GetMaximumDownloadRateOverTime() []TimestampedValue {
	ensureMetricsInitialized()
	metrics.m.Lock()
	defer metrics.m.Unlock()
	return copySeries(metrics.highestBitrate)
}

// GetMinimumDownloadRateOverTime returns lowest bandwidth values over time.
func GetMinimumDownloadRateOverTime() []TimestampedValue {
	ensureMetricsInitialized()
	metrics.m.Lock()
	defer metrics.m.Unlock()
	return copySeries(metrics.lowestBitrate)
}

// GetMaxDownloadRateOverTime returns highest bandwidth values over time.
func GetMaxDownloadRateOverTime() []TimestampedValue {
	ensureMetricsInitialized()
	metrics.m.Lock()
	defer metrics.m.Unlock()
	return copySeries(metrics.highestBitrate)
}

// GetQualityVariantChangesOverTime returns quality variant changes over time.
func GetQualityVariantChangesOverTime() []TimestampedValue {
	ensureMetricsInitialized()
	metrics.m.Lock()
	defer metrics.m.Unlock()
	return copySeries(metrics.qualityVariantChanges)
}

// GetCurrentPlaybackSnapshot returns live aggregate telemetry from active clients.
func GetCurrentPlaybackSnapshot() CurrentPlaybackSnapshot {
	ensureMetricsInitialized()
	metrics.m.Lock()
	defer metrics.m.Unlock()

	now := time.Now()
	prunePlaybackStateLocked(now)

	var bwVals, latVals, dlVals []float64
	protoSet := map[string]struct{}{}
	for _, c := range activePlaybackClients {
		if c.Protocol != "" {
			protoSet[c.Protocol] = struct{}{}
		}
		if c.Bandwidth != nil {
			bwVals = append(bwVals, *c.Bandwidth)
		}
		if c.Latency != nil {
			latVals = append(latVals, *c.Latency)
		}
		if c.DownloadDuration != nil && c.Protocol != "webrtc" {
			dlVals = append(dlVals, *c.DownloadDuration)
		}
	}

	var recentErr float64
	for _, ev := range recentErrorEvents {
		recentErr += ev.Count
	}
	var recentChanges float64
	for _, ev := range recentVariantChangeEvents {
		recentChanges += ev.Count
	}

	protos := make([]string, 0, len(protoSet))
	for p := range protoSet {
		protos = append(protos, p)
	}

	snap := CurrentPlaybackSnapshot{
		ReportingViewers:     len(activePlaybackClients),
		RecentErrors:         recentErr,
		RecentQualityChanges: recentChanges,
		Protocols:            protos,
	}
	if len(bwVals) > 0 {
		snap.MedianBandwidth = floatPtr(math.Round(utils.Median(bwVals)))
	}
	if len(latVals) > 0 {
		snap.MedianLatency = floatPtr(math.Round(utils.Median(latVals)*100) / 100)
	}
	if len(dlVals) > 0 {
		snap.MedianDownloadDuration = floatPtr(math.Round(utils.Median(dlVals)*1000) / 1000)
	}
	return snap
}

// GetPlaybackMetricsRepresentation returns what percentage of known viewers
// are currently reporting playback telemetry (never drops to 0 right after a tick).
func GetPlaybackMetricsRepresentation() int {
	ensureMetricsInitialized()
	metrics.m.Lock()
	defer metrics.m.Unlock()

	prunePlaybackStateLocked(time.Now())
	reporting := len(activePlaybackClients)
	if reporting == 0 {
		return 0
	}
	total := knownViewerCount()
	if reporting > total {
		total = reporting
	}
	return utils.IntPercentage(reporting, total)
}
