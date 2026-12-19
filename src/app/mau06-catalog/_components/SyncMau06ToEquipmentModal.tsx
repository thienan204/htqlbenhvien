'use client';

import React, { useEffect, useRef, useState } from 'react';
import {
    Alert,
    Button,
    Checkbox,
    Col,
    Form,
    Input,
    Modal,
    Radio,
    Row,
    Select,
    Space,
    Table,
    Tag,
    Typography,
    message,
} from 'antd';
import { CloudSyncOutlined, ReloadOutlined } from '@ant-design/icons';
import { getBasePath } from '@/utils/config';
import type { SerialExtractRule } from '@/lib/mau06-equipment-sync';

const { Text } = Typography;

interface PreviewRow {
    mau06_id: string;
    MA_MAY: string;
    TEN_TB: string;
    TEN_BV: string;
    KY_HIEU: string;
    CONGTY_SX: string;
    NUOC_SX: string;
    NAM_SX: number | null;
    SO_LUU_HANH: string;
    isActive: boolean;
    suggested_serial: string;
    suggested_nguon_so_huu: string;
    matched_catalog_id: string | null;
    matched_old_ma_may: string | null;
    ma_may_changed: boolean;
    action_type: 'CREATE' | 'UPDATE';
}

interface RowOverride {
    serial?: string;
    nguon_so_huu?: string;
    ten_bv?: string;
}

interface SyncMau06ToEquipmentModalProps {
    open: boolean;
    onClose: () => void;
    selectedIds: string[];
    departments?: Array<{ ma_khoa: string; ten_khoa: string }>;
}

