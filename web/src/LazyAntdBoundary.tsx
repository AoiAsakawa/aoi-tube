import { ComponentType, FC, ReactNode, Suspense, lazy } from 'react';

const LazyAntdProvider: ComponentType<{ children: ReactNode }> = lazy(() =>
	import('./AntdProvider').then(mod => ({ default: mod.AntdProvider })),
);

// Dynamically mounts AntdProvider only when a secondary antd-based viewer
// feature (chat, archives, auth/name/purchase modal, fatal error modal) opens.
export const LazyAntdBoundary: FC<{ children: ReactNode; fallback?: ReactNode }> = ({
	children,
	fallback = null,
}) => (
	<Suspense fallback={fallback}>
		<LazyAntdProvider>{children}</LazyAntdProvider>
	</Suspense>
);

export default LazyAntdBoundary;
