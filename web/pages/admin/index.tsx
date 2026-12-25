import React, { useState, useEffect, useContext, ReactElement } from 'react';
import { Alert, Skeleton, Card, Statistic, Row, Col } from 'antd';
import { useTranslation } from 'react-i18next';
import { formatDistanceToNow, formatRelative } from 'date-fns';
import dynamic from '@components/compat/dynamic';
import { getDateFnsLocale } from '../../utils/dateFnsLocale';
import { ServerStatusContext } from '../../utils/server-status-context';
import { LogTable } from '../../components/admin/LogTable';
import { Offline } from '../../components/admin/Offline';
import { StreamHealthOverview } from '../../components/admin/StreamHealthOverview';

import { LOGS_WARN, fetchData, FETCH_INTERVAL } from '../../utils/apis';
import { formatIPAddress, isEmptyObject } from '../../utils/format';

import { AdminLayout } from '../../components/layouts/AdminLayout';

const UserOutlined = dynamic(() => import('@ant-design/icons/UserOutlined'), {
	ssr: false,
});

const ClockCircleOutlined = dynamic(() => import('@ant-design/icons/ClockCircleOutlined'), {
	ssr: false,
});

export default function Home() {
	const { t, i18n } = useTranslation();
	const dateLocale = getDateFnsLocale(i18n.language);
	const serverStatusData = useContext(ServerStatusContext);
	const { broadcaster, serverConfig: configData } = serverStatusData || {};
	const { remoteAddr, streamDetails } = broadcaster || {};

	const encoder = streamDetails?.encoder || 'Unknown encoder';

	const [logsData, setLogs] = useState([]);
	const getLogs = async () => {
		try {
			const result = await fetchData(LOGS_WARN);
			setLogs(result);
		} catch (_error) {
			// Ignore log-fetch failures on the dashboard.
		}
	};

	useEffect(() => {
		getLogs();
		const intervalId = setInterval(getLogs, FETCH_INTERVAL);
		return () => {
			clearInterval(intervalId);
		};
	}, []);

	if (isEmptyObject(configData) || isEmptyObject(serverStatusData)) {
		return (
			<>
				<Skeleton active />
				<Skeleton active />
				<Skeleton active />
			</>
		);
	}

	if (!broadcaster) {
		return <Offline logs={logsData} config={configData} />;
	}

	const outputSettings = serverStatusData?.currentBroadcast?.outputSettings || [];
	const { viewerCount, sessionPeakViewerCount, encoder: encoderLoad } = serverStatusData;
	const formatFPS = (fps?: number): string => {
		if (!fps || !Number.isFinite(fps)) {
			return '—';
		}
		return Number.isInteger(fps) ? `${fps} fps` : `${Number(fps.toFixed(2))} fps`;
	};
	const formatBitrate = (kbps?: number, passthrough?: boolean): string => {
		if (!kbps || !Number.isFinite(kbps) || kbps <= 0) {
			return passthrough ? 'ソースと同じ' : '計測中…';
		}
		return kbps >= 1000 ? `${(kbps / 1000).toFixed(1)} Mbps` : `${kbps} kbps`;
	};

	const streamAudioDetailString = `${streamDetails.audioCodec || 'Unknown'}, ${
		streamDetails.audioBitrate ? `${streamDetails.audioBitrate} kbps` : '—'
	}`;
	const inboundVideoSummary = `${streamDetails.videoCodec || 'Unknown'} · ${formatBitrate(
		streamDetails.videoBitrate,
	)} · ${formatFPS(streamDetails.framerate)} · ${streamDetails.width} × ${streamDetails.height}`;

	const broadcastDate = new Date(broadcaster.time);

	return (
		<div className="home-container">
			<div className="sections-container">
				<div className="online-status-section">
					<Card size="small" className="online-details-card">
						<Row gutter={[16, 16]} align="middle">
							<Col xs={24} sm={24} md={8}>
								<Statistic
									title={t('admin.pages.home.streamStarted', {
										relative: formatRelative(broadcastDate, Date.now(), { locale: dateLocale }),
									})}
									value={formatDistanceToNow(broadcastDate, { locale: dateLocale })}
									prefix={<ClockCircleOutlined />}
								/>
							</Col>
							<Col xs={12} sm={12} md={8}>
								<Statistic
									title={t('admin.pages.home.viewers')}
									value={viewerCount}
									prefix={<UserOutlined />}
								/>
							</Col>
							<Col xs={12} sm={12} md={8}>
								<Statistic
									title={t('admin.pages.home.peakViewers')}
									value={sessionPeakViewerCount}
									prefix={<UserOutlined />}
								/>
							</Col>
						</Row>
						{encoderLoad?.fallingBehind && (
							<Alert
								type="warning"
								showIcon
								style={{ marginTop: 16 }}
								title={t('admin.pages.home.encoderBehindTitle', {
									percent: Math.round(encoderLoad.speed * 100),
								})}
								description={t('admin.pages.home.encoderBehindDescription')}
							/>
						)}
						<StreamHealthOverview />
					</Card>
				</div>

				<Row gutter={[16, 16]} className="section stream-details-section">
					<Col xs={24} lg={12}>
						<Card
							size="small"
							title={t('admin.pages.home.outboundDetails')}
							className="outbound-details"
							style={{ height: '100%' }}
						>
							{outputSettings.map((setting, idx) => {
								const { audioPassthrough, videoPassthrough, audioBitrate, videoBitrate, framerate } =
									setting;
								const audioSetting = audioPassthrough
									? `${streamDetails.audioCodec || 'Unknown'}, ${
											streamDetails.audioBitrate ? `${streamDetails.audioBitrate} kbps` : '—'
										}`
									: `${audioBitrate || '—'} kbps`;
								const videoSetting = videoPassthrough
									? `${formatBitrate(streamDetails.videoBitrate, true)}, ${formatFPS(
											streamDetails.framerate,
										)} · ${streamDetails.width} × ${streamDetails.height}`
									: `${formatBitrate(videoBitrate)}, ${formatFPS(framerate)}`;
								return (
									<React.Fragment key={`setting-${videoBitrate}-${audioBitrate}-${idx}`}>
										{idx > 0 && <hr className="stream-kv-divider" />}
										<dl className="stream-kv-list">
											<dt>{t('admin.pages.home.outboundVideoStream')}</dt>
											<dd>{videoSetting}</dd>
											<dt>{t('admin.pages.home.outboundAudioStream')}</dt>
											<dd>{audioSetting}</dd>
										</dl>
									</React.Fragment>
								);
							})}
						</Card>
					</Col>
					<Col xs={24} lg={12}>
						<Card size="small" title={t('admin.pages.home.inboundDetails')} style={{ height: '100%' }}>
							<dl className="stream-kv-list">
								<dt>{t('admin.pages.home.input')}</dt>
								<dd>
									{encoder} {formatIPAddress(remoteAddr)}
								</dd>
								<dt>{t('admin.pages.home.inboundVideoStream')}</dt>
								<dd>{inboundVideoSummary}</dd>
								<dt>{t('admin.pages.home.inboundAudioStream')}</dt>
								<dd>{streamAudioDetailString}</dd>
							</dl>
						</Card>
					</Col>
				</Row>
			</div>
			<LogTable logs={logsData} pageSize={5} />
		</div>
	);
}

Home.getLayout = function getLayout(page: ReactElement) {
	return <AdminLayout page={page} />;
};
