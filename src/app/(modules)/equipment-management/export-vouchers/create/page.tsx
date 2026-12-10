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
    Table,
    Tag,
    Typography,
    message,
} from 'antd';
import {
    ArrowLeftOutlined,
    DeleteOutlined,
    PlusOutlined,
    SaveOutlined,
    SwapOutlined,
} from '@ant-design/icons';
import { useRouter } from 'next/navigation';
import dayjs, { type Dayjs } from 'dayjs';

const { Title, Text } = Typography;

interface WarehouseOption {
    id: string;
    code: string;
    name: string;
    department?: { ten_khoa: string } | null;
}

interface SourceEquipmentItem {
    id: string;
    ma_vttb: string;
    ten_vttb: string;
    ten_bv: string | null;
    serial: string | null;
    ma_may_bhyt: string | null;
    catalog_id: string | null;
    asset_domain: string | null;
    quantity: number;
    quanly_serial: boolean;
    status: string;
    dongia_vat: number | null;
    dongia: number | null;
}

interface ExportDetailRow {
    key: string;
    equipment_id: string;
    ma_vttb: string;
    ten_vttb: string;
    catalog_id: string | null;
    asset_domain: string | null;
    serial: string | null;
    available_qty: number;
    quantity: number;
}

export default function CreateExportVoucherPage() {
    const [masterForm] = Form.useForm();
    const [detailForm] = Form.useForm();
    const router = useRouter();

    const [loading, setLoading] = useState(false);
    const [loadingEquipments, setLoadingEquipments] = useState(false);
    const [warehouses, setWarehouses] = useState<WarehouseOption[]>([]);
    const [suppliers, setSuppliers] = useState<Array<{ value: string; label: string }>>([]);
    const [sourceEquipments, setSourceEquipments] = useState<SourceEquipmentItem[]>([]);
    const [selectedSourceEq, setSelectedSourceEq] = useState<SourceEquipmentItem | null>(null);
    const [subType, setSubType] = useState<string>('XUAT_CHUYEN_KHO');
    const [fromWarehouseId, setFromWarehouseId] = useState<string | null>(null);
    const [detailsList, setDetailsList] = useState<ExportDetailRow[]>([]);

    useEffect(() => {
        masterForm.setFieldsValue({
            voucher_code: `PX-${Date.now().toString().slice(-8)}`,
            sub_type: 'XUAT_CHUYEN_KHO',
            document_date: dayjs(),
        });
        detailForm.setFieldsValue({ quantity: 1 });

        const loadDeps = async () => {
            try {
                const [whRes, supRes] = await Promise.all([
                    fetch('/api/warehouses'),
                    fetch('/api/system-categories?type=NHA_CUNG_CAP'),
                ]);
                if (whRes.ok) setWarehouses(await whRes.json());
                if (supRes.ok) {
                    const sups = (await supRes.json()) as Array<{ name: string }>;
                    setSuppliers(sups.map((s) => ({ value: s.name, label: s.name })));
                }
            } catch {
                message.error('Lỗi tải danh sách kho');
            }
        };
        loadDeps();
    }, [masterForm, detailForm]);

    const loadEquipmentsInWarehouse = async (warehouseId: string) => {
        setLoadingEquipments(true);
        setSourceEquipments([]);
        setSelectedSourceEq(null);
        detailForm.resetFields();
        detailForm.setFieldsValue({ quantity: 1 });
        try {
            const res = await fetch(
                `/api/equipments?warehouse_id=${encodeURIComponent(warehouseId)}&available_only=true`
            );
            if (res.ok) {
                const data = (await res.json()) as SourceEquipmentItem[];
                setSourceEquipments(data);
            } else {
                message.error('Không thể tải thiết bị trong kho nguồn');
            }
        } finally {
            setLoadingEquipments(false);
        }
    };

    const handleSelectEquipment = (equipmentId: string) => {
        const found = sourceEquipments.find((e) => e.id === equipmentId) || null;
        setSelectedSourceEq(found);
        if (found) {
            detailForm.setFieldsValue({
                quantity: found.quanly_serial ? 1 : Math.min(1, found.quantity),
            });
        }
    };

    const getAlreadyPickedQty = (equipmentId: string) =>
        detailsList
            .filter((d) => d.equipment_id === equipmentId)
            .reduce((sum, d) => sum + d.quantity, 0);

    const handleAddDetail = async () => {
        try {
            const values = await detailForm.validateFields();
            const eq = sourceEquipments.find((e) => e.id === values.equipment_id);
            if (!eq) {
                message.error('Vui lòng chọn thiết bị từ Kho nguồn');
                return;
            }
            const qty = Number(values.quantity) || 1;
            const remainingAvailable = eq.quantity - getAlreadyPickedQty(eq.id);
            if (qty > remainingAvailable) {
                message.error(
                    `Số lượng xuất (${qty}) vượt quá tồn khả dụng còn lại (${remainingAvailable}) của thiết bị này.`
                );
                return;
            }

            setDetailsList((prev) => [
                ...prev,
                {
                    key: `${eq.id}_${Date.now()}`,
                    equipment_id: eq.id,
                    ma_vttb: eq.ma_vttb,
                    ten_vttb: eq.ten_vttb,
                    catalog_id: eq.catalog_id,
                    asset_domain: eq.asset_domain,
                    serial: eq.serial,
                    available_qty: eq.quantity,
                    quantity: qty,
                },
            ]);
            detailForm.resetFields();
            detailForm.setFieldsValue({ quantity: 1 });
            setSelectedSourceEq(null);
            message.success(`Đã thêm "${eq.ten_vttb}" vào danh sách xuất`);
        } catch {
            // validation handled
        }
    };

    const handleSubmitMaster = async (status: 'PENDING' | 'APPROVED') => {
        try {
            const masterValues = await masterForm.validateFields();
            if (detailsList.length === 0) {
                message.error('Vui lòng thêm ít nhất 1 thiết bị từ Kho nguồn');
                return;
            }
            if (
                masterValues.sub_type === 'XUAT_CHUYEN_KHO' &&
                masterValues.from_warehouse_id === masterValues.to_warehouse_id
            ) {
                message.error('Kho xuất và Kho nhận không được trùng nhau');
                return;
            }

            setLoading(true);
            const docDate = masterValues.document_date as Dayjs | undefined;

            const res = await fetch('/api/inventory-vouchers', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    voucher_code: masterValues.voucher_code,
                    type: 'XUAT_KHO',
                    sub_type: masterValues.sub_type,
                    fiscal_year: docDate ? docDate.year() : new Date().getFullYear(),
                    from_warehouse_id: masterValues.from_warehouse_id,
                    to_warehouse_id:
                        masterValues.sub_type === 'XUAT_CHUYEN_KHO'
                            ? masterValues.to_warehouse_id
                            : null,
                    supplier_name:
                        masterValues.sub_type === 'XUAT_TRA_NCC'
                            ? masterValues.supplier_name
                            : null,
                    document_date: docDate ? docDate.toISOString() : null,
                    deliverer_name: masterValues.deliverer_name || null,
                    notes: masterValues.notes || null,
                    status,
                    details: detailsList.map((d) => ({
                        equipment_id: d.equipment_id,
                        catalog_id: d.catalog_id,
                        asset_domain: d.asset_domain,
                        ten_vttb: d.ten_vttb,
                        quantity: d.quantity,
                    })),
                }),
            });

            const data = await res.json();
            if (!res.ok) {
                message.error(data.error || 'Lỗi khi lưu phiếu xuất kho');
                return;
            }

            message.success(
                status === 'APPROVED'
                    ? 'Đã duyệt phiếu xuất/chuyển kho và cập nhật Sổ cái NXT!'
                    : 'Đã lưu nháp phiếu xuất kho!'
            );
            router.push('/equipment-management/export-vouchers');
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
                    <Button icon={<ArrowLeftOutlined />} onClick={() => router.push('/equipment-management/export-vouchers')}>
                        Quay lại
                    </Button>
                    <Title level={3} className="!mb-0 text-slate-800">
                        <SwapOutlined className="mr-2 text-orange-600" />
                        Lập Phiếu Xuất / Chuyển Kho
                    </Title>
                </Space>
                <Space>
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
                        className="bg-orange-600"
                    >
                        Lưu & Duyệt Xuất / Chuyển Kho
                    </Button>
                </Space>
            </div>

            <Card title={<span className="text-orange-700 font-semibold">1. Thông tin chứng từ xuất / chuyển kho</span>} size="small">
                <Form form={masterForm} layout="vertical">
                    <Row gutter={12}>
                        <Col xs={24} md={6}>
                            <Form.Item
                                name="voucher_code"
                                label="Mã phiếu xuất"
                                rules={[{ required: true, message: 'Nhập mã phiếu' }]}
                            >
                                <Input />
                            </Form.Item>
                        </Col>
                        <Col xs={24} md={6}>
                            <Form.Item name="sub_type" label="Nghiệp vụ" rules={[{ required: true }]}>
                                <Select
                                    onChange={(v) => setSubType(v)}
                                    options={[
                                        { value: 'XUAT_CHUYEN_KHO', label: 'Chuyển kho nội bộ (Kho A → Kho B)' },
                                        { value: 'XUAT_SU_DUNG', label: 'Xuất đưa vào sử dụng tại chỗ' },
                                        { value: 'XUAT_THANH_LY', label: 'Xuất Thanh lý / Hủy tài sản' },
                                        { value: 'XUAT_TRA_NCC', label: 'Xuất Trả Nhà cung cấp' },
                                    ]}
                                />
                            </Form.Item>
                        </Col>
                        <Col xs={24} md={6}>
                            <Form.Item
                                name="from_warehouse_id"
                                label="Kho xuất (Kho nguồn *)"
                                rules={[{ required: true, message: 'Chọn kho nguồn' }]}
                            >
                                <Select
                                    showSearch
                                    optionFilterProp="label"
                                    placeholder="Chọn kho nguồn..."
                                    onChange={(whId: string) => {
                                        setFromWarehouseId(whId);
                                        setDetailsList([]);
                                        loadEquipmentsInWarehouse(whId);
                                    }}
                                    options={warehouses.map((w) => ({
                                        value: w.id,
                                        label: `${w.name} (${w.department?.ten_khoa || ''})`,
                                    }))}
                                />
                            </Form.Item>
                        </Col>

                        {subType === 'XUAT_CHUYEN_KHO' && (
                            <Col xs={24} md={6}>
                                <Form.Item
                                    name="to_warehouse_id"
                                    label="Kho nhận (Kho đích *)"
                                    rules={[{ required: true, message: 'Chọn kho nhận' }]}
                                >
                                    <Select
                                        showSearch
                                        optionFilterProp="label"
                                        placeholder="Chọn kho đích..."
                                        options={warehouses
                                            .filter((w) => w.id !== fromWarehouseId)
                                            .map((w) => ({
                                                value: w.id,
                                                label: `${w.name} (${w.department?.ten_khoa || ''})`,
                                            }))}
                                    />
                                </Form.Item>
                            </Col>
                        )}

                        {subType === 'XUAT_TRA_NCC' && (
                            <Col xs={24} md={6}>
                                <Form.Item
                                    name="supplier_name"
                                    label="Nhà cung cấp nhận lại (*)"
                                    rules={[{ required: true, message: 'Chọn nhà cung cấp' }]}
                                >
                                    <Select showSearch optionFilterProp="label" options={suppliers} />
                                </Form.Item>
                            </Col>
                        )}

                        <Col xs={12} md={6}>
                            <Form.Item name="document_date" label="Ngày xuất / điều chuyển">
                                <DatePicker format="DD/MM/YYYY" className="w-full" />
                            </Form.Item>
                        </Col>
                        <Col xs={12} md={6}>
                            <Form.Item name="deliverer_name" label="Người nhận / Bàn giao">
                                <Input placeholder="Họ tên cán bộ giao nhận..." />
                            </Form.Item>
                        </Col>
                        <Col xs={24} md={12}>
                            <Form.Item name="notes" label="Ghi chú / Lý do">
                                <Input placeholder="Nhập ghi chú nếu có..." />
                            </Form.Item>
                        </Col>
                    </Row>
                </Form>
            </Card>

            <Card title={<span className="text-orange-700 font-semibold">2. Chọn Thiết bị đang tồn trong Kho nguồn</span>} size="small">
                {!fromWarehouseId ? (
                    <Alert
                        type="warning"
                        showIcon
                        title="Vui lòng chọn Kho xuất (Kho nguồn) ở bước 1 để hệ thống tải danh sách thiết bị khả dụng."
                    />
                ) : (
                    <Form form={detailForm} layout="vertical">
                        <Row gutter={12} align="bottom">
                            <Col xs={24} md={14}>
                                <Form.Item
                                    name="equipment_id"
                                    label={`Thiết bị khả dụng trong kho (${sourceEquipments.length} mục)`}
                                    rules={[{ required: true, message: 'Chọn thiết bị' }]}
                                >
                                    <Select
                                        showSearch
                                        loading={loadingEquipments}
                                        optionFilterProp="label"
                                        placeholder="Tìm theo Mã TB, Tên thiết bị, Serial, Mã máy BHYT..."
                                        onChange={handleSelectEquipment}
                                        options={sourceEquipments.map((e) => {
                                            const avail = Math.max(0, e.quantity - getAlreadyPickedQty(e.id));
                                            return {
                                                value: e.id,
                                                disabled: avail <= 0,
                                                label: `[${e.ma_vttb}] ${e.ten_vttb}${e.serial ? ` | SN: ${e.serial}` : ''}${e.ma_may_bhyt ? ` | BHYT: ${e.ma_may_bhyt}` : ''} — Tồn: ${avail}`,
                                            };
                                        })}
                                    />
                                </Form.Item>
                            </Col>
                            <Col xs={12} md={4}>
                                <Form.Item
                                    name="quantity"
                                    label="Số lượng xuất (*)"
                                    rules={[{ required: true, message: 'Nhập SL' }]}
                                >
                                    <InputNumber
                                        min={1}
                                        max={
                                            selectedSourceEq
                                                ? Math.max(
                                                      1,
                                                      selectedSourceEq.quantity -
                                                          getAlreadyPickedQty(selectedSourceEq.id)
                                                  )
                                                : 9999
                                        }
                                        disabled={Boolean(selectedSourceEq?.quanly_serial)}
                                        className="w-full"
                                    />
                                </Form.Item>
                            </Col>
                            <Col xs={12} md={6}>
                                <Form.Item label=" ">
                                    <Button
                                        type="primary"
                                        icon={<PlusOutlined />}
                                        onClick={handleAddDetail}
                                        className="w-full bg-green-600"
                                    >
                                        Thêm vào danh sách xuất
                                    </Button>
                                </Form.Item>
                            </Col>
                        </Row>
                    </Form>
                )}
            </Card>

            <Card
                title={
                    <span className="text-orange-700 font-semibold">
                        3. Danh sách xuất / chuyển kho ({detailsList.length} dòng)
                    </span>
                }
                size="small"
            >
                <Table<ExportDetailRow>
                    size="small"
                    bordered
                    rowKey="key"
                    pagination={false}
                    dataSource={detailsList}
                    columns={[
                        {
                            title: 'Mã TB',
                            dataIndex: 'ma_vttb',
                            width: 170,
                            render: (v: string) => <Text strong className="text-blue-600">{v}</Text>,
                        },
                        { title: 'Tên Thiết bị / Vật tư', dataIndex: 'ten_vttb' },
                        {
                            title: 'Serial',
                            dataIndex: 'serial',
                            width: 150,
                            render: (v: string | null) => v || '-',
                        },
                        {
                            title: 'Tồn kho nguồn',
                            dataIndex: 'available_qty',
                            align: 'right',
                            width: 120,
                        },
                        {
                            title: 'SL Xuất / Chuyển',
                            dataIndex: 'quantity',
                            align: 'right',
                            width: 130,
                            render: (v: number) => <Tag color="orange" className="font-semibold">{v}</Tag>,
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
