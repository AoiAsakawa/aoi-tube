import React, { FC, useEffect, useRef, useState } from 'react';
import { useHotkeys } from 'react-hotkeys-hook';
import { useTranslation } from 'react-i18next';
import classNames from 'classnames';
import { ErrorBoundary } from 'react-error-boundary';
import type Hls from 'hls.js';
import { loadHls, type HlsConstructor } from '../../../utils/loadHls';
import ViewerPing from '../viewer-ping';
import { VideoPoster } from '../VideoPoster/VideoPoster';
import {
	getLocalStorage,
	setLocalStorage,
	PLAYER_VOLUME,
	PLAYER_QUALITY,
} from '../../../utils/localStorage';
import { useIsVideoPlaying, useSetIsVideoPlaying } from '../../stores/zustand-store';
import styles from './OwncastPlayer.module.scss';
import { ComponentError } from '../../ui/ComponentError/ComponentError';
import { PlayerChrome, QualityOption } from '../PlayerChrome/PlayerChrome';
import { ProtocolInfo } from '../../../interfaces/server-status.model';
import type { PlaybackReporter } from '../metrics/playbackReporter';
import { playWithFallback } from '../playWithFallback';

const ping = new ViewerPing();

export type OwncastPlayerProps = {
	source: string;
	online: boolean;
	initiallyMuted?: boolean;
	title: string;
	className?: string;
	embedded?: boolean;
	protocol?: ProtocolInfo;
	// Live DVR ("catch-up"): when true the player's seek bar can rewind to the
	// stream start. Dragging back switches the source to the growing /hls/dvr/
	// EVENT playlist; returning to the edge restores the low-latency LL-HLS feed.
	dvrAvailable?: boolean;
	dvrSource?: string;
	// Stream start (RTMP connect) time, used as the DVR timeline's origin so the
	// bar spans [start, now] even while riding the low-latency live edge.
	streamStartTime?: Date;
	// Optional dedicated origin for /hls/ delivery (e.g. https://media.fiume.co).
	hlsBaseUrl?: string;
};

// Append the chat access token to same-origin HLS requests — or the
// server-configured dedicated hlsBaseUrl origin — so moderators/authenticated
// viewers work seamlessly across media subdomains. Never append random
// cachebusters: gohlslib copies query strings onto init/part/preload URIs,
// which forces repeated init.mp4 refetches and breaks EXT-X-PRELOAD-HINT.
const decorateHlsUrl = (url: string, hlsBaseUrl?: string): string => {
	try {
		const u = new URL(url, window.location.origin);
		const allowedOrigins = new Set<string>([window.location.origin]);
		if (hlsBaseUrl) {
			try {
				allowedOrigins.add(new URL(hlsBaseUrl).origin);
			} catch {
				// Ignore malformed override.
			}
		}
		if (!allowedOrigins.has(u.origin)) {
			return url;
		}
		if (!u.pathname.startsWith('/hls/') && !u.pathname.startsWith('/api/archives/')) {
			return url;
		}
		const token = window.localStorage.getItem('accessToken');
		if (token) {
			u.searchParams.set('accessToken', token);
		}
		return u.toString();
	} catch {
		return url;
	}
};

