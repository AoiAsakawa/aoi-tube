import React, { useState, useEffect, FC } from 'react';
import { useTranslation } from 'react-i18next';
import styles from './NotifyReminderPopup.module.scss';
import { CloseIcon } from '../viewer-primitives/ViewerIcons';

export type NotifyReminderPopupProps = {
	open: boolean;
	children: React.ReactNode;
	notificationClicked: () => void;
	notificationClosed: () => void;
};

export const NotifyReminderPopup: FC<NotifyReminderPopupProps> = ({
	children,
	open,
	notificationClicked,
	notificationClosed,
}) => {
	const { t } = useTranslation();
	const [openPopup, setOpenPopup] = useState(open);

	useEffect(() => {
		setOpenPopup(open);
	}, [open]);

	const popupClicked = (e: React.MouseEvent | React.KeyboardEvent) => {
		e.stopPropagation();
		notificationClicked();
	};

	const popupClosed = (e: React.MouseEvent) => {
		e.stopPropagation();
		setOpenPopup(false);
		notificationClosed();
	};

	return (
		<div style={{ position: 'relative', display: 'inline-flex' }}>
			{children}
			{openPopup && (
				<div
					role="dialog"
					aria-label={t('ui.notifyReminder.title')}
					style={{
						position: 'absolute',
						right: 0,
						bottom: 'calc(100% + 10px)',
						minWidth: 230,
						padding: '10px 28px 10px 12px',
						borderRadius: 8,
						background: 'var(--theme-color-components-primary-button-background, #6544e9)',
						color: '#ffffff',
						fontSize: 13,
						lineHeight: 1.4,
						boxShadow: '0 10px 28px rgba(0,0,0,0.35)',
						zIndex: 900,
						cursor: 'pointer',
					}}
					onClick={popupClicked}
					onKeyDown={e => {
						if (e.key === 'Enter' || e.key === ' ') popupClicked(e);
					}}
					tabIndex={0}
				>
					<div className={styles.title}>{t('ui.notifyReminder.title')}</div>
					<button
						type="button"
						className={styles.closebutton}
						aria-label="閉じる"
						onClick={popupClosed}
						style={{
							position: 'absolute',
							top: 6,
							right: 6,
							background: 'transparent',
							border: 'none',
							color: '#fff',
							cursor: 'pointer',
							padding: 4,
						}}
					>
						<CloseIcon size={12} />
					</button>
					<div className={styles.contentbutton}>
						{t('ui.notifyReminder.line1')}
						<br />
						{t('ui.notifyReminder.line2')}
					</div>
				</div>
			)}
		</div>
	);
};
