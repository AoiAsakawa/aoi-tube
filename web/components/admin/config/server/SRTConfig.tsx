import React, { useState, useContext, useEffect } from 'react';
import { Typography, Switch, Space, Alert, Row, Col, Button, Input, Tag } from 'antd';
import { useTranslation } from 'react-i18next';
import { LockOutlined, UnlockOutlined, CopyOutlined, KeyOutlined } from '@ant-design/icons';
import { TextFieldWithSubmit } from '../../TextFieldWithSubmit';
import { TEXTFIELD_TYPE_NUMBER, TEXTFIELD_TYPE_TEXT } from '../../TextField';
import { ServerStatusContext } from '../../../../utils/server-status-context';
import { AlertMessageContext } from '../../../../utils/alert-message-context';
import { UpdateArgs } from '../../../../types/config-section';
import { postConfigUpdateToAPI } from '../../../../utils/config-constants';

const { Paragraph, Title, Text } = Typography;

interface SRTFormState {
	enabled: boolean;
	port: number;
	streamId: string;
	latencyMs: number;
	passphraseConfigured: boolean;
}

function generateRandomPassphrase(length = 32): string {
	const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
	const bytes = new Uint8Array(length);
	window.crypto.getRandomValues(bytes);
	return Array.from(bytes, b => alphabet[b % alphabet.length]).join('');
}

