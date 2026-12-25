import type { Locale } from 'date-fns';
import { ja } from 'date-fns/locale/ja';

const LOCALE_CACHE: Record<string, Locale> = {
	ja,
};

const LOCALE_LOADERS: Record<string, () => Promise<{ default?: Locale } & Record<string, unknown>>> = {
	en: () => import('date-fns/locale/en-US').then(m => ({ default: m.enUS })),
	zh: () => import('date-fns/locale/zh-CN').then(m => ({ default: m.zhCN })),
	'zh-TW': () => import('date-fns/locale/zh-TW').then(m => ({ default: m.zhTW })),
	ko: () => import('date-fns/locale/ko').then(m => ({ default: m.ko })),
};

const inFlight = new Map<string, Promise<void>>();

export async function ensureDateFnsLocale(language: string): Promise<void> {
	const key = LOCALE_LOADERS[language] ? language : language.split('-')[0];
	if (LOCALE_CACHE[key]) return;
	const load = LOCALE_LOADERS[key];
	if (!load) return;

	let pending = inFlight.get(key);
	if (!pending) {
		pending = load()
			.then(mod => {
				if (mod.default) {
					LOCALE_CACHE[key] = mod.default;
				}
			})
			.finally(() => {
				inFlight.delete(key);
			});
		inFlight.set(key, pending);
	}
	await pending;
}

// Maps an i18next language code to the matching date-fns locale so relative
// times ("3分前") follow the viewer's UI language. Non-Japanese locales load
// lazily via ensureDateFnsLocale; returning undefined lets date-fns use en-US.
export function getDateFnsLocale(language: string): Locale | undefined {
	if (LOCALE_CACHE[language]) {
		return LOCALE_CACHE[language];
	}
	const base = language.split('-')[0];
	if (LOCALE_CACHE[base]) {
		return LOCALE_CACHE[base];
	}
	return base === 'ja' ? ja : undefined;
}
