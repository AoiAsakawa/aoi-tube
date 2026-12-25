import { useSyncExternalStore } from 'react';
import {
	SiteTheme,
	ThemePreference,
	getServerTheme,
	getServerThemePreference,
	getTheme,
	getThemePreference,
	setThemePreference,
	subscribeTheme,
	toggleTheme,
} from './theme-store';

export type { SiteTheme, ThemePreference };

// React binding for the site theme store. All subscribers (header selector,
// antd ConfigProvider in App) stay in sync through the shared store.
export const useSiteTheme = (): {
	theme: SiteTheme;
	preference: ThemePreference;
	setThemePreference: (preference: ThemePreference) => void;
	toggleTheme: () => void;
} => {
	const theme = useSyncExternalStore(subscribeTheme, getTheme, getServerTheme);
	const preference = useSyncExternalStore(
		subscribeTheme,
		getThemePreference,
		getServerThemePreference,
	);
	return { theme, preference, setThemePreference, toggleTheme };
};
