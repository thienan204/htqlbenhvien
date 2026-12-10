'use client';

import React, { useEffect, useState } from 'react';
import {
    Alert,
    Button,
    Card,
    Col,
    DatePicker,
    Form,
    Input,
    InputNumber,
    Row,
    Select,
    Space,
    Switch,
    Table,
    Tag,
    Typography,
    message,
} from 'antd';
import {
    ApartmentOutlined,
    ArrowLeftOutlined,
    DeleteOutlined,
    PlusOutlined,
    SaveOutlined,
} from '@ant-design/icons';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import dayjs, { type Dayjs } from 'dayjs';

const { Title, Text } = Typography;

interface StandardCatalogItem {
    id: string;
    code: string;
    standard_name: string;
    ten_bv?: string | null;
    ma_may_bhyt?: string | null;
    serial?: string | null;
    nguon_so_huu?: string | null;
    ky_hieu?: string | null;
    hang_sx?: string | null;
    nuoc_sx?: string | null;
    so_luu_hanh?: string | null;
    mau06_id?: string | null;
    unit?: string | null;
    asset_domain: string;
    system_category_id?: string | null;
}

interface WarehouseItem {
    id: string;
    code: string;
    name: string;
    warehouse_type: string;
    department?: { ten_khoa: string } | null;
}

interface SystemCatItem {
    id: string;
    type: string;
    code: string;
    name: string;
}

interface ImportDetailRow {
    key: string;
    catalog_id: string;
    asset_domain: string;
    ten_vttb: string;
    ten_bv: string | null;
    ma_may_bhyt: string | null;
    nguon_so_huu: string | null;
    so_luu_hanh: string | null;
    mau06_id: string | null;
    kyhieu: string | null;
    donvitinh: string | null;
    category_id: string | null;
    group_id: string | null;
    manufacturer_id: string | null;
    country_id: string | null;
    funding_source_id: string | null;
    quantity: number;
    dongia: number;
    vat: number;
    dongia_vat: number;
    thanh_tien: number;
    is_auto_generate: boolean;
    serial_numbers: string | null;
}

const DOMAIN_TAG: Record<string, { label: string; color: string }> = {
    VTYT: { label: 'VTYT', color: 'green' },
    CNTT: { label: 'CNTT', color: 'blue' },
    HANH_CHINH: { label: 'Hành chính', color: 'gold' },
    KHAC: { label: 'Khác', color: 'default' },
};

