import { FC } from 'react';
import { useTranslation } from 'react-i18next';
import { useMediaQuery } from '../../../utils/use-media-query';
import cn from 'classnames';
import dynamic from '@components/compat/dynamic';
import Link from '@components/compat/Link';
import styles from './Header.module.scss';
import { SUPPORTED_LANGUAGES, changeLanguage } from '../../../i18n';
import { useSiteTheme } from '../../../utils/useSiteTheme';
import type { ThemePreference } from '../../../utils/theme-store';
import { useServerStatus } from '../../stores/zustand-store';
import { ViewerMenu } from '../viewer-primitives/ViewerMenu';
import { GlobeIcon, LoginIcon, MoonIcon, SunIcon } from '../viewer-primitives/ViewerIcons';

const UserDropdown = dynamic(
	() => import('../../common/UserDropdown/UserDropdown').then(mod => mod.UserDropdown),
	{ ssr: false },
);

export type HeaderComponentProps = {
	name: string;
	chatAvailable: boolean;
	chatDisabled: boolean;
	online: boolean;
	isHomePage?: boolean;
	showLoginButton?: boolean;
	onLoginClick?: () => void;
	showChatToggle?: boolean;
};

export const Header: FC<HeaderComponentProps> = ({
	name,
	chatDisabled,
	online,
	isHomePage = false,
	showLoginButton = false,
	onLoginClick,
	showChatToggle = true,
}) => {
	const { t, i18n } = useTranslation();
	const canHideChat = useMediaQuery('(min-width: 1024px)');

	const currentLanguage = SUPPORTED_LANGUAGES.some(l => l.code === i18n.language)
		? i18n.language
		: 'en';

	const { theme, preference, setThemePreference } = useSiteTheme();
	const { silentMode } = useServerStatus();

	const themeMenuItems = [
		{ key: 'system', label: t('ui.header.themeSystem') },
		{ key: 'dark', label: t('ui.header.themeDark') },
		{ key: 'light', label: t('ui.header.themeLight') },
	];

	return (
		<header className={cn([`${styles.header}`], 'global-header')}>
			{isHomePage &&
				(online ? (
					<a href="#skip-to-player" target="_self" className={styles.skipLink}>
						{t('ui.header.skipToPlayer')}
					</a>
				) : (
					<a href="#offline-message" target="_self" className={styles.skipLink}>
						{t('ui.header.skipToOfflineMessage')}
					</a>
				))}
			<a href="#skip-to-content" target="_self" className={styles.skipLink}>
				{t('ui.header.skipToContent')}
			</a>
			<a href="#footer" target="_self" className={styles.skipLink}>
				{t('ui.header.skipToFooter')}
			</a>
			<div className={styles.logo}>
				<Link href="/" className={styles.logoLink} aria-label={t('ui.header.home')}>
					<div id="header-logo" className={styles.logoImage}>
						<img
							src="/logo"
							width={36}
							height={36}
							alt=""
							className={styles.avatar}
							decoding="async"
						/>
					</div>
					<span className={styles.title} id="global-header-text">
						{name}
					</span>
				</Link>
				{online && (
					<span className={cn(styles.liveBadge, silentMode && styles.testBadge)}>
						{silentMode ? 'TEST' : 'LIVE'}
					</span>
				)}
			</div>
			<div className={styles.rightSection}>
				<ViewerMenu
					items={themeMenuItems}
					selectable
					selectedKey={preference}
					onSelect={key => setThemePreference(key as ThemePreference)}
					triggerClassName={styles.iconButton}
					triggerAriaLabel={t('ui.header.toggleTheme')}
					trigger={theme === 'dark' ? <SunIcon size={18} /> : <MoonIcon size={18} />}
				/>
				<ViewerMenu
					items={SUPPORTED_LANGUAGES.map(l => ({ key: l.code, label: l.label }))}
					selectable
					selectedKey={currentLanguage}
					onSelect={key => changeLanguage(key)}
					triggerClassName={styles.iconButton}
					triggerAriaLabel={t('ui.header.language')}
					trigger={<GlobeIcon size={18} />}
				/>
				{showLoginButton ? (
					<button
						type="button"
						className={styles.loginButton}
						aria-label={t('ui.header.login')}
						onClick={onLoginClick}
					>
						<LoginIcon size={16} /> <span className={styles.loginLabel}>{t('ui.header.login')}</span>
					</button>
				) : (
					!chatDisabled && (
						<UserDropdown
							id="user-menu"
							hideTitleOnMobile
							showToggleChatOption={canHideChat && showChatToggle}
						/>
					)
				)}
			</div>
		</header>
	);
};
export default Header;
