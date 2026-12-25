import { FC } from 'react';
import { useTranslation } from 'react-i18next';
import classNames from 'classnames';
import styles from './ActionButtonMenu.module.scss';
import primStyles from '../../ui/viewer-primitives/ViewerPrimitives.module.scss';
import { ExternalAction } from '../../../interfaces/external-action';
import { ViewerMenu, ViewerMenuItem } from '../../ui/viewer-primitives/ViewerMenu';
import { BellIcon, EllipsisIcon, HeartIcon } from '../../ui/viewer-primitives/ViewerIcons';

const NOTIFY_KEY = 'notify';
const FOLLOW_KEY = 'follow';

export type ActionButtonMenuProps = {
	actions: ExternalAction[];
	showFollowItem?: boolean;
	showNotifyItem?: boolean;
	externalActionSelected: (action: ExternalAction) => void;
	notifyItemSelected: () => void;
	followItemSelected: () => void;
	className?: string;
};

export const ActionButtonMenu: FC<ActionButtonMenuProps> = ({
	actions,
	externalActionSelected,
	notifyItemSelected,
	followItemSelected,
	showFollowItem,
	showNotifyItem,
	className,
}) => {
	const { t } = useTranslation();

	const items: ViewerMenuItem[] = actions.map(action => ({
		key: action.url,
		label: (
			<span className={styles.item}>
				{action.icon && <img className={styles.icon} src={action.icon} alt={action.title} />}{' '}
				{action.title}
			</span>
		),
		onClick: () => externalActionSelected(action),
	}));

	if (showFollowItem) {
		items.unshift({
			key: FOLLOW_KEY,
			icon: <HeartIcon size={15} />,
			label: t('ui.actions.followStream'),
			onClick: followItemSelected,
		});
	}

	if (showNotifyItem) {
		items.unshift({
			key: NOTIFY_KEY,
			icon: <BellIcon size={15} />,
			label: t('ui.actions.notifyWhenLive'),
			onClick: notifyItemSelected,
		});
	}

	return (
		<ViewerMenu
			items={items}
			className={classNames(styles.menu, className)}
			triggerClassName={classNames(primStyles.nativeBtn, styles.menuButton)}
			triggerAriaLabel={t('video.chrome.settings')}
			trigger={<EllipsisIcon size={16} />}
		/>
	);
};
