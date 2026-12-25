package admin

import (
	"net/http"

	"github.com/aoiasakawa/aoitube/controllers"
	"github.com/aoiasakawa/aoitube/core"

	"github.com/aoiasakawa/aoitube/core/ingest"
)

// DisconnectInboundConnection will force-disconnect an inbound stream.
func DisconnectInboundConnection(w http.ResponseWriter, r *http.Request) {
	if !core.GetStatus().Online {
		controllers.WriteSimpleResponse(w, false, "no inbound stream connected")
		return
	}

	ingest.DisconnectActive()
	controllers.WriteSimpleResponse(w, true, "inbound stream disconnected")
}
