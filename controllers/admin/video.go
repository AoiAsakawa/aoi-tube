package admin

import (
	"encoding/json"
	"net/http"
	"sort"
	"time"

	"github.com/aoiasakawa/aoitube/core"
	"github.com/aoiasakawa/aoitube/core/data"
	"github.com/aoiasakawa/aoitube/metrics"
	log "github.com/sirupsen/logrus"
)

// GetVideoPlaybackMetrics returns video playback metrics.
func GetVideoPlaybackMetrics(w http.ResponseWriter, r *http.Request) {
	type response struct {
		Errors                []metrics.TimestampedValue `json:"errors"`
		QualityVariantChanges []metrics.TimestampedValue `json:"qualityVariantChanges"`

		HighestLatency []metrics.TimestampedValue `json:"highestLatency"`
		MedianLatency  []metrics.TimestampedValue `json:"medianLatency"`
		LowestLatency  []metrics.TimestampedValue `json:"lowestLatency"`

		MedianDownloadDuration  []metrics.TimestampedValue `json:"medianSegmentDownloadDuration"`
		MaximumDownloadDuration []metrics.TimestampedValue `json:"maximumSegmentDownloadDuration"`
		MinimumDownloadDuration []metrics.TimestampedValue `json:"minimumSegmentDownloadDuration"`

		SlowestDownloadRate  []metrics.TimestampedValue      `json:"minPlayerBitrate"`
		MedianDownloadRate   []metrics.TimestampedValue      `json:"medianPlayerBitrate"`
		HighestDownloadRater []metrics.TimestampedValue      `json:"maxPlayerBitrate"`
		AvailableBitrates    []int                           `json:"availableBitrates"`
		HasPassthrough       bool                            `json:"hasPassthrough"`
		SourceBitrate        int                             `json:"sourceBitrate"`
		SegmentLength        int                             `json:"segmentLength"`
		Representation       int                             `json:"representation"`
		Online               bool                            `json:"online"`
		SilentMode           bool                            `json:"silentMode"`
		ActiveViewers        int                             `json:"activeViewers"`
		ReportingViewers     int                             `json:"reportingViewers"`
		State                string                          `json:"state"`
		Current              metrics.CurrentPlaybackSnapshot `json:"current"`
		UpdatedAt            time.Time                       `json:"updatedAt"`
	}

	bitrateSet := map[int]struct{}{}
	hasPassthrough := false
	var segmentLength int

	if cb := core.GetCurrentBroadcast(); cb != nil {
		segmentLength = cb.LatencyLevel.SecondsPerSegment
		for _, v := range cb.OutputSettings {
			if v.IsVideoPassthrough || v.VideoBitrate <= 0 {
				hasPassthrough = true
				continue
			}
			bitrateSet[v.VideoBitrate] = struct{}{}
		}
	} else {
		segmentLength = data.GetStreamLatencyLevel().SecondsPerSegment
		for _, v := range data.GetStreamOutputVariants() {
			if v.IsVideoPassthrough || v.VideoBitrate <= 0 {
				hasPassthrough = true
				continue
			}
			bitrateSet[v.VideoBitrate] = struct{}{}
		}
	}

	availableBitrates := make([]int, 0, len(bitrateSet))
	for br := range bitrateSet {
		availableBitrates = append(availableBitrates, br)
	}
	sort.Ints(availableBitrates)

	if segmentLength <= 0 {
		segmentLength = 3
	}
	if data.GetLLHLSEnabled() {
		if seg := data.GetLLHLSLatencyLevel().SegmentDurationS; seg > 0 {
			segmentLength = seg
		}
	}

	sourceBitrate := 0
	if b := core.GetBroadcaster(); b != nil && b.StreamDetails.VideoBitrate > 0 {
		sourceBitrate = b.StreamDetails.VideoBitrate
	}

	status := core.GetStatus()
	current := metrics.GetCurrentPlaybackSnapshot()
	activeViewers := status.ViewerCount
	reportingViewers := current.ReportingViewers
	if reportingViewers > activeViewers && status.Online {
		activeViewers = reportingViewers
	}

	state := "offline"
	if status.Online {
		if reportingViewers > 0 {
			state = "ready"
		} else if activeViewers > 0 {
			state = "no_reports"
		} else {
			state = "waiting"
		}
	}

	resp := response{
		AvailableBitrates:       availableBitrates,
		HasPassthrough:          hasPassthrough,
		SourceBitrate:           sourceBitrate,
		Errors:                  metrics.GetPlaybackErrorCountOverTime(),
		MedianLatency:           metrics.GetMedianLatencyOverTime(),
		HighestLatency:          metrics.GetMaximumLatencyOverTime(),
		LowestLatency:           metrics.GetMinimumLatencyOverTime(),
		SegmentLength:           segmentLength,
		MedianDownloadDuration:  metrics.GetMedianDownloadDurationsOverTime(),
		MaximumDownloadDuration: metrics.GetMaximumDownloadDurationsOverTime(),
		MinimumDownloadDuration: metrics.GetMinimumDownloadDurationsOverTime(),
		SlowestDownloadRate:     metrics.GetSlowestDownloadRateOverTime(),
		MedianDownloadRate:      metrics.GetMedianDownloadRateOverTime(),
		HighestDownloadRater:    metrics.GetMaxDownloadRateOverTime(),
		QualityVariantChanges:   metrics.GetQualityVariantChangesOverTime(),
		Representation:          metrics.GetPlaybackMetricsRepresentation(),
		Online:                  status.Online,
		SilentMode:              data.GetSilentStreamMode(),
		ActiveViewers:           activeViewers,
		ReportingViewers:        reportingViewers,
		State:                   state,
		Current:                 current,
		UpdatedAt:               time.Now(),
	}

	w.Header().Set("Content-Type", "application/json")
	if err := json.NewEncoder(w).Encode(resp); err != nil {
		log.Errorln(err)
	}
}
