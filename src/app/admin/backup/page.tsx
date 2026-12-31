'use client';

import React, { useCallback, useEffect, useState } from 'react';
import {
    Alert,
    Badge,
    Button,
    Card,
    Col,
    Form,
    Input,
    InputNumber,
    Popconfirm,
    Radio,
    Result,
    Row,
    Select,
    Space,
    Statistic,
    Switch,
    Table,
    Tabs,
    Tag,
    Tooltip,
    Typography,
    message,
} from 'antd';
import type { ColumnsType } from 'antd/es/table';
import {
    ApiOutlined,
    CheckCircleOutlined,
    ClockCircleOutlined,
    CloseCircleOutlined,
    CloudServerOutlined,
    CloudUploadOutlined,
    DatabaseOutlined,
    DeleteOutlined,
    DownloadOutlined,
    FolderOpenOutlined,
    HistoryOutlined,
    PlayCircleOutlined,
    ReloadOutlined,
    SaveOutlined,
    SendOutlined,
    SettingOutlined,
    WarningOutlined,
} from '@ant-design/icons';
import dayjs from 'dayjs';
import { useAuth } from '@/contexts/AuthContext';
import { getBasePath } from '@/utils/config';

const { Title, Text } = Typography;

type BackupScheduleMode = 'FIXED_HOURS' | 'EVERY_N_HOURS';
type BackupUploadsMode = 'ALWAYS' | 'AT_HOUR' | 'OFF';

interface BackupConfigPublic {
    enabled: boolean;
    scheduleMode: BackupScheduleMode;
    fixedHours: string[];
    everyNHours: number;
    everyMinute: number;
    uploadsMode: BackupUploadsMode;
    uploadsAtHour: string;
    localBaseDir: string;
    localSubFolder: string;
    localRetentionDays: number;
    lanEnabled: boolean;
    lanHost: string;
    lanShareName: string;
    lanSubPath: string;
    lanDomain: string;
    lanUsername: string;
    hasLanPassword: boolean;
    lanRetentionDays: number;
    notifyTelegramOnError: boolean;
    telegramChatId: string;
    resolvedLocalRoot: string;
}

interface BackupLogRow {
    id: string;
    triggerType: string;
    scope: string;
    status: string;
    backupFolder: string;
    localPath: string | null;
    dbFileName: string | null;
    dbSizeBytes: number | null;
    uploadsFileName: string | null;
    uploadsSizeBytes: number | null;
    totalSizeBytes: number | null;
    lanCopied: boolean;
    lanPath: string | null;
    lanError: string | null;
    errorMessage: string | null;
    durationMs: number | null;
    scheduleSlotKey: string | null;
    triggeredBy: string | null;
    startedAt: string;
    finishedAt: string | null;
    dbFileExists: boolean;
    uploadsFileExists: boolean;
}

const HOUR_PRESET_OPTIONS = [
    '00:00', '02:00', '04:00', '06:00', '08:00', '10:00',
    '12:00', '14:00', '16:00', '18:00', '20:00', '22:00', '23:00',
].map((h) => ({ value: h, label: h }));

function formatBytes(bytes?: number | null): string {
    if (!bytes || bytes <= 0) return '0 B';
    const units = ['B', 'KB', 'MB', 'GB', 'TB'];
    let val = bytes;
    let idx = 0;
    while (val >= 1024 && idx < units.length - 1) {
        val /= 1024;
        idx++;
    }
    return `${val.toFixed(idx === 0 ? 0 : 2)} ${units[idx]}`;
}

