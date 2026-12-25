package ingest

import "sync"

var (
	mu               sync.Mutex
	active           bool
	activeGen        uint64
	activeProtocol   string
	activeDisconnect func()
	nextGen          uint64
)

// TryAcquire atomically reserves the single inbound broadcast slot across all
// ingest protocols (RTMP, RTMPS, SRT). Returns a monotonically increasing
// generation token and true when acquired, or (0, false) if another broadcast
// is already active.
func TryAcquire(protocol string, disconnect func()) (uint64, bool) {
	mu.Lock()
	defer mu.Unlock()
	if active {
		return 0, false
	}
	nextGen++
	active = true
	activeGen = nextGen
	activeProtocol = protocol
	activeDisconnect = disconnect
	return activeGen, true
}

// Disconnect invokes the active session's disconnect callback if it matches
// gen. Safe to call repeatedly or with a stale generation.
func Disconnect(gen uint64) {
	mu.Lock()
	if !active || activeGen != gen {
		mu.Unlock()
		return
	}
	fn := activeDisconnect
	activeDisconnect = nil
	mu.Unlock()
	if fn != nil {
		fn()
	}
}

// DisconnectActive invokes the current active session's disconnect callback,
// regardless of protocol.
func DisconnectActive() {
	mu.Lock()
	if !active {
		mu.Unlock()
		return
	}
	fn := activeDisconnect
	activeDisconnect = nil
	mu.Unlock()
	if fn != nil {
		fn()
	}
}

// Release frees the inbound broadcast slot only if gen is still the active
// generation. Call after old transcoder cleanup finishes so a late teardown
// can never clear a newer connection.
func Release(gen uint64) {
	mu.Lock()
	defer mu.Unlock()
	if !active || activeGen != gen {
		return
	}
	active = false
	activeGen = 0
	activeProtocol = ""
	activeDisconnect = nil
}

// ActiveProtocol returns the protocol name of the active ingest session, or "".
func ActiveProtocol() string {
	mu.Lock()
	defer mu.Unlock()
	if !active {
		return ""
	}
	return activeProtocol
}

// ActiveGeneration returns the generation token of the active ingest session,
// or 0 when idle.
func ActiveGeneration() uint64 {
	mu.Lock()
	defer mu.Unlock()
	if !active {
		return 0
	}
	return activeGen
}

// ResetForTest clears package state for unit tests.
func ResetForTest() {
	mu.Lock()
	defer mu.Unlock()
	active = false
	activeGen = 0
	activeProtocol = ""
	activeDisconnect = nil
}
