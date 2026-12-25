import { FC, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import dynamic from '@components/compat/dynamic';
import classnames from 'classnames';
import ActionButtons from './ActionButtons';
import { LOCAL_STORAGE_KEYS, getLocalStorage, setLocalStorage } from '../../../utils/localStorage';
import isPushNotificationSupported from '../../../utils/browserPushNotifications';
import { useMediaQuery } from '../../../utils/use-media-query';

import {
	useClientConfig,
	useCurrentUser,
	useChatVisibleToggle,
	useAppState,
	useIsOnline,
	useIsMobile,
	useSetIsMobile,
	useServerStatus,
	useIsChatAvailable,
	useChatAuthenticated,
} from '../../stores/zustand-store';

import styles from './Content.module.scss';
import primStyles from '../viewer-primitives/ViewerPrimitives.module.scss';
import { OfflineBanner } from '../OfflineBanner/OfflineBanner';
import { Statusbar } from '../Statusbar/Statusbar';
import { ExternalAction } from '../../../interfaces/external-action';
import { DesktopContent } from './DesktopContent';
import { ContentHeader } from '../../common/ContentHeader/ContentHeader';
import { MobileContent } from './MobileContent';
import { useArchives } from '../../../utils/use-archives';
import type { SidebarProps } from '../Sidebar/Sidebar';
import { LazyAntdBoundary } from '../../../src/LazyAntdBoundary';

const NativeSkeleton: FC<{ rows?: number }> = ({ rows = 6 }) => (
	<div className={primStyles.skeleton} aria-hidden="true">
		{Array.from({ length: rows }).map((_, i) => (
			<div
				key={i}
				className={primStyles.skeletonLine}
				style={{ width: i === rows - 1 ? '65%' : '100%' }}
			/>
		))}
	</div>
);

const Modal = dynamic(() => import('../Modal/Modal').then(mod => mod.Modal), {
	ssr: false,
});

// Lazy loaded components.
// Keeping Sidebar (which pulls ChatContainer + Slate + Virtuoso) behind a
// dynamic import ensures the offline viewer first-load bundle stays lean.
const ChatHost = dynamic<SidebarProps>(
	() => import('../Sidebar/Sidebar').then(mod => mod.Sidebar),
	{
		ssr: false,
		loading: () => (
			<div className={styles.chatSkeleton}>
				<NativeSkeleton rows={6} />
			</div>
		),
	},
);

const FollowModal = dynamic(
	() => import('../../modals/FollowModal/FollowModal').then(mod => mod.FollowModal),
	{
		ssr: false,
		loading: () => <NativeSkeleton rows={6} />,
	},
);

const BrowserNotifyModal = dynamic(
	() =>
		import('../../modals/BrowserNotifyModal/BrowserNotifyModal').then(
			mod => mod.BrowserNotifyModal,
		),
	{
		ssr: false,
		loading: () => <NativeSkeleton rows={5} />,
	},
);

const OwncastPlayer = dynamic(
	() => import('../../video/OwncastPlayer/OwncastPlayer').then(mod => mod.OwncastPlayer),
	{
		ssr: false,
		loading: () => <div className={styles.playerPlaceholder} />,
	},
);

// Only loaded when a viewer opts into the experimental low-latency (WebRTC)
// player, so the WebRTC signaling code stays out of the default bundle.
const WebRTCPlayer = dynamic(
	() => import('../../video/WebRTCPlayer/WebRTCPlayer').then(mod => mod.WebRTCPlayer),
	{
		ssr: false,
		loading: () => <div className={styles.playerPlaceholder} />,
	},
);

// Strip of recent stream recordings. Reserve height while the chunk loads so
// DesktopContent directly below does not shift when public archives exist.
const ArchivesRow = dynamic(
	() => import('../ArchivesRow/ArchivesRow').then(mod => mod.ArchivesRow),
	{
		ssr: false,
		loading: () => <div aria-hidden="true" style={{ minHeight: 268 }} />,
	},
);

const ExternalModal = ({ externalActionToDisplay, setExternalActionToDisplay }) => {
	const { title, description, url, html } = externalActionToDisplay;
	return (
		<Modal
			title={description || title}
			url={url}
			open={!!externalActionToDisplay}
			height="80vh"
			handleCancel={() => setExternalActionToDisplay(null)}
		>
			{html ? (
				<div
					dangerouslySetInnerHTML={{ __html: html }}
					style={{
						height: '100%',
						width: '100%',
						overflow: 'auto',
					}}
				/>
			) : null}
		</Modal>
	);
};

type MobileTab = 'chat' | 'info' | 'archives';

export const Content: FC = () => {
	const { t } = useTranslation();
	const appState = useAppState();
	const clientConfig = useClientConfig();
	const chatVisibleToggle = useChatVisibleToggle();
	const currentUser = useCurrentUser();
	const serverStatus = useServerStatus();
	const isMobile = useIsMobile();
	const setIsMobile = useSetIsMobile();
	const hasPublicArchivesFlag = !!clientConfig.navigation?.hasPublicArchives;
	const { archives, loading: archivesLoading } = useArchives(hasPublicArchivesFlag);
	const hasArchives = hasPublicArchivesFlag && archives.length > 0;

	const [lowLatencyMode, setLowLatencyMode] = useState(false);
	const [webrtcFallbackNotice, setWebrtcFallbackNotice] = useState<string | null>(null);
	const webRTCAvailable = !!serverStatus.protocol?.webrtcEnabled;
	const hlsModeLabel = serverStatus.protocol?.llhlsEnabled ? 'LL-HLS' : 'HLS';
	const dvrAvailable = !!serverStatus.dvrAvailable;
	const online = useIsOnline();
	const isChatAvailable = useIsChatAvailable();
	const chatAuthenticated = useChatAuthenticated();

	const { viewerCount, lastConnectTime, lastDisconnectTime, streamTitle } = useServerStatus();
	const {
		extraPageContent,
		name,
		summary,
		socialHandles,
		tags,
		externalActions,
		offlineMessage,
		offlineMediaUrl,
		offlineMediaType,
		offlineMediaWidth,
		offlineMediaHeight,
		streamSchedule,
		chatDisabled,
		federation,
		notifications,
	} = clientConfig;
	const twitterProfileUrl =
		socialHandles?.find(h => (h?.platform || '').toLowerCase() === 'twitter')?.url || null;
	const [showNotifyReminder, setShowNotifyReminder] = useState(false);
	const [showNotifyModal, setShowNotifyModal] = useState(false);
	const [showFollowModal, setShowFollowModal] = useState(false);
	const { account: fediverseAccount, enabled: fediverseEnabled } = federation;
	const { browser: browserNotifications } = notifications;
	const { enabled: browserNotificationsEnabled } = browserNotifications;
	const { online: isStreamLive } = serverStatus;
	const auth = clientConfig.authentication;
	const playbackBlocked =
		!!auth?.requireTwitterAuth &&
		(auth.xAuthEnabled ||
			auth.discordAuthEnabled ||
			auth.twitterAuthEnabled ||
			auth.googleAuthEnabled ||
			auth.githubAuthEnabled) &&
		!chatAuthenticated;
	const [externalActionToDisplay, setExternalActionToDisplay] = useState<ExternalAction>(null);

	const [supportsBrowserNotifications, setSupportsBrowserNotifications] = useState(false);
	const supportFediverseFeatures = fediverseEnabled;

	const externalActionSelected = (action: ExternalAction) => {
		const { openExternally, url } = action;
		if (openExternally && url) {
			window.open(url, '_blank');
		} else {
			setExternalActionToDisplay(action);
		}
	};

	const incrementVisitCounter = () => {
		let visits = parseInt(getLocalStorage(LOCAL_STORAGE_KEYS.userVisitCount), 10);
		if (Number.isNaN(visits)) {
			visits = 0;
		}

		setLocalStorage(LOCAL_STORAGE_KEYS.userVisitCount, visits + 1);

		if (visits > 2 && !getLocalStorage(LOCAL_STORAGE_KEYS.hasDisplayedNotificationModal)) {
			setShowNotifyReminder(true);
		}
	};

	const disableNotifyReminderPopup = () => {
		setShowNotifyModal(false);
		setShowNotifyReminder(false);
		setLocalStorage(LOCAL_STORAGE_KEYS.hasDisplayedNotificationModal, true);
	};

	const isNarrow = useMediaQuery('(max-width: 1023.98px)');
	const isMobileViewport = useMediaQuery('(max-width: 767.98px)');
	useEffect(() => {
		setIsMobile(isMobileViewport);
	}, [isMobileViewport]);

	useEffect(() => {
		incrementVisitCounter();
	}, []);

	useEffect(() => {
		setSupportsBrowserNotifications(isPushNotificationSupported() && browserNotificationsEnabled);
	}, [browserNotificationsEnabled]);

	// Desktop dock honors chatVisibleToggle; narrow/mobile screens separate
	// tab access from the desktop toggle so hiding desktop chat and resizing
	// down never locks viewers out of chat.
	// Use server/config availability to show the chat tab immediately on live mobile
	// while the WebSocket connects; inside ChatHost a spinner renders until user hydration completes.
	const isModerator = !!currentUser?.isModerator;
	const chatEnabled = (isChatAvailable || isModerator || (isStreamLive && !!clientConfig)) && !chatDisabled;
	const chatDocked = chatEnabled && chatVisibleToggle && !isNarrow;

	const [mobileTab, setMobileTab] = useState<MobileTab>('chat');
	// Derive the active tab instead of overwriting mobileTab in an effect:
	// before WebSocket connects, chatEnabled is temporarily false, which used
	// to lock the tab permanently on 'info'.
	const effectiveMobileTab: MobileTab =
		!chatEnabled && mobileTab === 'chat'
			? 'info'
			: !hasArchives && mobileTab === 'archives'
				? chatEnabled
					? 'chat'
					: 'info'
				: mobileTab;

	// Sticky-mount ChatHost once requested so desktop <-> mobile resizing or
	// switching mobile tabs never remounts ChatContainer or loses scroll state.
	// Keep mobile live tabs active during GOODBYE_STATE (5 min post-stream) and
	// for moderators while chat remains enabled.
	const showMobileLiveTabs = isNarrow && (isStreamLive || (chatEnabled && (isChatAvailable || isModerator)));
	const chatWanted =
		chatEnabled && (isNarrow ? showMobileLiveTabs && effectiveMobileTab === 'chat' : chatVisibleToggle);
	const [chatMounted, setChatMounted] = useState(false);
	useEffect(() => {
		if (!chatEnabled) {
			setChatMounted(false);
		} else if (chatWanted) {
			setChatMounted(true);
		}
	}, [chatEnabled, chatWanted]);

	const chatVisibleNow = isNarrow
		? showMobileLiveTabs && effectiveMobileTab === 'chat' && chatEnabled
		: chatDocked;

	// Trigger a resize tick when returning to the chat tab so Virtuoso re-measures
	// its scroll viewport cleanly after being hidden off-screen.
	useEffect(() => {
		if (chatVisibleNow) {
			const id = requestAnimationFrame(() => {
				window.dispatchEvent(new Event('resize'));
			});
			return () => cancelAnimationFrame(id);
		}
		return undefined;
	}, [chatVisibleNow]);

	const availableMobileTabs: MobileTab[] = [
		...(chatEnabled ? (['chat'] as MobileTab[]) : []),
		'info',
		...(hasArchives ? (['archives'] as MobileTab[]) : []),
	];

	const handleMobileTabKeyDown = (e: React.KeyboardEvent, idx: number) => {
		if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight' && e.key !== 'Home' && e.key !== 'End') {
			return;
		}
		e.preventDefault();
		const len = availableMobileTabs.length;
		let nextIdx = idx;
		if (e.key === 'ArrowRight') nextIdx = (idx + 1) % len;
		else if (e.key === 'ArrowLeft') nextIdx = (idx - 1 + len) % len;
		else if (e.key === 'Home') nextIdx = 0;
		else if (e.key === 'End') nextIdx = len - 1;
		const nextTab = availableMobileTabs[nextIdx];
		setMobileTab(nextTab);
		document.getElementById(`mobile-tab-${nextTab}`)?.focus();
	};

	// Expose docked-chat state so Footer avoids sitting under the fixed column.
	useEffect(() => {
		document.documentElement.setAttribute('data-chat-docked', chatDocked ? 'true' : 'false');
		return () => {
			document.documentElement.removeAttribute('data-chat-docked');
		};
	}, [chatDocked]);

	const actionButtons = (
		<ActionButtons
			supportFediverseFeatures={supportFediverseFeatures}
			supportsBrowserNotifications={supportsBrowserNotifications}
			showNotifyReminder={showNotifyReminder}
			setShowNotifyModal={setShowNotifyModal}
			disableNotifyReminderPopup={disableNotifyReminderPopup}
			externalActions={externalActions}
			setShowFollowModal={setShowFollowModal}
			externalActionSelected={externalActionSelected}
		/>
	);

	// Equal-width segmented playback mode switcher rendered in-flow inside Statusbar
	// (pure HTML/CSS — zero antd dependency — to respect the 175 KB gz viewer budget).
	const selectPlaybackMode = (mode: 'hls' | 'webrtc') => {
		if (mode === 'webrtc' && !lowLatencyMode) {
			setWebrtcFallbackNotice(null);
			setLowLatencyMode(true);
		} else if (mode === 'hls' && lowLatencyMode) {
			setWebrtcFallbackNotice(null);
			setLowLatencyMode(false);
		}
	};

	const lowLatencySwitch = webRTCAvailable ? (
		<div className={styles.modeSwitchWrap}>
			<div
				className={primStyles.modeSwitch}
				role="group"
				aria-label={t('video.lowLatencyToggle.label')}
			>
				<button
					type="button"
					className={primStyles.modeSwitchBtn}
					aria-pressed={!lowLatencyMode}
					onClick={() => selectPlaybackMode('hls')}
				>
					{hlsModeLabel}
				</button>
				<button
					type="button"
					className={primStyles.modeSwitchBtn}
					aria-pressed={lowLatencyMode}
					onClick={() => selectPlaybackMode('webrtc')}
				>
					WebRTC
				</button>
			</div>
			{webrtcFallbackNotice && (
				<span className={primStyles.srOnly} role="status" aria-live="polite">
					{webrtcFallbackNotice}
				</span>
			)}
		</div>
	) : null;

	return (
		<>
			<main
				id="skip-to-content"
				tabIndex={-1}
				className={classnames(styles.contentShell, chatDocked && styles.withChat)}
			>
				<div className={styles.contentColumn}>
					{(appState.appLoading || (online && playbackBlocked)) && (
						<div className={styles.playerPlaceholder} />
					)}
					{online && !playbackBlocked && (
						<section id="skip-to-player" tabIndex={-1} className={styles.playerContainer}>
							{lowLatencyMode && webRTCAvailable ? (
								<WebRTCPlayer
									serverUrl=""
									online={online}
									className={styles.topSectionElement}
									onConnectionStateChange={state => {
										if (state === 'failed') {
											setLowLatencyMode(false);
											setWebrtcFallbackNotice(
												t('video.lowLatencyToggle.fallbackNotice', { protocol: hlsModeLabel }),
											);
										}
									}}
								/>
							) : (
								(() => {
									const hlsBase = (clientConfig.hlsBaseUrl || '').replace(/\/+$/, '');
									return (
										<OwncastPlayer
											source={serverStatus.externalStreamUrl || `${hlsBase}/hls/stream.m3u8`}
											online={online}
											title={streamTitle || name}
											className={styles.topSectionElement}
											protocol={serverStatus.protocol}
											dvrAvailable={dvrAvailable && !serverStatus.externalStreamUrl}
											dvrSource={`${hlsBase}/hls/dvr/stream.m3u8`}
											hlsBaseUrl={hlsBase || undefined}
											streamStartTime={lastConnectTime}
										/>
									);
								})()
							)}
						</section>
					)}
					{!online && !appState.appLoading && (
						<section id="offline-message" tabIndex={-1}>
							<OfflineBanner
								showsHeader={false}
								streamName={name}
								customText={offlineMessage}
								notificationsEnabled={supportsBrowserNotifications}
								fediverseAccount={fediverseAccount}
								twitterProfileUrl={twitterProfileUrl}
								offlineMediaUrl={offlineMediaUrl}
								offlineMediaType={offlineMediaType}
								offlineMediaWidth={offlineMediaWidth}
								offlineMediaHeight={offlineMediaHeight}
								scheduleText={streamSchedule}
								lastLive={lastDisconnectTime}
								hideInlineActions={false}
								onNotifyClick={() => setShowNotifyModal(true)}
								onFollowClick={() => setShowFollowModal(true)}
								className={styles.offlineBanner}
							/>
						</section>
					)}
					{isStreamLive && (
						<div className={styles.liveMetaBlock}>
							{streamTitle && <h1 className={styles.streamTitle}>{streamTitle}</h1>}
							<Statusbar
								online={online}
								lastConnectTime={lastConnectTime}
								lastDisconnectTime={lastDisconnectTime}
								viewerCount={viewerCount}
								actions={lowLatencySwitch}
								className={styles.statusBar}
							/>
						</div>
					)}

					{showMobileLiveTabs && (
						<div className={styles.mobileLiveTabs} role="tablist" aria-label={name}>
							{availableMobileTabs.map((tabKey, idx) => {
								const selected = effectiveMobileTab === tabKey;
								const label =
									tabKey === 'chat'
										? t('ui.tabs.chat')
										: tabKey === 'info'
											? t('ui.tabs.about')
											: t('ui.tabs.archives');
								return (
									<button
										key={tabKey}
										id={`mobile-tab-${tabKey}`}
										type="button"
										role="tab"
										tabIndex={selected ? 0 : -1}
										aria-selected={selected}
										aria-controls={`mobile-panel-${tabKey}`}
										className={classnames(styles.mobileTabBtn, selected && styles.mobileTabActive)}
										onClick={() => setMobileTab(tabKey)}
										onKeyDown={e => handleMobileTabKeyDown(e, idx)}
									>
										{label}
									</button>
								);
							})}
						</div>
					)}

					{/* Info / About panel */}
					<div
						id="mobile-panel-info"
						role={showMobileLiveTabs ? 'tabpanel' : undefined}
						aria-labelledby={showMobileLiveTabs ? 'mobile-tab-info' : undefined}
						className={classnames(
							styles.infoPanel,
							showMobileLiveTabs && effectiveMobileTab !== 'info' && styles.panelHidden,
						)}
					>
						{!isMobile && (
							<ContentHeader
								name={name}
								summary={summary}
								tags={tags}
								links={socialHandles}
								logo="/logo"
								actions={isStreamLive ? actionButtons : undefined}
							/>
						)}
						{!showMobileLiveTabs &&
							(hasArchives || (clientConfig.navigation?.hasPublicArchives === true && archivesLoading)) && (
								<ArchivesRow
									archives={archives}
									loading={archivesLoading}
									reserveSpace={clientConfig.navigation?.hasPublicArchives === true}
								/>
							)}
						{isMobile ? (
							<>
								{actionButtons}
								<MobileContent
									name={name}
									summary={summary}
									tags={tags}
									socialHandles={socialHandles}
									extraPageContent={extraPageContent}
									setShowFollowModal={setShowFollowModal}
									supportFediverseFeatures={supportFediverseFeatures}
								/>
							</>
						) : (
							<DesktopContent
								name={name}
								extraPageContent={extraPageContent}
								setShowFollowModal={setShowFollowModal}
								supportFediverseFeatures={supportFediverseFeatures}
							/>
						)}
					</div>

					{/* Archives tab panel (mobile live only) */}
					{showMobileLiveTabs && hasArchives && (
						<div
							id="mobile-panel-archives"
							role="tabpanel"
							aria-labelledby="mobile-tab-archives"
							className={classnames(
								styles.archivesPanel,
								effectiveMobileTab !== 'archives' && styles.panelHidden,
							)}
						>
							<ArchivesRow archives={archives} loading={archivesLoading} />
						</div>
					)}

					{/* Single-mount ChatHost: docked column on desktop, inline tab panel on narrow live view */}
					{chatEnabled && (
						<section
							id="mobile-panel-chat"
							role={isNarrow && showMobileLiveTabs ? 'tabpanel' : undefined}
							aria-labelledby={isNarrow && showMobileLiveTabs ? 'mobile-tab-chat' : undefined}
							aria-label={isNarrow && showMobileLiveTabs ? undefined : t('chat.title')}
							inert={!chatVisibleNow}
							className={classnames(
								styles.chatRegion,
								!isNarrow && chatDocked && styles.chatRegionDocked,
								!isNarrow && !chatDocked && styles.chatRegionHiddenDesktop,
								isNarrow &&
									showMobileLiveTabs &&
									effectiveMobileTab === 'chat' &&
									styles.chatRegionMobileOpen,
								isNarrow &&
									(!showMobileLiveTabs || effectiveMobileTab !== 'chat') &&
									styles.chatRegionHiddenMobile,
							)}
						>
							{chatMounted && (
								<LazyAntdBoundary fallback={<div className={styles.chatSkeleton}><NativeSkeleton rows={6} /></div>}>
									<ChatHost />
								</LazyAntdBoundary>
							)}
						</section>
					)}
				</div>
			</main>

			{showNotifyModal && (
				<LazyAntdBoundary>
					<Modal
						title={t('ui.modals.browserNotifications')}
						open={showNotifyModal}
						afterClose={() => disableNotifyReminderPopup()}
						handleCancel={() => disableNotifyReminderPopup()}
					>
						<BrowserNotifyModal />
					</Modal>
				</LazyAntdBoundary>
			)}
			{externalActionToDisplay && (
				<LazyAntdBoundary>
					<ExternalModal
						externalActionToDisplay={externalActionToDisplay}
						setExternalActionToDisplay={setExternalActionToDisplay}
					/>
				</LazyAntdBoundary>
			)}
			{showFollowModal && (
				<LazyAntdBoundary>
					<Modal
						title={t('ui.modals.followName', { name })}
						open={showFollowModal}
						handleCancel={() => setShowFollowModal(false)}
						width="550px"
					>
						<FollowModal
							account={fediverseAccount}
							name={name}
							handleClose={() => setShowFollowModal(false)}
						/>
					</Modal>
				</LazyAntdBoundary>
			)}
		</>
	);
};
