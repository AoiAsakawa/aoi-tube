import Head from '@components/compat/Head';
import { FC, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { fetchData } from '../../../utils/apis';
import { PageShell } from '../PageShell/PageShell';
import { PageEmpty, PageLoading } from '../AsyncStates/AsyncStates';
import '../../../styles/prose.scss';

// Server-configured markdown document shape shared by the FAQ and tokushoho
// endpoints: the server compiles and sanitizes markdown into htmlContent
// using goldmark + bluemonday so no client markdown parser or raw HTML
// fallback ever runs in the browser.
type MarkdownDocInfo = {
	enabled: boolean;
	title?: string;
	htmlContent?: string;
};

export type MarkdownDocPageProps = {
	titleKey: string;
	endpoint: string;
};

export const MarkdownDocPage: FC<MarkdownDocPageProps> = ({ titleKey, endpoint }) => {
	const { t } = useTranslation();
	const [info, setInfo] = useState<MarkdownDocInfo | null>(null);
	const [loading, setLoading] = useState(true);

	useEffect(() => {
		let cancelled = false;
		const load = async () => {
			try {
				const data = await fetchData(endpoint);
				if (!cancelled) {
					setInfo(data && data.enabled ? data : null);
				}
			} catch (err) {
				console.error('Failed to fetch markdown document:', err);
				if (!cancelled) {
					setInfo(null);
				}
			} finally {
				if (!cancelled) {
					setLoading(false);
				}
			}
		};
		load();
		return () => {
			cancelled = true;
		};
	}, [endpoint]);

	let body;
	if (loading) {
		body = <PageLoading />;
	} else if (!info || !info.htmlContent) {
		body = <PageEmpty />;
	} else {
		body = (
			<div
				className="markdownProse"
				dangerouslySetInnerHTML={{ __html: info.htmlContent }}
			/>
		);
	}

	const pageTitle = info?.title?.trim() || t(titleKey);

	return (
		<PageShell
			variant="prose"
			title={pageTitle}
			backTo={{ href: '/', label: t('page.backToHome') }}
		>
			<Head>
				<title>{pageTitle}</title>
			</Head>
			{body}
		</PageShell>
	);
};
