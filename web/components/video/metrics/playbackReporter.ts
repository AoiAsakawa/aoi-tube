import { withAccessToken } from '../../../utils/accessTokenUrl';

export type PlaybackProtocol = 'hls' | 'll-hls' | 'webrtc';

export interface PlaybackReporter {
	setProtocol(protocol: PlaybackProtocol): void;
	setPaused(paused: boolean): void;
	setDvr(dvr: boolean): void;
	recordBandwidth(kbps: number): void;
	recordLatency(seconds: number): void;
	recordDownloadDuration(seconds: number): void;
	recordError(count?: number): void;
	recordQualityChange(): void;
	destroy(): void;
}

const ENDPOINT = '/api/metrics/playback';
const FIRST_SEND_MS = 5_000;
const BASE_INTERVAL_MS = 10_000;
const MAX_INTERVAL_MS = 60_000;

const avg = (values: number[]): number | undefined => {
	if (values.length === 0) {
		return undefined;
	}
	return values.reduce((a, b) => a + b, 0) / values.length;
};

/**
 * Lightweight telemetry reporter shared by OwncastPlayer (hls.js / native) and
 * WebRTCPlayer. Always dynamically imported after playback starts so it never
 * bloats ViewerApp's initial JS bundle.
 */
export function createPlaybackReporter(initialProtocol: PlaybackProtocol): PlaybackReporter {
	let protocol: PlaybackProtocol = initialProtocol;
	let paused = false;
	let dvr = false;
	let destroyed = false;
	let inFlight = false;
	let backoffMs = BASE_INTERVAL_MS;
	let timer: ReturnType<typeof setTimeout> | null = null;

	let bandwidths: number[] = [];
	let latencies: number[] = [];
	let downloadDurations: number[] = [];
	let pendingErrors = 0;
	let pendingQualityChanges = 0;

	const schedule = (delayMs: number) => {
		if (destroyed) {
			return;
		}
		if (timer) {
			clearTimeout(timer);
		}
		const jitter = Math.floor(Math.random() * 1500);
		timer = setTimeout(() => {
			void flush();
		}, delayMs + jitter);
	};

	const flush = async () => {
		if (destroyed || inFlight) {
			return;
		}
		if (paused || (typeof document !== 'undefined' && document.hidden)) {
			schedule(BASE_INTERVAL_MS);
			return;
		}

		const bwAvg = avg(bandwidths);
		const latAvg = dvr ? undefined : avg(latencies);
		const dlAvg = protocol === 'webrtc' ? undefined : avg(downloadDurations);

		const errToSend = pendingErrors;
		const changesToSend = pendingQualityChanges;

		// Skip sending completely empty reports before any media stats arrive.
		if (
			bwAvg === undefined &&
			latAvg === undefined &&
			dlAvg === undefined &&
			errToSend === 0 &&
			changesToSend === 0
		) {
			schedule(FIRST_SEND_MS);
			return;
		}

		const payload: Record<string, unknown> = {
			protocol,
			errors: errToSend,
			qualityVariantChanges: changesToSend,
		};
		if (bwAvg !== undefined) {
			payload.bandwidth = Math.round(bwAvg * 10) / 10;
		}
		if (latAvg !== undefined) {
			payload.latency = Math.round(latAvg * 100) / 100;
		}
		if (dlAvg !== undefined) {
			payload.downloadDuration = Math.round(dlAvg * 1000) / 1000;
		}

		inFlight = true;
		bandwidths = [];
		latencies = [];
		downloadDurations = [];

		try {
			const res = await fetch(withAccessToken(ENDPOINT), {
				method: 'POST',
				credentials: 'same-origin',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify(payload),
				keepalive: true,
			});
			const ct = res.headers.get('content-type') || '';
			// Guard against Cloudflare Access redirects returning HTML 200.
			if (res.ok && !res.redirected && ct.includes('application/json')) {
				pendingErrors = Math.max(0, pendingErrors - errToSend);
				pendingQualityChanges = Math.max(0, pendingQualityChanges - changesToSend);
				backoffMs = BASE_INTERVAL_MS;
			} else {
				backoffMs = Math.min(MAX_INTERVAL_MS, backoffMs * 2);
			}
		} catch {
			backoffMs = Math.min(MAX_INTERVAL_MS, backoffMs * 2);
		} finally {
			inFlight = false;
			schedule(backoffMs);
		}
	};

	const onVisibility = () => {
		if (typeof document !== 'undefined' && !document.hidden && !paused && !destroyed) {
			schedule(1000);
		}
	};
	if (typeof document !== 'undefined') {
		document.addEventListener('visibilitychange', onVisibility);
	}

	schedule(FIRST_SEND_MS);

	return {
		setProtocol(p) {
			protocol = p;
		},
		setPaused(isPaused) {
			paused = isPaused;
		},
		setDvr(isDvr) {
			dvr = isDvr;
			if (isDvr) {
				latencies = [];
			}
		},
		recordBandwidth(kbps) {
			if (Number.isFinite(kbps) && kbps > 0 && kbps <= 1_000_000) {
				bandwidths.push(kbps);
			}
		},
		recordLatency(seconds) {
			if (!dvr && Number.isFinite(seconds) && seconds >= 0 && seconds <= 600) {
				latencies.push(seconds);
			}
		},
		recordDownloadDuration(seconds) {
			if (protocol !== 'webrtc' && Number.isFinite(seconds) && seconds > 0 && seconds <= 120) {
				downloadDurations.push(seconds);
			}
		},
		recordError(count = 1) {
			if (Number.isFinite(count) && count > 0) {
				pendingErrors += count;
			}
		},
		recordQualityChange() {
			pendingQualityChanges += 1;
		},
		destroy() {
			if (destroyed) {
				return;
			}
			destroyed = true;
			if (timer) {
				clearTimeout(timer);
				timer = null;
			}
			if (typeof document !== 'undefined') {
				document.removeEventListener('visibilitychange', onVisibility);
			}
		},
	};
}
