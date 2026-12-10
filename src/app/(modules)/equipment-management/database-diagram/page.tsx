'use client';

import React, { useEffect, useRef, useState } from 'react';
import { Button, Card, Input, Space, Table, Tabs, Tag, Typography, Alert } from 'antd';
import {
    ApartmentOutlined,
    DatabaseOutlined,
    NodeIndexOutlined,
    ReloadOutlined,
    SearchOutlined,
    TableOutlined,
} from '@ant-design/icons';
import mermaid from 'mermaid';

const { Title, Text } = Typography;

const FLOW_DIAGRAM = `
flowchart LR
    M06["Mau06Catalog (BHYT - Read Only)"] -->|"Dong bo danh muc VTYT"| CAT["AssetInventoryCatalog (Danh muc chuan: VTYT, CNTT, HC)"]
    CAT -->|"Chuan hoa & gom 42 khoa"| INV["AssetInventorySession & Item (Kiem ke theo nam)"]
    CAT -->|"Chon mau khi nhap kho"| VOUCHER["InventoryVoucher (Phieu Nhap / Xuat / Chuyen kho)"]
    INV -->|"Keo vao Bang Tam (CNTT / VTYT / HC)"| STAGING["AssetEquipmentStaging (Lam sach truoc khi vao Kho)"]
    STAGING -->|"Chot ton dau vao Kho khoa"| EQ["Equipment & Warehouse (Thiet bi tai Kho khoa)"]
    VOUCHER -->|"Nhap moi / Chuyen kho / Xuat dung"| EQ
    EQ -->|"Ghi bien dong bat bien"| LEDGER["EquipmentStockLedger (So cai Nhap - Xuat - Ton)"]
    STAGING -->|"Ghi ton dau nam"| LEDGER
    LEDGER -->|"Khoa so cuoi nam"| BAL["EquipmentPeriodBalance (Chot ky 10+ nam)"]
    BAL -->|"Chuyen ton dau sang nam sau"| INV
    EQ -->|"Bao hong / Sua chua"| MAINT["MaintenanceLog"]
`;

const CORE_ER_DIAGRAM = `
erDiagram
    Department ||--o{ Warehouse : "quan ly kho"
    Department ||--o{ Staff : "nhan su"
    Staff ||--o{ Warehouse : "thu kho"
    Warehouse ||--o{ Equipment : "luu tru"
    Warehouse ||--o{ InventoryVoucher : "tu kho (from_warehouse_id)"
    Warehouse ||--o{ InventoryVoucher : "den kho (to_warehouse_id)"
    Warehouse ||--o{ EquipmentStockLedger : "bien dong kho"
    Warehouse ||--o{ EquipmentPeriodBalance : "chot ton ky"
    AssetInventoryCatalog ||--o{ Equipment : "phan nhom chuan"
    AssetInventoryCatalog ||--o{ InventoryVoucherDetail : "chi tiet danh muc"
    AssetInventoryCatalog ||--o{ EquipmentStockLedger : "theo doi so cai"
    AssetInventoryCatalog ||--o{ EquipmentPeriodBalance : "chot ton danh muc"
    InventoryVoucher ||--o{ InventoryVoucherDetail : "chi tiet phieu"
    InventoryVoucher ||--o{ Equipment : "sinh ra (voucher_id)"
    InventoryVoucher ||--o{ EquipmentStockLedger : "ghi so cai"
    Equipment ||--o{ InventoryVoucherDetail : "chi tiet xuat/chuyen"
    Equipment ||--o{ EquipmentStockLedger : "nhat ky thiet bi"
    Equipment ||--o{ MaintenanceLog : "bao tri"
    SystemCategory ||--o{ Equipment : "phan loai"

    Department {
        String ma_khoa PK
        String ten_khoa
        String type
    }

    Warehouse {
        String id PK
        String code UK
        String name
        String department_id FK
        String warehouse_type
        String storekeeper_id FK
        String status
    }

    Equipment {
        String id PK
        String ma_vttb UK
        String catalog_id FK
        String asset_domain
        String source_origin
        String ten_vttb
        String ten_bv
        String ma_may_bhyt
        String nguon_so_huu
        String so_luu_hanh
        String mau06_id
        String qr_code UK
        String serial
        Int opening_quantity
        Int quantity
        String status
        Boolean is_deleted
        String warehouse_id FK
        String voucher_id FK
    }

    InventoryVoucher {
        String id PK
        String voucher_code UK
        Int fiscal_year
        String type
        String sub_type
        String from_warehouse_id FK
        String to_warehouse_id FK
        String status
        String approved_by
        DateTime approved_at
        Boolean is_deleted
    }

    InventoryVoucherDetail {
        String id PK
        String voucher_id FK
        String catalog_id FK
        String equipment_id FK
        String asset_domain
        String ten_vttb
        String ma_may_bhyt
        Int quantity
        Float dongia
        Float dongia_vat
        Float thanh_tien
    }

    EquipmentStockLedger {
        String id PK
        Int fiscal_year
        DateTime tx_date
        String warehouse_id FK
        String catalog_id FK
        String equipment_id FK
        String voucher_id FK
        String movement_type
        Int qty_in
        Int qty_out
        Int qty_change
    }

    EquipmentPeriodBalance {
        String id PK
        Int fiscal_year
        String warehouse_id FK
        String catalog_id FK
        String item_key UK
        Int opening_qty
        Int total_in_qty
        Int total_out_qty
        Int closing_qty
        Float closing_value
        Boolean is_locked
    }

    MaintenanceLog {
        String id PK
        String equipment_id FK
        String issue_description
        String status
        DateTime reported_date
        DateTime resolved_date
        Float cost
    }

    SystemCategory {
        String id PK
        String type
        String code
        String name
    }
`;

