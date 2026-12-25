import { FC, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Archive, formatArchivePrice } from '../../../interfaces/archive.model';
import { archiveThumbnailURL } from '../../../utils/apis';
import styles from './ArchiveCard.module.scss';

export type ArchiveCardProps = {
	archive: Archive;
	onClick: () => void;
	// Kept optional for backwards compatibility; list view now uses an equal grid.
	hero?: boolean;
};

const PlaySvg: FC = () => (
	<svg viewBox="0 0 24 24" width="1em" height="1em" fill="currentColor" aria-hidden="true">
		<path d="M8 5.14v13.72a1 1 0 0 0 1.5.86l11-6.86a1 1 0 0 0 0-1.72l-11-6.86A1 1 0 0 0 8 5.14Z" />
	</svg>
);

const LockSvg: FC = () => (
	<svg viewBox="0 0 24 24" width="12" height="12" fill="currentColor" aria-hidden="true">
		<path d="M17 10h-1V7a4 4 0 0 0-8 0v3H7a2 2 0 0 0-2 2v7a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-7a2 2 0 0 0-2-2Zm-7-3a2 2 0 1 1 4 0v3h-4V7Z" />
	</svg>
);

// Format a duration as H:MM:SS, omitting the hours part when zero.
const formatDuration = (durationSeconds: number): string => {
	const total = Number.isFinite(durationSeconds) ? Math.max(0, Math.floor(durationSeconds)) : 0;
	const hours = Math.floor(total / 3600);
	const minutes = Math.floor((total % 3600) / 60);
	const seconds = total % 60;
	const paddedMinutes = String(minutes).padStart(2, '0');
	const paddedSeconds = String(seconds).padStart(2, '0');
	return hours > 0
		? `${hours}:${paddedMinutes}:${paddedSeconds}`
		: `${paddedMinutes}:${paddedSeconds}`;
};

// Preview card for a recorded stream: 16:9 thumbnail, duration, access badges,
// title and localized start date/time. Real <button> for keyboard access.
export const ArchiveCard: FC<ArchiveCardProps> = ({ archive, onClick }) => {
	const { t, i18n } = useTranslation();
	const [thumbnailFailed, setThumbnailFailed] = useState(false);

	const startedAt = new Date(archive.startedAt);
	const startedAtText = Number.isNaN(startedAt.getTime())
		? ''
		: new Intl.DateTimeFormat(i18n.language, { dateStyle: 'medium', timeStyle: 'short' }).format(
				startedAt,
			);
	const showThumbnail = !!archive.thumbnail && !thumbnailFailed;

	const isPaid = archive.accessMode === 'paid';
	const isPurchased = !!archive.purchased;
	const isMembersOnly = archive.accessMode === 'authenticated';
	const priceText = isPaid
		? formatArchivePrice(archive.price ?? 0, archive.currency, i18n.language)
		: '';

	return (
		<button type="button" className={styles.card} onClick={onClick}>
			<div className={styles.thumbnail}>
				{showThumbnail ? (
					<img
						className={styles.thumbnailImage}
						src={archiveThumbnailURL(archive.id)}
						alt=""
						aria-hidden="true"
						loading="lazy"
						onError={() => setThumbnailFailed(true)}
					/>
				) : (
					<span className={styles.placeholderGlyph} aria-hidden="true">
						<PlaySvg />
					</span>
				)}
				{isPurchased && (
					<span className={`${styles.badge} ${styles.ownedBadge}`}>
						{t('archives.paid.ownedBadge')}
					</span>
				)}
				{isPaid && !isPurchased && (
					<span className={`${styles.badge} ${styles.paidBadge}`}>
						<LockSvg />
						<span>{priceText}</span>
					</span>
				)}
				{isMembersOnly && (
					<span className={`${styles.badge} ${styles.membersBadge}`}>
						{t('archives.paid.membersBadge')}
					</span>
				)}
				<span className={styles.duration}>{formatDuration(archive.durationSeconds)}</span>
				<span className={styles.playGlyph} aria-hidden="true">
					<PlaySvg />
				</span>
			</div>
			<div className={styles.details}>
				<div className={styles.title}>{archive.title || t('archives.untitled')}</div>
				{(startedAtText || archive.quality) && (
					<div className={styles.date}>
						{startedAtText && <time dateTime={archive.startedAt}>{startedAtText}</time>}
						{archive.quality && <span className={styles.quality}>{archive.quality}</span>}
					</div>
				)}
			</div>
		</button>
	);
};
