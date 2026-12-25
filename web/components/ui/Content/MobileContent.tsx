import { FC, useState } from 'react';
import { useTranslation } from 'react-i18next';
import dynamic from '@components/compat/dynamic';
import { ErrorBoundary } from 'react-error-boundary';
import { SocialLink } from '../../../interfaces/social-link.model';
import styles from './Content.module.scss';
import { CustomPageContent } from '../CustomPageContent/CustomPageContent';
import { ContentHeader } from '../../common/ContentHeader/ContentHeader';
import { ComponentError } from '../ComponentError/ComponentError';
import { LazyAntdBoundary } from '../../../src/LazyAntdBoundary';

export type MobileContentProps = {
	name: string;
	summary: string;
	tags: string[];
	socialHandles: SocialLink[];
	extraPageContent: string;
	setShowFollowModal: (show: boolean) => void;
	supportFediverseFeatures: boolean;
};

const FollowerCollection = dynamic(
	() =>
		import('../followers/FollowerCollection/FollowerCollection').then(
			mod => mod.FollowerCollection,
		),
	{ ssr: false },
);

const ComponentErrorFallback = ({ error, resetErrorBoundary }) => (
	<ComponentError
		message={error instanceof Error ? error.message : String(error)}
		componentName="MobileContent"
		retryFunction={resetErrorBoundary}
	/>
);

export const MobileContent: FC<MobileContentProps> = ({
	name,
	summary,
	tags,
	socialHandles,
	extraPageContent,
	setShowFollowModal,
	supportFediverseFeatures,
}) => {
	const { t } = useTranslation();
	const [activeTab, setActiveTab] = useState<'about' | 'followers'>('about');

	const aboutTabContent = (
		<>
			<ContentHeader name={name} summary={summary} tags={tags} links={socialHandles} logo="/logo" />
			{!!extraPageContent && (
				<div className={styles.bottomPageContentContainer}>
					<CustomPageContent content={extraPageContent} />
				</div>
			)}
		</>
	);
	const followersTabContent = (
		<div className={styles.bottomPageContentContainer}>
			<LazyAntdBoundary>
				<FollowerCollection name={name} onFollowButtonClick={() => setShowFollowModal(true)} />
			</LazyAntdBoundary>
		</div>
	);

	const tabs: Array<{ key: 'about' | 'followers'; label: string }> = [
		{ key: 'about', label: t('ui.tabs.about') },
	];
	if (supportFediverseFeatures) {
		tabs.push({ key: 'followers', label: t('ui.tabs.followers') });
	}

	return (
		<ErrorBoundary
			fallbackRender={({ error, resetErrorBoundary }) => (
				<ComponentErrorFallback error={error} resetErrorBoundary={resetErrorBoundary} />
			)}
		>
			{tabs.length > 1 ? (
				<div className={styles.lowerSectionMobileTabbed}>
					<div className={styles.mobileLiveTabs} role="tablist" aria-label={name}>
						{tabs.map(tab => {
							const selected = activeTab === tab.key;
							return (
								<button
									key={tab.key}
									type="button"
									role="tab"
									aria-selected={selected}
									tabIndex={selected ? 0 : -1}
									className={`${styles.mobileTabBtn} ${selected ? styles.mobileTabActive : ''}`}
									onClick={() => setActiveTab(tab.key)}
								>
									{tab.label}
								</button>
							);
						})}
					</div>
					<div role="tabpanel">
						{activeTab === 'about' ? aboutTabContent : followersTabContent}
					</div>
				</div>
			) : (
				<div>{aboutTabContent}</div>
			)}
		</ErrorBoundary>
	);
};