const INVENTORY_ER_DIAGRAM = `
erDiagram
    Department ||--o{ AssetInventorySession : "bien ban kiem ke"
    Department ||--o{ AssetEquipmentStaging : "bang tam khoa"
    AssetInventoryTeam ||--o{ AssetInventoryTeamMember : "thanh vien"
    Staff ||--o{ AssetInventoryTeamMember : "tham gia doan"
    AssetInventoryTeam ||--o{ AssetInventorySession : "phu trach"
    AssetInventorySession ||--o{ AssetInventoryItem : "chi tiet kiem ke"
    AssetInventorySession ||--o{ AssetEquipmentStaging : "keo sang tam"
    AssetInventoryCatalog ||--o{ AssetInventoryItem : "chuan hoa ten"
    AssetInventoryCatalog ||--o{ AssetEquipmentStaging : "gan danh muc"
    AssetInventoryItem ||--o{ AssetEquipmentStaging : "dong tam"
    Equipment ||--o{ AssetInventoryItem : "lien ket 2 chieu"
    Mau06Catalog ||--o{ MachineLocationHistory : "vi tri khoa"

    AssetInventoryCatalog {
        String id PK
        String code UK
        String standard_name
        String ten_bv
        String ma_may_bhyt
        String serial
        String nguon_so_huu
        String ky_hieu
        String so_luu_hanh
        String mau06_id
        String loai_thiet_bi
        String vattu_hay_tb
        String ten_ketoan
        String asset_domain
        StringArray aliases
    }

    AssetInventoryTeam {
        String id PK
        Int inventory_year
        String team_code
        String team_name
        String decision_number
        DateTime decision_date
        StringArray assigned_departments
    }

    AssetInventoryTeamMember {
        String id PK
        String team_id FK
        String staff_id FK
        String title_prefix
        String full_name
        String position
        String department_name
        String role_in_team
    }

    AssetInventorySession {
        String id PK
        String ma_khoa FK
        Int inventory_year
        String batch_code
        String team_id FK
        String status
        Boolean is_locked
        DateTime synced_to_equipment_at
    }

    AssetInventoryItem {
        String id PK
        String session_id FK
        String catalog_id FK
        String equipment_id FK
        String asset_domain
        String ten_tscd
        Float kt_so_luong
        Float kk_so_luong
        Float cl_so_luong
        Boolean split_qr_on_sync
    }

    AssetEquipmentStaging {
        String id PK
        String session_id FK
        String inventory_item_id FK
        String ma_khoa FK
        String catalog_id FK
        String asset_domain
        String ten_goc
        String ten_vttb
        String ten_bv
        String ma_may_bhyt
        Int quantity
        String staging_status
        StringArray committed_equipment_ids
    }

    Mau06Catalog {
        String id PK
        String MA_MAY
        String TEN_TB
        String TEN_BV
        String KY_HIEU
        String CONGTY_SX
        String NUOC_SX
        Int NAM_SX
        String SO_LUU_HANH
        Boolean isActive
    }

    MachineLocationHistory {
        String id PK
        String ma_may
        String ma_khoa
        DateTime tu_ngay
        DateTime den_ngay
    }
`;

