'use client';

import React, { useEffect, useState } from 'react';
import { Descriptions, Drawer, Spin, Table, Tabs, Tag, Typography, Empty } from 'antd';
import { HistoryOutlined, ToolOutlined } from '@ant-design/icons';
import dayjs from 'dayjs';

const { Text } = Typography;

interface LedgerItem {
    id: string;
    fiscal_year: number;
    tx_date: string;
    movement_type: string;
    qty_in: number;
    qty_out: number;
    qty_change: number;
    note: string | null;
    created_by: string | null;
    warehouse?: { name: string; code: string } | null;
    voucher?: { voucher_code: string; type: string; sub_type: string | null } | null;
}

interface MaintenanceItem {
    id: string;
    reported_by: string | null;
    reported_date: string | null;
    issue_description: string;
    handled_by: string | null;
    resolution_note: string | null;
    status: string;
    cost: number | null;
    createdAt: string;
}

interface EquipmentDetailPayload {
    id: string;
    ma_vttb: string;
    ten_vttb: string;
    ten_bv: string | null;
    ma_may_bhyt: string | null;
    serial: string | null;
    kyhieu: string | null;
    nguon_so_huu: string | null;
    so_luu_hanh: string | null;
    asset_domain: string | null;
    source_origin: string | null;
    quantity: number;
    opening_quantity: number;
    status: string;
    warehouse?: {
        name: string;
        department?: { ten_khoa: string } | null;
    } | null;
    stockLedgers: LedgerItem[];
    maintenanceLogs: MaintenanceItem[];
}

interface EquipmentLedgerDrawerProps {
    open: boolean;
    equipmentId: string | null;
    onClose: () => void;
}

const MOVEMENT_LABELS: Record<string, { label: string; color: string }> = {
    TON_DAU: { label: 'Tồn đầu kỳ', color: 'purple' },
    NHAP_MOI: { label: 'Nhập mới', color: 'green' },
    CHUYEN_KHO_NHAP: { label: 'Nhận chuyển kho', color: 'cyan' },
    CHUYEN_KHO_XUAT: { label: 'Xuất chuyển kho', color: 'orange' },
    XUAT_SU_DUNG: { label: 'Đưa vào sử dụng', color: 'blue' },
    THU_HOI: { label: 'Thu hồi về kho', color: 'geekblue' },
    THANH_LY: { label: 'Xuất thanh lý / Trả NCC', color: 'red' },
    DIEU_CHINH: { label: 'Điều chỉnh', color: 'gold' },
};

