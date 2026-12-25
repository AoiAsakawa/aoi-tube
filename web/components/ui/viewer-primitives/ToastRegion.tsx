import { FC } from 'react';
import { useToastStore } from './toast';
import styles from './ViewerPrimitives.module.scss';

export const ToastRegion: FC = () => {
	const items = useToastStore(s => s.items);
	const dismiss = useToastStore(s => s.dismiss);

	return (
		<div className={styles.toastRegion} role="status" aria-live="polite" aria-atomic="false">
			{items.map(item => (
				<div
					key={item.id}
					className={`${styles.toast} ${styles[`toast_${item.level}`] ?? ''}`}
				>
					<span>{item.text}</span>
					<button
						type="button"
						className={styles.toastClose}
						aria-label="閉じる"
						onClick={() => dismiss(item.id)}
					>
						×
					</button>
				</div>
			))}
		</div>
	);
};
