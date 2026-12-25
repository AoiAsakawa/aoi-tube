import { FC, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useAppStore } from '../../stores/zustand-store';

import { ChatMessage } from '../../../interfaces/chat-message.model';
import { SupporterRanking } from '../SupporterRanking/SupporterRanking';
import styles from './Sidebar.module.scss';
import dynamic from '@components/compat/dynamic';
import { useMemo } from 'react';

// Lazy loaded components
const ChatContainer = dynamic(
	() => import('../../chat/ChatContainer/ChatContainer').then(mod => mod.ChatContainer),
	{
		ssr: false,
	},
);

// Define static selectors (stable references)
const selectCurrentUser = (s: ReturnType<typeof useAppStore.getState>) => s.currentUser;
const selectChatMessages = (s: ReturnType<typeof useAppStore.getState>) => s.chatMessages;
const selectHiddenMessageIds = (s: ReturnType<typeof useAppStore.getState>) => s.hiddenMessageIds;
const selectAccessToken = (s: ReturnType<typeof useAppStore.getState>) => s.accessToken;
const selectAppState = (s: ReturnType<typeof useAppStore.getState>) => s.appState;

export type SidebarProps = {
	className?: string;
};

export const Sidebar: FC<SidebarProps> = ({ className }) => {
	const { t } = useTranslation();
	const currentUser = useAppStore(selectCurrentUser);
	const chatMessages = useAppStore(selectChatMessages);
	const hiddenMessageIds = useAppStore(selectHiddenMessageIds);
	const accessToken = useAppStore(selectAccessToken);
	const appState = useAppStore(selectAppState);

	const [timedOut, setTimedOut] = useState(false);

	useEffect(() => {
		if (currentUser) {
			setTimedOut(false);
			return undefined;
		}
		const timer = setTimeout(() => setTimedOut(true), 8000);
		return () => clearTimeout(timer);
	}, [currentUser]);

	// Memoize computed values
	// Cast to ChatMessage (SocketEvent is the base type of ChatMessage)
	const messages = useMemo(
		() => (chatMessages as ChatMessage[]).filter(message => !hiddenMessageIds.includes(message.id)),
		[chatMessages, hiddenMessageIds],
	);

	const isChatAvailable = useMemo(
		() => !!(accessToken && appState?.chatAvailable),
		[accessToken, appState?.chatAvailable],
	);

	if (!currentUser) {
		return (
			<aside className={`${styles.root} ${className || ''}`}>
				<div className={styles.panelHeader}>
					<span>{t('chat.title')}</span>
					<span className={styles.connStatus}>
						<span className={`${styles.connDot} ${timedOut ? styles.connDotWarn : ''}`} />
						{timedOut ? '接続エラー' : '接続中…'}
					</span>
				</div>
				<div className={styles.skeletonBody}>
					{timedOut ? (
						<div className={styles.timeoutBox}>
							<p className={styles.timeoutText}>チャットに接続できませんでした</p>
							<button
								type="button"
								className={styles.retryBtn}
								onClick={() => window.location.reload()}
							>
								再読み込み
							</button>
						</div>
					) : (
						<>
							{[88, 64, 92, 56, 78].map((w, i) => (
								<div key={i} className={styles.skeletonRow}>
									<span className={styles.skeletonAvatar} />
									<span className={styles.skeletonLine} style={{ width: `${w}%` }} />
								</div>
							))}
						</>
					)}
				</div>
			</aside>
		);
	}

	const { id, isModerator, displayName } = currentUser;
	return (
		<aside className={`${styles.root} ${className || ''}`}>
			{/* Public supporter ranking above the chat (renders nothing until there
			    is data). */}
			<SupporterRanking />
			{/* Labeled column header with live connection status dot. */}
			<div className={styles.panelHeader}>
				<span>{t('chat.title')}</span>
				<span className={styles.connStatus}>
					<span className={`${styles.connDot} ${isChatAvailable ? styles.connDotOk : ''}`} />
					{isChatAvailable ? '接続済み' : '接続中…'}
				</span>
			</div>
			{/* Flex-fill wrapper: the chat container sizes itself to 100% of its
			    parent, so without this the header's height pushed the input row
			    below the viewport. */}
			<div className={styles.panelBody}>
				<ChatContainer
					messages={messages}
					usernameToHighlight={displayName}
					chatUserId={id}
					isModerator={isModerator}
					chatAvailable={isChatAvailable}
					showInput={!!currentUser}
					focusInput={false}
				/>
			</div>
		</aside>
	);
};
