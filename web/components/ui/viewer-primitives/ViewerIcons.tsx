import { FC, SVGProps } from 'react';

type IconProps = SVGProps<SVGSVGElement> & { size?: number };

const base = (size: number, props: SVGProps<SVGSVGElement>) => ({
	width: size,
	height: size,
	viewBox: '0 0 24 24',
	fill: 'none',
	stroke: 'currentColor',
	strokeWidth: 1.9,
	strokeLinecap: 'round' as const,
	strokeLinejoin: 'round' as const,
	'aria-hidden': true as const,
	focusable: false as const,
	style: { display: 'block', flexShrink: 0, ...props.style },
});

export const SunIcon: FC<IconProps> = ({ size = 18, ...props }) => (
	<svg {...base(size, props)} {...props}>
		<circle cx="12" cy="12" r="4.5" />
		<path d="M12 2.5v2.2M12 19.3v2.2M4.7 4.7l1.6 1.6M17.7 17.7l1.6 1.6M2.5 12h2.2M19.3 12h2.2M4.7 19.3l1.6-1.6M17.7 6.3l1.6-1.6" />
	</svg>
);

export const MoonIcon: FC<IconProps> = ({ size = 18, ...props }) => (
	<svg {...base(size, props)} {...props}>
		<path d="M20.5 14.5A8.5 8.5 0 0 1 9.5 3.5a8.5 8.5 0 1 0 11 11z" />
	</svg>
);

export const GlobeIcon: FC<IconProps> = ({ size = 18, ...props }) => (
	<svg {...base(size, props)} {...props}>
		<circle cx="12" cy="12" r="9" />
		<path d="M3 12h18M12 3a13.5 13.5 0 0 1 0 18M12 3a13.5 13.5 0 0 0 0 18" />
	</svg>
);

export const LoginIcon: FC<IconProps> = ({ size = 16, ...props }) => (
	<svg {...base(size, props)} {...props}>
		<path d="M14 4h4a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-4M10 17l5-5-5-5M15 12H4" />
	</svg>
);

export const UserIcon: FC<IconProps> = ({ size = 16, ...props }) => (
	<svg {...base(size, props)} {...props}>
		<circle cx="12" cy="8" r="4" />
		<path d="M4.5 20a7.5 7.5 0 0 1 15 0" />
	</svg>
);

export const CaretDownIcon: FC<IconProps> = ({ size = 14, ...props }) => (
	<svg {...base(size, props)} {...props}>
		<path d="M6 9l6 6 6-6" />
	</svg>
);

export const EditIcon: FC<IconProps> = ({ size = 15, ...props }) => (
	<svg {...base(size, props)} {...props}>
		<path d="M4 20h4l10.5-10.5a2.1 2.1 0 0 0-3-3L5 17v3z" />
	</svg>
);

export const LockIcon: FC<IconProps> = ({ size = 15, ...props }) => (
	<svg {...base(size, props)} {...props}>
		<rect x="5" y="11" width="14" height="9" rx="2" />
		<path d="M8 11V8a4 4 0 0 1 8 0v3" />
	</svg>
);

export const HistoryIcon: FC<IconProps> = ({ size = 15, ...props }) => (
	<svg {...base(size, props)} {...props}>
		<path d="M3 12a9 9 0 1 0 3-6.7L3 8" />
		<path d="M3 3v5h5M12 7v5l3 2" />
	</svg>
);

export const MessageIcon: FC<IconProps> = ({ size = 15, ...props }) => (
	<svg {...base(size, props)} {...props}>
		<path d="M4 5h16a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1H8l-4 3V6a1 1 0 0 1 1-1z" />
	</svg>
);

export const LogoutIcon: FC<IconProps> = ({ size = 15, ...props }) => (
	<svg {...base(size, props)} {...props}>
		<path d="M9 4H6a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h3M15 17l5-5-5-5M20 12H9" />
	</svg>
);

export const ClockIcon: FC<IconProps> = ({ size = 14, ...props }) => (
	<svg {...base(size, props)} {...props}>
		<circle cx="12" cy="12" r="9" />
		<path d="M12 7v5l3.5 2" />
	</svg>
);

export const BellIcon: FC<IconProps> = ({ size = 15, ...props }) => (
	<svg {...base(size, props)} {...props}>
		<path d="M18 8a6 6 0 0 0-12 0c0 7-3 8-3 8h18s-3-1-3-8M10.5 20a1.7 1.7 0 0 0 3 0" />
	</svg>
);

export const HeartIcon: FC<IconProps> = ({ size = 15, ...props }) => (
	<svg {...base(size, props)} {...props}>
		<path d="M12 20s-7-4.5-9-9a5 5 0 0 1 9-3.8A5 5 0 0 1 21 11c-2 4.5-9 9-9 9z" />
	</svg>
);

export const EllipsisIcon: FC<IconProps> = ({ size = 16, ...props }) => (
	<svg
		width={size}
		height={size}
		viewBox="0 0 24 24"
		fill="currentColor"
		aria-hidden="true"
		focusable="false"
		style={{ display: 'block', flexShrink: 0, ...props.style }}
		{...props}
	>
		<circle cx="12" cy="5" r="2" />
		<circle cx="12" cy="12" r="2" />
		<circle cx="12" cy="19" r="2" />
	</svg>
);

export const ExclamationIcon: FC<IconProps> = ({ size = 28, ...props }) => (
	<svg {...base(size, props)} {...props}>
		<circle cx="12" cy="12" r="9" />
		<path d="M12 7.5v5.5M12 16.5v.01" />
	</svg>
);

export const CloseIcon: FC<IconProps> = ({ size = 14, ...props }) => (
	<svg {...base(size, props)} {...props}>
		<path d="M6 6l12 12M18 6L6 18" />
	</svg>
);

export const XMarkIcon: FC<IconProps> = ({ size = 16, ...props }) => (
	<svg
		width={size}
		height={size}
		viewBox="0 0 24 24"
		fill="currentColor"
		aria-hidden="true"
		focusable="false"
		style={{ display: 'block', flexShrink: 0, ...props.style }}
		{...props}
	>
		<path d="M18.244 2.25h3.308l-7.227 8.26 8.502 11.24H16.17l-5.214-6.817L4.99 21.75H1.68l7.73-8.835L1.254 2.25H8.08l4.713 6.231zm-1.161 17.52h1.833L7.084 4.126H5.117z" />
	</svg>
);