export default function SRTConfigComponent() {
	const { t } = useTranslation();
	const [formDataValues, setFormDataValues] = useState<SRTFormState | null>(null);
	const [saving, setSaving] = useState(false);
	const [passphraseInput, setPassphraseInput] = useState('');
	const [savingPass, setSavingPass] = useState(false);
	const [copied, setCopied] = useState(false);
	const serverStatusData = useContext(ServerStatusContext);
	const { setMessage } = useContext(AlertMessageContext);

	const { serverConfig } = serverStatusData || {};
	const { srt } = serverConfig || {};

	useEffect(() => {
		setFormDataValues({
			enabled: srt?.enabled || false,
			port: srt?.port || 9000,
			streamId: srt?.streamId || 'live',
			latencyMs: srt?.latencyMs || 400,
			passphraseConfigured: srt?.passphraseConfigured || false,
		});
	}, [srt]);

	if (!formDataValues) {
		return null;
	}

	const rawHost =
		typeof window !== 'undefined' && window.location?.hostname
			? window.location.hostname
			: 'your-server.com';
	// When admin is served via Cloudflare Access (admin.<domain>) or viewers via
	// live.<domain>, point OBS at the DNS-only ingest host (stream.<domain>).
	const host = rawHost.replace(/^(admin|live)\./, 'stream.');
	const latencyUs = Math.max(120, formDataValues.latencyMs || 400) * 1000;
	const passPreview = passphraseInput || '<PASSPHRASE>';
	const obsUrl = `srt://${host}:${formDataValues.port}?mode=caller&latency=${latencyUs}&pbkeylen=32&passphrase=${encodeURIComponent(passPreview)}&streamid=${encodeURIComponent(formDataValues.streamId)}`;

	const showRestartMessage = () => {
		setMessage(t('admin.sections.srt.restartRequired'));
	};

	const handleFieldChange = ({ fieldName, value }: UpdateArgs) => {
		setFormDataValues(prev => (prev ? { ...prev, [fieldName]: value } : prev));
	};

	const handleEnabledChange = async (enabled: boolean) => {
		setSaving(true);
		try {
			await postConfigUpdateToAPI({
				apiPath: '/srt/enabled',
				data: { value: enabled },
			});
			setFormDataValues(prev => (prev ? { ...prev, enabled } : prev));
			showRestartMessage();
		} catch {
			setMessage(t('admin.sections.srt.enableSaveError'));
		}
		setSaving(false);
	};

	const handleSavePassphrase = async () => {
		if (passphraseInput.length < 10 || passphraseInput.length > 79) {
			setMessage(t('admin.sections.srt.passphraseLengthError'));
			return;
		}
		setSavingPass(true);
		try {
			await postConfigUpdateToAPI({
				apiPath: '/srt/passphrase',
				data: { value: passphraseInput },
			});
			setFormDataValues(prev => (prev ? { ...prev, passphraseConfigured: true } : prev));
			showRestartMessage();
		} catch {
			setMessage(t('admin.sections.srt.passphraseSaveError'));
		}
		setSavingPass(false);
	};

	const handleCopyUrl = async () => {
		try {
			await navigator.clipboard.writeText(obsUrl);
			setCopied(true);
			setTimeout(() => setCopied(false), 2000);
		} catch {
			// Ignore clipboard failures in restricted contexts.
		}
	};

	return (
		<div className="srt-config-container" style={{ marginTop: '32px' }}>
			<Title level={4}>
				<Space>
					<LockOutlined />
					{t('admin.sections.srt.title')}
				</Space>
			</Title>

			<Alert
				message={t('admin.sections.srt.aboutTitle')}
				description={
					<div>
						<Paragraph style={{ marginBottom: 8 }}>
							{t('admin.sections.srt.aboutDescription')}
						</Paragraph>
						<Paragraph style={{ marginBottom: 0 }}>
							<Text strong>{t('admin.sections.srt.obsUrlLabel')}</Text>{' '}
							<Text code copyable={false}>
								{obsUrl}
							</Text>{' '}
							<Button size="small" icon={<CopyOutlined />} onClick={handleCopyUrl}>
								{copied ? t('admin.sections.srt.copied') : t('admin.sections.srt.copy')}
							</Button>
						</Paragraph>
					</div>
				}
				type="info"
				showIcon
				style={{ marginBottom: '20px' }}
			/>

			<Row gutter={16} style={{ marginBottom: '20px' }}>
				<Col span={24}>
					<div style={{ display: 'flex', alignItems: 'center', gap: '12px', flexWrap: 'wrap' }}>
						<Switch
							checked={formDataValues.enabled}
							onChange={handleEnabledChange}
							loading={saving}
							checkedChildren={<LockOutlined />}
							unCheckedChildren={<UnlockOutlined />}
						/>
						<Text strong>{t('admin.sections.srt.enableLabel')}</Text>
						{formDataValues.passphraseConfigured ? (
							<Tag color="green">{t('admin.sections.srt.passphraseSet')}</Tag>
						) : (
							<Tag color="orange">{t('admin.sections.srt.passphraseUnset')}</Tag>
						)}
					</div>
					{formDataValues.enabled && !formDataValues.passphraseConfigured && (
						<Alert
							message={t('admin.sections.srt.passphraseWarning')}
							type="warning"
							style={{ marginTop: '12px' }}
						/>
					)}
				</Col>
			</Row>

			<div
				style={{
					opacity: formDataValues.enabled ? 1 : 0.55,
					pointerEvents: formDataValues.enabled ? 'auto' : 'none',
				}}
			>
				<TextFieldWithSubmit
					fieldName="port"
					label={t('admin.sections.srt.portLabel')}
					tip={t('admin.sections.srt.portTip')}
					apiPath="/srt/port"
					value={formDataValues.port}
					initialValue={String(srt?.port || 9000)}
					type={TEXTFIELD_TYPE_NUMBER}
					onChange={handleFieldChange}
					onSubmit={showRestartMessage}
				/>

				<TextFieldWithSubmit
					fieldName="latencyMs"
					label={t('admin.sections.srt.latencyLabel')}
					tip={t('admin.sections.srt.latencyTip')}
					apiPath="/srt/latency"
					value={formDataValues.latencyMs}
					initialValue={String(srt?.latencyMs || 400)}
					type={TEXTFIELD_TYPE_NUMBER}
					onChange={handleFieldChange}
					onSubmit={showRestartMessage}
				/>

				<TextFieldWithSubmit
					fieldName="streamId"
					label={t('admin.sections.srt.streamIdLabel')}
					tip={t('admin.sections.srt.streamIdTip')}
					apiPath="/srt/streamid"
					value={formDataValues.streamId}
					initialValue={srt?.streamId || 'live'}
					type={TEXTFIELD_TYPE_TEXT}
					onChange={handleFieldChange}
					onSubmit={showRestartMessage}
				/>

				<div style={{ marginTop: '16px', marginBottom: '8px' }}>
					<Text strong>{t('admin.sections.srt.passphraseLabel')}</Text>
					<div style={{ color: 'var(--color-panel-text-muted)', fontSize: 12, marginBottom: 8 }}>
						{t('admin.sections.srt.passphraseTip')}
					</div>
					<Space wrap>
						<Input.Password
							value={passphraseInput}
							onChange={e => setPassphraseInput(e.target.value)}
							placeholder={
								formDataValues.passphraseConfigured ? '****************' : '10-79 ASCII chars'
							}
							style={{ minWidth: 280 }}
						/>
						<Button
							icon={<KeyOutlined />}
							onClick={() => setPassphraseInput(generateRandomPassphrase(32))}
						>
							{t('admin.sections.srt.generate')}
						</Button>
						<Button type="primary" loading={savingPass} onClick={handleSavePassphrase}>
							{t('admin.sections.srt.savePassphrase')}
						</Button>
					</Space>
				</div>
			</div>
		</div>
	);
}