export default function EquipmentLedgerDrawer({
    open,
    equipmentId,
    onClose,
}: EquipmentLedgerDrawerProps) {
    const [loading, setLoading] = useState(false);
    const [detail, setDetail] = useState<EquipmentDetailPayload | null>(null);

    useEffect(() => {
        if (!open || !equipmentId) return;
        let cancelled = false;
        const loadDetail = async () => {
            setLoading(true);
            try {
                const res = await fetch(`/api/equipments/${equipmentId}`);
                if (!cancelled && res.ok) {
                    const data = (await res.json()) as EquipmentDetailPayload;
                    setDetail(data);
                }
            } finally {
                if (!cancelled) setLoading(false);
            }
        };
        loadDetail();
        return () => {
            cancelled = true;
        };
    }, [open, equipmentId]);

    return (
        <Drawer
            title={
                detail
                    ? `Hồ sơ & Sổ cái thiết bị: ${detail.ten_vttb}`
                    : 'Hồ sơ & Sổ cái thiết bị'
            }
            size="large"
            open={open}
            onClose={onClose}
            destroyOnHidden
        >
            {loading ? (
                <div className="flex justify-center py-12">
                    <Spin size="large" />
                </div>
            ) : !detail ? (
                <Empty description="Không có dữ liệu thiết bị" />
            ) : (
                <div className="space-y-4">
                    <Descriptions bordered size="small" column={2}>
                        <Descriptions.Item label="Mã TB">
                            <Text strong className="text-blue-600">{detail.ma_vttb}</Text>
                        </Descriptions.Item>
                        <Descriptions.Item label="Kho hiện tại">
                            {detail.warehouse?.name || '-'} ({detail.warehouse?.department?.ten_khoa || '-'})
                        </Descriptions.Item>
                        <Descriptions.Item label="Tên chính" span={2}>
                            <strong>{detail.ten_vttb}</strong>
                        </Descriptions.Item>
                        <Descriptions.Item label="Tên HIS / BV" span={2}>
                            {detail.ten_bv || <Text type="secondary">Chưa khai báo</Text>}
                        </Descriptions.Item>
                        <Descriptions.Item label="Serial">{detail.serial || '-'}</Descriptions.Item>
                        <Descriptions.Item label="Model / Ký hiệu">{detail.kyhieu || '-'}</Descriptions.Item>
                        <Descriptions.Item label="Mã máy BHYT">{detail.ma_may_bhyt || '-'}</Descriptions.Item>
                        <Descriptions.Item label="Nguồn SH / Số lưu hành">
                            {detail.nguon_so_huu || '-'} {detail.so_luu_hanh ? `(${detail.so_luu_hanh})` : ''}
                        </Descriptions.Item>
                        <Descriptions.Item label="Số lượng tồn">
                            <Tag color="blue" className="font-semibold">{detail.quantity}</Tag>
                        </Descriptions.Item>
                        <Descriptions.Item label="Tồn đầu ban đầu">
                            {detail.opening_quantity}
                        </Descriptions.Item>
                    </Descriptions>

                    <Tabs
                        type="card"
                        items={[
                            {
                                key: 'ledger',
                                label: (
                                    <span>
                                        <HistoryOutlined className="mr-1" />
                                        Sổ biến động kho ({detail.stockLedgers?.length || 0})
                                    </span>
                                ),
                                children: (
                                    <Table<LedgerItem>
                                        size="small"
                                        bordered
                                        rowKey="id"
                                        pagination={{ pageSize: 10 }}
                                        dataSource={detail.stockLedgers || []}
                                        columns={[
                                            {
                                                title: 'Ngày GD',
                                                dataIndex: 'tx_date',
                                                width: 105,
                                                render: (v: string) => dayjs(v).format('DD/MM/YYYY'),
                                            },
                                            {
                                                title: 'Loại biến động',
                                                dataIndex: 'movement_type',
                                                width: 150,
                                                render: (m: string) => {
                                                    const meta = MOVEMENT_LABELS[m] || { label: m, color: 'default' };
                                                    return <Tag color={meta.color}>{meta.label}</Tag>;
                                                },
                                            },
                                            {
                                                title: 'Kho',
                                                key: 'wh',
                                                render: (_, r) => r.warehouse?.name || '-',
                                            },
                                            {
                                                title: 'SL (+/-)',
                                                dataIndex: 'qty_change',
                                                align: 'right',
                                                width: 85,
                                                render: (val: number) => (
                                                    <span className={val > 0 ? 'text-green-600 font-semibold' : val < 0 ? 'text-red-600 font-semibold' : 'text-slate-500'}>
                                                        {val > 0 ? `+${val}` : val}
                                                    </span>
                                                ),
                                            },
                                            {
                                                title: 'Chứng từ / Ghi chú',
                                                key: 'note',
                                                render: (_, r) => (
                                                    <div className="text-xs">
                                                        {r.voucher?.voucher_code && (
                                                            <Tag color="geekblue">{r.voucher.voucher_code}</Tag>
                                                        )}
                                                        <span>{r.note || '-'}</span>
                                                    </div>
                                                ),
                                            },
                                        ]}
                                    />
                                ),
                            },
                            {
                                key: 'maintenance',
                                label: (
                                    <span>
                                        <ToolOutlined className="mr-1" />
                                        Nhật ký Bảo trì / Báo hỏng ({detail.maintenanceLogs?.length || 0})
                                    </span>
                                ),
                                children: (
                                    <Table<MaintenanceItem>
                                        size="small"
                                        bordered
                                        rowKey="id"
                                        pagination={{ pageSize: 10 }}
                                        dataSource={detail.maintenanceLogs || []}
                                        columns={[
                                            {
                                                title: 'Ngày báo',
                                                key: 'date',
                                                width: 105,
                                                render: (_, r) => dayjs(r.reported_date || r.createdAt).format('DD/MM/YYYY'),
                                            },
                                            {
                                                title: 'Nội dung hư hỏng',
                                                dataIndex: 'issue_description',
                                            },
                                            {
                                                title: 'Người báo',
                                                dataIndex: 'reported_by',
                                                width: 130,
                                                render: (v: string | null) => v || '-',
                                            },
                                            {
                                                title: 'Trạng thái',
                                                dataIndex: 'status',
                                                width: 110,
                                                render: (s: string) => (
                                                    <Tag color={s === 'COMPLETED' ? 'green' : 'orange'}>
                                                        {s === 'COMPLETED' ? 'Đã xử lý' : 'Đang chờ'}
                                                    </Tag>
                                                ),
                                            },
                                        ]}
                                    />
                                ),
                            },
                        ]}
                    />
                </div>
            )}
        </Drawer>
    );
}

