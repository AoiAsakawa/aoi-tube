import { FC } from 'react';
import { useTranslation } from 'react-i18next';
import styles from './NsfwWarningModal.module.scss';
import primStyles from '../../ui/viewer-primitives/ViewerPrimitives.module.scss';
import { ViewerDialog } from '../../ui/viewer-primitives/ViewerDialog';
import { ExclamationIcon } from '../../ui/viewer-primitives/ViewerIcons';

interface Props {
	onConfirm: () => void;
	onDecline: () => void;
}

export const NsfwWarningModal: FC<Props> = ({ onConfirm, onDecline }) => {
	const { t } = useTranslation();
	return (
		<ViewerDialog open closable={false} titleId="nsfw-warning-title" maxWidth={440} className={styles.modal}>
			<div className={styles.container}>
				<div className={styles.iconWrapper}>
					<ExclamationIcon size={36} className={styles.icon} />
				</div>
				<h2 id="nsfw-warning-title" className={styles.title}>
					{t('modals.nsfwWarning.title')}
				</h2>
				<p className={styles.message}>{t('modals.nsfwWarning.message1')}</p>
				<p className={styles.message}>{t('modals.nsfwWarning.message2')}</p>
				<div className={styles.buttons}>
					<button
						type="button"
						onClick={onConfirm}
						className={`${primStyles.nativeBtn} ${primStyles.nativeBtnPrimary} ${styles.confirmButton}`}
					>
						{t('modals.nsfwWarning.confirm')}
					</button>
					<button
						type="button"
						onClick={onDecline}
						className={`${primStyles.nativeBtn} ${styles.declineButton}`}
					>
						{t('modals.nsfwWarning.decline')}
					</button>
				</div>
				<p className={styles.note}>{t('modals.nsfwWarning.note')}</p>
			</div>
		</ViewerDialog>
	);
};

export default NsfwWarningModal;
