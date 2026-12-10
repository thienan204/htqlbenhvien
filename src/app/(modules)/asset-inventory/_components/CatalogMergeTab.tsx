'use client';

import React, { useState, useEffect } from 'react';
import {
    Alert,
    Button,
    Card,
    Col,
    Form,
    Input,
    Modal,
    Popconfirm,
    Radio,
    Row,
    Select,
    Space,
    Table,
    Tabs,
    Tag,
    Typography,
    message,
} from 'antd';
import { ApartmentOutlined, DeleteOutlined, EditOutlined, MergeCellsOutlined, PlusOutlined } from '@ant-design/icons';
import { ASSET_DOMAIN_META, ASSET_DOMAIN_OPTIONS, AssetDomain } from '@/lib/asset-inventory/types';

const { Text } = Typography;

interface RawNameGroup {
    key: string;
    ten_tscd: string;
    asset_domain: AssetDomain;
    catalog_id: string | null;
    catalog_name: string | null;
    row_count: number;
    total_kk_qty: number;
    department_count: number;
    departments: string[];
    models: string[];
    has_locked: boolean;
}

interface CatalogSummaryDTO {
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
    asset_domain: AssetDomain;
    group_name?: string | null;
    unit?: string | null;
    aliases: string[];
    item_count: number;
    department_count: number;
    total_kk_qty: number;
    total_kk_nguyen_gia: number;
    departments_breakdown: Array<{
        ma_khoa: string;
        ten_khoa: string;
        kk_so_luong: number;
        kk_nguyen_gia: number;
    }>;
}

interface CatalogMergeTabProps {
    selectedYear: number;
    isAdmin: boolean;
    onMerged: () => void;
}

