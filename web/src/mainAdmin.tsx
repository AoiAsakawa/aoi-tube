// Admin entry point (admin/index.html). Keeps the full Ant Design shell
// separate from the lightweight viewer bundle.

import '@fontsource-variable/inter/index.css';
import './fonts.css';

import '../styles/variables.css';
import '../styles/globals.scss';
import '../styles/admin.scss';

import jaAdmin from 'virtual:ja-admin-catalog';
import { i18nReady, registerJapaneseOverlay } from '../i18n';

registerJapaneseOverlay(jaAdmin);

import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { RouterProvider } from 'react-router-dom';
import { AntdProvider } from './AntdProvider';
import { adminRouter } from './routes/admin';

i18nReady.then(() => {
	createRoot(document.getElementById('root')!).render(
		<StrictMode>
			<AntdProvider>
				<RouterProvider router={adminRouter} />
			</AntdProvider>
		</StrictMode>,
	);
});
