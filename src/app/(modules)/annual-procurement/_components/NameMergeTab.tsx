'use client';

import React, { useEffect, useMemo, useState } from 'react';
import {
    Alert,
    AutoComplete,
    Button,
    Card,
    Checkbox,
    Col,
    Input,
    Modal,
    Popconfirm,
    Radio,
    Row,
    Select,
    Space,
    Table,
    Tag,
    Typography,
    message,
} from 'antd';
import {
    ApartmentOutlined,
    CheckCircleOutlined,
    MergeCellsOutlined,
    ReloadOutlined,
    ScissorOutlined,
    SearchOutlined,
} from '@ant-design/icons';
import { computeNameSimilarity } from '@/lib/annual-procurement/normalize';
import type {
    CampaignDTO,
    CatalogSuggestionDTO,
    NameGroupDTO,
} from '@/lib/annual-procurement/types';

const { Text } = Typography;

interface NameMergeTabProps {
    campaign: CampaignDTO | null;
    catalogs: CatalogSuggestionDTO[];
    unitSuggestions: string[];
    refreshSignal: number;
    onMerged: () => void;
}

export default function NameMergeTab({
    campaign,
    catalogs,
    unitSuggestions,
    refreshSignal,
    onMerged,
}: NameMergeTabProps) {
    const [loading, setLoading] = useState(false);
    const [groups, setGroups] = useState<NameGroupDTO[]>([]);
    const [onlyUnmapped, setOnlyUnmapped] = useState(false);
    const [searchText, setSearchText] = useState('');
    const [selectedKeys, setSelectedKeys] = useState<string[]>([]);

    const [mergeModalOpen, setMergeModalOpen] = useState(false);
    const [mergeMode, setMergeMode] = useState<'CATALOG' | 'CUSTOM'>('CATALOG');
    const [selectedCatalogId, setSelectedCatalogId] = useState<string | undefined>(undefined);
    const [customStandardName, setCustomStandardName] = useState('');
    const [standardUnit, setStandardUnit] = useState('Cái');
    const [applyScope, setApplyScope] = useState<'CAMPAIGN' | 'DOMAIN_ALL'>('CAMPAIGN');
    const [merging, setMerging] = useState(false);

    const fetchGroups = async () => {
        if (!campaign) return;
        setLoading(true);
        try {
            const res = await fetch(
                `/api/annual-procurement/merge-names?campaignId=${encodeURIComponent(campaign.id)}&domain=${campaign.asset_domain}`
            );
            if (!res.ok) {
                const err = await res.json();
                message.error(err.error || 'Lỗi tải dữ liệu chuẩn hóa tên');
                return;
            }
            const data = (await res.json()) as { groups: NameGroupDTO[] };
            setGroups(data.groups || []);
            setSelectedKeys([]);
        } catch {
            message.error('Lỗi kết nối khi tải danh sách tên dự trù');
        } finally {
            setLoading(false);
        }
    };

    useEffect(() => {
        fetchGroups();
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [campaign?.id, refreshSignal]);

    const filteredGroups = useMemo(() => {
        const q = searchText.trim().toLowerCase();
        return groups.filter((g) => {
            if (onlyUnmapped && g.standardName) return false;
            if (
                q &&
                !g.rawName.toLowerCase().includes(q) &&
                !(g.standardName || '').toLowerCase().includes(q)
            ) {
                return false;
            }
            return true;
        });
    }, [groups, onlyUnmapped, searchText]);

    const selectedRows = useMemo(
        () => groups.filter((g) => selectedKeys.includes(g.key)),
        [groups, selectedKeys]
    );

    const existingStandardNames = useMemo(() => {
        const set = new Set<string>();
        catalogs.forEach((c) => set.add(c.standard_name));
        groups.forEach((g) => {
            if (g.standardName) set.add(g.standardName);
        });
        return Array.from(set).sort((a, b) => a.localeCompare(b));
    }, [catalogs, groups]);

    const openMergeModal = () => {
        if (selectedRows.length === 0) {
            message.warning('Hãy tick chọn ít nhất 1 tên hàng muốn gộp');
            return;
        }

        const first = selectedRows[0];
        // Tự động gợi ý catalog gần giống nhất
        let bestCat: CatalogSuggestionDTO | null = null;
        let bestScore = 0;
        for (const c of catalogs) {
            const score = computeNameSimilarity(first.rawName, c.standard_name);
            if (score > bestScore) {
                bestScore = score;
                bestCat = c;
            }
        }

        if (bestCat && bestScore >= 0.5) {
            setMergeMode('CATALOG');
            setSelectedCatalogId(bestCat.id);
            setStandardUnit(bestCat.unit || first.unitSuggestions[0] || 'Cái');
            setCustomStandardName(bestCat.standard_name);
        } else {
            setMergeMode('CUSTOM');
            setSelectedCatalogId(undefined);
            setCustomStandardName(first.standardName || first.rawName);
            setStandardUnit(first.unitSuggestions[0] || 'Cái');
        }
        setMergeModalOpen(true);
    };

    const handleConfirmMerge = async () => {
        if (!campaign) return;
        let finalStandardName = customStandardName.trim();
        let finalCatalogId: string | null = null;

        if (mergeMode === 'CATALOG') {
            const cat = catalogs.find((c) => c.id === selectedCatalogId);
            if (!cat) {
                message.warning('Vui lòng chọn 1 tên chuẩn từ danh mục');
                return;
            }
            finalStandardName = cat.standard_name;
            finalCatalogId = cat.id;
        } else if (!finalStandardName) {
            message.warning('Vui lòng nhập tên chuẩn thống nhất');
            return;
        }

        setMerging(true);
        try {
            const rawNames = Array.from(new Set(selectedRows.map((r) => r.rawName)));
            const res = await fetch('/api/annual-procurement/merge-names', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    campaignId: campaign.id,
                    rawNames,
                    standardName: finalStandardName,
                    standardUnit: standardUnit.trim() || 'Cái',
                    catalogId: finalCatalogId,
                    applyScope,
                }),
            });
            const data = await res.json();
            if (!res.ok) {
                message.error(data.error || 'Lỗi gộp tên dự trù');
                return;
            }
            message.success(
                `Đã gộp ${rawNames.length} tên gốc về "${finalStandardName}" (${data.updatedItemsCount} dòng cập nhật)!`
            );
            setMergeModalOpen(false);
            await fetchGroups();
            onMerged();
        } catch {
            message.error('Lỗi kết nối khi gộp tên');
        } finally {
            setMerging(false);
        }
    };

    const handleUnmerge = async (row: NameGroupDTO) => {
        if (!campaign) return;
        try {
            const res = await fetch(
                `/api/annual-procurement/merge-names?campaignId=${encodeURIComponent(campaign.id)}&rawName=${encodeURIComponent(row.rawName)}`,
                { method: 'DELETE' }
            );
            if (!res.ok) {
                const err = await res.json();
                message.error(err.error || 'Lỗi hủy gộp');
                return;
            }
            message.success(`Đã hủy quy tắc gộp cho "${row.rawName}"`);
            await fetchGroups();
            onMerged();
        } catch {
            message.error('Lỗi kết nối khi hủy gộp');
        }
    };

    if (!campaign) {
        return <Card>Chưa chọn đợt dự trù.</Card>;
    }

    const unmappedCount = groups.filter((g) => !g.standardName).length;

    return (
        <div className="space-y-4">
            <Alert
                type="info"
                showIcon
                message="Chuẩn hóa & Đồng nhất tên dự trù (Bảo toàn dữ liệu gốc của Khoa)"
                description="Quy tắc gộp tên được lưu riêng trong bảng ánh xạ của phân hệ Dự trù (không làm thay đổi danh mục bên Kiểm kê tài sản). Tên gốc Khoa viết vẫn giữ nguyên trên phiếu ký, còn Bảng tổng hợp sẽ tự gom cộng dồn theo Tên chuẩn."
            />

            <Card
                size="small"
                title={
                    <Space>
                        <ApartmentOutlined />
                        <span>Danh sách tên hàng hóa các Khoa đã ghi ({groups.length} nhóm tên gốc)</span>
                        {unmappedCount > 0 ? (
                            <Tag color="orange">{unmappedCount} tên chưa đồng nhất</Tag>
                        ) : (
                            <Tag color="green" icon={<CheckCircleOutlined />}>
                                Đã đồng nhất 100%
                            </Tag>
                        )}
                    </Space>
                }
                extra={
                    <Space wrap>
                        <Input
                            allowClear
                            prefix={<SearchOutlined />}
                            placeholder="Tìm tên gốc hoặc tên chuẩn..."
                            style={{ width: 230 }}
                            value={searchText}
                            onChange={(e) => setSearchText(e.target.value)}
                        />
                        <Checkbox
                            checked={onlyUnmapped}
                            onChange={(e) => setOnlyUnmapped(e.target.checked)}
                        >
                            Chỉ xem chưa đồng nhất
                        </Checkbox>
                        <Button icon={<ReloadOutlined />} onClick={fetchGroups} loading={loading}>
                            Làm mới
                        </Button>
                        <Button
                            type="primary"
                            icon={<MergeCellsOutlined />}
                            disabled={selectedKeys.length === 0}
                            onClick={openMergeModal}
                        >
                            Gộp {selectedKeys.length > 0 ? `(${selectedKeys.length})` : ''} về Tên chuẩn
                        </Button>
                    </Space>
                }
            >
                <Table<NameGroupDTO>
                    rowKey="key"
                    loading={loading}
                    size="small"
                    dataSource={filteredGroups}
                    pagination={{ pageSize: 20, showSizeChanger: true }}
                    rowSelection={{
                        selectedRowKeys: selectedKeys,
                        onChange: (keys) => setSelectedKeys(keys.map(String)),
                    }}
                    columns={[
                        {
                            title: 'Tên gốc Khoa ghi / OCR đọc',
                            dataIndex: 'rawName',
                            width: 260,
                            render: (val: string) => <Text strong>{val}</Text>,
                        },
                        {
                            title: 'Tên chuẩn thống nhất',
                            dataIndex: 'standardName',
                            width: 260,
                            render: (val: string | null) =>
                                val ? (
                                    <Tag color="green" className="text-sm py-0.5">
                                        {val}
                                    </Tag>
                                ) : (
                                    <Tag color="warning">Chưa gộp tên chuẩn</Tag>
                                ),
                        },
                        {
                            title: 'ĐVT',
                            dataIndex: 'unitSuggestions',
                            width: 90,
                            align: 'center',
                            render: (units: string[]) => units.join(', ') || '-',
                        },
                        {
                            title: 'Tổng SL',
                            dataIndex: 'totalRequestedQty',
                            width: 90,
                            align: 'center',
                            render: (v: number) => <Text strong>{v}</Text>,
                        },
                        {
                            title: 'Các Khoa đề xuất',
                            render: (_, row) => (
                                <Space wrap size={[4, 4]}>
                                    <Tag color="blue">{row.departmentCount} khoa</Tag>
                                    {row.departments.slice(0, 4).map((d) => (
                                        <Tag key={d} className="m-0 text-xs">
                                            {d}
                                        </Tag>
                                    ))}
                                    {row.departments.length > 4 && (
                                        <Text type="secondary" className="text-xs">
                                            +{row.departments.length - 4} khoa khác
                                        </Text>
                                    )}
                                </Space>
                            ),
                        },
                        {
                            title: 'Thao tác',
                            width: 110,
                            align: 'center',
                            render: (_, row) =>
                                row.standardName ? (
                                    <Popconfirm
                                        title="Hủy quy tắc gộp cho tên này?"
                                        onConfirm={() => handleUnmerge(row)}
                                    >
                                        <Button size="small" icon={<ScissorOutlined />} danger type="text">
                                            Tách lại
                                        </Button>
                                    </Popconfirm>
                                ) : null,
                        },
                    ]}
                />
            </Card>

            <Modal
                open={mergeModalOpen}
                onCancel={() => setMergeModalOpen(false)}
                title="Gộp tên dự trù về một Tên chuẩn thống nhất"
                okText="Xác nhận Gộp tên"
                confirmLoading={merging}
                onOk={handleConfirmMerge}
                width={650}
            >
                <div className="space-y-4">
                    <div>
                        <div className="text-xs text-slate-500 mb-1">Các tên gốc đang chọn để gộp:</div>
                        <Space wrap>
                            {selectedRows.map((r) => (
                                <Tag key={r.key} color="purple">
                                    {r.rawName} ({r.totalRequestedQty})
                                </Tag>
                            ))}
                        </Space>
                    </div>

                    <div>
                        <div className="text-xs font-medium mb-1">Chọn nguồn Tên chuẩn:</div>
                        <Radio.Group
                            value={mergeMode}
                            onChange={(e) => setMergeMode(e.target.value)}
                            className="mb-2"
                        >
                            <Radio value="CATALOG">Chọn từ Danh mục Thiết bị chuẩn ({catalogs.length} mục)</Radio>
                            <Radio value="CUSTOM">Nhập / Chọn tên chuẩn tùy chỉnh</Radio>
                        </Radio.Group>

                        {mergeMode === 'CATALOG' ? (
                            <Select
                                className="w-full"
                                showSearch
                                optionFilterProp="label"
                                placeholder="Tìm tên chuẩn trong danh mục..."
                                value={selectedCatalogId}
                                options={catalogs.map((c) => ({
                                    value: c.id,
                                    label: `${c.standard_name}${c.unit ? ` (${c.unit})` : ''}`,
                                }))}
                                onChange={(val) => {
                                    setSelectedCatalogId(val);
                                    const found = catalogs.find((c) => c.id === val);
                                    if (found?.unit) setStandardUnit(found.unit);
                                }}
                            />
                        ) : (
                            <AutoComplete
                                className="w-full"
                                value={customStandardName}
                                placeholder="VD: Máy vi tính để bàn"
                                options={existingStandardNames.map((n) => ({ value: n, label: n }))}
                                onChange={setCustomStandardName}
                            />
                        )}
                    </div>

                    <Row gutter={12}>
                        <Col span={10}>
                            <div className="text-xs font-medium mb-1">Đơn vị tính chuẩn</div>
                            <AutoComplete
                                className="w-full"
                                value={standardUnit}
                                options={unitSuggestions.map((u) => ({ value: u, label: u }))}
                                onChange={setStandardUnit}
                            />
                        </Col>
                        <Col span={14}>
                            <div className="text-xs font-medium mb-1">Phạm vi áp dụng ngay</div>
                            <Radio.Group
                                value={applyScope}
                                onChange={(e) => setApplyScope(e.target.value)}
                            >
                                <Radio value="CAMPAIGN">Chỉ đợt này (tự lưu cho đợt sau)</Radio>
                                <Radio value="DOMAIN_ALL">Mọi đợt cùng nhóm hàng</Radio>
                            </Radio.Group>
                        </Col>
                    </Row>
                </div>
            </Modal>
        </div>
    );
}

