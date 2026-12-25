import { FC, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import Link from '@components/compat/Link';
import { useRouter } from '@components/compat/router';
import { ArchiveCard } from '../ArchiveCard/ArchiveCard';
import { Archive } from '../../../interfaces/archive.model';
import { ARCHIVES, getUnauthedData, withArchiveAccessToken } from '../../../utils/apis';
import { useAccessToken } from '../../stores/zustand-store';
import styles from './ArchivesRow.module.scss';

// Maximum number of recordings surfaced on the main page; the full list
// lives on the /archives page.
const MAX_ARCHIVES_SHOWN = 8;

export interface ArchivesRowProps {
	archives?: Archive[];
	loading?: boolean;
	reserveSpace?: boolean;
}

// A self-contained, horizontally scrollable strip of recent stream
// recordings for the viewer main page. When `archives` is passed from the
// parent, it reuses that data without firing a duplicate GET /api/archives.
export const ArchivesRow: FC<ArchivesRowProps> = ({
	archives: propArchives,
	loading = false,
	reserveSpace = false,
}) => {
	const { t } = useTranslation();
	const router = useRouter();
	const accessToken = useAccessToken();
	const [fetchedArchives, setFetchedArchives] = useState<Archive[]>([]);

	const isControlled = propArchives !== undefined;

	// Include the viewer's token so paid archives carry the correct `purchased`
	// flag (and therefore the owned/locked badges) on the top-page strip.
	useEffect(() => {
		if (isControlled) {
			return () => {};
		}
		let cancelled = false;
		const load = async () => {
			try {
				const data = await getUnauthedData(withArchiveAccessToken(ARCHIVES, accessToken));
				if (!cancelled && Array.isArray(data)) {
					setFetchedArchives(data);
				}
			} catch (_error) {
				// Keep rendering nothing when the archive list cannot be loaded.
			}
		};
		load();
		return () => {
			cancelled = true;
		};
	}, [accessToken, isControlled]);

	const archives = isControlled ? propArchives : fetchedArchives;

	if (archives.length === 0) {
		if (loading && reserveSpace) {
			return (
				<section
					className={styles.container}
					aria-label={t('archives.recentTitle')}
					aria-busy="true"
				>
					<div className={styles.header}>
						<h2 className={styles.heading}>{t('archives.recentTitle')}</h2>
					</div>
					<div className={styles.row}>
						{[0, 1].map(idx => (
							<div key={idx} className={styles.cardWrapper}>
								<div className={styles.skeletonCard} aria-hidden="true">
									<div className={styles.skeletonThumb} />
									<div className={styles.skeletonBody} />
								</div>
							</div>
						))}
					</div>
				</section>
			);
		}
		return null;
	}

	return (
		<section className={styles.container} aria-label={t('archives.recentTitle')}>
			<div className={styles.header}>
				<h2 className={styles.heading}>{t('archives.recentTitle')}</h2>
				<Link href="/archives" className={styles.viewAllLink}>
					{t('archives.viewAll')}
				</Link>
			</div>
			<div className={styles.row}>
				{archives.slice(0, MAX_ARCHIVES_SHOWN).map(archive => (
					<div key={archive.id} className={styles.cardWrapper}>
						<ArchiveCard
							archive={archive}
							onClick={() => router.push(`/archives?watch=${encodeURIComponent(archive.id)}`)}
						/>
					</div>
				))}
			</div>
		</section>
	);
};