export default function CreateImportVoucherPage() {
    const [masterForm] = Form.useForm();
    const [detailForm] = Form.useForm();
    const router = useRouter();

    const [loading, setLoading] = useState(false);
    const [warehouses, setWarehouses] = useState<WarehouseItem[]>([]);
    const [standardCatalogs, setStandardCatalogs] = useState<StandardCatalogItem[]>([]);
    const [systemCategories, setSystemCategories] = useState<SystemCatItem[]>([]);
    const [suppliers, setSuppliers] = useState<Array<{ value: string; label: string }>>([]);
    const [manufacturers, setManufacturers] = useState<Array<{ value: string; label: string }>>([]);
    const [countries, setCountries] = useState<SystemCatItem[]>([]);
    const [fundingSources, setFundingSources] = useState<Array<{ value: string; label: string }>>([]);
    const [selectedCatalog, setSelectedCatalog] = useState<StandardCatalogItem | null>(null);
    const [detailsList, setDetailsList] = useState<ImportDetailRow[]>([]);

    useEffect(() => {
        masterForm.setFieldsValue({
            voucher_code: `PN-${Date.now().toString().slice(-8)}`,
            sub_type: 'NHAP_MOI',
            document_date: dayjs(),
            received_date: dayjs(),
        });
        detailForm.setFieldsValue({
            quantity: 1,
            dongia: 0,
            vat: 0,
            dongia_vat: 0,
            thanh_tien: 0,
            is_auto_generate: true,
        });

        const loadDeps = async () => {
            try {
                const [whRes, sysRes, stdRes] = await Promise.all([
                    fetch('/api/warehouses'),
                    fetch('/api/system-categories'),
                    fetch('/api/asset-inventory/catalogs'),
                ]);
                if (whRes.ok) setWarehouses(await whRes.json());
                if (stdRes.ok) setStandardCatalogs(await stdRes.json());
                if (sysRes.ok) {
                    const allSys = (await sysRes.json()) as SystemCatItem[];
                    setSystemCategories(allSys);
                    setSuppliers(
                        allSys.filter((c) => c.type === 'NHA_CUNG_CAP').map((s) => ({ value: s.name, label: s.name }))
                    );
                    setManufacturers(
                        allSys.filter((c) => c.type === 'HANG_SAN_XUAT').map((m) => ({ value: m.id, label: m.name }))
                    );
                    setCountries(allSys.filter((c) => c.type === 'NUOC_SAN_XUAT'));
                    setFundingSources(
                        allSys.filter((c) => c.type === 'NGUON_KINH_PHI').map((f) => ({ value: f.id, label: f.name }))
                    );
                }
            } catch {
                message.error('Lỗi tải dữ liệu danh mục');
            }
        };
        loadDeps();
    }, [masterForm, detailForm]);

    const handleSelectCatalog = (catalogId: string) => {
        const cat = standardCatalogs.find((c) => c.id === catalogId) || null;
        setSelectedCatalog(cat);
        if (!cat) return;

        const matchedMfg = cat.hang_sx
            ? manufacturers.find((m) => m.label.toLowerCase() === cat.hang_sx?.toLowerCase())
            : undefined;

        detailForm.setFieldsValue({
            serial_numbers: cat.serial || undefined,
            manufacturer_id: matchedMfg?.value,
        });
    };

    const recalcTotals = () => {
        const qty = Number(detailForm.getFieldValue('quantity') || 0);
        const dongia = Number(detailForm.getFieldValue('dongia') || 0);
        const vat = Number(detailForm.getFieldValue('vat') || 0);
        const dongiaVat = dongia + (dongia * vat) / 100;
        detailForm.setFieldsValue({
            dongia_vat: dongiaVat,
            thanh_tien: dongiaVat * qty,
        });
    };

    const handleAddDetail = async () => {
        try {
            const values = await detailForm.validateFields();
            const cat = standardCatalogs.find((c) => c.id === values.catalog_id);
            if (!cat) {
                message.error('Vui lòng chọn thiết bị từ Danh mục chuẩn');
                return;
            }

            const domainToCode: Record<string, string> = {
                HANH_CHINH: 'DM_HANH_CHINH',
                CNTT: 'DM_CNTT',
                VTYT: 'DM_VTYT',
                KHAC: 'DM_KHAC',
            };
            const matchedCategory = systemCategories.find(
                (c) => c.type === 'DANH_MUC_THIET_BI' && c.code === (domainToCode[cat.asset_domain] || 'DM_VTYT')
            );
            const matchedCountry = cat.nuoc_sx
                ? countries.find((c) => c.name.toLowerCase() === cat.nuoc_sx?.toLowerCase())
                : undefined;

            const newItem: ImportDetailRow = {
                key: `${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
                catalog_id: cat.id,
                asset_domain: cat.asset_domain,
                ten_vttb: cat.standard_name,
                ten_bv: cat.ten_bv || null,
                ma_may_bhyt: cat.ma_may_bhyt || null,
                nguon_so_huu: cat.nguon_so_huu || null,
                so_luu_hanh: cat.so_luu_hanh || null,
                mau06_id: cat.mau06_id || null,
                kyhieu: cat.ky_hieu || null,
                donvitinh: cat.unit || null,
                category_id: matchedCategory?.id || null,
                group_id: cat.system_category_id || null,
                manufacturer_id: values.manufacturer_id || null,
                country_id: matchedCountry?.id || null,
                funding_source_id: values.funding_source_id || null,
                quantity: Number(values.quantity) || 1,
                dongia: Number(values.dongia) || 0,
                vat: Number(values.vat) || 0,
                dongia_vat: Number(values.dongia_vat) || 0,
                thanh_tien: Number(values.thanh_tien) || 0,
                is_auto_generate: Boolean(values.is_auto_generate),
                serial_numbers: values.serial_numbers ? String(values.serial_numbers).trim() : null,
            };

            setDetailsList((prev) => [...prev, newItem]);
            detailForm.resetFields();
            detailForm.setFieldsValue({
                quantity: 1,
                dongia: 0,
                vat: 0,
                dongia_vat: 0,
                thanh_tien: 0,
                is_auto_generate: true,
            });
            setSelectedCatalog(null);
            message.success(`Đã thêm "${cat.standard_name}" vào phiếu`);
        } catch {
            // validation handled
        }
    };

    const handleSubmitMaster = async (status: 'PENDING' | 'APPROVED') => {
        try {
            const masterValues = await masterForm.validateFields();
            if (detailsList.length === 0) {
                message.error('Vui lòng thêm ít nhất 1 thiết bị từ Danh mục chuẩn');
                return;
            }

            setLoading(true);
            const docDate = masterValues.document_date as Dayjs | undefined;
            const recDate = masterValues.received_date as Dayjs | undefined;

            const res = await fetch('/api/inventory-vouchers', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    voucher_code: masterValues.voucher_code,
                    type: 'NHAP_KHO',
                    sub_type: masterValues.sub_type,
                    fiscal_year: docDate ? docDate.year() : new Date().getFullYear(),
                    to_warehouse_id: masterValues.to_warehouse_id,
                    supplier_name: masterValues.supplier_name || null,
                    document_number: masterValues.document_number || null,
                    document_date: docDate ? docDate.toISOString() : null,
                    deliverer_name: masterValues.deliverer_name || null,
                    received_date: recDate ? recDate.toISOString() : null,
                    notes: masterValues.notes || null,
                    status,
                    details: detailsList,
                }),
            });

            const data = await res.json();
            if (!res.ok) {
                message.error(data.error || 'Lỗi khi lưu phiếu nhập kho');
                return;
            }

            message.success(
                status === 'APPROVED'
                    ? 'Đã duyệt phiếu, tạo thiết bị vào kho và ghi Sổ cái NXT!'
                    : 'Đã lưu nháp phiếu nhập kho!'
            );
            router.push('/equipment-management/import-vouchers');
        } catch {
            // form validation
        } finally {
            setLoading(false);
        }
    };

    return (
        <div className="p-6 bg-slate-50 min-h-screen space-y-4">
            <div className="flex flex-wrap justify-between items-center gap-3">
                <Space>
                    <Button icon={<ArrowLeftOutlined />} onClick={() => router.push('/equipment-management/import-vouchers')}>
                        Quay lại
                    </Button>
                    <Title level={3} className="!mb-0 text-slate-800">
                        Lập Phiếu Nhập Kho / Khai báo Tồn đầu
                    </Title>
                </Space>
                <Space>
                    <Link href="/equipment-management/catalog">
                        <Button icon={<ApartmentOutlined />}>Mở Danh mục chuẩn</Button>
                    </Link>
                    <Button
                        icon={<SaveOutlined />}
                        onClick={() => handleSubmitMaster('PENDING')}
                        loading={loading}
                    >
                        Lưu Nháp
                    </Button>
                    <Button
                        type="primary"
                        icon={<SaveOutlined />}
                        onClick={() => handleSubmitMaster('APPROVED')}
                        loading={loading}
                        className="bg-blue-600"
                    >
                        Lưu & Duyệt Nhập Kho
                    </Button>
                </Space>
            </div>

            <Card title={<span className="text-blue-700 font-semibold">1. Thông tin chứng từ nhập</span>} size="small">
                <Form form={masterForm} layout="vertical">
                    <Row gutter={12}>
                        <Col xs={24} md={6}>
                            <Form.Item
                                name="voucher_code"
                                label="Mã phiếu nhập"
                                rules={[{ required: true, message: 'Nhập mã phiếu' }]}
                            >
                                <Input />
                            </Form.Item>
                        </Col>
                        <Col xs={24} md={6}>
                            <Form.Item
                                name="sub_type"
                                label="Loại nghiệp vụ nhập"
                                rules={[{ required: true }]}
                            >
                                <Select
                                    options={[
                                        { value: 'NHAP_MOI', label: 'Nhập mới (Mua sắm / NCC)' },
                                        { value: 'KHAI_BAO_TON_DAU', label: 'Khai báo Tồn đầu kỳ' },
                                        { value: 'NHAP_HOAN_TRA', label: 'Nhập hoàn trả' },
                                    ]}
                                />
                            </Form.Item>
                        </Col>
                        <Col xs={24} md={6}>
                            <Form.Item
                                name="to_warehouse_id"
                                label="Kho nhận (Bắt buộc)"
                                rules={[{ required: true, message: 'Chọn kho nhận' }]}
                            >
                                <Select
                                    showSearch
                                    optionFilterProp="label"
                                    placeholder="Chọn kho nhận..."
                                    options={warehouses.map((w) => ({
                                        value: w.id,
                                        label: `${w.name} (${w.department?.ten_khoa || ''})`,
                                    }))}
                                />
                            </Form.Item>
                        </Col>
                        <Col xs={24} md={6}>
                            <Form.Item name="supplier_name" label="Nhà cung cấp / Nguồn">
                                <Select
                                    showSearch
                                    allowClear
                                    optionFilterProp="label"
                                    placeholder="Chọn nhà cung cấp..."
                                    options={suppliers}
                                />
                            </Form.Item>
                        </Col>
                        <Col xs={12} md={6}>
                            <Form.Item name="document_number" label="Số hóa đơn / QĐ">
                                <Input placeholder="Số hóa đơn / Quyết định..." />
                            </Form.Item>
                        </Col>
                        <Col xs={12} md={6}>
                            <Form.Item name="document_date" label="Ngày chứng từ">
                                <DatePicker format="DD/MM/YYYY" className="w-full" />
                            </Form.Item>
                        </Col>
                        <Col xs={12} md={6}>
                            <Form.Item name="deliverer_name" label="Người giao hàng">
                                <Input />
                            </Form.Item>
                        </Col>
                        <Col xs={12} md={6}>
                            <Form.Item name="received_date" label="Ngày thực nhận">
                                <DatePicker format="DD/MM/YYYY" className="w-full" />
                            </Form.Item>
                        </Col>
                    </Row>
                </Form>
            </Card>

            <Card title={<span className="text-blue-700 font-semibold">2. Chọn Thiết bị từ Danh mục chuẩn</span>} size="small">
                <Form form={detailForm} layout="vertical">
                    <Row gutter={12}>
                        <Col xs={24} md={14}>
                            <Form.Item
                                name="catalog_id"
                                label="Thiết bị / Vật tư theo Danh mục chuẩn (*)"
                                rules={[{ required: true, message: 'Vui lòng chọn từ Danh mục chuẩn' }]}
                            >
                                <Select
                                    showSearch
                                    optionFilterProp="label"
                                    placeholder="Gõ tên chính, tên HIS hoặc mã máy BHYT để tìm..."
                                    onChange={handleSelectCatalog}
                                    options={standardCatalogs.map((c) => ({
                                        value: c.id,
                                        label: `[${c.asset_domain}] ${c.standard_name}${c.ten_bv ? ` | HIS: ${c.ten_bv}` : ''}${c.ma_may_bhyt ? ` | BHYT: ${c.ma_may_bhyt}` : ''}`,
                                    }))}
                                />
                            </Form.Item>
                        </Col>
                        <Col xs={8} md={3}>
                            <Form.Item
                                name="quantity"
                                label="Số lượng (*)"
                                rules={[{ required: true, message: 'Nhập SL' }]}
                            >
                                <InputNumber min={1} className="w-full" onChange={recalcTotals} />
                            </Form.Item>
                        </Col>
                        <Col xs={8} md={4}>
                            <Form.Item name="dongia" label="Đơn giá">
                                <InputNumber min={0} className="w-full" onChange={recalcTotals} />
                            </Form.Item>
                        </Col>
                        <Col xs={8} md={3}>
                            <Form.Item name="vat" label="VAT (%)">
                                <InputNumber min={0} max={100} className="w-full" onChange={recalcTotals} />
                            </Form.Item>
                        </Col>
                    </Row>

                    {selectedCatalog && (
                        <Alert
                            type="info"
                            showIcon
                            className="mb-3"
                            title={`Thông tin kế thừa từ Danh mục chuẩn: ${selectedCatalog.standard_name}`}
                            description={`Mảng: ${selectedCatalog.asset_domain} | HIS: ${selectedCatalog.ten_bv || '-'} | Mã máy BHYT: ${selectedCatalog.ma_may_bhyt || '-'} | Nguồn SH: ${selectedCatalog.nguon_so_huu || '-'} | Số lưu hành: ${selectedCatalog.so_luu_hanh || '-'}`}
                        />
                    )}

                    <Row gutter={12} align="middle">
                        <Col xs={12} md={4}>
                            <Form.Item name="dongia_vat" label="Đơn giá (có VAT)">
                                <InputNumber min={0} className="w-full" />
                            </Form.Item>
                        </Col>
                        <Col xs={12} md={4}>
                            <Form.Item name="thanh_tien" label="Thành tiền">
                                <InputNumber min={0} className="w-full" />
                            </Form.Item>
                        </Col>
                        <Col xs={12} md={5}>
                            <Form.Item name="manufacturer_id" label="Hãng sản xuất">
                                <Select showSearch allowClear optionFilterProp="label" options={manufacturers} />
                            </Form.Item>
                        </Col>
                        <Col xs={12} md={5}>
                            <Form.Item name="funding_source_id" label="Nguồn kinh phí">
                                <Select showSearch allowClear optionFilterProp="label" options={fundingSources} />
                            </Form.Item>
                        </Col>
                        <Col xs={24} md={6}>
                            <Form.Item
                                name="is_auto_generate"
                                label="Tách từng máy & mã QR riêng"
                                valuePropName="checked"
                            >
                                <Switch checkedChildren="Tách từng máy" unCheckedChildren="Gộp 1 lô" />
                            </Form.Item>
                        </Col>
                        <Col xs={24} md={18}>
                            <Form.Item name="serial_numbers" label="Serial (nếu nhiều máy cách nhau bằng dấu phẩy)">
                                <Input placeholder="VD: SN001, SN002..." />
                            </Form.Item>
                        </Col>
                        <Col xs={24} md={6}>
                            <Button
                                type="primary"
                                icon={<PlusOutlined />}
                                onClick={handleAddDetail}
                                className="w-full bg-green-600 mt-1"
                            >
                                Thêm vào danh sách nhập
                            </Button>
                        </Col>
                    </Row>
                </Form>
            </Card>

            <Card
                title={
                    <span className="text-blue-700 font-semibold">
                        3. Danh sách Thiết bị trong phiếu ({detailsList.length} dòng)
                    </span>
                }
                size="small"
            >
                <Table<ImportDetailRow>
                    size="small"
                    bordered
                    rowKey="key"
                    pagination={false}
                    dataSource={detailsList}
                    columns={[
                        {
                            title: 'Mảng',
                            dataIndex: 'asset_domain',
                            width: 100,
                            render: (d: string) => {
                                const meta = DOMAIN_TAG[d] || { label: d, color: 'default' };
                                return <Tag color={meta.color}>{meta.label}</Tag>;
                            },
                        },
                        {
                            title: 'Tên Thiết bị chuẩn',
                            key: 'ten_vttb',
                            render: (_, r) => (
                                <div>
                                    <Text strong>{r.ten_vttb}</Text>
                                    {(r.ten_bv || r.ma_may_bhyt) && (
                                        <div className="text-xs text-slate-500">
                                            {r.ten_bv && <span className="mr-2">HIS: {r.ten_bv}</span>}
                                            {r.ma_may_bhyt && <span>BHYT: {r.ma_may_bhyt}</span>}
                                        </div>
                                    )}
                                </div>
                            ),
                        },
                        { title: 'SL', dataIndex: 'quantity', align: 'right', width: 70 },
                        {
                            title: 'Đơn giá VAT',
                            dataIndex: 'dongia_vat',
                            align: 'right',
                            width: 120,
                            render: (v: number) => v.toLocaleString('vi-VN'),
                        },
                        {
                            title: 'Thành tiền',
                            dataIndex: 'thanh_tien',
                            align: 'right',
                            width: 140,
                            render: (v: number) => (
                                <strong className="text-blue-700">{v.toLocaleString('vi-VN')}</strong>
                            ),
                        },
                        {
                            title: 'Kiểu sinh mã',
                            dataIndex: 'is_auto_generate',
                            width: 120,
                            render: (v: boolean) =>
                                v ? <Tag color="green">Tách từng QR</Tag> : <Tag color="orange">Gộp lô</Tag>,
                        },
                        {
                            title: 'Xóa',
                            width: 60,
                            align: 'center',
                            render: (_, r) => (
                                <Button
                                    danger
                                    type="text"
                                    icon={<DeleteOutlined />}
                                    onClick={() => setDetailsList((prev) => prev.filter((i) => i.key !== r.key))}
                                />
                            ),
                        },
                    ]}
                />
            </Card>
        </div>
    );
}
