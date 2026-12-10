'use client';

import React, { useState, useEffect } from 'react';
import {
    Alert,
    Button,
    Card,
    Checkbox,
    Col,
    Drawer,
    Form,
    Input,
    InputNumber,
    Modal,
    Popconfirm,
    Row,
    Select,
    Space,
    Switch,
    Table,
    Tag,
    Tooltip,
    Typography,
    message,
} from 'antd';
import {
    CheckCircleOutlined,
    CloudUploadOutlined,
    DeleteOutlined,
    DownloadOutlined,
    EditOutlined,
    EyeOutlined,
    FullscreenExitOutlined,
    FullscreenOutlined,
    LockOutlined,
    PlusOutlined,
    SyncOutlined,
    UnlockOutlined,
} from '@ant-design/icons';
import {
    ASSET_DOMAIN_META,
    ASSET_DOMAIN_OPTIONS,
    AssetDomain,
    InventoryItemDTO,
} from '@/lib/asset-inventory/types';
import { getBasePath } from '@/utils/config';
import type { CatalogOption } from './UploadAndFormTab';

const { Text } = Typography;

export interface SessionSummaryDTO {
    id: string;
    ma_khoa: string;
    department?: { ma_khoa: string; ten_khoa: string };
    inventory_year: number;
    batch_code?: string;
    batch_name: string;
    team_name?: string | null;
    source_type: string;
    status: string;
    is_locked: boolean;
    locked_at?: string | null;
    locked_by?: string | null;
    synced_to_equipment_at?: string | null;
    updatedAt: string;
    summary: {
        item_count: number;
        kt_so_luong: number;
        kt_nguyen_gia: number;
        kk_so_luong: number;
        kk_nguyen_gia: number;
        cl_so_luong: number;
        cl_nguyen_gia: number;
        synced_count: number;
        domain_counts: Record<string, number>;
    };
}

interface SessionsHistoryTabProps {
    sessions: SessionSummaryDTO[];
    loading: boolean;
    isAdmin: boolean;
    catalogs: CatalogOption[];
    focusedSessionId?: string | null;
    onClearFocus?: () => void;
    onRefresh: () => void;
}

