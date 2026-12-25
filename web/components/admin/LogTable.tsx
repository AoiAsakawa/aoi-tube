import React, { FC } from 'react';
import { Table, Tag, Typography } from 'antd';
import { useTranslation } from 'react-i18next';
import Linkify from '../common/Linkify/Linkify';
import type { SortOrder } from 'antd/es/table/interface';

const { Title } = Typography;

function renderMessage(text) {
	return <Linkify>{text}</Linkify>;
}

export type LogTableProps = {
	logs: object[];
	pageSize: number;
};

export const LogTable: FC<LogTableProps> = ({ logs, pageSize }) => {
	const { t, i18n } = useTranslation();
	if (!logs?.length) {
		return null;
	}

	const levelLabels: Record<string, string> = {
		info: t('admin.layout.logTable.levelInfo'),
		warning: t('admin.layout.logTable.levelWarning'),
		error: t('admin.layout.logTable.levelError'),
	};

	const dateFormatter = new Intl.DateTimeFormat(i18n.language, {
		dateStyle: 'short',
		timeStyle: 'medium',
	});

	const renderColumnLevel = (text, entry) => {
		let color = 'default';
		if (entry.level === 'warning') {
			color = 'orange';
		} else if (entry.level === 'error') {
			color = 'red';
		}

		const label = levelLabels?.[entry.level] ?? text;
		return (
			<Tag color={color} style={{ marginInlineEnd: 0, whiteSpace: 'nowrap' }}>
				{label}
			</Tag>
		);
	};

	const columns = [
		{
			title: t('admin.layout.logTable.colLevel'),
			dataIndex: 'level',
			key: 'level',
			width: 96,
			filters: [
				{ text: t('admin.layout.logTable.levelInfo'), value: 'info' },
				{ text: t('admin.layout.logTable.levelWarning'), value: 'warning' },
				{ text: t('admin.layout.logTable.levelError'), value: 'error' },
			],
			onFilter: (level, row) => row.level.indexOf(level) === 0,
			render: renderColumnLevel,
		},
		{
			title: t('admin.layout.logTable.colTime'),
			dataIndex: 'time',
			key: 'time',
			width: 180,
			render: timestamp => {
				const d = new Date(timestamp);
				const text = Number.isNaN(d.getTime()) ? String(timestamp) : dateFormatter.format(d);
				return <span style={{ fontVariantNumeric: 'tabular-nums', whiteSpace: 'nowrap' }}>{text}</span>;
			},
			sorter: (a, b) => new Date(a.time).getTime() - new Date(b.time).getTime(),
			sortDirections: ['descend', 'ascend'] as SortOrder[],
			defaultSortOrder: 'descend' as SortOrder,
		},
		{
			title: t('admin.layout.logTable.colMessage'),
			dataIndex: 'message',
			key: 'message',
			onCell: () => ({ style: { overflowWrap: 'anywhere' as const } }),
			render: renderMessage,
		},
	];

	return (
		<div className="logs-section">
			<Title level={3} style={{ marginTop: 0 }}>
				{t('admin.layout.logTable.title')}
			</Title>
			<Table
				size="middle"
				dataSource={logs}
				columns={columns}
				rowKey={row => row.time}
				scroll={{ x: 720 }}
				pagination={{ pageSize: pageSize || 20, hideOnSinglePage: true }}
			/>
		</div>
	);
};
