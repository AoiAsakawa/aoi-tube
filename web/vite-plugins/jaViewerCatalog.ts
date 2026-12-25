import { readFileSync } from 'node:fs';
import path from 'node:path';
import type { Plugin } from 'vite';

const VIEWER_ID = 'virtual:ja-viewer-catalog';
const ADMIN_ID = 'virtual:ja-admin-catalog';
const RESOLVED_VIEWER_ID = `\0${VIEWER_ID}`;
const RESOLVED_ADMIN_ID = `\0${ADMIN_ID}`;

/**
 * Splits `i18n/locales/ja.json` at build/test time without modifying the file
 * on disk so i18n parity checks stay intact:
 * - `virtual:ja-viewer-catalog`: every top-level namespace except `admin`
 * - `virtual:ja-admin-catalog`: `{ admin: ... }` overlay loaded only by admin
 */
export function jaViewerCatalogPlugin(rootDir: string): Plugin {
	const jaPath = path.join(rootDir, 'i18n/locales/ja.json');

	return {
		name: 'aoitube-ja-viewer-catalog',
		resolveId(id) {
			if (id === VIEWER_ID) return RESOLVED_VIEWER_ID;
			if (id === ADMIN_ID) return RESOLVED_ADMIN_ID;
			return null;
		},
		load(id) {
			if (id !== RESOLVED_VIEWER_ID && id !== RESOLVED_ADMIN_ID) {
				return null;
			}
			this.addWatchFile(jaPath);
			const parsed = JSON.parse(readFileSync(jaPath, 'utf8')) as Record<string, unknown>;
			if (id === RESOLVED_VIEWER_ID) {
				const viewer = { ...parsed };
				delete viewer.admin;
				return `export default ${JSON.stringify(viewer)};`;
			}
			return `export default ${JSON.stringify({ admin: parsed.admin ?? {} })};`;
		},
	};
}
