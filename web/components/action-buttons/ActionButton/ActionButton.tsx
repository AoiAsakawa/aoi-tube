import { FC } from 'react';
import cn from 'classnames';
import { ExternalAction } from '../../../interfaces/external-action';
import styles from './ActionButton.module.scss';
import primStyles from '../../ui/viewer-primitives/ViewerPrimitives.module.scss';

export type ActionButtonProps = {
	action: ExternalAction;
	primary?: boolean;
	externalActionSelected: (action: ExternalAction) => void;
};

export const ActionButton: FC<ActionButtonProps> = ({
	action,
	primary = true,
	externalActionSelected,
}) => {
	const { title, description, icon, color } = action;
	const buttonClass = primary ? styles.primary : styles.secondary;

	return (
		<button
			type="button"
			className={cn(
				primStyles.nativeBtn,
				primary && primStyles.nativeBtnPrimary,
				styles.button,
				buttonClass,
				'action-button',
			)}
			onClick={() => externalActionSelected(action)}
			style={color ? { background: color, borderColor: color } : undefined}
		>
			{icon && <img src={icon} className={styles.icon} alt={description} />}
			{title}
		</button>
	);
};
