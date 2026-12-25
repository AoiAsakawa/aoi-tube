import { ButtonHTMLAttributes, FC } from 'react';
import { useTranslation } from 'react-i18next';
import cn from 'classnames';
import styles from './ActionButton/ActionButton.module.scss';
import primStyles from '../ui/viewer-primitives/ViewerPrimitives.module.scss';
import { HeartIcon } from '../ui/viewer-primitives/ViewerIcons';

export type FollowButtonProps = ButtonHTMLAttributes<HTMLButtonElement>;

export const FollowButton: FC<FollowButtonProps> = ({ onClick, className, ...props }) => {
	const { t } = useTranslation();
	return (
		<button
			{...props}
			type="button"
			className={cn(primStyles.nativeBtn, primStyles.nativeBtnPrimary, styles.button, className)}
			onClick={onClick}
			id="follow-button"
		>
			<HeartIcon size={15} />
			<span>{t('ui.buttons.follow')}</span>
		</button>
	);
};
