import { FC, ReactNode, useEffect, useId, useRef, useState } from 'react';
import classNames from 'classnames';
import styles from './ViewerPrimitives.module.scss';

export interface ViewerMenuItem {
	key: string;
	label: ReactNode;
	icon?: ReactNode;
	onClick?: () => void;
	danger?: boolean;
}

export interface ViewerMenuProps {
	items: ViewerMenuItem[];
	trigger: ReactNode;
	triggerClassName?: string;
	triggerAriaLabel?: string;
	selectedKey?: string;
	onSelect?: (key: string) => void;
	align?: 'right' | 'left';
	className?: string;
	menuClassName?: string;
	selectable?: boolean;
}

export const ViewerMenu: FC<ViewerMenuProps> = ({
	items,
	trigger,
	triggerClassName,
	triggerAriaLabel,
	selectedKey,
	onSelect,
	align = 'right',
	className,
	menuClassName,
	selectable = false,
}) => {
	const [open, setOpen] = useState(false);
	const rootRef = useRef<HTMLDivElement>(null);
	const buttonRef = useRef<HTMLButtonElement>(null);
	const itemRefs = useRef<Array<HTMLButtonElement | null>>([]);
	const menuId = useId();

	useEffect(() => {
		if (!open) {
			return;
		}
		const onDocPointerDown = (e: PointerEvent) => {
			if (rootRef.current && !e.composedPath().includes(rootRef.current)) {
				setOpen(false);
			}
		};
		const onKeyDown = (e: KeyboardEvent) => {
			if (e.key === 'Escape') {
				e.preventDefault();
				setOpen(false);
				buttonRef.current?.focus();
			}
		};
		document.addEventListener('pointerdown', onDocPointerDown);
		document.addEventListener('keydown', onKeyDown);
		return () => {
			document.removeEventListener('pointerdown', onDocPointerDown);
			document.removeEventListener('keydown', onKeyDown);
		};
	}, [open]);

	const focusItem = (idx: number) => {
		const len = items.length;
		if (len === 0) return;
		const wrapped = ((idx % len) + len) % len;
		itemRefs.current[wrapped]?.focus();
	};

	const onMenuKeyDown = (e: React.KeyboardEvent, idx: number) => {
		if (e.key === 'ArrowDown') {
			e.preventDefault();
			focusItem(idx + 1);
		} else if (e.key === 'ArrowUp') {
			e.preventDefault();
			focusItem(idx - 1);
		} else if (e.key === 'Home') {
			e.preventDefault();
			focusItem(0);
		} else if (e.key === 'End') {
			e.preventDefault();
			focusItem(items.length - 1);
		}
	};

	return (
		<div ref={rootRef} className={classNames(styles.menuRoot, className)}>
			<button
				ref={buttonRef}
				type="button"
				className={classNames(styles.menuTrigger, triggerClassName)}
				aria-label={triggerAriaLabel}
				aria-haspopup="menu"
				aria-expanded={open}
				aria-controls={open ? menuId : undefined}
				onClick={() => setOpen(v => !v)}
				onKeyDown={e => {
					if ((e.key === 'ArrowDown' || e.key === 'ArrowUp') && !open) {
						e.preventDefault();
						setOpen(true);
						window.requestAnimationFrame(() => focusItem(0));
					}
				}}
			>
				{trigger}
			</button>
			{open && (
				<div
					id={menuId}
					role="menu"
					className={classNames(
						styles.menuPopup,
						align === 'left' ? styles.menuAlignLeft : styles.menuAlignRight,
						menuClassName,
					)}
				>
					{items.map((item, idx) => {
						const isSelected = selectable && selectedKey === item.key;
						return (
							<button
								key={item.key}
								ref={el => {
									itemRefs.current[idx] = el;
								}}
								type="button"
								role={selectable ? 'menuitemradio' : 'menuitem'}
								aria-checked={selectable ? isSelected : undefined}
								className={classNames(
									styles.menuItem,
									isSelected && styles.menuItemSelected,
									item.danger && styles.menuItemDanger,
								)}
								onClick={() => {
									setOpen(false);
									buttonRef.current?.focus();
									item.onClick?.();
									onSelect?.(item.key);
								}}
								onKeyDown={e => onMenuKeyDown(e, idx)}
							>
								{item.icon && <span className={styles.menuItemIcon}>{item.icon}</span>}
								<span className={styles.menuItemLabel}>{item.label}</span>
								{isSelected && (
									<span className={styles.menuItemCheck} aria-hidden="true">
										✓
									</span>
								)}
							</button>
						);
					})}
				</div>
			)}
		</div>
	);
};
