import { FC, ReactNode, useEffect, useRef } from 'react';
import classNames from 'classnames';
import styles from './ViewerPrimitives.module.scss';
import { CloseIcon } from './ViewerIcons';

export interface ViewerDialogProps {
	open: boolean;
	onClose?: () => void;
	closable?: boolean;
	titleId?: string;
	maxWidth?: number | string;
	className?: string;
	children: ReactNode;
}

// Native top-layer <dialog> used exclusively by ViewerApp modals so no antd
// popover/z-index conflicts ever occur.
export const ViewerDialog: FC<ViewerDialogProps> = ({
	open,
	onClose,
	closable = true,
	titleId,
	maxWidth = 480,
	className,
	children,
}) => {
	const dialogRef = useRef<HTMLDialogElement>(null);
	const returnFocusRef = useRef<HTMLElement | null>(null);

	useEffect(() => {
		const el = dialogRef.current;
		if (!el) return;

		if (open) {
			returnFocusRef.current = document.activeElement as HTMLElement | null;
			const prevOverflow = document.body.style.overflow;
			document.body.style.overflow = 'hidden';
			if (!el.open && typeof el.showModal === 'function') {
				el.showModal();
			}
			return () => {
				document.body.style.overflow = prevOverflow;
				if (el.open && typeof el.close === 'function') {
					el.close();
				}
				returnFocusRef.current?.focus?.();
			};
		}
		if (el.open && typeof el.close === 'function') {
			el.close();
		}
		return undefined;
	}, [open]);

	if (!open) {
		return null;
	}

	return (
		<dialog
			ref={dialogRef}
			className={classNames(styles.dialog, className)}
			style={{ maxWidth }}
			aria-labelledby={titleId}
			onCancel={e => {
				if (!closable || !onClose) {
					e.preventDefault();
					return;
				}
				e.preventDefault();
				onClose();
			}}
			onClick={e => {
				if (closable && onClose && e.target === dialogRef.current) {
					onClose();
				}
			}}
		>
			<div className={styles.dialogInner}>
				{closable && onClose && (
					<button
						type="button"
						className={styles.dialogClose}
						aria-label="閉じる"
						onClick={onClose}
					>
						<CloseIcon size={16} />
					</button>
				)}
				{children}
			</div>
		</dialog>
	);
};
