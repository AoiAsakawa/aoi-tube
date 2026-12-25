package metrics

import (
	"fmt"
	"sort"
	"time"

	"github.com/aoiasakawa/aoitube/core"
	"github.com/aoiasakawa/aoitube/core/data"
	"github.com/aoiasakawa/aoitube/models"
	"github.com/aoiasakawa/aoitube/utils"
)

const (
	healthyPercentageMinValue = 75
	maxCPUUsage               = 90
	errorThresholdPerMinute   = 2.0
)

// GetStreamHealthOverview returns the latest computed stream health overview.
func GetStreamHealthOverview() *models.StreamHealthOverview {
	ensureMetricsInitialized()
	metrics.m.Lock()
	defer metrics.m.Unlock()
	return metrics.streamHealthOverview
}

func resolveLowestNonZeroBitrate() (float64, bool) {
	var bitrates []int
	var hasPassthrough bool
	for _, variant := range data.GetStreamOutputVariants() {
		if variant.IsVideoPassthrough || variant.VideoBitrate <= 0 {
			hasPassthrough = true
			continue
		}
		bitrates = append(bitrates, variant.VideoBitrate)
	}
	if len(bitrates) > 0 {
		sort.Ints(bitrates)
		return float64(bitrates[0]), hasPassthrough
	}
	if b := core.GetBroadcaster(); b != nil && b.StreamDetails.VideoBitrate > 0 {
		return float64(b.StreamDetails.VideoBitrate), hasPassthrough
	}
	return 0, hasPassthrough
}

func resolveActiveSegmentLength() float64 {
	if cb := core.GetCurrentBroadcast(); cb != nil && cb.LatencyLevel.SecondsPerSegment > 0 {
		return float64(cb.LatencyLevel.SecondsPerSegment)
	}
	if sec := data.GetStreamLatencyLevel().SecondsPerSegment; sec > 0 {
		return float64(sec)
	}
	return 3.0
}

func generateStreamHealthOverviewLocked(now time.Time) {
	prunePlaybackStateLocked(now)

	reportingCount := len(activePlaybackClients)
	if reportingCount == 0 {
		metrics.streamHealthOverview = nil
		return
	}

	totalKnown := knownViewerCount()
	if reportingCount > totalKnown {
		totalKnown = reportingCount
	}

	clientErrors := map[string]float64{}
	for _, ev := range recentErrorEvents {
		clientErrors[ev.ClientID] += ev.Count
	}

	lowestBitrate, hasPassthrough := resolveLowestNonZeroBitrate()
	segmentLen := resolveActiveSegmentLength()

	unhealthyCount := 0
	slowHLSCount := 0
	slowDownloadCount := 0
	highErrorCount := 0
	hlsClients := 0

	for id, c := range activePlaybackClients {
		unhealthy := false
		if clientErrors[id] >= errorThresholdPerMinute {
			highErrorCount++
			unhealthy = true
		}
		if c.Protocol != "webrtc" {
			hlsClients++
			// Compare HLS bandwidth estimate against lowest non-zero output variant.
			// Never compare WebRTC receive bitrate against HLS output variants.
			if lowestBitrate > 0 && c.Bandwidth != nil && *c.Bandwidth < lowestBitrate*1.15 {
				slowHLSCount++
				unhealthy = true
			}
			if segmentLen > 0 && c.DownloadDuration != nil && *c.DownloadDuration > segmentLen*0.85 {
				slowDownloadCount++
				unhealthy = true
			}
		}
		if unhealthy {
			unhealthyCount++
		}
	}

	healthyCount := reportingCount - unhealthyCount
	pct := utils.IntPercentage(healthyCount, reportingCount)
	representation := utils.IntPercentage(reportingCount, totalKnown)

	message := buildHealthOverviewMessageLocked(
		reportingCount,
		hlsClients,
		slowHLSCount,
		slowDownloadCount,
		highErrorCount,
		lowestBitrate,
		hasPassthrough,
	)

	metrics.streamHealthOverview = &models.StreamHealthOverview{
		Healthy:           pct > healthyPercentageMinValue,
		HealthyPercentage: pct,
		Message:           message,
		Representation:    representation,
	}
}

