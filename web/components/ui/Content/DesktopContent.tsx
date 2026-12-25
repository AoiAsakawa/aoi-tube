import { FC, useState } from 'react';
import { useTranslation } from 'react-i18next';
import dynamic from '@components/compat/dynamic';
import { ErrorBoundary } from 'react-error-boundary';
import styles from './Content.module.scss';
import { CustomPageContent } from '../CustomPageContent/CustomPageContent';
import { ComponentError } from '../ComponentError/ComponentError';
import { LazyAntdBoundary } from '../../../src/LazyAntdBoundary';

export type DesktopContentProps = {
	name: string;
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

export const DesktopContent: FC<DesktopContentProps> = ({
	name,
	extraPageContent,
	setShowFollowModal,
	supportFediverseFeatures,
}) => {
	const { t } = useTranslation();
	const [activeTab, setActiveTab] = useState<'about' | 'followers'>(
		extraPageContent ? 'about' : 'followers',
	);

	const tabs: Array<{ key: 'about' | 'followers'; label: string }> = [];
	if (extraPageContent) {
		tabs.push({ key: 'about', label: t('ui.tabs.about') });
	}
	if (supportFediverseFeatures) {
		tabs.push({ key: 'followers', label: t('ui.tabs.followers') });
	}

	const aboutTabContent = (
		<div className={styles.bottomPageContentContainer}>
			<CustomPageContent content={extraPageContent} />
		</div>
	);

	const followersTabContent = (
		<div className={styles.bottomPageContentContainer}>
			<LazyAntdBoundary>
				<FollowerCollection name={name} onFollowButtonClick={() => setShowFollowModal(true)} />
			</LazyAntdBoundary>
		</div>
	);

	if (tabs.length === 0) {
		return null;
	}

	return (
		<ErrorBoundary
			fallbackRender={({ error, resetErrorBoundary }) => (
				<ComponentError
					componentName="DesktopContent"
					message={error instanceof Error ? error.message : String(error)}
					retryFunction={resetErrorBoundary}
				/>
			)}
		>
			<div>
				{tabs.length > 1 ? (
					<>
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
					</>
				) : (
					aboutTabContent
				)}
			</div>
		</ErrorBoundary>
	);
};
