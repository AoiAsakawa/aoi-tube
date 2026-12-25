/// <reference types="vite/client" />
/// <reference types="vite-plugin-svgr/client" />

declare module 'virtual:ja-viewer-catalog' {
	const catalog: Record<string, unknown>;
	export default catalog;
}

declare module 'virtual:ja-admin-catalog' {
	const catalog: Record<string, unknown>;
	export default catalog;
}
