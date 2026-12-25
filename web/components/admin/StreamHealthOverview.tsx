import { Alert, Button, Card, Col, Row, Statistic, theme, Typography } from 'antd';
import dynamic from '@components/compat/dynamic';
import Link from '@components/compat/Link';
import React, { FC, useContext } from 'react';
import { useTranslation } from 'react-i18next';
import { ServerStatusContext } from '../../utils/server-status-context';

const CheckCircleOutlined = dynamic(() => import('@ant-design/icons/CheckCircleOutlined'), {
	ssr: false,
});

const ExclamationCircleOutlined = dynamic(
	() => import('@ant-design/icons/ExclamationCircleOutlined'),
	{
		ssr: false,
	},
);

export type StreamHealthOverviewProps = {
	showTroubleshootButton?: Boolean;
};

export const StreamHealthOverview: FC<StreamHealthOverviewProps> = ({
	showTroubleshootButton = true,
}) => {
	const { t } = useTranslation();
	const serverStatusData = useContext(ServerStatusContext);
	const { token } = theme.useToken();
	const { health } = serverStatusData;
	if (!health) {
		return null;
	}

	const { healthy, healthPercentage, message, representation } = health;
	let color = token.colorSuccess;
	let alertType: 'success' | 'info' | 'warning' | 'error' = 'info';
	if (healthPercentage < 30) {
		color = token.colorError;
		alertType = 'error';
	} else if (healthPercentage < 80) {
		color = token.colorWarning;
		alertType = 'warning';
	}

	return (
		<div style={{ marginTop: 12 }}>
			<Card type="inner" size="small">
				<Row gutter={[16, 12]} align="middle">
					<Col xs={12} sm={12}>
						<Statistic
							title={t('admin.pages.streamHealth.overview.healthyTitle')}
							value={
								healthy
									? t('admin.pages.streamHealth.overview.yes')
									: t('admin.pages.streamHealth.overview.no')
							}
							valueStyle={{ color }}
							prefix={healthy ? <CheckCircleOutlined /> : <ExclamationCircleOutlined />}
						/>
					</Col>
					<Col xs={12} sm={12}>
						<Statistic
							title={t('admin.pages.streamHealth.overview.scoreTitle')}
							value={healthPercentage}
							valueStyle={{ color }}
							suffix="%"
						/>
					</Col>
				</Row>
				{representation > 0 && representation < 100 && (
					<Typography.Text
						type="secondary"
						style={{ display: 'block', marginTop: 8, fontSize: '0.78rem' }}
					>
						{t('admin.pages.streamHealth.overview.representation', { percent: representation })}
					</Typography.Text>
				)}
				{message && (
					<Alert
						style={{ marginTop: 10 }}
						message={message}
						type={alertType}
						showIcon
						action={
							showTroubleshootButton && (
								<Link href="/admin/stream-health">
									<Button size="small" type="text">
										{t('admin.pages.streamHealth.overview.troubleshoot')}
									</Button>
								</Link>
							)
						}
					/>
				)}
			</Card>
		</div>
	);
};