export default function AdminBackupPage() {
    const { user } = useAuth();
    const isAdmin = user?.role === 'ADMIN';

    const [activeTab, setActiveTab] = useState<string>('logs');
    const [loadingData, setLoadingData] = useState<boolean>(false);
    const [savingConfig, setSavingConfig] = useState<boolean>(false);
    const [runningBackup, setRunningBackup] = useState<boolean>(false);
    const [testingLan, setTestingLan] = useState<boolean>(false);
    const [retryingId, setRetryingId] = useState<string | null>(null);

    const [config, setConfig] = useState<BackupConfigPublic | null>(null);
    const [logs, setLogs] = useState<BackupLogRow[]>([]);
    const [serverBusy, setServerBusy] = useState<boolean>(false);
    const [lanPasswordInput, setLanPasswordInput] = useState<string>('');
    const [clearLanPassword, setClearLanPassword] = useState<boolean>(false);
    const [lanTestResult, setLanTestResult] = useState<{ ok: boolean; message: string } | null>(null);

    const fetchAll = useCallback(async () => {
        if (!isAdmin) return;
        setLoadingData(true);
        try {
            const [cfgRes, logsRes] = await Promise.all([
                fetch(`${getBasePath()}/api/admin/backup/config`),
                fetch(`${getBasePath()}/api/admin/backup/logs`),
            ]);
            if (cfgRes.ok) {
                const cfgData = await cfgRes.json();
                setConfig(cfgData.config);
            }
            if (logsRes.ok) {
                const logsData = await logsRes.json();
                setLogs(logsData.logs || []);
                setServerBusy(Boolean(logsData.isRunning));
            }
        } catch {
            message.error('Không thể tải dữ liệu cấu hình & lịch sử backup');
        } finally {
            setLoadingData(false);
        }
    }, [isAdmin]);

    useEffect(() => {
        if (isAdmin) {
            fetchAll();
        }
    }, [isAdmin, fetchAll]);

    const handleSaveConfig = async () => {
        if (!config) return;
        setSavingConfig(true);
        try {
            const payload = {
                enabled: config.enabled,
                scheduleMode: config.scheduleMode,
                fixedHours: config.fixedHours,
                everyNHours: config.everyNHours,
                everyMinute: config.everyMinute,
                uploadsMode: config.uploadsMode,
                uploadsAtHour: config.uploadsAtHour,
                localBaseDir: config.localBaseDir,
                localSubFolder: config.localSubFolder,
                localRetentionDays: config.localRetentionDays,
                lanEnabled: config.lanEnabled,
                lanHost: config.lanHost,
                lanShareName: config.lanShareName,
                lanSubPath: config.lanSubPath,
                lanDomain: config.lanDomain,
                lanUsername: config.lanUsername,
                ...(clearLanPassword
                    ? { clearLanPassword: true }
                    : lanPasswordInput
                      ? { lanPassword: lanPasswordInput }
                      : {}),
                lanRetentionDays: config.lanRetentionDays,
                notifyTelegramOnError: config.notifyTelegramOnError,
                telegramChatId: config.telegramChatId,
            };

            const res = await fetch(`${getBasePath()}/api/admin/backup/config`, {
                method: 'PUT',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(payload),
            });
            const data = await res.json();
            if (!res.ok) {
                throw new Error(data.error || 'Lưu cấu hình thất bại');
            }
            setConfig(data.config);
            setLanPasswordInput('');
            setClearLanPassword(false);
            message.success('Đã lưu cấu hình Backup & Đồng bộ LAN');
        } catch (err: unknown) {
            message.error(err instanceof Error ? err.message : 'Lỗi lưu cấu hình');
        } finally {
            setSavingConfig(false);
        }
    };

    const handleTestLan = async () => {
        if (!config) return;
        setTestingLan(true);
        setLanTestResult(null);
        try {
            const res = await fetch(`${getBasePath()}/api/admin/backup/test-lan`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    lanHost: config.lanHost,
                    lanShareName: config.lanShareName,
                    lanSubPath: config.lanSubPath,
                    lanDomain: config.lanDomain,
                    lanUsername: config.lanUsername,
                    lanPassword: lanPasswordInput || undefined,
                    useSavedPassword: !lanPasswordInput && !clearLanPassword && config.hasLanPassword,
                }),
            });
            const data = await res.json();
            setLanTestResult({ ok: Boolean(data.ok), message: data.message || 'Không rõ kết quả' });
            if (data.ok) {
                message.success(data.message);
            } else {
                message.error(data.message);
            }
        } catch (err: unknown) {
            const msg = err instanceof Error ? err.message : 'Lỗi kiểm tra kết nối LAN';
            setLanTestResult({ ok: false, message: msg });
            message.error(msg);
        } finally {
            setTestingLan(false);
        }
    };

    const handleRunManualBackup = async (includeUploads: boolean) => {
        setRunningBackup(true);
        try {
            const res = await fetch(`${getBasePath()}/api/admin/backup/run`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ mode: 'BACKUP', includeUploads }),
            });
            const data = await res.json();
            if (!res.ok) {
                throw new Error(data.error || 'Chạy backup thất bại');
            }
            const status = data.log?.status;
            if (status === 'PARTIAL_LAN_FAILED') {
                message.warning('Đã backup trên máy chủ, nhưng copy sang máy LAN bị lỗi. Xem chi tiết trong bảng!');
            } else {
                message.success('Backup hoàn tất thành công!');
            }
            await fetchAll();
        } catch (err: unknown) {
            message.error(err instanceof Error ? err.message : 'Backup thất bại');
            await fetchAll();
        } finally {
            setRunningBackup(false);
        }
    };

    const handleRetryLan = async (logId: string) => {
        setRetryingId(logId);
        try {
            const res = await fetch(`${getBasePath()}/api/admin/backup/run`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ mode: 'RETRY_LAN', logId }),
            });
            const data = await res.json();
            if (!res.ok) {
                throw new Error(data.error || 'Copy lại sang LAN thất bại');
            }
            message.success('Đã copy bản backup sang máy LAN thành công!');
            await fetchAll();
        } catch (err: unknown) {
            message.error(err instanceof Error ? err.message : 'Copy sang LAN thất bại');
            await fetchAll();
        } finally {
            setRetryingId(null);
        }
    };

    const handleDeleteLog = async (id: string) => {
        try {
            const res = await fetch(`${getBasePath()}/api/admin/backup/${id}`, {
                method: 'DELETE',
            });
            const data = await res.json();
            if (!res.ok) {
                throw new Error(data.error || 'Không thể xóa bản sao lưu');
            }
            message.success('Đã xóa bản sao lưu');
            await fetchAll();
        } catch (err: unknown) {
            message.error(err instanceof Error ? err.message : 'Xóa thất bại');
        }
    };

    if (!isAdmin) {
        return (
            <Result
                status="403"
                title="Không có quyền truy cập"
                subTitle="Chỉ tài khoản Quản trị viên (ADMIN) mới được phép cấu hình và vận hành Backup hệ thống."
            />
        );
    }

    const latestLog = logs[0] || null;
    const lanSuccessCount = logs.filter((l) => l.lanCopied).length;

    const columns: ColumnsType<BackupLogRow> = [
        {
            title: 'Thời gian',
            dataIndex: 'startedAt',
            key: 'startedAt',
            width: 175,
            render: (val: string, row) => (
                <div className="text-xs">
                    <div className="font-semibold text-slate-800">
                        {dayjs(val).format('DD/MM/YYYY HH:mm:ss')}
                    </div>
                    <div className="text-slate-500 font-mono">{row.backupFolder}</div>
                </div>
            ),
        },
        {
            title: 'Loại / Phạm vi',
            key: 'type',
            width: 165,
            render: (_v, row) => (
                <Space orientation="vertical" size={2}>
                    <Tag color={row.triggerType === 'SCHEDULED' ? 'blue' : 'cyan'} className="m-0">
                        {row.triggerType === 'SCHEDULED' ? 'Tự động theo lịch' : 'Chạy thủ công'}
                    </Tag>
                    <Tag color={row.scope === 'FULL' ? 'purple' : 'default'} className="m-0">
                        {row.scope === 'FULL' ? 'DB + Uploads + .env' : 'Chỉ Database'}
                    </Tag>
                </Space>
            ),
        },
        {
            title: 'Trạng thái',
            dataIndex: 'status',
            key: 'status',
            width: 210,
            render: (st: string, row) => (
                <div className="space-y-1">
                    {st === 'SUCCESS' && (
                        <Tag icon={<CheckCircleOutlined />} color="success" className="m-0">
                            Thành công
                        </Tag>
                    )}
                    {st === 'PARTIAL_LAN_FAILED' && (
                        <Tag icon={<WarningOutlined />} color="warning" className="m-0">
                            OK Server / Lỗi LAN
                        </Tag>
                    )}
                    {st === 'FAILED' && (
                        <Tag icon={<CloseCircleOutlined />} color="error" className="m-0">
                            Thất bại
                        </Tag>
                    )}
                    {st === 'RUNNING' && (
                        <Tag icon={<ClockCircleOutlined />} color="processing" className="m-0">
                            Đang chạy...
                        </Tag>
                    )}
                    {(row.errorMessage || row.lanError) && (
                        <div className="text-[11px] text-red-600 line-clamp-2" title={row.errorMessage || row.lanError || ''}>
                            {row.errorMessage || row.lanError}
                        </div>
                    )}
                </div>
            ),
        },
        {
            title: 'Dung lượng',
            key: 'size',
            width: 165,
            render: (_v, row) => (
                <div className="text-xs space-y-0.5">
                    <div>DB: <b>{formatBytes(row.dbSizeBytes)}</b></div>
                    {row.uploadsFileName && (
                        <div>Uploads: <b>{formatBytes(row.uploadsSizeBytes)}</b></div>
                    )}
                    {row.durationMs !== null && (
                        <div className="text-slate-400">Thời gian: {(row.durationMs / 1000).toFixed(1)}s</div>
                    )}
                </div>
            ),
        },
        {
            title: 'Đồng bộ Windows LAN',
            key: 'lan',
            width: 230,
            render: (_v, row) => (
                <div className="text-xs">
                    {row.lanCopied ? (
                        <div>
                            <Tag color="green" className="m-0 mb-1">Đã copy LAN</Tag>
                            <div className="font-mono text-[11px] text-slate-600 break-all">{row.lanPath}</div>
                        </div>
                    ) : (
                        <span className="text-slate-400">Chưa copy sang LAN</span>
                    )}
                </div>
            ),
        },
        {
            title: 'Thao tác',
            key: 'actions',
            width: 255,
            fixed: 'right',
            render: (_v, row) => (
                <Space wrap size={4}>
                    {row.dbFileExists && (
                        <Tooltip title="Tải file sao lưu Database (.sql.gz)">
                            <Button
                                size="small"
                                icon={<DownloadOutlined />}
                                href={`${getBasePath()}/api/admin/backup/download?id=${row.id}&fileType=db`}
                            >
                                DB
                            </Button>
                        </Tooltip>
                    )}
                    {row.uploadsFileExists && (
                        <Tooltip title="Tải gói Uploads & .env (.tar.gz)">
                            <Button
                                size="small"
                                icon={<DownloadOutlined />}
                                href={`${getBasePath()}/api/admin/backup/download?id=${row.id}&fileType=uploads`}
                            >
                                Uploads
                            </Button>
                        </Tooltip>
                    )}
                    {config?.lanEnabled && row.dbFileExists && !row.lanCopied && row.status !== 'RUNNING' && (
                        <Button
                            size="small"
                            type="primary"
                            ghost
                            icon={<SendOutlined />}
                            loading={retryingId === row.id}
                            onClick={() => handleRetryLan(row.id)}
                        >
                            Gửi LAN
                        </Button>
                    )}
                    <Popconfirm
                        title="Xóa bản sao lưu này khỏi máy chủ?"
                        onConfirm={() => handleDeleteLog(row.id)}
                        okText="Xóa"
                        cancelText="Hủy"
                    >
                        <Button size="small" danger icon={<DeleteOutlined />} />
                    </Popconfirm>
                </Space>
            ),
        },
    ];

    return (
        <div className="p-4 md:p-6 max-w-7xl mx-auto space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-3 bg-white p-4 rounded-2xl border border-slate-200 shadow-sm">
                <div className="flex items-center gap-3">
                    <div className="p-2.5 rounded-xl bg-blue-600 text-white">
                        <CloudServerOutlined style={{ fontSize: 22 }} />
                    </div>
                    <div>
                        <Title level={4} className="!m-0 text-slate-800">
                            Quản trị Sao lưu Tự động &amp; Lưu trữ LAN
                        </Title>
                        <Text className="text-xs text-slate-500">
                            Sao lưu Database PostgreSQL + Uploads theo giờ, đồng bộ sang máy Windows SMB trong mạng LAN
                        </Text>
                    </div>
                </div>
                <Space wrap>
                    <Button icon={<ReloadOutlined />} onClick={fetchAll} loading={loadingData}>
                        Làm mới
                    </Button>
                    <Button
                        icon={<DatabaseOutlined />}
                        loading={runningBackup || serverBusy}
                        onClick={() => handleRunManualBackup(false)}
                    >
                        Backup DB ngay
                    </Button>
                    <Button
                        type="primary"
                        icon={<PlayCircleOutlined />}
                        loading={runningBackup || serverBusy}
                        onClick={() => handleRunManualBackup(true)}
                    >
                        Backup Đầy đủ ngay
                    </Button>
                </Space>
            </div>

            <Row gutter={[12, 12]}>
                <Col xs={24} sm={12} md={6}>
                    <Card size="small" className="rounded-xl border-slate-200 shadow-sm">
                        <Statistic
                            title={<span className="text-xs font-semibold text-slate-600">Lịch tự động</span>}
                            value={config?.enabled ? 'Đang BẬT' : 'Đang TẮT'}
                            styles={{ content: { color: config?.enabled ? '#059669' : '#64748b', fontSize: 18, fontWeight: 700 } }}
                            prefix={<ClockCircleOutlined className="mr-1" />}
                        />
                        <div className="text-[11px] text-slate-500 mt-1 truncate">
                            {config?.scheduleMode === 'FIXED_HOURS'
                                ? `Khung giờ: ${config.fixedHours.join(', ')}`
                                : `Mỗi ${config?.everyNHours || 4} giờ (phút :${String(config?.everyMinute || 0).padStart(2, '0')})`}
                        </div>
                    </Card>
                </Col>
                <Col xs={24} sm={12} md={6}>
                    <Card size="small" className="rounded-xl border-slate-200 shadow-sm">
                        <Statistic
                            title={<span className="text-xs font-semibold text-slate-600">Lần chạy gần nhất</span>}
                            value={latestLog ? dayjs(latestLog.startedAt).format('DD/MM HH:mm') : 'Chưa chạy'}
                            styles={{ content: { color: '#1d4ed8', fontSize: 18, fontWeight: 700 } }}
                            prefix={<HistoryOutlined className="mr-1" />}
                        />
                        <div className="text-[11px] text-slate-500 mt-1">
                            {latestLog ? `Tổng: ${formatBytes(latestLog.totalSizeBytes)}` : 'Chưa có dữ liệu'}
                        </div>
                    </Card>
                </Col>
                <Col xs={24} sm={12} md={6}>
                    <Card size="small" className="rounded-xl border-slate-200 shadow-sm">
                        <Statistic
                            title={<span className="text-xs font-semibold text-slate-600">Đồng bộ máy LAN (SMB)</span>}
                            value={config?.lanEnabled ? `${lanSuccessCount}/${logs.length}` : 'Đang TẮT'}
                            styles={{ content: { color: config?.lanEnabled ? '#7c3aed' : '#64748b', fontSize: 18, fontWeight: 700 } }}
                            prefix={<CloudUploadOutlined className="mr-1" />}
                        />
                        <div className="text-[11px] text-slate-500 mt-1 truncate">
                            {config?.lanHost ? `\\\\${config.lanHost}\\${config.lanShareName}` : 'Chưa cấu hình máy LAN'}
                        </div>
                    </Card>
                </Col>
                <Col xs={24} sm={12} md={6}>
                    <Card size="small" className="rounded-xl border-slate-200 shadow-sm">
                        <Statistic
                            title={<span className="text-xs font-semibold text-slate-600">Lưu trữ máy chủ</span>}
                            value={config?.localRetentionDays || 14}
                            suffix="ngày"
                            styles={{ content: { color: '#0f172a', fontSize: 18, fontWeight: 700 } }}
                            prefix={<FolderOpenOutlined className="mr-1" />}
                        />
                        <div className="text-[11px] text-slate-500 mt-1 truncate" title={config?.resolvedLocalRoot}>
                            {config?.resolvedLocalRoot || '/app/backups'}
                        </div>
                    </Card>
                </Col>
            </Row>

            <Tabs
                type="card"
                activeKey={activeTab}
                onChange={setActiveTab}
                items={[
                    {
                        key: 'logs',
                        label: (
                            <span className="font-semibold">
                                <HistoryOutlined className="mr-1" />
                                Lịch sử sao lưu <Badge count={logs.length} overflowCount={999} className="ml-1" />
                            </span>
                        ),
                        children: (
                            <Card className="rounded-xl border-slate-200">
                                <Table<BackupLogRow>
                                    rowKey="id"
                                    size="small"
                                    bordered
                                    loading={loadingData}
                                    columns={columns}
                                    dataSource={logs}
                                    scroll={{ x: 1120 }}
                                    pagination={{ pageSize: 15, showSizeChanger: true }}
                                />
                            </Card>
                        ),
                    },
                    {
                        key: 'storage',
                        label: (
                            <span className="font-semibold">
                                <FolderOpenOutlined className="mr-1" />
                                Nơi lưu trữ &amp; Máy Windows LAN
                            </span>
                        ),
                        children: config && (
                            <Card className="rounded-xl border-slate-200">
                                <Row gutter={[20, 20]}>
                                    <Col xs={24} lg={11}>
                                        <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-4 h-full">
                                            <div className="font-bold text-slate-800 flex items-center gap-2">
                                                <FolderOpenOutlined className="text-blue-600" />
                                                <span>1. Nơi lưu trữ trên Máy chủ Server</span>
                                            </div>
                                            <Alert
                                                type="info"
                                                showIcon
                                                title={
                                                    <span className="text-xs">
                                                        Thư mục lưu thực tế hiện tại: <b className="font-mono">{config.resolvedLocalRoot}</b>. Trong Docker production, thư mục <code>/app/backups</code> được mount ra <code>./backups</code> trên máy chủ.
                                                    </span>
                                                }
                                            />
                                            <Form layout="vertical" size="middle">
                                                <Form.Item label="Thư mục gốc trên Server (để trống = mặc định /app/backups)">
                                                    <Input
                                                        placeholder="/app/backups"
                                                        value={config.localBaseDir}
                                                        onChange={(e) => setConfig({ ...config, localBaseDir: e.target.value })}
                                                    />
                                                </Form.Item>
                                                <Form.Item label="Thư mục con phân loại (tùy chọn, VD: daily)">
                                                    <Input
                                                        placeholder="VD: hang_ngay"
                                                        value={config.localSubFolder}
                                                        onChange={(e) => setConfig({ ...config, localSubFolder: e.target.value })}
                                                    />
                                                </Form.Item>
                                                <Form.Item label="Số ngày giữ bản sao lưu trên Server (tự động xóa sau N ngày)">
                                                    <Space.Compact>
                                                        <InputNumber
                                                            min={1}
                                                            max={365}
                                                            value={config.localRetentionDays}
                                                            onChange={(v) => setConfig({ ...config, localRetentionDays: Number(v) || 14 })}
                                                            style={{ width: 100 }}
                                                        />
                                                        <Button disabled tabIndex={-1}>ngày</Button>
                                                    </Space.Compact>
                                                </Form.Item>
                                            </Form>
                                        </div>
                                    </Col>

                                    <Col xs={24} lg={13}>
                                        <div className="p-4 rounded-xl bg-purple-50/40 border border-purple-200 space-y-4">
                                            <div className="flex items-center justify-between">
                                                <span className="font-bold text-slate-800 flex items-center gap-2">
                                                    <CloudUploadOutlined className="text-purple-600" />
                                                    <span>2. Copy sang Máy tính Windows trong LAN (SMB)</span>
                                                </span>
                                                <Switch
                                                    checked={config.lanEnabled}
                                                    onChange={(checked) => setConfig({ ...config, lanEnabled: checked })}
                                                    checkedChildren="BẬT"
                                                    unCheckedChildren="TẮT"
                                                />
                                            </div>

                                            <Row gutter={12}>
                                                <Col xs={24} sm={12}>
                                                    <div className="text-xs font-medium text-slate-700 mb-1">IP / Hostname máy Windows:</div>
                                                    <Input
                                                        placeholder="VD: 192.168.3.150"
                                                        value={config.lanHost}
                                                        onChange={(e) => setConfig({ ...config, lanHost: e.target.value })}
                                                    />
                                                </Col>
                                                <Col xs={24} sm={12}>
                                                    <div className="text-xs font-medium text-slate-700 mb-1">Tên thư mục Share (SMB):</div>
                                                    <Input
                                                        placeholder="VD: BackupHTQL"
                                                        value={config.lanShareName}
                                                        onChange={(e) => setConfig({ ...config, lanShareName: e.target.value })}
                                                    />
                                                </Col>
                                                <Col xs={24} sm={12} className="mt-3">
                                                    <div className="text-xs font-medium text-slate-700 mb-1">Thư mục con trong Share (tùy chọn):</div>
                                                    <Input
                                                        placeholder="VD: htqlbenhvien"
                                                        value={config.lanSubPath}
                                                        onChange={(e) => setConfig({ ...config, lanSubPath: e.target.value })}
                                                    />
                                                </Col>
                                                <Col xs={24} sm={12} className="mt-3">
                                                    <div className="text-xs font-medium text-slate-700 mb-1">Domain / Workgroup (tùy chọn):</div>
                                                    <Input
                                                        placeholder="Để trống nếu không dùng Domain"
                                                        value={config.lanDomain}
                                                        onChange={(e) => setConfig({ ...config, lanDomain: e.target.value })}
                                                    />
                                                </Col>
                                                <Col xs={24} sm={12} className="mt-3">
                                                    <div className="text-xs font-medium text-slate-700 mb-1">Username Windows:</div>
                                                    <Input
                                                        placeholder="VD: backupuser"
                                                        value={config.lanUsername}
                                                        onChange={(e) => setConfig({ ...config, lanUsername: e.target.value })}
                                                    />
                                                </Col>
                                                <Col xs={24} sm={12} className="mt-3">
                                                    <div className="text-xs font-medium text-slate-700 mb-1">
                                                        Mật khẩu Windows {config.hasLanPassword && <Tag color="green">Đã lưu mã hóa</Tag>}:
                                                    </div>
                                                    <Input.Password
                                                        placeholder={config.hasLanPassword ? '•••••••• (nhập mới nếu muốn đổi)' : 'Nhập mật khẩu SMB'}
                                                        value={lanPasswordInput}
                                                        onChange={(e) => {
                                                            setLanPasswordInput(e.target.value);
                                                            setClearLanPassword(false);
                                                        }}
                                                    />
                                                </Col>
                                                <Col xs={24} sm={12} className="mt-3">
                                                    <div className="text-xs font-medium text-slate-700 mb-1">Số ngày giữ trên máy LAN (0 = không tự xóa):</div>
                                                    <Space.Compact>
                                                        <InputNumber
                                                            min={0}
                                                            max={3650}
                                                            value={config.lanRetentionDays}
                                                            onChange={(v) => setConfig({ ...config, lanRetentionDays: Number(v) || 0 })}
                                                            style={{ width: 110 }}
                                                        />
                                                        <Button disabled tabIndex={-1}>ngày</Button>
                                                    </Space.Compact>
                                                </Col>
                                            </Row>

                                            {lanTestResult && (
                                                <Alert
                                                    type={lanTestResult.ok ? 'success' : 'error'}
                                                    showIcon
                                                    title={<span className="text-xs">{lanTestResult.message}</span>}
                                                />
                                            )}

                                            <div className="flex flex-wrap items-center gap-2 pt-2">
                                                <Button
                                                    icon={<ApiOutlined />}
                                                    loading={testingLan}
                                                    onClick={handleTestLan}
                                                >
                                                    Test kết nối &amp; quyền ghi LAN
                                                </Button>
                                                <Button
                                                    type="primary"
                                                    icon={<SaveOutlined />}
                                                    loading={savingConfig}
                                                    onClick={handleSaveConfig}
                                                >
                                                    Lưu cấu hình lưu trữ
                                                </Button>
                                            </div>
                                        </div>
                                    </Col>
                                </Row>
                            </Card>
                        ),
                    },
                    {
                        key: 'schedule',
                        label: (
                            <span className="font-semibold">
                                <SettingOutlined className="mr-1" />
                                Lịch chạy tự động &amp; Cảnh báo
                            </span>
                        ),
                        children: config && (
                            <Card className="rounded-xl border-slate-200 space-y-5">
                                <div className="flex items-center justify-between p-4 rounded-xl bg-emerald-50/60 border border-emerald-200">
                                    <div>
                                        <div className="font-bold text-slate-800 text-sm">
                                            Kích hoạt Tự động Sao lưu theo giờ (Giờ Việt Nam)
                                        </div>
                                        <div className="text-xs text-slate-500">
                                            Bộ lập lịch chạy ngầm trong server sẽ tự động tạo gói sao lưu và copy sang máy LAN khi đúng giờ.
                                        </div>
                                    </div>
                                    <Switch
                                        checked={config.enabled}
                                        onChange={(checked) => setConfig({ ...config, enabled: checked })}
                                        checkedChildren="BẬT"
                                        unCheckedChildren="TẮT"
                                    />
                                </div>

                                <Row gutter={[20, 20]}>
                                    <Col xs={24} md={12}>
                                        <div className="p-4 rounded-xl border border-slate-200 bg-slate-50 space-y-3 h-full">
                                            <div className="font-bold text-slate-800 text-sm">1. Kiểu lập lịch</div>
                                            <Radio.Group
                                                value={config.scheduleMode}
                                                onChange={(e) => setConfig({ ...config, scheduleMode: e.target.value as BackupScheduleMode })}
                                            >
                                                <Space orientation="vertical">
                                                    <Radio value="FIXED_HOURS">Chạy vào các mốc giờ cố định trong ngày</Radio>
                                                    <Radio value="EVERY_N_HOURS">Chạy lặp định kỳ mỗi N giờ</Radio>
                                                </Space>
                                            </Radio.Group>

                                            {config.scheduleMode === 'FIXED_HOURS' ? (
                                                <div>
                                                    <div className="text-xs font-medium text-slate-600 mb-1">
                                                        Chọn hoặc gõ các khung giờ (định dạng HH:mm, VD 12:00, 23:00):
                                                    </div>
                                                    <Select
                                                        mode="tags"
                                                        style={{ width: '100%' }}
                                                        value={config.fixedHours}
                                                        onChange={(vals) => setConfig({ ...config, fixedHours: vals })}
                                                        options={HOUR_PRESET_OPTIONS}
                                                        placeholder="VD: 12:00, 18:00, 23:00"
                                                    />
                                                </div>
                                            ) : (
                                                <Space wrap className="pt-1">
                                                    <div>
                                                        <div className="text-xs font-medium text-slate-600 mb-1">Lặp mỗi:</div>
                                                        <Space.Compact>
                                                            <InputNumber
                                                                min={1}
                                                                max={24}
                                                                value={config.everyNHours}
                                                                onChange={(v) => setConfig({ ...config, everyNHours: Number(v) || 1 })}
                                                                style={{ width: 85 }}
                                                            />
                                                            <Button disabled tabIndex={-1}>giờ</Button>
                                                        </Space.Compact>
                                                    </div>
                                                    <div>
                                                        <div className="text-xs font-medium text-slate-600 mb-1">Tại phút thứ:</div>
                                                        <Space.Compact>
                                                            <InputNumber
                                                                min={0}
                                                                max={59}
                                                                value={config.everyMinute}
                                                                onChange={(v) => setConfig({ ...config, everyMinute: Number(v) || 0 })}
                                                                style={{ width: 85 }}
                                                            />
                                                            <Button disabled tabIndex={-1}>phút</Button>
                                                        </Space.Compact>
                                                    </div>
                                                </Space>
                                            )}
                                        </div>
                                    </Col>

                                    <Col xs={24} md={12}>
                                        <div className="p-4 rounded-xl border border-slate-200 bg-slate-50 space-y-3 h-full">
                                            <div className="font-bold text-slate-800 text-sm">
                                                2. Phạm vi Uploads + .env &amp; Cảnh báo lỗi
                                            </div>
                                            <div>
                                                <div className="text-xs font-medium text-slate-600 mb-1">
                                                    Chế độ sao lưu <code>public/uploads</code> và <code>.env</code> (Database luôn được sao lưu):
                                                </div>
                                                <Select
                                                    style={{ width: '100%' }}
                                                    value={config.uploadsMode}
                                                    onChange={(v) => setConfig({ ...config, uploadsMode: v as BackupUploadsMode })}
                                                    options={[
                                                        { value: 'AT_HOUR', label: 'Chỉ sao lưu Uploads vào 1 mốc giờ cuối ngày (Khuyên dùng)' },
                                                        { value: 'ALWAYS', label: 'Luôn sao lưu DB + Uploads ở mọi lần chạy' },
                                                        { value: 'OFF', label: 'Chỉ sao lưu Database (không đóng gói Uploads)' },
                                                    ]}
                                                />
                                            </div>

                                            {config.uploadsMode === 'AT_HOUR' && (
                                                <div>
                                                    <div className="text-xs font-medium text-slate-600 mb-1">
                                                        Mốc giờ kèm Uploads + .env (phải trùng với giờ chạy lịch):
                                                    </div>
                                                    <Input
                                                        style={{ width: 140 }}
                                                        placeholder="23:00"
                                                        value={config.uploadsAtHour}
                                                        onChange={(e) => setConfig({ ...config, uploadsAtHour: e.target.value })}
                                                    />
                                                </div>
                                            )}

                                            <div className="pt-2 border-t border-slate-200 space-y-2">
                                                <div className="flex items-center justify-between">
                                                    <span className="text-xs font-semibold text-slate-700">
                                                        Gửi cảnh báo Telegram nếu Backup hoặc Copy LAN bị lỗi
                                                    </span>
                                                    <Switch
                                                        checked={config.notifyTelegramOnError}
                                                        onChange={(checked) => setConfig({ ...config, notifyTelegramOnError: checked })}
                                                    />
                                                </div>
                                                {config.notifyTelegramOnError && (
                                                    <Input
                                                        size="small"
                                                        placeholder="Chat ID Telegram riêng (để trống = dùng TELEGRAM_CHAT_ID mặc định)"
                                                        value={config.telegramChatId}
                                                        onChange={(e) => setConfig({ ...config, telegramChatId: e.target.value })}
                                                    />
                                                )}
                                            </div>
                                        </div>
                                    </Col>
                                </Row>

                                <div className="pt-2">
                                    <Button
                                        type="primary"
                                        size="large"
                                        icon={<SaveOutlined />}
                                        loading={savingConfig}
                                        onClick={handleSaveConfig}
                                    >
                                        Lưu cấu hình Lịch tự động
                                    </Button>
                                </div>
                            </Card>
                        ),
                    },
                ]}
            />
        </div>
    );
}
