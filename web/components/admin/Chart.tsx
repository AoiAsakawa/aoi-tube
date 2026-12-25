import { format } from 'date-fns';
import { FC, useMemo, useRef } from 'react';
import { DownloadOutlined } from '@ant-design/icons';
import {
	Chart as ChartJS,
	CategoryScale,
	LinearScale,
	PointElement,
	LineElement,
	Title,
	Tooltip,
	Legend,
	Filler,
	ChartOptions,
} from 'chart.js';
import { Line } from 'react-chartjs-2';
import { Button } from 'antd';
import { useSiteTheme } from '../../utils/useSiteTheme';

ChartJS.register(
	CategoryScale,
	LinearScale,
	PointElement,
	LineElement,
	Title,
	Tooltip,
	Legend,
	Filler,
);

export interface TimedValue {
	time: string | Date;
	value: number;
}

export interface ChartCollection {
	name: string;
	color: string;
	data: TimedValue[];
	pointStyle?: string | false;
	pointRadius?: number;
	borderDash?: number[];
	borderWidth?: number;
	fill?: boolean;
	backgroundColor?: string;
}

export type ChartProps = {
	data?: TimedValue[];
	title?: string;
	color: string;
	unit: string;
	yFlipped?: boolean;
	yLogarithmic?: boolean;
	dataCollections?: ChartCollection[];
	minYValue?: number;
	suggestedMax?: number;
	yStepSize?: number;
	height?: number;
};

function formatAxisTime(ms: number, includeSeconds: boolean): string {
	return format(new Date(ms), includeSeconds ? 'HH:mm:ss' : 'HH:mm');
}

export const Chart: FC<ChartProps> = ({
	data = [],
	title = '',
	color,
	unit,
	dataCollections = [],
	yFlipped = false,
	minYValue = 0,
	suggestedMax,
	yStepSize = 0,
	height = 220,
}) => {
	const { theme: siteTheme } = useSiteTheme();
	const chartRef = useRef<any>(null);

	const { textColor, gridColor } = useMemo(() => {
		const styles =
			typeof window !== 'undefined' ? getComputedStyle(document.documentElement) : null;
		return {
			textColor:
				styles?.getPropertyValue('--color-panel-text-muted').trim() ||
				(siteTheme === 'light' ? '#4a5d7a' : '#a4b5d1'),
			gridColor:
				styles?.getPropertyValue('--color-panel-border-soft').trim() ||
				(siteTheme === 'light' ? '#d5e0f0' : '#253552'),
		};
	}, [siteTheme]);

	const { labels, datasets, tooltipTimes } = useMemo(() => {
		const allTimestamps = new Set<number>();
		const seriesList: ChartCollection[] = [];
		if (data && data.length > 0) {
			seriesList.push({
				name: title,
				color,
				data,
			});
		}
		dataCollections.forEach(c => {
			if (c && Array.isArray(c.data) && c.data.length > 0) {
				seriesList.push(c);
			}
		});

		seriesList.forEach(s => {
			s.data.forEach(pt => {
				const ms = new Date(pt.time).getTime();
				if (Number.isFinite(ms)) {
					allTimestamps.add(ms);
				}
			});
		});

		const sorted = Array.from(allTimestamps).sort((a, b) => a - b);
		const spanMs = sorted.length > 1 ? sorted[sorted.length - 1] - sorted[0] : 0;
		const includeSeconds = spanMs < 10 * 60 * 1000;
		const axisLabels = sorted.map(ms => formatAxisTime(ms, includeSeconds));
		const fullTimes = sorted.map(ms => format(new Date(ms), 'HH:mm:ss'));

		const builtDatasets = seriesList.map(col => {
			const map = new Map<number, number>();
			col.data.forEach(pt => {
				const ms = new Date(pt.time).getTime();
				if (Number.isFinite(ms)) {
					map.set(ms, Number(pt.value));
				}
			});
			const radius = col.pointRadius ?? (col.borderDash?.length ? 0 : 2);
			return {
				label: col.name,
				data: sorted.map(ms => (map.has(ms) ? map.get(ms)! : null)),
				borderColor: col.color,
				backgroundColor: col.backgroundColor || col.color,
				borderWidth: col.borderWidth ?? 2,
				borderDash: col.borderDash,
				pointStyle: col.pointStyle || 'circle',
				pointRadius: radius,
				pointHoverRadius: radius > 0 ? radius + 2 : 0,
				spanGaps: true,
				tension: 0.25,
				fill: col.fill ?? false,
			};
		});

		return { labels: axisLabels, datasets: builtDatasets, tooltipTimes: fullTimes };
	}, [data, dataCollections, title, color]);

	const downloadChart = () => {
		if (chartRef.current?.canvas) {
			const link = document.createElement('a');
			link.download = 'chart.png';
			link.href = chartRef.current.canvas.toDataURL();
			link.click();
		}
	};

	const options: ChartOptions<'line'> = {
		responsive: true,
		maintainAspectRatio: false,
		interaction: {
			mode: 'index',
			intersect: false,
		},
		plugins: {
			legend: {
				position: 'top',
				align: 'start',
				labels: {
					color: textColor,
					boxWidth: 12,
					boxHeight: 12,
					padding: 12,
					usePointStyle: true,
				},
			},
			tooltip: {
				callbacks: {
					title: items => {
						const idx = items[0]?.dataIndex ?? -1;
						return idx >= 0 && tooltipTimes[idx] ? tooltipTimes[idx] : '';
					},
				},
			},
		},
		scales: {
			x: {
				ticks: {
					color: textColor,
					maxTicksLimit: 8,
				},
				grid: {
					color: gridColor,
				},
				border: {
					color: gridColor,
				},
			},
			y: {
				type: 'linear',
				reverse: yFlipped,
				min: minYValue,
				suggestedMax,
				ticks: {
					...(yStepSize > 0 ? { stepSize: yStepSize } : {}),
					color: textColor,
				},
				title: {
					display: Boolean(unit),
					text: unit,
					color: textColor,
				},
				grid: {
					color: gridColor,
				},
				border: {
					color: gridColor,
				},
			},
		},
	};

	return (
		<div className="line-chart-container" style={{ position: 'relative', height, padding: '8px 10px 6px' }}>
			<Line ref={chartRef} data={{ labels, datasets }} options={options} />
			<Button
				size="small"
				onClick={downloadChart}
				type="text"
				aria-label="Download chart"
				icon={<DownloadOutlined />}
				className="download-btn"
				style={{ position: 'absolute', top: 6, right: 6 }}
			/>
		</div>
	);
};
