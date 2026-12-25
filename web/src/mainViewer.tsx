// Viewer entry point (index.html). Uses antd-free ViewerApp so Ant Design and
// @ant-design/cssinjs stay completely out of the initial viewer bundle.

import '@fontsource-variable/inter/index.css';
import './fonts.css';

import '../styles/variables.css';
import '../styles/globals.scss';

import { i18nReady } from '../i18n';

import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { RouterProvider } from 'react-router-dom';
import { ViewerApp } from './ViewerApp';
import { viewerRouter } from './routes/viewer';

i18nReady.then(() => {
	createRoot(document.getElementById('root')!).render(
		<StrictMode>
			<ViewerApp>
				<RouterProvider router={viewerRouter} />
			</ViewerApp>
		</StrictMode>,
	);
});
