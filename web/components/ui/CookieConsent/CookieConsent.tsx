import { FC, useState, useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import styles from './CookieConsent.module.scss';
import primStyles from '../viewer-primitives/ViewerPrimitives.module.scss';

const COOKIE_CONSENT_KEY = 'cookie_consent_accepted';

export const CookieConsent: FC = () => {
	const { t } = useTranslation();
	const [visible, setVisible] = useState(false);

	useEffect(() => {
		const consent = localStorage.getItem(COOKIE_CONSENT_KEY);
		if (!consent) {
			setVisible(true);
		}
	}, []);

	const handleAccept = () => {
		localStorage.setItem(COOKIE_CONSENT_KEY, 'true');
		setVisible(false);
	};

	if (!visible) {
		return null;
	}

	return (
		<div className={styles.container} role="region" aria-label={t('ui.cookieConsent.accept')}>
			<div className={styles.content}>
				<span className={styles.text}>{t('ui.cookieConsent.message')}</span>
				<button
					type="button"
					className={`${primStyles.nativeBtn} ${primStyles.nativeBtnPrimary}`}
					onClick={handleAccept}
				>
					{t('ui.cookieConsent.accept')}
				</button>
			</div>
		</div>
	);
};

export default CookieConsent;
