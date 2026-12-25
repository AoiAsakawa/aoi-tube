import { FC } from 'react';
import { useTranslation } from 'react-i18next';
import Link from '@components/compat/Link';
import styles from './Footer.module.scss';
import { useClientConfig, useServerStatus } from '../../stores/zustand-store';

export const Footer: FC = () => {
	const { t } = useTranslation();
	const clientStatus = useServerStatus();
	const clientConfig = useClientConfig();
	const { versionNumber } = clientStatus;
	const nav = clientConfig.navigation;
	const hasArchives = !!nav?.hasPublicArchives;
	const tokushohoEnabled = !!nav?.tokushohoEnabled;
	const tokushohoTitle = nav?.tokushohoTitle || '';
	const faqEnabled = !!nav?.faqEnabled;

	return (
		<footer className={styles.footer} id="footer">
			<span>
				Powered by <a href="https://github.com/AoiAsakawa/aoi-tube">AoiTube v{versionNumber}</a>
			</span>
			<span className={styles.links}>
				{hasArchives && <Link href="/archives">{t('ui.footer.archives')}</Link>}
				{tokushohoEnabled && (
					<Link href="/tokushoho">{tokushohoTitle || t('ui.footer.tokushoho')}</Link>
				)}
				{faqEnabled && <Link href="/faq">{t('ui.footer.faq')}</Link>}
				<a href="https://github.com/AoiAsakawa/aoi-tube/tree/main/docs" target="_blank" rel="noreferrer">
					{t('ui.footer.documentation')}
				</a>
				<a href="https://github.com/AoiAsakawa/aoi-tube/blob/main/CONTRIBUTING.md" target="_blank" rel="noreferrer">
					{t('ui.footer.contribute')}
				</a>
				<a href="https://github.com/AoiAsakawa/aoi-tube" target="_blank" rel="noreferrer">
					{t('ui.footer.sourceCode')}
				</a>
			</span>
		</footer>
	);
};
