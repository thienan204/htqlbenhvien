'use client';

import React, { useEffect, useRef, useState } from 'react';
import {
    Alert,
    Button,
    Checkbox,
    Col,
    Form,
    Modal,
    Radio,
    Row,
    Space,
    Table,
    Tag,
    Typography,
    message,
} from 'antd';
import { CloudUploadOutlined, ExclamationCircleOutlined, ReloadOutlined } from '@ant-design/icons';
import { getBasePath } from '@/utils/config';

const { Text } = Typography;

interface PreviewCatalogRow {
    catalog_id: string;
    code: string;
    standard_name: string;
    ten_bv: string;
    ma_may_bhyt: string;
    ky_hieu: string;
    hang_sx: string;
    nuoc_sx: string;
    nam_sx: number | null;
    so_luu_hanh: string;
    isActive: boolean;
    matched_mau06_id: string | null;
    old_mau06_ma_may: string | null;
    old_mau06_ten_tb: string | null;
    ma_may_changed: boolean;
    action_type: 'CREATE' | 'UPDATE';
}

interface SyncCatalogToMau06ModalProps {
    open: boolean;
    onClose: () => void;
    onSynced?: () => void;
}

export default function SyncCatalogToMau06Modal({
    open,
    onClose,
    onSynced,
}: SyncCatalogToMau06ModalProps) {
    const [loadingPreview, setLoadingPreview] = useState(false);
    const [syncing, setSyncing] = useState(false);
    const [scope, setScope] = useState<'UNLINKED' | 'ALL_VTYT'>('UNLINKED');
    const [updateExisting, setUpdateExisting] = useState<boolean>(true);
    const [selectedRowKeys, setSelectedRowKeys] = useState<string[]>([]);

    const [previewRows, setPreviewRows] = useState<PreviewCatalogRow[]>([]);
    const [summary, setSummary] = useState({
        total: 0,
        createCount: 0,
        updateCount: 0,
        maMayChangeCount: 0,
    });

    const reqSeqRef = useRef(0);

    const fetchPreview = async (targetScope: 'UNLINKED' | 'ALL_VTYT') => {
        const reqId = ++reqSeqRef.current;
        setLoadingPreview(true);
        try {
            const params = new URLSearchParams();
            if (targetScope === 'UNLINKED') {
                params.set('only_unlinked', 'true');
            }
            const res = await fetch(
                `${getBasePath()}/api/mau06-catalog/sync-from-catalog?${params.toString()}`
            );
            const data = await res.json();
            if (reqId !== reqSeqRef.current) return;
            if (!res.ok) {
                message.error(data.error || 'Không tải được dữ liệu xem trước');
                return;
            }
            const rows: PreviewCatalogRow[] = data.rows || [];
            setPreviewRows(rows);
            setSelectedRowKeys(rows.map((r) => r.catalog_id));
            setSummary({
                total: data.total || 0,
                createCount: data.createCount || 0,
                updateCount: data.updateCount || 0,
                maMayChangeCount: data.maMayChangeCount || 0,
            });
        } catch {
            message.error('Lỗi kết nối khi xem trước đẩy sang Mẫu 06');
        } finally {
            if (reqId === reqSeqRef.current) {
                setLoadingPreview(false);
            }
        }
    };

    useEffect(() => {
        if (open) {
            fetchPreview(scope);
        }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [open]);

    const selectedRows = previewRows.filter((r) => selectedRowKeys.includes(r.catalog_id));
    const selectedUpdateCount = selectedRows.filter((r) => r.action_type === 'UPDATE').length;

    const executeSync = async () => {
        setSyncing(true);
        try {
            const res = await fetch(`${getBasePath()}/api/mau06-catalog/sync-from-catalog`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    catalog_ids: selectedRowKeys,
                    only_unlinked: scope === 'UNLINKED',
                    update_existing: updateExisting,
                }),
            });
            const data = await res.json();
            if (!res.ok) {
                message.error(data.error || 'Không thể đẩy sang Mẫu 06');
                return;
            }
            message.success(data.message, 5);
            onSynced?.();
            onClose();
        } catch {
            message.error('Lỗi kết nối khi đẩy sang Mẫu 06');
        } finally {
            setSyncing(false);
        }
    };

    const handleConfirmSync = () => {
        if (selectedRowKeys.length === 0) {
            message.warning('Vui lòng chọn ít nhất 1 danh mục VTYT để đẩy sang Mẫu 06');
            return;
        }
        if (updateExisting && selectedUpdateCount > 0) {
            Modal.confirm({
                title: 'Cảnh báo cập nhật đè dữ liệu Mẫu 06 (BHYT)',
                icon: <ExclamationCircleOutlined className="text-amber-500" />,
                content: `Trong ${selectedRowKeys.length} mục đã chọn có ${selectedUpdateCount} mục đã tồn tại bên Mẫu 06 sẽ bị CẬP NHẬT ĐÈ (Tên, Model, Hãng, Số lưu hành, Trạng thái). Bạn có chắc chắn muốn tiếp tục?`,
                okText: 'Xác nhận đồng bộ sang Mẫu 06',
                cancelText: 'Hủy',
                onOk: executeSync,
            });
            return;
        }
        executeSync();
    };

    return (
        <Modal
            title={
                <Space>
                    <CloudUploadOutlined className="text-indigo-600" />
                    <span>Đẩy Danh mục VTYT chuẩn sang Mẫu 06 BHYT</span>
                </Space>
            }
            open={open}
            width={1120}
            onCancel={onClose}
            footer={[
                <Button
                    key="refresh"
                    icon={<ReloadOutlined />}
                    loading={loadingPreview}
                    onClick={() => fetchPreview(scope)}
                >
                    Làm mới xem trước
                </Button>,
                <Button key="cancel" onClick={onClose}>
                    Đóng
                </Button>,
                <Button
                    key="submit"
                    type="primary"
                    icon={<CloudUploadOutlined />}
                    loading={syncing}
                    onClick={handleConfirmSync}
                    className="bg-indigo-600 hover:bg-indigo-700"
                >
                    Đẩy sang Mẫu 06 ({selectedRowKeys.length} mục)
                </Button>,
            ]}
        >
            <Alert
                type="warning"
                showIcon
                className="mb-3"
                title="Lưu ý dữ liệu Cổng BHXH (Mẫu 06)"
                description="Thao tác này chỉ áp dụng cho mảng Vật tư - Thiết bị Y tế (VTYT) và sẽ ghi nhận/gắn liên kết mau06_id hai chiều. Kiểm tra kỹ Mã máy BHYT (MA_MAY) và Tên chính trước khi đẩy sang Mẫu 06."
            />

            <Form layout="vertical" className="bg-slate-50 p-3 rounded border border-slate-200 mb-3">
                <Row gutter={12}>
                    <Col xs={24} md={12}>
                        <Form.Item label="Phạm vi Danh mục VTYT" className="mb-1">
                            <Radio.Group
                                value={scope}
                                onChange={(e) => {
                                    const next = e.target.value;
                                    setScope(next);
                                    fetchPreview(next);
                                }}
                            >
                                <Radio value="UNLINKED">Chỉ các mục VTYT chưa liên kết Mẫu 06</Radio>
                                <Radio value="ALL_VTYT">Tất cả Danh mục VTYT</Radio>
                            </Radio.Group>
                        </Form.Item>
                    </Col>
                    <Col xs={24} md={12} className="flex items-end pb-1">
                        <Checkbox checked={updateExisting} onChange={(e) => setUpdateExisting(e.target.checked)}>
                            Cho phép cập nhật đè thông tin vào máy đã có bên Mẫu 06 (sẽ cảnh báo trước khi ghi)
                        </Checkbox>
                    </Col>
                </Row>
            </Form>

            <div className="mb-2 flex flex-wrap items-center gap-2">
                <Tag color="blue">Tổng: {summary.total} mục</Tag>
                <Tag color="green">Tạo mới ở Mẫu 06: {summary.createCount}</Tag>
                <Tag color="orange">Cập nhật đè Mẫu 06: {summary.updateCount}</Tag>
                {summary.maMayChangeCount > 0 && (
                    <Tag color="red">Đổi MA_MAY: {summary.maMayChangeCount}</Tag>
                )}
            </div>

            <Table
                size="small"
                bordered
                loading={loadingPreview}
                rowKey="catalog_id"
                rowSelection={{
                    selectedRowKeys,
                    onChange: (keys) => setSelectedRowKeys(keys as string[]),
                }}
                dataSource={previewRows}
                scroll={{ x: 1020, y: 340 }}
                pagination={{ pageSize: 20, showSizeChanger: true }}
                columns={[
                    {
                        title: 'Tác động Mẫu 06',
                        width: 130,
                        align: 'center',
                        render: (_, rec) =>
                            rec.action_type === 'CREATE' ? (
                                <Tag color="green">Tạo mới</Tag>
                            ) : (
                                <Tag color={rec.ma_may_changed ? 'red' : 'orange'}>
                                    {rec.ma_may_changed ? 'Cảnh báo đổi MA_MAY' : 'Cập nhật đè'}
                                </Tag>
                            ),
                    },
                    {
                        title: 'Mã chuẩn',
                        dataIndex: 'code',
                        width: 135,
                        render: (v) => <Text code className="text-xs">{v}</Text>,
                    },
                    {
                        title: 'Tên chính (TEN_TB)',
                        width: 240,
                        render: (_, rec) => (
                            <div>
                                <strong>{rec.standard_name}</strong>
                                {rec.old_mau06_ten_tb && rec.old_mau06_ten_tb !== rec.standard_name && (
                                    <div className="text-[11px] text-amber-600">
                                        Mẫu 06 cũ: {rec.old_mau06_ten_tb}
                                    </div>
                                )}
                            </div>
                        ),
                    },
                    {
                        title: 'Mã máy BHYT',
                        dataIndex: 'ma_may_bhyt',
                        width: 190,
                        render: (v, rec) => (
                            <div>
                                <Text code className="text-xs whitespace-pre">{v || '(Trống)'}</Text>
                                {rec.ma_may_changed && rec.old_mau06_ma_may && (
                                    <div className="text-[11px] text-red-500">
                                        Mẫu 06 cũ: {rec.old_mau06_ma_may}
                                    </div>
                                )}
                            </div>
                        ),
                    },
                    { title: 'Tên HIS (TEN_BV)', dataIndex: 'ten_bv', width: 170 },
                    { title: 'Model', dataIndex: 'ky_hieu', width: 110 },
                    {
                        title: 'Hãng / Nước / Năm',
                        width: 165,
                        render: (_, rec) =>
                            [rec.hang_sx, rec.nuoc_sx, rec.nam_sx].filter(Boolean).join(' - ') || '-',
                    },
                ]}
            />
        </Modal>
    );
}

