'use client';

import React, { useEffect, useState } from 'react';
import { Alert, Button, Modal, Space, Table, Tag, Typography, message } from 'antd';
import { CloudUploadOutlined, ReloadOutlined } from '@ant-design/icons';

const { Text } = Typography;

interface PreviewFromEqRow {
    equipment_id: string;
    ma_vttb: string;
    ma_may_out: string;
    ten_vttb: string;
    ten_bv: string;
    kyhieu: string;
    serial: string;
    so_luu_hanh: string;
    ten_khoa: string;
    old_mau06_ma_may: string | null;
    action_type: 'CREATE' | 'UPDATE';
}

interface SyncEquipmentToMau06ModalProps {
    open: boolean;
    onClose: () => void;
    selectedEquipmentIds?: string[];
    onSuccess?: () => void;
}

export default function SyncEquipmentToMau06Modal({
    open,
    onClose,
    selectedEquipmentIds = [],
    onSuccess,
}: SyncEquipmentToMau06ModalProps) {
    const [loading, setLoading] = useState(false);
    const [syncing, setSyncing] = useState(false);
    const [rows, setRows] = useState<PreviewFromEqRow[]>([]);
    const [selectedKeys, setSelectedKeys] = useState<string[]>([]);

    const fetchPreview = async () => {
        setLoading(true);
        try {
            const params = new URLSearchParams();
            if (selectedEquipmentIds.length > 0) {
                params.set('ids', selectedEquipmentIds.join(','));
            }
            const res = await fetch(`/api/mau06-catalog/sync-from-equipment?${params.toString()}`);
            const data = await res.json();
            if (!res.ok) {
                message.error(data.error || 'Lỗi tải danh sách xuất sang Mẫu 06');
                return;
            }
            const list: PreviewFromEqRow[] = data.rows || [];
            setRows(list);
            setSelectedKeys(list.map((r) => r.equipment_id));
        } catch {
            message.error('Lỗi kết nối');
        } finally {
            setLoading(false);
        }
    };

    useEffect(() => {
        if (open) {
            fetchPreview();
        }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [open]);

    const handleConfirmSync = async () => {
        if (selectedKeys.length === 0) {
            message.warning('Vui lòng chọn ít nhất 1 thiết bị để đồng bộ sang Mẫu 06');
            return;
        }
        setSyncing(true);
        try {
            const res = await fetch('/api/mau06-catalog/sync-from-equipment', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ equipment_ids: selectedKeys }),
            });
            const data = await res.json();
            if (!res.ok) {
                message.error(data.error || 'Đồng bộ sang Mẫu 06 thất bại');
                return;
            }
            message.success(data.message, 5);
            onSuccess?.();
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
                    <CloudUploadOutlined className="text-indigo-600" />
                    <span>Xuất / Đồng bộ Thiết bị VT-TBYT sang Danh mục Mẫu 06 (BHYT)</span>
                </Space>
            }
            open={open}
            width={1100}
            onCancel={onClose}
            footer={[
                <Button key="reload" icon={<ReloadOutlined />} onClick={fetchPreview} loading={loading}>
                    Làm mới
                </Button>,
                <Button key="cancel" onClick={onClose}>
                    Đóng
                </Button>,
                <Button
                    key="ok"
                    type="primary"
                    icon={<CloudUploadOutlined />}
                    loading={syncing}
                    onClick={handleConfirmSync}
                    className="bg-indigo-600 hover:bg-indigo-700"
                >
                    Đồng bộ {selectedKeys.length} máy sang Mẫu 06
                </Button>,
            ]}
        >
            <Alert
                type="info"
                showIcon
                className="mb-3"
                title="Giữ nguyên văn Mã máy BHYT & Cập nhật vị trí khoa sử dụng"
                description="Hệ thống xuất nguyên văn ô 'Mã máy BHYT' (nếu trống sẽ lấy Mã TB), Tên chính, Tên Bệnh viện (HIS), Model, Số lưu hành sang /mau06-catalog và tự cập nhật lịch sử khoa đang đặt máy."
            />

            <Table
                size="small"
                bordered
                loading={loading}
                rowKey="equipment_id"
                dataSource={rows}
                rowSelection={{
                    selectedRowKeys: selectedKeys,
                    onChange: (keys) => setSelectedKeys(keys as string[]),
                }}
                scroll={{ x: 980, y: 360 }}
                pagination={{ pageSize: 20, showSizeChanger: true }}
                columns={[
                    {
                        title: 'Thao tác',
                        width: 105,
                        align: 'center',
                        render: (_, rec) =>
                            rec.action_type === 'CREATE' ? (
                                <Tag color="green">Thêm mới</Tag>
                            ) : (
                                <Tag color="orange">Cập nhật</Tag>
                            ),
                    },
                    {
                        title: 'Mã máy xuất Mẫu 06',
                        dataIndex: 'ma_may_out',
                        width: 185,
                        render: (v, rec) => (
                            <div>
                                <Text code className="text-xs whitespace-pre">{v}</Text>
                                {rec.old_mau06_ma_may && rec.old_mau06_ma_may !== v && (
                                    <div className="text-[11px] text-orange-600">Đổi từ: {rec.old_mau06_ma_may}</div>
                                )}
                            </div>
                        ),
                    },
                    { title: 'Tên chính (TEN_TB)', dataIndex: 'ten_vttb', width: 220, render: (v) => <strong>{v}</strong> },
                    { title: 'Tên BV / HIS (TEN_BV)', dataIndex: 'ten_bv', width: 200 },
                    { title: 'Serial', dataIndex: 'serial', width: 130 },
                    { title: 'Model', dataIndex: 'kyhieu', width: 110 },
                    { title: 'Khoa đang đặt', dataIndex: 'ten_khoa', width: 160 },
                ]}
            />
        </Modal>
    );
}

