package transcoder

import (
	"bytes"
	"context"
	"errors"
	"fmt"
	"os"
	"os/exec"
	"path"
	"sort"
	"strconv"
	"strings"
	"sync"
	"sync/atomic"
	"time"

	log "github.com/sirupsen/logrus"

	"github.com/aoiasakawa/aoitube/config"
	"github.com/aoiasakawa/aoitube/core/data"
	"github.com/aoiasakawa/aoitube/core/recording"
	"github.com/aoiasakawa/aoitube/utils"
)

var errThumbnailNotReady = errors.New("thumbnail source segments not ready")

const (
	thumbnailInitialDelay = 5 * time.Second
	thumbnailInterval     = 30 * time.Second
	thumbnailJobTimeout   = 5 * time.Second
	maxThumbnailSegments  = 2
)

var (
	thumbMu      sync.Mutex
	thumbCancel  context.CancelFunc
	thumbWG      sync.WaitGroup
	thumbRunning atomic.Bool
)

// StopThumbnailGenerator cancels any running thumbnail worker and waits for it
// to exit cleanly so broadcasts never leak goroutines.
func StopThumbnailGenerator() {
	thumbMu.Lock()
	cancel := thumbCancel
	thumbCancel = nil
	thumbMu.Unlock()

	if cancel != nil {
		cancel()
	}
	thumbWG.Wait()
}

// StartThumbnailGenerator starts a context-managed worker that periodically
// extracts a lightweight static JPEG thumbnail from the newest disk segment.
// Periodic animated GIF generation is intentionally disabled because palette
// encoding saturates CPU on small VPS hosts.
func StartThumbnailGenerator(chunkPath string, variantIndex int) {
	StopThumbnailGenerator()

	ctx, cancel := context.WithCancel(context.Background())
	thumbMu.Lock()
	thumbCancel = cancel
	thumbWG.Add(1)
	thumbMu.Unlock()

	go runThumbnailLoop(ctx, chunkPath, variantIndex, fireThumbnailGenerator)
}

func runThumbnailLoop(ctx context.Context, chunkPath string, variantIndex int, fn func(context.Context, string, int) error) {
	defer thumbWG.Done()

	// Capture an initial thumbnail shortly after startup, then tick slowly.
	initial := time.NewTimer(thumbnailInitialDelay)
	defer initial.Stop()

	select {
	case <-ctx.Done():
		return
	case <-initial.C:
		runThumbnailJob(ctx, chunkPath, variantIndex, fn)
	}

	ticker := time.NewTicker(thumbnailInterval)
	defer ticker.Stop()

	for {
		select {
		case <-ctx.Done():
			log.Debug("thumbnail generator has stopped")
			return
		case <-ticker.C:
			runThumbnailJob(ctx, chunkPath, variantIndex, fn)
		}
	}
}

func runThumbnailJob(ctx context.Context, chunkPath string, variantIndex int, fn func(context.Context, string, int) error) {
	if !thumbRunning.CompareAndSwap(false, true) {
		return
	}
	defer thumbRunning.Store(false)

	jobCtx, cancel := context.WithTimeout(ctx, thumbnailJobTimeout)
	defer cancel()

	if err := fn(jobCtx, chunkPath, variantIndex); err != nil && ctx.Err() == nil {
		if errors.Is(err, errThumbnailNotReady) {
			log.Debugln("Thumbnail skipped:", err)
			return
		}
		log.Errorln("Unable to generate thumbnail:", err)
	}
}