interface TableMetaRow {
    table: string;
    group: string;
    role: string;
    fields: string;
}

const TABLE_CATALOG_ROWS: TableMetaRow[] = [
    {
        table: 'Department',
        group: 'Core / Tổ chức',
        role: 'Danh mục 42 Khoa / Phòng toàn viện',
        fields: 'ma_khoa (PK), ten_khoa, type, ma_khoa_bv, ten_khoa_bv, ma_khoa_bhyt',
    },
    {
        table: 'Warehouse',
        group: 'Core / Kho',
        role: 'Kho chính và Kho riêng của từng Khoa/Phòng',
        fields: 'id (PK), code (UK), name, department_id (FK), warehouse_type, room, storekeeper_id (FK), status',
    },
    {
        table: 'Equipment',
        group: 'Core / Kho',
        role: 'Hồ sơ Thiết bị / Vật tư thực tế đang nằm trong Kho (hỗ trợ Soft Delete & FK Danh mục chuẩn)',
        fields: 'id (PK), ma_vttb (UK), catalog_id (FK?), asset_domain, source_origin, ten_vttb, ten_bv, ma_may_bhyt, nguon_so_huu, so_luu_hanh, mau06_id, qr_code (UK), serial, opening_quantity, quantity, dongia, status, is_deleted, warehouse_id (FK), voucher_id (FK)',
    },
    {
        table: 'InventoryVoucher',
        group: 'Core / Nhập-Xuất',
        role: 'Phiếu Nhập kho, Xuất sử dụng, Chuyển kho, Trả NCC (khóa bất biến sau khi duyệt)',
        fields: 'id (PK), voucher_code (UK), fiscal_year, type, sub_type, supplier_name, document_number, document_date, from_warehouse_id (FK), to_warehouse_id (FK), status, approved_by, approved_at, is_deleted',
    },
    {
        table: 'InventoryVoucherDetail',
        group: 'Core / Nhập-Xuất',
        role: 'Chi tiết mặt hàng của từng Phiếu Kho (kèm snapshot thông tin lịch sử)',
        fields: 'id (PK), voucher_id (FK), catalog_id (FK?), equipment_id (FK?), asset_domain, ten_vttb, ten_bv, ma_may_bhyt, nguon_so_huu, so_luu_hanh, quantity, dongia, vat, dongia_vat, thanh_tien, serial_numbers',
    },
    {
        table: 'EquipmentStockLedger',
        group: 'Core / Sổ cái NXT',
        role: 'Sổ cái biến động kho bất biến (ghi mọi giao dịch Tồn đầu, Nhập, Chuyển kho, Xuất dùng, Thanh lý)',
        fields: 'id (PK), fiscal_year, tx_date, warehouse_id (FK), catalog_id (FK?), equipment_id (FK?), voucher_id (FK?), movement_type, qty_in, qty_out, qty_change, unit_price, total_value, created_by',
    },
    {
        table: 'EquipmentPeriodBalance',
        group: 'Core / Chốt kỳ năm',
        role: 'Bảng chốt Tồn đầu / Tồn cuối từng năm theo Kho (tối ưu tốc độ truy vấn dài hạn 10+ năm)',
        fields: 'id (PK), fiscal_year, warehouse_id (FK), catalog_id (FK?), item_key (UK theo năm+kho), ten_vttb, opening_qty, total_in_qty, total_out_qty, closing_qty, closing_value, is_locked, locked_at, locked_by',
    },
    {
        table: 'MaintenanceLog',
        group: 'Core / Bảo trì',
        role: 'Nhật ký báo hỏng & sửa chữa / bảo trì thiết bị',
        fields: 'id (PK), equipment_id (FK), reported_by, reported_date, issue_description, handled_by, resolution_note, resolved_date, status, cost',
    },
    {
        table: 'DataDeleteSnapshot',
        group: 'Bảo vệ Dữ liệu',
        role: 'Kho lưu trữ bản sao nén Gzip tự động khi xóa/hủy dữ liệu để khôi phục khi cần',
        fields: 'id (PK), tableName, displayName, actionType, recordCount, payloadGzip, restorable, deletedByName, restoredAt, createdAt',
    },
    {
        table: 'SystemCategory',
        group: 'Danh mục Hệ thống',
        role: 'Danh mục dùng chung (Phân loại TB, Nhóm TB, Loại TB, ĐVT, Hãng SX, Nước SX, Loại máy...)',
        fields: 'id (PK), type, code, name, description, bhyt_code, isActive, parentId',
    },
    {
        table: 'Mau06Catalog',
        group: 'Mẫu 06 BHYT (Read-Only)',
        role: 'Danh mục máy móc thiết bị y tế theo chuẩn Mẫu 06 BHYT',
        fields: 'id (PK), MA_MAY, TEN_TB, TEN_BV, KY_HIEU, CONGTY_SX, NUOC_SX, NAM_SX, NAM_SD, SO_LUU_HANH, loai_may_code, ma_dich_vu_thuc_hien, isActive',
    },
    {
        table: 'MachineLocationHistory',
        group: 'Mẫu 06 BHYT (Read-Only)',
        role: 'Lịch sử khoa phòng đặt máy theo MA_MAY',
        fields: 'id (PK), ma_may, ma_khoa, tu_ngay, den_ngay',
    },
    {
        table: 'AssetInventoryCatalog',
        group: 'Danh mục Chuẩn',
        role: 'Danh mục Thiết bị & Vật tư chuẩn toàn viện (VTYT, CNTT, Hành chính — chưa gắn Kho)',
        fields: 'id (PK), code (UK), standard_name, ten_bv, ma_may_bhyt, serial, nguon_so_huu, ky_hieu, hang_sx, nuoc_sx, nam_sx, so_luu_hanh, mau06_id, loai_thiet_bi, vattu_hay_tb, ten_ketoan, asset_domain, aliases[]',
    },
    {
        table: 'AssetInventoryTeam',
        group: 'Kiểm kê Tài sản',
        role: 'Đoàn kiểm kê theo năm, kèm số/ngày quyết định & khoa phụ trách',
        fields: 'id (PK), inventory_year, team_code, team_name, decision_number, decision_date, assigned_departments[], isActive',
    },
    {
        table: 'AssetInventoryTeamMember',
        group: 'Kiểm kê Tài sản',
        role: 'Danh sách thành viên trong từng Đoàn kiểm kê',
        fields: 'id (PK), team_id (FK), staff_id (FK), title_prefix, full_name, position, department_name, role_in_team, member_order',
    },
    {
        table: 'AssetInventorySession',
        group: 'Kiểm kê Tài sản',
        role: 'Biên bản kiểm kê của mỗi Khoa theo năm (hỗ trợ khóa sổ & đợt MAIN/AFTER_CLEAN)',
        fields: 'id (PK), ma_khoa (FK), inventory_year, batch_code, batch_name, team_id (FK), members (Json), source_type, status, is_locked, synced_to_equipment_at',
    },
    {
        table: 'AssetInventoryItem',
        group: 'Kiểm kê Tài sản',
        role: 'Chi tiết 17 cột tài sản trong Biên bản kiểm kê',
        fields: 'id (PK), session_id (FK), catalog_id (FK), equipment_id (FK), asset_domain, group_name, ten_tscd, model, serial_number, kt_*, kk_*, cl_*, ghi_chu, co_qd_giao_quan_ly, split_qr_on_sync',
    },
    {
        table: 'AssetEquipmentStaging',
        group: 'Bảng Tạm Chuẩn hóa',
        role: 'Bảng tạm cho 3 tổ chuyên môn (CNTT, VTYT, Hành chính) làm sạch trước khi lưu vào Kho',
        fields: 'id (PK), session_id (FK?), inventory_item_id (FK?), ma_khoa (FK), catalog_id (FK?), asset_domain, ten_goc, ten_vttb, ten_bv, ma_may_bhyt, quantity, staging_status, committed_equipment_ids[]',
    },
];