// Live HLS player built on a plain <video> element with hls.js as the engine
// (mature Low-Latency HLS: EXT-X-PART + blocking reload) and the browser's
// native controls. video.js is deliberately not used here: it can't track an
// externally-driven MediaSource and left a loading spinner stuck over the
// playback. Quality selection is a small overlay bound to hls.js levels.
export const OwncastPlayer: FC<OwncastPlayerProps> = ({
	source,
	online,
	initiallyMuted = false,
	title,
	className,
	embedded = false,
	protocol,
	dvrAvailable = false,
	dvrSource = '/hls/dvr/stream.m3u8',
	streamStartTime,
	hlsBaseUrl,
}) => {
	const { t } = useTranslation();
	const videoRef = useRef<HTMLVideoElement>(null);
	const hlsRef = useRef<Hls | null>(null);
	const reporterRef = useRef<PlaybackReporter | null>(null);
	const videoPlaying = useIsVideoPlaying();
	const setVideoPlaying = useSetIsVideoPlaying();

	// Live DVR: false = riding the low-latency LL-HLS edge; true = playing the
	// /hls/dvr/ recording after a rewind. dvrStartPosRef carries the seek target
	// into the (re)created hls.js instance when entering DVR mode.
	const [dvrMode, setDvrMode] = useState(false);
	const dvrStartPosRef = useRef(0);
	// DVR timeline length in seconds (stream start → now), ticked while online so
	// the seek bar's right edge tracks live even when riding the LL-HLS edge.
	const [dvrDuration, setDvrDuration] = useState(0);

	const [levels, setLevels] = useState<number[]>([]);
	const selectedQualityRef = useRef<string>(getLocalStorage(PLAYER_QUALITY) || 'auto');
	const [selectedQuality, setSelectedQuality] = useState<string>(selectedQualityRef.current);
	// True once playback has begun; gates the pre-roll poster so pausing shows the
	// YouTube-style paused frame (via PlayerChrome) instead of the poster again.
	const [started, setStarted] = useState(false);
	// When Auto steps up to the top rung, this holds that rung's index until the
	// switch lands, at which point ABR is re-enabled (see LEVEL_SWITCHED).
	const autoRecoverTopRef = useRef<number | null>(null);
	const [videoStats, setVideoStats] = useState<{
		height: number;
		fps: number;
		latencyMs?: number;
	} | null>(null);

	const posterSrc = '/liveposter';

	// True while the stream auto-started muted because unmuted autoplay was
	// blocked; drives the "tap for sound" hint. One click (a user gesture) unmutes.
	const [needsUnmute, setNeedsUnmute] = useState(false);

	const attemptPlay = () => {
		const v = videoRef.current;
		if (!v) {
			return;
		}
		void playWithFallback(v, () => setNeedsUnmute(true));
	};

	const enableSound = () => {
		const v = videoRef.current;
		if (!v) {
			return;
		}
		v.muted = false;
		setNeedsUnmute(false);
		v.play().catch(() => {});
	};

	const updateLevels = () => {
		const seen = new Set<number>();
		setLevels(
			(hlsRef.current?.levels || [])
				.map(l => l.height)
				.filter((h): h is number => typeof h === 'number' && h > 0)
				.sort((a, b) => b - a)
				.filter(h => (seen.has(h) ? false : seen.add(h))),
		);
	};

	const applyQuality = (value: string) => {
		const hls = hlsRef.current;
		if (hls) {
			if (value === 'auto') {
				// Progressive LL-HLS part delivery pins the running estimate near the
				// current rung's bitrate, so simply re-enabling ABR never climbs back
				// up (a reset estimate is overwritten by the very next part timing).
				// Instead explicitly step up to the top rung, then hand control back to
				// ABR once we're there (handled in LEVEL_SWITCHED) — the widened factors
				// keep it there unless the buffer genuinely starves.
				let topIdx = -1;
				let topH = -1;
				hls.levels.forEach((l, i) => {
					if ((l.height ?? 0) > topH) {
						topH = l.height ?? 0;
						topIdx = i;
					}
				});
				hls.bandwidthEstimate = 10_000_000;
				if (topIdx >= 0 && hls.currentLevel !== topIdx) {
					autoRecoverTopRef.current = topIdx;
					// loadLevel (not nextLevel/currentLevel) switches WITHOUT flushing
					// the buffer: the already-buffered content keeps playing and the new
					// rung takes effect after it, so there is no rebuffer stall. nextLevel
					// flushed the ahead-buffer and was the visible stutter on every
					// quality change.
					hls.loadLevel = topIdx;
				} else {
					autoRecoverTopRef.current = null;
					hls.loadLevel = -1;
				}
			} else {
				const height = Number(value);
				let best = -1;
				let bestRate = -1;
				hls.levels.forEach((l, i) => {
					if (l.height === height && l.bitrate > bestRate) {
						best = i;
						bestRate = l.bitrate;
					}
				});
				if (best >= 0) {
					// Non-flushing switch (see the auto branch above) for a stutter-free
					// manual quality change.
					hls.loadLevel = best;
				}
			}
		}
		selectedQualityRef.current = value;
		setSelectedQuality(value);
		setLocalStorage(PLAYER_QUALITY, value);
	};

	// Set up hls.js (or native HLS) on the plain <video> element.
	useEffect(() => {
		if (!online) {
			return undefined;
		}
		const video = videoRef.current;
		if (!video) {
			return undefined;
		}
		const savedVol = getLocalStorage(PLAYER_VOLUME);
		video.volume = savedVol !== null && savedVol !== '' ? Number(savedVol) : 0.3;

		// Live DVR rewind plays the recording (/hls/dvr/ EVENT playlist) as a
		// seekable VOD-like source from the chosen offset; the live edge keeps the
		// low-latency LL-HLS config. Switching modes recreates hls.js (rare, always
		// user-initiated), which is simpler and more robust than reloading a source
		// with an incompatible latency profile on the fly.
		const activeSource = dvrMode ? dvrSource : source;

		// The browser's own HLS support (Safari), used when hls.js can't run or
		// couldn't be fetched.
		const playNatively = () => {
			if (video.canPlayType('application/vnd.apple.mpegurl')) {
				video.src = decorateHlsUrl(activeSource, hlsBaseUrl);
				video.addEventListener('loadedmetadata', attemptPlay, { once: true });
			}
		};

		// hls.js is fetched on demand (see loadHls). The effect may be torn down
		// before it arrives.
		let cancelled = false;
		const activeProtocol = protocol?.activeProtocol === 'hls' ? 'hls' : 'll-hls';
		void import('../metrics/playbackReporter')
			.then(({ createPlaybackReporter }) => {
				if (cancelled) {
					return;
				}
				const rep = createPlaybackReporter(activeProtocol);
				rep.setDvr(dvrMode);
				rep.setPaused(video.paused);
				reporterRef.current = rep;
			})
			.catch(() => {});

		const startHls = (Hls: HlsConstructor) => {
			if (!Hls.isSupported()) {
				playNatively();
				return;
			}
			const hls = new Hls(
				dvrMode
					? {
							// Catch-up: a plain seekable source starting at the rewind
							// target. No low-latency parts (the recording is segment-only),
							// and a generous back buffer so scrubbing within the window
							// doesn't force constant refetches.
							startPosition: dvrStartPosRef.current,
							backBufferLength: 60,
							liveDurationInfinity: false,
							abrEwmaDefaultEstimate: 10_000_000,
							abrBandWidthFactor: 1.4,
							abrBandWidthUpFactor: 1.4,
							xhrSetup: (xhr: XMLHttpRequest, url: string) => {
								const decorated = decorateHlsUrl(url, hlsBaseUrl);
								if (decorated !== url) {
									xhr.open('GET', decorated, true);
								}
							},
						}
					: {
							lowLatencyMode: true,
							enableWorker: true,
							// 3-party tuned LL-HLS parameters for smooth 59.94fps playback over
							// JP<->HK RTT ~85ms without 1.05x catch-up frame drops.
							liveSyncDuration: 2.5,
							liveMaxLatencyDuration: 8,
							liveSyncOnStallIncrease: 0.5,
							maxLiveSyncPlaybackRate: 1,
							backBufferLength: 30,
							liveDurationInfinity: true,
							startLevel: -1,
							capLevelOnFPSDrop: false,
							abrEwmaDefaultEstimate: 6_000_000,
							abrBandWidthFactor: 0.9,
							abrBandWidthUpFactor: 0.75,
							xhrSetup: (xhr: XMLHttpRequest, url: string) => {
								const decorated = decorateHlsUrl(url, hlsBaseUrl);
								if (decorated !== url) {
									xhr.open('GET', decorated, true);
								}
							},
						},
			);
			hlsRef.current = hls;
			hls.attachMedia(video);
			hls.on(Hls.Events.MEDIA_ATTACHED, () => hls.loadSource(activeSource));
			hls.on(Hls.Events.MANIFEST_PARSED, () => {
				updateLevels();
				if (selectedQualityRef.current !== 'auto') {
					applyQuality(selectedQualityRef.current);
				}
				attemptPlay();
			});
			// LEVELS_UPDATED also fires when hls.js finishes (re)building the level
			// list, so the quality menu is populated even if MANIFEST_PARSED raced it.
			hls.on(Hls.Events.LEVELS_UPDATED, updateLevels);
			// Track disturbances and safely step Auto ABR back up one rung at a
			// time after sustained stability (with exponential backoff if a step-up
			// drops back down quickly).
			let lastDisturbanceAt = Date.now();
			let lastSwitchAt = Date.now();
			let lastLevelIdx = -1;
			let hasInitialLevel = false;
			let hasLoadedMainFrag = false;
			let retryDelayMs = 30_000;
			let pendingStepUpAt: number | null = null;
			let pendingStepUpTarget = -1;

			const markDisturbance = () => {
				lastDisturbanceAt = Date.now();
			};
			let stallTimer: ReturnType<typeof setTimeout> | null = null;
			const onWaitingOrStalled = () => {
				markDisturbance();
				if (stallTimer) {
					clearTimeout(stallTimer);
				}
				stallTimer = setTimeout(() => {
					if (!video.paused) {
						reporterRef.current?.recordError(1);
					}
				}, 500);
			};
			const onPlayingClearStall = () => {
				if (stallTimer) {
					clearTimeout(stallTimer);
					stallTimer = null;
				}
				reporterRef.current?.setPaused(false);
			};
			video.addEventListener('waiting', onWaitingOrStalled);
			video.addEventListener('stalled', onWaitingOrStalled);
			video.addEventListener('playing', onPlayingClearStall);

			hls.on(Hls.Events.FRAG_LOADED, (_evt, data) => {
				if (!data?.frag || data.frag.type !== 'main' || data.frag.sn === 'initSegment') {
					return;
				}
				hasLoadedMainFrag = true;
				const stats = data.part?.stats ?? data.frag.stats;
				const loadStart = stats?.loading?.start ?? 0;
				const loadEnd = stats?.loading?.end ?? 0;
				const elapsedSec = (loadEnd - loadStart) / 1000;
				if (elapsedSec > 0 && Number.isFinite(elapsedSec)) {
					if (data.part && data.part.duration > 0 && data.frag.duration > 0) {
						// Normalize LL-HLS part download time to equivalent full-segment duration.
						const normalized = (elapsedSec / data.part.duration) * data.frag.duration;
						reporterRef.current?.recordDownloadDuration(normalized);
					} else {
						reporterRef.current?.recordDownloadDuration(elapsedSec);
					}
				}
				if (hasLoadedMainFrag && hls.bandwidthEstimate > 0) {
					reporterRef.current?.recordBandwidth(hls.bandwidthEstimate / 1000);
				}
				if (!dvrMode && typeof hls.latency === 'number' && Number.isFinite(hls.latency) && hls.latency >= 0) {
					reporterRef.current?.recordLatency(hls.latency);
				}
			});

			const sortedLevelsByQuality = () =>
				hls.levels
					.map((l, idx) => ({ idx, height: l.height ?? 0, bitrate: l.bitrate ?? 0 }))
					.sort((a, b) => a.height - b.height || a.bitrate - b.bitrate);

			const abrRecoverTimer = dvrMode
				? null
				: setInterval(() => {
						if (
							selectedQualityRef.current !== 'auto' ||
							document.hidden ||
							video.paused ||
							hls.currentLevel < 0 ||
							hls.levels.length < 2
						) {
							return;
						}
						const now = Date.now();
						if (now - lastSwitchAt >= 300_000) {
							retryDelayMs = 30_000;
						}
						if (now - lastDisturbanceAt < Math.max(20_000, retryDelayMs)) {
							return;
						}
						const ordered = sortedLevelsByQuality();
						const pos = ordered.findIndex(item => item.idx === hls.currentLevel);
						if (pos < 0 || pos >= ordered.length - 1) {
							return;
						}
						// Match LL-HLS target latency (~2.5s) instead of a fixed 2.0s gate
						// that never fired when riding the live edge.
						const minBuffer = Math.max(1.0, (hls.targetLatency || 2.5) * 0.45);
						if (video.readyState < 3 || video.seeking) {
							return;
						}
						let bufferedAhead = 0;
						for (let i = 0; i < video.buffered.length; i += 1) {
							if (
								video.buffered.start(i) <= video.currentTime + 0.1 &&
								video.buffered.end(i) >= video.currentTime
							) {
								bufferedAhead = video.buffered.end(i) - video.currentTime;
								break;
							}
						}
						if (bufferedAhead < minBuffer) {
							return;
						}
						const next = ordered[pos + 1];
						const targetRate = next.bitrate > 0 ? next.bitrate : 6_000_000;
						hls.bandwidthEstimate = Math.max(hls.bandwidthEstimate || 0, targetRate * 1.25);
						hls.nextAutoLevel = next.idx;
						pendingStepUpAt = now;
						pendingStepUpTarget = next.idx;
						lastDisturbanceAt = now;
					}, 5_000);

			hls.on(Hls.Events.LEVEL_SWITCHED, (_evt, data) => {
				updateLevels();
				const now = Date.now();
				const prevQuality = lastLevelIdx >= 0 ? hls.levels[lastLevelIdx] : null;
				const nextQuality = hls.levels[data.level];
				const dropped =
					prevQuality &&
					nextQuality &&
					((nextQuality.height ?? 0) < (prevQuality.height ?? 0) ||
						((nextQuality.height ?? 0) === (prevQuality.height ?? 0) &&
							(nextQuality.bitrate ?? 0) < (prevQuality.bitrate ?? 0)));
				if (dropped) {
					markDisturbance();
					if (
						pendingStepUpAt !== null &&
						lastLevelIdx === pendingStepUpTarget &&
						now - pendingStepUpAt <= 20_000
					) {
						retryDelayMs = Math.min(300_000, retryDelayMs * 2);
						pendingStepUpAt = null;
						pendingStepUpTarget = -1;
					}
				}
				if (hasInitialLevel && data.level !== lastLevelIdx) {
					reporterRef.current?.recordQualityChange();
				}
				hasInitialLevel = true;
				lastLevelIdx = data.level;
				lastSwitchAt = now;
				// Once the Auto step-up reaches the top rung, re-enable ABR so it can
				// still drop on genuine starvation instead of staying hard-pinned.
				if (autoRecoverTopRef.current !== null && data.level === autoRecoverTopRef.current) {
					autoRecoverTopRef.current = null;
					hls.loadLevel = -1;
				}
			});
			hls.on(Hls.Events.FRAG_LOAD_EMERGENCY_ABORTED, markDisturbance);
			hls.on(Hls.Events.ERROR, (_evt, data) => {
				if (
					data.details === Hls.ErrorDetails.BUFFER_STALLED_ERROR ||
					data.type === Hls.ErrorTypes.NETWORK_ERROR
				) {
					markDisturbance();
				}
				if (data.details === Hls.ErrorDetails.BUFFER_STALLED_ERROR) {
					reporterRef.current?.recordError(1);
				}
				if (!data.fatal) {
					return;
				}
				reporterRef.current?.recordError(1);
				if (data.type === Hls.ErrorTypes.NETWORK_ERROR) {
					hls.startLoad();
				} else if (data.type === Hls.ErrorTypes.MEDIA_ERROR) {
					hls.recoverMediaError();
				} else {
					console.error('hls.js fatal error', data);
				}
			});
			hls.on(Hls.Events.DESTROYING, () => {
				if (abrRecoverTimer !== null) {
					clearInterval(abrRecoverTimer);
				}
				if (stallTimer) {
					clearTimeout(stallTimer);
					stallTimer = null;
				}
				video.removeEventListener('waiting', onWaitingOrStalled);
				video.removeEventListener('stalled', onWaitingOrStalled);
				video.removeEventListener('playing', onPlayingClearStall);
			});
		};

		loadHls().then(
			Hls => {
				if (!cancelled) {
					startHls(Hls);
				}
			},
			error => {
				if (!cancelled) {
					console.error('unable to load hls.js', error);
					playNatively();
				}
			},
		);

		return () => {
			cancelled = true;
			reporterRef.current?.destroy();
			reporterRef.current = null;
			hlsRef.current?.destroy();
			hlsRef.current = null;
			ping.stop();
			setVideoPlaying(false);
		};
	}, [online, source, dvrMode, hlsBaseUrl]);

	// Show the poster again only when the stream ends / goes offline — not on a
	// DVR source switch, which would flash the poster mid-scrub.
	useEffect(() => {
		if (!online) {
			setStarted(false);
		}
	}, [online]);

	// Tick the DVR timeline length (stream start → now) while online so the seek
	// bar's right edge tracks live even while riding the low-latency edge.
	useEffect(() => {
		if (!online || !dvrAvailable || !streamStartTime) {
			setDvrDuration(0);
			return undefined;
		}
		const startMs = new Date(streamStartTime).getTime();
		const update = () => setDvrDuration(Math.max(0, (Date.now() - startMs) / 1000));
		update();
		const timer = setInterval(update, 1000);
		return () => clearInterval(timer);
	}, [online, dvrAvailable, streamStartTime]);

	// Leave DVR mode if catch-up stops being available (stream ended / recording
	// turned off) so the player falls back to the plain live edge.
	useEffect(() => {
		if (dvrMode && !dvrAvailable) {
			setDvrMode(false);
		}
	}, [dvrMode, dvrAvailable]);

	// How close to the live edge (seconds) counts as "return to live" when the
	// viewer drags the bar to the far right.
	const dvrEdgeThresholdSeconds = 8;

	const handleSeekDvr = (targetSeconds: number) => {
		if (dvrDuration > 0 && targetSeconds >= dvrDuration - dvrEdgeThresholdSeconds) {
			// Dragged to (near) the edge → return to the low-latency live feed.
			if (dvrMode) {
				setDvrMode(false);
			}
			return;
		}
		dvrStartPosRef.current = Math.max(0, targetSeconds);
		if (dvrMode) {
			// Already on the DVR source: seek within it without recreating hls.js.
			if (videoRef.current) {
				videoRef.current.currentTime = dvrStartPosRef.current;
			}
		} else {
			// Entering catch-up: the effect recreates hls.js on the DVR source at
			// dvrStartPosRef.
			setDvrMode(true);
		}
	};

	const handleGoLive = () => {
		if (dvrMode) {
			setDvrMode(false);
			return;
		}
		const hls = hlsRef.current;
		const el = videoRef.current;
		if (hls && el && typeof hls.liveSyncPosition === 'number' && Number.isFinite(hls.liveSyncPosition)) {
			el.currentTime = hls.liveSyncPosition;
			el.play().catch(() => {});
		}
	};

	// Resolution/fps + hls.js live latency for the protocol badge.
	useEffect(() => {
		if (!videoPlaying) {
			return undefined;
		}
		let lastFrames = 0;
		let lastTime = 0;
		const timer = setInterval(() => {
			const el = videoRef.current;
			if (!el || !el.videoHeight) {
				return;
			}
			const now = performance.now();
			const q = (
				el as HTMLVideoElement & {
					getVideoPlaybackQuality?: () => { totalVideoFrames: number };
				}
			).getVideoPlaybackQuality?.();
			const frames = q?.totalVideoFrames ?? 0;
			const latencyMs = hlsRef.current?.latency ? Math.round(hlsRef.current.latency * 1000) : 0;
			if (lastTime > 0 && frames > lastFrames) {
				const fps = Math.round(((frames - lastFrames) * 1000) / (now - lastTime));
				setVideoStats({ height: el.videoHeight, fps, latencyMs });
			} else {
				setVideoStats(prev => ({ height: el.videoHeight, fps: prev?.fps ?? 0, latencyMs }));
			}
			lastFrames = frames;
			lastTime = now;
		}, 2000);
		return () => clearInterval(timer);
	}, [videoPlaying]);

	useHotkeys('space', e => {
		e.preventDefault();
		const el = videoRef.current;
		if (el) {
			if (el.paused) {
				attemptPlay();
			} else {
				el.pause();
			}
		}
	});
	useHotkeys('f', () => videoRef.current?.requestFullscreen?.(), { enableOnContentEditable: false });
	useHotkeys(
		'm',
		() => {
			const el = videoRef.current;
			if (el) {
				el.muted = !el.muted;
			}
		},
		{ enableOnContentEditable: false },
	);

	const measuredLatency =
		videoStats?.latencyMs && videoStats.latencyMs > 0
			? `${(videoStats.latencyMs / 1000).toFixed(1)}s`
			: null;
	const behindLiveEdge = !dvrMode && (videoStats?.latencyMs ?? 0) > 6000;
	const streamInfoLines: { label: string; value: string }[] = [
		{
			label: 'Protocol',
			value: (protocol?.activeProtocol || 'll-hls').toUpperCase(),
		},
		...(videoStats?.height
			? [
					{
						label: 'Resolution',
						value: `${videoStats.height}p${videoStats.fps ? ` · ${videoStats.fps} fps` : ''}`,
					},
				]
			: []),
		...(measuredLatency || protocol?.expectedLatency
			? [
					{
						label: 'Latency',
						value: measuredLatency ?? protocol?.expectedLatency ?? '',
					},
				]
			: []),
	];

	// ABR options for the PlayerChrome settings menu (only when there's a choice).
	const qualityOptions: QualityOption[] | undefined =
		levels.length > 1
			? [
					{ label: t('video.qualitySelector.auto'), value: 'auto' },
					...levels.map(h => ({ label: `${h}p`, value: String(h) })),
				]
			: undefined;

	return (
		<ErrorBoundary
			fallbackRender={({ error, resetErrorBoundary }) => (
				<ComponentError
					componentName="OwncastPlayer"
					message={error instanceof Error ? error.message : String(error)}
					retryFunction={resetErrorBoundary}
				/>
			)}
		>
			<div
				className={classNames(styles.container, className, embedded && styles.embedded)}
				id="player"
			>
				{online && (
					<div className={styles.player}>
						<video
							ref={videoRef}
							className={styles.video}
							autoPlay
							playsInline
							muted={initiallyMuted}
							aria-label={title}
							onPlaying={() => {
								ping.start();
								reporterRef.current?.setPaused(false);
								setVideoPlaying(true);
								setStarted(true);
							}}
							onPause={() => {
								ping.stop();
								reporterRef.current?.setPaused(true);
								setVideoPlaying(false);
							}}
							onEnded={() => {
								ping.stop();
								reporterRef.current?.setPaused(true);
								setVideoPlaying(false);
							}}
							onVolumeChange={() => {
								const el = videoRef.current;
								if (el) {
									setLocalStorage(PLAYER_VOLUME, el.muted ? 0 : el.volume);
									if (!el.muted) {
										setNeedsUnmute(false);
									}
								}
							}}
						/>
						{/* Technical protocol/latency/resolution info moved into the
						    PlayerChrome settings menu so it never collides with captions
						    or video overlays. Only mount the chrome once playback begins. */}
						{started && (
							<PlayerChrome
								videoRef={videoRef}
								isLive
								qualities={qualityOptions}
								selectedQuality={selectedQuality}
								onSelectQuality={applyQuality}
								dvrEnabled={dvrAvailable}
								dvrDuration={dvrDuration}
								atLiveEdge={!dvrMode && !behindLiveEdge}
								onSeekDvr={handleSeekDvr}
								onGoLive={handleGoLive}
								streamInfo={streamInfoLines}
							/>
						)}
						{/* Shown when the stream auto-started muted (browsers block
						    unmuted autoplay): one tap restores sound. */}
						{needsUnmute && started && (
							<button type="button" className={styles.unmuteHint} onClick={enableSound}>
								🔇 {t('video.tapForSound')}
							</button>
						)}
					</div>
				)}
				{(!online || !started) && (
					<button
						type="button"
						className={styles.poster}
						onClick={attemptPlay}
						aria-label="Play"
					>
						<VideoPoster online={online} initialSrc={posterSrc} src={posterSrc} />
						{online && (
							<span className={styles.posterPlayGlyph} aria-hidden="true">
								▶
							</span>
						)}
					</button>
				)}
			</div>
		</ErrorBoundary>
	);
};
export default OwncastPlayer;
