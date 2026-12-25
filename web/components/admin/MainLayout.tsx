import React, { FC, ReactNode, useContext, useEffect, useMemo, useState } from 'react';
import Link from '@components/compat/Link';
import Head from '@components/compat/Head';
import { differenceInSeconds } from 'date-fns';
import { useRouter } from '@components/compat/router';
import { Layout, Menu, Alert, Button, Dropdown, Drawer, Space, Tooltip } from 'antd';
import type { MenuProps } from 'antd';
import { useTranslation } from 'react-i18next';

import classNames from 'classnames';
import dynamic from '@components/compat/dynamic';
import { parseSecondsToDurationString } from '../../utils/format';

import { ServerStatusContext } from '../../utils/server-status-context';
import { AlertMessageContext } from '../../utils/alert-message-context';

import { TextFieldWithSubmit } from './TextFieldWithSubmit';
import { TEXTFIELD_PROPS_STREAM_TITLE } from '../../utils/config-constants';
import { ComposeFederatedPost } from './ComposeFederatedPost';
import { UpdateArgs } from '../../types/config-section';
import { FatalErrorStateModal } from '../modals/FatalErrorStateModal/FatalErrorStateModal';
import { useSiteTheme } from '../../utils/useSiteTheme';
import type { ThemePreference } from '../../utils/theme-store';
import { useMediaQuery } from '../../utils/use-media-query';
import { SUPPORTED_LANGUAGES, changeLanguage } from '../../i18n';

const SettingOutlined = dynamic(() => import('@ant-design/icons/SettingOutlined'), { ssr: false });
const SunToggleIcon = dynamic(() => import('@ant-design/icons/SunOutlined'), { ssr: false });
const MoonToggleIcon = dynamic(() => import('@ant-design/icons/MoonOutlined'), { ssr: false });
const MenuOutlined = dynamic(() => import('@ant-design/icons/MenuOutlined'), { ssr: false });
const CloseOutlined = dynamic(() => import('@ant-design/icons/CloseOutlined'), { ssr: false });
const GlobalOutlined = dynamic(() => import('@ant-design/icons/GlobalOutlined'), { ssr: false });
const HomeOutlined = dynamic(() => import('@ant-design/icons/HomeOutlined'), { ssr: false });
const ToolOutlined = dynamic(() => import('@ant-design/icons/ToolOutlined'), { ssr: false });
const QuestionCircleOutlined = dynamic(
	() => import('@ant-design/icons/QuestionCircleOutlined'),
	{ ssr: false },
);
const LogoutOutlined = dynamic(() => import('@ant-design/icons/LogoutOutlined'), { ssr: false });
const MessageOutlined = dynamic(() => import('@ant-design/icons/MessageOutlined'), { ssr: false });
const VideoCameraOutlined = dynamic(() => import('@ant-design/icons/VideoCameraOutlined'), {
	ssr: false,
});
const DashboardOutlined = dynamic(() => import('@ant-design/icons/DashboardOutlined'), {
	ssr: false,
});
const FolderOutlined = dynamic(() => import('@ant-design/icons/FolderOutlined'), { ssr: false });
const ApiOutlined = dynamic(() => import('@ant-design/icons/ApiOutlined'), { ssr: false });
const EyeOutlined = dynamic(() => import('@ant-design/icons/EyeOutlined'), { ssr: false });
const GiftOutlined = dynamic(() => import('@ant-design/icons/GiftOutlined'), { ssr: false });
const EditOutlined = dynamic(() => import('@ant-design/icons/EditOutlined'), { ssr: false });

export type MainLayoutProps = {
	children: ReactNode;
};

type MenuItem = Required<MenuProps>['items'][number];

