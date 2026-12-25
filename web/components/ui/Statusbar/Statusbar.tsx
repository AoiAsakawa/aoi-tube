import { formatDistanceToNow, intervalToDuration } from 'date-fns';
import { getDateFnsLocale } from '../../../utils/dateFnsLocale';
import { FC, ReactNode, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { TFunction } from 'i18next';
import dynamic from '@components/compat/dynamic';
import classNames from 'classnames';
import styles from './Statusbar.module.scss';

// Lazy loaded components
const EyeFilled = dynamic(() => import('@ant-design/icons/EyeFilled'), {
	ssr: false,
});

export type StatusbarProps = {
	online: boolean;
	lastConnectTime?: Date;
	lastDisconnectTime?: Date;
	viewerCount: number;
	// Optional in-flow controls (e.g. WebRTC low-latency switch) placed on the
	// right so they never sit underneath the sticky mobile player.
	actions?: ReactNode;
	className?: string;
};

function makeDurationString(lastConnectTime: Date, t: TFunction): string {
	const diff = intervalToDuration({ start: lastConnectTime, end: new Date() });

	const days = diff.days ?? 0;
	const hours = diff.hours ?? 0;
	const minutes = diff.minutes ?? 0;
	const seconds = diff.seconds ?? 0;

	if (days >= 1) {
		return t('ui.statusbar.durationDaysHours', { days, hours });
	}
	if (hours >= 1) {
		return t('ui.statusbar.durationHoursMinutes', { hours, minutes });
	}

	return t('ui.statusbar.durationMinutesSeconds', { minutes, seconds });
}

export const Statusbar: FC<StatusbarProps> = ({
	online,
	lastConnectTime = null,
	lastDisconnectTime = null,
	viewerCount,
	actions,
	className,
}) => {
	const { t, i18n } = useTranslation();
	const [, setNow] = useState(new Date());

	// Set a timer to update the status bar.
	useEffect(() => {
		const interval = setInterval(() => setNow(new Date()), 1000);
		return () => {
			clearInterval(interval);
		};
	}, []);

	let onlineMessage = '';
	let rightSideMessage: ReactNode = null;
	if (online && lastConnectTime) {
		const duration = makeDurationString(new Date(lastConnectTime), t);
		onlineMessage = t('ui.statusbar.streamingFor', { duration });
		if (viewerCount > 0) {
			rightSideMessage = (
				<>
					<span className={styles.viewerIcon} aria-hidden="true">
						<EyeFilled />
					</span>
					<span>{viewerCount}</span>
				</>
			);
		}
	} else if (!online) {
		onlineMessage = t('ui.statusbar.offline');
		if (lastDisconnectTime) {
			rightSideMessage = t('ui.statusbar.lastLive', {
				time: formatDistanceToNow(new Date(lastDisconnectTime), {
					locale: getDateFnsLocale(i18n.language),
				}),
			});
		}
	}

	return (
		<div className={classNames(styles.statusbar, className)}>
			{/* Keep the second-by-second timer outside role="status" to avoid spamming screen readers. */}
			<span className={styles.onlineMessage}>
				<span className={styles.srOnly} role="status">
					{online ? t('video.chrome.live') : t('ui.statusbar.offline')}
				</span>
				<span className={styles.durationText}>{onlineMessage}</span>
			</span>
			{(rightSideMessage || actions) && (
				<div className={styles.rightGroup}>
					{rightSideMessage && <span className={styles.viewerCount}>{rightSideMessage}</span>}
					{actions}
				</div>
			)}
		</div>
	);
};
