import React, { FC, useEffect, useRef, useState, useCallback } from 'react';
import classNames from 'classnames';
import { useTranslation } from 'react-i18next';
import { PlayerChrome } from '../PlayerChrome/PlayerChrome';
import ViewerPing from '../viewer-ping';
import { withAccessToken } from '../../../utils/accessTokenUrl';
import { getLocalStorage, setLocalStorage, PLAYER_VOLUME } from '../../../utils/localStorage';
import type { PlaybackReporter } from '../metrics/playbackReporter';
import { playWithFallback } from '../playWithFallback';
import styles from './WebRTCPlayer.module.scss';

export interface WebRTCPlayerProps {
	serverUrl: string;
	online: boolean;
	className?: string;
	onConnectionStateChange?: (state: RTCPeerConnectionState) => void;
}

interface WebRTCConfig {
	enabled: boolean;
	iceServers: RTCIceServer[];
}

interface InboundVideoStats {
	type: string;
	kind?: string;
	ssrc?: number;
	frameWidth?: number;
	frameHeight?: number;
	framesPerSecond?: number;
	bytesReceived?: number;
	timestamp?: number;
	freezeCount?: number;
	jitterBufferDelay?: number;
	jitterBufferEmittedCount?: number;
}

// Same viewer heartbeat as the HLS player: without it WebRTC-only viewers
// never appeared in the viewer count.
const ping = new ViewerPing();

const ICE_GATHER_TIMEOUT_MS = 2000;
const CONNECT_WATCHDOG_MS = 10_000;

