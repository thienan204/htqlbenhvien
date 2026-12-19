'use client';

import React, { useState, useEffect, useCallback } from 'react';
import {
    Alert,
    Button,
    Card,
    Checkbox,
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
    Tag,
    Tooltip,
    Typography,
    Upload,
    message,
} from 'antd';
import {
    CheckCircleOutlined,
    ClearOutlined,
    DeleteOutlined,
    FullscreenExitOutlined,
    FullscreenOutlined,
    InboxOutlined,
    PlusOutlined,
    SaveOutlined,
    TeamOutlined,
    UserAddOutlined,
} from '@ant-design/icons';
import type { UploadProps } from 'antd';
import {
    ASSET_DOMAIN_OPTIONS,
    AssetDomain,
    type ColumnMappingIndices,
    type ExcelColumnCandidate,
    InventoryItemDTO,
    type InventoryMappableField,
    TeamMemberDTO,
} from '@/lib/asset-inventory/types';

const { Dragger } = Upload;
const { Text } = Typography;

export interface DeptOption {
    ma_khoa: string;
    ten_khoa: string;
    ten_khoa_bv?: string | null;
}

export interface StaffOption {
    id: string;
    ho_ten: string;
    ma_khoa: string;
    chuc_vu: string;
    ten_khoa: string;
}

export interface TeamOption {
    id: string;
    inventory_year: number;
    team_name: string;
    decision_number?: string | null;
    decision_date?: string | null;
    assigned_departments: string[];
    members: TeamMemberDTO[];
}

export interface CatalogOption {
    id: string;
    code: string;
    standard_name: string;
    asset_domain: AssetDomain;
    ky_hieu?: string | null;
    hang_sx?: string | null;
    nam_sx?: number | null;
}

interface UploadAndFormTabProps {
    selectedYear: number;
    selectedDept: string;
    isAdmin: boolean;
    departments: DeptOption[];
    staffList: StaffOption[];
    teams: TeamOption[];
    catalogs: CatalogOption[];
    onSavedSuccess: (savedSessionId: string, savedYear: number) => void;
    onCatalogCreated: () => void;
}

interface LocalDraftPayload {
    maKhoa: string;
    year: number;
    batchName: string;
    unitName: string;
    departmentLabel: string;
    inventoryTime: string;
    fileName: string;
    sourceType: string;
    teamId?: string;
    teamName: string;
    members: TeamMemberDTO[];
    items: InventoryItemDTO[];
    checkedKeys: string[];
    savedAt: string;
}

const DRAFT_KEY_PREFIX = 'asset_inventory_draft_v1';

