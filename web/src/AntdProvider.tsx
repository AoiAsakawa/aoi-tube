import { FC, ReactNode, useEffect, useState } from 'react';
import { ConfigProvider, theme } from 'antd';
import type { Locale } from 'antd/es/locale';
import { useTranslation } from 'react-i18next';
import { useSiteTheme } from '../utils/useSiteTheme';
import '../styles/ant-overrides.scss';

// Load only the active UI language locale dynamically so non-active locales
// never inflate the bundle.
const ANTD_LOCALE_LOADERS: Record<string, () => Promise<{ default: Locale }>> = {
	ja: () => import('antd/locale/ja_JP'),
	en: () => import('antd/locale/en_US'),
	zh: () => import('antd/locale/zh_CN'),
	'zh-TW': () => import('antd/locale/zh_TW'),
	ko: () => import('antd/locale/ko_KR'),
};

const antdLightTheme = {
	algorithm: theme.defaultAlgorithm,
	token: {
		colorPrimary: '#1d4ed8',
		colorLink: '#1d4ed8',
		colorLinkHover: '#1e40af',
		borderRadius: 10,
		colorBgContainer: '#ffffff',
		colorBgElevated: '#ffffff',
		colorBgLayout: '#f4f7fc',
		colorText: '#0f1b33',
		colorTextSecondary: '#4a5d7a',
		colorTextTertiary: '#5c6f8e',
		colorTextDescription: '#4a5d7a',
		colorBorder: '#c2d1e6',
		colorBorderSecondary: '#d5e0f0',
	},
	components: {
		Layout: {
			headerBg: '#ffffff',
			siderBg: '#ffffff',
			bodyBg: '#f4f7fc',
		},
		Menu: {
			itemBg: 'transparent',
			subMenuItemBg: 'transparent',
			itemColor: '#334155',
			itemHoverBg: '#eff5ff',
			itemHoverColor: '#0f1b33',
			itemSelectedBg: '#e8f0ff',
			itemSelectedColor: '#1d4ed8',
			itemBorderRadius: 8,
			itemHeight: 38,
			itemMarginInline: 0,
			groupTitleColor: '#64748b',
			groupTitleFontSize: 11,
		},
		Button: {
			primaryColor: '#ffffff',
		},
		Slider: {
			railBg: '#cbd6e8',
			railHoverBg: '#b1c2dd',
			trackBg: '#1d4ed8',
			trackHoverBg: '#1e40af',
			handleColor: '#1d4ed8',
		},
	},
};

const antdDarkTheme = {
	algorithm: theme.darkAlgorithm,
	token: {
		colorPrimary: '#2164ce',
		colorLink: '#7fb5ff',
		colorLinkHover: '#a6ccff',
		borderRadius: 10,
		colorBgContainer: '#111b2e',
		colorBgElevated: '#17243b',
		colorBgLayout: '#0b1120',
		colorText: '#f1f5ff',
		colorTextSecondary: '#a4b5d1',
		colorTextTertiary: '#8ca0bf',
		colorTextDescription: '#a4b5d1',
		colorBorder: '#324566',
		colorBorderSecondary: '#253552',
	},
	components: {
		Layout: {
			headerBg: '#111b2e',
			siderBg: '#111b2e',
			bodyBg: '#0b1120',
		},
		Modal: {
			contentBg: '#111b2e',
			headerBg: '#111b2e',
			footerBg: '#111b2e',
		},
		Menu: {
			itemBg: 'transparent',
			subMenuItemBg: 'transparent',
			itemColor: '#c9d6ec',
			itemHoverBg: 'rgba(127, 181, 255, 0.08)',
			itemHoverColor: '#f1f5ff',
			itemSelectedBg: 'rgba(33, 100, 206, 0.22)',
			itemSelectedColor: '#7fb5ff',
			itemBorderRadius: 8,
			itemHeight: 38,
			itemMarginInline: 0,
			groupTitleColor: '#8ca0bf',
			groupTitleFontSize: 11,
		},
		Button: {
			primaryColor: '#ffffff',
		},
		Slider: {
			railBg: '#2a3b57',
			railHoverBg: '#394f72',
			trackBg: '#3b82f6',
			trackHoverBg: '#60a5fa',
			handleColor: '#93c5fd',
			handleActiveColor: '#bfdbfe',
			dotBorderColor: '#4f6991',
			dotActiveBorderColor: '#60a5fa',
		},
	},
};

// Shared Ant Design provider used by the admin shell and lazily-mounted viewer
// secondary features (chat, archives, auth/name/purchase modals).
export const AntdProvider: FC<{ children: ReactNode }> = ({ children }) => {
	const { i18n } = useTranslation();
	const { theme: siteTheme } = useSiteTheme();
	const [locale, setLocale] = useState<Locale | undefined>(undefined);

	useEffect(() => {
		let cancelled = false;
		const loader = ANTD_LOCALE_LOADERS[i18n.language] ?? ANTD_LOCALE_LOADERS.en;
		loader()
			.then(mod => {
				if (!cancelled) {
					setLocale(mod.default);
				}
			})
			.catch(() => {});
		return () => {
			cancelled = true;
		};
	}, [i18n.language]);

	useEffect(() => {
		document.documentElement.lang = i18n.language;
	}, [i18n.language]);

	return (
		<ConfigProvider
			button={{ autoInsertSpace: false }}
			theme={siteTheme === 'light' ? antdLightTheme : antdDarkTheme}
			locale={locale}
		>
			{children}
		</ConfigProvider>
	);
};

export default AntdProvider;