export const WebRTCPlayer: FC<WebRTCPlayerProps> = ({
	serverUrl,
	online,
	className,
	onConnectionStateChange,
}) => {
	const { t } = useTranslation();
	const videoRef = useRef<HTMLVideoElement>(null);
	const peerConnectionRef = useRef<RTCPeerConnection | null>(null);
	const remoteStreamRef = useRef<MediaStream | null>(null);
	const viewerIdRef = useRef<string | null>(null);
	const mountedRef = useRef(true);
	const retryTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
	const watchdogRef = useRef<ReturnType<typeof setTimeout> | null>(null);
	const reporterRef = useRef<PlaybackReporter | null>(null);
	const isConnectingRef = useRef(false);
	const onStateChangeRef = useRef(onConnectionStateChange);

	const [connectionState, setConnectionState] = useState<RTCPeerConnectionState>('connecting');
	const [needsUnmute, setNeedsUnmute] = useState(false);
	const [error, setError] = useState<string | null>(null);
	const [videoStats, setVideoStats] = useState<{
		width: number;
		height: number;
		fps: number;
		bitrateKbps?: number;
		latencyMs?: number;
		rttMs?: number;
	} | null>(null);

	const lastSampleRef = useRef<{
		ssrc?: number;
		bytes: number;
		ts: number;
		jitterDelay: number;
		jitterCount: number;
		freezes: number;
	} | null>(null);

	useEffect(() => {
		onStateChangeRef.current = onConnectionStateChange;
	}, [onConnectionStateChange]);

	const clearWatchdog = () => {
		if (watchdogRef.current) {
			clearTimeout(watchdogRef.current);
			watchdogRef.current = null;
		}
	};

	const fetchConfig = async (): Promise<WebRTCConfig | null> => {
		try {
			const response = await fetch(withAccessToken(`${serverUrl}/api/webrtc/config`));
			if (!response.ok) {
				throw new Error('WebRTC configuration not available');
			}
			const data = await response.json();
			return {
				enabled: data.enabled,
				iceServers: data.iceServers || [{ urls: 'stun:stun.l.google.com:19302' }],
			};
		} catch (err) {
			console.error('Failed to fetch WebRTC config:', err);
			return null;
		}
	};

	const disconnect = useCallback(() => {
		clearWatchdog();
		if (retryTimerRef.current) {
			clearTimeout(retryTimerRef.current);
			retryTimerRef.current = null;
		}
		if (peerConnectionRef.current) {
			peerConnectionRef.current.close();
			peerConnectionRef.current = null;
		}
		if (viewerIdRef.current) {
			fetch(withAccessToken(`${serverUrl}/api/webrtc/disconnect?viewerId=${viewerIdRef.current}`), {
				method: 'POST',
			}).catch(console.error);
			viewerIdRef.current = null;
		}
		remoteStreamRef.current = null;
		lastSampleRef.current = null;
		if (videoRef.current) {
			videoRef.current.srcObject = null;
		}
		setConnectionState('closed');
	}, [serverUrl]);

	const enableSound = () => {
		const v = videoRef.current;
		if (!v) {
			return;
		}
		v.muted = false;
		setNeedsUnmute(false);
		v.play().catch(() => {});
	};

	const connect = useCallback(async () => {
		if (isConnectingRef.current || !online || !mountedRef.current) return;

		isConnectingRef.current = true;
		setError(null);
		setConnectionState('connecting');
		clearWatchdog();
		watchdogRef.current = setTimeout(() => {
			if (!mountedRef.current) {
				return;
			}
			const pc = peerConnectionRef.current;
			if (!pc || pc.connectionState !== 'connected') {
				reporterRef.current?.recordError(1);
				onStateChangeRef.current?.('failed');
			}
		}, CONNECT_WATCHDOG_MS);

		try {
			const config = await fetchConfig();
			if (!config?.enabled) {
				clearWatchdog();
				setError(t('video.webrtcPlayer.notAvailable'));
				onStateChangeRef.current?.('failed');
				return;
			}

			const pc = new RTCPeerConnection({
				iceServers: config.iceServers,
			});
			peerConnectionRef.current = pc;

			const mediaStream = new MediaStream();
			remoteStreamRef.current = mediaStream;
			if (videoRef.current && videoRef.current.srcObject !== mediaStream) {
				videoRef.current.srcObject = mediaStream;
			}

			pc.ontrack = event => {
				if (!mountedRef.current) {
					return;
				}
				const target = remoteStreamRef.current;
				if (target && !target.getTrackById(event.track.id)) {
					target.addTrack(event.track);
				}
				const videoEl = videoRef.current;
				if (videoEl && event.track.kind === 'video') {
					videoEl.playsInline = true;
					void playWithFallback(videoEl, () => setNeedsUnmute(true));
				}
			};

			pc.onconnectionstatechange = () => {
				const state = pc.connectionState;
				setConnectionState(state);
				if (state === 'connected') {
					clearWatchdog();
					onStateChangeRef.current?.(state);
					return;
				}
				if (state === 'failed' || state === 'disconnected') {
					reporterRef.current?.recordError(1);
					setError(t('video.webrtcPlayer.disconnectedRetrying'));
					if (state === 'failed') {
						clearWatchdog();
						onStateChangeRef.current?.(state);
						return;
					}
					if (retryTimerRef.current) {
						clearTimeout(retryTimerRef.current);
					}
					retryTimerRef.current = setTimeout(() => {
						if (mountedRef.current) {
							connect();
						}
					}, 3000);
				}
			};

			pc.onicecandidate = async event => {
				if (event.candidate && viewerIdRef.current) {
					try {
						await fetch(withAccessToken(`${serverUrl}/api/webrtc/ice`), {
							method: 'POST',
							headers: { 'Content-Type': 'application/json' },
							body: JSON.stringify({
								viewerId: viewerIdRef.current,
								candidate: event.candidate.candidate,
								sdpMid: event.candidate.sdpMid,
								sdpMLineIndex: event.candidate.sdpMLineIndex,
							}),
						});
					} catch (err) {
						console.error('Failed to send ICE candidate:', err);
					}
				}
			};

			pc.addTransceiver('video', { direction: 'recvonly' });
			pc.addTransceiver('audio', { direction: 'recvonly' });

			const offer = await pc.createOffer();
			await pc.setLocalDescription(offer);

			// Cap ICE gathering wait since trickle ICE candidates are sent as they arrive.
			await new Promise<void>(resolve => {
				if (pc.iceGatheringState === 'complete') {
					resolve();
					return;
				}
				const timeout = setTimeout(resolve, ICE_GATHER_TIMEOUT_MS);
				pc.onicegatheringstatechange = () => {
					if (pc.iceGatheringState === 'complete') {
						clearTimeout(timeout);
						resolve();
					}
				};
			});

			const response = await fetch(withAccessToken(`${serverUrl}/api/webrtc/offer`), {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({
					sdp: pc.localDescription?.sdp,
				}),
			});

			if (!response.ok) {
				const errorData = await response.json();
				throw new Error(errorData.message || 'Failed to connect');
			}

			const data = await response.json();
			viewerIdRef.current = data.viewerId;

			await pc.setRemoteDescription(
				new RTCSessionDescription({
					type: 'answer',
					sdp: data.sdp,
				}),
			);
		} catch (err) {
			console.error('WebRTC connection error:', err);
			reporterRef.current?.recordError(1);
			setError(err instanceof Error ? err.message : t('video.webrtcPlayer.connectionFailed'));
			disconnect();
			onStateChangeRef.current?.('failed');
		} finally {
			isConnectingRef.current = false;
		}
	}, [serverUrl, online, disconnect, t]);

	useEffect(() => {
		let cancelled = false;
		if (online) {
			void import('../metrics/playbackReporter')
				.then(({ createPlaybackReporter }) => {
					if (cancelled) {
						return;
					}
					reporterRef.current = createPlaybackReporter('webrtc');
				})
				.catch(() => {});
			void connect();
		} else {
			disconnect();
		}

		return () => {
			cancelled = true;
			reporterRef.current?.destroy();
			reporterRef.current = null;
			disconnect();
		};
	}, [online, connect, disconnect]);

	// Share volume/mute state with OwncastPlayer via localStorage.
	useEffect(() => {
		const v = videoRef.current;
		if (!v) {
			return undefined;
		}
		const saved = parseFloat(getLocalStorage(PLAYER_VOLUME));
		if (!Number.isNaN(saved)) {
			v.volume = Math.min(Math.max(saved, 0), 1);
			v.muted = saved === 0;
		}
		const persist = () => {
			setLocalStorage(PLAYER_VOLUME, v.muted ? 0 : v.volume);
			if (!v.muted) {
				setNeedsUnmute(false);
			}
		};
		v.addEventListener('volumechange', persist);
		return () => v.removeEventListener('volumechange', persist);
	}, []);

	useEffect(() => {
		mountedRef.current = true;
		return () => {
			mountedRef.current = false;
			clearWatchdog();
			if (retryTimerRef.current) {
				clearTimeout(retryTimerRef.current);
				retryTimerRef.current = null;
			}
		};
	}, []);

	useEffect(() => {
		if (connectionState === 'connected') {
			ping.start();
		} else {
			ping.stop();
		}
		return () => ping.stop();
	}, [connectionState]);

	// Poll getStats() every 2s for settings stream info & playback telemetry.
	useEffect(() => {
		if (connectionState !== 'connected') {
			setVideoStats(null);
			lastSampleRef.current = null;
			return undefined;
		}
		const timer = setInterval(async () => {
			const pc = peerConnectionRef.current;
			if (!pc) return;
			try {
				const stats = await pc.getStats();
				let width = 0;
				let height = 0;
				let fps = 0;
				let rttSec = 0;
				let bufferSec = 0;
				let bitrateKbps: number | undefined;
				let latencyMs = 0;
				stats.forEach(report => {
					const s = report as InboundVideoStats & {
						nominated?: boolean;
						currentRoundTripTime?: number;
					};
					if (s.type === 'candidate-pair' && s.nominated && s.currentRoundTripTime) {
						rttSec = s.currentRoundTripTime;
					}
					if (s.type === 'inbound-rtp' && s.kind === 'video') {
						if (s.frameHeight) {
							width = s.frameWidth || 0;
							height = s.frameHeight;
							fps = Math.round(s.framesPerSecond || 0);
						}
						const prev = lastSampleRef.current;
						const ssrcChanged = prev && s.ssrc !== undefined && prev.ssrc !== undefined && s.ssrc !== prev.ssrc;
						const bytes = typeof s.bytesReceived === 'number' ? s.bytesReceived : 0;
						const ts = typeof s.timestamp === 'number' ? s.timestamp : performance.now();
						const jDelay = typeof s.jitterBufferDelay === 'number' ? s.jitterBufferDelay : 0;
						const jCount = typeof s.jitterBufferEmittedCount === 'number' ? s.jitterBufferEmittedCount : 0;
						const freezes = typeof s.freezeCount === 'number' ? s.freezeCount : 0;

						if (prev && !ssrcChanged) {
							const dtMs = ts - prev.ts;
							const dBytes = bytes - prev.bytes;
							if (dtMs > 0 && dBytes >= 0) {
								bitrateKbps = ((dBytes * 8) / dtMs);
								reporterRef.current?.recordBandwidth(bitrateKbps);
							}
							if (jCount > prev.jitterCount) {
								bufferSec = (jDelay - prev.jitterDelay) / (jCount - prev.jitterCount);
							}
							const dFreezes = freezes - prev.freezes;
							if (dFreezes > 0) {
								reporterRef.current?.recordError(dFreezes);
							}
						}
						lastSampleRef.current = {
							ssrc: s.ssrc,
							bytes,
							ts,
							jitterDelay: jDelay,
							jitterCount: jCount,
							freezes,
						};
					}
				});

				if (bufferSec > 0 || rttSec > 0) {
					const estSec = rttSec / 2 + bufferSec;
					latencyMs = Math.round(estSec * 1000);
					reporterRef.current?.recordLatency(estSec);
				}
				if (height) {
					setVideoStats({
						width,
						height,
						fps,
						bitrateKbps,
						latencyMs,
						rttMs: rttSec > 0 ? Math.round(rttSec * 1000) : undefined,
					});
				}
			} catch {
				// Stats are informational only.
			}
		}, 2000);
		return () => clearInterval(timer);
	}, [connectionState]);

	const handleRetry = () => {
		disconnect();
		setTimeout(() => {
			void connect();
		}, 500);
	};

	const streamInfoLines: { label: string; value: string }[] = [
		{ label: 'Protocol', value: 'WebRTC' },
		{
			label: 'Status',
			value: connectionState === 'connected' ? t('chat.connected') : connectionState,
		},
		...(videoStats?.height
			? [
					{
						label: 'Resolution',
						value: `${videoStats.height}p${videoStats.fps ? ` · ${videoStats.fps} fps` : ''}`,
					},
				]
			: []),
		...(videoStats?.bitrateKbps && videoStats.bitrateKbps > 0
			? [
					{
						label: 'Bitrate',
						value:
							videoStats.bitrateKbps >= 1000
								? `${(videoStats.bitrateKbps / 1000).toFixed(2)} Mbps`
								: `${Math.round(videoStats.bitrateKbps)} kbps`,
					},
				]
			: []),
		...(videoStats?.latencyMs && videoStats.latencyMs > 0
			? [
					{
						label: 'Est. Latency',
						value: `${(videoStats.latencyMs / 1000).toFixed(2)}s`,
					},
				]
			: videoStats?.rttMs
				? [{ label: 'RTT', value: `${videoStats.rttMs} ms` }]
				: []),
	];

	return (
		<div className={classNames(styles.container, className)}>
			<video
				ref={videoRef}
				className={styles.video}
				autoPlay
				playsInline
				muted={false}
				onPlaying={() => reporterRef.current?.setPaused(false)}
				onPause={() => reporterRef.current?.setPaused(true)}
			/>
			{/* Identical PlayerChrome as OwncastPlayer: no floating ProtocolBadge,
			    stream metadata lives inside the gear menu. */}
			<PlayerChrome videoRef={videoRef} isLive streamInfo={streamInfoLines} />

			{needsUnmute && connectionState === 'connected' && (
				<button type="button" className={styles.unmuteHint} onClick={enableSound}>
					🔇 {t('video.tapForSound')}
				</button>
			)}

			{error && (
				<div className={styles.errorOverlay}>
					<div className={styles.errorMessage}>
						<span>{error}</span>
						<button type="button" onClick={handleRetry} className={styles.retryButton}>
							{t('video.webrtcPlayer.retry')}
						</button>
					</div>
				</div>
			)}

			{connectionState === 'connecting' && !error && (
				<div className={styles.connectingOverlay}>
					<div className={styles.spinner} />
					<span>{t('video.webrtcPlayer.connecting')}</span>
				</div>
			)}
		</div>
	);
};

export default WebRTCPlayer;
