'use client';

import React, { useCallback, useEffect, useState } from 'react';
import {
    Alert,
    Button,
    Card,
    Col,
    DatePicker,
    Input,
    Popconfirm,
    Row,
    Select,
    Space,
    Statistic,
    Switch,
    Table,
    Tabs,
    Tag,
    Typography,
    message,
} from 'antd';
import {
    BarChartOutlined,
    CheckCircleOutlined,
    DownloadOutlined,
    LockOutlined,
    SearchOutlined,
    UnlockOutlined,
} from '@ant-design/icons';
import type { Dayjs } from 'dayjs';
import * as XLSX from 'xlsx';

const { Title, Text } = Typography;
const { RangePicker } = DatePicker;

interface DepartmentOption {
    ma_khoa: string;
    ten_khoa: string;
}

interface WarehouseOption {
    id: string;
    name: string;
    department_id: string;
}

interface NxtReportRow {
    row_key: string;
    warehouse_name: string;
    ten_khoa: string;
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

interface LockHistoryRow {
    fiscal_year: number;
    is_locked: boolean;
    record_count: number;
}

export default function InventoryReportPage() {
    const currentYear = new Date().getFullYear();

    const [activeTab, setActiveTab] = useState('nxt');
    const [loading, setLoading] = useState(false);
    const [closingLoading, setClosingLoading] = useState(false);

    const [isAdmin, setIsAdmin] = useState(false);
    const [isManager, setIsManager] = useState(false);
    const [userMaKhoa, setUserMaKhoa] = useState<string | null>(null);
    const [departments, setDepartments] = useState<DepartmentOption[]>([]);
    const [warehouses, setWarehouses] = useState<WarehouseOption[]>([]);
    const [availableYears, setAvailableYears] = useState<number[]>([currentYear, 2026, 2027]);

    const [selectedYear, setSelectedYear] = useState<number>(currentYear);
    const [dateRange, setDateRange] = useState<[Dayjs | null, Dayjs | null] | null>(null);
    const [selectedDepartment, setSelectedDepartment] = useState<string>('ALL');
    const [selectedWarehouse, setSelectedWarehouse] = useState<string>('ALL');
    const [selectedDomain, setSelectedDomain] = useState<string>('ALL');
    const [groupByWarehouse, setGroupByWarehouse] = useState<boolean>(true);
    const [searchText, setSearchText] = useState<string>('');

    const [rows, setRows] = useState<NxtReportRow[]>([]);
    const [isYearLocked, setIsYearLocked] = useState(false);
    const [summary, setSummary] = useState({
        ton_dau: 0,
        nhap_trong_ky: 0,
        xuat_trong_ky: 0,
        ton_cuoi: 0,
        gia_tri_ton_cuoi: 0,
    });
    const [lockHistory, setLockHistory] = useState<LockHistoryRow[]>([]);

    useEffect(() => {
        const init = async () => {
            try {
                const res = await fetch('/api/equipment-management/context');
                if (res.ok) {
                    const data = await res.json();
                    const ctx = data.userContext || {};
                    setIsAdmin(Boolean(ctx.isAdmin));
                    setIsManager(Boolean(ctx.isEquipmentManager));
                    setUserMaKhoa(ctx.ma_khoa || null);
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
                message.error('Lỗi tải ngữ cảnh báo cáo');
            }
        };
        init();
    }, []);

    const fetchReport = useCallback(async () => {
        setLoading(true);
        try {
            const params = new URLSearchParams({
                includeMeta: 'true',
                fiscalYear: String(selectedYear),
                groupByWarehouse: String(groupByWarehouse),
            });
            if (dateRange && dateRange[0] && dateRange[1]) {
                params.set('startDate', dateRange[0].format('YYYY-MM-DD'));
                params.set('endDate', dateRange[1].format('YYYY-MM-DD'));
            }
            if (selectedDepartment !== 'ALL') params.set('department_id', selectedDepartment);
            if (selectedWarehouse !== 'ALL') params.set('warehouse_id', selectedWarehouse);
            if (selectedDomain !== 'ALL') params.set('asset_domain', selectedDomain);
            if (searchText.trim()) params.set('search', searchText.trim());

            const res = await fetch(`/api/reports/inventory?${params.toString()}`);
            if (res.ok) {
                const data = await res.json();
                setRows(data.items || []);
                setIsYearLocked(Boolean(data.isYearLocked));
                if (data.summary) setSummary(data.summary);
            } else {
                const err = await res.json().catch(() => ({}));
                message.error(err.error || 'Lỗi tải báo cáo NXT');
            }
        } finally {
            setLoading(false);
        }
    }, [
        selectedYear,
        dateRange,
        selectedDepartment,
        selectedWarehouse,
        selectedDomain,
        groupByWarehouse,
        searchText,
    ]);

    const fetchLockHistory = useCallback(async () => {
        try {
            const res = await fetch(`/api/equipment-management/period-close?fiscalYear=${selectedYear}`);
            if (res.ok) {
                const data = await res.json();
                setLockHistory(data.lockHistory || []);
            }
        } catch {
            // ignore
        }
    }, [selectedYear]);

    useEffect(() => {
        fetchReport();
        fetchLockHistory();
    }, [fetchReport, fetchLockHistory]);

    const handlePeriodClose = async (action: 'LOCK_AND_CARRY_FORWARD' | 'UNLOCK', year: number) => {
        setClosingLoading(true);
        try {
            const res = await fetch('/api/equipment-management/period-close', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ fiscalYear: year, action }),
            });
            const data = await res.json().catch(() => ({}));
            if (res.ok) {
                message.success(data.message);
                fetchReport();
                fetchLockHistory();
            } else {
                message.error(data.error || 'Không thể thực hiện thao tác chốt kỳ');
            }
        } finally {
            setClosingLoading(false);
        }
    };

    const handleExportExcel = () => {
        if (rows.length === 0) return;
        const sheetData = rows.map((r, idx) => ({
            STT: idx + 1,
            'Kho / Vị trí': r.warehouse_name,
            'Khoa / Phòng': r.ten_khoa,
            'Mảng chuyên môn': r.asset_domain || '',
            'Tên thiết bị chuẩn': r.ten_vttb,
            'Tên HIS': r.ten_bv || '',
            'Mã máy BHYT': r.ma_may_bhyt || '',
            ĐVT: r.don_vi,
            'Tồn đầu kỳ': r.ton_dau,
            'Nhập mới': r.nhap_moi,
            'Nhận chuyển kho': r.nhap_chuyen_kho,
            'Xuất chuyển kho': r.xuat_chuyen_kho,
            'Xuất thanh lý / Trả NCC': r.xuat_thanh_ly,
            'Tồn cuối kỳ': r.ton_cuoi,
            'Giá trị còn lại': r.gia_tri_ton_cuoi,
        }));
        const ws = XLSX.utils.json_to_sheet(sheetData);
        const wb = XLSX.utils.book_new();
        XLSX.utils.book_append_sheet(wb, ws, `NXT_${selectedYear}`);
        XLSX.writeFile(wb, `Bao_cao_NXT_ThietBi_${selectedYear}.xlsx`);
    };

    const visibleWarehouses = warehouses.filter(
        (w) => selectedDepartment === 'ALL' || w.department_id === selectedDepartment
    );

    const columns = [
        {
            title: 'STT',
            width: 55,
            align: 'center' as const,
            render: (_: unknown, __: NxtReportRow, idx: number) => idx + 1,
        },
        ...(groupByWarehouse
            ? [
                  {
                      title: 'Kho / Khoa phòng',
                      key: 'wh',
                      width: 200,
                      render: (_: unknown, r: NxtReportRow) => (
                          <div>
                              <div className="font-medium">{r.warehouse_name}</div>
                              <div className="text-xs text-slate-500">{r.ten_khoa}</div>
                          </div>
                      ),
                  },
              ]
            : []),
        {
            title: 'Tên Thiết Bị / Vật Tư',
            key: 'ten_vttb',
            render: (_: unknown, r: NxtReportRow) => (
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
        { title: 'ĐVT', dataIndex: 'don_vi', align: 'center' as const, width: 70 },
        {
            title: 'Tồn đầu',
            dataIndex: 'ton_dau',
            align: 'right' as const,
            width: 90,
            render: (v: number) => v.toLocaleString('vi-VN'),
        },
        {
            title: 'Nhập mới',
            dataIndex: 'nhap_moi',
            align: 'right' as const,
            width: 90,
            render: (v: number) => <span className="text-green-600">{v.toLocaleString('vi-VN')}</span>,
        },
        {
            title: 'Nhận CK',
            dataIndex: 'nhap_chuyen_kho',
            align: 'right' as const,
            width: 90,
            render: (v: number) => <span className="text-cyan-600">{v.toLocaleString('vi-VN')}</span>,
        },
        {
            title: 'Xuất CK',
            dataIndex: 'xuat_chuyen_kho',
            align: 'right' as const,
            width: 90,
            render: (v: number) => <span className="text-orange-600">{v.toLocaleString('vi-VN')}</span>,
        },
        {
            title: 'Thanh lý/Trả',
            dataIndex: 'xuat_thanh_ly',
            align: 'right' as const,
            width: 105,
            render: (v: number) => <span className="text-red-600">{v.toLocaleString('vi-VN')}</span>,
        },
        {
            title: 'Tồn cuối',
            dataIndex: 'ton_cuoi',
            align: 'right' as const,
            width: 95,
            render: (v: number) => (
                <strong className="text-blue-700">{v.toLocaleString('vi-VN')}</strong>
            ),
        },
        {
            title: 'Giá trị tồn',
            dataIndex: 'gia_tri_ton_cuoi',
            align: 'right' as const,
            width: 125,
            render: (v: number) => (v > 0 ? v.toLocaleString('vi-VN') : '-'),
        },
    ];

    return (
        <div className="p-6 bg-slate-50 min-h-screen space-y-4">
            <div className="flex flex-wrap justify-between items-center gap-3">
                <div>
                    <Title level={3} className="!mb-0 text-slate-800">
                        Báo Cáo Nhập – Xuất – Tồn & Chốt Sổ Kỳ Năm
                    </Title>
                    <Text type="secondary">
                        Dữ liệu tính từ Sổ cái biến động (EquipmentStockLedger) và Bảng chốt tồn kỳ (EquipmentPeriodBalance)
                    </Text>
                </div>
                {isYearLocked && <Tag color="purple" icon={<LockOutlined />}>Kỳ năm {selectedYear} đã khóa sổ</Tag>}
            </div>

            <Row gutter={[12, 12]}>
                <Col xs={12} md={6}>
                    <Card size="small">
                        <Statistic title="Tổng Tồn đầu" value={summary.ton_dau} />
                    </Card>
                </Col>
                <Col xs={12} md={6}>
                    <Card size="small">
                        <Statistic
                            title="Tổng Nhập trong kỳ"
                            value={summary.nhap_trong_ky}
                            styles={{ content: { color: '#16a34a' } }}
                        />
                    </Card>
                </Col>
                <Col xs={12} md={6}>
                    <Card size="small">
                        <Statistic
                            title="Tổng Xuất trong kỳ"
                            value={summary.xuat_trong_ky}
                            styles={{ content: { color: '#ea580c' } }}
                        />
                    </Card>
                </Col>
                <Col xs={12} md={6}>
                    <Card size="small">
                        <Statistic
                            title="Tổng Tồn cuối kỳ"
                            value={summary.ton_cuoi}
                            styles={{ content: { color: '#2563eb', fontWeight: 700 } }}
                        />
                    </Card>
                </Col>
            </Row>

            <Card size="small" className="shadow-sm border-slate-200">
                <Tabs
                    type="card"
                    activeKey={activeTab}
                    onChange={setActiveTab}
                    items={[
                        {
                            key: 'nxt',
                            label: (
                                <span>
                                    <BarChartOutlined className="mr-1.5" />
                                    Báo cáo Nhập – Xuất – Tồn ({rows.length})
                                </span>
                            ),
                            children: (
                                <div className="space-y-4">
                                    <div className="flex flex-wrap gap-2 items-center">
                                        <Select
                                            value={selectedYear}
                                            onChange={setSelectedYear}
                                            className="w-28"
                                            options={availableYears.map((y) => ({ value: y, label: `Năm ${y}` }))}
                                        />
                                        <RangePicker
                                            format="DD/MM/YYYY"
                                            value={dateRange}
                                            onChange={(dates) => setDateRange(dates)}
                                            placeholder={['Từ ngày (tùy chọn)', 'Đến ngày']}
                                        />
                                        <Select
                                            showSearch
                                            optionFilterProp="label"
                                            disabled={!isManager && Boolean(userMaKhoa)}
                                            value={selectedDepartment}
                                            onChange={(v) => {
                                                setSelectedDepartment(v);
                                                setSelectedWarehouse('ALL');
                                            }}
                                            className="w-52"
                                            options={[
                                                ...(isManager ? [{ value: 'ALL', label: 'Tất cả Khoa/Phòng' }] : []),
                                                ...departments.map((d) => ({ value: d.ma_khoa, label: d.ten_khoa })),
                                            ]}
                                        />
                                        <Select
                                            showSearch
                                            optionFilterProp="label"
                                            value={selectedWarehouse}
                                            onChange={setSelectedWarehouse}
                                            className="w-48"
                                            options={[
                                                { value: 'ALL', label: 'Tất cả Kho' },
                                                ...visibleWarehouses.map((w) => ({ value: w.id, label: w.name })),
                                            ]}
                                        />
                                        <Select
                                            value={selectedDomain}
                                            onChange={setSelectedDomain}
                                            className="w-44"
                                            options={[
                                                { value: 'ALL', label: 'Mọi mảng' },
                                                { value: 'VTYT', label: 'VTYT' },
                                                { value: 'CNTT', label: 'CNTT' },
                                                { value: 'HANH_CHINH', label: 'Hành chính' },
                                            ]}
                                        />
                                        <Input
                                            allowClear
                                            prefix={<SearchOutlined className="text-slate-400" />}
                                            placeholder="Tìm tên TB, HIS, mã BHYT..."
                                            value={searchText}
                                            onChange={(e) => setSearchText(e.target.value)}
                                            className="w-56"
                                        />
                                        <Space size={6}>
                                            <Switch
                                                checked={groupByWarehouse}
                                                onChange={setGroupByWarehouse}
                                            />
                                            <Text className="text-xs">Tách theo từng Kho</Text>
                                        </Space>
                                        <Button
                                            icon={<DownloadOutlined />}
                                            disabled={rows.length === 0}
                                            onClick={handleExportExcel}
                                            className="bg-green-600 text-white"
                                        >
                                            Xuất Excel
                                        </Button>
                                    </div>

                                    <Table<NxtReportRow>
                                        size="small"
                                        bordered
                                        rowKey="row_key"
                                        loading={loading}
                                        dataSource={rows}
                                        columns={columns}
                                        pagination={{ pageSize: 25, showSizeChanger: true }}
                                    />
                                </div>
                            ),
                        },
                        {
                            key: 'period_close',
                            label: (
                                <span>
                                    <LockOutlined className="mr-1.5" />
                                    Chốt sổ cuối năm & Kết chuyển Tồn đầu
                                </span>
                            ),
                            children: (
                                <div className="space-y-4">
                                    <Alert
                                        type="info"
                                        showIcon
                                        title={`Cơ chế khóa sổ dài hạn giúp báo cáo chạy ổn định qua 10+ năm`}
                                        description={`Khi Chốt sổ năm ${selectedYear}, toàn bộ Tồn cuối kỳ của từng Kho sẽ được đóng băng vào bảng EquipmentPeriodBalance và tự động kết chuyển thành Tồn đầu năm ${selectedYear + 1}. Các phiếu nhập/xuất thuộc năm đã khóa sẽ bị chặn sửa đổi để bảo toàn số liệu kế toán.`}
                                    />

                                    {isManager && (
                                        <Space>
                                            <Select
                                                value={selectedYear}
                                                onChange={setSelectedYear}
                                                className="w-32"
                                                options={availableYears.map((y) => ({
                                                    value: y,
                                                    label: `Năm ${y}`,
                                                }))}
                                            />
                                            <Popconfirm
                                                title={`Chốt sổ năm ${selectedYear} và chuyển tồn cuối sang Tồn đầu năm ${selectedYear + 1}?`}
                                                onConfirm={() =>
                                                    handlePeriodClose('LOCK_AND_CARRY_FORWARD', selectedYear)
                                                }
                                                okText="Xác nhận Chốt sổ"
                                                cancelText="Hủy"
                                            >
                                                <Button
                                                    type="primary"
                                                    icon={<CheckCircleOutlined />}
                                                    loading={closingLoading}
                                                    className="bg-purple-700"
                                                >
                                                    Chốt sổ năm {selectedYear} → Kết chuyển {selectedYear + 1}
                                                </Button>
                                            </Popconfirm>

                                            {isAdmin && isYearLocked && (
                                                <Popconfirm
                                                    title={`Mở khóa sổ năm ${selectedYear}? (Chỉ dùng khi cần điều chỉnh khẩn cấp)`}
                                                    onConfirm={() => handlePeriodClose('UNLOCK', selectedYear)}
                                                    okText="Mở khóa"
                                                    cancelText="Hủy"
                                                >
                                                    <Button danger icon={<UnlockOutlined />} loading={closingLoading}>
                                                        Mở khóa năm {selectedYear}
                                                    </Button>
                                                </Popconfirm>
                                            )}
                                        </Space>
                                    )}

                                    <Table<LockHistoryRow>
                                        size="small"
                                        bordered
                                        rowKey={(r) => `${r.fiscal_year}_${String(r.is_locked)}`}
                                        pagination={false}
                                        dataSource={lockHistory}
                                        columns={[
                                            { title: 'Năm tài chính', dataIndex: 'fiscal_year', width: 150 },
                                            {
                                                title: 'Trạng thái sổ',
                                                dataIndex: 'is_locked',
                                                width: 180,
                                                render: (locked: boolean) =>
                                                    locked ? (
                                                        <Tag color="purple" icon={<LockOutlined />}>Đã khóa sổ</Tag>
                                                    ) : (
                                                        <Tag color="green">Đang mở (Kết chuyển)</Tag>
                                                    ),
                                            },
                                            {
                                                title: 'Số mặt hàng tồn kỳ đã ghi',
                                                dataIndex: 'record_count',
                                            },
                                        ]}
                                    />
                                </div>
                            ),
                        },
                    ]}
                />
            </Card>
        </div>
    );
}