const findOwnerSubmenu = (items: MenuItem[], targetRoute: string): string | null => {
	for (const entry of items) {
		if (!entry || !('key' in entry)) continue;
		const children = 'children' in entry ? (entry.children as MenuItem[] | undefined) : undefined;
		if (!children) continue;
		if (entry.type === 'group') {
			const nested = findOwnerSubmenu(children, targetRoute);
			if (nested) return nested;
			continue;
		}
		for (const child of children) {
			if (!child || !('key' in child)) continue;
			if (child.key === targetRoute) return String(entry.key);
			const grandchildren =
				'children' in child ? (child.children as MenuItem[] | undefined) : undefined;
			if (grandchildren?.some(gc => gc && 'key' in gc && gc.key === targetRoute)) {
				return String(entry.key);
			}
		}
	}
	return null;
};

export const MainLayout: FC<MainLayoutProps> = ({ children }) => {
	const context = useContext(ServerStatusContext);
	const {
		serverConfig,
		online,
		silentMode: statusSilentMode,
		broadcaster,
		versionNumber,
		error: serverError,
	} = context || ({} as any);
	const { instanceDetails, chatDisabled, federation, silentStreamMode } = serverConfig;
	const { enabled: federationEnabled } = federation;
	const isSilentMode = Boolean(statusSilentMode || silentStreamMode);

	const [currentStreamTitle, setCurrentStreamTitle] = useState('');
	const [postModalDisplayed, setPostModalDisplayed] = useState(false);
	const [mobileNavOpen, setMobileNavOpen] = useState(false);
	const isMobileAdmin = useMediaQuery('(max-width: 991.98px)');

	const alertMessage = useContext(AlertMessageContext);
	const { theme: siteTheme, preference, setThemePreference } = useSiteTheme();
	const { t, i18n } = useTranslation();

	const themeMenuItems = [
		{ key: 'system', label: t('ui.header.themeSystem') },
		{ key: 'dark', label: t('ui.header.themeDark') },
		{ key: 'light', label: t('ui.header.themeLight') },
	];

	const currentLanguage = SUPPORTED_LANGUAGES.some(l => l.code === i18n.language)
		? i18n.language
		: 'en';

	const router = useRouter();
	const { route } = router || {};
	const activeRoute = route || '/admin';

	const { Header, Footer, Content, Sider } = Layout;

	useEffect(() => {
		setCurrentStreamTitle(instanceDetails.streamTitle);
	}, [instanceDetails]);

	const handleStreamTitleChanged = ({ value }: UpdateArgs) => {
		setCurrentStreamTitle(value);
	};

	const handleCreatePostButtonPressed = () => {
		setPostModalDisplayed(true);
	};

	const appClass = classNames({
		'app-container': true,
		online,
	});

	const clearAlertMessage = () => {
		alertMessage.setMessage(null);
	};

	const headerAlertMessage = alertMessage.message ? (
		<Alert message={alertMessage.message} afterClose={clearAlertMessage} banner closable />
	) : null;

	const streamDurationString = broadcaster
		? parseSecondsToDurationString(differenceInSeconds(new Date(), new Date(broadcaster.time)))
		: '';

	const statusMessage = online
		? t('admin.layout.mainLayout.statusOnline', { duration: streamDurationString })
		: t('admin.layout.mainLayout.statusOffline');

	const statusIndicator = (
		<div className="admin-status-group">
			{isSilentMode && (
				<span
					className="admin-test-badge"
					title={t('admin.layout.mainLayout.testModeTooltip')}
					aria-label={t('admin.layout.mainLayout.testModeTooltip')}
				>
					<span className="admin-test-dot" aria-hidden="true" />
					TEST
				</span>
			)}
			<div className={classNames('online-status-indicator', { 'is-live': online })}>
				<span className="status-dot" aria-hidden="true" />
				<span className="status-label">{statusMessage}</span>
			</div>
		</div>
	);

	// Grouped navigation ordered by operator workflow:
	// Home -> Broadcast (always 1-click expanded) -> Community -> Administration.
	// Help & Logout live in a pinned bottom footer (never buried mid-list).
	const menuItems: MenuItem[] = useMemo(() => {
		const integrationsMenu: MenuItem[] = [
			{
				label: <Link href="/admin/webhooks">Webhook</Link>,
				key: '/admin/webhooks',
			},
			{
				label: (
					<Link href="/admin/access-tokens">{t('admin.layout.mainLayout.menu.accessTokens')}</Link>
				),
				key: '/admin/access-tokens',
			},
			{
				label: (
					<Link href="/admin/actions">{t('admin.layout.mainLayout.menu.externalActions')}</Link>
				),
				key: '/admin/actions',
			},
			{
				type: 'group',
				key: 'integrations-group-fediverse',
				label: t('admin.layout.mainLayout.menu.fediverse'),
				children: [
					federationEnabled
						? {
								label: (
									<Link href="/admin/federation/followers">
										{t('admin.layout.mainLayout.menu.followers')}
									</Link>
								),
								key: '/admin/federation/followers',
							}
						: null,
					federationEnabled
						? {
								label: (
									<Link href="/admin/federation/actions">
										{t('admin.layout.mainLayout.menu.socialActions')}
									</Link>
								),
								key: '/admin/federation/actions',
							}
						: null,
					{
						label: (
							<Link href="/admin/config-federation">
								{t('admin.layout.mainLayout.menu.federationSettings')}
							</Link>
						),
						key: '/admin/config-federation',
					},
				].filter(Boolean) as MenuItem[],
			},
		];

		const donationsMenu: MenuItem[] = [
			{
				type: 'group',
				key: 'donations-group-management',
				label: t('admin.layout.mainLayout.menuGroups.management'),
				children: [
					{
						label: (
							<Link href="/admin/donations">
								{t('admin.layout.mainLayout.menu.donationsAdmin')}
							</Link>
						),
						key: '/admin/donations',
					},
					{
						label: (
							<Link href="/admin/config-coins">
								{t('admin.layout.mainLayout.menu.coinsSettings')}
							</Link>
						),
						key: '/admin/config-coins',
					},
				],
			},
			{
				type: 'group',
				key: 'donations-group-providers',
				label: t('admin.layout.mainLayout.menuGroups.providers'),
				children: [
					{
						label: (
							<Link href="/admin/config-paypay">
								{t('admin.layout.mainLayout.menu.paypaySettings')}
							</Link>
						),
						key: '/admin/config-paypay',
					},
					{
						label: (
							<Link href="/admin/config-paypal">
								{t('admin.layout.mainLayout.menu.paypalSettings')}
							</Link>
						),
						key: '/admin/config-paypal',
					},
					{
						label: (
							<Link href="/admin/config-stripe">
								{t('admin.layout.mainLayout.menu.stripeSettings')}
							</Link>
						),
						key: '/admin/config-stripe',
					},
					{
						label: (
							<Link href="/admin/config-metamask">
								{t('admin.layout.mainLayout.menu.metamaskSettings')}
							</Link>
						),
						key: '/admin/config-metamask',
					},
					{
						label: (
							<Link href="/admin/config-kofi">
								{t('admin.layout.mainLayout.menu.kofiSettings')}
							</Link>
						),
						key: '/admin/config-kofi',
					},
					{
						label: (
							<Link href="/admin/config-doneru">
								{t('admin.layout.mainLayout.menu.doneruSettings')}
							</Link>
						),
						key: '/admin/config-doneru',
					},
				],
			},
			{
				type: 'group',
				key: 'donations-group-legal',
				label: t('admin.layout.mainLayout.menuGroups.legal'),
				children: [
					{
						label: (
							<Link href="/admin/config-tokushoho">
								{t('admin.layout.mainLayout.menu.tokushoho')}
							</Link>
						),
						key: '/admin/config-tokushoho',
					},
					{
						label: (
							<Link href="/admin/config-faq">{t('admin.layout.mainLayout.menu.faqSettings')}</Link>
						),
						key: '/admin/config-faq',
					},
				],
			},
		];

		const chatMenu: MenuItem[] = [
			{
				label: <Link href="/admin/viewer-info">{t('admin.layout.mainLayout.menu.viewers')}</Link>,
				key: '/admin/viewer-info',
			},
			!chatDisabled
				? {
						label: (
							<Link href="/admin/chat">{t('admin.layout.mainLayout.menu.chatManagement')}</Link>
						),
						key: '/admin/chat',
					}
				: null,
			!chatDisabled
				? {
						label: (
							<Link href="/admin/chat/user-data">{t('admin.layout.mainLayout.menu.userData')}</Link>
						),
						key: '/admin/chat/user-data',
					}
				: null,
			!chatDisabled
				? {
						label: (
							<Link href="/admin/chat/emojis">{t('admin.layout.mainLayout.menu.emojis')}</Link>
						),
						key: '/admin/chat/emojis',
					}
				: null,
			{
				label: (
					<Link href="/admin/config-chat">{t('admin.layout.mainLayout.menu.chatSettings')}</Link>
				),
				key: '/admin/config-chat',
			},
		].filter(Boolean) as MenuItem[];

		const utilitiesMenu: MenuItem[] = [
			{
				label: (
					<Link href="/admin/hardware-info">{t('admin.layout.mainLayout.menu.hardware')}</Link>
				),
				key: '/admin/hardware-info',
			},
			{
				label: <Link href="/admin/logs">{t('admin.layout.mainLayout.menu.logs')}</Link>,
				key: '/admin/logs',
			},
		];

		const configurationMenu: MenuItem[] = [
			{
				label: (
					<Link href="/admin/config/general">
						{t('admin.layout.mainLayout.menu.generalSettings')}
					</Link>
				),
				key: '/admin/config/general',
			},
			{
				label: (
					<Link href="/admin/config/server">
						{t('admin.layout.mainLayout.menu.serverSettings')}
					</Link>
				),
				key: '/admin/config/server',
			},
			{
				label: (
					<Link href="/admin/config-social-items">
						{t('admin.layout.mainLayout.menu.socialSettings')}
					</Link>
				),
				key: '/admin/config-social-items',
			},
			{
				label: (
					<Link href="/admin/config-notify">
						{t('admin.layout.mainLayout.menu.notificationSettings')}
					</Link>
				),
				key: '/admin/config-notify',
			},
		];

		return [
			{
				label: <Link href="/admin">{t('admin.layout.mainLayout.menu.home')}</Link>,
				icon: <HomeOutlined />,
				key: '/admin',
			},
			{
				type: 'group',
				key: 'group-broadcast',
				label: t('admin.layout.mainLayout.menuGroups.broadcast'),
				children: [
					{
						label: (
							<Link href="/admin/stream-health">
								{t('admin.layout.mainLayout.menu.streamHealth')}
							</Link>
						),
						icon: <DashboardOutlined />,
						key: '/admin/stream-health',
					},
					{
						label: <Link href="/admin/archives">{t('admin.layout.mainLayout.menu.archives')}</Link>,
						icon: <FolderOutlined />,
						key: '/admin/archives',
					},
					{
						label: (
							<Link href="/admin/config-video">
								{t('admin.layout.mainLayout.menu.videoSettings')}
							</Link>
						),
						icon: <VideoCameraOutlined />,
						key: '/admin/config-video',
					},
				],
			},
			{
				type: 'group',
				key: 'group-community',
				label: t('admin.layout.mainLayout.menuGroups.community'),
				children: [
					{
						label: <span>{t('admin.layout.mainLayout.menu.chatAndUsers')}</span>,
						icon: <MessageOutlined />,
						children: chatMenu,
						key: 'chat-and-users',
					},
					{
						key: 'donations',
						label: t('admin.layout.mainLayout.menu.donations'),
						icon: <GiftOutlined />,
						children: donationsMenu,
					},
				],
			},
			{
				type: 'group',
				key: 'group-admin',
				label: t('admin.layout.mainLayout.menuGroups.administration'),
				children: [
					{
						key: 'configuration',
						label: t('admin.layout.mainLayout.menu.configuration'),
						icon: <SettingOutlined />,
						children: configurationMenu,
					},
					{
						key: 'integrations',
						label: t('admin.layout.mainLayout.menu.integrations'),
						icon: <ApiOutlined />,
						children: integrationsMenu,
					},
					{
						key: 'utilities',
						label: t('admin.layout.mainLayout.menu.utilities'),
						icon: <ToolOutlined />,
						children: utilitiesMenu,
					},
				],
			},
		];
	}, [t, chatDisabled, federationEnabled]);

	const [openKeys, setOpenKeys] = useState<string[]>([]);

	const onOpenChange = (keys: string[]) => {
		setOpenKeys(keys);
	};

	useEffect(() => {
		const owner = findOwnerSubmenu(menuItems, activeRoute);
		if (owner) {
			setOpenKeys(prev => (prev.includes(owner) ? prev : [...prev, owner]));
		}
	}, [activeRoute, menuItems]);

	useEffect(() => {
		setMobileNavOpen(false);
	}, [activeRoute]);

	const navContent = (
		<div className="admin-sidebar-shell">
			<div className="owncast-title">
				<span className="logo-container">
					<img src="/logo" alt="" />
				</span>
				<span className="brand-copy">
					<span className="title-label">{instanceDetails?.name || 'AoiTube'}</span>
					<span className="title-subtitle">{t('admin.layout.mainLayout.consoleSubtitle')}</span>
				</span>
				{isMobileAdmin && (
					<Button
						type="text"
						size="small"
						aria-label={t('admin.layout.mainLayout.closeMenu')}
						icon={<CloseOutlined />}
						onClick={() => setMobileNavOpen(false)}
						className="drawer-close-btn"
					/>
				)}
			</div>

			{isMobileAdmin && federationEnabled && (
				<div style={{ padding: '0 12px 8px' }}>
					<Button
						block
						icon={<EditOutlined />}
						onClick={() => {
							setMobileNavOpen(false);
							handleCreatePostButtonPressed();
						}}
					>
						{t('admin.layout.mainLayout.composePost')}
					</Button>
				</div>
			)}

			<div className="admin-sidebar-scroll">
				<Menu
					mode="inline"
					className="menu-container"
					items={menuItems}
					selectedKeys={[activeRoute]}
					openKeys={openKeys}
					onOpenChange={onOpenChange}
					onClick={() => {
						if (isMobileAdmin) {
							setMobileNavOpen(false);
						}
					}}
				/>
			</div>

			<div className="admin-sidebar-footer">
				<Link
					href="/admin/help"
					className={classNames('sidebar-footer-link', {
						'is-active': activeRoute === '/admin/help',
					})}
					onClick={() => {
						if (isMobileAdmin) setMobileNavOpen(false);
					}}
				>
					<QuestionCircleOutlined />
					<span>{t('admin.layout.mainLayout.menu.help')}</span>
				</Link>
				{/* Full-page navigation so Cloudflare Access clears its session cookie. */}
				<a href="/cdn-cgi/access/logout" className="sidebar-footer-link">
					<LogoutOutlined />
					<span>{t('admin.layout.mainLayout.menu.logout')}</span>
				</a>
				<div className="sidebar-version">v{versionNumber}</div>
			</div>
		</div>
	);

	return (
		<Layout id="admin-page" className={appClass}>
			<Head>
				<title>
					{t('admin.layout.mainLayout.pageTitle', { name: instanceDetails?.name || 'AoiTube' })}
				</title>
				<link rel="icon" type="image/png" sizes="32x32" href="/img/favicon/favicon-32x32.png" />
			</Head>

			{serverError?.type === 'OWNCAST_SERVICE_UNREACHABLE' && (
				<FatalErrorStateModal
					title={t('admin.layout.mainLayout.serverUnreachable')}
					message={serverError.msg}
				/>
			)}

			{!isMobileAdmin && (
				<Sider width={248} className="side-nav" trigger={null}>
					{navContent}
				</Sider>
			)}

			{isMobileAdmin && (
				<Drawer
					placement="left"
					open={mobileNavOpen}
					onClose={() => setMobileNavOpen(false)}
					width={272}
					closable={false}
					aria-label={t('admin.layout.mainLayout.openMenu')}
					className="admin-mobile-drawer"
					styles={{
						body: { padding: 0, backgroundColor: 'var(--color-panel-bg)' },
						header: { display: 'none' },
					}}
				>
					{navContent}
				</Drawer>
			)}

			<Layout className="layout-main">
				<Header className="layout-header">
					<Space direction="horizontal" className="layout-header-left">
						{isMobileAdmin && (
							<Button
								type="text"
								size="small"
								aria-label={t('admin.layout.mainLayout.openMenu')}
								icon={<MenuOutlined />}
								onClick={() => setMobileNavOpen(true)}
							/>
						)}
						<Button
							type="text"
							size="small"
							icon={<EyeOutlined />}
							href="/?preview=1"
							target="_blank"
							rel="noopener noreferrer"
						>
							{isSilentMode
								? t('admin.layout.mainLayout.previewSite')
								: t('admin.layout.mainLayout.viewSite')}
						</Button>
						{federationEnabled && !isMobileAdmin && (
							<Tooltip title={t('admin.layout.mainLayout.composePostTooltip')}>
								<Button
									type="link"
									icon={<EditOutlined />}
									size="small"
									onClick={handleCreatePostButtonPressed}
								>
									{t('admin.layout.mainLayout.composePost')}
								</Button>
							</Tooltip>
						)}
					</Space>
					<div className="global-stream-title-container">
						<TextFieldWithSubmit
							fieldName="streamTitle"
							{...TEXTFIELD_PROPS_STREAM_TITLE}
							placeholder={t('admin.layout.mainLayout.streamTitlePlaceholder')}
							value={currentStreamTitle}
							initialValue={instanceDetails.streamTitle}
							onChange={handleStreamTitleChanged}
						/>
					</div>
					<Space direction="horizontal" className="layout-header-right">
						<Dropdown
							menu={{
								items: themeMenuItems,
								selectable: true,
								selectedKeys: [preference],
								onClick: ({ key }) => setThemePreference(key as ThemePreference),
							}}
							trigger={['click']}
							placement="bottomRight"
						>
							<Button
								type="text"
								size="small"
								aria-label={t('admin.layout.mainLayout.themeToggle')}
								icon={siteTheme === 'dark' ? <SunToggleIcon /> : <MoonToggleIcon />}
							/>
						</Dropdown>
						<Dropdown
							menu={{
								items: SUPPORTED_LANGUAGES.map(l => ({ key: l.code, label: l.label })),
								selectable: true,
								selectedKeys: [currentLanguage],
								onClick: ({ key }) => changeLanguage(key),
							}}
							trigger={['click']}
							placement="bottomRight"
						>
							<Button
								type="text"
								size="small"
								aria-label={t('admin.layout.mainLayout.language')}
								icon={<GlobalOutlined />}
							/>
						</Dropdown>
						{statusIndicator}
					</Space>
				</Header>

				{headerAlertMessage}

				<Content className="main-content-container">{children}</Content>

				<Footer className="footer-container">
					<Link href="/admin/help">
						{t('admin.layout.mainLayout.aboutAoiTube', { version: versionNumber })}
					</Link>
				</Footer>
			</Layout>

			<ComposeFederatedPost
				open={postModalDisplayed}
				handleClose={() => setPostModalDisplayed(false)}
			/>
		</Layout>
	);
};
