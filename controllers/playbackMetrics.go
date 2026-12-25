package controllers

import (
	"encoding/json"
	"math"
	"net/http"

	"github.com/aoiasakawa/aoitube/core/data"
	"github.com/aoiasakawa/aoitube/metrics"
	"github.com/aoiasakawa/aoitube/utils"
	log "github.com/sirupsen/logrus"
)

const maxPlaybackMetricsBodyBytes = 4096

func isFiniteInRange(v float64, min, max float64) bool {
	return !math.IsNaN(v) && !math.IsInf(v, 0) && v >= min && v <= max
}

// ReportPlaybackMetrics accepts playback metrics from a client and records
// them in the rolling playback metrics store for stream health reporting.
func ReportPlaybackMetrics(w http.ResponseWriter, r *http.Request) {
	if r.Method != POST {
		w.WriteHeader(http.StatusMethodNotAllowed)
		WriteSimpleResponse(w, false, r.Method+" not supported")
		return
	}

	// During silent (test) broadcasts, only authorized preview viewers (admins
	// and moderators) may contribute playback metrics.
	if data.GetSilentStreamMode() && !canViewStream(r) {
		w.WriteHeader(http.StatusForbidden)
		WriteSimpleResponse(w, false, "unauthorized")
		return
	}

	r.Body = http.MaxBytesReader(w, r.Body, maxPlaybackMetricsBodyBytes)

	type reportPlaybackMetricsRequest struct {
		Protocol              string   `json:"protocol"`
		Bandwidth             *float64 `json:"bandwidth"`
		Latency               *float64 `json:"latency"`
		DownloadDuration      *float64 `json:"downloadDuration"`
		Errors                float64  `json:"errors"`
		QualityVariantChanges float64  `json:"qualityVariantChanges"`
	}

	decoder := json.NewDecoder(r.Body)
	var request reportPlaybackMetricsRequest
	if err := decoder.Decode(&request); err != nil {
		log.Errorln("error decoding playback metrics payload:", err)
		w.WriteHeader(http.StatusBadRequest)
		WriteSimpleResponse(w, false, err.Error())
		return
	}

	protocol := request.Protocol
	switch protocol {
	case "hls", "ll-hls", "webrtc":
	default:
		protocol = "hls"
	}

	sample := metrics.PlaybackSample{
		Protocol: protocol,
	}

	if request.Bandwidth != nil && isFiniteInRange(*request.Bandwidth, 0.001, 1_000_000) {
		v := *request.Bandwidth
		sample.Bandwidth = &v
	}
	if request.Latency != nil && isFiniteInRange(*request.Latency, 0, 600) {
		v := *request.Latency
		sample.Latency = &v
	}
	if request.DownloadDuration != nil && isFiniteInRange(*request.DownloadDuration, 0.001, 120) {
		v := *request.DownloadDuration
		sample.DownloadDuration = &v
	}
	if isFiniteInRange(request.Errors, 0, 1000) {
		sample.Errors = request.Errors
	}
	if isFiniteInRange(request.QualityVariantChanges, 0, 1000) {
		sample.QualityVariantChanges = request.QualityVariantChanges
	}

	clientID := utils.GenerateClientIDFromRequest(r)
	metrics.RecordPlaybackSample(clientID, sample)

	WriteSimpleResponse(w, true, "ok")
}