function MermaidChartBox({ chart, chartKey }: { chart: string; chartKey: string }) {
    const containerRef = useRef<HTMLDivElement>(null);
    const [loading, setLoading] = useState(true);
    const [errorMsg, setErrorMsg] = useState<string | null>(null);

    useEffect(() => {
        let cancelled = false;
        const render = async () => {
            setLoading(true);
            setErrorMsg(null);
            try {
                mermaid.initialize({
                    startOnLoad: false,
                    theme: 'default',
                    securityLevel: 'loose',
                    fontFamily: 'Inter, sans-serif',
                });
                const renderId = `db-diagram-${chartKey}-${Date.now()}`;
                const { svg } = await mermaid.render(renderId, chart);
                if (!cancelled && containerRef.current) {
                    containerRef.current.innerHTML = svg;
                    setLoading(false);
                }
            } catch (err: unknown) {
                if (!cancelled) {
                    setErrorMsg(err instanceof Error ? err.message : 'Lỗi vẽ sơ đồ Mermaid');
                    setLoading(false);
                }
            }
        };
        render();
        return () => {
            cancelled = true;
        };
    }, [chart, chartKey]);

    return (
        <div>
            {errorMsg && <Alert type="error" showIcon title="Không thể vẽ sơ đồ" description={errorMsg} className="mb-3" />}
            {loading && <div className="py-12 text-center text-slate-400">Đang vẽ sơ đồ...</div>}
            <div ref={containerRef} className="flex justify-center bg-white p-4 overflow-x-auto rounded-lg border border-slate-100" />
        </div>
    );
}

