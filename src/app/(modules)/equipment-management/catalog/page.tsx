'use client';

import React, { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import {
    AutoComplete,
    Button,
    Card,
    Col,
    Form,
    Input,
    InputNumber,
    Modal,
    Popconfirm,
    Row,
    Select,
    Space,
    Table,
    Tabs,
    Tag,
    Typography,
    message,
} from 'antd';
import {
    ApartmentOutlined,
    AppstoreOutlined,
    ArrowLeftOutlined,
    CloudSyncOutlined,
    CloudUploadOutlined,
    DeleteOutlined,
    EditOutlined,
    PlusOutlined,
    ReloadOutlined,
    SearchOutlined,
} from '@ant-design/icons';
import { ASSET_DOMAIN_META, ASSET_DOMAIN_OPTIONS, AssetDomain } from '@/lib/asset-inventory/types';
import SyncMau06ToEquipmentModal from '@/app/mau06-catalog/_components/SyncMau06ToEquipmentModal';
import SyncCatalogToMau06Modal from '@/app/mau06-catalog/_components/SyncCatalogToMau06Modal';
import LinkedSyncWarningModal, { type LinkedSyncWarningData } from '@/app/mau06-catalog/_components/LinkedSyncWarningModal';
import type { LinkedSyncMode } from '@/lib/asset-inventory/mau06-catalog-sync';

const { Title, Text } = Typography;

interface SystemCatOption {
    id: string;
    type: string;
    code: string;
    name: string;
}

interface EquipmentCatalogItem {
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
    nam_sx?: number | null;
    so_luu_hanh?: string | null;
    mau06_id?: string | null;
    loai_thiet_bi?: string | null;
    vattu_hay_tb?: string | null;
    ten_ketoan?: string | null;
    asset_domain: AssetDomain;
    group_name?: string | null;
    unit?: string | null;
    aliases: string[];
    description?: string | null;
    isActive: boolean;
}

export default function EquipmentCatalogPage() {
    const [loading, setLoading] = useState(false);
    const [data, setData] = useState<EquipmentCatalogItem[]>([]);
    const [activeDomain, setActiveDomain] = useState<string>('ALL');
    const [searchText, setSearchText] = useState<string>('');

    const [units, setUnits] = useState<SystemCatOption[]>([]);
    const [equipmentTypes, setEquipmentTypes] = useState<SystemCatOption[]>([]);
    const [manufacturers, setManufacturers] = useState<SystemCatOption[]>([]);
    const [countries, setCountries] = useState<SystemCatOption[]>([]);

    const [modalOpen, setModalOpen] = useState(false);
    const [editingItem, setEditingItem] = useState<EquipmentCatalogItem | null>(null);
    const [saving, setSaving] = useState(false);
    const [form] = Form.useForm();

    const [syncMau06Open, setSyncMau06Open] = useState(false);
    const [syncToMau06Open, setSyncToMau06Open] = useState(false);
    const [syncWarningData, setSyncWarningData] = useState<LinkedSyncWarningData | null>(null);
    const [syncWarningLoading, setSyncWarningLoading] = useState(false);
    const [pendingSyncRetry, setPendingSyncRetry] = useState<((mode: LinkedSyncMode) => Promise<void>) | null>(null);

    const fetchCatalogs = useCallback(async () => {
        setLoading(true);
        try {
            const [res, sysRes] = await Promise.all([
                fetch('/api/asset-inventory/catalogs'),
                fetch('/api/system-categories'),
            ]);
            if (res.ok) {
                setData(await res.json());
            } else {
                message.error('Không tải được danh mục thiết bị chuẩn');
            }
            if (sysRes.ok) {
                const sysCats: SystemCatOption[] = await sysRes.json();
                setUnits(sysCats.filter((c) => c.type === 'DON_VI_TINH'));
                setEquipmentTypes(sysCats.filter((c) => c.type === 'LOAI_THIET_BI'));
                setManufacturers(sysCats.filter((c) => c.type === 'HANG_SAN_XUAT'));
                setCountries(sysCats.filter((c) => c.type === 'NUOC_SAN_XUAT'));
            }
        } catch {
            message.error('Lỗi kết nối khi tải danh mục');
        } finally {
            setLoading(false);
        }
    }, []);

    useEffect(() => {
        fetchCatalogs();
    }, [fetchCatalogs]);

    const openCreateModal = () => {
        setEditingItem(null);
        form.resetFields();
        form.setFieldsValue({
            asset_domain: activeDomain !== 'ALL' ? activeDomain : 'VTYT',
            vattu_hay_tb: 'THIET_BI',
            unit: 'Cái',
        });
        setModalOpen(true);
    };

    const openEditModal = (rec: EquipmentCatalogItem) => {
        setEditingItem(rec);
        form.setFieldsValue({
            ...rec,
            aliasesText: (rec.aliases || []).join(', '),
        });
        setModalOpen(true);
    };

    const handleSave = async (syncMode?: LinkedSyncMode) => {
        try {
            const values = await form.validateFields();
            setSaving(true);
            const aliases = values.aliasesText
                ? String(values.aliasesText)
                      .split(',')
                      .map((s) => s.trim())
                      .filter(Boolean)
                : undefined;

            const payload = {
                ...values,
                aliases,
                sync_items_domain: true,
                ...(syncMode ? { sync_mode: syncMode } : {}),
            };
            delete payload.aliasesText;

            const url = editingItem
                ? `/api/asset-inventory/catalogs/${editingItem.id}`
                : '/api/asset-inventory/catalogs';
            const method = editingItem ? 'PUT' : 'POST';

            const res = await fetch(url, {
                method,
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(payload),
            });
            const result = await res.json();
            if (res.status === 409 && result.requiresSyncConfirm) {
                setSyncWarningData({
                    title: 'CẢNH BÁO BHYT: Tự động cập nhật sang Mẫu 06',
                    description: result.message,
                    changedFields: result.changedFields,
                    linkedItems: result.linkedMau06
                        ? [
                              {
                                  id: result.linkedMau06.id,
                                  code: result.linkedMau06.MA_MAY || 'Chưa có MA_MAY',
                                  label: result.linkedMau06.TEN_TB || '(Chưa có tên)',
                                  subLabel: result.linkedMau06.TEN_BV,
                              },
                          ]
                        : [],
                    onlySourceLabel: 'Chỉ lưu Danh mục chuẩn',
                    bothLabel: 'Cập nhật cả Danh mục chuẩn & Mẫu 06',
                });
                setPendingSyncRetry(() => async (mode: LinkedSyncMode) => {
                    await handleSave(mode);
                });
                return;
            }
            if (!res.ok) {
                message.error(result.error || 'Không thể lưu danh mục');
                return;
            }
            const extraMsg = result.syncedMau06 ? ' (đã tự động cập nhật sang Mẫu 06 BHYT)' : '';
            message.success(
                (editingItem ? 'Đã cập nhật danh mục thiết bị' : 'Đã thêm danh mục thiết bị mới') + extraMsg
            );
            setModalOpen(false);
            fetchCatalogs();
        } catch {
            // validation handled by Form
        } finally {
            setSaving(false);
        }
    };

    const handleDelete = async (id: string) => {
        try {
            const res = await fetch(`/api/asset-inventory/catalogs/${id}`, { method: 'DELETE' });
            if (res.ok) {
                message.success('Đã xóa danh mục');
                fetchCatalogs();
            } else {
                const err = await res.json();
                message.error(err.error || 'Không thể xóa danh mục');
            }
        } catch {
            message.error('Lỗi kết nối khi xóa');
        }
    };

    const countByDomain = data.reduce(
        (acc, item) => {
            acc[item.asset_domain] = (acc[item.asset_domain] || 0) + 1;
            return acc;
        },
        {} as Record<string, number>
    );

    const filteredData = data.filter((item) => {
        const matchDomain = activeDomain === 'ALL' || item.asset_domain === activeDomain;
        const q = searchText.trim().toLowerCase();
        if (!q) return matchDomain;
        return (
            matchDomain &&
            (item.standard_name?.toLowerCase().includes(q) ||
                item.ten_bv?.toLowerCase().includes(q) ||
                item.ten_ketoan?.toLowerCase().includes(q) ||
                item.code?.toLowerCase().includes(q) ||
                item.ma_may_bhyt?.toLowerCase().includes(q) ||
                item.serial?.toLowerCase().includes(q) ||
                item.ky_hieu?.toLowerCase().includes(q) ||
                item.so_luu_hanh?.toLowerCase().includes(q) ||
                item.hang_sx?.toLowerCase().includes(q) ||
                (item.aliases || []).some((a) => a.toLowerCase().includes(q)))
        );
    });

    const columns = [
        {
            title: 'STT',
            width: 55,
            align: 'center' as const,
            render: (_: unknown, __: EquipmentCatalogItem, idx: number) => idx + 1,
        },
        {
            title: 'Mã chuẩn',
            dataIndex: 'code',
            width: 145,
            render: (v: string) => <Text code className="text-xs">{v}</Text>,
        },
        {
            title: 'Phân loại',
            dataIndex: 'asset_domain',
            width: 120,
            render: (d: AssetDomain) => (
                <Tag color={ASSET_DOMAIN_META[d]?.color}>{ASSET_DOMAIN_META[d]?.shortLabel || d}</Tag>
            ),
        },
        {
            title: 'Tên chính & Tên Bệnh viện (HIS)',
            width: 290,
            render: (_: unknown, rec: EquipmentCatalogItem) => (
                <div>
                    <div className="font-semibold text-slate-800">{rec.standard_name}</div>
                    {rec.ten_bv ? (
                        <div className="text-xs text-teal-700 mt-0.5">HIS: {rec.ten_bv}</div>
                    ) : (
                        <div className="text-xs text-slate-400 italic mt-0.5">Chưa có tên BV (HIS)</div>
                    )}
                    {rec.ten_ketoan && (
                        <div className="text-xs text-slate-500">Kế toán: {rec.ten_ketoan}</div>
                    )}
                    {rec.mau06_id && (
                        <Tag color="purple" className="mt-1 text-[11px]">
                            Liên kết Mẫu 06
                        </Tag>
                    )}
                    {!rec.isActive && (
                        <Tag color="default" className="mt-1 text-[11px]">
                            Ngưng dùng
                        </Tag>
                    )}
                </div>
            ),
        },
        {
            title: 'Mã máy BHYT (Nguyên văn)',
            dataIndex: 'ma_may_bhyt',
            width: 195,
            render: (v: string | null) =>
                v ? <Text code className="text-xs whitespace-pre">{v}</Text> : <Text type="secondary">-</Text>,
        },
        {
            title: 'Serial / Nguồn SH',
            width: 165,
            render: (_: unknown, rec: EquipmentCatalogItem) => (
                <div className="text-xs space-y-0.5">
                    {rec.serial ? <div>SN: <strong>{rec.serial}</strong></div> : null}
                    {rec.nguon_so_huu ? <Tag color="cyan">{rec.nguon_so_huu}</Tag> : null}
                    {!rec.serial && !rec.nguon_so_huu && <Text type="secondary">-</Text>}
                </div>
            ),
        },
        {
            title: 'Model / Số lưu hành',
            width: 160,
            render: (_: unknown, rec: EquipmentCatalogItem) => (
                <div className="text-xs">
                    {rec.ky_hieu && <div>Model: {rec.ky_hieu}</div>}
                    {rec.so_luu_hanh && <div className="text-slate-600">LH: {rec.so_luu_hanh}</div>}
                    {!rec.ky_hieu && !rec.so_luu_hanh && <Text type="secondary">-</Text>}
                </div>
            ),
        },
        {
            title: 'Hãng / Nước / Năm SX',
            width: 185,
            render: (_: unknown, rec: EquipmentCatalogItem) =>
                [rec.hang_sx, rec.nuoc_sx, rec.nam_sx].filter(Boolean).join(' - ') || (
                    <Text type="secondary">-</Text>
                ),
        },
        {
            title: 'ĐVT',
            dataIndex: 'unit',
            width: 75,
            align: 'center' as const,
            render: (v: string | null) => v || '-',
        },
        {
            title: 'Thao tác',
            width: 105,
            fixed: 'right' as const,
            align: 'center' as const,
            render: (_: unknown, rec: EquipmentCatalogItem) => (
                <Space size="small">
                    <Button
                        type="text"
                        size="small"
                        className="text-blue-600"
                        icon={<EditOutlined />}
                        onClick={() => openEditModal(rec)}
                    />
                    <Popconfirm title="Xóa danh mục này?" onConfirm={() => handleDelete(rec.id)}>
                        <Button type="text" danger size="small" icon={<DeleteOutlined />} />
                    </Popconfirm>
                </Space>
            ),
        },
    ];

    return (
        <div className="p-4 md:p-6 bg-slate-50 min-h-screen space-y-4">
            <Card size="small" className="shadow-sm border-slate-200">
                <div className="flex flex-wrap justify-between items-center gap-3">
                    <div>
                        <Space align="center">
                            <ApartmentOutlined className="text-2xl text-teal-600" />
                            <div>
                                <Title level={4} className="!mb-0 text-slate-800">
                                    Danh mục Thiết bị & Vật tư chuẩn (Chưa gắn Kho)
                                </Title>
                                <Text type="secondary">
                                    Khai báo bộ danh mục dùng chung toàn viện (Vật tư TBYT đồng bộ từ Mẫu 06, CNTT, Hành chính)
                                </Text>
                            </div>
                        </Space>
                    </div>
                    <Space wrap>
                        <Link href="/equipment-management/list">
                            <Button icon={<ArrowLeftOutlined />}>Danh sách Thiết bị Kho</Button>
                        </Link>
                        <Link href="/asset-inventory">
                            <Button icon={<AppstoreOutlined />}>Kiểm kê Tài sản</Button>
                        </Link>
                        <Button
                            icon={<CloudSyncOutlined />}
                            onClick={() => setSyncMau06Open(true)}
                            className="border-teal-600 text-teal-700 font-medium"
                        >
                            Lấy danh mục từ Mẫu 06
                        </Button>
                        <Button
                            icon={<CloudUploadOutlined />}
                            onClick={() => setSyncToMau06Open(true)}
                            className="border-indigo-600 text-indigo-700 font-medium"
                        >
                            Đẩy VTYT sang Mẫu 06
                        </Button>
                        <Button
                            type="primary"
                            icon={<PlusOutlined />}
                            onClick={openCreateModal}
                            className="bg-blue-600"
                        >
                            Thêm Danh mục mới
                        </Button>
                    </Space>
                </div>
            </Card>

            <Card size="small" className="shadow-sm border-slate-200">
                <div className="flex flex-wrap justify-between items-center gap-3 mb-3">
                    <Tabs
                        type="card"
                        activeKey={activeDomain}
                        onChange={setActiveDomain}
                        className="mb-0"
                        items={[
                            { key: 'ALL', label: `Tất cả (${data.length})` },
                            { key: 'VTYT', label: `Vật tư - Thiết bị Y tế (${countByDomain.VTYT || 0})` },
                            { key: 'CNTT', label: `Thiết bị CNTT (${countByDomain.CNTT || 0})` },
                            { key: 'HANH_CHINH', label: `Hành chính / CCDC (${countByDomain.HANH_CHINH || 0})` },
                        ]}
                    />

                    <Space>
                        <Input
                            allowClear
                            prefix={<SearchOutlined className="text-slate-400" />}
                            placeholder="Tìm tên chính, tên HIS, mã BHYT, serial, model..."
                            className="w-80"
                            value={searchText}
                            onChange={(e) => setSearchText(e.target.value)}
                        />
                        <Button icon={<ReloadOutlined />} onClick={fetchCatalogs} loading={loading}>
                            Làm mới
                        </Button>
                    </Space>
                </div>

                <Table
                    size="small"
                    bordered
                    loading={loading}
                    rowKey="id"
                    dataSource={filteredData}
                    columns={columns}
                    scroll={{ x: 1450 }}
                    pagination={{ pageSize: 20, showSizeChanger: true }}
                />
            </Card>

            <Modal
                title={editingItem ? 'Cập nhật Danh mục Thiết bị chuẩn' : 'Thêm Danh mục Thiết bị chuẩn'}
                open={modalOpen}
                width={940}
                onCancel={() => setModalOpen(false)}
                onOk={() => handleSave()}
                confirmLoading={saving}
                okText="Lưu danh mục"
                cancelText="Hủy"
            >
                <Form form={form} layout="vertical">
                    <Row gutter={12}>
                        <Col xs={24} md={8}>
                            <Form.Item name="code" label="Mã danh mục chuẩn (Để trống tự sinh)">
                                <Input disabled={!!editingItem} placeholder="VD: VTYT_M06_0001" />
                            </Form.Item>
                        </Col>
                        <Col xs={24} md={8}>
                            <Form.Item name="asset_domain" label="Phân loại mảng chuyên môn" rules={[{ required: true }]}>
                                <Select options={ASSET_DOMAIN_OPTIONS} />
                            </Form.Item>
                        </Col>
                        <Col xs={24} md={8}>
                            <Form.Item name="vattu_hay_tb" label="Vật tư hay Thiết bị">
                                <Select
                                    allowClear
                                    options={[
                                        { value: 'THIET_BI', label: 'Thiết bị' },
                                        { value: 'VAT_TU', label: 'Vật tư' },
                                    ]}
                                />
                            </Form.Item>
                        </Col>

                        <Col xs={24} md={12}>
                            <Form.Item
                                name="standard_name"
                                label="Tên chính (TEN_TB)"
                                rules={[{ required: true, message: 'Vui lòng nhập tên chính' }]}
                            >
                                <Input placeholder="VD: Máy đo đường huyết..." />
                            </Form.Item>
                        </Col>
                        <Col xs={24} md={12}>
                            <Form.Item name="ten_bv" label="Tên Bệnh viện / HIS (Để khoa nhận diện khi nhập)">
                                <Input placeholder="VD: Máy đo đường huyết - Khoa Nội..." />
                            </Form.Item>
                        </Col>

                        <Col xs={24} md={8}>
                            <Form.Item name="ten_ketoan" label="Tên Kế toán">
                                <Input placeholder="Tên theo sổ sách kế toán (nếu khác)" />
                            </Form.Item>
                        </Col>
                        <Col xs={24} md={8}>
                            <Form.Item name="loai_thiet_bi" label="Loại thiết bị">
                                <AutoComplete
                                    allowClear
                                    placeholder="Chọn hoặc nhập loại..."
                                    options={equipmentTypes.map((t) => ({ value: t.name, label: t.name }))}
                                />
                            </Form.Item>
                        </Col>
                        <Col xs={24} md={8}>
                            <Form.Item name="unit" label="Đơn vị tính">
                                <AutoComplete
                                    allowClear
                                    placeholder="Cái, Bộ, Máy..."
                                    options={units.map((u) => ({ value: u.name, label: u.name }))}
                                />
                            </Form.Item>
                        </Col>

                        <Col xs={24} md={8}>
                            <Form.Item name="ma_may_bhyt" label="Mã máy BHYT (Nguyên văn Cổng BHXH)">
                                <Input placeholder="VD: ĐH.3[muon].G103..." />
                            </Form.Item>
                        </Col>
                        <Col xs={24} md={8}>
                            <Form.Item name="serial" label="Số Serial">
                                <Input />
                            </Form.Item>
                        </Col>
                        <Col xs={24} md={8}>
                            <Form.Item name="nguon_so_huu" label="Nguồn sở hữu / Hợp đồng">
                                <Input placeholder="1=BV, 2[thue], 3[muon]..." />
                            </Form.Item>
                        </Col>

                        <Col xs={24} md={6}>
                            <Form.Item name="ky_hieu" label="Ký hiệu / Model">
                                <Input />
                            </Form.Item>
                        </Col>
                        <Col xs={24} md={6}>
                            <Form.Item name="so_luu_hanh" label="Số lưu hành (VT-TBYT)">
                                <Input />
                            </Form.Item>
                        </Col>
                        <Col xs={24} md={6}>
                            <Form.Item name="hang_sx" label="Hãng sản xuất">
                                <AutoComplete
                                    allowClear
                                    placeholder="Chọn hoặc nhập hãng SX..."
                                    options={manufacturers.map((m) => ({ value: m.name, label: m.name }))}
                                />
                            </Form.Item>
                        </Col>
                        <Col xs={12} md={4}>
                            <Form.Item name="nuoc_sx" label="Nước sản xuất">
                                <AutoComplete
                                    allowClear
                                    placeholder="Nước SX..."
                                    options={countries.map((c) => ({ value: c.name, label: c.name }))}
                                />
                            </Form.Item>
                        </Col>
                        <Col xs={12} md={2}>
                            <Form.Item name="nam_sx" label="Năm SX">
                                <InputNumber className="w-full" min={1950} max={2099} />
                            </Form.Item>
                        </Col>

                        <Col span={24}>
                            <Form.Item name="aliasesText" label="Các tên biến thể / từ khóa nhận diện (ngăn cách bởi dấu phẩy)">
                                <Input placeholder="VD: Máy tính HP, Cây máy vi tính HP, PC HP" />
                            </Form.Item>
                        </Col>
                    </Row>
                </Form>
            </Modal>

            <SyncMau06ToEquipmentModal
                open={syncMau06Open}
                onClose={() => {
                    setSyncMau06Open(false);
                    fetchCatalogs();
                }}
                selectedIds={[]}
            />

            <SyncCatalogToMau06Modal
                open={syncToMau06Open}
                onClose={() => setSyncToMau06Open(false)}
                onSynced={fetchCatalogs}
            />

            <LinkedSyncWarningModal
                open={Boolean(syncWarningData)}
                loading={syncWarningLoading}
                data={syncWarningData}
                onCancel={() => {
                    setSyncWarningData(null);
                    setPendingSyncRetry(null);
                }}
                onConfirmOnlySource={async () => {
                    if (!pendingSyncRetry) return;
                    setSyncWarningLoading(true);
                    try {
                        await pendingSyncRetry('ONLY_SOURCE');
                    } finally {
                        setSyncWarningLoading(false);
                        setSyncWarningData(null);
                        setPendingSyncRetry(null);
                    }
                }}
                onConfirmBoth={async () => {
                    if (!pendingSyncRetry) return;
                    setSyncWarningLoading(true);
                    try {
                        await pendingSyncRetry('BOTH');
                    } finally {
                        setSyncWarningLoading(false);
                        setSyncWarningData(null);
                        setPendingSyncRetry(null);
                    }
                }}
            />
        </div>
    );
}
