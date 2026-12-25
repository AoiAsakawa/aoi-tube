import { FC } from 'react';
import { useTranslation } from 'react-i18next';
import cn from 'classnames';
import styles from './ActionButton/ActionButton.module.scss';
import primStyles from '../ui/viewer-primitives/ViewerPrimitives.module.scss';
import { BellIcon } from '../ui/viewer-primitives/ViewerIcons';

export type NotifyButtonProps = {
	text?: string;
	onClick?: () => void;
};

export const NotifyButton: FC<NotifyButtonProps> = ({ onClick, text }) => {
	const { t } = useTranslation();
	return (
		<button
			type="button"
			className={cn(primStyles.nativeBtn, primStyles.nativeBtnPrimary, styles.button)}
			onClick={onClick}
			id="notify-button"
		>
			<BellIcon size={15} />
			<span>{text || t('ui.buttons.notify')}</span>
		</button>
	);
};
