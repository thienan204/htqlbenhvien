'use client';

import React, { useState } from 'react';
import {
    Button,
    Card,
    Col,
    Popconfirm,
    Progress,
    Row,
    Space,
    Statistic,
    Table,
    Tag,
    Typography,
    message,
} from 'antd';
import {
    CheckCircleOutlined,
    ClockCircleOutlined,
    DownloadOutlined,
    EyeOutlined,
    LockOutlined,
    UnlockOutlined,
} from '@ant-design/icons';
import type { SessionSummaryDTO } from './SessionsHistoryTab';
import { getBasePath } from '@/utils/config';

const { Text } = Typography;

export interface DepartmentProgressRow {
    ma_khoa: string;
    ten_khoa: string;
    ten_khoa_bv?: string | null;
    assigned_team_name?: string | null;
    session: SessionSummaryDTO | null;
}

interface DepartmentProgressTabProps {
    selectedYear: number;
    isAdmin: boolean;
    departmentProgress: DepartmentProgressRow[];
    loading: boolean;
    onInspectSession: (sessionId: string) => void;
    onRefresh: () => void;
}

export default function DepartmentProgressTab({
    selectedYear,
    isAdmin,
    departmentProgress,
    loading,
    onInspectSession,
    onRefresh,
}: DepartmentProgressTabProps) {
    const [locking, setLocking] = useState(false);

    const totalDepts = departmentProgress.length;
    const submittedCount = departmentProgress.filter((d) => !!d.session).length;
    const lockedCount = departmentProgress.filter((d) => d.session?.is_locked).length;
    const syncedCount = departmentProgress.filter((d) => !!d.session?.synced_to_equipment_at).length;
    const percent = totalDepts > 0 ? Math.round((submittedCount / totalDepts) * 100) : 0;

    const handleBulkLockYear = async (action: 'LOCK' | 'UNLOCK') => {
        setLocking(true);
        try {
            const res = await fetch('/api/asset-inventory/sessions/lock-year', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ inventory_year: selectedYear, action }),
            });
            const data = await res.json();
            if (!res.ok) {
                message.error(data.error || 'Lỗi thao tác khóa sổ toàn viện');
                return;
            }
            message.success(data.message);
            onRefresh();
        } catch (e) {
            message.error('Lỗi kết nối');
        } finally {
            setLocking(false);
        }
    };

    return (
        <div className="space-y-4">
            <Row gutter={[16, 16]}>
                <Col xs={12} md={6}>
                    <Card size="small">
                        <Statistic title={`Khoa/Phòng đã nộp (${selectedYear})`} value={submittedCount} suffix={`/ ${totalDepts}`} />
                        <Progress percent={percent} size="small" className="mt-2" />
                    </Card>
                </Col>
                <Col xs={12} md={6}>
                    <Card size="small">
                        <Statistic title="Chưa nộp biên bản" value={totalDepts - submittedCount} styles={{ content: { color: '#cf1322' } }} />
                    </Card>
                </Col>
                <Col xs={12} md={6}>
                    <Card size="small">
                        <Statistic title="Đã khóa sổ năm" value={lockedCount} styles={{ content: { color: '#1677ff' } }} />
                    </Card>
                </Col>
                <Col xs={12} md={6}>
                    <Card size="small">
                        <Statistic title="Đã đồng bộ sang Thiết bị" value={syncedCount} styles={{ content: { color: '#3f8600' } }} />
                    </Card>
                </Col>
            </Row>

            <Card
                size="small"
                title={`Tiến độ nộp & khóa sổ các Khoa/Phòng năm ${selectedYear}`}
                extra={
                    isAdmin && (
                        <Space>
                            <Popconfirm
                                title={`Khóa sổ TOÀN BỘ biên bản năm ${selectedYear}? Các khoa sẽ không thể sửa/upload đè.`}
                                onConfirm={() => handleBulkLockYear('LOCK')}
                            >
                                <Button danger icon={<LockOutlined />} loading={locking}>
                                    Khóa sổ toàn bộ năm {selectedYear}
                                </Button>
                            </Popconfirm>
                            <Popconfirm
                                title={`Mở khóa toàn bộ biên bản năm ${selectedYear}?`}
                                onConfirm={() => handleBulkLockYear('UNLOCK')}
                            >
                                <Button icon={<UnlockOutlined />} loading={locking}>
                                    Mở khóa năm {selectedYear}
                                </Button>
                            </Popconfirm>
                        </Space>
                    )
                }
            >
                <Table
                    size="small"
                    bordered
                    loading={loading}
                    rowKey="ma_khoa"
                    dataSource={departmentProgress}
                    pagination={{ pageSize: 50, showSizeChanger: true }}
                    columns={[
                        { title: 'STT', width: 55, align: 'center', render: (_, __, i) => i + 1 },
                        { title: 'Mã khoa', dataIndex: 'ma_khoa', width: 100, render: (v) => <Text code>{v}</Text> },
                        { title: 'Tên Khoa / Phòng', dataIndex: 'ten_khoa', width: 240, render: (v) => <strong>{v}</strong> },
                        {
                            title: 'Đoàn phụ trách',
                            dataIndex: 'assigned_team_name',
                            width: 130,
                            render: (v) => (v ? <Tag color="geekblue">{v}</Tag> : <Text type="secondary">-</Text>),
                        },
                        {
                            title: 'Trạng thái nộp',
                            width: 130,
                            align: 'center',
                            render: (_, rec) =>
                                rec.session ? (
                                    <Tag icon={<CheckCircleOutlined />} color="success">
                                        Đã nộp
                                    </Tag>
                                ) : (
                                    <Tag icon={<ClockCircleOutlined />} color="warning">
                                        Chưa nộp
                                    </Tag>
                                ),
                        },
                        {
                            title: 'Tổng SL (KK)',
                            width: 110,
                            align: 'right',
                            render: (_, rec) =>
                                rec.session ? <strong>{rec.session.summary.kk_so_luong.toLocaleString('vi-VN')}</strong> : '-',
                        },
                        {
                            title: 'Nguyên giá (KK)',
                            width: 140,
                            align: 'right',
                            render: (_, rec) =>
                                rec.session ? rec.session.summary.kk_nguyen_gia.toLocaleString('vi-VN') : '-',
                        },
                        {
                            title: 'Khóa sổ',
                            width: 110,
                            align: 'center',
                            render: (_, rec) =>
                                !rec.session ? (
                                    '-'
                                ) : rec.session.is_locked ? (
                                    <Tag color="red" icon={<LockOutlined />}>Đã khóa</Tag>
                                ) : (
                                    <Tag color="processing">Đang mở</Tag>
                                ),
                        },
                        {
                            title: 'Đồng bộ Thiết bị',
                            width: 130,
                            align: 'center',
                            render: (_, rec) =>
                                !rec.session ? (
                                    '-'
                                ) : rec.session.synced_to_equipment_at ? (
                                    <Tag color="success">Đã đồng bộ</Tag>
                                ) : (
                                    <Tag>Chưa đồng bộ</Tag>
                                ),
                        },
                        {
                            title: 'Thao tác',
                            width: 130,
                            align: 'center',
                            render: (_, rec) =>
                                rec.session ? (
                                    <Space size="small">
                                        <Button
                                            size="small"
                                            icon={<EyeOutlined />}
                                            onClick={() => onInspectSession(rec.session!.id)}
                                        />
                                        <Button
                                            size="small"
                                            icon={<DownloadOutlined />}
                                            onClick={() =>
                                                window.open(
                                                    `${getBasePath()}/api/asset-inventory/sessions/${rec.session!.id}/export`,
                                                    '_blank'
                                                )
                                            }
                                        />
                                    </Space>
                                ) : null,
                        },
                    ]}
                />
            </Card>
        </div>
    );
}

