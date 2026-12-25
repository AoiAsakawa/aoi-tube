import { FC } from 'react';
import styles from '../viewer-primitives/ViewerPrimitives.module.scss';

export type ComponentErrorProps = {
	message?: string;
	componentName: string;
	details?: string;
	retryFunction?: () => void;
};

const openBugReport = () => {
	window.open(
		'https://github.com/AoiAsakawa/aoi-tube/issues/new?assignees=&labels=&template=bug-report-feature-request.yml',
		'_blank',
	);
};

export const ComponentError: FC<ComponentErrorProps> = ({
	message,
	componentName,
	details,
	retryFunction,
}: ComponentErrorProps) => (
	<div className={styles.alertBox} role="alert">
		<div>
			<div className={styles.alertTitle}>Error</div>
			<p>
				There was an unexpected error. It would be appreciated if you would report this so it can be
				fixed in the future.
			</p>
			{!!retryFunction && (
				<p>You may optionally retry, however functionality might not work as expected.</p>
			)}
			<code>
				<div>{message && `Error: ${message}`}</div>
				<div>Component: {componentName}</div>
				<div>{details && details}</div>
			</code>
		</div>
		<div className={styles.alertActions}>
			{retryFunction && (
				<button type="button" className={styles.nativeBtn} onClick={retryFunction}>
					Retry
				</button>
			)}
			<button
				type="button"
				className={`${styles.nativeBtn} ${styles.nativeBtnDanger}`}
				onClick={openBugReport}
			>
				Report Error
			</button>
		</div>
	</div>
);