export default function CatalogMergeTab({ selectedYear, isAdmin, onMerged }: CatalogMergeTabProps) {
    const [loading, setLoading] = useState(false);
    const [rawGroups, setRawGroups] = useState<RawNameGroup[]>([]);
    const [catalogs, setCatalogs] = useState<CatalogSummaryDTO[]>([]);
    const [selectedKeys, setSelectedKeys] = useState<string[]>([]);
    const [onlyUnmapped, setOnlyUnmapped] = useState<boolean>(false);
    const [searchText, setSearchText] = useState<string>('');

    // Merge Modal
    const [mergeModalOpen, setMergeModalOpen] = useState(false);
    const [mergeMode, setMergeMode] = useState<'EXISTING' | 'NEW'>('NEW');
    const [targetCatalogId, setTargetCatalogId] = useState<string | undefined>(undefined);
    const [newName, setNewName] = useState<string>('');
    const [newDomain, setNewDomain] = useState<AssetDomain>('CNTT');
    const [newUnit, setNewUnit] = useState<string>('Cái');
    const [merging, setMerging] = useState(false);

    // Edit/Create Catalog Modal
    const [catModalOpen, setCatModalOpen] = useState(false);
    const [editingCat, setEditingCat] = useState<CatalogSummaryDTO | null>(null);
    const [catForm] = Form.useForm();

    const fetchAll = async () => {
        setLoading(true);
        try {
            const [rawRes, catRes] = await Promise.all([
                fetch(`/api/asset-inventory/catalogs/merge?year=${selectedYear}&unmapped=${onlyUnmapped}`),
                fetch(`/api/asset-inventory/catalogs?year=${selectedYear}`),
            ]);
            if (rawRes.ok) setRawGroups(await rawRes.json());
            if (catRes.ok) setCatalogs(await catRes.json());
        } catch {
            message.error('Lỗi tải dữ liệu chuẩn hóa danh mục');
        } finally {
            setLoading(false);
        }
    };

    useEffect(() => {
        fetchAll();
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [selectedYear, onlyUnmapped]);

    const selectedRows = rawGroups.filter((g) => selectedKeys.includes(g.key));
    const selectedSourceNames = Array.from(new Set(selectedRows.map((r) => r.ten_tscd)));

    const openMergeModal = () => {
        if (selectedSourceNames.length === 0) {
            message.warning('Vui lòng tick chọn ít nhất 1 tên tài sản để gộp');
            return;
        }
        setNewName(selectedSourceNames[0] || '');
        setNewDomain(selectedRows[0]?.asset_domain || 'CNTT');
        setMergeMode(catalogs.length > 0 ? 'EXISTING' : 'NEW');
        setMergeModalOpen(true);
    };

    const handleConfirmMerge = async () => {
        if (mergeMode === 'EXISTING' && !targetCatalogId) {
            message.warning('Vui lòng chọn Danh mục chuẩn đích');
            return;
        }
        if (mergeMode === 'NEW' && !newName.trim()) {
            message.warning('Vui lòng nhập Tên danh mục chuẩn mới');
            return;
        }

        setMerging(true);
        try {
            const res = await fetch('/api/asset-inventory/catalogs/merge', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    source_names: selectedSourceNames,
                    year: selectedYear,
                    include_locked: false,
                    ...(mergeMode === 'EXISTING'
                        ? { target_catalog_id: targetCatalogId }
                        : {
                              new_catalog: {
                                  standard_name: newName.trim(),
                                  asset_domain: newDomain,
                                  unit: newUnit,
                              },
                          }),
                }),
            });
            const data = await res.json();
            if (!res.ok) {
                message.error(data.error || 'Lỗi khi gộp danh mục');
                return;
            }
            message.success(data.message);
            setMergeModalOpen(false);
            setSelectedKeys([]);
            fetchAll();
            onMerged();
        } catch {
            message.error('Lỗi kết nối khi gộp danh mục');
        } finally {
            setMerging(false);
        }
    };

    const handleSaveCatalog = async () => {
        try {
            const values = await catForm.validateFields();
            const url = editingCat
                ? `/api/asset-inventory/catalogs/${editingCat.id}`
                : '/api/asset-inventory/catalogs';
            const method = editingCat ? 'PUT' : 'POST';
            const res = await fetch(url, {
                method,
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ ...values, sync_items_domain: true }),
            });
            const data = await res.json();
            if (!res.ok) {
                message.error(data.error || 'Không thể lưu danh mục');
                return;
            }
            message.success(editingCat ? 'Đã cập nhật danh mục chuẩn' : 'Đã tạo danh mục chuẩn');
            setCatModalOpen(false);
            fetchAll();
            onMerged();
        } catch {
            // Form validation
        }
    };

    const handleDeleteCatalog = async (id: string) => {
        try {
            const res = await fetch(`/api/asset-inventory/catalogs/${id}`, { method: 'DELETE' });
            if (res.ok) {
                message.success('Đã xóa danh mục chuẩn');
                fetchAll();
                onMerged();
            }
        } catch {
            message.error('Lỗi khi xóa');
        }
    };

    const filteredRaw = rawGroups.filter((g) => {
        const q = searchText.trim().toLowerCase();
        if (!q) return true;
        return (
            g.ten_tscd.toLowerCase().includes(q) ||
            (g.catalog_name && g.catalog_name.toLowerCase().includes(q)) ||
            g.departments.some((d) => d.toLowerCase().includes(q))
        );
    });

    return (
        <>
        <Tabs
            type="card"
            items={[
                {
                    key: 'merge_tool',
                    label: '1. Gom tên biến thể từ 42 Khoa về 1 Danh mục',
                    children: (
                        <Card
                            size="small"
                            extra={
                                <Space wrap>
                                    <Select
                                        value={onlyUnmapped ? 'UNMAPPED' : 'ALL'}
                                        className="w-52"
                                        options={[
                                            { value: 'ALL', label: 'Tất cả tên đang có' },
                                            { value: 'UNMAPPED', label: 'Chỉ tên chưa gắn chuẩn' },
                                        ]}
                                        onChange={(v) => setOnlyUnmapped(v === 'UNMAPPED')}
                                    />
                                    <Input.Search
                                        allowClear
                                        placeholder="Tìm tên thiết bị, tên khoa..."
                                        className="w-64"
                                        value={searchText}
                                        onChange={(e) => setSearchText(e.target.value)}
                                    />
                                    {isAdmin && (
                                        <Button
                                            type="primary"
                                            icon={<MergeCellsOutlined />}
                                            disabled={selectedSourceNames.length === 0}
                                            onClick={openMergeModal}
                                            className="bg-blue-600"
                                        >
                                            Gộp ({selectedSourceNames.length} tên) vào 1 Danh mục
                                        </Button>
                                    )}
                                </Space>
                            }
                        >
                            <Alert
                                type="info"
                                showIcon
                                className="mb-3"
                                title="Ví dụ: 10 khoa ghi khác nhau ('Máy tính HP', 'Cây máy ví tính HP', 'PC HP') → Tick chọn tất cả rồi bấm 'Gộp vào 1 Danh mục' để quy về duy nhất 'Máy tính để bàn HP'."
                            />
                            <Table
                                size="small"
                                bordered
                                loading={loading}
                                rowKey="key"
                                dataSource={filteredRaw}
                                rowSelection={
                                    isAdmin
                                        ? {
                                              selectedRowKeys: selectedKeys,
                                              onChange: (keys) => setSelectedKeys(keys as string[]),
                                          }
                                        : undefined
                                }
                                pagination={{ pageSize: 20, showSizeChanger: true }}
                                columns={[
                                    { title: 'Tên gốc trên file các Khoa', dataIndex: 'ten_tscd', width: 240, render: (v) => <strong>{v}</strong> },
                                    {
                                        title: 'Danh mục chuẩn hiện tại',
                                        width: 220,
                                        render: (_, rec) =>
                                            rec.catalog_name ? (
                                                <Tag color="cyan">{rec.catalog_name}</Tag>
                                            ) : (
                                                <Tag color="orange">Chưa gắn chuẩn</Tag>
                                            ),
                                    },
                                    {
                                        title: 'Phân loại',
                                        dataIndex: 'asset_domain',
                                        width: 120,
                                        render: (d: AssetDomain) => (
                                            <Tag color={ASSET_DOMAIN_META[d]?.color}>{ASSET_DOMAIN_META[d]?.shortLabel}</Tag>
                                        ),
                                    },
                                    {
                                        title: 'Số khoa dùng',
                                        dataIndex: 'department_count',
                                        width: 105,
                                        align: 'center',
                                        render: (n) => <Tag color="blue">{n} khoa</Tag>,
                                    },
                                    {
                                        title: 'Tổng SL (KK)',
                                        dataIndex: 'total_kk_qty',
                                        width: 105,
                                        align: 'right',
                                        render: (n: number) => <strong>{n.toLocaleString('vi-VN')}</strong>,
                                    },
                                    {
                                        title: 'Các khoa đang có',
                                        render: (_, rec) => (
                                            <Space wrap size={[4, 4]}>
                                                {rec.departments.slice(0, 6).map((d, i) => (
                                                    <Tag key={i}>{d}</Tag>
                                                ))}
                                                {rec.departments.length > 6 && (
                                                    <Tag>+{rec.departments.length - 6} khoa khác</Tag>
                                                )}
                                            </Space>
                                        ),
                                    },
                                ]}
                            />
                        </Card>
                    ),
                },
                {
                    key: 'summary_catalogs',
                    label: `2. Tổng hợp toàn viện theo Danh mục chuẩn (${catalogs.length})`,
                    children: (
                        <Card
                            size="small"
                            extra={
                                isAdmin && (
                                    <Button
                                        type="primary"
                                        icon={<PlusOutlined />}
                                        onClick={() => {
                                            setEditingCat(null);
                                            catForm.resetFields();
                                            catForm.setFieldsValue({ asset_domain: 'CNTT' });
                                            setCatModalOpen(true);
                                        }}
                                        className="bg-blue-600"
                                    >
                                        Thêm Danh mục chuẩn
                                    </Button>
                                )
                            }
                        >
                            <Table
                                size="small"
                                bordered
                                loading={loading}
                                rowKey="id"
                                dataSource={catalogs}
                                expandable={{
                                    expandedRowRender: (rec) => (
                                        <div className="p-2 bg-slate-50 rounded">
                                            <div className="mb-2 font-medium text-slate-700">
                                                Phân bổ tại các Khoa/Phòng năm {selectedYear}:
                                            </div>
                                            {rec.departments_breakdown.length === 0 ? (
                                                <Text type="secondary">Chưa có khoa nào gắn danh mục này trong năm {selectedYear}</Text>
                                            ) : (
                                                <Table
                                                    size="small"
                                                    pagination={false}
                                                    rowKey="ma_khoa"
                                                    dataSource={rec.departments_breakdown}
                                                    columns={[
                                                        { title: 'Khoa / Phòng', dataIndex: 'ten_khoa' },
                                                        { title: 'Số lượng kiểm kê', dataIndex: 'kk_so_luong', align: 'right', render: (v: number) => <strong>{v}</strong> },
                                                        { title: 'Nguyên giá', dataIndex: 'kk_nguyen_gia', align: 'right', render: (v: number) => v.toLocaleString('vi-VN') },
                                                    ]}
                                                />
                                            )}
                                        </div>
                                    ),
                                }}
                                columns={[
                                    { title: 'Mã chuẩn', dataIndex: 'code', width: 130, render: (v) => <Text code>{v}</Text> },
                                    {
                                        title: 'Tên Danh mục chuẩn duy nhất',
                                        dataIndex: 'standard_name',
                                        width: 240,
                                        render: (v, rec) => (
                                            <div>
                                                <Space>
                                                    <ApartmentOutlined className="text-blue-500" />
                                                    <strong>{v}</strong>
                                                </Space>
                                                {rec.ten_bv && (
                                                    <div className="text-xs text-teal-700">HIS: {rec.ten_bv}</div>
                                                )}
                                            </div>
                                        ),
                                    },
                                    {
                                        title: 'Thông số Mẫu 06 / Serial',
                                        width: 220,
                                        render: (_, rec) =>
                                            rec.ma_may_bhyt || rec.serial || rec.ky_hieu || rec.so_luu_hanh ? (
                                                <div className="text-xs space-y-0.5">
                                                    {rec.ma_may_bhyt && (
                                                        <div className="text-indigo-700 whitespace-pre">BHYT: {rec.ma_may_bhyt}</div>
                                                    )}
                                                    {rec.serial && <div>SN: <strong>{rec.serial}</strong></div>}
                                                    {(rec.ky_hieu || rec.so_luu_hanh) && (
                                                        <div className="text-slate-500">
                                                            {[rec.ky_hieu, rec.so_luu_hanh ? `LH: ${rec.so_luu_hanh}` : ''].filter(Boolean).join(' • ')}
                                                        </div>
                                                    )}
                                                </div>
                                            ) : (
                                                <Text type="secondary">-</Text>
                                            ),
                                    },
                                    {
                                        title: 'Phân loại',
                                        dataIndex: 'asset_domain',
                                        width: 130,
                                        render: (d: AssetDomain) => (
                                            <Tag color={ASSET_DOMAIN_META[d]?.color}>{ASSET_DOMAIN_META[d]?.shortLabel}</Tag>
                                        ),
                                    },
                                    {
                                        title: 'Các tên biến thể đã gom',
                                        render: (_, rec) => (
                                            <Space wrap size={[4, 4]}>
                                                {(rec.aliases || []).map((a, idx) => (
                                                    <Tag key={idx}>{a}</Tag>
                                                ))}
                                            </Space>
                                        ),
                                    },
                                    {
                                        title: 'Số khoa',
                                        dataIndex: 'department_count',
                                        width: 90,
                                        align: 'center',
                                        render: (n) => <Tag color="blue">{n}</Tag>,
                                    },
                                    {
                                        title: `Tổng SL (${selectedYear})`,
                                        dataIndex: 'total_kk_qty',
                                        width: 110,
                                        align: 'right',
                                        render: (n: number) => <strong className="text-blue-600">{n.toLocaleString('vi-VN')}</strong>,
                                    },
                                    ...(isAdmin
                                        ? [
                                              {
                                                  title: 'Thao tác',
                                                  width: 110,
                                                  align: 'center' as const,
                                                  render: (_: unknown, rec: CatalogSummaryDTO) => (
                                                      <Space>
                                                          <Button
                                                              type="text"
                                                              size="small"
                                                              icon={<EditOutlined />}
                                                              onClick={() => {
                                                                  setEditingCat(rec);
                                                                  catForm.setFieldsValue(rec);
                                                                  setCatModalOpen(true);
                                                              }}
                                                          />
                                                          <Popconfirm title="Xóa danh mục chuẩn này?" onConfirm={() => handleDeleteCatalog(rec.id)}>
                                                              <Button type="text" danger size="small" icon={<DeleteOutlined />} />
                                                          </Popconfirm>
                                                      </Space>
                                                  ),
                                              },
                                          ]
                                        : []),
                                ]}
                            />
                        </Card>
                    ),
                },
            ]}
        />

        <Modal
            title={`Gộp ${selectedSourceNames.length} tên tài sản về 1 Danh mục chuẩn duy nhất`}
            open={mergeModalOpen}
            onCancel={() => setMergeModalOpen(false)}
            onOk={handleConfirmMerge}
            confirmLoading={merging}
            okText="Xác nhận Gộp"
            cancelText="Hủy"
            width={640}
        >
            <div className="mb-3">
                <Text strong>Các tên đang chọn gộp:</Text>
                <div className="mt-1 flex flex-wrap gap-1">
                    {selectedSourceNames.map((n, idx) => (
                        <Tag key={idx} color="blue">{n}</Tag>
                    ))}
                </div>
            </div>

            <Radio.Group
                className="mb-3"
                value={mergeMode}
                onChange={(e) => setMergeMode(e.target.value)}
            >
                <Radio value="EXISTING" disabled={catalogs.length === 0}>
                    Gộp vào Danh mục chuẩn đã có
                </Radio>
                <Radio value="NEW">Tạo Danh mục chuẩn mới</Radio>
            </Radio.Group>

            {mergeMode === 'EXISTING' ? (
                <Form layout="vertical">
                    <Form.Item label="Chọn Danh mục chuẩn đích" required>
                        <Select
                            showSearch
                            optionFilterProp="label"
                            placeholder="Chọn danh mục chuẩn..."
                            value={targetCatalogId}
                            options={catalogs.map((c) => ({
                                value: c.id,
                                label: `${c.standard_name} (${ASSET_DOMAIN_META[c.asset_domain]?.shortLabel})`,
                            }))}
                            onChange={setTargetCatalogId}
                        />
                    </Form.Item>
                </Form>
            ) : (
                <Form layout="vertical">
                    <Row gutter={12}>
                        <Col span={14}>
                            <Form.Item label="Tên Danh mục chuẩn duy nhất" required>
                                <Input
                                    value={newName}
                                    onChange={(e) => setNewName(e.target.value)}
                                    placeholder="VD: Máy tính để bàn HP"
                                />
                            </Form.Item>
                        </Col>
                        <Col span={10}>
                            <Form.Item label="Phân loại" required>
                                <Select
                                    value={newDomain}
                                    options={ASSET_DOMAIN_OPTIONS}
                                    onChange={(val) => setNewDomain(val)}
                                />
                            </Form.Item>
                        </Col>
                        <Col span={24}>
                            <Form.Item label="Đơn vị tính">
                                <Input value={newUnit} onChange={(e) => setNewUnit(e.target.value)} />
                            </Form.Item>
                        </Col>
                    </Row>
                </Form>
            )}
        </Modal>

        <Modal
            title={editingCat ? 'Cập nhật Danh mục chuẩn' : 'Thêm Danh mục chuẩn mới'}
            open={catModalOpen}
            onCancel={() => setCatModalOpen(false)}
            onOk={handleSaveCatalog}
            okText="Lưu"
            cancelText="Hủy"
        >
            <Form form={catForm} layout="vertical">
                <Form.Item
                    name="standard_name"
                    label="Tên Danh mục chuẩn"
                    rules={[{ required: true, message: 'Vui lòng nhập tên chuẩn' }]}
                >
                    <Input placeholder="VD: Máy tính để bàn HP" />
                </Form.Item>
                <Form.Item name="asset_domain" label="Phân loại" rules={[{ required: true }]}>
                    <Select options={ASSET_DOMAIN_OPTIONS} />
                </Form.Item>
                <Form.Item name="unit" label="Đơn vị tính">
                    <Input placeholder="VD: Cái, Bộ, Chiếc..." />
                </Form.Item>
                <Form.Item name="description" label="Mô tả thêm">
                    <Input.TextArea rows={2} />
                </Form.Item>
            </Form>
        </Modal>
        </>
    );
}
