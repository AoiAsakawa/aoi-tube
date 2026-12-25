/**
 * Site-wide theme preference as a tiny external store.
 *
 * Supports 'system' (default, tracks prefers-color-scheme), 'dark', and 'light'.
 * Kept outside zustand so it can be read above all providers at startup via
 * useSyncExternalStore. The choice is persisted in localStorage and the
 * resolved theme ('dark' | 'light') is mirrored to data-theme and color-scheme
 * on <html>.
 */

export type SiteTheme = 'dark' | 'light';
export type ThemePreference = 'system' | 'dark' | 'light';

const THEME_STORAGE_KEY = 'owncastTheme';
const LIGHT_QUERY = '(prefers-color-scheme: light)';

let currentPreference: ThemePreference = 'system';
let currentTheme: SiteTheme = 'dark';
const listeners = new Set<() => void>();

const resolveSystemTheme = (): SiteTheme => {
	if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
		return 'dark';
	}
	try {
		return window.matchMedia(LIGHT_QUERY).matches ? 'light' : 'dark';
	} catch {
		return 'dark';
	}
};

const resolvePreference = (preference: ThemePreference): SiteTheme =>
	preference === 'system' ? resolveSystemTheme() : preference;

const applyToDocument = (theme: SiteTheme) => {
	if (typeof document !== 'undefined') {
		document.documentElement.dataset.theme = theme;
		document.documentElement.style.colorScheme = theme;
	}
};

const notify = () => {
	listeners.forEach(listener => listener());
};

const readSavedPreference = (): ThemePreference => {
	if (typeof window === 'undefined') {
		return 'system';
	}
	try {
		const saved = window.localStorage.getItem(THEME_STORAGE_KEY);
		if (saved === 'light' || saved === 'dark' || saved === 'system') {
			return saved;
		}
	} catch {
		// localStorage can be blocked in strict privacy contexts.
	}
	return 'system';
};

const persistPreference = (preference: ThemePreference) => {
	if (typeof window === 'undefined') {
		return;
	}
	try {
		window.localStorage.setItem(THEME_STORAGE_KEY, preference);
	} catch {
		// Ignore storage write errors.
	}
};

// Initialize on client module load and follow OS theme changes in 'system' mode.
if (typeof window !== 'undefined') {
	currentPreference = readSavedPreference();
	currentTheme = resolvePreference(currentPreference);
	applyToDocument(currentTheme);

	if (typeof window.matchMedia === 'function') {
		const media = window.matchMedia(LIGHT_QUERY);
		const onMediaChange = () => {
			if (currentPreference !== 'system') {
				return;
			}
			const next = media.matches ? 'light' : 'dark';
			if (next !== currentTheme) {
				currentTheme = next;
				applyToDocument(currentTheme);
				notify();
			}
		};
		if (typeof media.addEventListener === 'function') {
			media.addEventListener('change', onMediaChange);
		} else if (typeof media.addListener === 'function') {
			media.addListener(onMediaChange);
		}
	}
}

export const getTheme = (): SiteTheme => currentTheme;

export const getThemePreference = (): ThemePreference => currentPreference;

// Fallback snapshots for useSyncExternalStore when no DOM is available.
export const getServerTheme = (): SiteTheme => 'dark';
export const getServerThemePreference = (): ThemePreference => 'system';

export const setThemePreference = (preference: ThemePreference): void => {
	const nextTheme = resolvePreference(preference);
	const changed = preference !== currentPreference || nextTheme !== currentTheme;
	currentPreference = preference;
	currentTheme = nextTheme;
	persistPreference(preference);
	applyToDocument(currentTheme);
	if (changed) {
		notify();
	}
};

export const setTheme = (theme: SiteTheme): void => {
	setThemePreference(theme);
};

export const toggleTheme = (): void => {
	setThemePreference(currentTheme === 'dark' ? 'light' : 'dark');
};

export const subscribeTheme = (listener: () => void): (() => void) => {
	listeners.add(listener);
	return () => listeners.delete(listener);
};
