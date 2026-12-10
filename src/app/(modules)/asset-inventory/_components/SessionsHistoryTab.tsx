'use client';

import React, { useState, useEffect, useRef } from 'react';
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
import type { CatalogOption, TeamOption } from './UploadAndFormTab';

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
    teams?: TeamOption[];
    focusedSessionId?: string | null;
    onClearFocus?: () => void;
    onOpenDomainExport?: () => void;
    onRefresh: () => void;
}

interface SessionDetailItem extends InventoryItemDTO {
    catalog?: {
        id: string;
        code: string;
        standard_name: string;
        asset_domain: AssetDomain;
    } | null;
}

interface SessionDetailData {
    id: string;
    ma_khoa: string;
    inventory_year: number;
    team_name?: string | null;
    inventory_time?: string | null;
    is_locked: boolean;
    locked_by?: string | null;
    department?: { ma_khoa: string; ten_khoa: string } | null;
    items: SessionDetailItem[];
}

export default function SessionsHistoryTab({
    sessions,
    loading,
    isAdmin,
    catalogs,
    teams = [],
    focusedSessionId,
    onClearFocus,
    onOpenDomainExport,
    onRefresh,
}: SessionsHistoryTabProps) {
    const [drawerOpen, setDrawerOpen] = useState(false);
    const [detailLoading, setDetailLoading] = useState(false);
    const [activeSession, setActiveSession] = useState<SessionDetailData | null>(null);
    const [domainFilter, setDomainFilter] = useState<string>('ALL');
    const [searchText, setSearchText] = useState<string>('');
    const [exportUseStandard, setExportUseStandard] = useState<boolean>(false);
    const [isDrawerFullscreen, setIsDrawerFullscreen] = useState<boolean>(false);
    const [checkedItemIds, setCheckedItemIds] = useState<string[]>([]);
    const [detailCheckFilter, setDetailCheckFilter] = useState<'ALL' | 'CHECKED' | 'UNCHECKED'>('ALL');
    const [savingCount, setSavingCount] = useState<number>(0);
    const [lastInlineSavedAt, setLastInlineSavedAt] = useState<string | null>(null);
    const serverItemsSnapshotRef = useRef<Map<string, Record<string, unknown>>>(new Map());
    const latestItemsRef = useRef<Map<string, InventoryItemDTO>>(new Map());
    const hasInlineEditsRef = useRef<boolean>(false);

    // Item Edit/Create Modal
    const [itemModalOpen, setItemModalOpen] = useState(false);
    const [editingItem, setEditingItem] = useState<InventoryItemDTO | null>(null);
    const [itemSaving, setItemSaving] = useState(false);
    const [itemForm] = Form.useForm();

    // Sync to Equipment Modal (Cách A)
    const [syncModalOpen, setSyncModalOpen] = useState(false);
    const [syncingSession, setSyncingSession] = useState<SessionDetailData | null>(null);
    const [selectedSyncIds, setSelectedSyncIds] = useState<string[]>([]);
    const [splitQrMap, setSplitQrMap] = useState<Record<string, boolean>>({});
    const [syncLoading, setSyncLoading] = useState(false);

    // Đổi Năm / Đoàn kiểm kê cho biên bản
    const [metaModalSession, setMetaModalSession] = useState<SessionSummaryDTO | null>(null);
    const [metaYear, setMetaYear] = useState<number>(2026);
    const [metaTeamId, setMetaTeamId] = useState<string | undefined>(undefined);
    const [metaBatchName, setMetaBatchName] = useState<string>('');
    const [metaSaving, setMetaSaving] = useState(false);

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
            const snap = new Map<string, Record<string, unknown>>();
            const latest = new Map<string, InventoryItemDTO>();
            (data.items || []).forEach((it: InventoryItemDTO) => {
                if (it.id) {
                    snap.set(it.id, { ...it });
                    latest.set(it.id, { ...it });
                }
            });
            serverItemsSnapshotRef.current = snap;
            latestItemsRef.current = latest;
            hasInlineEditsRef.current = false;
            setLastInlineSavedAt(null);
            try {
                const raw = localStorage.getItem(`asset_inventory_session_check_${sessionId}`);
                setCheckedItemIds(raw ? JSON.parse(raw) : []);
            } catch {
                setCheckedItemIds([]);
            }
        } catch {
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

    const updateLocalItemPatch = (itemId: string, patch: Partial<InventoryItemDTO>) => {
        const curLatest = latestItemsRef.current.get(itemId);
        if (curLatest) {
            const mergedLatest = { ...curLatest, ...patch };
            mergedLatest.cl_so_luong = (Number(mergedLatest.kk_so_luong) || 0) - (Number(mergedLatest.kt_so_luong) || 0);
            mergedLatest.cl_nguyen_gia = (Number(mergedLatest.kk_nguyen_gia) || 0) - (Number(mergedLatest.kt_nguyen_gia) || 0);
            mergedLatest.cl_gia_tri_con_lai =
                (Number(mergedLatest.kk_gia_tri_con_lai) || 0) - (Number(mergedLatest.kt_gia_tri_con_lai) || 0);
            latestItemsRef.current.set(itemId, mergedLatest);
        }
        setActiveSession((prev) => {
            if (!prev || !Array.isArray(prev.items)) return prev;
            return {
                ...prev,
                items: prev.items.map((it) => {
                    if (it.id !== itemId) return it;
                    const merged: SessionDetailItem = { ...it, ...patch };
                    merged.cl_so_luong = (Number(merged.kk_so_luong) || 0) - (Number(merged.kt_so_luong) || 0);
                    merged.cl_nguyen_gia = (Number(merged.kk_nguyen_gia) || 0) - (Number(merged.kt_nguyen_gia) || 0);
                    merged.cl_gia_tri_con_lai =
                        (Number(merged.kk_gia_tri_con_lai) || 0) - (Number(merged.kt_gia_tri_con_lai) || 0);
                    latestItemsRef.current.set(itemId, merged);
                    return merged;
                }),
            };
        });
    };

    const persistInlineItem = async (
        itemId: string,
        fieldsToCheck: Array<keyof InventoryItemDTO>,
        immediatePatch?: Partial<InventoryItemDTO>
    ) => {
        if (!activeSession || activeSession.is_locked) return;
        const currentItem =
            latestItemsRef.current.get(itemId) ||
            (activeSession.items || []).find((it: InventoryItemDTO) => it.id === itemId);
        if (!currentItem) return;

        const targetItem = immediatePatch ? { ...currentItem, ...immediatePatch } : currentItem;
        const prevSnap = serverItemsSnapshotRef.current.get(itemId) || {};

        const payload: Record<string, unknown> = {};
        let changed = false;
        for (const f of fieldsToCheck) {
            const nextVal = targetItem[f] ?? null;
            const prevVal = prevSnap[f] ?? null;
            if (nextVal !== prevVal) {
                payload[f] = targetItem[f];
                changed = true;
            }
        }
        if (!changed) return;

        setSavingCount((c) => c + 1);
        try {
            const res = await fetch(`/api/asset-inventory/items/${itemId}`, {
                method: 'PUT',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(payload),
            });
            const updated = await res.json();
            if (!res.ok) {
                message.error(updated.error || 'Không lưu được thay đổi');
                return;
            }
            serverItemsSnapshotRef.current.set(itemId, { ...updated });
            latestItemsRef.current.set(itemId, { ...updated });
            hasInlineEditsRef.current = true;
            setLastInlineSavedAt(new Date().toLocaleTimeString('vi-VN'));
            setActiveSession((prev) => {
                if (!prev || !Array.isArray(prev.items)) return prev;
                return {
                    ...prev,
                    items: prev.items.map((it) => (it.id === itemId ? updated : it)),
                };
            });
        } catch {
            message.error('Lỗi kết nối khi tự động lưu');
        } finally {
            setSavingCount((c) => Math.max(0, c - 1));
        }
    };

    const handleSaveSessionMeta = async () => {
        if (!metaModalSession) return;
        setMetaSaving(true);
        try {
            const chosenTeam = teams.find((t) => t.id === metaTeamId);
            const payload: Record<string, unknown> = {
                inventory_year: metaYear,
                batch_name: metaBatchName.trim() || `Kiểm kê tài sản năm ${metaYear}`,
            };
            if (chosenTeam) {
                payload.team_id = chosenTeam.id;
                payload.team_name = chosenTeam.team_name;
                payload.members = chosenTeam.members || [];
            } else if (!metaTeamId) {
                payload.team_id = null;
            }
            const res = await fetch(`/api/asset-inventory/sessions/${metaModalSession.id}`, {
                method: 'PUT',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(payload),
            });
            const data = await res.json().catch(() => ({}));
            if (!res.ok) {
                message.error(data.error || 'Không thể cập nhật Năm / Đoàn kiểm kê');
                return;
            }
            message.success(`Đã cập nhật biên bản về năm ${metaYear}${chosenTeam ? ` (${chosenTeam.team_name})` : ''}`);
            setMetaModalSession(null);
            onRefresh();
        } catch {
            message.error('Lỗi kết nối khi cập nhật biên bản');
        } finally {
            setMetaSaving(false);
        }
    };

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
        } catch {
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
        } catch {
            message.error('Lỗi kết nối');
        }
    };

    const handleExportExcel = (
        sessionId: string,
        useStandard = exportUseStandard,
        targetDomain = domainFilter
    ) => {
        const params = new URLSearchParams({
            use_standard_name: String(useStandard),
        });
        if (targetDomain && targetDomain !== 'ALL') {
            params.set('asset_domain', targetDomain);
        }
        window.open(
            `${getBasePath()}/api/asset-inventory/sessions/${sessionId}/export?${params.toString()}`,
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
        } catch {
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
        } catch {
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
        } catch {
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
        } catch {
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

    const detailItems: SessionDetailItem[] = (activeSession?.items || []).filter((it) => {
        const matchDomain = domainFilter === 'ALL' || it.asset_domain === domainFilter;
        const q = searchText.trim().toLowerCase();
        const matchSearch =
            !q ||
            it.ten_tscd?.toLowerCase().includes(q) ||
            it.model?.toLowerCase().includes(q) ||
            it.serial_number?.toLowerCase().includes(q) ||
            it.catalog?.standard_name?.toLowerCase().includes(q);
        const isChecked = !!it.id && checkedItemIds.includes(it.id);
        const matchCheck =
            detailCheckFilter === 'ALL' || (detailCheckFilter === 'CHECKED' ? isChecked : !isChecked);
        return matchDomain && matchSearch && matchCheck;
    });

    return (
        <div className="space-y-4">
            <Card
                size="small"
                title="Danh sách các kỳ Kiểm kê theo Khoa & Năm"
                extra={
                    onOpenDomainExport && (
                        <Button
                            size="small"
                            icon={<DownloadOutlined />}
                            className="border-emerald-600 text-emerald-700"
                            onClick={onOpenDomainExport}
                        >
                            Xuất Excel theo Mảng (CNTT / VTYT / HC)
                        </Button>
                    )
                }
            >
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
                                        <Tooltip title="Đổi Năm kiểm kê / Gán lại Đoàn">
                                            <Button
                                                size="small"
                                                icon={<EditOutlined />}
                                                onClick={() => {
                                                    setMetaModalSession(rec);
                                                    setMetaYear(rec.inventory_year);
                                                    setMetaBatchName(rec.batch_name || `Kiểm kê tài sản năm ${rec.inventory_year}`);
                                                    const matchedT = teams.find((t) => t.team_name === rec.team_name);
                                                    setMetaTeamId(matchedT?.id);
                                                }}
                                            />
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
                    if (hasInlineEditsRef.current) {
                        hasInlineEditsRef.current = false;
                        onRefresh();
                    }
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
                        {!activeSession?.is_locked && savingCount > 0 && (
                            <Tag color="processing">Đang lưu...</Tag>
                        )}
                        {!activeSession?.is_locked && savingCount === 0 && lastInlineSavedAt && (
                            <Tag color="cyan">Đã tự lưu DB lúc {lastInlineSavedAt}</Tag>
                        )}
                        {!activeSession?.is_locked && (
                            <Text type="secondary" className="text-xs">
                                (Bấm thẳng vào ô để sửa — tự lưu khi rời ô)
                            </Text>
                        )}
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
                    scroll={{ x: 1900, y: isDrawerFullscreen ? 'calc(100vh - 220px)' : undefined }}
                    pagination={{ pageSize: 50, showSizeChanger: true }}
                    columns={[
                        {
                            title: 'Đã KT',
                            width: 58,
                            fixed: 'left' as const,
                            align: 'center' as const,
                            render: (_, rec) => (
                                <Checkbox
                                    checked={!!rec.id && checkedItemIds.includes(rec.id)}
                                    onChange={(e) => rec.id && toggleDetailItemCheck(rec.id, e.target.checked)}
                                />
                            ),
                        },
                        { title: 'STT', width: 52, fixed: 'left' as const, align: 'center', render: (_, __, i) => i + 1 },
                        {
                            title: 'Phân loại',
                            dataIndex: 'asset_domain',
                            width: 155,
                            render: (d: AssetDomain, rec: InventoryItemDTO) => {
                                if (activeSession?.is_locked || !rec.id) {
                                    const meta = ASSET_DOMAIN_META[d] || ASSET_DOMAIN_META.KHAC;
                                    return <Tag color={meta.color}>{meta.shortLabel}</Tag>;
                                }
                                return (
                                    <Select
                                        size="small"
                                        className="w-full"
                                        value={d}
                                        options={ASSET_DOMAIN_OPTIONS}
                                        onChange={(val) => {
                                            updateLocalItemPatch(rec.id!, { asset_domain: val });
                                            persistInlineItem(rec.id!, ['asset_domain'], { asset_domain: val });
                                        }}
                                    />
                                );
                            },
                        },
                        {
                            title: 'Nhóm',
                            dataIndex: 'group_name',
                            width: 155,
                            render: (v: string, rec: InventoryItemDTO) =>
                                activeSession?.is_locked || !rec.id ? (
                                    v || '-'
                                ) : (
                                    <Input
                                        size="small"
                                        value={v || ''}
                                        onChange={(e) => updateLocalItemPatch(rec.id!, { group_name: e.target.value })}
                                        onBlur={() => persistInlineItem(rec.id!, ['group_name'])}
                                        onPressEnter={() => persistInlineItem(rec.id!, ['group_name'])}
                                    />
                                ),
                        },
                        {
                            title: 'Tên TSCĐ (Gốc) & Chuẩn hóa',
                            dataIndex: 'ten_tscd',
                            width: 240,
                            render: (v: string, rec: SessionDetailItem) =>
                                activeSession?.is_locked || !rec.id ? (
                                    <div>
                                        <div className="font-medium">{v}</div>
                                        {rec.catalog && (
                                            <Tag color="cyan" className="mt-1 text-xs">
                                                Chuẩn: {rec.catalog.standard_name}
                                            </Tag>
                                        )}
                                    </div>
                                ) : (
                                    <div className="space-y-1">
                                        <Input
                                            size="small"
                                            value={v || ''}
                                            onChange={(e) => updateLocalItemPatch(rec.id!, { ten_tscd: e.target.value })}
                                            onBlur={() => persistInlineItem(rec.id!, ['ten_tscd'])}
                                            onPressEnter={() => persistInlineItem(rec.id!, ['ten_tscd'])}
                                        />
                                        <Select
                                            size="small"
                                            allowClear
                                            showSearch
                                            optionFilterProp="label"
                                            placeholder="Gán danh mục chuẩn..."
                                            className="w-full"
                                            value={rec.catalog_id || undefined}
                                            options={catalogs.map((c) => ({
                                                value: c.id,
                                                label: `Chuẩn: ${c.standard_name}`,
                                            }))}
                                            onChange={(val) => {
                                                const cat = catalogs.find((c) => c.id === val);
                                                const patch: Partial<InventoryItemDTO> = {
                                                    catalog_id: val || null,
                                                    ...(cat ? { asset_domain: cat.asset_domain } : {}),
                                                };
                                                updateLocalItemPatch(rec.id!, patch);
                                                persistInlineItem(
                                                    rec.id!,
                                                    cat ? ['catalog_id', 'asset_domain'] : ['catalog_id'],
                                                    patch
                                                );
                                            }}
                                        />
                                    </div>
                                ),
                        },
                        {
                            title: 'Model',
                            dataIndex: 'model',
                            width: 120,
                            render: (v: string, rec: InventoryItemDTO) =>
                                activeSession?.is_locked || !rec.id ? (
                                    v || ''
                                ) : (
                                    <Input
                                        size="small"
                                        value={v || ''}
                                        placeholder="Model..."
                                        onChange={(e) => updateLocalItemPatch(rec.id!, { model: e.target.value })}
                                        onBlur={() => persistInlineItem(rec.id!, ['model'])}
                                        onPressEnter={() => persistInlineItem(rec.id!, ['model'])}
                                    />
                                ),
                        },
                        {
                            title: 'SN',
                            dataIndex: 'serial_number',
                            width: 130,
                            render: (v: string, rec: InventoryItemDTO) =>
                                activeSession?.is_locked || !rec.id ? (
                                    v || ''
                                ) : (
                                    <Input
                                        size="small"
                                        value={v || ''}
                                        placeholder="Serial..."
                                        onChange={(e) => updateLocalItemPatch(rec.id!, { serial_number: e.target.value })}
                                        onBlur={() => persistInlineItem(rec.id!, ['serial_number'])}
                                        onPressEnter={() => persistInlineItem(rec.id!, ['serial_number'])}
                                    />
                                ),
                        },
                        {
                            title: 'Hãng/Năm SX',
                            dataIndex: 'hang_nam_sx',
                            width: 135,
                            render: (v: string, rec: InventoryItemDTO) =>
                                activeSession?.is_locked || !rec.id ? (
                                    v || ''
                                ) : (
                                    <Input
                                        size="small"
                                        value={v || ''}
                                        placeholder="Hãng - Năm..."
                                        onChange={(e) => updateLocalItemPatch(rec.id!, { hang_nam_sx: e.target.value })}
                                        onBlur={() => persistInlineItem(rec.id!, ['hang_nam_sx'])}
                                        onPressEnter={() => persistInlineItem(rec.id!, ['hang_nam_sx'])}
                                    />
                                ),
                        },
                        {
                            title: 'Nơi sử dụng',
                            dataIndex: 'noi_su_dung',
                            width: 145,
                            render: (v: string, rec: InventoryItemDTO) =>
                                activeSession?.is_locked || !rec.id ? (
                                    v || ''
                                ) : (
                                    <Input
                                        size="small"
                                        value={v || ''}
                                        placeholder="Phòng / vị trí..."
                                        onChange={(e) => updateLocalItemPatch(rec.id!, { noi_su_dung: e.target.value })}
                                        onBlur={() => persistInlineItem(rec.id!, ['noi_su_dung'])}
                                        onPressEnter={() => persistInlineItem(rec.id!, ['noi_su_dung'])}
                                    />
                                ),
                        },
                        {
                            title: 'KT: SL',
                            dataIndex: 'kt_so_luong',
                            width: 85,
                            align: 'right' as const,
                            render: (v: number, rec: InventoryItemDTO) =>
                                activeSession?.is_locked || !rec.id ? (
                                    v ?? 0
                                ) : (
                                    <InputNumber
                                        size="small"
                                        min={0}
                                        className="w-full"
                                        value={v}
                                        onChange={(val) => updateLocalItemPatch(rec.id!, { kt_so_luong: Number(val) || 0 })}
                                        onBlur={() => persistInlineItem(rec.id!, ['kt_so_luong'])}
                                    />
                                ),
                        },
                        {
                            title: 'KT: Nguyên giá',
                            dataIndex: 'kt_nguyen_gia',
                            width: 130,
                            align: 'right' as const,
                            render: (v: number, rec: InventoryItemDTO) =>
                                activeSession?.is_locked || !rec.id ? (
                                    (v || 0).toLocaleString('vi-VN')
                                ) : (
                                    <InputNumber
                                        size="small"
                                        min={0}
                                        className="w-full"
                                        value={v}
                                        onChange={(val) => updateLocalItemPatch(rec.id!, { kt_nguyen_gia: Number(val) || 0 })}
                                        onBlur={() => persistInlineItem(rec.id!, ['kt_nguyen_gia'])}
                                    />
                                ),
                        },
                        {
                            title: 'KK: SL',
                            dataIndex: 'kk_so_luong',
                            width: 85,
                            align: 'right' as const,
                            render: (v: number, rec: InventoryItemDTO) =>
                                activeSession?.is_locked || !rec.id ? (
                                    <strong>{v ?? 0}</strong>
                                ) : (
                                    <InputNumber
                                        size="small"
                                        min={0}
                                        className="w-full font-semibold"
                                        value={v}
                                        onChange={(val) => updateLocalItemPatch(rec.id!, { kk_so_luong: Number(val) || 0 })}
                                        onBlur={() => persistInlineItem(rec.id!, ['kk_so_luong'])}
                                    />
                                ),
                        },
                        {
                            title: 'KK: Nguyên giá',
                            dataIndex: 'kk_nguyen_gia',
                            width: 130,
                            align: 'right' as const,
                            render: (v: number, rec: InventoryItemDTO) =>
                                activeSession?.is_locked || !rec.id ? (
                                    (v || 0).toLocaleString('vi-VN')
                                ) : (
                                    <InputNumber
                                        size="small"
                                        min={0}
                                        className="w-full"
                                        value={v}
                                        onChange={(val) => updateLocalItemPatch(rec.id!, { kk_nguyen_gia: Number(val) || 0 })}
                                        onBlur={() => persistInlineItem(rec.id!, ['kk_nguyen_gia'])}
                                    />
                                ),
                        },
                        {
                            title: 'Chênh lệch SL',
                            dataIndex: 'cl_so_luong',
                            width: 95,
                            align: 'center',
                            render: (v: number) => <Tag color={v === 0 ? 'default' : v > 0 ? 'green' : 'red'}>{v}</Tag>,
                        },
                        {
                            title: 'Ghi chú',
                            dataIndex: 'ghi_chu',
                            width: 160,
                            render: (v: string, rec: InventoryItemDTO) =>
                                activeSession?.is_locked || !rec.id ? (
                                    v || ''
                                ) : (
                                    <Input
                                        size="small"
                                        value={v || ''}
                                        placeholder="Ghi chú..."
                                        onChange={(e) => updateLocalItemPatch(rec.id!, { ghi_chu: e.target.value })}
                                        onBlur={() => persistInlineItem(rec.id!, ['ghi_chu'])}
                                        onPressEnter={() => persistInlineItem(rec.id!, ['ghi_chu'])}
                                    />
                                ),
                        },
                        {
                            title: 'QĐ giao',
                            dataIndex: 'co_qd_giao_quan_ly',
                            width: 115,
                            render: (v: string, rec: InventoryItemDTO) =>
                                activeSession?.is_locked || !rec.id ? (
                                    v || ''
                                ) : (
                                    <Input
                                        size="small"
                                        value={v || ''}
                                        placeholder="Số QĐ..."
                                        onChange={(e) => updateLocalItemPatch(rec.id!, { co_qd_giao_quan_ly: e.target.value })}
                                        onBlur={() => persistInlineItem(rec.id!, ['co_qd_giao_quan_ly'])}
                                        onPressEnter={() => persistInlineItem(rec.id!, ['co_qd_giao_quan_ly'])}
                                    />
                                ),
                        },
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
                                      render: (_: unknown, rec: SessionDetailItem) => (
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
                            render: (_: unknown, rec: SessionDetailItem) => (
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

            <Modal
                title={`Đổi Năm / Gán Đoàn kiểm kê — ${metaModalSession?.department?.ten_khoa || metaModalSession?.ma_khoa || ''}`}
                open={Boolean(metaModalSession)}
                onCancel={() => setMetaModalSession(null)}
                onOk={handleSaveSessionMeta}
                confirmLoading={metaSaving}
                okText="Lưu thay đổi"
                cancelText="Hủy"
            >
                <Form layout="vertical">
                    <Form.Item label="Năm kiểm kê" required>
                        <InputNumber
                            className="w-full"
                            min={2020}
                            max={2099}
                            value={metaYear}
                            onChange={(v) => setMetaYear(v || 2026)}
                        />
                    </Form.Item>
                    <Form.Item label="Tên đợt / biên bản">
                        <Input value={metaBatchName} onChange={(e) => setMetaBatchName(e.target.value)} />
                    </Form.Item>
                    <Form.Item label="Gán Đoàn kiểm kê">
                        <Select
                            allowClear
                            showSearch
                            optionFilterProp="label"
                            placeholder="Chọn Đoàn kiểm kê..."
                            value={metaTeamId}
                            onChange={(val) => setMetaTeamId(val)}
                            options={teams.map((t) => ({
                                value: t.id,
                                label: `[Năm ${t.inventory_year}] ${t.team_name}${t.decision_number ? ` (QĐ: ${t.decision_number})` : ''} (${t.members?.length || 0} TV)`,
                            }))}
                        />
                    </Form.Item>
                </Form>
            </Modal>
        </div>
    );
}

