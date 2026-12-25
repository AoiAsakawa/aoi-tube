/**
 * Attempts to start playback with sound first. If the browser blocks unmuted
 * autoplay (NotAllowedError), retries muted and notifies the caller so a
 * consistent "tap for sound" hint can be shown.
 */
export async function playWithFallback(
	video: HTMLVideoElement,
	onNeedsUnmute: () => void,
): Promise<boolean> {
	try {
		await video.play();
		return true;
	} catch (err) {
		const isNotAllowed =
			typeof DOMException !== 'undefined' &&
			err instanceof DOMException &&
			err.name === 'NotAllowedError';
		if (!isNotAllowed || video.muted) {
			return false;
		}
		video.muted = true;
		try {
			await video.play();
			onNeedsUnmute();
			return true;
		} catch {
			return false;
		}
	}
}
