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
		colorPrimary: '#6544e9',
		colorLink: '#5834cd',
		colorLinkHover: '#4824b8',
		borderRadius: 8,
		colorBgContainer: '#ffffff',
		colorBgElevated: '#ffffff',
		colorBgLayout: '#f6f7f9',
		colorText: '#181b24',
		colorTextSecondary: '#525c70',
		colorTextTertiary: '#6b7280',
		colorTextDescription: '#525c70',
		colorBorder: '#c5cbd8',
		colorBorderSecondary: '#dde1e8',
	},
	components: {
		Layout: {
			headerBg: '#ffffff',
			siderBg: '#14161d',
			bodyBg: '#f6f7f9',
		},
		Menu: {
			darkItemBg: '#14161d',
			darkSubMenuItemBg: '#0f1117',
			darkItemSelectedBg: '#6544e9',
			darkItemColor: '#d7dae3',
			darkItemHoverBg: '#22252e',
			itemBorderRadius: 6,
			itemMarginInline: 8,
		},
		Button: {
			primaryColor: '#ffffff',
		},
	},
};

const antdDarkTheme = {
	algorithm: theme.darkAlgorithm,
	token: {
		colorPrimary: '#6544e9',
		colorLink: '#a594ff',
		colorLinkHover: '#c4b5fd',
		borderRadius: 8,
		colorBgContainer: '#181a21',
		colorBgElevated: '#22252e',
		colorBgLayout: '#101116',
		colorText: '#f1f2f6',
		colorTextSecondary: '#a3a8b8',
		colorTextTertiary: '#8b91a3',
		colorTextDescription: '#a3a8b8',
		colorBorder: '#3e4352',
		colorBorderSecondary: '#2e323d',
	},
	components: {
		Layout: {
			headerBg: '#181a21',
			siderBg: '#14161d',
			bodyBg: '#101116',
		},
		Modal: {
			contentBg: '#181a21',
			headerBg: '#181a21',
			footerBg: '#181a21',
		},
		Menu: {
			darkItemBg: '#14161d',
			darkSubMenuItemBg: '#0f1117',
			darkItemSelectedBg: '#6544e9',
			darkItemColor: '#d7dae3',
			darkItemHoverBg: '#22252e',
			itemBorderRadius: 6,
			itemMarginInline: 8,
		},
		Button: {
			primaryColor: '#ffffff',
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
			theme={siteTheme === 'light' ? antdLightTheme : antdDarkTheme}
			locale={locale}
		>
			{children}
		</ConfigProvider>
	);
};

export default AntdProvider;
