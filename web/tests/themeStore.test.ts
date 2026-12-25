import fs from 'node:fs';
import path from 'node:path';

const initSource = fs.readFileSync(path.resolve(process.cwd(), 'public/theme-init.js'), 'utf8');

function runInit(saved: string | null | 'throw', prefersLight: boolean) {
	const dataset: Record<string, string> = {};
	const style: Record<string, string> = {};
	const win = {
		localStorage: {
			getItem: () => {
				if (saved === 'throw') throw new Error('blocked');
				return saved;
			},
		},
		matchMedia: (q: string) => ({
			media: q,
			matches: prefersLight,
		}),
		document: {
			documentElement: { dataset, style },
		},
	};
	new Function('window', initSource)(win);
	return { theme: dataset.theme, colorScheme: style.colorScheme };
}

function mockMatchMedia(initialLight: boolean) {
	let matches = initialLight;
	const listeners: Array<() => void> = [];
	const mql = {
		get matches() {
			return matches;
		},
		media: '(prefers-color-scheme: light)',
		addEventListener: (_: string, cb: () => void) => listeners.push(cb),
		removeEventListener: (_: string, cb: () => void) => {
			const idx = listeners.indexOf(cb);
			if (idx >= 0) listeners.splice(idx, 1);
		},
	};
	Object.defineProperty(window, 'matchMedia', {
		writable: true,
		configurable: true,
		value: vi.fn(() => mql),
	});
	return {
		setLight(next: boolean) {
			matches = next;
			listeners.forEach(cb => cb());
		},
	};
}

describe('theme-init.js', () => {
	test('uses saved explicit theme over system preference', () => {
		expect(runInit('dark', true)).toEqual({ theme: 'dark', colorScheme: 'dark' });
		expect(runInit('light', false)).toEqual({ theme: 'light', colorScheme: 'light' });
	});

	test('follows prefers-color-scheme when unset or system', () => {
		expect(runInit(null, true)).toEqual({ theme: 'light', colorScheme: 'light' });
		expect(runInit(null, false)).toEqual({ theme: 'dark', colorScheme: 'dark' });
		expect(runInit('system', true)).toEqual({ theme: 'light', colorScheme: 'light' });
	});

	test('falls back safely when localStorage throws', () => {
		expect(runInit('throw', true)).toEqual({ theme: 'light', colorScheme: 'light' });
		expect(runInit('throw', false)).toEqual({ theme: 'dark', colorScheme: 'dark' });
	});
});

describe('theme-store', () => {
	beforeEach(() => {
		vi.resetModules();
		window.localStorage.clear();
		delete document.documentElement.dataset.theme;
		document.documentElement.style.colorScheme = '';
	});

	test('defaults to system and tracks OS theme changes', async () => {
		const media = mockMatchMedia(true);
		const store = await import('../utils/theme-store');
		expect(store.getThemePreference()).toBe('system');
		expect(store.getTheme()).toBe('light');
		expect(document.documentElement.dataset.theme).toBe('light');

		const listener = vi.fn();
		store.subscribeTheme(listener);
		media.setLight(false);

		expect(store.getTheme()).toBe('dark');
		expect(document.documentElement.dataset.theme).toBe('dark');
		expect(document.documentElement.style.colorScheme).toBe('dark');
		expect(listener).toHaveBeenCalledTimes(1);
	});

	test('explicit preference persists and ignores OS changes until reset to system', async () => {
		const media = mockMatchMedia(false);
		const store = await import('../utils/theme-store');

		store.setThemePreference('light');
		expect(window.localStorage.getItem('owncastTheme')).toBe('light');
		expect(store.getTheme()).toBe('light');

		media.setLight(false);
		expect(store.getTheme()).toBe('light');

		store.setThemePreference('system');
		expect(window.localStorage.getItem('owncastTheme')).toBe('system');
		expect(store.getTheme()).toBe('dark');
	});
});
