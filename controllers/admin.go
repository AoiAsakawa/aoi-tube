package controllers

import (
	"net/http"

	"github.com/aoiasakawa/aoitube/core/ingest"
)

// DisconnectInboundConnection will force-disconnect an inbound stream.
func DisconnectInboundConnection(w http.ResponseWriter, r *http.Request) {
	ingest.DisconnectActive()
	w.WriteHeader(http.StatusOK)
}
