import { Dispatch, FC, SetStateAction } from 'react';
import { NotifyReminderPopup } from '../NotifyReminderPopup/NotifyReminderPopup';
import { ExternalAction } from '../../../interfaces/external-action';
import { ActionButtonRow } from '../../action-buttons/ActionButtonRow/ActionButtonRow';
import { FollowButton } from '../../action-buttons/FollowButton';
import { NotifyButton } from '../../action-buttons/NotifyButton';
import styles from './Content.module.scss';
import { ActionButton } from '../../action-buttons/ActionButton/ActionButton';

interface ActionButtonProps {
	supportFediverseFeatures: boolean;
	externalActions: ExternalAction[];
	supportsBrowserNotifications: boolean;
	showNotifyReminder: any;
	setShowFollowModal: Dispatch<SetStateAction<boolean>>;
	setShowNotifyModal: Dispatch<SetStateAction<boolean>>;
	disableNotifyReminderPopup: () => void;
	externalActionSelected: (action: ExternalAction) => void;
}

const ActionButtons: FC<ActionButtonProps> = ({
	supportFediverseFeatures,
	supportsBrowserNotifications,
	showNotifyReminder,
	setShowFollowModal,
	setShowNotifyModal,
	disableNotifyReminderPopup,
	externalActions,
	externalActionSelected,
}) => {
	const externalActionButtons = externalActions.map(action => (
		<ActionButton
			key={action.url || action.html}
			action={action}
			externalActionSelected={externalActionSelected}
		/>
	));

	return (
		<div className={styles.actionButtonsRow}>
			<ActionButtonRow>
				{externalActionButtons}
				{supportFediverseFeatures && (
					<FollowButton onClick={() => setShowFollowModal(true)} />
				)}
				{supportsBrowserNotifications && (
					<NotifyReminderPopup
						open={showNotifyReminder}
						notificationClicked={() => setShowNotifyModal(true)}
						notificationClosed={() => disableNotifyReminderPopup()}
					>
						<NotifyButton onClick={() => setShowNotifyModal(true)} />
					</NotifyReminderPopup>
				)}
			</ActionButtonRow>
		</div>
	);
};

export default ActionButtons;
