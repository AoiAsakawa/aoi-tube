import { Alert, Button, Card, Col, Collapse, Row, Statistic, Tag, Typography } from 'antd';
import React, { ReactElement, useCallback, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { format } from 'date-fns';
import dynamic from '@components/compat/dynamic';
import { fetchData, API_STREAM_HEALTH_METRICS } from '../../utils/apis';
import { Chart, ChartCollection, TimedValue } from '../../components/admin/Chart';
import { StreamHealthOverview } from '../../components/admin/StreamHealthOverview';
import { AdminPageHeader } from '../../components/admin/AdminPageHeader';
import { AdminLayout } from '../../components/layouts/AdminLayout';
import { useSiteTheme } from '../../utils/useSiteTheme';

const ClockCircleOutlined = dynamic(() => import('@ant-design/icons/ClockCircleOutlined'), {
	ssr: false,
});

const WarningOutlined = dynamic(() => import('@ant-design/icons/WarningOutlined'), {
	ssr: false,
});

const WifiOutlined = dynamic(() => import('@ant-design/icons/WifiOutlined'), {
	ssr: false,
});

const TeamOutlined = dynamic(() => import('@ant-design/icons/TeamOutlined'), {
	ssr: false,
});

const EyeOutlined = dynamic(() => import('@ant-design/icons/EyeOutlined'), {
	ssr: false,
});

interface CurrentSnapshot {
	reportingViewers: number;
	medianBandwidth?: number;
	medianLatency?: number;
	medianDownloadDuration?: number;
	recentErrors: number;
	recentQualityChanges: number;
	protocols?: string[];
}

interface StreamHealthResponse {
	errors?: TimedValue[];
	qualityVariantChanges?: TimedValue[];
	highestLatency?: TimedValue[];
	medianLatency?: TimedValue[];
	lowestLatency?: TimedValue[];
	medianSegmentDownloadDuration?: TimedValue[];
	maximumSegmentDownloadDuration?: TimedValue[];
	minimumSegmentDownloadDuration?: TimedValue[];
	minPlayerBitrate?: TimedValue[];
	medianPlayerBitrate?: TimedValue[];
	maxPlayerBitrate?: TimedValue[];
	availableBitrates?: number[];
	hasPassthrough?: boolean;
	sourceBitrate?: number;
	segmentLength?: number;
	representation?: number;
	online?: boolean;
	silentMode?: boolean;
	activeViewers?: number;
	reportingViewers?: number;
	state?: 'offline' | 'waiting' | 'no_reports' | 'ready';
	current?: CurrentSnapshot;
	updatedAt?: string;
}

const HEALTH_POLL_INTERVAL_MS = 10_000;

const formatBitrateLabel = (kbps: number): string =>
	kbps >= 1000 ? `${(kbps / 1000).toFixed(kbps % 1000 === 0 ? 0 : 1)} Mbps` : `${Math.round(kbps)} kbps`;

const hasSpread = (minSeries: TimedValue[], maxSeries: TimedValue[]): boolean => {
	if (minSeries.length === 0 || maxSeries.length === 0) {
		return false;
	}
	return minSeries.some((pt, i) => {
		const maxPt = maxSeries[i];
		return maxPt && Math.abs(Number(maxPt.value) - Number(pt.value)) > 0.001;
	});
};

const StreamHealth = () => {
	const { t } = useTranslation();
	const { theme: siteTheme } = useSiteTheme();
	const [data, setData] = useState<StreamHealthResponse | null>(null);
	const [fetchError, setFetchError] = useState(false);

	const getMetrics = useCallback(async () => {
		try {
			const result = (await fetchData(API_STREAM_HEALTH_METRICS)) as StreamHealthResponse;
			setData(result);
			setFetchError(false);
		} catch {
			setFetchError(true);
		}
	}, []);

	useEffect(() => {
		void getMetrics();
		const timer = setInterval(() => {
			if (!document.hidden) {
				void getMetrics();
			}
		}, HEALTH_POLL_INTERVAL_MS);
		const onVis = () => {
			if (!document.hidden) {
				void getMetrics();
			}
		};
		document.addEventListener('visibilitychange', onVis);
		return () => {
			clearInterval(timer);
			document.removeEventListener('visibilitychange', onVis);
		};
	}, [getMetrics]);

	const palette =
		siteTheme === 'light'
			? {
					median: '#1d4ed8',
					min: '#0284c7',
					max: '#2563eb',
					limit: '#64748b',
					error: '#dc2626',
					change: '#d97706',
					fill: 'rgba(29, 78, 216, 0.12)',
				}
			: {
					median: '#7fb5ff',
					min: '#38bdf8',
					max: '#93c5fd',
					limit: '#94a3b8',
					error: '#f87171',
					change: '#fbbf24',
					fill: 'rgba(127, 181, 255, 0.16)',
				};

	const errors = data?.errors ?? [];
	const qualityVariantChanges = data?.qualityVariantChanges ?? [];
	const medianLatency = data?.medianLatency ?? [];
	const lowestLatency = data?.lowestLatency ?? [];
	const highestLatency = data?.highestLatency ?? [];
	const medianDl = data?.medianSegmentDownloadDuration ?? [];
	const minDl = data?.minimumSegmentDownloadDuration ?? [];
	const maxDl = data?.maximumSegmentDownloadDuration ?? [];
	const minBitrate = data?.minPlayerBitrate ?? [];
	const medianBitrate = data?.medianPlayerBitrate ?? [];
	const maxBitrate = data?.maxPlayerBitrate ?? [];
	const availableBitrates = (data?.availableBitrates ?? []).filter(b => b > 0);
	const segmentLength = data?.segmentLength && data.segmentLength > 0 ? data.segmentLength : 3;
	const targetLimit = Math.max(0.5, Number((segmentLength * 0.85).toFixed(2)));
	const current = data?.current;
	const state = data?.state ?? 'offline';
	const reportingViewers = data?.reportingViewers ?? current?.reportingViewers ?? 0;
	const activeViewers = data?.activeViewers ?? 0;

	const currentSpeed = current?.medianBandwidth;
	const currentLatency = current?.medianLatency;
	const currentDownload = current?.medianDownloadDuration;
	const recentErrors = current?.recentErrors ?? 0;
	const lowestVariant = availableBitrates.length > 0 ? Math.min(...availableBitrates) : 0;

	const bitrateError =
		currentSpeed !== undefined &&
		lowestVariant > 0 &&
		currentSpeed < lowestVariant &&
		!(current?.protocols?.length === 1 && current.protocols[0] === 'webrtc')
			? t('admin.pages.streamHealth.bitrateError', {
					speed: Math.round(currentSpeed),
					lowest: lowestVariant,
				})
			: null;

	const speedError =
		currentDownload !== undefined && currentDownload > targetLimit
			? t('admin.pages.streamHealth.speedError')
			: null;

	const downloadChart: ChartCollection[] = [
		{
			name: t('admin.pages.streamHealth.charts.downloadMedian'),
			color: palette.median,
			data: medianDl,
			fill: true,
			backgroundColor: palette.fill,
		},
		...(hasSpread(minDl, maxDl)
			? [
					{
						name: t('admin.pages.streamHealth.charts.downloadMin'),
						color: palette.min,
						data: minDl,
						borderWidth: 1.5,
					},
					{
						name: t('admin.pages.streamHealth.charts.downloadMax'),
						color: palette.max,
						data: maxDl,
						borderWidth: 1.5,
					},
				]
			: []),
		...(medianDl.length > 0
			? [
					{
						name: t('admin.pages.streamHealth.charts.targetLimit'),
						color: palette.limit,
						data: medianDl.map(item => ({ time: item.time, value: targetLimit })),
						borderDash: [6, 4],
						pointRadius: 0,
						borderWidth: 1.5,
					},
				]
			: []),
	];

	const bitrateChart: ChartCollection[] = [
		{
			name: t('admin.pages.streamHealth.charts.bitrateMedian'),
			color: palette.median,
			data: medianBitrate,
			fill: true,
			backgroundColor: palette.fill,
		},
		...(hasSpread(minBitrate, maxBitrate)
			? [
					{
						name: t('admin.pages.streamHealth.charts.bitrateMin'),
						color: palette.min,
						data: minBitrate,
						borderWidth: 1.5,
					},
					{
						name: t('admin.pages.streamHealth.charts.bitrateMax'),
						color: palette.max,
						data: maxBitrate,
						borderWidth: 1.5,
					},
				]
			: []),
		...(medianBitrate.length > 0
			? availableBitrates.map(br => ({
					name: `${t('admin.pages.streamHealth.charts.availableBitrates')} (${formatBitrateLabel(br)})`,
					color: palette.limit,
					data: medianBitrate.map(item => ({ time: item.time, value: br })),
					borderDash: [6, 4],
					pointRadius: 0,
					borderWidth: 1.5,
				}))
			: []),
	];

	const errorChart: ChartCollection[] = [
		{
			name: t('admin.pages.streamHealth.charts.errors'),
			color: palette.error,
			data: errors,
			pointRadius: 3,
		},
		{
			name: t('admin.pages.streamHealth.charts.qualityChanges'),
			color: palette.change,
			data: qualityVariantChanges,
			pointRadius: 2,
		},
	];

	const latencyChart: ChartCollection[] = [
		{
			name: t('admin.pages.streamHealth.charts.latencyMedian'),
			color: palette.median,
			data: medianLatency,
			fill: true,
			backgroundColor: palette.fill,
		},
		...(hasSpread(lowestLatency, highestLatency)
			? [
					{
						name: t('admin.pages.streamHealth.charts.latencyMin'),
						color: palette.min,
						data: lowestLatency,
						borderWidth: 1.5,
					},
					{
						name: t('admin.pages.streamHealth.charts.latencyMax'),
						color: palette.max,
						data: highestLatency,
						borderWidth: 1.5,
					},
				]
			: []),
	];

	const stateAlert = () => {
		if (state === 'offline') {
			return (
				<Alert
					type="info"
					showIcon
					message={t('admin.pages.streamHealth.states.offlineTitle')}
					description={t('admin.pages.streamHealth.states.offlineDesc')}
				/>
			);
		}
		if (state === 'waiting') {
			return (
				<Alert
					type="info"
					showIcon
					message={t('admin.pages.streamHealth.states.waitingTitle')}
					description={t('admin.pages.streamHealth.states.waitingDesc')}
					action={
						<Button size="small" icon={<EyeOutlined />} href="/?preview=1" target="_blank">
							{t('admin.layout.mainLayout.previewSite')}
						</Button>
					}
				/>
			);
		}
		if (state === 'no_reports') {
			return (
				<Alert
					type="warning"
					showIcon
					message={t('admin.pages.streamHealth.states.noReportsTitle')}
					description={t('admin.pages.streamHealth.states.noReportsDesc')}
				/>
			);
		}
		return null;
	};

	const renderChartOrEmpty = (
		hasPoints: boolean,
		chartProps: { dataCollections: ChartCollection[]; unit: string; suggestedMax?: number },
	) =>
		hasPoints ? (
			<Chart
				color={palette.median}
				unit={chartProps.unit}
				dataCollections={chartProps.dataCollections}
				minYValue={0}
				suggestedMax={chartProps.suggestedMax}
			/>
		) : (
			<Typography.Text type="secondary" style={{ display: 'block', padding: '48px 0', textAlign: 'center' }}>
				{t('admin.pages.streamHealth.awaitingSamples')}
			</Typography.Text>
		);

	return (
		<div className="stream-health-page">
			<div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: 12 }}>
				<AdminPageHeader
					title={t('admin.pages.streamHealth.title')}
					description={t('admin.pages.streamHealth.intro1')}
				/>
				<div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
					{current?.protocols?.map(proto => (
						<Tag key={proto} color="blue" style={{ margin: 0 }}>
							{proto.toUpperCase()}
						</Tag>
					))}
					{data?.updatedAt && (
						<Typography.Text type="secondary" style={{ fontSize: '0.8rem', fontVariantNumeric: 'tabular-nums' }}>
							{t('admin.pages.streamHealth.lastUpdated', {
								time: format(new Date(data.updatedAt), 'HH:mm:ss'),
							})}
						</Typography.Text>
					)}
				</div>
			</div>

			{data?.silentMode && (
				<Alert
					type="warning"
					showIcon
					style={{ marginBottom: 16 }}
					message={t('admin.pages.streamHealth.silentBannerTitle')}
					description={t('admin.pages.streamHealth.silentBannerDesc')}
					action={
						<Button size="small" icon={<EyeOutlined />} href="/?preview=1" target="_blank">
							{t('admin.layout.mainLayout.previewSite')}
						</Button>
					}
				/>
			)}

			{fetchError && (
				<Alert
					type="error"
					showIcon
					style={{ marginBottom: 16 }}
					message={t('admin.pages.streamHealth.fetchError')}
					action={
						<Button size="small" onClick={() => void getMetrics()}>
							{t('admin.pages.streamHealth.retry')}
						</Button>
					}
				/>
			)}

			{stateAlert() && <div style={{ marginBottom: 16 }}>{stateAlert()}</div>}

			<StreamHealthOverview showTroubleshootButton={false} />

			<Row gutter={[16, 16]} style={{ marginTop: 16, marginBottom: 16 }}>
				<Col xs={12} md={6}>
					<Card size="small">
						<Statistic
							title={t('admin.pages.streamHealth.stats.reportingViewers')}
							value={activeViewers > 0 || reportingViewers > 0 ? `${reportingViewers} / ${activeViewers}` : '—'}
							prefix={<TeamOutlined style={{ marginRight: 4 }} />}
						/>
					</Card>
				</Col>
				<Col xs={12} md={6}>
					<Card size="small">
						<Statistic
							title={t('admin.pages.streamHealth.stats.playerSpeed')}
							value={currentSpeed !== undefined ? formatBitrateLabel(currentSpeed) : '—'}
							prefix={<WifiOutlined style={{ marginRight: 4 }} />}
						/>
					</Card>
				</Col>
				<Col xs={12} md={6}>
					<Card size="small">
						<Statistic
							title={t('admin.pages.streamHealth.stats.playerLatency')}
							value={currentLatency !== undefined ? currentLatency.toFixed(2) : '—'}
							prefix={<ClockCircleOutlined style={{ marginRight: 4 }} />}
							suffix={currentLatency !== undefined ? t('admin.pages.streamHealth.unitSeconds') : undefined}
						/>
					</Card>
				</Col>
				<Col xs={12} md={6}>
					<Card size="small">
						<Statistic
							title={t('admin.pages.streamHealth.stats.recentErrors')}
							value={reportingViewers > 0 ? recentErrors : '—'}
							valueStyle={recentErrors > 0 ? { color: palette.error } : undefined}
							prefix={<WarningOutlined style={{ marginRight: 4 }} />}
						/>
					</Card>
				</Col>
			</Row>

			<Row gutter={[16, 16]}>
				<Col xs={24} xl={12}>
					<Card
						size="small"
						title={t('admin.pages.streamHealth.segmentSection.title')}
					>
						{speedError && (
							<Alert
								style={{ marginBottom: 10 }}
								message={t('admin.pages.streamHealth.slowDownloads')}
								description={speedError}
								type="error"
								showIcon
							/>
						)}
						{renderChartOrEmpty(medianDl.length > 0, {
							dataCollections: downloadChart,
							unit: t('admin.pages.streamHealth.unitSeconds'),
							suggestedMax: Math.max(segmentLength, 2),
						})}
						<Collapse
							ghost
							size="small"
							items={[
								{
									key: 'help-seg',
									label: t('admin.pages.streamHealth.howToRead'),
									children: (
										<>
											<Typography.Paragraph>{t('admin.pages.streamHealth.segmentSection.p1')}</Typography.Paragraph>
											<Typography.Paragraph style={{ marginBottom: 0 }}>
												{t('admin.pages.streamHealth.segmentSection.p2')}
											</Typography.Paragraph>
										</>
									),
								},
							]}
						/>
					</Card>
				</Col>

				<Col xs={24} xl={12}>
					<Card
						size="small"
						title={t('admin.pages.streamHealth.networkSection.title')}
					>
						{bitrateError && (
							<Alert
								style={{ marginBottom: 10 }}
								message={t('admin.pages.streamHealth.slowNetwork')}
								description={bitrateError}
								type="error"
								showIcon
							/>
						)}
						{renderChartOrEmpty(medianBitrate.length > 0, {
							dataCollections: bitrateChart,
							unit: 'kbps',
							suggestedMax: Math.max(...availableBitrates, 3000),
						})}
						<Collapse
							ghost
							size="small"
							items={[
								{
									key: 'help-net',
									label: t('admin.pages.streamHealth.howToRead'),
									children: (
										<>
											<Typography.Paragraph>{t('admin.pages.streamHealth.networkSection.p1')}</Typography.Paragraph>
											<Typography.Paragraph style={{ marginBottom: 0 }}>
												{t('admin.pages.streamHealth.networkSection.p2')}
											</Typography.Paragraph>
										</>
									),
								},
							]}
						/>
					</Card>
				</Col>

				<Col xs={24} xl={12}>
					<Card
						size="small"
						title={t('admin.pages.streamHealth.errorsSection.title')}
					>
						{renderChartOrEmpty(errors.length > 0, {
							dataCollections: errorChart,
							unit: '#',
							suggestedMax: 4,
						})}
						<Collapse
							ghost
							size="small"
							items={[
								{
									key: 'help-err',
									label: t('admin.pages.streamHealth.howToRead'),
									children: (
										<>
											<Typography.Paragraph>{t('admin.pages.streamHealth.errorsSection.p1')}</Typography.Paragraph>
											<Typography.Paragraph style={{ marginBottom: 0 }}>
												{t('admin.pages.streamHealth.errorsSection.p2')}
											</Typography.Paragraph>
										</>
									),
								},
							]}
						/>
					</Card>
				</Col>

				<Col xs={24} xl={12}>
					<Card
						size="small"
						title={t('admin.pages.streamHealth.latencySection.title')}
					>
						{renderChartOrEmpty(medianLatency.length > 0, {
							dataCollections: latencyChart,
							unit: t('admin.pages.streamHealth.unitSeconds'),
							suggestedMax: 4,
						})}
						<Collapse
							ghost
							size="small"
							items={[
								{
									key: 'help-lat',
									label: t('admin.pages.streamHealth.howToRead'),
									children: (
										<Typography.Paragraph style={{ marginBottom: 0 }}>
											{t('admin.pages.streamHealth.latencySection.description')}
										</Typography.Paragraph>
									),
								},
							]}
						/>
					</Card>
				</Col>
			</Row>
		</div>
	);
};

StreamHealth.getLayout = function getLayout(page: ReactElement) {
	return <AdminLayout page={page} />;
};

export default StreamHealth;