export default function SyncMau06ToEquipmentModal({
    open,
    onClose,
    selectedIds,
}: SyncMau06ToEquipmentModalProps) {
    const [loadingPreview, setLoadingPreview] = useState(false);
    const [syncing, setSyncing] = useState(false);

    const [scope, setScope] = useState<'SELECTED' | 'ALL_ACTIVE'>('ALL_ACTIVE');
    const [serialRule, setSerialRule] = useState<SerialExtractRule>('LAST_SEGMENT');
    const [updateExisting, setUpdateExisting] = useState<boolean>(true);
    const [syncSystemCategory, setSyncSystemCategory] = useState<boolean>(true);
    const [includeInactive, setIncludeInactive] = useState<boolean>(false);

    const [previewRows, setPreviewRows] = useState<PreviewRow[]>([]);
    const [summary, setSummary] = useState({
        total: 0,
        createCount: 0,
        updateCount: 0,
        inactiveConflictCount: 0,
    });
    const [overrides, setOverrides] = useState<Record<string, RowOverride>>({});

    const reqSeqRef = useRef(0);
    const abortRef = useRef<AbortController | null>(null);

    const fetchPreview = async (
        targetScope: 'SELECTED' | 'ALL_ACTIVE',
        targetSerialRule: SerialExtractRule,
        targetIncludeInactive = includeInactive
    ) => {
        const reqId = ++reqSeqRef.current;
        if (abortRef.current) {
            abortRef.current.abort();
        }
        const controller = new AbortController();
        abortRef.current = controller;

        setLoadingPreview(true);
        try {
            const params = new URLSearchParams();
            if (targetScope === 'SELECTED' && selectedIds.length > 0) {
                params.set('ids', selectedIds.join(','));
                params.set('only_active', 'false');
            } else {
                params.set('only_active', targetIncludeInactive ? 'false' : 'true');
            }
            params.set('serial_rule', targetSerialRule);

            const res = await fetch(
                `${getBasePath()}/api/mau06-catalog/sync-to-equipment?${params.toString()}`,
                { signal: controller.signal }
            );
            const data = await res.json();
            if (reqId !== reqSeqRef.current) return;

            if (!res.ok) {
                message.error(data.error || 'Lỗi tải dữ liệu xem trước');
                return;
            }
            setPreviewRows(data.rows || []);
            setSummary({
                total: data.total || 0,
                createCount: data.createCount || 0,
                updateCount: data.updateCount || 0,
                inactiveConflictCount: data.inactiveConflictCount || 0,
            });
        } catch (err: unknown) {
            if ((err as { name?: string })?.name === 'AbortError') return;
            message.error('Lỗi kết nối khi xem trước đồng bộ');
        } finally {
            if (reqId === reqSeqRef.current) {
                setLoadingPreview(false);
            }
        }
    };

    useEffect(() => {
        if (open) {
            const initialScope: 'SELECTED' | 'ALL_ACTIVE' =
                selectedIds.length > 0 ? 'SELECTED' : 'ALL_ACTIVE';
            setScope(initialScope);
            setOverrides({});
            fetchPreview(initialScope, serialRule);
        } else if (abortRef.current) {
            abortRef.current.abort();
        }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [open]);

    const handleScopeChange = (nextScope: 'SELECTED' | 'ALL_ACTIVE') => {
        setScope(nextScope);
        fetchPreview(nextScope, serialRule);
    };

    const handleSerialRuleChange = (nextRule: SerialExtractRule) => {
        setSerialRule(nextRule);
        fetchPreview(scope, nextRule);
    };

    const setRowOverride = (mau06Id: string, patch: Partial<RowOverride>) => {
        setOverrides((prev) => ({
            ...prev,
            [mau06Id]: { ...(prev[mau06Id] || {}), ...patch },
        }));
    };

    const handleConfirmSync = async () => {
        if (previewRows.length === 0) {
            message.warning('Không có thiết bị nào để đồng bộ');
            return;
        }
        setSyncing(true);
        try {
            const res = await fetch(`${getBasePath()}/api/mau06-catalog/sync-to-equipment`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    ids: scope === 'SELECTED' && selectedIds.length > 0 ? selectedIds : undefined,
                    only_active: scope === 'ALL_ACTIVE' && !includeInactive,
                    serial_rule: serialRule,
                    update_existing: updateExisting,
                    sync_system_category: syncSystemCategory,
                    overrides,
                }),
            });
            const data = await res.json();
            if (!res.ok) {
                message.error(data.error || 'Đồng bộ thất bại');
                return;
            }
            message.success(data.message, 5);
            onClose();
        } catch {
            message.error('Lỗi kết nối khi đồng bộ');
        } finally {
            setSyncing(false);
        }
    };

    return (
        <Modal
            title={
                <Space>
                    <CloudSyncOutlined className="text-teal-600" />
                    <span>Đồng bộ Mẫu 06 sang Danh mục Vật tư - Thiết bị Y tế chuẩn</span>
                </Space>
            }
            open={open}
            width={1180}
            onCancel={onClose}
            footer={[
                <Button
                    key="refresh"
                    icon={<ReloadOutlined />}
                    onClick={() => fetchPreview(scope, serialRule)}
                    loading={loadingPreview}
                >
                    Làm mới xem trước
                </Button>,
                <Button key="cancel" onClick={onClose}>
                    Đóng
                </Button>,
                <Button
                    key="submit"
                    type="primary"
                    icon={<CloudSyncOutlined />}
                    loading={syncing}
                    onClick={handleConfirmSync}
                    className="bg-teal-600 hover:bg-teal-700"
                >
                    Đồng bộ vào Danh mục Vật tư ({summary.total} mục)
                </Button>,
            ]}
        >
            <Alert
                type="info"
                showIcon
                className="mb-3"
                title="Chỉ đồng bộ vào Danh mục Vật tư chuẩn (chưa liên quan đến Kho khoa phòng)"
                description="Dữ liệu được lưu vào Danh mục Vật tư - Thiết bị Y tế chuẩn (và Hãng SX / Nước SX / Nhóm Thiết bị dùng chung), giữ nguyên văn Mã máy BHYT (kể cả dấu cách, ngoặc vuông) và lưu song song Tên chính + Tên Bệnh viện (HIS)."
            />

            <Form layout="vertical" className="bg-slate-50 p-3 rounded border border-slate-200 mb-3">
                <Row gutter={12}>
                    <Col xs={24} md={8}>
                        <Form.Item label="Phạm vi đồng bộ" className="mb-1">
                            <Radio.Group value={scope} onChange={(e) => handleScopeChange(e.target.value)}>
                                <Radio value="SELECTED" disabled={selectedIds.length === 0}>
                                    Đang chọn ({selectedIds.length})
                                </Radio>
                                <Radio value="ALL_ACTIVE">Tất cả máy đang dùng</Radio>
                            </Radio.Group>
                        </Form.Item>
                    </Col>
                    <Col xs={24} md={8}>
                        <Form.Item label="Gợi ý tách Serial từ MA_MAY" className="mb-1">
                            <Select
                                value={serialRule}
                                onChange={handleSerialRuleChange}
                                options={[
                                    { value: 'LAST_SEGMENT', label: 'Phần sau dấu chấm (.) cuối cùng' },
                                    { value: 'FULL_MA_MAY', label: 'Lấy nguyên chuỗi MA_MAY' },
                                    { value: 'EMPTY', label: 'Để trống (tự nhập sau)' },
                                ]}
                            />
                        </Form.Item>
                    </Col>
                    <Col xs={24} md={8} className="flex flex-col justify-end gap-1 pb-1">
                        <Checkbox checked={updateExisting} onChange={(e) => setUpdateExisting(e.target.checked)}>
                            Cập nhật lại mục đã có trong Danh mục Vật tư
                        </Checkbox>
                        <Checkbox
                            checked={syncSystemCategory}
                            onChange={(e) => setSyncSystemCategory(e.target.checked)}
                        >
                            Đồng bộ Hãng SX, Nước SX & Nhóm TB dùng chung
                        </Checkbox>
                        {scope === 'ALL_ACTIVE' && (
                            <Checkbox
                                checked={includeInactive}
                                onChange={(e) => {
                                    const checked = e.target.checked;
                                    setIncludeInactive(checked);
                                    fetchPreview(scope, serialRule, checked);
                                }}
                            >
                                Bao gồm máy ngưng dùng (để đồng bộ tắt bên Danh mục chuẩn)
                            </Checkbox>
                        )}
                    </Col>
                </Row>
            </Form>

            {summary.inactiveConflictCount > 0 && (
                <Alert
                    type="warning"
                    showIcon
                    className="mb-3"
                    title={`Phát hiện ${summary.inactiveConflictCount} thiết bị đã ngừng dùng bên Mẫu 06 nhưng vẫn đang BẬT bên Danh mục chuẩn. Tick "Bao gồm máy ngưng dùng" để đồng bộ tắt tương ứng!`}
                />
            )}

            <div className="mb-2 flex items-center gap-2">
                <Tag color="blue">Tổng: {summary.total} mục</Tag>
                <Tag color="green">Thêm mới: {summary.createCount}</Tag>
                <Tag color="orange">Cập nhật: {summary.updateCount}</Tag>
            </div>

            <Table
                size="small"
                bordered
                loading={loadingPreview}
                rowKey="mau06_id"
                dataSource={previewRows}
                scroll={{ x: 1120, y: 360 }}
                pagination={{ pageSize: 20, showSizeChanger: true }}
                columns={[
                    {
                        title: 'Trạng thái',
                        width: 105,
                        align: 'center',
                        render: (_, rec) =>
                            rec.action_type === 'CREATE' ? (
                                <Tag color="green">Thêm mới</Tag>
                            ) : (
                                <Tag color={rec.ma_may_changed ? 'red' : 'orange'}>
                                    {rec.ma_may_changed ? 'Đổi MA_MAY' : 'Cập nhật'}
                                </Tag>
                            ),
                    },
                    {
                        title: 'Mã máy BHYT (Nguyên văn)',
                        dataIndex: 'MA_MAY',
                        width: 200,
                        render: (v, rec) => (
                            <div>
                                <Text code className="text-xs whitespace-pre">{v || '(Trống)'}</Text>
                                {rec.ma_may_changed && rec.matched_old_ma_may && (
                                    <div className="text-[11px] text-red-500">Cũ: {rec.matched_old_ma_may}</div>
                                )}
                            </div>
                        ),
                    },
                    {
                        title: 'Tên chính (TEN_TB)',
                        dataIndex: 'TEN_TB',
                        width: 230,
                        render: (v) => <strong>{v}</strong>,
                    },
                    {
                        title: 'Tên Bệnh viện / HIS (TEN_BV)',
                        width: 210,
                        render: (_, rec) => (
                            <Input
                                size="small"
                                placeholder="Nhập tên khai báo HIS..."
                                defaultValue={rec.TEN_BV}
                                key={`${rec.mau06_id}_tbv_${rec.TEN_BV}`}
                                onChange={(e) => setRowOverride(rec.mau06_id, { ten_bv: e.target.value })}
                            />
                        ),
                    },
                    {
                        title: 'Serial (gợi ý)',
                        width: 150,
                        render: (_, rec) => (
                            <Input
                                size="small"
                                defaultValue={rec.suggested_serial}
                                key={`${rec.mau06_id}_ser_${rec.suggested_serial}`}
                                onChange={(e) => setRowOverride(rec.mau06_id, { serial: e.target.value })}
                            />
                        ),
                    },
                    {
                        title: 'Nguồn SH',
                        width: 100,
                        render: (_, rec) => (
                            <Input
                                size="small"
                                placeholder="1, 2[thue]..."
                                defaultValue={rec.suggested_nguon_so_huu}
                                key={`${rec.mau06_id}_ng_${rec.suggested_nguon_so_huu}`}
                                onChange={(e) => setRowOverride(rec.mau06_id, { nguon_so_huu: e.target.value })}
                            />
                        ),
                    },
                    { title: 'Model', dataIndex: 'KY_HIEU', width: 120 },
                    {
                        title: 'Hãng / Nước / Năm SX',
                        width: 180,
                        render: (_, rec) =>
                            [rec.CONGTY_SX, rec.NUOC_SX, rec.NAM_SX].filter(Boolean).join(' - ') || '-',
                    },
                    { title: 'Số lưu hành', dataIndex: 'SO_LUU_HANH', width: 120 },
                ]}
            />
        </Modal>
    );
}