export default function DatabaseDiagramPage() {
    const [activeTab, setActiveTab] = useState<string>('flow');
    const [searchText, setSearchText] = useState<string>('');
    const [reloadSeed, setReloadSeed] = useState<number>(0);

    const filteredTables = TABLE_CATALOG_ROWS.filter((r) => {
        const q = searchText.trim().toLowerCase();
        if (!q) return true;
        return (
            r.table.toLowerCase().includes(q) ||
            r.group.toLowerCase().includes(q) ||
            r.role.toLowerCase().includes(q) ||
            r.fields.toLowerCase().includes(q)
        );
    });

    return (
        <div className="p-4 md:p-6 bg-slate-50 min-h-screen space-y-4">
            <div className="flex flex-wrap justify-between items-center gap-3">
                <div>
                    <Title level={3} className="!mb-0 text-slate-800">
                        <DatabaseOutlined className="mr-2 text-blue-600" />
                        Sơ đồ Cấu trúc Database — Quản lý Thiết bị & Kiểm kê
                    </Title>
                    <Text type="secondary">
                        Tổng hợp đầy đủ {TABLE_CATALOG_ROWS.length} bảng dữ liệu: Danh mục chuẩn, Mẫu 06 BHYT, Kiểm kê 42 Khoa, Bảng Tạm, Kho Thiết bị, Sổ cái NXT & Chốt kỳ năm
                    </Text>
                </div>
                <Button icon={<ReloadOutlined />} onClick={() => setReloadSeed((s) => s + 1)}>
                    Vẽ lại sơ đồ
                </Button>
            </div>

            <Card size="small" className="shadow-sm border-slate-200">
                <Tabs
                    type="card"
                    activeKey={activeTab}
                    onChange={setActiveTab}
                    items={[
                        {
                            key: 'flow',
                            label: (
                                <Space size={6}>
                                    <NodeIndexOutlined />
                                    <span>1. Luồng dữ liệu Tổng thể</span>
                                </Space>
                            ),
                            children: (
                                <div className="space-y-4">
                                    <MermaidChartBox chart={FLOW_DIAGRAM} chartKey={`flow_${reloadSeed}`} />
                                    <div className="bg-blue-50 p-4 rounded-lg border border-blue-100">
                                        <Title level={5} className="!text-blue-800 mb-2">
                                            Luồng nghiệp vụ chuẩn của hệ thống:
                                        </Title>
                                        <ul className="list-disc pl-5 space-y-1 text-slate-700 mb-0">
                                            <li>
                                                <strong>Mẫu 06 (Read-Only) ➔ Danh mục chuẩn</strong>: Chỉ đọc từ <code>Mau06Catalog</code> để nạp vào <code>AssetInventoryCatalog</code> (chưa gắn Kho).
                                            </li>
                                            <li>
                                                <strong>Kiểm kê 42 Khoa ➔ Bảng Tạm Chuẩn hóa</strong>: File kiểm kê được lưu tại <code>AssetInventorySession / Item</code>, sau đó 3 tổ CNTT / VTYT / Hành chính làm sạch tại <code>AssetEquipmentStaging</code> trước khi lưu vào Kho.
                                            </li>
                                            <li>
                                                <strong>Kho Thiết bị Khoa (<code>Equipment</code>)</strong>: Sinh ra từ Nhập kho (<code>InventoryVoucher</code>) hoặc Chốt tồn đầu từ Bảng Tạm Kiểm kê, hỗ trợ Chuyển kho & Xuất sử dụng.
                                            </li>
                                        </ul>
                                    </div>
                                </div>
                            ),
                        },
                        {
                            key: 'er_core',
                            label: (
                                <Space size={6}>
                                    <DatabaseOutlined />
                                    <span>2. Sơ đồ ER: Kho Thiết bị, Phiếu Kho & Sổ cái NXT (10 bảng)</span>
                                </Space>
                            ),
                            children: <MermaidChartBox chart={CORE_ER_DIAGRAM} chartKey={`core_${reloadSeed}`} />,
                        },
                        {
                            key: 'er_inventory',
                            label: (
                                <Space size={6}>
                                    <ApartmentOutlined />
                                    <span>3. Sơ đồ ER: Danh mục, Kiểm kê, Bảng Tạm & Mẫu 06 (8 bảng)</span>
                                </Space>
                            ),
                            children: <MermaidChartBox chart={INVENTORY_ER_DIAGRAM} chartKey={`inv_${reloadSeed}`} />,
                        },
                        {
                            key: 'tables',
                            label: (
                                <Space size={6}>
                                    <TableOutlined />
                                    <span>4. Tra cứu chi tiết {TABLE_CATALOG_ROWS.length} Bảng</span>
                                </Space>
                            ),
                            children: (
                                <div className="space-y-3">
                                    <Input
                                        allowClear
                                        prefix={<SearchOutlined className="text-slate-400" />}
                                        placeholder="Tìm tên bảng, nhóm, tên cột..."
                                        className="w-80"
                                        value={searchText}
                                        onChange={(e) => setSearchText(e.target.value)}
                                    />
                                    <Table
                                        size="small"
                                        bordered
                                        rowKey="table"
                                        dataSource={filteredTables}
                                        pagination={false}
                                        columns={[
                                            {
                                                title: 'STT',
                                                width: 55,
                                                align: 'center',
                                                render: (_, __, i) => i + 1,
                                            },
                                            {
                                                title: 'Tên Bảng (Model)',
                                                dataIndex: 'table',
                                                width: 210,
                                                render: (v) => <Text code className="font-semibold text-blue-700">{v}</Text>,
                                            },
                                            {
                                                title: 'Phân nhóm',
                                                dataIndex: 'group',
                                                width: 185,
                                                render: (g: string) => (
                                                    <Tag
                                                        color={
                                                            g.includes('Core')
                                                                ? 'blue'
                                                                : g.includes('Mẫu 06')
                                                                  ? 'purple'
                                                                  : g.includes('Danh mục')
                                                                    ? 'cyan'
                                                                    : g.includes('Bảng Tạm')
                                                                      ? 'orange'
                                                                      : 'green'
                                                        }
                                                    >
                                                        {g}
                                                    </Tag>
                                                ),
                                            },
                                            { title: 'Vai trò nghiệp vụ', dataIndex: 'role', width: 290 },
                                            {
                                                title: 'Các trường chính & Khóa ngoại',
                                                dataIndex: 'fields',
                                                render: (v) => <span className="text-xs font-mono text-slate-600">{v}</span>,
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
