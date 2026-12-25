import { FC, ReactNode, useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { useSiteTheme } from '../utils/useSiteTheme';
import { ToastRegion } from '../components/ui/viewer-primitives/ToastRegion';

// Antd-free root shell for the public viewer entry point. Keeps @ant-design/cssinjs,
// antd locales, and component runtime completely out of the initial viewer bundle.
export const ViewerApp: FC<{ children: ReactNode }> = ({ children }) => {
	const { i18n } = useTranslation();
	useSiteTheme();

	useEffect(() => {
		document.documentElement.lang = i18n.language;
	}, [i18n.language]);

	return (
		<>
			{children}
			<ToastRegion />
		</>
	);
};

export default ViewerApp;
