'use client';

import React, { useEffect, useState } from 'react';
import {
    Button,
    Card,
    Descriptions,
    Input,
    Modal,
    Popconfirm,
    Select,
    Space,
    Table,
    Tag,
    Tooltip,
    Typography,
    message,
} from 'antd';
import {
    CheckOutlined,
    DeleteOutlined,
    EyeOutlined,
    PlusOutlined,
    SearchOutlined,
} from '@ant-design/icons';
import { useRouter } from 'next/navigation';
import dayjs from 'dayjs';

const { Title } = Typography;

interface ExportVoucherDetail {
    id: string;
    ten_vttb: string;
    quantity: number;
}

interface ExportVoucherItem {
    id: string;
    voucher_code: string;
    sub_type: string | null;
    document_date: string | null;
    supplier_name: string | null;
    status: string;
    notes: string | null;
    created_by: string;
    approved_by: string | null;
    from_warehouse?: { name: string } | null;
    to_warehouse?: { name: string } | null;
    details: ExportVoucherDetail[];
}

export default function ExportVouchersPage() {
    const router = useRouter();
    const [loading, setLoading] = useState(false);
    const [vouchers, setVouchers] = useState<ExportVoucherItem[]>([]);
    const [searchText, setSearchText] = useState('');
    const [statusFilter, setStatusFilter] = useState<string>('ALL');
    const [viewingVoucher, setViewingVoucher] = useState<ExportVoucherItem | null>(null);

    const fetchVouchers = async () => {
        try {
            setLoading(true);
            const res = await fetch('/api/inventory-vouchers?type=XUAT_KHO');
            if (res.ok) {
                setVouchers(await res.json());
            }
        } catch {
            message.error('Lỗi tải danh sách phiếu xuất');
        } finally {
            setLoading(false);
        }
    };

    useEffect(() => {
        fetchVouchers();
    }, []);

    const handleApprove = async (id: string) => {
        try {
            const res = await fetch(`/api/inventory-vouchers/${id}`, {
                method: 'PUT',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ action: 'APPROVE' }),
            });
            const data = await res.json().catch(() => ({}));
            if (res.ok) {
                message.success('Đã duyệt phiếu xuất và cập nhật Sổ cái NXT!');
                fetchVouchers();
            } else {
                message.error(data.error || 'Lỗi khi duyệt phiếu');
            }
        } catch {
            message.error('Lỗi kết nối');
        }
    };

    const handleDelete = async (id: string) => {
        try {
            const res = await fetch(`/api/inventory-vouchers/${id}`, { method: 'DELETE' });
            const data = await res.json().catch(() => ({}));
            if (res.ok) {
                message.success(data.message || 'Đã hủy phiếu nháp');
                fetchVouchers();
            } else {
                message.error(data.error || 'Không thể xóa phiếu này');
            }
        } catch {
            message.error('Lỗi kết nối');
        }
    };

    const filtered = vouchers.filter((v) => {
        const matchStatus = statusFilter === 'ALL' || v.status === statusFilter;
        const q = searchText.trim().toLowerCase();
        const matchSearch =
            !q ||
            v.voucher_code.toLowerCase().includes(q) ||
            (v.from_warehouse?.name || '').toLowerCase().includes(q) ||
            (v.to_warehouse?.name || '').toLowerCase().includes(q);
        return matchStatus && matchSearch;
    });

    const columns = [
        {
            title: 'Mã Phiếu',
            dataIndex: 'voucher_code',
            render: (text: string) => <span className="font-bold text-orange-600">{text}</span>,
        },
        {
            title: 'Ngày Xuất',
            dataIndex: 'document_date',
            render: (val: string | null) => (val ? dayjs(val).format('DD/MM/YYYY') : '-'),
        },
        {
            title: 'Nghiệp vụ',
            dataIndex: 'sub_type',
            render: (val: string | null) => {
                if (val === 'XUAT_CHUYEN_KHO') return <Tag color="blue">Chuyển kho nội bộ</Tag>;
                if (val === 'XUAT_SU_DUNG') return <Tag color="green">Xuất sử dụng</Tag>;
                if (val === 'XUAT_THANH_LY') return <Tag color="red">Thanh lý</Tag>;
                if (val === 'XUAT_TRA_NCC') return <Tag color="orange">Trả NCC</Tag>;
                return <Tag>{val || '-'}</Tag>;
            },
        },
        {
            title: 'Từ Kho',
            render: (_: unknown, record: ExportVoucherItem) => record.from_warehouse?.name || '-',
        },
        {
            title: 'Đến Kho / NCC',
            render: (_: unknown, record: ExportVoucherItem) => {
                if (record.sub_type === 'XUAT_TRA_NCC') return record.supplier_name || '-';
                return record.to_warehouse?.name || '-';
            },
        },
        {
            title: 'Trạng Thái',
            dataIndex: 'status',
            render: (val: string) => {
                if (val === 'APPROVED') return <Tag color="success">Đã duyệt (Đã ghi sổ)</Tag>;
                if (val === 'PENDING') return <Tag color="processing">Lưu nháp</Tag>;
                return <Tag color="error">{val}</Tag>;
            },
        },
        {
            title: 'Thao tác',
            width: 150,
            render: (_: unknown, record: ExportVoucherItem) => (
                <Space size={4}>
                    <Tooltip title="Xem chi tiết">
                        <Button
                            type="text"
                            icon={<EyeOutlined />}
                            className="text-blue-600"
                            onClick={() => setViewingVoucher(record)}
                        />
                    </Tooltip>
                    {record.status === 'PENDING' && (
                        <>
                            <Popconfirm
                                title="Duyệt phiếu xuất kho này? Sau khi duyệt sẽ cập nhật tồn & khóa sửa."
                                onConfirm={() => handleApprove(record.id)}
                                okText="Duyệt"
                                cancelText="Hủy"
                            >
                                <Tooltip title="Duyệt phiếu">
                                    <Button type="text" icon={<CheckOutlined />} className="text-green-600" />
                                </Tooltip>
                            </Popconfirm>
                            <Popconfirm
                                title="Hủy phiếu nháp này?"
                                onConfirm={() => handleDelete(record.id)}
                                okText="Hủy phiếu"
                                cancelText="Đóng"
                            >
                                <Button type="text" danger icon={<DeleteOutlined />} />
                            </Popconfirm>
                        </>
                    )}
                </Space>
            ),
        },
    ];

    return (
        <div className="p-6 bg-slate-50 min-h-screen space-y-4">
            <div className="flex flex-wrap justify-between items-center gap-3">
                <div>
                    <Title level={3} className="!mb-0 text-slate-800">
                        Danh Sách Phiếu Xuất / Chuyển Kho
                    </Title>
                    <p className="text-slate-500 mt-1 mb-0">
                        Quản lý xuất chuyển kho nội bộ, xuất sử dụng, xuất thanh lý và trả NCC
                    </p>
                </div>
                <Button
                    type="primary"
                    icon={<PlusOutlined />}
                    onClick={() => router.push('/equipment-management/export-vouchers/create')}
                    size="large"
                    className="bg-orange-600 font-medium"
                >
                    Lập Phiếu Xuất / Chuyển Kho
                </Button>
            </div>

            <Card size="small" className="shadow-sm border-slate-200">
                <div className="flex flex-wrap gap-3 mb-4">
                    <Input
                        allowClear
                        prefix={<SearchOutlined className="text-slate-400" />}
                        placeholder="Tìm mã phiếu, kho xuất/nhận..."
                        value={searchText}
                        onChange={(e) => setSearchText(e.target.value)}
                        className="w-72"
                    />
                    <Select
                        value={statusFilter}
                        onChange={setStatusFilter}
                        className="w-48"
                        options={[
                            { value: 'ALL', label: 'Tất cả trạng thái' },
                            { value: 'PENDING', label: 'Lưu nháp' },
                            { value: 'APPROVED', label: 'Đã duyệt' },
                        ]}
                    />
                </div>

                <Table<ExportVoucherItem>
                    size="small"
                    bordered
                    columns={columns}
                    dataSource={filtered}
                    rowKey="id"
                    loading={loading}
                    pagination={{ pageSize: 15 }}
                />
            </Card>

            <Modal
                title={`Chi tiết phiếu ${viewingVoucher?.voucher_code || ''}`}
                open={Boolean(viewingVoucher)}
                onCancel={() => setViewingVoucher(null)}
                footer={[
                    <Button key="close" onClick={() => setViewingVoucher(null)}>
                        Đóng
                    </Button>,
                ]}
                width={700}
            >
                {viewingVoucher && (
                    <div className="space-y-3">
                        <Descriptions bordered size="small" column={2}>
                            <Descriptions.Item label="Mã phiếu">{viewingVoucher.voucher_code}</Descriptions.Item>
                            <Descriptions.Item label="Nghiệp vụ">{viewingVoucher.sub_type}</Descriptions.Item>
                            <Descriptions.Item label="Kho nguồn">{viewingVoucher.from_warehouse?.name || '-'}</Descriptions.Item>
                            <Descriptions.Item label="Kho đích / NCC">
                                {viewingVoucher.to_warehouse?.name || viewingVoucher.supplier_name || '-'}
                            </Descriptions.Item>
                            <Descriptions.Item label="Người lập">{viewingVoucher.created_by}</Descriptions.Item>
                            <Descriptions.Item label="Người duyệt">{viewingVoucher.approved_by || '-'}</Descriptions.Item>
                        </Descriptions>
                        <Table<ExportVoucherDetail>
                            size="small"
                            bordered
                            rowKey="id"
                            pagination={false}
                            dataSource={viewingVoucher.details || []}
                            columns={[
                                { title: 'Tên Thiết bị / Vật tư', dataIndex: 'ten_vttb' },
                                { title: 'Số lượng', dataIndex: 'quantity', align: 'right', width: 100 },
                            ]}
                        />
                    </div>
                )}
            </Modal>
        </div>
    );
}
