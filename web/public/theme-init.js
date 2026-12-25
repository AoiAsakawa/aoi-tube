/*
 * Initializes the site theme before the first paint to prevent a dark/light
 * flash under the strict CSP (no inline script allowed).
 *
 * Fixed-name external script served with a short cache; mirrors
 * web/utils/theme-store.ts. Everything goes through `window.` so tests can
 * pass a stand-in environment.
 */
(function () {
	'use strict';

	var THEME_STORAGE_KEY = 'owncastTheme';
	var saved = null;

	try {
		saved = window.localStorage.getItem(THEME_STORAGE_KEY);
	} catch (e) {
		saved = null;
	}

	var resolved = 'dark';
	if (saved === 'light' || saved === 'dark') {
		resolved = saved;
	} else {
		try {
			if (
				window.matchMedia &&
				window.matchMedia('(prefers-color-scheme: light)').matches
			) {
				resolved = 'light';
			}
		} catch (e) {
			resolved = 'dark';
		}
	}

	if (window.document && window.document.documentElement) {
		window.document.documentElement.dataset.theme = resolved;
		window.document.documentElement.style.colorScheme = resolved;
	}
})();
