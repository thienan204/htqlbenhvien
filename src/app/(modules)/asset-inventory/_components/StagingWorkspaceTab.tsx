'use client';

import React, { useState, useEffect, useCallback, useMemo } from 'react';
import Link from 'next/link';
import {
    Alert,
    AutoComplete,
    Button,
    Card,
    Col,
    Form,
    Input,
    InputNumber,
    Modal,
    Popconfirm,
    Radio,
    Row,
    Segmented,
    Select,
    Space,
    Statistic,
    Switch,
    Table,
    Tabs,
    Tag,
    Tooltip,
    Typography,
    message,
} from 'antd';
import {
    CheckCircleOutlined,
    CloudDownloadOutlined,
    CloudUploadOutlined,
    DeleteOutlined,
    ExportOutlined,
    FullscreenExitOutlined,
    FullscreenOutlined,
    MergeCellsOutlined,
    PlusOutlined,
    ReloadOutlined,
    RollbackOutlined,
    SplitCellsOutlined,
    SyncOutlined,
} from '@ant-design/icons';
import { ASSET_DOMAIN_META, ASSET_DOMAIN_OPTIONS, AssetDomain } from '@/lib/asset-inventory/types';
import type { CatalogOption, DeptOption } from './UploadAndFormTab';

const { Text } = Typography;

export interface StagingRowDTO {
    id: string;
    session_id: string;
    inventory_item_id?: string | null;
    ma_khoa: string;
    department?: { ma_khoa: string; ten_khoa: string };
    inventory_year: number;
    catalog_id?: string | null;
    catalog?: { id: string; code: string; standard_name: string; asset_domain: AssetDomain } | null;
    asset_domain: AssetDomain;
    group_name?: string | null;
    ten_goc: string;
    ten_vttb: string;
    kyhieu?: string | null;
    serial?: string | null;
    hang_nam_sx?: string | null;
    donvitinh?: string | null;
    noi_su_dung?: string | null;
    quantity: number;
    dongia?: number | null;
    nguyen_gia?: number | null;
    gia_tri_con_lai?: number | null;
    status: string;
    ghi_chu?: string | null;
    split_qr_on_sync: boolean;
    staging_status: 'PENDING' | 'CLEANED' | 'COMMITTED';
    cleaned_by?: string | null;
    committed_equipment_ids?: string[];
}

interface CompareRowDTO {
    ma_khoa: string;
    ten_khoa: string;
    has_main_session: boolean;
    has_after_clean_session: boolean;
    orig: { total: number; hc: number; cntt: number; vtyt: number; value: number };
    staging: { rows: number; total_qty: number; cleaned_or_committed_qty: number };
    warehouse_eq: { total: number; hc: number; cntt: number; vtyt: number; value: number };
    after_clean_session: { total: number; hc: number; cntt: number; vtyt: number; value: number };
    diff_qty: number;
    is_matched: boolean;
}

interface StagingWorkspaceTabProps {
    selectedYear: number;
    selectedDept: string;
    isAdmin: boolean;
    departments: DeptOption[];
    catalogs: CatalogOption[];
    onCommittedToEquipment: () => void;
    onReloadCatalogs?: () => Promise<void> | void;
    onInspectSession?: (sessionId: string) => void;
}

const STAGING_STATUS_TAG: Record<string, { color: string; label: string }> = {
    PENDING: { color: 'orange', label: 'Chờ làm sạch' },
    CLEANED: { color: 'cyan', label: 'Đã chuẩn hóa' },
    COMMITTED: { color: 'green', label: 'Đã lưu vào Kho' },
};

function InlineAutoCompleteCell({
    value,
    options,
    disabled,
    placeholder,
    onSave,
}: {
    value: string;
    options: { value: string; label?: React.ReactNode }[];
    disabled?: boolean;
    placeholder?: string;
    onSave: (nextValue: string | null) => void;
}) {
    const [draft, setDraft] = useState(value);

    useEffect(() => {
        setDraft(value);
    }, [value]);

    const commit = (raw: string) => {
        const trimmed = raw.trim();
        if (trimmed !== value) {
            onSave(trimmed || null);
        }
    };

    return (
        <AutoComplete
            size="small"
            className="w-full"
            disabled={disabled}
            value={draft}
            options={options}
            placeholder={placeholder}
            filterOption={(inputValue, option) =>
                String(option?.value || '')
                    .toLowerCase()
                    .includes(inputValue.trim().toLowerCase())
            }
            onChange={(val) => setDraft(val)}
            onSelect={(val) => {
                setDraft(val);
                commit(val);
            }}
            onBlur={() => commit(draft)}
        />
    );
}