func buildHealthOverviewMessageLocked(
	reportingCount int,
	hlsClients int,
	slowHLSCount int,
	slowDownloadCount int,
	highErrorCount int,
	lowestBitrate float64,
	hasPassthrough bool,
) string {
	if msg := wastefulBitrateOverviewMessage(); msg != "" {
		return msg
	}
	if msg := cpuUsageHealthOverviewMessage(); msg != "" {
		return msg
	}
	if slowHLSCount > 0 && hlsClients > 0 {
		pct := utils.IntPercentage(slowHLSCount, hlsClients)
		return fmt.Sprintf("%d of %d HLS viewers (%d%%) have estimated bandwidth below or close to %d kbps.", slowHLSCount, hlsClients, pct, int(lowestBitrate))
	}
	if slowDownloadCount > 0 && hlsClients > 0 {
		pct := utils.IntPercentage(slowDownloadCount, hlsClients)
		return fmt.Sprintf("%d of %d HLS viewers (%d%%) are downloading segments close to or slower than real time.", slowDownloadCount, hlsClients, pct)
	}
	if highErrorCount > 0 && reportingCount > 0 {
		pct := utils.IntPercentage(highErrorCount, reportingCount)
		if hasPassthrough {
			return fmt.Sprintf("%d of %d viewers (%d%%) are experiencing playback errors or stalls. Video passthrough may cause instability for slower clients.", highErrorCount, reportingCount, pct)
		}
		return fmt.Sprintf("%d of %d viewers (%d%%) are experiencing playback errors or stalls.", highErrorCount, reportingCount, pct)
	}
	return ""
}

// wastefulBitrateOverviewMessage checks if inbound bitrate substantially exceeds
// output bitrate while CPU is under heavy pressure.
func wastefulBitrateOverviewMessage() string {
	if len(metrics.CPUUtilizations) < 2 {
		return ""
	}
	recentCPUUses := metrics.CPUUtilizations[len(metrics.CPUUtilizations)-2:]
	values := make([]float64, len(recentCPUUses))
	for i, val := range recentCPUUses {
		values[i] = val.Value
	}
	if utils.Avg(values) < maxCPUUsage-10 {
		return ""
	}

	currentBroadcaster := core.GetBroadcaster()
	if currentBroadcaster == nil || currentBroadcaster.StreamDetails.VideoBitrate == 0 {
		return ""
	}
	inboundBitrate := currentBroadcaster.StreamDetails.VideoBitrate

	maxBitrate := 0
	for _, variant := range data.GetStreamOutputVariants() {
		if variant.IsVideoPassthrough {
			return ""
		}
		if variant.VideoBitrate > maxBitrate {
			maxBitrate = variant.VideoBitrate
		}
	}
	if maxBitrate > 0 && inboundBitrate > maxBitrate {
		return fmt.Sprintf("You're streaming to AoiTube at %dkbps but only broadcasting to your viewers at %dkbps, requiring unnecessary work and possible excessive CPU use.", inboundBitrate, maxBitrate)
	}
	return ""
}

func cpuUsageHealthOverviewMessage() string {
	if len(metrics.CPUUtilizations) < 2 {
		return ""
	}
	recentCPUUses := metrics.CPUUtilizations[len(metrics.CPUUtilizations)-2:]
	values := make([]float64, len(recentCPUUses))
	for i, val := range recentCPUUses {
		values[i] = val.Value
	}
	if utils.Avg(values) < maxCPUUsage {
		return ""
	}
	return fmt.Sprintf("The CPU usage on your server is over %d%%. This may cause buffering for your viewers.", maxCPUUsage)
}