export default function SessionsHistoryTab({
    sessions,
    loading,
    isAdmin,
    catalogs,
    focusedSessionId,
    onClearFocus,
    onRefresh,
}: SessionsHistoryTabProps) {
    const [drawerOpen, setDrawerOpen] = useState(false);
    const [detailLoading, setDetailLoading] = useState(false);
    const [activeSession, setActiveSession] = useState<any>(null);
    const [domainFilter, setDomainFilter] = useState<string>('ALL');
    const [searchText, setSearchText] = useState<string>('');
    const [exportUseStandard, setExportUseStandard] = useState<boolean>(false);
    const [isDrawerFullscreen, setIsDrawerFullscreen] = useState<boolean>(false);
    const [checkedItemIds, setCheckedItemIds] = useState<string[]>([]);
    const [detailCheckFilter, setDetailCheckFilter] = useState<'ALL' | 'CHECKED' | 'UNCHECKED'>('ALL');

    // Item Edit/Create Modal
    const [itemModalOpen, setItemModalOpen] = useState(false);
    const [editingItem, setEditingItem] = useState<InventoryItemDTO | null>(null);
    const [itemSaving, setItemSaving] = useState(false);
    const [itemForm] = Form.useForm();

    // Sync to Equipment Modal (Cách A)
    const [syncModalOpen, setSyncModalOpen] = useState(false);
    const [syncingSession, setSyncingSession] = useState<any>(null);
    const [selectedSyncIds, setSelectedSyncIds] = useState<string[]>([]);
    const [splitQrMap, setSplitQrMap] = useState<Record<string, boolean>>({});
    const [syncLoading, setSyncLoading] = useState(false);

    const openSessionDetail = async (sessionId: string) => {
        setDrawerOpen(true);
        setDetailLoading(true);
        try {
            const res = await fetch(`/api/asset-inventory/sessions/${sessionId}`);
            const data = await res.json();
            if (!res.ok) {
                message.error(data.error || 'Không tải được chi tiết biên bản');
                setDrawerOpen(false);
                return;
            }
            setActiveSession(data);
            try {
                const raw = localStorage.getItem(`asset_inventory_session_check_${sessionId}`);
                setCheckedItemIds(raw ? JSON.parse(raw) : []);
            } catch {
                setCheckedItemIds([]);
            }
        } catch (e) {
            message.error('Lỗi kết nối khi tải chi tiết biên bản');
        } finally {
            setDetailLoading(false);
        }
    };

    useEffect(() => {
        if (focusedSessionId) {
            openSessionDetail(focusedSessionId);
            onClearFocus?.();
        }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [focusedSessionId]);

    const handleLockToggle = async (session: SessionSummaryDTO) => {
        const action = session.is_locked ? 'UNLOCK' : 'LOCK';
        try {
            const res = await fetch(`/api/asset-inventory/sessions/${session.id}`, {
                method: 'PUT',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ action }),
            });
            const data = await res.json();
            if (!res.ok) {
                message.error(data.error || 'Không thể thực hiện thao tác khóa/mở khóa');
                return;
            }
            message.success(action === 'LOCK' ? 'Đã khóa sổ biên bản thành công' : 'Đã mở khóa sổ biên bản');
            onRefresh();
            if (activeSession?.id === session.id) {
                openSessionDetail(session.id);
            }
        } catch (e) {
            message.error('Lỗi kết nối');
        }
    };

    const handleDeleteSession = async (sessionId: string) => {
        try {
            const res = await fetch(`/api/asset-inventory/sessions/${sessionId}`, { method: 'DELETE' });
            const data = await res.json();
            if (!res.ok) {
                message.error(data.error || 'Không thể xóa biên bản');
                return;
            }
            message.success('Đã xóa biên bản kiểm kê');
            if (activeSession?.id === sessionId) setDrawerOpen(false);
            onRefresh();
        } catch (e) {
            message.error('Lỗi kết nối');
        }
    };

    const handleExportExcel = (sessionId: string, useStandard = exportUseStandard) => {
        window.open(
            `${getBasePath()}/api/asset-inventory/sessions/${sessionId}/export?use_standard_name=${useStandard}`,
            '_blank'
        );
    };

    const openItemModal = (item?: InventoryItemDTO) => {
        setEditingItem(item || null);
        if (item) {
            itemForm.setFieldsValue({ ...item });
        } else {
            itemForm.setFieldsValue({
                asset_domain: 'HANH_CHINH',
                group_name: 'CÔNG CỤ, DỤNG CỤ',
                kt_so_luong: 0,
                kt_nguyen_gia: 0,
                kt_gia_tri_con_lai: 0,
                kk_so_luong: 1,
                kk_nguyen_gia: 0,
                kk_gia_tri_con_lai: 0,
            });
        }
        setItemModalOpen(true);
    };

    const handleSaveItem = async () => {
        try {
            const values = await itemForm.validateFields();
            if (!activeSession) return;
            setItemSaving(true);

            const url = editingItem
                ? `/api/asset-inventory/items/${editingItem.id}`
                : '/api/asset-inventory/items';
            const method = editingItem ? 'PUT' : 'POST';

            const res = await fetch(url, {
                method,
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    ...values,
                    session_id: activeSession.id,
                }),
            });
            const data = await res.json();
            if (!res.ok) {
                message.error(data.error || 'Lỗi lưu dòng tài sản');
                return;
            }
            message.success(editingItem ? 'Đã cập nhật tài sản' : 'Đã thêm tài sản mới');
            setItemModalOpen(false);
            await openSessionDetail(activeSession.id);
            onRefresh();
        } catch (e) {
            // validation error handled by Form
        } finally {
            setItemSaving(false);
        }
    };

    const handleDeleteItem = async (itemId: string) => {
        if (!activeSession) return;
        try {
            const res = await fetch(`/api/asset-inventory/items/${itemId}`, { method: 'DELETE' });
            const data = await res.json();
            if (!res.ok) {
                message.error(data.error || 'Không thể xóa dòng tài sản');
                return;
            }
            message.success('Đã xóa dòng tài sản');
            await openSessionDetail(activeSession.id);
            onRefresh();
        } catch (e) {
            message.error('Lỗi kết nối');
        }
    };

    const openSyncModal = async (sessionId: string) => {
        try {
            const res = await fetch(`/api/asset-inventory/sessions/${sessionId}`);
            const data = await res.json();
            if (!res.ok) {
                message.error(data.error || 'Không tải được dữ liệu đồng bộ');
                return;
            }
            const syncable = (data.items || []).filter((it: InventoryItemDTO) => (it.kk_so_luong || 0) > 0);
            const initSplit: Record<string, boolean> = {};
            syncable.forEach((it: InventoryItemDTO) => {
                initSplit[it.id!] = Boolean(it.split_qr_on_sync);
            });
            setSyncingSession(data);
            setSelectedSyncIds(syncable.map((it: InventoryItemDTO) => it.id!));
            setSplitQrMap(initSplit);
            setSyncModalOpen(true);
        } catch (e) {
            message.error('Lỗi kết nối khi chuẩn bị đồng bộ');
        }
    };

    const handleConfirmSyncToEquipment = async () => {
        if (!syncingSession || selectedSyncIds.length === 0) {
            message.warning('Vui lòng chọn ít nhất 1 tài sản để đồng bộ');
            return;
        }
        setSyncLoading(true);
        try {
            const res = await fetch(`/api/asset-inventory/sessions/${syncingSession.id}/sync-to-equipment`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    item_ids: selectedSyncIds,
                    split_map: splitQrMap,
                }),
            });
            const data = await res.json();
            if (!res.ok) {
                message.error(data.error || 'Lỗi đồng bộ sang Quản lý Thiết bị');
                return;
            }
            message.success(data.message);
            setSyncModalOpen(false);
            onRefresh();
            if (activeSession?.id === syncingSession.id) {
                openSessionDetail(syncingSession.id);
            }
        } catch (e) {
            message.error('Lỗi kết nối khi đồng bộ');
        } finally {
            setSyncLoading(false);
        }
    };

    const handlePushToStaging = async (sessionId: string) => {
        try {
            const res = await fetch('/api/asset-inventory/staging/pull', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ session_id: sessionId }),
            });
            const data = await res.json();
            if (!res.ok) {
                message.error(data.error || 'Không thể đưa vào Bảng Tạm');
                return;
            }
            message.success(data.message);
        } catch {
            message.error('Lỗi kết nối');
        }
    };

    const toggleDetailItemCheck = (itemId: string, checked: boolean) => {
        if (!activeSession) return;
        setCheckedItemIds((prev) => {
            const next = checked
                ? prev.includes(itemId)
                    ? prev
                    : [...prev, itemId]
                : prev.filter((id) => id !== itemId);
            try {
                localStorage.setItem(`asset_inventory_session_check_${activeSession.id}`, JSON.stringify(next));
            } catch {
                // ignore
            }
            return next;
        });
    };

    const detailItems: InventoryItemDTO[] = (activeSession?.items || []).filter((it: InventoryItemDTO) => {
        const matchDomain = domainFilter === 'ALL' || it.asset_domain === domainFilter;
        const q = searchText.trim().toLowerCase();
        const matchSearch =
            !q ||
            it.ten_tscd?.toLowerCase().includes(q) ||
            it.model?.toLowerCase().includes(q) ||
            it.serial_number?.toLowerCase().includes(q) ||
            (it as any).catalog?.standard_name?.toLowerCase().includes(q);
        const isChecked = !!it.id && checkedItemIds.includes(it.id);
        const matchCheck =
            detailCheckFilter === 'ALL' || (detailCheckFilter === 'CHECKED' ? isChecked : !isChecked);
        return matchDomain && matchSearch && matchCheck;
    });

    return (
        <div className="space-y-4">
            <Card size="small" title="Danh sách các kỳ Kiểm kê theo Khoa & Năm">
                <Table
                    size="small"
                    bordered
                    loading={loading}
                    rowKey="id"
                    dataSource={sessions}
                    pagination={{ pageSize: 15 }}
                    columns={[
                        {
                            title: 'Năm',
                            dataIndex: 'inventory_year',
                            width: 110,
                            align: 'center',
                            render: (y, rec) => (
                                <Space orientation="vertical" size={2}>
                                    <Tag color="blue" className="font-semibold m-0">{y}</Tag>
                                    {rec.batch_code === 'AFTER_CLEAN' && (
                                        <Tag color="cyan" className="text-[11px] m-0">Sau làm sạch</Tag>
                                    )}
                                </Space>
                            ),
                        },
                        {
                            title: 'Khoa / Phòng',
                            width: 220,
                            render: (_, rec) => (
                                <div>
                                    <div className="font-semibold text-slate-800">{rec.department?.ten_khoa || rec.ma_khoa}</div>
                                    <Text type="secondary" className="text-xs">{rec.ma_khoa} • {rec.team_name || 'Chưa gán đoàn'}</Text>
                                </div>
                            ),
                        },
                        {
                            title: 'Chi tiết SL theo nhóm',
                            width: 240,
                            render: (_, rec) => (
                                <Space wrap size={[4, 4]}>
                                    <Tag color="blue">HC: {rec.summary.domain_counts.HANH_CHINH || 0}</Tag>
                                    <Tag color="purple">CNTT: {rec.summary.domain_counts.CNTT || 0}</Tag>
                                    <Tag color="green">VTYT: {rec.summary.domain_counts.VTYT || 0}</Tag>
                                </Space>
                            ),
                        },
                        {
                            title: 'Tổng SL Kiểm kê',
                            width: 120,
                            align: 'right',
                            render: (_, rec) => (
                                <div>
                                    <strong>{rec.summary.kk_so_luong.toLocaleString('vi-VN')}</strong>
                                    <div className="text-xs text-slate-500">{rec.summary.item_count} đầu mục</div>
                                </div>
                            ),
                        },
                        {
                            title: 'Nguyên giá (KK)',
                            width: 140,
                            align: 'right',
                            render: (_, rec) => rec.summary.kk_nguyen_gia.toLocaleString('vi-VN'),
                        },
                        {
                            title: 'Chênh lệch SL',
                            width: 105,
                            align: 'center',
                            render: (_, rec) => {
                                const d = rec.summary.cl_so_luong;
                                return <Tag color={d === 0 ? 'default' : d > 0 ? 'green' : 'red'}>{d}</Tag>;
                            },
                        },
                        {
                            title: 'Khóa sổ',
                            width: 115,
                            align: 'center',
                            render: (_, rec) =>
                                rec.is_locked ? (
                                    <Tooltip title={`Khóa bởi ${rec.locked_by || 'Admin'}`}>
                                        <Tag icon={<LockOutlined />} color="red">Đã khóa sổ</Tag>
                                    </Tooltip>
                                ) : (
                                    <Tag icon={<UnlockOutlined />} color="processing">Đang mở</Tag>
                                ),
                        },
                        {
                            title: 'Đồng bộ Thiết bị',
                            width: 140,
                            align: 'center',
                            render: (_, rec) =>
                                rec.synced_to_equipment_at ? (
                                    <Tag color="success">
                                        Đã đồng bộ ({rec.summary.synced_count}/{rec.summary.item_count})
                                    </Tag>
                                ) : (
                                    <Tag color="default">Chưa đồng bộ</Tag>
                                ),
                        },
                        {
                            title: 'Thao tác',
                            width: 240,
                            fixed: 'right',
                            render: (_, rec) => (
                                <Space size="small" wrap>
                                    <Tooltip title="Xem / Sửa / Xóa chi tiết tài sản">
                                        <Button
                                            size="small"
                                            type="primary"
                                            ghost
                                            icon={<EyeOutlined />}
                                            onClick={() => openSessionDetail(rec.id)}
                                        >
                                            Chi tiết
                                        </Button>
                                    </Tooltip>
                                    <Tooltip title="Xuất file Excel đúng mẫu Biên bản 2026">
                                        <Button
                                            size="small"
                                            icon={<DownloadOutlined />}
                                            onClick={() => handleExportExcel(rec.id)}
                                        />
                                    </Tooltip>
                                    <Tooltip title="Đưa vào Bảng Tạm Chuẩn hóa (CNTT / VTYT / Hành chính làm sạch trước khi vào Kho)">
                                        <Button
                                            size="small"
                                            className="text-blue-600 border-blue-400"
                                            icon={<CloudUploadOutlined />}
                                            onClick={() => handlePushToStaging(rec.id)}
                                        />
                                    </Tooltip>
                                    <Tooltip title="Đồng bộ thẳng sang Quản lý Thiết bị (/equipment-management/list)">
                                        <Button
                                            size="small"
                                            className="text-emerald-600 border-emerald-500"
                                            icon={<SyncOutlined />}
                                            onClick={() => openSyncModal(rec.id)}
                                        />
                                    </Tooltip>
                                    {(!rec.is_locked || isAdmin) && (
                                        <Tooltip title={rec.is_locked ? 'Mở khóa sổ' : 'Khóa sổ kỳ kiểm kê'}>
                                            <Popconfirm
                                                title={
                                                    rec.is_locked
                                                        ? 'Mở khóa sổ để cho phép sửa lại biên bản này?'
                                                        : 'Khóa sổ biên bản này? Sau khi khóa sẽ không thể sửa/xóa.'
                                                }
                                                onConfirm={() => handleLockToggle(rec)}
                                            >
                                                <Button
                                                    size="small"
                                                    danger={!rec.is_locked}
                                                    icon={rec.is_locked ? <UnlockOutlined /> : <LockOutlined />}
                                                />
                                            </Popconfirm>
                                        </Tooltip>
                                    )}
                                    {!rec.is_locked && (
                                        <Popconfirm
                                            title="Xóa toàn bộ biên bản kiểm kê này?"
                                            onConfirm={() => handleDeleteSession(rec.id)}
                                        >
                                            <Button size="small" danger icon={<DeleteOutlined />} />
                                        </Popconfirm>
                                    )}
                                </Space>
                            ),
                        },
                    ]}
                    scroll={{ x: 1300 }}
                />
            </Card>

            {/* Drawer Chi tiết Biên bản */}
            <Drawer
                title={
                    activeSession
                        ? `Biên bản Kiểm kê ${activeSession.inventory_year} — ${activeSession.department?.ten_khoa || activeSession.ma_khoa}`
                        : 'Chi tiết Biên bản'
                }
                open={drawerOpen}
                onClose={() => {
                    setDrawerOpen(false);
                    setIsDrawerFullscreen(false);
                }}
                size={isDrawerFullscreen ? '100%' : '92%'}
                extra={
                    activeSession && (
                        <Space wrap>
                            <Checkbox
                                checked={exportUseStandard}
                                onChange={(e) => setExportUseStandard(e.target.checked)}
                            >
                                Xuất theo tên chuẩn hóa
                            </Checkbox>
                            <Button
                                icon={isDrawerFullscreen ? <FullscreenExitOutlined /> : <FullscreenOutlined />}
                                onClick={() => setIsDrawerFullscreen((prev) => !prev)}
                            >
                                {isDrawerFullscreen ? 'Thu gọn' : 'Toàn màn hình'}
                            </Button>
                            <Button
                                icon={<DownloadOutlined />}
                                onClick={() => handleExportExcel(activeSession.id, exportUseStandard)}
                            >
                                Xuất Excel Biên bản
                            </Button>
                            <Button
                                className="text-emerald-600 border-emerald-500"
                                icon={<SyncOutlined />}
                                onClick={() => openSyncModal(activeSession.id)}
                            >
                                Đồng bộ sang Thiết bị
                            </Button>
                            {!activeSession.is_locked && (
                                <Button
                                    type="primary"
                                    icon={<PlusOutlined />}
                                    onClick={() => openItemModal()}
                                    className="bg-blue-600"
                                >
                                    Thêm tài sản
                                </Button>
                            )}
                        </Space>
                    )
                }
            >
                {activeSession?.is_locked && (
                    <Alert
                        type="warning"
                        showIcon
                        className="mb-3"
                        title={`Biên bản đã KHÓA SỔ (${activeSession.locked_by || ''})`}
                        description="Không thể thêm, sửa hoặc xóa dòng khi đã khóa sổ. Admin có thể mở khóa ở danh sách bên ngoài nếu cần điều chỉnh."
                    />
                )}

                <div className="flex flex-wrap justify-between items-center gap-3 mb-3">
                    <Space wrap>
                        <Tag color="geekblue">{activeSession?.team_name || 'Chưa gán đoàn'}</Tag>
                        <Tag icon={<CheckCircleOutlined />} color="success">
                            Đã kiểm tra (Local): {checkedItemIds.length}/{activeSession?.items?.length || 0}
                        </Tag>
                        <Text type="secondary">{activeSession?.inventory_time}</Text>
                    </Space>
                    <Space wrap>
                        <Select
                            value={detailCheckFilter}
                            className="w-40"
                            options={[
                                { value: 'ALL', label: 'Tất cả trạng thái' },
                                { value: 'UNCHECKED', label: 'Chưa kiểm tra' },
                                { value: 'CHECKED', label: 'Đã kiểm tra' },
                            ]}
                            onChange={setDetailCheckFilter}
                        />
                        <Select
                            value={domainFilter}
                            className="w-52"
                            options={[{ value: 'ALL', label: 'Tất cả phân loại' }, ...ASSET_DOMAIN_OPTIONS]}
                            onChange={setDomainFilter}
                        />
                        <Input.Search
                            allowClear
                            placeholder="Tìm tên, model, serial..."
                            className="w-64"
                            value={searchText}
                            onChange={(e) => setSearchText(e.target.value)}
                        />
                    </Space>
                </div>

                <Table
                    size="small"
                    bordered
                    loading={detailLoading}
                    rowKey="id"
                    rowClassName={(rec) => (rec.id && checkedItemIds.includes(rec.id) ? 'bg-emerald-50' : '')}
                    dataSource={detailItems}
                    scroll={{ x: 1650, y: isDrawerFullscreen ? 'calc(100vh - 220px)' : undefined }}
                    pagination={{ pageSize: 50, showSizeChanger: true }}
                    columns={[
                        {
                            title: 'Đã KT',
                            width: 60,
                            fixed: 'left' as const,
                            align: 'center' as const,
                            render: (_, rec) => (
                                <Checkbox
                                    checked={!!rec.id && checkedItemIds.includes(rec.id)}
                                    onChange={(e) => rec.id && toggleDetailItemCheck(rec.id, e.target.checked)}
                                />
                            ),
                        },
                        { title: 'STT', width: 55, fixed: 'left' as const, align: 'center', render: (_, __, i) => i + 1 },
                        {
                            title: 'Phân loại',
                            dataIndex: 'asset_domain',
                            width: 130,
                            render: (d: AssetDomain) => {
                                const meta = ASSET_DOMAIN_META[d] || ASSET_DOMAIN_META.KHAC;
                                return <Tag color={meta.color}>{meta.shortLabel}</Tag>;
                            },
                        },
                        { title: 'Nhóm', dataIndex: 'group_name', width: 150 },
                        {
                            title: 'Tên TSCĐ (Gốc)',
                            dataIndex: 'ten_tscd',
                            width: 210,
                            render: (v, rec: any) => (
                                <div>
                                    <div className="font-medium">{v}</div>
                                    {rec.catalog && (
                                        <Tag color="cyan" className="mt-1 text-xs">
                                            Chuẩn: {rec.catalog.standard_name}
                                        </Tag>
                                    )}
                                </div>
                            ),
                        },
                        { title: 'Model', dataIndex: 'model', width: 110 },
                        { title: 'SN', dataIndex: 'serial_number', width: 110 },
                        { title: 'Hãng/Năm SX', dataIndex: 'hang_nam_sx', width: 120 },
                        { title: 'Nơi sử dụng', dataIndex: 'noi_su_dung', width: 120 },
                        { title: 'KT: SL', dataIndex: 'kt_so_luong', width: 75, align: 'right' },
                        {
                            title: 'KT: Nguyên giá',
                            dataIndex: 'kt_nguyen_gia',
                            width: 120,
                            align: 'right',
                            render: (v: number) => (v || 0).toLocaleString('vi-VN'),
                        },
                        { title: 'KK: SL', dataIndex: 'kk_so_luong', width: 75, align: 'right', render: (v) => <strong>{v}</strong> },
                        {
                            title: 'KK: Nguyên giá',
                            dataIndex: 'kk_nguyen_gia',
                            width: 120,
                            align: 'right',
                            render: (v: number) => (v || 0).toLocaleString('vi-VN'),
                        },
                        {
                            title: 'Chênh lệch SL',
                            dataIndex: 'cl_so_luong',
                            width: 95,
                            align: 'center',
                            render: (v: number) => <Tag color={v === 0 ? 'default' : v > 0 ? 'green' : 'red'}>{v}</Tag>,
                        },
                        { title: 'Ghi chú', dataIndex: 'ghi_chu', width: 150 },
                        { title: 'QĐ giao', dataIndex: 'co_qd_giao_quan_ly', width: 100 },
                        {
                            title: 'TT Đồng bộ',
                            width: 110,
                            align: 'center',
                            render: (_, rec) =>
                                rec.equipment_id || (rec.synced_equipment_ids && rec.synced_equipment_ids.length > 0) ? (
                                    <Tag color="success">Đã đồng bộ</Tag>
                                ) : (
                                    <Tag>Chưa</Tag>
                                ),
                        },
                        ...(!activeSession?.is_locked
                            ? [
                                  {
                                      title: 'Thao tác',
                                      width: 100,
                                      fixed: 'right' as const,
                                      align: 'center' as const,
                                      render: (_: any, rec: InventoryItemDTO) => (
                                          <Space size="small">
                                              <Button
                                                  type="text"
                                                  size="small"
                                                  className="text-blue-600"
                                                  icon={<EditOutlined />}
                                                  onClick={() => openItemModal(rec)}
                                              />
                                              <Popconfirm title="Xóa dòng này?" onConfirm={() => handleDeleteItem(rec.id!)}>
                                                  <Button type="text" danger size="small" icon={<DeleteOutlined />} />
                                              </Popconfirm>
                                          </Space>
                                      ),
                                  },
                              ]
                            : []),
                    ]}
                />
            </Drawer>

            {/* Modal Thêm/Sửa dòng tài sản */}
            <Modal
                title={editingItem ? 'Chỉnh sửa tài sản kiểm kê' : 'Thêm tài sản kiểm kê'}
                open={itemModalOpen}
                width={820}
                onCancel={() => setItemModalOpen(false)}
                onOk={handleSaveItem}
                confirmLoading={itemSaving}
                okText="Lưu"
                cancelText="Hủy"
            >
                <Form form={itemForm} layout="vertical">
                    <Row gutter={12}>
                        <Col span={12}>
                            <Form.Item name="ten_tscd" label="Tên TSCĐ (Gốc)" rules={[{ required: true, message: 'Nhập tên tài sản' }]}>
                                <Input />
                            </Form.Item>
                        </Col>
                        <Col span={6}>
                            <Form.Item name="asset_domain" label="Phân loại" rules={[{ required: true }]}>
                                <Select options={ASSET_DOMAIN_OPTIONS} />
                            </Form.Item>
                        </Col>
                        <Col span={6}>
                            <Form.Item name="group_name" label="Nhóm biên bản">
                                <Input />
                            </Form.Item>
                        </Col>
                        <Col span={12}>
                            <Form.Item name="catalog_id" label="Danh mục chuẩn (Gom nhóm)">
                                <Select
                                    allowClear
                                    showSearch
                                    optionFilterProp="label"
                                    options={catalogs.map((c) => ({ value: c.id, label: c.standard_name }))}
                                />
                            </Form.Item>
                        </Col>
                        <Col span={4}>
                            <Form.Item name="model" label="Model">
                                <Input />
                            </Form.Item>
                        </Col>
                        <Col span={4}>
                            <Form.Item name="serial_number" label="SN">
                                <Input />
                            </Form.Item>
                        </Col>
                        <Col span={4}>
                            <Form.Item name="hang_nam_sx" label="Hãng - Năm SX">
                                <Input />
                            </Form.Item>
                        </Col>
                        <Col span={8}>
                            <Form.Item name="noi_su_dung" label="Nơi sử dụng">
                                <Input />
                            </Form.Item>
                        </Col>
                        <Col span={8}>
                            <Form.Item name="ghi_chu" label="Ghi chú">
                                <Input />
                            </Form.Item>
                        </Col>
                        <Col span={8}>
                            <Form.Item name="co_qd_giao_quan_ly" label="QĐ giao quản lý TBYT">
                                <Input />
                            </Form.Item>
                        </Col>
                        <Col span={8}>
                            <Form.Item name="kt_so_luong" label="Kế toán: Số lượng">
                                <InputNumber className="w-full" min={0} />
                            </Form.Item>
                        </Col>
                        <Col span={8}>
                            <Form.Item name="kt_nguyen_gia" label="Kế toán: Nguyên giá">
                                <InputNumber className="w-full" min={0} />
                            </Form.Item>
                        </Col>
                        <Col span={8}>
                            <Form.Item name="kt_gia_tri_con_lai" label="Kế toán: Giá trị còn lại">
                                <InputNumber className="w-full" min={0} />
                            </Form.Item>
                        </Col>
                        <Col span={8}>
                            <Form.Item name="kk_so_luong" label="Kiểm kê: Số lượng">
                                <InputNumber className="w-full" min={0} />
                            </Form.Item>
                        </Col>
                        <Col span={8}>
                            <Form.Item name="kk_nguyen_gia" label="Kiểm kê: Nguyên giá">
                                <InputNumber className="w-full" min={0} />
                            </Form.Item>
                        </Col>
                        <Col span={8}>
                            <Form.Item name="kk_gia_tri_con_lai" label="Kiểm kê: Giá trị còn lại">
                                <InputNumber className="w-full" min={0} />
                            </Form.Item>
                        </Col>
                    </Row>
                </Form>
            </Modal>

            {/* Modal Đồng bộ sang Quản lý Thiết bị (Cách A) */}
            <Modal
                title={`Đồng bộ sang Quản lý Thiết bị — ${syncingSession?.department?.ten_khoa || ''}`}
                open={syncModalOpen}
                width={920}
                onCancel={() => setSyncModalOpen(false)}
                onOk={handleConfirmSyncToEquipment}
                confirmLoading={syncLoading}
                okText={`Đồng bộ ${selectedSyncIds.length} mục sang Thiết bị`}
                cancelText="Hủy"
            >
                <Alert
                    type="info"
                    showIcon
                    className="mb-3"
                    title="Cơ chế đồng bộ (Cách A — Linh hoạt)"
                    description="Mặc định mỗi dòng kiểm kê được đồng bộ thành 1 dòng thiết bị (quantity = SL kiểm kê) vào Kho của khoa làm Tồn đầu năm sau. Với các dòng có SL > 1 cần dán tem QR riêng cho từng máy, anh/chị bật nút 'Tách QR riêng' tương ứng."
                />
                <Table
                    size="small"
                    bordered
                    rowKey="id"
                    pagination={{ pageSize: 10 }}
                    rowSelection={{
                        selectedRowKeys: selectedSyncIds,
                        onChange: (keys) => setSelectedSyncIds(keys as string[]),
                    }}
                    dataSource={(syncingSession?.items || []).filter((it: InventoryItemDTO) => (it.kk_so_luong || 0) > 0)}
                    columns={[
                        {
                            title: 'Tên thiết bị đồng bộ',
                            render: (_, rec: any) => (
                                <div>
                                    <strong>{rec.catalog?.standard_name || rec.ten_tscd}</strong>
                                    {rec.catalog && (
                                        <div className="text-xs text-slate-500">Tên gốc khoa: {rec.ten_tscd}</div>
                                    )}
                                </div>
                            ),
                        },
                        {
                            title: 'Loại',
                            dataIndex: 'asset_domain',
                            width: 110,
                            render: (d: AssetDomain) => <Tag color={ASSET_DOMAIN_META[d]?.color}>{ASSET_DOMAIN_META[d]?.shortLabel}</Tag>,
                        },
                        { title: 'Model', dataIndex: 'model', width: 110 },
                        { title: 'SL kiểm kê', dataIndex: 'kk_so_luong', width: 90, align: 'center' },
                        {
                            title: 'Tách QR riêng từng máy? (Cách A)',
                            width: 210,
                            align: 'center',
                            render: (_, rec: InventoryItemDTO) =>
                                (rec.kk_so_luong || 0) > 1 ? (
                                    <Switch
                                        checkedChildren={`Tách ${rec.kk_so_luong} QR`}
                                        unCheckedChildren="Gộp 1 dòng"
                                        checked={Boolean(splitQrMap[rec.id!])}
                                        onChange={(checked) =>
                                            setSplitQrMap((prev) => ({ ...prev, [rec.id!]: checked }))
                                        }
                                    />
                                ) : (
                                    <Text type="secondary">1 chiếc (1 QR)</Text>
                                ),
                        },
                        {
                            title: 'Trạng thái',
                            width: 110,
                            align: 'center',
                            render: (_, rec) =>
                                rec.equipment_id ? <Tag color="green">Cập nhật lại</Tag> : <Tag color="blue">Tạo mới</Tag>,
                        },
                    ]}
                />
            </Modal>
        </div>
    );
}

