'use client';

import React, { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import {
    Alert,
    Button,
    Card,
    Col,
    Input,
    Modal,
    Popconfirm,
    Row,
    Select,
    Space,
    Statistic,
    Table,
    Tabs,
    Tag,
    Tooltip,
    Typography,
    message,
} from 'antd';
import {
    ApartmentOutlined,
    BarChartOutlined,
    DatabaseOutlined,
    DeleteOutlined,
    EditOutlined,
    ExclamationCircleOutlined,
    FileAddOutlined,
    HistoryOutlined,
    PrinterOutlined,
    QrcodeOutlined,
    SearchOutlined,
    SwapOutlined,
} from '@ant-design/icons';
import EquipmentModal from './EquipmentModal';
import PrintQRCodeModal from './PrintQRCodeModal';
import EquipmentInventorySyncButton from '@/app/(modules)/asset-inventory/_components/EquipmentInventorySyncButton';
import EquipmentLedgerDrawer from './_components/EquipmentLedgerDrawer';
import QuickTransferModal, {
    type TransferEquipmentTarget,
    type WarehouseOption,
} from './_components/QuickTransferModal';

const { Title, Text } = Typography;

interface DepartmentOption {
    ma_khoa: string;
    ten_khoa: string;
    type?: string;
}

interface NxtSummaryRow {
    row_key: string;
    warehouse_id: string;
    warehouse_name: string;
    ma_khoa: string;
    ten_khoa: string;
    catalog_id: string | null;
    ten_vttb: string;
    ten_bv: string | null;
    ma_may_bhyt: string | null;
    asset_domain: string | null;
    don_vi: string;
    ton_dau: number;
    nhap_moi: number;
    nhap_chuyen_kho: number;
    nhap_trong_ky: number;
    xuat_chuyen_kho: number;
    xuat_thanh_ly: number;
    xuat_trong_ky: number;
    ton_cuoi: number;
    gia_tri_ton_cuoi: number;
}

interface EquipmentRow extends TransferEquipmentTarget {
    qr_code: string;
    serial: string | null;
    kyhieu: string | null;
    ten_bv: string | null;
    ma_may_bhyt: string | null;
    nguon_so_huu: string | null;
    so_luu_hanh: string | null;
    source_origin: string | null;
    opening_quantity: number;
    status: string;
    catalog?: { id: string; code: string; standard_name: string; asset_domain: string } | null;
}

const DOMAIN_OPTIONS = [
    { value: 'ALL', label: 'Tất cả Mảng chuyên môn' },
    { value: 'VTYT', label: 'Vật tư - Thiết bị Y tế' },
    { value: 'CNTT', label: 'Công nghệ Thông tin' },
    { value: 'HANH_CHINH', label: 'Hành chính / CCDC' },
    { value: 'KHAC', label: 'Khác' },
];

const DOMAIN_TAG_META: Record<string, { label: string; color: string }> = {
    VTYT: { label: 'VTYT', color: 'green' },
    CNTT: { label: 'CNTT', color: 'blue' },
    HANH_CHINH: { label: 'Hành chính', color: 'gold' },
    KHAC: { label: 'Khác', color: 'default' },
};

const SOURCE_ORIGIN_LABELS: Record<string, { label: string; color: string }> = {
    TON_DAU_KIEM_KE: { label: 'Tồn đầu kiểm kê', color: 'purple' },
    NHAP_MOI: { label: 'Nhập kho mới', color: 'green' },
    CHUYEN_KHO: { label: 'Nhận chuyển kho', color: 'cyan' },
};

export default function EquipmentsPage() {
    const currentYear = new Date().getFullYear();

    const [activeTab, setActiveTab] = useState<string>('stock_summary');
    const [contextReady, setContextReady] = useState(false);
    const [isAdmin, setIsAdmin] = useState(false);
    const [isManager, setIsManager] = useState(false);
    const [userMaKhoa, setUserMaKhoa] = useState<string | null>(null);
    const [userTenKhoa, setUserTenKhoa] = useState<string | null>(null);

    const [departments, setDepartments] = useState<DepartmentOption[]>([]);
    const [warehouses, setWarehouses] = useState<WarehouseOption[]>([]);
    const [availableYears, setAvailableYears] = useState<number[]>([currentYear, 2026, 2027]);

    // Bộ lọc chung
    const [selectedYear, setSelectedYear] = useState<number>(currentYear);
    const [selectedDepartment, setSelectedDepartment] = useState<string>('ALL');
    const [selectedWarehouse, setSelectedWarehouse] = useState<string>('ALL');
    const [selectedDomain, setSelectedDomain] = useState<string>('ALL');
    const [selectedStatus, setSelectedStatus] = useState<string>('ALL');
    const [searchText, setSearchText] = useState<string>('');

    // Tab 1: NXT tổng hợp
    const [nxtLoading, setNxtLoading] = useState(false);
    const [nxtRows, setNxtRows] = useState<NxtSummaryRow[]>([]);
    const [nxtTotal, setNxtTotal] = useState(0);
    const [nxtPage, setNxtPage] = useState(1);
    const [nxtPageSize, setNxtPageSize] = useState(20);
    const [isYearLocked, setIsYearLocked] = useState(false);
    const [kpiSummary, setKpiSummary] = useState({
        ton_dau: 0,
        nhap_trong_ky: 0,
        xuat_trong_ky: 0,
        ton_cuoi: 0,
    });

    // Tab 2: Danh sách chi tiết thiết bị
    const [eqLoading, setEqLoading] = useState(false);
    const [eqRows, setEqRows] = useState<EquipmentRow[]>([]);
    const [eqTotal, setEqTotal] = useState(0);
    const [eqPage, setEqPage] = useState(1);
    const [eqPageSize, setEqPageSize] = useState(20);

    // Modals & Drawers
    const [editModalOpen, setEditModalOpen] = useState(false);
    const [editingRecord, setEditingRecord] = useState<EquipmentRow | null>(null);
    const [printModalOpen, setPrintModalOpen] = useState(false);
    const [printingRecord, setPrintingRecord] = useState<EquipmentRow | null>(null);
    const [ledgerEquipmentId, setLedgerEquipmentId] = useState<string | null>(null);
    const [transferTarget, setTransferTarget] = useState<TransferEquipmentTarget | null>(null);
    const [brokenTarget, setBrokenTarget] = useState<EquipmentRow | null>(null);
    const [brokenReason, setBrokenReason] = useState('');
    const [reportingBroken, setReportingBroken] = useState(false);

    useEffect(() => {
        let cancelled = false;
        const initContext = async () => {
            try {
                const res = await fetch('/api/equipment-management/context');
                if (!cancelled && res.ok) {
                    const data = await res.json();
                    const ctx = data.userContext || {};
                    setIsAdmin(Boolean(ctx.isAdmin));
                    setIsManager(Boolean(ctx.isEquipmentManager));
                    setUserMaKhoa(ctx.ma_khoa || null);
                    setUserTenKhoa(ctx.ten_khoa || null);
                    setDepartments(data.departments || []);
                    setWarehouses(data.warehouses || []);
                    if (Array.isArray(data.availableYears) && data.availableYears.length > 0) {
                        setAvailableYears(data.availableYears);
                    }
                    if (!ctx.isEquipmentManager && ctx.ma_khoa) {
                        setSelectedDepartment(ctx.ma_khoa);
                    }
                }
            } catch {
                message.error('Không tải được thông tin ngữ cảnh Quản lý thiết bị');
            } finally {
                if (!cancelled) setContextReady(true);
            }
        };
        initContext();
        return () => {
            cancelled = true;
        };
    }, []);

    const fetchNxtSummary = useCallback(async () => {
        if (!contextReady) return;
        setNxtLoading(true);
        try {
            const params = new URLSearchParams({
                includeMeta: 'true',
                fiscalYear: String(selectedYear),
                page: String(nxtPage),
                pageSize: String(nxtPageSize),
            });
            if (selectedDepartment !== 'ALL') params.set('department_id', selectedDepartment);
            if (selectedWarehouse !== 'ALL') params.set('warehouse_id', selectedWarehouse);
            if (selectedDomain !== 'ALL') params.set('asset_domain', selectedDomain);
            if (searchText.trim()) params.set('search', searchText.trim());

            const res = await fetch(`/api/reports/inventory?${params.toString()}`);
            if (res.ok) {
                const data = await res.json();
                setNxtRows(data.items || []);
                setNxtTotal(data.total || 0);
                setIsYearLocked(Boolean(data.isYearLocked));
                if (data.summary) setKpiSummary(data.summary);
            } else {
                const err = await res.json().catch(() => ({}));
                message.error(err.error || 'Lỗi tải tổng hợp tồn kho');
            }
        } finally {
            setNxtLoading(false);
        }
    }, [
        contextReady,
        selectedYear,
        selectedDepartment,
        selectedWarehouse,
        selectedDomain,
        searchText,
        nxtPage,
        nxtPageSize,
    ]);

    const fetchEquipmentList = useCallback(async () => {
        if (!contextReady) return;
        setEqLoading(true);
        try {
            const params = new URLSearchParams({
                page: String(eqPage),
                pageSize: String(eqPageSize),
            });
            if (selectedDepartment !== 'ALL') params.set('department_id', selectedDepartment);
            if (selectedWarehouse !== 'ALL') params.set('warehouse_id', selectedWarehouse);
            if (selectedDomain !== 'ALL') params.set('asset_domain', selectedDomain);
            if (selectedStatus !== 'ALL') params.set('status', selectedStatus);
            if (searchText.trim()) params.set('search', searchText.trim());

            const res = await fetch(`/api/equipments?${params.toString()}`);
            if (res.ok) {
                const data = await res.json();
                setEqRows(data.items || []);
                setEqTotal(data.total || 0);
            } else {
                const err = await res.json().catch(() => ({}));
                message.error(err.error || 'Lỗi tải danh sách thiết bị');
            }
        } finally {
            setEqLoading(false);
        }
    }, [
        contextReady,
        selectedDepartment,
        selectedWarehouse,
        selectedDomain,
        selectedStatus,
        searchText,
        eqPage,
        eqPageSize,
    ]);

    useEffect(() => {
        fetchNxtSummary();
    }, [fetchNxtSummary]);

    useEffect(() => {
        if (activeTab === 'detail_items') {
            fetchEquipmentList();
        }
    }, [activeTab, fetchEquipmentList]);

    const handleDeleteEquipment = async (id: string) => {
        try {
            const res = await fetch(`/api/equipments/${id}`, { method: 'DELETE' });
            const data = await res.json().catch(() => ({}));
            if (res.ok) {
                message.success(data.message || 'Đã xóa thiết bị');
                fetchEquipmentList();
                fetchNxtSummary();
            } else {
                message.error(data.error || 'Không thể xóa thiết bị này');
            }
        } catch {
            message.error('Lỗi kết nối khi xóa');
        }
    };

    const handleReportBroken = async () => {
        if (!brokenTarget) return;
        setReportingBroken(true);
        try {
            const res = await fetch(`/api/equipments/${brokenTarget.id}`, {
                method: 'PUT',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    action: 'REPORT_BROKEN',
                    issue_description: brokenReason.trim() || 'Báo hỏng từ giao diện Kho thiết bị',
                }),
            });
            const data = await res.json().catch(() => ({}));
            if (res.ok) {
                message.success(`Đã ghi nhận báo hỏng cho "${brokenTarget.ten_vttb}"`);
                setBrokenTarget(null);
                setBrokenReason('');
                fetchEquipmentList();
            } else {
                message.error(data.error || 'Không thể báo hỏng');
            }
        } finally {
            setReportingBroken(false);
        }
    };

    const visibleWarehouses = warehouses.filter(
        (w) => selectedDepartment === 'ALL' || w.department_id === selectedDepartment
    );

    const nxtColumns = [
        {
            title: 'STT',
            width: 55,
            align: 'center' as const,
            render: (_: unknown, __: NxtSummaryRow, idx: number) =>
                (nxtPage - 1) * nxtPageSize + idx + 1,
        },
        {
            title: 'Kho / Khoa phòng',
            key: 'warehouse',
            width: 210,
            render: (_: unknown, r: NxtSummaryRow) => (
                <div>
                    <div className="font-medium text-slate-800">{r.warehouse_name}</div>
                    <div className="text-xs text-slate-500">{r.ten_khoa}</div>
                </div>
            ),
        },
        {
            title: 'Mảng',
            dataIndex: 'asset_domain',
            width: 105,
            render: (d: string | null) => {
                const meta = d ? DOMAIN_TAG_META[d] : null;
                return meta ? <Tag color={meta.color}>{meta.label}</Tag> : <Tag>-</Tag>;
            },
        },
        {
            title: 'Tên Thiết bị / Vật tư chuẩn',
            key: 'ten_vttb',
            render: (_: unknown, r: NxtSummaryRow) => (
                <div>
                    <div className="font-medium text-slate-800">{r.ten_vttb}</div>
                    {(r.ten_bv || r.ma_may_bhyt) && (
                        <div className="text-xs text-slate-500">
                            {r.ten_bv && <span className="text-teal-700 mr-2">HIS: {r.ten_bv}</span>}
                            {r.ma_may_bhyt && <span className="text-indigo-700">BHYT: {r.ma_may_bhyt}</span>}
                        </div>
                    )}
                </div>
            ),
        },
        {
            title: 'ĐVT',
            dataIndex: 'don_vi',
            width: 70,
            align: 'center' as const,
        },
        {
            title: 'Tồn đầu',
            dataIndex: 'ton_dau',
            width: 90,
            align: 'right' as const,
            render: (v: number) => <span className="font-medium">{v.toLocaleString('vi-VN')}</span>,
        },
        {
            title: 'Nhập mới',
            dataIndex: 'nhap_moi',
            width: 90,
            align: 'right' as const,
            render: (v: number) => <span className="text-green-600">{v.toLocaleString('vi-VN')}</span>,
        },
        {
            title: 'Nhận chuyển kho',
            dataIndex: 'nhap_chuyen_kho',
            width: 115,
            align: 'right' as const,
            render: (v: number) => <span className="text-cyan-600">{v.toLocaleString('vi-VN')}</span>,
        },
        {
            title: 'Xuất / Chuyển đi',
            dataIndex: 'xuat_trong_ky',
            width: 115,
            align: 'right' as const,
            render: (v: number) => <span className="text-orange-600">{v.toLocaleString('vi-VN')}</span>,
        },
        {
            title: 'Còn lại',
            dataIndex: 'ton_cuoi',
            width: 95,
            align: 'right' as const,
            render: (v: number) => (
                <Tag color={v > 0 ? 'blue' : 'default'} className="font-bold text-sm px-2">
                    {v.toLocaleString('vi-VN')}
                </Tag>
            ),
        },
    ];

    const eqColumns = [
        {
            title: 'Mã TB',
            dataIndex: 'ma_vttb',
            width: 155,
            render: (text: string, record: EquipmentRow) => (
                <div>
                    <Text strong className="text-blue-600 whitespace-pre">{text}</Text>
                    {record.source_origin && SOURCE_ORIGIN_LABELS[record.source_origin] && (
                        <div className="mt-0.5">
                            <Tag color={SOURCE_ORIGIN_LABELS[record.source_origin].color} className="text-[11px]">
                                {SOURCE_ORIGIN_LABELS[record.source_origin].label}
                            </Tag>
                        </div>
                    )}
                </div>
            ),
        },
        {
            title: 'Tên Thiết Bị',
            dataIndex: 'ten_vttb',
            render: (text: string, record: EquipmentRow) => (
                <div>
                    <div className="font-medium text-slate-800">{text}</div>
                    {record.ten_bv && <div className="text-xs text-teal-700">HIS: {record.ten_bv}</div>}
                    {record.asset_domain && DOMAIN_TAG_META[record.asset_domain] && (
                        <Tag color={DOMAIN_TAG_META[record.asset_domain].color} className="mt-1 text-[11px]">
                            {DOMAIN_TAG_META[record.asset_domain].label}
                        </Tag>
                    )}
                </div>
            ),
        },
        {
            title: 'Serial / Mã máy BHYT',
            render: (_: unknown, record: EquipmentRow) => (
                <div className="text-xs space-y-0.5">
                    {record.serial && (
                        <div>
                            SN: <strong>{record.serial}</strong>
                        </div>
                    )}
                    {record.ma_may_bhyt && (
                        <div className="text-indigo-700 whitespace-pre">BHYT: {record.ma_may_bhyt}</div>
                    )}
                    {record.nguon_so_huu && (
                        <Tag color="cyan" className="text-[11px]">{record.nguon_so_huu}</Tag>
                    )}
                    {!record.serial && !record.ma_may_bhyt && <Text type="secondary">-</Text>}
                </div>
            ),
        },
        {
            title: 'QR Code',
            dataIndex: 'qr_code',
            width: 120,
            render: (text: string, record: EquipmentRow) => (
                <Tooltip title="Nhấn để xem và in mã QR">
                    <Tag
                        icon={<QrcodeOutlined />}
                        color="purple"
                        className="cursor-pointer hover:opacity-80"
                        onClick={() => {
                            setPrintingRecord(record);
                            setPrintModalOpen(true);
                        }}
                    >
                        {text.substring(0, 8)}...
                    </Tag>
                </Tooltip>
            ),
        },
        {
            title: 'Kho / Khoa',
            render: (_: unknown, record: EquipmentRow) => (
                <div className="text-xs">
                    <div className="font-medium">{record.warehouse?.name || '-'}</div>
                    <div className="text-slate-500">{record.warehouse?.department?.ten_khoa || ''}</div>
                </div>
            ),
        },
        {
            title: 'SL Tồn',
            dataIndex: 'quantity',
            width: 80,
            align: 'center' as const,
            render: (qty: number) => <Tag color="geekblue" className="font-semibold">{qty}</Tag>,
        },
        {
            title: 'Trạng thái',
            dataIndex: 'status',
            width: 120,
            render: (status: string) => {
                const map: Record<string, { color: string; text: string }> = {
                    TRONG_KHO: { color: 'blue', text: 'Trong kho' },
                    DANG_SU_DUNG: { color: 'green', text: 'Đang sử dụng' },
                    BAO_HONG: { color: 'orange', text: 'Báo hỏng' },
                    THANH_LY: { color: 'red', text: 'Thanh lý' },
                };
                const meta = map[status] || { color: 'default', text: status };
                return <Tag color={meta.color}>{meta.text}</Tag>;
            },
        },
        {
            title: 'Thao tác',
            width: 210,
            render: (_: unknown, record: EquipmentRow) => (
                <Space size={4} wrap>
                    <Tooltip title="Xem Sổ cái & Bảo trì">
                        <Button
                            type="text"
                            size="small"
                            icon={<HistoryOutlined />}
                            onClick={() => setLedgerEquipmentId(record.id)}
                        />
                    </Tooltip>
                    <Tooltip title="In tem mã QR">
                        <Button
                            type="text"
                            size="small"
                            className="text-purple-600"
                            icon={<PrinterOutlined />}
                            onClick={() => {
                                setPrintingRecord(record);
                                setPrintModalOpen(true);
                            }}
                        />
                    </Tooltip>
                    {isManager && record.quantity > 0 && record.status !== 'THANH_LY' && (
                        <Tooltip title="Chuyển kho nhanh">
                            <Button
                                type="text"
                                size="small"
                                className="text-cyan-600"
                                icon={<SwapOutlined />}
                                onClick={() => setTransferTarget(record)}
                            />
                        </Tooltip>
                    )}
                    {record.status !== 'BAO_HONG' && record.status !== 'THANH_LY' && (
                        <Tooltip title="Báo hỏng thiết bị">
                            <Button
                                type="text"
                                size="small"
                                className="text-orange-600"
                                icon={<ExclamationCircleOutlined />}
                                onClick={() => {
                                    setBrokenTarget(record);
                                    setBrokenReason('');
                                }}
                            />
                        </Tooltip>
                    )}
                    {isManager && (
                        <>
                            <Tooltip title="Sửa hồ sơ">
                                <Button
                                    type="text"
                                    size="small"
                                    className="text-blue-600"
                                    icon={<EditOutlined />}
                                    onClick={() => {
                                        setEditingRecord(record);
                                        setEditModalOpen(true);
                                    }}
                                />
                            </Tooltip>
                            <Popconfirm
                                title="Xóa mềm thiết bị này? (Lưu bản sao vào DataDeleteSnapshot)"
                                onConfirm={() => handleDeleteEquipment(record.id)}
                                okText="Xóa"
                                cancelText="Hủy"
                            >
                                <Button type="text" size="small" danger icon={<DeleteOutlined />} />
                            </Popconfirm>
                        </>
                    )}
                </Space>
            ),
        },
    ];

    return (
        <div className="p-6 space-y-4 bg-slate-50 min-h-screen">
            <div className="flex flex-wrap justify-between items-center gap-3">
                <div>
                    <Title level={3} className="!mb-0 text-slate-800">
                        <DatabaseOutlined className="mr-2 text-blue-600" />
                        Quản lý Kho & Thiết bị theo Khoa
                    </Title>
                    <Space size={8} className="mt-1">
                        <Tag color={isManager ? 'blue' : 'green'}>
                            {isManager
                                ? 'Phạm vi: Toàn bệnh viện (Quản lý Thiết bị)'
                                : `Phạm vi: ${userTenKhoa || userMaKhoa || 'Khoa phòng'}`}
                        </Tag>
                        {isYearLocked && <Tag color="purple">Năm {selectedYear} đã chốt sổ</Tag>}
                    </Space>
                </div>

                <Space wrap>
                    <Link href="/equipment-management/catalog">
                        <Button icon={<ApartmentOutlined />}>Danh mục chuẩn</Button>
                    </Link>
                    {isManager && (
                        <>
                            <Link href="/equipment-management/import-vouchers/create">
                                <Button type="primary" icon={<FileAddOutlined />} className="bg-blue-600">
                                    Lập Phiếu Nhập kho
                                </Button>
                            </Link>
                            <Link href="/equipment-management/export-vouchers/create">
                                <Button icon={<SwapOutlined />} className="border-orange-500 text-orange-600">
                                    Chuyển kho / Xuất kho
                                </Button>
                            </Link>
                        </>
                    )}
                    <EquipmentInventorySyncButton
                        departments={departments}
                        defaultMaKhoa={userMaKhoa}
                        isAdmin={isAdmin}
                    />
                </Space>
            </div>

            <Row gutter={[12, 12]}>
                <Col xs={12} md={6}>
                    <Card size="small" className="border-slate-200 shadow-sm">
                        <Statistic
                            title={`Tồn đầu năm ${selectedYear}`}
                            value={kpiSummary.ton_dau}
                            styles={{ content: { color: '#6d28d9', fontWeight: 700 } }}
                        />
                    </Card>
                </Col>
                <Col xs={12} md={6}>
                    <Card size="small" className="border-slate-200 shadow-sm">
                        <Statistic
                            title="Tổng nhập trong kỳ"
                            value={kpiSummary.nhap_trong_ky}
                            styles={{ content: { color: '#16a34a', fontWeight: 700 } }}
                        />
                    </Card>
                </Col>
                <Col xs={12} md={6}>
                    <Card size="small" className="border-slate-200 shadow-sm">
                        <Statistic
                            title="Tổng xuất / chuyển đi"
                            value={kpiSummary.xuat_trong_ky}
                            styles={{ content: { color: '#ea580c', fontWeight: 700 } }}
                        />
                    </Card>
                </Col>
                <Col xs={12} md={6}>
                    <Card size="small" className="border-slate-200 shadow-sm">
                        <Statistic
                            title="Số lượng còn lại"
                            value={kpiSummary.ton_cuoi}
                            styles={{ content: { color: '#2563eb', fontWeight: 700 } }}
                        />
                    </Card>
                </Col>
            </Row>

            <Card size="small" className="border-slate-200 shadow-sm">
                <div className="flex flex-wrap gap-2 mb-4">
                    <Select
                        value={selectedYear}
                        onChange={(v) => {
                            setSelectedYear(v);
                            setNxtPage(1);
                        }}
                        className="w-28"
                        options={availableYears.map((y) => ({ value: y, label: `Năm ${y}` }))}
                    />
                    <Select
                        showSearch
                        optionFilterProp="label"
                        disabled={!isManager && Boolean(userMaKhoa)}
                        value={selectedDepartment}
                        onChange={(v) => {
                            setSelectedDepartment(v);
                            setSelectedWarehouse('ALL');
                            setNxtPage(1);
                            setEqPage(1);
                        }}
                        className="w-56"
                        options={[
                            ...(isManager ? [{ value: 'ALL', label: 'Tất cả Khoa / Phòng' }] : []),
                            ...departments.map((d) => ({ value: d.ma_khoa, label: d.ten_khoa })),
                        ]}
                    />
                    <Select
                        showSearch
                        optionFilterProp="label"
                        value={selectedWarehouse}
                        onChange={(v) => {
                            setSelectedWarehouse(v);
                            setNxtPage(1);
                            setEqPage(1);
                        }}
                        className="w-52"
                        options={[
                            { value: 'ALL', label: 'Tất cả Kho lưu trữ' },
                            ...visibleWarehouses.map((w) => ({ value: w.id, label: w.name })),
                        ]}
                    />
                    <Select
                        value={selectedDomain}
                        onChange={(v) => {
                            setSelectedDomain(v);
                            setNxtPage(1);
                            setEqPage(1);
                        }}
                        className="w-48"
                        options={DOMAIN_OPTIONS}
                    />
                    {activeTab === 'detail_items' && (
                        <Select
                            value={selectedStatus}
                            onChange={(v) => {
                                setSelectedStatus(v);
                                setEqPage(1);
                            }}
                            className="w-40"
                            options={[
                                { value: 'ALL', label: 'Mọi trạng thái' },
                                { value: 'TRONG_KHO', label: 'Trong kho' },
                                { value: 'DANG_SU_DUNG', label: 'Đang sử dụng' },
                                { value: 'BAO_HONG', label: 'Báo hỏng' },
                                { value: 'THANH_LY', label: 'Thanh lý' },
                            ]}
                        />
                    )}
                    <Input
                        allowClear
                        placeholder="Tìm tên TB, tên HIS, mã BHYT, serial..."
                        prefix={<SearchOutlined className="text-slate-400" />}
                        value={searchText}
                        onChange={(e) => {
                            setSearchText(e.target.value);
                            setNxtPage(1);
                            setEqPage(1);
                        }}
                        className="w-64"
                    />
                </div>

                <Tabs
                    type="card"
                    activeKey={activeTab}
                    onChange={setActiveTab}
                    items={[
                        {
                            key: 'stock_summary',
                            label: (
                                <span>
                                    <BarChartOutlined className="mr-1.5" />
                                    Tồn đầu – Nhập – Xuất – Còn lại ({nxtTotal})
                                </span>
                            ),
                            children: (
                                <div className="space-y-3">
                                    <Alert
                                        type="info"
                                        showIcon
                                        title="Số liệu tổng hợp trực tiếp từ Sổ cái biến động (EquipmentStockLedger) và Bảng chốt kỳ năm (EquipmentPeriodBalance)."
                                    />
                                    <Table<NxtSummaryRow>
                                        size="small"
                                        bordered
                                        rowKey="row_key"
                                        loading={nxtLoading}
                                        dataSource={nxtRows}
                                        columns={nxtColumns}
                                        pagination={{
                                            current: nxtPage,
                                            pageSize: nxtPageSize,
                                            total: nxtTotal,
                                            showSizeChanger: true,
                                            onChange: (p, ps) => {
                                                setNxtPage(p);
                                                setNxtPageSize(ps);
                                            },
                                        }}
                                    />
                                </div>
                            ),
                        },
                        {
                            key: 'detail_items',
                            label: (
                                <span>
                                    <DatabaseOutlined className="mr-1.5" />
                                    Chi tiết Thiết bị & Mã QR ({eqTotal})
                                </span>
                            ),
                            children: (
                                <Table<EquipmentRow>
                                    size="small"
                                    bordered
                                    rowKey="id"
                                    loading={eqLoading}
                                    dataSource={eqRows}
                                    columns={eqColumns}
                                    pagination={{
                                        current: eqPage,
                                        pageSize: eqPageSize,
                                        total: eqTotal,
                                        showSizeChanger: true,
                                        onChange: (p, ps) => {
                                            setEqPage(p);
                                            setEqPageSize(ps);
                                        },
                                    }}
                                />
                            ),
                        },
                    ]}
                />
            </Card>

            {editModalOpen && (
                <EquipmentModal
                    open={editModalOpen}
                    onClose={() => setEditModalOpen(false)}
                    onSuccess={() => {
                        setEditModalOpen(false);
                        fetchEquipmentList();
                        fetchNxtSummary();
                    }}
                    equipmentData={editingRecord}
                />
            )}

            {printModalOpen && (
                <PrintQRCodeModal
                    open={printModalOpen}
                    onClose={() => setPrintModalOpen(false)}
                    equipment={printingRecord}
                />
            )}

            <EquipmentLedgerDrawer
                open={Boolean(ledgerEquipmentId)}
                equipmentId={ledgerEquipmentId}
                onClose={() => setLedgerEquipmentId(null)}
            />

            <QuickTransferModal
                open={Boolean(transferTarget)}
                equipment={transferTarget}
                warehouses={warehouses}
                onClose={() => setTransferTarget(null)}
                onSuccess={() => {
                    setTransferTarget(null);
                    fetchEquipmentList();
                    fetchNxtSummary();
                }}
            />

            <Modal
                title={`Báo hỏng thiết bị: ${brokenTarget?.ten_vttb || ''}`}
                open={Boolean(brokenTarget)}
                onCancel={() => setBrokenTarget(null)}
                onOk={handleReportBroken}
                confirmLoading={reportingBroken}
                okText="Ghi nhận Báo hỏng"
                cancelText="Hủy"
            >
                <Input.TextArea
                    rows={3}
                    placeholder="Mô tả tình trạng hư hỏng của thiết bị..."
                    value={brokenReason}
                    onChange={(e) => setBrokenReason(e.target.value)}
                />
            </Modal>
        </div>
    );
}