// selectThumbnailInputs returns up to maxThumbnailSegments newest segment
// paths (prepended with the init segment for fMP4) in chronological order.
func selectThumbnailInputs(framePath string, variantIndex int) ([]string, error) {
	files, err := os.ReadDir(framePath)
	if err != nil {
		return nil, err
	}

	type segmentFile struct {
		name string
		mod  time.Time
	}
	var segments []segmentFile
	for _, f := range files {
		ext := path.Ext(f.Name())
		if ext != ".ts" && ext != ".m4s" {
			continue
		}
		if strings.HasPrefix(f.Name(), "init-") || strings.Contains(f.Name(), "offline") {
			continue
		}
		fi, err := f.Info()
		if err != nil || !fi.Mode().IsRegular() || fi.Size() == 0 {
			continue
		}
		segments = append(segments, segmentFile{name: f.Name(), mod: fi.ModTime()})
	}

	if len(segments) == 0 {
		return nil, nil
	}

	sort.Slice(segments, func(i, j int) bool { return segments[i].mod.Before(segments[j].mod) })
	if len(segments) > maxThumbnailSegments {
		segments = segments[len(segments)-maxThumbnailSegments:]
	}

	parts := make([]string, 0, len(segments)+1)
	if path.Ext(segments[0].name) == ".m4s" {
		initSegment := path.Join(framePath, "init-"+strconv.Itoa(variantIndex)+".mp4")
		if _, err := os.Stat(initSegment); err == nil {
			parts = append(parts, initSegment)
		}
	}
	for _, s := range segments {
		parts = append(parts, path.Join(framePath, s.name))
	}
	return parts, nil
}

func fireThumbnailGenerator(ctx context.Context, segmentPath string, variantIndex int) error {
	outputFile := path.Join(config.TempDir, "thumbnail.jpg")
	framePath := path.Join(segmentPath, strconv.Itoa(variantIndex))

	parts, err := selectThumbnailInputs(framePath, variantIndex)
	if err != nil && errors.Is(err, os.ErrNotExist) {
		// In-memory LL-HLS (gohlslib) does not write disk segments under
		// data/hls/<variant>. Fall back to the active recording directory if
		// available; otherwise suppress spurious startup error logs.
		if sessionDir, ok := recording.Get().DVRSessionDir(); ok && sessionDir != "" {
			recFramePath := path.Join(sessionDir, strconv.Itoa(variantIndex))
			if recParts, recErr := selectThumbnailInputs(recFramePath, variantIndex); recErr == nil && len(recParts) > 0 {
				parts, err = recParts, nil
			} else {
				return errThumbnailNotReady
			}
		} else {
			return errThumbnailNotReady
		}
	}
	if err != nil || len(parts) == 0 {
		return err
	}

	ffmpegPath := utils.ValidatedFfmpegPath(data.GetFfMpegPath())
	outputFileTemp := path.Join(config.TempDir, "tempthumbnail.jpg")

	// Try the newest single segment first (fast path; disk mirror injects
	// SPS/PPS at every keyframe). Fall back to the last 2 segments only if the
	// single segment cannot be decoded alone.
	candidates := [][]string{{parts[len(parts)-1]}}
	if len(parts) > 1 {
		// For fMP4 keep the init segment prepended.
		if strings.HasPrefix(path.Base(parts[0]), "init-") {
			candidates = [][]string{{parts[0], parts[len(parts)-1]}, parts}
		} else {
			candidates = append(candidates, parts)
		}
	}

	var lastErr error
	for _, cand := range candidates {
		inputArg := cand[0]
		if len(cand) > 1 {
			inputArg = "concat:" + strings.Join(cand, "|")
		}
		args := []string{
			"-hide_banner",
			"-loglevel", "error",
			"-nostdin",
			"-y",
			"-threads", "1",
			"-filter_threads", "1",
			"-skip_frame", "nokey",
			"-i", inputArg,
			"-an",
			"-vf", "scale=640:-2:flags=fast_bilinear",
			"-frames:v", "1",
			"-q:v", "5",
			outputFileTemp,
		}
		var stderr bytes.Buffer
		cmd := exec.CommandContext(ctx, ffmpegPath, args...) //nolint:gosec
		cmd.Stderr = &stderr
		if err := cmd.Run(); err != nil {
			tail := strings.TrimSpace(stderr.String())
			if len(tail) > 300 {
				tail = tail[len(tail)-300:]
			}
			if tail != "" {
				lastErr = fmt.Errorf("%w: %s", err, strings.ReplaceAll(tail, "\n", " | "))
			} else {
				lastErr = err
			}
			continue
		}

		if err := utils.Move(outputFileTemp, outputFile); err != nil {
			return err
		}
		return nil
	}

	return lastErr
}
