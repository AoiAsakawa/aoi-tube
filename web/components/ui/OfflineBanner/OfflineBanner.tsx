import { FC } from 'react';
import { useTranslation } from 'react-i18next';
import { formatDistanceToNow } from 'date-fns';
import { getDateFnsLocale } from '../../../utils/dateFnsLocale';
import classNames from 'classnames';
import styles from './OfflineBanner.module.scss';
import { ClockIcon } from '../viewer-primitives/ViewerIcons';

export type OfflineBannerProps = {
	streamName: string;
	customText?: string;
	lastLive?: Date;
	notificationsEnabled: boolean;
	fediverseAccount?: string;
	twitterProfileUrl?: string;
	offlineMediaUrl?: string;
	offlineMediaType?: string;
	offlineMediaWidth?: number;
	offlineMediaHeight?: number;
	scheduleText?: string;
	showsHeader?: boolean;
	// On the home page, ContentHeader immediately below renders Notify/Follow
	// buttons; hiding the inline buttons here avoids duplicate CTAs.
	hideInlineActions?: boolean;
	onNotifyClick?: () => void;
	onFollowClick?: () => void;
	className?: string;
};

export const OfflineBanner: FC<OfflineBannerProps> = ({
	streamName,
	customText,
	lastLive,
	notificationsEnabled,
	fediverseAccount,
	twitterProfileUrl,
	offlineMediaUrl,
	offlineMediaType,
	offlineMediaWidth,
	offlineMediaHeight,
	scheduleText,
	showsHeader = true,
	hideInlineActions = false,
	onNotifyClick,
	onFollowClick,
	className,
}) => {
	const { t, i18n } = useTranslation();

	const hasActions =
		!hideInlineActions && (notificationsEnabled || !!fediverseAccount || !!twitterProfileUrl);

	const imgW = offlineMediaWidth && offlineMediaWidth > 0 ? offlineMediaWidth : 1280;
	const imgH = offlineMediaHeight && offlineMediaHeight > 0 ? offlineMediaHeight : 720;

	return (
		<div id="offline-banner" className={classNames(styles.banner, className)}>
			{offlineMediaUrl && (
				<div
					className={styles.mediaContainer}
					style={{ aspectRatio: `${imgW} / ${imgH}` }}
				>
					{offlineMediaType === 'video' ? (
						<video
							className={styles.offlineVideo}
							src={offlineMediaUrl}
							width={imgW}
							height={imgH}
							autoPlay
							loop
							muted
							playsInline
							controls={false}
						/>
					) : (
						<img
							className={styles.offlineImage}
							src={offlineMediaUrl}
							alt={streamName}
							width={imgW}
							height={imgH}
							fetchPriority="high"
							decoding="sync"
							loading="eager"
						/>
					)}
				</div>
			)}

			<div className={styles.body}>
				<div className={styles.statusRow}>
					<span className={styles.offlinePill}>{t('ui.statusbar.offline')}</span>
					{lastLive && (
						<span className={styles.lastLiveDate}>
							<ClockIcon size={14} className={styles.clockIcon} />
							{t('ui.offlineBanner.lastLive', {
								time: formatDistanceToNow(new Date(lastLive), {
									locale: getDateFnsLocale(i18n.language),
								}),
							})}
						</span>
					)}
				</div>

				{showsHeader && <div className={styles.header}>{streamName}</div>}

				{customText ? (
					<div className={styles.bodyText} dangerouslySetInnerHTML={{ __html: customText }} />
				) : (
					<p className={styles.bodyText}>{t('ui.offlineBanner.offlineCheckBackLater')}</p>
				)}

				{scheduleText && (
					<div className={styles.schedule}>
						<span className={styles.scheduleLabel}>{t('schedule.next')}</span>
						<span className={styles.scheduleText}>{scheduleText}</span>
					</div>
				)}

				{hasActions && (
					<div className={styles.actionRow}>
						{notificationsEnabled && onNotifyClick && (
							<button type="button" className={styles.primaryAction} onClick={onNotifyClick}>
								{t('ui.actions.notifyWhenLive')}
							</button>
						)}
						{fediverseAccount && onFollowClick && (
							<button type="button" className={styles.secondaryAction} onClick={onFollowClick}>
								{t('ui.offlineBanner.followFediverseAccount', { fediverseAccount })}
							</button>
						)}
						{twitterProfileUrl && (
							<a
								className={styles.secondaryAction}
								href={twitterProfileUrl}
								target="_blank"
								rel="noopener noreferrer"
							>
								{t('ui.offlineBanner.follow')}
							</a>
						)}
					</div>
				)}
			</div>
		</div>
	);
};