export default function StagingWorkspaceTab({
    selectedYear,
    selectedDept,
    isAdmin,
    departments,
    catalogs,
    onCommittedToEquipment,
    onReloadCatalogs,
}: StagingWorkspaceTabProps) {
    const [loading, setLoading] = useState(false);
    const [reloadingCatalogs, setReloadingCatalogs] = useState(false);
    const [rows, setRows] = useState<StagingRowDTO[]>([]);
    const [manufacturers, setManufacturers] = useState<{ id: string; code: string; name: string }[]>([]);
    const [summary, setSummary] = useState({
        totalRows: 0,
        totalQty: 0,
        pendingCount: 0,
        cleanedCount: 0,
        committedCount: 0,
        missingCatalogCount: 0,
        byDomain: { HANH_CHINH: 0, CNTT: 0, VTYT: 0, KHAC: 0 } as Record<string, number>,
    });

    const [domainFilter, setDomainFilter] = useState<string>('ALL');
    const [statusFilter, setStatusFilter] = useState<string>('ALL');
    const [deptFilter, setDeptFilter] = useState<string>(selectedDept);
    const [crossDeptMode, setCrossDeptMode] = useState<boolean>(false);
    const [searchText, setSearchText] = useState<string>('');
    const [selectedRowKeys, setSelectedRowKeys] = useState<string[]>([]);
    const [isFullscreen, setIsFullscreen] = useState<boolean>(false);

    // Action states
    const [pulling, setPulling] = useState(false);
    const [committing, setCommitting] = useState(false);
    const [cleaningUp, setCleaningUp] = useState(false);

    // Bulk Clean Modal
    const [bulkModalOpen, setBulkModalOpen] = useState(false);
    const [bulkMode, setBulkMode] = useState<'CATALOG' | 'NEW_CATALOG'>('CATALOG');
    const [bulkCatalogId, setBulkCatalogId] = useState<string | undefined>(undefined);
    const [bulkNewCatName, setBulkNewCatName] = useState<string>('');
    const [bulkNewModel, setBulkNewModel] = useState<string>('');
    const [bulkNewBrand, setBulkNewBrand] = useState<string>('');
    const [bulkDomain, setBulkDomain] = useState<AssetDomain>('CNTT');
    const [bulkSaving, setBulkSaving] = useState(false);

    const brandOptions = useMemo(() => {
        const seen = new Map<string, string>();
        const addBrand = (raw?: string | null) => {
            const clean = (raw || '').trim();
            if (!clean) return;
            const key = clean.toLowerCase();
            if (!seen.has(key)) seen.set(key, clean);
        };
        manufacturers.forEach((m) => addBrand(m.name));
        catalogs.forEach((c) => addBrand(c.hang_sx));
        rows.forEach((r) => addBrand(r.hang_nam_sx));
        return Array.from(seen.values())
            .sort((a, b) => a.localeCompare(b, 'vi'))
            .map((val) => ({ value: val, label: val }));
    }, [manufacturers, catalogs, rows]);

    const modelOptions = useMemo(() => {
        const seen = new Map<string, { value: string; label: string }>();
        catalogs.forEach((c) => {
            const clean = (c.ky_hieu || '').trim();
            if (!clean) return;
            const key = clean.toLowerCase();
            if (!seen.has(key)) {
                seen.set(key, { value: clean, label: `${clean} — ${c.standard_name}` });
            }
        });
        rows.forEach((r) => {
            const clean = (r.kyhieu || '').trim();
            if (!clean) return;
            const key = clean.toLowerCase();
            if (!seen.has(key)) {
                seen.set(key, { value: clean, label: clean });
            }
        });
        return Array.from(seen.values()).sort((a, b) => a.value.localeCompare(b.value, 'vi'));
    }, [catalogs, rows]);

    // Compare sub-tab state
    const [compareLoading, setCompareLoading] = useState(false);
    const [compareRows, setCompareRows] = useState<CompareRowDTO[]>([]);
    const [generatingClean, setGeneratingClean] = useState(false);

    useEffect(() => {
        setDeptFilter(selectedDept);
    }, [selectedDept]);

    useEffect(() => {
        if (!isFullscreen) return;
        const onKey = (e: KeyboardEvent) => {
            if (e.key === 'Escape') setIsFullscreen(false);
        };
        window.addEventListener('keydown', onKey);
        return () => window.removeEventListener('keydown', onKey);
    }, [isFullscreen]);

    const fetchStaging = useCallback(async () => {
        setLoading(true);
        try {
            const params = new URLSearchParams();
            params.set('year', String(selectedYear));
            if (deptFilter && deptFilter !== 'ALL') params.set('ma_khoa', deptFilter);
            if (domainFilter !== 'ALL') params.set('domain', domainFilter);
            if (statusFilter !== 'ALL') params.set('staging_status', statusFilter);
            if (searchText.trim()) params.set('search', searchText.trim());
            if (crossDeptMode) params.set('cross_dept', 'true');

            const res = await fetch(`/api/asset-inventory/staging?${params.toString()}`);
            if (res.ok) {
                const data = await res.json();
                setRows(data.rows || []);
                if (data.summary) setSummary(data.summary);
                if (Array.isArray(data.manufacturers)) setManufacturers(data.manufacturers);
            }
        } catch {
            message.error('Lỗi tải Bảng Tạm Chuẩn hóa');
        } finally {
            setLoading(false);
        }
    }, [selectedYear, deptFilter, domainFilter, statusFilter, searchText, crossDeptMode]);

    const fetchCompare = useCallback(async () => {
        setCompareLoading(true);
        try {
            const params = new URLSearchParams();
            params.set('year', String(selectedYear));
            if (deptFilter && deptFilter !== 'ALL') params.set('ma_khoa', deptFilter);
            const res = await fetch(`/api/asset-inventory/compare?${params.toString()}`);
            if (res.ok) {
                setCompareRows(await res.json());
            }
        } catch {
            message.error('Lỗi tải bảng đối chiếu');
        } finally {
            setCompareLoading(false);
        }
    }, [selectedYear, deptFilter]);

    useEffect(() => {
        fetchStaging();
        fetchCompare();
    }, [fetchStaging, fetchCompare]);

    const handlePullFromSessions = async () => {
        setPulling(true);
        try {
            const res = await fetch('/api/asset-inventory/staging/pull', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    inventory_year: selectedYear,
                    ma_khoa: deptFilter !== 'ALL' ? deptFilter : undefined,
                }),
            });
            const data = await res.json();
            if (!res.ok) {
                message.error(data.error || 'Không thể kéo dữ liệu vào Bảng Tạm');
                return;
            }
            message.success(data.message);
            fetchStaging();
            fetchCompare();
        } catch {
            message.error('Lỗi kết nối');
        } finally {
            setPulling(false);
        }
    };

    const handleUpdateRow = async (id: string, patch: Partial<StagingRowDTO> & { action?: string }) => {
        try {
            const res = await fetch(`/api/asset-inventory/staging/${id}`, {
                method: 'PUT',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(patch),
            });
            const data = await res.json();
            if (!res.ok) {
                message.error(data.error || 'Không cập nhật được dòng');
                return;
            }
            if (patch.action === 'SPLIT_ROWS') {
                message.success(data.message);
                fetchStaging();
            } else {
                setRows((prev) => prev.map((r) => (r.id === id ? data : r)));
                if (patch.staging_status === 'CLEANED') {
                    message.success('Đã đánh dấu chuẩn hóa xong');
                    fetchStaging();
                }
            }
        } catch {
            message.error('Lỗi kết nối khi cập nhật');
        }
    };

    const handleDeleteRow = async (id: string) => {
        try {
            const res = await fetch(`/api/asset-inventory/staging/${id}`, { method: 'DELETE' });
            const data = await res.json();
            if (!res.ok) {
                message.error(data.error || 'Không xóa được dòng');
                return;
            }
            message.success('Đã xóa khỏi Bảng Tạm');
            setSelectedRowKeys((prev) => prev.filter((k) => k !== id));
            fetchStaging();
        } catch {
            message.error('Lỗi kết nối');
        }
    };

    const handleQuickMarkCleaned = async () => {
        if (selectedRowKeys.length === 0) {
            message.warning('Chọn ít nhất 1 dòng để đánh dấu Đã chuẩn hóa');
            return;
        }
        const missingRows = rows.filter((r) => selectedRowKeys.includes(r.id) && !r.catalog_id);
        if (missingRows.length > 0) {
            message.warning(
                `Có ${missingRows.length} dòng chưa gắn Danh mục chuẩn (trong /equipment-management/catalog). Vui lòng gắn Danh mục chuẩn trước!`
            );
            return;
        }
        try {
            const res = await fetch('/api/asset-inventory/staging/bulk-clean', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ ids: selectedRowKeys, mark_cleaned: true }),
            });
            const data = await res.json();
            if (!res.ok) {
                message.error(data.error || 'Lỗi cập nhật trạng thái');
                return;
            }
            message.success(data.message);
            setSelectedRowKeys([]);
            fetchStaging();
            fetchCompare();
        } catch {
            message.error('Lỗi kết nối');
        }
    };

    const handleConfirmBulkClean = async () => {
        if (bulkMode === 'CATALOG' && !bulkCatalogId) {
            message.warning('Vui lòng chọn Danh mục chuẩn');
            return;
        }
        if (bulkMode === 'NEW_CATALOG' && !bulkNewCatName.trim()) {
            message.warning('Vui lòng nhập tên Danh mục chuẩn mới');
            return;
        }

        setBulkSaving(true);
        try {
            const payload: Record<string, unknown> = {
                ids: selectedRowKeys,
                asset_domain: bulkDomain,
                mark_cleaned: true,
            };
            if (bulkMode === 'CATALOG') payload.catalog_id = bulkCatalogId;
            if (bulkMode === 'NEW_CATALOG') {
                payload.new_catalog_name = bulkNewCatName.trim();
                if (bulkNewModel.trim()) payload.ky_hieu = bulkNewModel.trim();
                if (bulkNewBrand.trim()) payload.hang_sx = bulkNewBrand.trim();
            }

            const res = await fetch('/api/asset-inventory/staging/bulk-clean', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(payload),
            });
            const data = await res.json();
            if (!res.ok) {
                message.error(data.error || 'Lỗi chuẩn hóa hàng loạt');
                return;
            }
            message.success(data.message);
            setBulkModalOpen(false);
            setSelectedRowKeys([]);
            await onReloadCatalogs?.();
            fetchStaging();
            fetchCompare();
            onCommittedToEquipment();
        } catch {
            message.error('Lỗi kết nối');
        } finally {
            setBulkSaving(false);
        }
    };

    const handleReloadCatalogs = async () => {
        if (!onReloadCatalogs) return;
        setReloadingCatalogs(true);
        try {
            await onReloadCatalogs();
            message.success('Đã cập nhật danh sách Danh mục chuẩn mới nhất');
        } finally {
            setReloadingCatalogs(false);
        }
    };

    const handleCommitToWarehouse = async (useSelected: boolean) => {
        if (useSelected) {
            const missingRows = rows.filter((r) => selectedRowKeys.includes(r.id) && !r.catalog_id);
            if (missingRows.length > 0) {
                message.warning(
                    `Có ${missingRows.length} dòng đang chọn chưa gắn Danh mục chuẩn (từ /equipment-management/catalog), chưa thể lưu vào Kho!`
                );
                return;
            }
        }
        setCommitting(true);
        try {
            const res = await fetch('/api/asset-inventory/staging/commit', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(
                    useSelected
                        ? { ids: selectedRowKeys }
                        : {
                              inventory_year: selectedYear,
                              ma_khoa: deptFilter !== 'ALL' ? deptFilter : undefined,
                              only_cleaned: true,
                          }
                ),
            });
            const data = await res.json();
            if (!res.ok) {
                message.error(data.error || 'Không thể lưu vào Kho của Khoa');
                return;
            }
            message.success(data.message);
            setSelectedRowKeys([]);
            fetchStaging();
            fetchCompare();
            onCommittedToEquipment();
        } catch {
            message.error('Lỗi kết nối khi lưu vào Kho');
        } finally {
            setCommitting(false);
        }
    };

    const handleCleanupTestEquipment = async () => {
        setCleaningUp(true);
        try {
            const res = await fetch('/api/asset-inventory/staging/cleanup-equipment', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    inventory_year: selectedYear,
                    ma_khoa: deptFilter !== 'ALL' ? deptFilter : undefined,
                }),
            });
            const data = await res.json();
            if (!res.ok) {
                message.error(data.error || 'Không thu hồi được');
                return;
            }
            message.success(data.message);
            fetchStaging();
            fetchCompare();
            onCommittedToEquipment();
        } catch {
            message.error('Lỗi kết nối');
        } finally {
            setCleaningUp(false);
        }
    };

    const handleGenerateAfterClean2026 = async () => {
        setGeneratingClean(true);
        try {
            const scope = deptFilter !== 'ALL' ? 'DEPARTMENT' : 'ALL';
            const res = await fetch('/api/asset-inventory/generate-from-equipment', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    inventory_year: selectedYear,
                    scope,
                    ma_khoa: scope === 'DEPARTMENT' ? deptFilter : undefined,
                    source_mode: 'EQUIPMENT',
                    batch_code: 'AFTER_CLEAN',
                    batch_name: `Kiểm kê đối chiếu sau làm sạch năm ${selectedYear}`,
                    prefill_kk: true,
                    overwrite: true,
                }),
            });
            const data = await res.json();
            if (!res.ok) {
                message.error(data.error || 'Không tạo được bản đối chiếu');
                return;
            }
            message.success(data.message);
            fetchCompare();
            onCommittedToEquipment();
        } catch {
            message.error('Lỗi kết nối');
        } finally {
            setGeneratingClean(false);
        }
    };

    const stagingTableContent = (
        <div
            className={
                isFullscreen
                    ? 'fixed inset-0 z-[1050] bg-white p-4 flex flex-col overflow-hidden shadow-2xl'
                    : ''
            }
        >
            <Card
                size="small"
                className={isFullscreen ? 'flex-1 flex flex-col overflow-hidden border-slate-300' : ''}
                styles={
                    isFullscreen
                        ? { body: { flex: 1, overflow: 'hidden', display: 'flex', flexDirection: 'column' } }
                        : undefined
                }
                title={
                    <Space wrap>
                        <span>Bảng Tạm Chuẩn hóa ({rows.length} dòng)</span>
                        <Tag color="orange">Chờ làm sạch: {summary.pendingCount}</Tag>
                        <Tag color={summary.missingCatalogCount > 0 ? 'red' : 'default'}>
                            Chưa gắn Danh mục: {summary.missingCatalogCount}
                        </Tag>
                        <Tag color="cyan">Đã chuẩn hóa: {summary.cleanedCount}</Tag>
                        <Tag color="green">Đã lưu Kho: {summary.committedCount}</Tag>
                    </Space>
                }
                extra={
                    <Space wrap>
                        <Link href="/equipment-management/catalog" target="_blank" rel="noopener noreferrer">
                            <Button size="small" icon={<ExportOutlined />}>
                                Mở Danh mục chuẩn
                            </Button>
                        </Link>
                        {onReloadCatalogs && (
                            <Tooltip title="Tải lại danh sách Danh mục chuẩn vừa khai báo ở /equipment-management/catalog">
                                <Button
                                    size="small"
                                    icon={<ReloadOutlined />}
                                    loading={reloadingCatalogs}
                                    onClick={handleReloadCatalogs}
                                >
                                    Tải lại DM
                                </Button>
                            </Tooltip>
                        )}
                        <Button
                            icon={<CloudDownloadOutlined />}
                            loading={pulling}
                            onClick={handlePullFromSessions}
                        >
                            Kéo từ Biên bản {selectedYear} vào Bảng Tạm
                        </Button>
                        <Button
                            icon={<MergeCellsOutlined />}
                            disabled={selectedRowKeys.length === 0}
                            onClick={() => {
                                const first = rows.find((r) => selectedRowKeys.includes(r.id));
                                setBulkMode(catalogs.length === 0 ? 'NEW_CATALOG' : 'CATALOG');
                                setBulkCatalogId(first?.catalog_id || undefined);
                                setBulkNewCatName(first?.ten_vttb || first?.ten_goc || '');
                                setBulkNewModel(first?.kyhieu || '');
                                setBulkNewBrand(first?.hang_nam_sx || '');
                                setBulkDomain(first?.asset_domain || 'CNTT');
                                setBulkModalOpen(true);
                            }}
                        >
                            Chuẩn hóa hàng loạt ({selectedRowKeys.length})
                        </Button>
                        <Button
                            icon={<CheckCircleOutlined />}
                            disabled={selectedRowKeys.length === 0}
                            onClick={handleQuickMarkCleaned}
                        >
                            Đánh dấu Đã chuẩn hóa
                        </Button>
                        <Popconfirm
                            title={
                                selectedRowKeys.length > 0
                                    ? `Lưu chính thức ${selectedRowKeys.length} dòng đang chọn vào Kho Thiết bị của Khoa?`
                                    : 'Lưu tất cả các dòng ở trạng thái "Đã chuẩn hóa" vào Kho Thiết bị của Khoa?'
                            }
                            onConfirm={() => handleCommitToWarehouse(selectedRowKeys.length > 0)}
                        >
                            <Button
                                type="primary"
                                icon={<CloudUploadOutlined />}
                                loading={committing}
                                className="bg-emerald-600 hover:bg-emerald-700"
                            >
                                {selectedRowKeys.length > 0
                                    ? `Lưu vào Kho Khoa (${selectedRowKeys.length})`
                                    : `Lưu các mục Đã chuẩn hóa vào Kho (${summary.cleanedCount})`}
                            </Button>
                        </Popconfirm>
                        <Button
                            icon={isFullscreen ? <FullscreenExitOutlined /> : <FullscreenOutlined />}
                            onClick={() => setIsFullscreen((prev) => !prev)}
                        >
                            {isFullscreen ? 'Thu gọn (Esc)' : 'Toàn màn hình'}
                        </Button>
                    </Space>
                }
            >
                <div className="flex flex-wrap justify-between items-center gap-2 mb-3">
                    <Space wrap>
                        <Segmented
                            value={domainFilter}
                            onChange={(val) => setDomainFilter(String(val))}
                            options={[
                                { label: `Tất cả (${summary.totalQty})`, value: 'ALL' },
                                { label: `Mảng CNTT (${summary.byDomain.CNTT || 0})`, value: 'CNTT' },
                                { label: `Vật tư TBYT (${summary.byDomain.VTYT || 0})`, value: 'VTYT' },
                                { label: `Hành chính (${summary.byDomain.HANH_CHINH || 0})`, value: 'HANH_CHINH' },
                            ]}
                        />
                        {!isAdmin && (
                            <Tooltip title="Bật để nhân viên chuyên môn (CNTT / VTYT / HCQT) xem và chuẩn hóa đúng mảng của mình trên toàn viện">
                                <Space size={4}>
                                    <Switch size="small" checked={crossDeptMode} onChange={setCrossDeptMode} />
                                    <Text className="text-xs">Làm sạch toàn viện theo mảng</Text>
                                </Space>
                            </Tooltip>
                        )}
                    </Space>

                    <Space wrap>
                        {(isAdmin || crossDeptMode) && (
                            <Select
                                showSearch
                                optionFilterProp="label"
                                value={deptFilter}
                                className="w-52"
                                options={[
                                    { value: 'ALL', label: 'Tất cả 42 Khoa / Phòng' },
                                    ...departments.map((d) => ({ value: d.ma_khoa, label: d.ten_khoa })),
                                ]}
                                onChange={setDeptFilter}
                            />
                        )}
                        <Select
                            value={statusFilter}
                            className="w-48"
                            options={[
                                { value: 'ALL', label: 'Mọi trạng thái' },
                                { value: 'PENDING', label: 'Chờ làm sạch' },
                                { value: 'MISSING_CATALOG', label: 'Chưa gắn Danh mục chuẩn' },
                                { value: 'CLEANED', label: 'Đã chuẩn hóa' },
                                { value: 'COMMITTED', label: 'Đã lưu vào Kho' },
                            ]}
                            onChange={setStatusFilter}
                        />
                        <Input.Search
                            allowClear
                            placeholder="Tìm tên gốc, tên chuẩn, model, SN..."
                            className="w-60"
                            value={searchText}
                            onChange={(e) => setSearchText(e.target.value)}
                        />
                        <Popconfirm
                            title="Thu hồi các thiết bị mã KKxx_* chưa dùng phiếu nào khỏi Kho chính thức để làm sạch lại từ Bảng Tạm?"
                            onConfirm={handleCleanupTestEquipment}
                        >
                            <Tooltip title="Dọn thiết bị đã đồng bộ trước đó ở Kho khoa (chưa có phiếu/bảo trì) để đẩy lại từ Bảng Tạm">
                                <Button size="small" danger icon={<RollbackOutlined />} loading={cleaningUp}>
                                    Thu hồi về Tạm
                                </Button>
                            </Tooltip>
                        </Popconfirm>
                    </Space>
                </div>

                <Table
                    size="small"
                    bordered
                    loading={loading}
                    rowKey="id"
                    rowClassName={(rec) =>
                        rec.staging_status === 'COMMITTED'
                            ? 'bg-emerald-50/70'
                            : rec.staging_status === 'CLEANED'
                              ? 'bg-cyan-50/60'
                              : ''
                    }
                    rowSelection={{
                        selectedRowKeys,
                        onChange: (keys) => setSelectedRowKeys(keys as string[]),
                        getCheckboxProps: (rec) => ({
                            disabled: rec.staging_status === 'COMMITTED',
                        }),
                    }}
                    dataSource={rows}
                    scroll={{
                        x: 2050,
                        y: isFullscreen ? 'calc(100vh - 230px)' : 480,
                    }}
                    pagination={{ pageSize: isFullscreen ? 100 : 30, showSizeChanger: true }}
                    columns={[
                        {
                            title: 'Trạng thái',
                            width: 120,
                            fixed: 'left',
                            align: 'center',
                            render: (_, rec) => {
                                const meta = STAGING_STATUS_TAG[rec.staging_status] || STAGING_STATUS_TAG.PENDING;
                                return <Tag color={meta.color}>{meta.label}</Tag>;
                            },
                        },
                        {
                            title: 'Khoa / Phòng',
                            width: 165,
                            fixed: 'left',
                            render: (_, rec) => (
                                <div>
                                    <div className="font-medium text-xs">{rec.department?.ten_khoa || rec.ma_khoa}</div>
                                    <Text type="secondary" className="text-[11px]">{rec.ma_khoa}</Text>
                                </div>
                            ),
                        },
                        {
                            title: 'Mảng CM',
                            width: 135,
                            render: (_, rec) => (
                                <Select
                                    size="small"
                                    disabled={rec.staging_status === 'COMMITTED'}
                                    value={rec.asset_domain}
                                    className="w-full"
                                    options={ASSET_DOMAIN_OPTIONS}
                                    onChange={(val) => handleUpdateRow(rec.id, { asset_domain: val })}
                                />
                            ),
                        },
                        {
                            title: 'Tên gốc (từ Kiểm kê)',
                            dataIndex: 'ten_goc',
                            width: 190,
                            render: (v) => <Text type="secondary" className="text-xs">{v}</Text>,
                        },
                        {
                            title: 'Tên chuẩn hóa (Theo Danh mục)',
                            width: 230,
                            render: (_, rec) =>
                                rec.catalog_id ? (
                                    <div>
                                        <div className="font-medium text-xs text-slate-800">
                                            {rec.catalog?.standard_name || rec.ten_vttb}
                                        </div>
                                        {rec.catalog?.code && (
                                            <Text type="secondary" className="text-[11px]">
                                                {rec.catalog.code}
                                            </Text>
                                        )}
                                    </div>
                                ) : (
                                    <div>
                                        <div className="text-xs text-slate-500">{rec.ten_vttb}</div>
                                        <Tag color="error" className="mt-1 text-[11px]">
                                            Chưa gắn Danh mục chuẩn
                                        </Tag>
                                    </div>
                                ),
                        },
                        {
                            title: 'Danh mục chuẩn (/equipment-management/catalog)',
                            width: 250,
                            render: (_, rec) => (
                                <Space.Compact className="w-full">
                                    <Select
                                        size="small"
                                        allowClear
                                        showSearch
                                        optionFilterProp="label"
                                        disabled={rec.staging_status === 'COMMITTED'}
                                        value={rec.catalog_id || undefined}
                                        placeholder="Chọn từ Danh mục chuẩn..."
                                        className="w-full"
                                        options={catalogs.map((c) => ({ value: c.id, label: c.standard_name }))}
                                        onChange={(val) => {
                                            const found = catalogs.find((c) => c.id === val);
                                            const catBrandYear = found
                                                ? [found.hang_sx, found.nam_sx].filter(Boolean).join(' - ')
                                                : '';
                                            handleUpdateRow(rec.id, {
                                                catalog_id: val || null,
                                                ...(found
                                                    ? {
                                                          ten_vttb: found.standard_name,
                                                          asset_domain: found.asset_domain,
                                                          ...(!rec.kyhieu && found.ky_hieu
                                                              ? { kyhieu: found.ky_hieu }
                                                              : {}),
                                                          ...(!rec.hang_nam_sx && catBrandYear
                                                              ? { hang_nam_sx: catBrandYear }
                                                              : {}),
                                                      }
                                                    : {}),
                                            });
                                        }}
                                    />
                                    {rec.staging_status !== 'COMMITTED' && (
                                        <Tooltip title="Tạo nhanh mục này vào Danh mục chuẩn">
                                            <Button
                                                size="small"
                                                icon={<PlusOutlined />}
                                                onClick={() => {
                                                    setSelectedRowKeys([rec.id]);
                                                    setBulkMode('NEW_CATALOG');
                                                    setBulkNewCatName(rec.ten_vttb || rec.ten_goc);
                                                    setBulkNewModel(rec.kyhieu || '');
                                                    setBulkNewBrand(rec.hang_nam_sx || '');
                                                    setBulkDomain(rec.asset_domain);
                                                    setBulkModalOpen(true);
                                                }}
                                            />
                                        </Tooltip>
                                    )}
                                </Space.Compact>
                            ),
                        },
                        {
                            title: 'Model',
                            width: 140,
                            render: (_, rec) => (
                                <InlineAutoCompleteCell
                                    value={rec.kyhieu || ''}
                                    disabled={rec.staging_status === 'COMMITTED'}
                                    options={modelOptions}
                                    placeholder="Chọn / nhập Model..."
                                    onSave={(nextVal) => handleUpdateRow(rec.id, { kyhieu: nextVal })}
                                />
                            ),
                        },
                        {
                            title: 'Serial',
                            width: 130,
                            render: (_, rec) => (
                                <Input
                                    size="small"
                                    disabled={rec.staging_status === 'COMMITTED'}
                                    defaultValue={rec.serial || ''}
                                    key={`${rec.id}_s_${rec.serial || ''}`}
                                    onBlur={(e) => {
                                        const val = e.target.value.trim();
                                        if (val !== (rec.serial || '')) {
                                            handleUpdateRow(rec.id, { serial: val || null });
                                        }
                                    }}
                                />
                            ),
                        },
                        {
                            title: 'Hãng / Năm SX',
                            width: 155,
                            render: (_, rec) => (
                                <InlineAutoCompleteCell
                                    value={rec.hang_nam_sx || ''}
                                    disabled={rec.staging_status === 'COMMITTED'}
                                    options={brandOptions}
                                    placeholder="Chọn hãng / năm..."
                                    onSave={(nextVal) => handleUpdateRow(rec.id, { hang_nam_sx: nextVal })}
                                />
                            ),
                        },
                        {
                            title: 'SL',
                            width: 75,
                            align: 'center',
                            render: (_, rec) => (
                                <InputNumber
                                    size="small"
                                    min={1}
                                    disabled={rec.staging_status === 'COMMITTED'}
                                    value={rec.quantity}
                                    className="w-full"
                                    onChange={(v) => v && v !== rec.quantity && handleUpdateRow(rec.id, { quantity: v })}
                                />
                            ),
                        },
                        {
                            title: 'Tách QR khi lưu',
                            width: 120,
                            align: 'center',
                            render: (_, rec) =>
                                rec.quantity > 1 ? (
                                    <Switch
                                        size="small"
                                        disabled={rec.staging_status === 'COMMITTED'}
                                        checkedChildren={`Tách ${rec.quantity}`}
                                        unCheckedChildren="Gộp 1"
                                        checked={rec.split_qr_on_sync}
                                        onChange={(checked) => handleUpdateRow(rec.id, { split_qr_on_sync: checked })}
                                    />
                                ) : (
                                    <Text type="secondary" className="text-xs">1 QR</Text>
                                ),
                        },
                        {
                            title: 'Thao tác',
                            width: 145,
                            fixed: 'right',
                            align: 'center',
                            render: (_, rec) =>
                                rec.staging_status !== 'COMMITTED' ? (
                                    <Space size={4}>
                                        {rec.staging_status === 'PENDING' && (
                                            <Tooltip
                                                title={
                                                    rec.catalog_id
                                                        ? 'Đánh dấu Đã chuẩn hóa'
                                                        : 'Cần gắn Danh mục chuẩn trước khi đánh dấu Đã chuẩn hóa'
                                                }
                                            >
                                                <Button
                                                    size="small"
                                                    type="text"
                                                    className={rec.catalog_id ? 'text-cyan-600' : 'text-slate-400'}
                                                    icon={<CheckCircleOutlined />}
                                                    onClick={() => {
                                                        if (!rec.catalog_id) {
                                                            message.warning(
                                                                'Vui lòng gắn Danh mục chuẩn (từ /equipment-management/catalog) hoặc bấm dấu + để tạo Danh mục chuẩn trước!'
                                                            );
                                                            return;
                                                        }
                                                        handleUpdateRow(rec.id, { staging_status: 'CLEANED' });
                                                    }}
                                                />
                                            </Tooltip>
                                        )}
                                        {rec.quantity > 1 && (
                                            <Tooltip title={`Tách thành ${rec.quantity} dòng riêng để nhập Serial từng máy`}>
                                                <Popconfirm
                                                    title={`Tách dòng này thành ${rec.quantity} dòng (SL = 1 mỗi dòng)?`}
                                                    onConfirm={() => handleUpdateRow(rec.id, { action: 'SPLIT_ROWS' })}
                                                >
                                                    <Button size="small" type="text" icon={<SplitCellsOutlined />} />
                                                </Popconfirm>
                                            </Tooltip>
                                        )}
                                        <Popconfirm title="Xóa khỏi Bảng Tạm?" onConfirm={() => handleDeleteRow(rec.id)}>
                                            <Button size="small" type="text" danger icon={<DeleteOutlined />} />
                                        </Popconfirm>
                                    </Space>
                                ) : (
                                    <Tag color="green">Đã vào Kho</Tag>
                                ),
                        },
                    ]}
                />
            </Card>
        </div>
    );

    const matchedCount = compareRows.filter((r) => r.is_matched).length;

    return (
        <div className="space-y-4">
            <Alert
                type="info"
                showIcon
                title="Quy trình làm sạch dữ liệu trước khi vào Kho chính thức của Khoa"
                description="1) Kéo dữ liệu kiểm kê gốc vào Bảng Tạm → 2) Bộ phận CNTT / Vật tư TBYT / Hành chính lọc đúng mảng của mình, bắt buộc gắn Danh mục chuẩn (khai báo tại /equipment-management/catalog hoặc tạo nhanh bằng nút +) và bổ sung Model/Serial → 3) Bấm 'Lưu vào Kho Khoa' để nhập tồn vào Kho chính thức → 4) Chạy 'Tạo lại Kiểm kê sau làm sạch' để đối chiếu khớp 100%."
            />

            <Tabs
                type="card"
                items={[
                    {
                        key: 'staging_board',
                        label: '1. Bảng Tạm Làm sạch & Chuẩn hóa (CNTT / VTYT / Hành chính)',
                        children: stagingTableContent,
                    },
                    {
                        key: 'compare_board',
                        label: `2. Đối chiếu Kiểm kê ${selectedYear} (Bản gốc ↔ Kho sau làm sạch)`,
                        children: (
                            <div className="space-y-4">
                                <Row gutter={12}>
                                    <Col xs={12} md={6}>
                                        <Card size="small">
                                            <Statistic title="Tổng khoa có dữ liệu" value={compareRows.length} />
                                        </Card>
                                    </Col>
                                    <Col xs={12} md={6}>
                                        <Card size="small">
                                            <Statistic
                                                title="Số khoa khớp 100% SL"
                                                value={matchedCount}
                                                styles={{ content: { color: '#3f8600' } }}
                                            />
                                        </Card>
                                    </Col>
                                    <Col xs={12} md={6}>
                                        <Card size="small">
                                            <Statistic
                                                title="Khoa còn lệch / chưa lưu Kho"
                                                value={compareRows.length - matchedCount}
                                                styles={{ content: { color: '#cf1322' } }}
                                            />
                                        </Card>
                                    </Col>
                                    <Col xs={12} md={6}>
                                        <Card size="small" className="flex items-center justify-center h-full">
                                            <Space wrap>
                                                <Button icon={<ReloadOutlined />} onClick={fetchCompare}>
                                                    Làm mới
                                                </Button>
                                                <Button
                                                    type="primary"
                                                    icon={<SyncOutlined />}
                                                    loading={generatingClean}
                                                    onClick={handleGenerateAfterClean2026}
                                                    className="bg-blue-600"
                                                >
                                                    Tạo lại Kiểm kê {selectedYear} (Sau làm sạch)
                                                </Button>
                                            </Space>
                                        </Card>
                                    </Col>
                                </Row>

                                <Card size="small" title={`Bảng đối chiếu số lượng năm ${selectedYear} (Kiểm kê gốc ↔ Kho Khoa ↔ Bản sau làm sạch)`}>
                                    <Table
                                        size="small"
                                        bordered
                                        loading={compareLoading}
                                        rowKey="ma_khoa"
                                        dataSource={compareRows}
                                        pagination={{ pageSize: 30 }}
                                        columns={[
                                            { title: 'Khoa / Phòng', dataIndex: 'ten_khoa', width: 220, render: (v) => <strong>{v}</strong> },
                                            {
                                                title: `Kiểm kê ${selectedYear} Gốc (MAIN)`,
                                                width: 220,
                                                render: (_, rec) =>
                                                    rec.has_main_session ? (
                                                        <div>
                                                            <strong>{rec.orig.total}</strong>{' '}
                                                            <Text type="secondary" className="text-xs">
                                                                (HC:{rec.orig.hc} / CNTT:{rec.orig.cntt} / VTYT:{rec.orig.vtyt})
                                                            </Text>
                                                        </div>
                                                    ) : (
                                                        <Tag>Chưa có bản gốc</Tag>
                                                    ),
                                            },
                                            {
                                                title: 'Bảng Tạm (Đã sạch / Tổng)',
                                                width: 170,
                                                align: 'center',
                                                render: (_, rec) => (
                                                    <span>
                                                        <strong>{rec.staging.cleaned_or_committed_qty}</strong> / {rec.staging.total_qty}
                                                    </span>
                                                ),
                                            },
                                            {
                                                title: 'Kho Khoa chính thức (Equipment)',
                                                width: 220,
                                                render: (_, rec) => (
                                                    <div>
                                                        <strong className="text-blue-600">{rec.warehouse_eq.total}</strong>{' '}
                                                        <Text type="secondary" className="text-xs">
                                                            (HC:{rec.warehouse_eq.hc} / CNTT:{rec.warehouse_eq.cntt} / VTYT:{rec.warehouse_eq.vtyt})
                                                        </Text>
                                                    </div>
                                                ),
                                            },
                                            {
                                                title: `Bản đối chiếu ${selectedYear} (AFTER_CLEAN)`,
                                                width: 180,
                                                align: 'center',
                                                render: (_, rec) =>
                                                    rec.has_after_clean_session ? (
                                                        <Tag color="blue">{rec.after_clean_session.total} thiết bị</Tag>
                                                    ) : (
                                                        <Text type="secondary">Chưa tạo</Text>
                                                    ),
                                            },
                                            {
                                                title: 'Kết luận đối chiếu',
                                                width: 160,
                                                align: 'center',
                                                render: (_, rec) => {
                                                    if (!rec.has_main_session) return <Tag>Thiếu bản gốc</Tag>;
                                                    if (rec.is_matched) return <Tag color="success">Khớp 100%</Tag>;
                                                    return (
                                                        <Tag color="warning">
                                                            Lệch {rec.diff_qty > 0 ? `+${rec.diff_qty}` : rec.diff_qty}
                                                        </Tag>
                                                    );
                                                },
                                            },
                                        ]}
                                    />
                                </Card>
                            </div>
                        ),
                    },
                ]}
            />

            <Modal
                title={`Chuẩn hóa hàng loạt ${selectedRowKeys.length} dòng trong Bảng Tạm`}
                open={bulkModalOpen}
                onCancel={() => setBulkModalOpen(false)}
                onOk={handleConfirmBulkClean}
                confirmLoading={bulkSaving}
                okText="Áp dụng & Đánh dấu Đã chuẩn hóa"
                cancelText="Hủy"
                width={620}
            >
                <Form layout="vertical">
                    <Form.Item label="Cách chuẩn hóa (Bắt buộc thuộc Danh mục chuẩn)">
                        <Radio.Group value={bulkMode} onChange={(e) => setBulkMode(e.target.value)}>
                            <Radio value="CATALOG" disabled={catalogs.length === 0}>
                                Gán Danh mục chuẩn đã có (/equipment-management/catalog)
                            </Radio>
                            <Radio value="NEW_CATALOG">Tạo Danh mục chuẩn mới</Radio>
                        </Radio.Group>
                    </Form.Item>

                    {bulkMode === 'CATALOG' && (
                        <Form.Item label="Chọn Danh mục chuẩn" required>
                            <Select
                                showSearch
                                optionFilterProp="label"
                                value={bulkCatalogId}
                                placeholder="Chọn danh mục chuẩn..."
                                options={catalogs.map((c) => ({
                                    value: c.id,
                                    label: `${c.standard_name} (${ASSET_DOMAIN_META[c.asset_domain]?.shortLabel})`,
                                }))}
                                onChange={(val) => {
                                    setBulkCatalogId(val);
                                    const found = catalogs.find((c) => c.id === val);
                                    if (found) setBulkDomain(found.asset_domain);
                                }}
                            />
                        </Form.Item>
                    )}

                    {bulkMode === 'NEW_CATALOG' && (
                        <>
                            <Form.Item
                                label="Tên Danh mục chuẩn mới (sẽ tự lưu vào /equipment-management/catalog)"
                                required
                            >
                                <Input
                                    value={bulkNewCatName}
                                    onChange={(e) => setBulkNewCatName(e.target.value)}
                                    placeholder="VD: Màn hình máy tính HP 22 inch"
                                />
                            </Form.Item>
                            <Row gutter={12}>
                                <Col span={12}>
                                    <Form.Item label="Model mặc định (tùy chọn)">
                                        <AutoComplete
                                            value={bulkNewModel}
                                            options={modelOptions}
                                            onChange={setBulkNewModel}
                                            placeholder="VD: LBP2900"
                                        />
                                    </Form.Item>
                                </Col>
                                <Col span={12}>
                                    <Form.Item label="Hãng SX mặc định (tùy chọn)">
                                        <AutoComplete
                                            value={bulkNewBrand}
                                            options={brandOptions}
                                            onChange={setBulkNewBrand}
                                            placeholder="VD: Canon, HP, ASUS..."
                                        />
                                    </Form.Item>
                                </Col>
                            </Row>
                        </>
                    )}

                    <Form.Item label="Gán Mảng chuyên môn">
                        <Select value={bulkDomain} options={ASSET_DOMAIN_OPTIONS} onChange={setBulkDomain} />
                    </Form.Item>
                </Form>
            </Modal>
        </div>
    );
}

