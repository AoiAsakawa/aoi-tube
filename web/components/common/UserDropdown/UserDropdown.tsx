import classnames from 'classnames';
import { FC, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useHotkeys } from 'react-hotkeys-hook';
import dynamic from '@components/compat/dynamic';
import { ErrorBoundary } from 'react-error-boundary';
import {
	useChatVisibleToggle,
	useSetChatVisibleToggle,
	useChatAuthenticated,
	useCurrentUser,
	useAppState,
} from '../../stores/zustand-store';
import styles from './UserDropdown.module.scss';
import primStyles from '../../ui/viewer-primitives/ViewerPrimitives.module.scss';
import { ComponentError } from '../../ui/ComponentError/ComponentError';
import { ViewerMenu, ViewerMenuItem } from '../../ui/viewer-primitives/ViewerMenu';
import {
	CaretDownIcon,
	EditIcon,
	HistoryIcon,
	LockIcon,
	LogoutIcon,
	MessageIcon,
	UserIcon,
} from '../../ui/viewer-primitives/ViewerIcons';
import { LazyAntdBoundary } from '../../../src/LazyAntdBoundary';

const Modal = dynamic(() => import('../../ui/Modal/Modal').then(mod => mod.Modal), {
	ssr: false,
});

const NameChangeModal = dynamic(
	() => import('../../modals/NameChangeModal/NameChangeModal').then(mod => mod.NameChangeModal),
	{ ssr: false },
);

const AuthModal = dynamic(
	() => import('../../modals/AuthModal/AuthModal').then(mod => mod.AuthModal),
	{ ssr: false },
);

const PurchaseHistoryModal = dynamic(
	() =>
		import('../../modals/PurchaseHistoryModal/PurchaseHistoryModal').then(
			mod => mod.PurchaseHistoryModal,
		),
	{ ssr: false },
);

export type UserDropdownProps = {
	id: string;
	username?: string;
	hideTitleOnMobile?: boolean;
	showToggleChatOption?: boolean;
};

export const UserDropdown: FC<UserDropdownProps> = ({
	id,
	username: defaultUsername = undefined,
	hideTitleOnMobile = false,
	showToggleChatOption: showHideChatOption = true,
}) => {
	const { t } = useTranslation();
	const [showNameChangeModal, setShowNameChangeModal] = useState<boolean>(false);
	const [showAuthModal, setShowAuthModal] = useState<boolean>(false);
	const [showPurchasesModal, setShowPurchasesModal] = useState<boolean>(false);
	const chatToggleVisible = useChatVisibleToggle();
	const setChatToggleVisible = useSetChatVisibleToggle();
	const appState = useAppState();

	const toggleChatVisibility = () => {
		if (!showHideChatOption) {
			return;
		}
		setChatToggleVisible(!chatToggleVisible);
	};

	useHotkeys('c', toggleChatVisibility, { enableOnContentEditable: false }, [chatToggleVisible]);

	const currentUser = useCurrentUser();
	const chatAuthenticated = useChatAuthenticated();
	if (!currentUser) {
		return null;
	}

	const { displayName } = currentUser;
	const rawUsername = defaultUsername || displayName;
	const username = chatAuthenticated
		? rawUsername
		: t('ui.userMenu.guestName', { name: rawUsername });

	const handleLogout = () => {
		window.localStorage.removeItem('accessToken');
		window.location.reload();
	};

	const menuItems: ViewerMenuItem[] = [
		{
			key: '0',
			icon: <EditIcon size={15} />,
			label: t('ui.userMenu.changeName'),
			onClick: () => setShowNameChangeModal(true),
		},
		{
			key: '1',
			icon: <LockIcon size={15} />,
			label: t('ui.userMenu.auth'),
			onClick: () => setShowAuthModal(true),
		},
		{
			key: 'purchases',
			icon: <HistoryIcon size={15} />,
			label: t('ui.userMenu.purchases'),
			onClick: () => setShowPurchasesModal(true),
		},
		...(showHideChatOption && appState.chatAvailable
			? [
					{
						key: '3',
						icon: <MessageIcon size={15} />,
						label: chatToggleVisible ? t('ui.userMenu.hideChat') : t('ui.userMenu.showChat'),
						onClick: () => toggleChatVisibility(),
					},
				]
			: []),
		{
			key: 'logout',
			icon: <LogoutIcon size={15} />,
			label: t('ui.userMenu.logout'),
			onClick: () => handleLogout(),
		},
	];

	const anyModalOpen = showNameChangeModal || showAuthModal || showPurchasesModal;

	return (
		<ErrorBoundary
			fallbackRender={({ error, resetErrorBoundary }) => (
				<ComponentError
					componentName="UserDropdown"
					message={error instanceof Error ? error.message : String(error)}
					retryFunction={resetErrorBoundary}
				/>
			)}
		>
			<div className={styles.root} id={id}>
				<ViewerMenu
					items={menuItems}
					triggerClassName={classnames(primStyles.nativeBtn, primStyles.nativeBtnPrimary)}
					triggerAriaLabel={username}
					trigger={
						<>
							<UserIcon size={16} className={styles.userIcon} />
							<span
								className={classnames([
									styles.username,
									hideTitleOnMobile && styles.hideTitleOnMobile,
								])}
							>
								{username}
							</span>
							<CaretDownIcon size={14} />
						</>
					}
				/>
				{anyModalOpen && (
					<LazyAntdBoundary>
						{showNameChangeModal && (
							<Modal
								title={t('ui.userMenu.changeName')}
								open={showNameChangeModal}
								handleCancel={() => setShowNameChangeModal(false)}
							>
								<NameChangeModal />
							</Modal>
						)}
						{showAuthModal && (
							<Modal
								title={t('ui.userMenu.auth')}
								open={showAuthModal}
								handleCancel={() => setShowAuthModal(false)}
							>
								<AuthModal />
							</Modal>
						)}
						{showPurchasesModal && (
							<Modal
								title={t('purchases.title')}
								open={showPurchasesModal}
								handleCancel={() => setShowPurchasesModal(false)}
							>
								<PurchaseHistoryModal />
							</Modal>
						)}
					</LazyAntdBoundary>
				)}
			</div>
		</ErrorBoundary>
	);
};