export default function UploadAndFormTab({
    selectedYear,
    selectedDept,
    isAdmin,
    departments,
    staffList,
    teams,
    catalogs,
    onSavedSuccess,
    onCatalogCreated,
}: UploadAndFormTabProps) {
    const [parsing, setParsing] = useState(false);
    const [saving, setSaving] = useState(false);
    const [warnings, setWarnings] = useState<string[]>([]);

    const [maKhoa, setMaKhoa] = useState<string>(selectedDept !== 'ALL' ? selectedDept : '');
    const [year, setYear] = useState<number>(selectedYear);
    const [batchName, setBatchName] = useState<string>(`Kiểm kê tài sản năm ${selectedYear}`);
    const [unitName, setUnitName] = useState<string>('Bệnh viện đa khoa tỉnh Lạng Sơn');
    const [departmentLabel, setDepartmentLabel] = useState<string>('');
    const [inventoryTime, setInventoryTime] = useState<string>('');
    const [fileName, setFileName] = useState<string>('');
    const [sourceType, setSourceType] = useState<string>('EXCEL_UPLOAD');

    const [teamId, setTeamId] = useState<string | undefined>(undefined);
    const [teamName, setTeamName] = useState<string>('Đoàn kiểm kê');
    const [members, setMembers] = useState<TeamMemberDTO[]>([]);
    const [membersModalOpen, setMembersModalOpen] = useState(false);

    const [items, setItems] = useState<InventoryItemDTO[]>([]);
    const [checkedKeys, setCheckedKeys] = useState<string[]>([]);
    const [domainFilter, setDomainFilter] = useState<string>('ALL');
    const [checkFilter, setCheckFilter] = useState<'ALL' | 'CHECKED' | 'UNCHECKED'>('ALL');
    const [isFullscreen, setIsFullscreen] = useState<boolean>(false);
    const [lastSavedLocalAt, setLastSavedLocalAt] = useState<string | null>(null);
    const [draftRestored, setDraftRestored] = useState<boolean>(false);

    const [quickCatModalOpen, setQuickCatModalOpen] = useState(false);
    const [quickCatName, setQuickCatName] = useState('');
    const [quickCatDomain, setQuickCatDomain] = useState<AssetDomain>('CNTT');
    const [quickCatTargetRowKey, setQuickCatTargetRowKey] = useState<string | null>(null);

    const [lastUploadedFile, setLastUploadedFile] = useState<File | null>(null);
    const [parsedSheetName, setParsedSheetName] = useState<string>('');
    const [availableSheets, setAvailableSheets] = useState<string[]>([]);
    const [detectedColumns, setDetectedColumns] = useState<ExcelColumnCandidate[]>([]);
    const [columnMapping, setColumnMapping] = useState<ColumnMappingIndices>({});
    const [draftMapping, setDraftMapping] = useState<ColumnMappingIndices>({});
    const [draftSheet, setDraftSheet] = useState<string>('');
    const [mappingModalOpen, setMappingModalOpen] = useState(false);

    const getDraftStorageKey = useCallback(
        (targetYear: number, targetDept: string) => `${DRAFT_KEY_PREFIX}_${targetYear}_${targetDept || 'DEFAULT'}`,
        []
    );

    useEffect(() => {
        if (selectedDept && selectedDept !== 'ALL') {
            setMaKhoa(selectedDept);
        }
    }, [selectedDept]);

    useEffect(() => {
        if (selectedYear && selectedYear > 0) {
            setYear(selectedYear);
            setBatchName(`Kiểm kê tài sản năm ${selectedYear}`);
        }
    }, [selectedYear]);

    // Phím Esc thoát toàn màn hình
    useEffect(() => {
        if (!isFullscreen) return;
        const handleKeyDown = (e: KeyboardEvent) => {
            if (e.key === 'Escape') {
                setIsFullscreen(false);
            }
        };
        window.addEventListener('keydown', handleKeyDown);
        return () => window.removeEventListener('keydown', handleKeyDown);
    }, [isFullscreen]);

    // Tự động khôi phục bản nháp từ localStorage nếu đang chưa có dữ liệu trên màn hình
    useEffect(() => {
        if (items.length > 0) return;
        try {
            const key = getDraftStorageKey(year, maKhoa || 'DEFAULT');
            const raw = localStorage.getItem(key) || (maKhoa ? null : localStorage.getItem(getDraftStorageKey(year, 'DEFAULT')));
            if (!raw) return;

            const parsed: LocalDraftPayload = JSON.parse(raw);
            if (parsed && Array.isArray(parsed.items) && parsed.items.length > 0) {
                if (parsed.maKhoa && (isAdmin || parsed.maKhoa === maKhoa)) {
                    setMaKhoa(parsed.maKhoa);
                }
                setBatchName(parsed.batchName || `Kiểm kê tài sản năm ${year}`);
                setUnitName(parsed.unitName || 'Bệnh viện đa khoa tỉnh Lạng Sơn');
                setDepartmentLabel(parsed.departmentLabel || '');
                setInventoryTime(parsed.inventoryTime || '');
                setFileName(parsed.fileName || '');
                setSourceType(parsed.sourceType || 'EXCEL_UPLOAD');
                setTeamId(parsed.teamId);
                setTeamName(parsed.teamName || 'Đoàn kiểm kê');
                setMembers(parsed.members || []);
                setItems(parsed.items || []);
                setCheckedKeys(parsed.checkedKeys || []);
                setLastSavedLocalAt(parsed.savedAt || null);
                setDraftRestored(true);
            }
        } catch {
            // bỏ qua nếu localStorage hỏng
        }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [year, maKhoa]);

    // Tự động lưu tạm vào localStorage mỗi khi có chỉnh sửa hoặc tick kiểm tra dòng
    useEffect(() => {
        if (items.length === 0) return;
        const timer = setTimeout(() => {
            try {
                const nowStr = new Date().toLocaleTimeString('vi-VN');
                const payload: LocalDraftPayload = {
                    maKhoa,
                    year,
                    batchName,
                    unitName,
                    departmentLabel,
                    inventoryTime,
                    fileName,
                    sourceType,
                    teamId,
                    teamName,
                    members,
                    items,
                    checkedKeys,
                    savedAt: nowStr,
                };
                const key = getDraftStorageKey(year, maKhoa || 'DEFAULT');
                localStorage.setItem(key, JSON.stringify(payload));
                setLastSavedLocalAt(nowStr);
            } catch {
                // ignore quota exceeded
            }
        }, 250);
        return () => clearTimeout(timer);
    }, [
        maKhoa,
        year,
        batchName,
        unitName,
        departmentLabel,
        inventoryTime,
        fileName,
        sourceType,
        teamId,
        teamName,
        members,
        items,
        checkedKeys,
        getDraftStorageKey,
    ]);

    const clearLocalDraft = (silent = false) => {
        try {
            localStorage.removeItem(getDraftStorageKey(year, maKhoa || 'DEFAULT'));
            localStorage.removeItem(getDraftStorageKey(year, 'DEFAULT'));
        } catch {
            // ignore
        }
        setLastSavedLocalAt(null);
        setDraftRestored(false);
        if (!silent) {
            setItems([]);
            setCheckedKeys([]);
            setFileName('');
            setWarnings([]);
            message.info('Đã xóa bản nháp lưu tạm trên máy');
        }
    };

    const applyTeamTemplate = (chosenTeamId?: string) => {
        if (!chosenTeamId) {
            setTeamId(undefined);
            setTeamName('Đoàn kiểm kê');
            setMembers([]);
            return;
        }
        const found = teams.find((t) => t.id === chosenTeamId);
        if (!found) return;
        setTeamId(found.id);
        setTeamName(found.team_name);
        setMembers(
            (found.members || []).map((m, idx) => ({
                staff_id: m.staff_id || null,
                title_prefix: m.title_prefix || 'Ông',
                full_name: m.full_name || '',
                position: m.position || '',
                department_name: m.department_name || '',
                role_in_team: m.role_in_team || 'Ủy viên',
                member_order: idx,
            }))
        );
        message.success(`Đã chọn ${found.team_name} (${found.members?.length || 0} thành viên)`);
    };

    const handleUploadFile = async (
        file: File,
        reparseOptions?: { sheetName?: string; columnOverrides?: ColumnMappingIndices }
    ) => {
        setParsing(true);
        setWarnings([]);
        setDraftRestored(false);
        setLastUploadedFile(file);
        try {
            const fd = new FormData();
            fd.append('file', file);
            if (reparseOptions?.sheetName) {
                fd.append('sheetName', reparseOptions.sheetName);
            }
            if (reparseOptions?.columnOverrides) {
                fd.append('columnOverrides', JSON.stringify(reparseOptions.columnOverrides));
            }
            const res = await fetch('/api/asset-inventory/parse', {
                method: 'POST',
                body: fd,
            });
            const data = await res.json();
            if (!res.ok) {
                message.error(data.error || 'Không thể đọc file Excel');
                return;
            }

            setParsedSheetName(data.sheet_name || '');
            setAvailableSheets(data.available_sheets || []);
            setDetectedColumns(data.detected_columns || []);
            setColumnMapping(data.column_mapping || {});
            setDraftSheet(data.sheet_name || '');
            setDraftMapping(data.column_mapping || {});

            setSourceType('EXCEL_UPLOAD');
            setUnitName(data.unit_name || 'Bệnh viện đa khoa tỉnh Lạng Sơn');
            setDepartmentLabel(data.department_label || '');
            setInventoryTime(data.inventory_time || '');
            setFileName(data.file_name || file.name);

            const fileYearMatch = file.name.match(/(20\d{2})/);
            const fileNameYear = fileYearMatch ? Number(fileYearMatch[1]) : null;
            const parsedYear = data.inventory_year ? Number(data.inventory_year) : null;
            const activeTargetYear = selectedYear > 0 ? selectedYear : new Date().getFullYear();

            let resolvedYear = activeTargetYear;
            const extraWarnings: string[] = [];
            if (fileNameYear && parsedYear && fileNameYear !== parsedYear) {
                resolvedYear = fileNameYear;
                extraWarnings.push(
                    `Trong file ghi Thời điểm kiểm kê năm ${parsedYear} nhưng tên file ghi năm ${fileNameYear}. Hệ thống giữ năm kiểm kê là ${resolvedYear} (có thể sửa ở ô Năm kiểm kê).`
                );
            } else if (parsedYear && parsedYear !== activeTargetYear && selectedYear > 0) {
                resolvedYear = activeTargetYear;
                extraWarnings.push(
                    `Trong file ghi Thời điểm kiểm kê năm ${parsedYear} khác với năm đang chọn (${activeTargetYear}). Hệ thống tạm giữ năm ${activeTargetYear} để khớp danh sách Đoàn kiểm kê — có thể chỉnh lại ở ô "Năm kiểm kê".`
                );
            } else if (parsedYear) {
                resolvedYear = parsedYear;
            }

            setYear(resolvedYear);
            setBatchName(`Kiểm kê tài sản năm ${resolvedYear}`);

            if (isAdmin && data.matched_ma_khoa) {
                setMaKhoa(data.matched_ma_khoa);
            } else if (!isAdmin && selectedDept && selectedDept !== 'ALL') {
                setMaKhoa(selectedDept);
            }

            setTeamName(data.team_name || 'Đoàn kiểm kê');
            if (data.matched_team_id && data.matched_team) {
                setTeamId(data.matched_team_id);
                const parsedHasNames = (data.members || []).some((m: TeamMemberDTO) => m.full_name?.trim());
                if (!parsedHasNames && data.matched_team.members?.length > 0) {
                    setMembers(data.matched_team.members);
                } else {
                    setMembers(data.members || []);
                }
            } else {
                setTeamId(undefined);
                setMembers(data.members || []);
            }

            setItems(
                (data.items || []).map((it: InventoryItemDTO, idx: number) => ({
                    ...it,
                    temp_id: it.temp_id || `parsed_${idx}_${Date.now()}`,
                }))
            );
            setCheckedKeys([]);
            setWarnings([...extraWarnings, ...(data.warnings || [])]);
            message.success(`Đã đọc ${data.items?.length || 0} dòng tài sản từ file "${file.name}"`);
        } catch (error) {
            console.error(error);
            message.error('Lỗi kết nối khi đọc file Excel');
        } finally {
            setParsing(false);
        }
    };

    const uploadProps: UploadProps = {
        name: 'file',
        multiple: false,
        accept: '.xlsx,.xls',
        showUploadList: false,
        beforeUpload: (file) => {
            handleUploadFile(file);
            return false;
        },
    };

    const handleInitEmptyForm = () => {
        setSourceType('MANUAL');
        setFileName('');
        setWarnings([]);
        setDraftRestored(false);
        if (items.length === 0) {
            setItems([
                {
                    temp_id: `manual_${Date.now()}`,
                    stt: '1',
                    ten_tscd: '',
                    asset_domain: 'HANH_CHINH',
                    group_name: 'CÔNG CỤ, DỤNG CỤ',
                    kt_so_luong: 0,
                    kt_nguyen_gia: 0,
                    kt_gia_tri_con_lai: 0,
                    kk_so_luong: 1,
                    kk_nguyen_gia: 0,
                    kk_gia_tri_con_lai: 0,
                    cl_so_luong: 1,
                    cl_nguyen_gia: 0,
                    cl_gia_tri_con_lai: 0,
                },
            ]);
            setCheckedKeys([]);
        }
        if (maKhoa) {
            const assigned = teams.find((t) => t.inventory_year === year && t.assigned_departments.includes(maKhoa));
            if (assigned) {
                applyTeamTemplate(assigned.id);
            }
        }
    };

    const toggleCheckRow = (rowKey: string, checked: boolean) => {
        setCheckedKeys((prev) => {
            if (checked) {
                return prev.includes(rowKey) ? prev : [...prev, rowKey];
            }
            return prev.filter((k) => k !== rowKey);
        });
    };

    const updateItemField = (tempId: string, field: keyof InventoryItemDTO, value: unknown) => {
        setItems((prev) =>
            prev.map((it) => {
                if ((it.temp_id || it.id) !== tempId) return it;
                const updated: InventoryItemDTO = { ...it, [field]: value };

                if (field === 'catalog_id') {
                    const cat = catalogs.find((c) => c.id === value);
                    if (cat) {
                        updated.catalog_name = cat.standard_name;
                        updated.asset_domain = cat.asset_domain;
                    } else {
                        updated.catalog_name = null;
                    }
                }

                updated.cl_so_luong = (Number(updated.kk_so_luong) || 0) - (Number(updated.kt_so_luong) || 0);
                updated.cl_nguyen_gia = (Number(updated.kk_nguyen_gia) || 0) - (Number(updated.kt_nguyen_gia) || 0);
                updated.cl_gia_tri_con_lai =
                    (Number(updated.kk_gia_tri_con_lai) || 0) - (Number(updated.kt_gia_tri_con_lai) || 0);
                return updated;
            })
        );
    };

    const handleAddItem = () => {
        setItems((prev) => [
            ...prev,
            {
                temp_id: `new_${Date.now()}_${Math.random()}`,
                stt: String(prev.length + 1),
                ten_tscd: '',
                asset_domain: domainFilter !== 'ALL' ? (domainFilter as AssetDomain) : 'HANH_CHINH',
                group_name: domainFilter === 'CNTT' ? 'THIẾT BỊ VĂN PHÒNG' : 'CÔNG CỤ, DỤNG CỤ',
                kt_so_luong: 0,
                kt_nguyen_gia: 0,
                kt_gia_tri_con_lai: 0,
                kk_so_luong: 1,
                kk_nguyen_gia: 0,
                kk_gia_tri_con_lai: 0,
                cl_so_luong: 1,
                cl_nguyen_gia: 0,
                cl_gia_tri_con_lai: 0,
            },
        ]);
    };

    const handleRemoveItem = (tempId: string) => {
        setItems((prev) => prev.filter((it) => (it.temp_id || it.id) !== tempId));
        setCheckedKeys((prev) => prev.filter((k) => k !== tempId));
    };

    const handleSaveToDb = async (overwrite = false) => {
        if (!maKhoa) {
            message.warning('Vui lòng chọn Khoa/Phòng trước khi lưu');
            return;
        }
        if (items.length === 0) {
            message.warning('Danh sách tài sản đang trống');
            return;
        }
        const invalidRows = items.filter((it) => !it.ten_tscd?.trim());
        if (invalidRows.length > 0) {
            message.warning(`Còn ${invalidRows.length} dòng chưa nhập Tên TSCĐ`);
            return;
        }

        setSaving(true);
        try {
            const res = await fetch('/api/asset-inventory/sessions', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    ma_khoa: maKhoa,
                    inventory_year: year,
                    batch_code: 'MAIN',
                    batch_name: batchName,
                    team_id: teamId || null,
                    team_name: teamName,
                    members,
                    source_type: sourceType,
                    unit_name: unitName,
                    department_label: departmentLabel,
                    inventory_time: inventoryTime,
                    file_name: fileName,
                    status: 'SUBMITTED',
                    overwrite,
                    items,
                }),
            });

            const data = await res.json();
            if (res.status === 409 && data.needOverwriteConfirm) {
                Modal.confirm({
                    title: `Khoa đã có biên bản kiểm kê năm ${year}`,
                    content: 'Bạn có muốn ghi đè dữ liệu mới này lên biên bản năm cũ của khoa không?',
                    okText: 'Ghi đè và Lưu',
                    cancelText: 'Hủy',
                    onOk: () => handleSaveToDb(true),
                });
                return;
            }

            if (!res.ok) {
                message.error(data.error || 'Lỗi khi lưu biên bản kiểm kê');
                return;
            }

            clearLocalDraft(true);
            setIsFullscreen(false);
            message.success('Đã lưu biên bản kiểm kê vào cơ sở dữ liệu thành công!');
            onSavedSuccess(data.id, year);
        } catch (error) {
            console.error(error);
            message.error('Lỗi kết nối máy chủ khi lưu');
        } finally {
            setSaving(false);
        }
    };

    const handleCreateQuickCatalog = async () => {
        if (!quickCatName.trim()) {
            message.warning('Vui lòng nhập tên danh mục chuẩn');
            return;
        }
        try {
            const res = await fetch('/api/asset-inventory/catalogs', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    standard_name: quickCatName.trim(),
                    asset_domain: quickCatDomain,
                }),
            });
            const created = await res.json();
            if (!res.ok) {
                message.error(created.error || 'Không tạo được danh mục');
                return;
            }
            message.success(`Đã tạo danh mục "${created.standard_name}"`);
            onCatalogCreated();
            if (quickCatTargetRowKey) {
                setItems((prev) =>
                    prev.map((it) =>
                        (it.temp_id || it.id) === quickCatTargetRowKey
                            ? {
                                  ...it,
                                  catalog_id: created.id,
                                  catalog_name: created.standard_name,
                                  asset_domain: created.asset_domain,
                              }
                            : it
                    )
                );
            }
            setQuickCatModalOpen(false);
            setQuickCatName('');
            setQuickCatTargetRowKey(null);
        } catch {
            message.error('Lỗi khi tạo danh mục chuẩn');
        }
    };

    const filteredItems = items.filter((it) => {
        const key = it.temp_id || it.id || '';
        const matchDomain = domainFilter === 'ALL' || it.asset_domain === domainFilter;
        const isChecked = checkedKeys.includes(key);
        const matchCheck =
            checkFilter === 'ALL' || (checkFilter === 'CHECKED' ? isChecked : !isChecked);
        return matchDomain && matchCheck;
    });

    const teamsInYear = teams.filter((t) => t.inventory_year === year);
    const otherYearTeams = teams.filter((t) => t.inventory_year !== year);
    const teamSelectOptions = [
        ...(teamsInYear.length > 0
            ? [
                  {
                      label: `Đoàn kiểm kê năm ${year}`,
                      options: teamsInYear.map((t) => ({
                          value: t.id,
                          label: `${t.team_name}${t.decision_number ? ` (QĐ: ${t.decision_number})` : ''} (${t.members?.length || 0} TV)`,
                      })),
                  },
              ]
            : []),
        ...(otherYearTeams.length > 0
            ? [
                  {
                      label: 'Đoàn kiểm kê các năm khác',
                      options: otherYearTeams.map((t) => ({
                          value: t.id,
                          label: `[Năm ${t.inventory_year}] ${t.team_name}${t.decision_number ? ` (QĐ: ${t.decision_number})` : ''} (${t.members?.length || 0} TV)`,
                      })),
                  },
              ]
            : []),
    ];

    const itemColumns = [
        {
            title: (
                <Tooltip title="Tick chọn dòng đã kiểm tra xong (tự động lưu tạm trên máy)">
                    <span>Đã KT</span>
                </Tooltip>
            ),
            width: 65,
            fixed: 'left' as const,
            align: 'center' as const,
            render: (_: unknown, record: InventoryItemDTO) => {
                const key = record.temp_id || record.id || '';
                const isChecked = checkedKeys.includes(key);
                return (
                    <Checkbox
                        checked={isChecked}
                        onChange={(e) => toggleCheckRow(key, e.target.checked)}
                    />
                );
            },
        },
        {
            title: 'STT',
            width: 55,
            fixed: 'left' as const,
            align: 'center' as const,
            render: (_: unknown, __: unknown, idx: number) => idx + 1,
        },
        {
            title: 'Phân loại',
            width: 150,
            render: (_: unknown, record: InventoryItemDTO) => {
                const key = record.temp_id || record.id || '';
                return (
                    <Select
                        size="small"
                        value={record.asset_domain}
                        className="w-full"
                        options={ASSET_DOMAIN_OPTIONS}
                        onChange={(val) => updateItemField(key, 'asset_domain', val)}
                    />
                );
            },
        },
        {
            title: 'Nhóm trong biên bản',
            width: 170,
            render: (_: unknown, record: InventoryItemDTO) => {
                const key = record.temp_id || record.id || '';
                return (
                    <Input
                        size="small"
                        value={record.group_name || ''}
                        placeholder="VD: CÔNG CỤ, DỤNG CỤ"
                        onChange={(e) => updateItemField(key, 'group_name', e.target.value)}
                    />
                );
            },
        },
        {
            title: 'Tên TSCĐ (Gốc của khoa)',
            width: 220,
            render: (_: unknown, record: InventoryItemDTO) => {
                const key = record.temp_id || record.id || '';
                return (
                    <Input
                        size="small"
                        value={record.ten_tscd}
                        placeholder="Tên thiết bị / tài sản"
                        onChange={(e) => updateItemField(key, 'ten_tscd', e.target.value)}
                    />
                );
            },
        },
        {
            title: 'Danh mục chuẩn (Gom nhóm)',
            width: 220,
            render: (_: unknown, record: InventoryItemDTO) => {
                const key = record.temp_id || record.id || '';
                return (
                    <Space.Compact className="w-full">
                        <Select
                            size="small"
                            allowClear
                            showSearch
                            optionFilterProp="label"
                            placeholder="Chọn danh mục chuẩn"
                            value={record.catalog_id || undefined}
                            className="w-full"
                            options={catalogs.map((c) => ({ value: c.id, label: c.standard_name }))}
                            onChange={(val) => updateItemField(key, 'catalog_id', val || null)}
                        />
                        <Tooltip title="Tạo nhanh danh mục chuẩn mới">
                            <Button
                                size="small"
                                icon={<PlusOutlined />}
                                onClick={() => {
                                    setQuickCatTargetRowKey(key);
                                    setQuickCatName(record.ten_tscd || '');
                                    setQuickCatDomain(record.asset_domain || 'CNTT');
                                    setQuickCatModalOpen(true);
                                }}
                            />
                        </Tooltip>
                    </Space.Compact>
                );
            },
        },
        {
            title: 'Model',
            width: 120,
            render: (_: unknown, record: InventoryItemDTO) => {
                const key = record.temp_id || record.id || '';
                return (
                    <Input
                        size="small"
                        value={record.model || ''}
                        onChange={(e) => updateItemField(key, 'model', e.target.value)}
                    />
                );
            },
        },
        {
            title: 'SN / Serial',
            width: 120,
            render: (_: unknown, record: InventoryItemDTO) => {
                const key = record.temp_id || record.id || '';
                return (
                    <Input
                        size="small"
                        value={record.serial_number || ''}
                        onChange={(e) => updateItemField(key, 'serial_number', e.target.value)}
                    />
                );
            },
        },
        {
            title: 'Hãng - Năm SX',
            width: 130,
            render: (_: unknown, record: InventoryItemDTO) => {
                const key = record.temp_id || record.id || '';
                return (
                    <Input
                        size="small"
                        value={record.hang_nam_sx || ''}
                        onChange={(e) => updateItemField(key, 'hang_nam_sx', e.target.value)}
                    />
                );
            },
        },
        {
            title: 'Nơi sử dụng',
            width: 130,
            render: (_: unknown, record: InventoryItemDTO) => {
                const key = record.temp_id || record.id || '';
                return (
                    <Input
                        size="small"
                        value={record.noi_su_dung || ''}
                        onChange={(e) => updateItemField(key, 'noi_su_dung', e.target.value)}
                    />
                );
            },
        },
        {
            title: 'Kế toán: SL',
            width: 90,
            render: (_: unknown, record: InventoryItemDTO) => {
                const key = record.temp_id || record.id || '';
                return (
                    <InputNumber
                        size="small"
                        className="w-full"
                        min={0}
                        value={record.kt_so_luong}
                        onChange={(v) => updateItemField(key, 'kt_so_luong', v ?? 0)}
                    />
                );
            },
        },
        {
            title: 'Kế toán: Nguyên giá',
            width: 130,
            render: (_: unknown, record: InventoryItemDTO) => {
                const key = record.temp_id || record.id || '';
                return (
                    <InputNumber
                        size="small"
                        className="w-full"
                        min={0}
                        formatter={(val) => `${val}`.replace(/\B(?=(\d{3})+(?!\d))/g, ',')}
                        value={record.kt_nguyen_gia}
                        onChange={(v) => updateItemField(key, 'kt_nguyen_gia', v ?? 0)}
                    />
                );
            },
        },
        {
            title: 'Kiểm kê: SL',
            width: 95,
            render: (_: unknown, record: InventoryItemDTO) => {
                const key = record.temp_id || record.id || '';
                return (
                    <InputNumber
                        size="small"
                        className="w-full"
                        min={0}
                        value={record.kk_so_luong}
                        onChange={(v) => updateItemField(key, 'kk_so_luong', v ?? 0)}
                    />
                );
            },
        },
        {
            title: 'Kiểm kê: Nguyên giá',
            width: 130,
            render: (_: unknown, record: InventoryItemDTO) => {
                const key = record.temp_id || record.id || '';
                return (
                    <InputNumber
                        size="small"
                        className="w-full"
                        min={0}
                        formatter={(val) => `${val}`.replace(/\B(?=(\d{3})+(?!\d))/g, ',')}
                        value={record.kk_nguyen_gia}
                        onChange={(v) => updateItemField(key, 'kk_nguyen_gia', v ?? 0)}
                    />
                );
            },
        },
        {
            title: 'Kiểm kê: GTCL',
            width: 120,
            render: (_: unknown, record: InventoryItemDTO) => {
                const key = record.temp_id || record.id || '';
                return (
                    <InputNumber
                        size="small"
                        className="w-full"
                        min={0}
                        formatter={(val) => `${val}`.replace(/\B(?=(\d{3})+(?!\d))/g, ',')}
                        value={record.kk_gia_tri_con_lai}
                        onChange={(v) => updateItemField(key, 'kk_gia_tri_con_lai', v ?? 0)}
                    />
                );
            },
        },
        {
            title: 'Chênh lệch SL',
            width: 100,
            align: 'center' as const,
            render: (_: unknown, record: InventoryItemDTO) => {
                const diff = record.cl_so_luong || 0;
                return <Tag color={diff === 0 ? 'default' : diff > 0 ? 'green' : 'red'}>{diff}</Tag>;
            },
        },
        {
            title: 'Ghi chú',
            width: 150,
            render: (_: unknown, record: InventoryItemDTO) => {
                const key = record.temp_id || record.id || '';
                return (
                    <Input
                        size="small"
                        value={record.ghi_chu || ''}
                        onChange={(e) => updateItemField(key, 'ghi_chu', e.target.value)}
                    />
                );
            },
        },
        {
            title: 'QĐ giao TBYT',
            width: 130,
            render: (_: unknown, record: InventoryItemDTO) => {
                const key = record.temp_id || record.id || '';
                return (
                    <Input
                        size="small"
                        value={record.co_qd_giao_quan_ly || ''}
                        placeholder="Có / Chưa"
                        onChange={(e) => updateItemField(key, 'co_qd_giao_quan_ly', e.target.value)}
                    />
                );
            },
        },
        {
            title: 'Xóa',
            width: 60,
            fixed: 'right' as const,
            align: 'center' as const,
            render: (_: unknown, record: InventoryItemDTO) => {
                const key = record.temp_id || record.id || '';
                return (
                    <Popconfirm title="Xóa dòng này?" onConfirm={() => handleRemoveItem(key)}>
                        <Button type="text" danger size="small" icon={<DeleteOutlined />} />
                    </Popconfirm>
                );
            },
        },
    ];

    return (
        <div className="space-y-4">
            <Card size="small" className="bg-slate-50 border-dashed border-blue-300">
                <Row gutter={16} align="middle">
                    <Col xs={24} md={16}>
                        <Dragger {...uploadProps} disabled={parsing} className="bg-white">
                            <p className="ant-upload-drag-icon">
                                <InboxOutlined className="text-blue-500" />
                            </p>
                            <p className="ant-upload-drag-text font-medium">
                                Kéo thả hoặc nhấn chọn file Excel Biên bản kiểm kê (.xlsx)
                            </p>
                            <p className="ant-upload-hint">
                                Hỗ trợ đúng mẫu kiểm kê tài sản 2026 — tự động nhận diện khoa và danh sách tài sản
                            </p>
                        </Dragger>
                    </Col>
                    <Col xs={24} md={8} className="flex flex-col gap-2 mt-3 md:mt-0">
                        <Button
                            block
                            size="large"
                            icon={<PlusOutlined />}
                            onClick={handleInitEmptyForm}
                        >
                            Tạo Form nhập tay trực tiếp (không cần file)
                        </Button>
                        {fileName && (
                            <Alert
                                type="info"
                                showIcon
                                title={`Đang mở file: ${fileName}${parsedSheetName ? ` (Sheet: ${parsedSheetName})` : ''}`}
                                description={
                                    <div className="space-y-1.5">
                                        {departmentLabel && (
                                            <div>Bộ phận trong file: <strong>{departmentLabel}</strong></div>
                                        )}
                                        {detectedColumns.length > 0 && (
                                            <div>
                                                <Button
                                                    size="small"
                                                    type="link"
                                                    className="px-0"
                                                    onClick={() => {
                                                        setDraftSheet(parsedSheetName);
                                                        setDraftMapping(columnMapping);
                                                        setMappingModalOpen(true);
                                                    }}
                                                >
                                                    Kiểm tra / Sửa Map cột Excel ({Object.values(columnMapping).filter(Boolean).length} cột)
                                                </Button>
                                            </div>
                                        )}
                                    </div>
                                }
                            />
                        )}
                    </Col>
                </Row>
            </Card>

            {draftRestored && (
                <Alert
                    type="success"
                    showIcon
                    closable
                    title={`Đã tự động khôi phục bản nháp lưu tạm trên máy (${lastSavedLocalAt || ''})`}
                    description={`Đã kiểm tra ${checkedKeys.length}/${items.length} dòng. Anh/chị có thể tiếp tục kiểm tra hoặc xóa nháp để upload file mới.`}
                />
            )}

            {warnings.length > 0 && (
                <Alert
                    type="warning"
                    showIcon
                    title="Lưu ý khi đọc file Excel"
                    description={
                        <ul className="list-disc pl-4 mb-0">
                            {warnings.map((w, i) => (
                                <li key={i}>{w}</li>
                            ))}
                        </ul>
                    }
                />
            )}

            {(items.length > 0 || sourceType === 'MANUAL') && (
                <>
                    {/* Phần 1 gọn 1 hàng: Chọn Khoa, Năm & Chọn Đoàn kiểm kê năm đó */}
                    <Card
                        size="small"
                        title={
                            <Space>
                                <TeamOutlined className="text-blue-600" />
                                <span>Phần 1: Thông tin Khoa/Phòng & Đoàn kiểm kê năm {year}</span>
                            </Space>
                        }
                        extra={
                            <Button size="small" onClick={() => setMembersModalOpen(true)}>
                                Xem / sửa thành viên ({members.length})
                            </Button>
                        }
                    >
                        <Form layout="vertical">
                            <Row gutter={12}>
                                <Col xs={24} md={6}>
                                    <Form.Item label="Khoa / Phòng lưu trữ (Bắt buộc)" required className="mb-1">
                                        <Select
                                            showSearch
                                            optionFilterProp="label"
                                            disabled={!isAdmin && !!maKhoa}
                                            value={maKhoa || undefined}
                                            placeholder="Chọn Khoa / Phòng"
                                            options={departments.map((d) => ({
                                                value: d.ma_khoa,
                                                label: `${d.ten_khoa} (${d.ma_khoa})`,
                                            }))}
                                            onChange={setMaKhoa}
                                        />
                                    </Form.Item>
                                </Col>
                                <Col xs={12} md={3}>
                                    <Form.Item label="Năm kiểm kê" required className="mb-1">
                                        <InputNumber
                                            className="w-full"
                                            min={2020}
                                            max={2099}
                                            value={year}
                                            onChange={(v) => setYear(v || selectedYear)}
                                        />
                                    </Form.Item>
                                </Col>
                                <Col xs={12} md={5}>
                                    <Form.Item label={`Chọn Đoàn kiểm kê (${year})`} className="mb-1">
                                        <Select
                                            allowClear
                                            showSearch
                                            optionFilterProp="label"
                                            placeholder={
                                                teams.length > 0
                                                    ? `Chọn Đoàn kiểm kê...`
                                                    : 'Chưa khai báo đoàn kiểm kê nào'
                                            }
                                            value={teamId}
                                            options={teamSelectOptions}
                                            onChange={(val) => applyTeamTemplate(val)}
                                        />
                                    </Form.Item>
                                </Col>
                                <Col xs={24} md={5}>
                                    <Form.Item label="Tên đợt / biên bản" className="mb-1">
                                        <Input value={batchName} onChange={(e) => setBatchName(e.target.value)} />
                                    </Form.Item>
                                </Col>
                                <Col xs={24} md={5}>
                                    <Form.Item label="Thời điểm kiểm kê" className="mb-1">
                                        <Input
                                            value={inventoryTime}
                                            onChange={(e) => setInventoryTime(e.target.value)}
                                            placeholder="08h00 ngày 04/12/2026"
                                        />
                                    </Form.Item>
                                </Col>
                            </Row>
                        </Form>
                    </Card>

                    {/* Phần 2: Bảng List Form (hỗ trợ Toàn màn hình & Auto-save Local) */}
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
                            styles={isFullscreen ? { body: { flex: 1, overflow: 'hidden', display: 'flex', flexDirection: 'column' } } : undefined}
                            title={
                                <Space wrap>
                                    <span>Phần 2: Danh sách Tài sản Kiểm kê ({items.length} dòng)</span>
                                    <Tag color="blue">
                                        Tổng SL:{' '}
                                        {items
                                            .reduce((acc, it) => acc + (Number(it.kk_so_luong) || 0), 0)
                                            .toLocaleString('vi-VN')}
                                    </Tag>
                                    <Tag icon={<CheckCircleOutlined />} color="success">
                                        Đã kiểm tra: {checkedKeys.length}/{items.length}
                                    </Tag>
                                    {lastSavedLocalAt && (
                                        <Text type="secondary" className="text-xs">
                                            (Lưu tạm local: {lastSavedLocalAt})
                                        </Text>
                                    )}
                                </Space>
                            }
                            extra={
                                <Space wrap>
                                    <Select
                                        size={isFullscreen ? 'middle' : 'small'}
                                        value={checkFilter}
                                        className="w-40"
                                        options={[
                                            { value: 'ALL', label: 'Tất cả trạng thái' },
                                            { value: 'UNCHECKED', label: 'Chưa kiểm tra' },
                                            { value: 'CHECKED', label: 'Đã kiểm tra' },
                                        ]}
                                        onChange={(v) => setCheckFilter(v)}
                                    />
                                    <Select
                                        size={isFullscreen ? 'middle' : 'small'}
                                        value={domainFilter}
                                        className="w-48"
                                        options={[
                                            { value: 'ALL', label: 'Tất cả nhóm tài sản' },
                                            ...ASSET_DOMAIN_OPTIONS,
                                        ]}
                                        onChange={setDomainFilter}
                                    />
                                    <Button icon={<PlusOutlined />} onClick={handleAddItem}>
                                        Thêm dòng
                                    </Button>
                                    <Popconfirm
                                        title="Xóa bản nháp lưu tạm trên máy và làm trắng bảng?"
                                        onConfirm={() => clearLocalDraft(false)}
                                    >
                                        <Button icon={<ClearOutlined />} danger>
                                            Xóa nháp local
                                        </Button>
                                    </Popconfirm>
                                    <Button
                                        icon={isFullscreen ? <FullscreenExitOutlined /> : <FullscreenOutlined />}
                                        onClick={() => setIsFullscreen((prev) => !prev)}
                                    >
                                        {isFullscreen ? 'Thu gọn (Esc)' : 'Toàn màn hình'}
                                    </Button>
                                    <Button
                                        type="primary"
                                        icon={<SaveOutlined />}
                                        loading={saving}
                                        onClick={() => handleSaveToDb(false)}
                                        className="bg-blue-600"
                                    >
                                        Lưu Biên bản vào DB
                                    </Button>
                                </Space>
                            }
                        >
                            <Table
                                size="small"
                                bordered
                                rowKey={(rec) => rec.temp_id || rec.id || String(rec.row_order)}
                                rowClassName={(rec) => {
                                    const key = rec.temp_id || rec.id || '';
                                    return checkedKeys.includes(key) ? 'bg-emerald-50' : '';
                                }}
                                dataSource={filteredItems}
                                columns={itemColumns}
                                scroll={{
                                    x: 2200,
                                    y: isFullscreen ? 'calc(100vh - 210px)' : 520,
                                }}
                                pagination={{ pageSize: isFullscreen ? 100 : 50, showSizeChanger: true }}
                            />
                        </Card>
                    </div>
                </>
            )}

            {/* Modal xem/sửa thành viên đoàn (chỉ mở khi cần) */}
            <Modal
                title={`Thành viên ${teamName || 'Đoàn kiểm kê'} (${members.length} thành viên)`}
                open={membersModalOpen}
                width={960}
                onCancel={() => setMembersModalOpen(false)}
                footer={[
                    <Button
                        key="add"
                        icon={<UserAddOutlined />}
                        onClick={() =>
                            setMembers((prev) => [
                                ...prev,
                                {
                                    title_prefix: 'Ông',
                                    full_name: '',
                                    position: '',
                                    department_name: '',
                                    role_in_team: prev.length === 0 ? 'Trưởng Đoàn' : 'Ủy viên',
                                    member_order: prev.length,
                                },
                            ])
                        }
                    >
                        Thêm thành viên
                    </Button>,
                    <Button key="ok" type="primary" onClick={() => setMembersModalOpen(false)} className="bg-blue-600">
                        Xong
                    </Button>,
                ]}
            >
                <div className="mb-3 flex items-center gap-2">
                    <Text strong>Tên Đoàn:</Text>
                    <Input
                        className="w-60"
                        value={teamName}
                        onChange={(e) => setTeamName(e.target.value)}
                        placeholder="VD: Đoàn 2"
                    />
                    <Select
                        allowClear
                        placeholder="Hoặc chọn nhanh từ Đoàn đã khai báo..."
                        value={teamId}
                        className="w-72"
                        options={teamsInYear.map((t) => ({
                            value: t.id,
                            label: `${t.team_name}${t.decision_number ? ` (QĐ: ${t.decision_number})` : ''} (${t.members?.length || 0} TV)`,
                        }))}
                        onChange={(val) => applyTeamTemplate(val)}
                    />
                </div>
                <Table
                    size="small"
                    pagination={false}
                    rowKey="_rowKey"
                    dataSource={members.map((m, idx) => ({ ...m, _rowKey: `mem_${idx}` }))}
                    columns={[
                        {
                            title: 'Chọn nhanh từ Nhân sự',
                            width: 210,
                            render: (_: unknown, rec: TeamMemberDTO, idx: number) => (
                                <Select
                                    size="small"
                                    showSearch
                                    allowClear
                                    optionFilterProp="label"
                                    placeholder="Chọn nhân viên..."
                                    value={rec.staff_id || undefined}
                                    className="w-full"
                                    options={staffList.map((s) => ({
                                        value: s.id,
                                        label: `${s.ho_ten} (${s.ten_khoa})`,
                                    }))}
                                    onChange={(val) => {
                                        const st = staffList.find((s) => s.id === val);
                                        setMembers((prev) =>
                                            prev.map((m, i) =>
                                                i === idx
                                                    ? {
                                                          ...m,
                                                          staff_id: val || null,
                                                          full_name: st ? st.ho_ten : m.full_name,
                                                          position: st?.chuc_vu || m.position,
                                                          department_name: st?.ten_khoa || m.department_name,
                                                      }
                                                    : m
                                            )
                                        );
                                    }}
                                />
                            ),
                        },
                        {
                            title: 'Ông/Bà',
                            width: 85,
                            render: (_: unknown, rec: TeamMemberDTO, idx: number) => (
                                <Select
                                    size="small"
                                    value={rec.title_prefix}
                                    className="w-full"
                                    options={[
                                        { value: 'Ông', label: 'Ông' },
                                        { value: 'Bà', label: 'Bà' },
                                    ]}
                                    onChange={(val) =>
                                        setMembers((prev) =>
                                            prev.map((m, i) => (i === idx ? { ...m, title_prefix: val } : m))
                                        )
                                    }
                                />
                            ),
                        },
                        {
                            title: 'Họ và tên',
                            width: 170,
                            render: (_: unknown, rec: TeamMemberDTO, idx: number) => (
                                <Input
                                    size="small"
                                    value={rec.full_name}
                                    placeholder="Nhập họ tên..."
                                    onChange={(e) =>
                                        setMembers((prev) =>
                                            prev.map((m, i) => (i === idx ? { ...m, full_name: e.target.value } : m))
                                        )
                                    }
                                />
                            ),
                        },
                        {
                            title: 'Chức vụ',
                            width: 150,
                            render: (_: unknown, rec: TeamMemberDTO, idx: number) => (
                                <Input
                                    size="small"
                                    value={rec.position || ''}
                                    onChange={(e) =>
                                        setMembers((prev) =>
                                            prev.map((m, i) => (i === idx ? { ...m, position: e.target.value } : m))
                                        )
                                    }
                                />
                            ),
                        },
                        {
                            title: 'Đại diện đơn vị',
                            width: 170,
                            render: (_: unknown, rec: TeamMemberDTO, idx: number) => (
                                <Input
                                    size="small"
                                    value={rec.department_name || ''}
                                    onChange={(e) =>
                                        setMembers((prev) =>
                                            prev.map((m, i) => (i === idx ? { ...m, department_name: e.target.value } : m))
                                        )
                                    }
                                />
                            ),
                        },
                        {
                            title: 'Vai trò',
                            width: 120,
                            render: (_: unknown, rec: TeamMemberDTO, idx: number) => (
                                <Select
                                    size="small"
                                    value={rec.role_in_team}
                                    className="w-full"
                                    options={[
                                        { value: 'Trưởng Đoàn', label: 'Trưởng Đoàn' },
                                        { value: 'Thư ký', label: 'Thư ký' },
                                        { value: 'Ủy viên', label: 'Ủy viên' },
                                    ]}
                                    onChange={(val) =>
                                        setMembers((prev) =>
                                            prev.map((m, i) => (i === idx ? { ...m, role_in_team: val } : m))
                                        )
                                    }
                                />
                            ),
                        },
                        {
                            title: '',
                            width: 45,
                            render: (_: unknown, __: unknown, idx: number) => (
                                <Button
                                    type="text"
                                    danger
                                    size="small"
                                    icon={<DeleteOutlined />}
                                    onClick={() => setMembers((prev) => prev.filter((_, i) => i !== idx))}
                                />
                            ),
                        },
                    ]}
                />
            </Modal>

            <Modal
                title="Tạo nhanh Danh mục tài sản chuẩn"
                open={quickCatModalOpen}
                onCancel={() => setQuickCatModalOpen(false)}
                onOk={handleCreateQuickCatalog}
                okText="Tạo và gán"
                cancelText="Hủy"
            >
                <Form layout="vertical">
                    <Form.Item label="Tên danh mục chuẩn duy nhất" required>
                        <Input
                            value={quickCatName}
                            onChange={(e) => setQuickCatName(e.target.value)}
                            placeholder="VD: Máy tính để bàn HP"
                        />
                    </Form.Item>
                    <Form.Item label="Phân loại" required>
                        <Select
                            value={quickCatDomain}
                            options={ASSET_DOMAIN_OPTIONS}
                            onChange={(val) => setQuickCatDomain(val)}
                        />
                    </Form.Item>
                    <Text type="secondary">
                        Danh mục này sẽ dùng chung cho cả 42 khoa phòng khi chuẩn hóa và đồng bộ sang Quản lý thiết bị.
                    </Text>
                </Form>
            </Modal>

            <Modal
                title="Kiểm tra & Tùy chỉnh Map cột file Excel kiểm kê"
                open={mappingModalOpen}
                width={760}
                onCancel={() => setMappingModalOpen(false)}
                onOk={async () => {
                    if (!lastUploadedFile) {
                        message.warning('Vui lòng chọn lại file Excel trước khi áp dụng Map cột');
                        return;
                    }
                    setMappingModalOpen(false);
                    await handleUploadFile(lastUploadedFile, {
                        sheetName: draftSheet || undefined,
                        columnOverrides: draftMapping,
                    });
                }}
                okText="Áp dụng & Đọc lại file"
                cancelText="Đóng"
            >
                <div className="space-y-3">
                    {availableSheets.length > 0 && (
                        <div className="flex items-center gap-3">
                            <Text strong className="w-36">Sheet dữ liệu:</Text>
                            <Select
                                className="flex-1"
                                value={draftSheet || undefined}
                                onChange={(val) => setDraftSheet(val)}
                                options={availableSheets.map((s) => ({ value: s, label: s }))}
                            />
                        </div>
                    )}
                    <Table< { field: InventoryMappableField; label: string; required?: boolean } >
                        size="small"
                        bordered
                        pagination={false}
                        rowKey="field"
                        dataSource={[
                            { field: 'stt', label: 'STT', required: true },
                            { field: 'ten_tscd', label: 'Tên TSCĐ / Thiết bị / CCDC', required: true },
                            { field: 'model', label: 'Model / Ký hiệu' },
                            { field: 'serial_number', label: 'SN / Số Serial' },
                            { field: 'hang_nam_sx', label: 'Hãng SX - Năm SX' },
                            { field: 'noi_su_dung', label: 'Nơi sử dụng / Phòng đặt' },
                            { field: 'kt_so_luong', label: 'Theo sổ Kế toán — Số lượng' },
                            { field: 'kt_nguyen_gia', label: 'Theo sổ Kế toán — Nguyên giá' },
                            { field: 'kt_gia_tri_con_lai', label: 'Theo sổ Kế toán — Giá trị còn lại' },
                            { field: 'kk_so_luong', label: 'Theo sổ Kiểm kê — Số lượng' },
                            { field: 'kk_nguyen_gia', label: 'Theo sổ Kiểm kê — Nguyên giá' },
                            { field: 'kk_gia_tri_con_lai', label: 'Theo sổ Kiểm kê — Giá trị còn lại' },
                            { field: 'ghi_chu', label: 'Ghi chú' },
                            { field: 'co_qd_giao_quan_ly', label: 'Đã có QĐ giao quản lý hay chưa' },
                        ]}
                        columns={[
                            {
                                title: 'Trường dữ liệu hệ thống',
                                dataIndex: 'label',
                                render: (txt: string, r) => (
                                    <span>
                                        {txt} {r.required && <Tag color="red">Bắt buộc</Tag>}
                                    </span>
                                ),
                            },
                            {
                                title: 'Cột tương ứng trong file Excel',
                                width: 380,
                                render: (_, r) => (
                                    <Select
                                        allowClear
                                        size="small"
                                        className="w-full"
                                        placeholder="Không lấy cột này"
                                        value={draftMapping[r.field]}
                                        onChange={(val) =>
                                            setDraftMapping((prev) => ({
                                                ...prev,
                                                [r.field]: val,
                                            }))
                                        }
                                        options={detectedColumns.map((col) => ({
                                            value: col.colIndex,
                                            label: `Cột ${col.colLetter}: ${col.headerLabel}${col.sampleValues.length > 0 ? ` (VD: ${col.sampleValues[0]})` : ''}`,
                                        }))}
                                    />
                                ),
                            },
                        ]}
                    />
                </div>
            </Modal>
        </div>
    );
}
