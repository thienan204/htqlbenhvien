'use client';

import React, { useEffect, useMemo, useState } from 'react';
import {
    Alert,
    App,
    Badge,
    Button,
    Card,
    Checkbox,
    Col,
    Divider,
    Empty,
    Input,
    Row,
    Select,
    Space,
    Statistic,
    Switch,
    Table,
    Tabs,
    Tag,
    Tooltip,
    Typography,
    Upload,
} from 'antd';
import type { ColumnsType } from 'antd/es/table';
import type { UploadProps } from 'antd';
import {
    AlertOutlined,
    ApartmentOutlined,
    CheckCircleOutlined,
    DeleteOutlined,
    DownloadOutlined,
    EditOutlined,
    FileExcelOutlined,
    FilterOutlined,
    IdcardOutlined,
    InboxOutlined,
    LinkOutlined,
    MergeCellsOutlined,
    ReloadOutlined,
    SaveOutlined,
    SearchOutlined,
    SettingOutlined,
    SlidersOutlined,
    SwapOutlined,
    TeamOutlined,
    UserOutlined,
} from '@ant-design/icons';
import type {
    BatchSplitColumnDef,
    BatchSplitMode,
    ClinicalCountSource,
    ColumnConditionRule,
    DepartmentGroupConfig,
    ExamineeMatchField,
    ExamineeMatchStatus,
    ExportColumnOption,
    ExportMultiRowMode,
    ManualPatientOverride,
    MappingSourceKind,
    OutsideUnitPatientRow,
    ParsedContractPackage,
    ParsedExamineeDataset,
    ParsedHisDataset,
    PatientReconcileRow,
    PatientReconcileStatus,
    PriceMismatchItem,
    RawHisRow,
    ReconcileOptions,
    SavedOrganizationPackage,
    ServiceSummaryRow,
    SourceColumnMapping,
    UnitHisRowFlag,
} from '../_types';
import {
    buildHisPreFilterSnapshot,
    inspectWorkbookForMapping,
    parseContractPackageWithMapping,
    parseExamineeListWithMapping,
    parseRawHisWorkbooksWithMapping,
    type HisPreFilterSnapshot,
} from '../_utils/excelParser';
import {
    buildPackageFromHisDataset,
    DEFAULT_DEPT_GROUP_CONFIG,
    getPackageMappingKey,
    runKskReconciliation,
} from '../_utils/reconcileEngine';
import {
    exportBatchReconcileToZip,
    exportReconcileToExcel,
} from '../_utils/excelExporter';
import {
    applyColumnConditionRules,
    splitDatasetsIntoBatchGroups,
} from '../_utils/columnFilter';
import { numberToVietnameseCurrencyText } from '../_utils/numberToVietnameseText';
import ColumnMappingModal, { type AppliedMappingConfig } from './ColumnMappingModal';
import ColumnSelectorModal from './ColumnSelectorModal';
import ColumnFilterExportCard from './ColumnFilterExportCard';
import CodeMappingModal from './CodeMappingModal';
import GroupRuleConfigModal from './GroupRuleConfigModal';
import HisPreFilterModal from './HisPreFilterModal';
import PatientDetailModal from './PatientDetailModal';
import PatientQuickFixModal, { type QuickFixTarget } from './PatientQuickFixModal';

const { Title, Text } = Typography;
const { Dragger } = Upload;

const STORAGE_KEY_MAPPINGS = 'ksk_reconcile_code_mappings_v1';
const STORAGE_KEY_EXPORT_COLS = 'ksk_reconcile_export_cols_v2';
const STORAGE_KEY_SAVED_COL_MAPS = 'ksk_reconcile_col_maps_v1';
const STORAGE_KEY_DEPT_RULES = 'ksk_reconcile_dept_rules_v1';
const STORAGE_KEY_SAVED_ORGS = 'ksk_reconcile_saved_orgs_v1';

const FILE_WARN_BYTES = 10 * 1024 * 1024;
const FILE_CONFIRM_BYTES = 40 * 1024 * 1024;
const TOTAL_UPLOAD_WARN_BYTES = 20 * 1024 * 1024;
const HIS_ROW_COUNT_WARN = 30000;
const LOCAL_STORAGE_ESTIMATED_LIMIT_BYTES = 5 * 1024 * 1024;

function formatBytesLabel(bytes: number): string {
    if (bytes >= 1024 * 1024) {
        return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
    }
    return `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

function getKskLocalStorageBytes(): number {
    if (typeof window === 'undefined') return 0;
    try {
        let totalBytes = 0;
        for (let i = 0; i < window.localStorage.length; i += 1) {
            const key = window.localStorage.key(i);
            if (!key || !key.startsWith('ksk_reconcile_')) continue;
            const value = window.localStorage.getItem(key) || '';
            totalBytes += (key.length + value.length) * 2;
        }
        return totalBytes;
    } catch {
        return 0;
    }
}

const DEFAULT_SYSTEM_EXPORT_COLUMNS: ExportColumnOption[] = [
    { key: 'maBenhNhan', label: 'Mã bệnh nhân', source: 'SYSTEM', enabled: true },
    { key: 'maBenhAn', label: 'Mã bệnh án', source: 'SYSTEM', enabled: true },
    { key: 'hoTen', label: 'Họ tên', source: 'SYSTEM', enabled: true },
    { key: 'ngaySinh', label: 'Ngày sinh', source: 'SYSTEM', enabled: true },
    { key: 'gioiTinh', label: 'Giới tính', source: 'SYSTEM', enabled: true },
    { key: 'trangThaiDsKham', label: 'Đối chiếu DS Khám', source: 'SYSTEM', enabled: true },
    { key: 'trangThai', label: 'Trạng thái dịch vụ', source: 'SYSTEM', enabled: true },
    { key: 'soDvHoanThanh', label: 'Số DV đã làm / Định mức', source: 'SYSTEM', enabled: true },
    { key: 'dvThieu', label: 'Dịch vụ thiếu / Chưa thực hiện', source: 'SYSTEM', enabled: true },
    { key: 'dvPhatSinh', label: 'Dịch vụ phát sinh ngoài gói', source: 'SYSTEM', enabled: true },
    { key: 'dvSaiGioiTinh', label: 'Dịch vụ sai giới tính', source: 'SYSTEM', enabled: false },
    { key: 'tongTienTrongGoi', label: 'Tổng tiền trong gói', source: 'SYSTEM', enabled: true },
    { key: 'tongTienNgoaiGoi', label: 'Tổng tiền ngoài gói', source: 'SYSTEM', enabled: true },
];

const DEFAULT_EXAMINEE_ENABLED_KEYS = new Set(['NOILAMVIEC', 'CCCD', 'DOTKHAM']);

const currencyFormatter = new Intl.NumberFormat('vi-VN');

interface StoredSourceFile {
    uid: string;
    name: string;
    fileSize: number;
    buffer: ArrayBuffer;
    sheetName: string;
    headerRowNumber: number;
    dataStartRowNumber: number;
    mapping: SourceColumnMapping;
    needsManualMap: boolean;
    preFilterRules?: ColumnConditionRule[];
}

interface ActiveHisPreFilterDialog {
    uid: string;
    fileName: string;
    snapshot: HisPreFilterSnapshot;
    initialRules: ColumnConditionRule[];
    isPendingNewUpload: boolean;
}

interface ActiveMappingDialog {
    kind: MappingSourceKind;
    uid: string;
    name: string;
    buffer: ArrayBuffer;
    sheetName: string;
    headerRowNumber: number;
    dataStartRowNumber: number;
    mapping: SourceColumnMapping;
}

type SavedLabelMapsByKind = Partial<Record<MappingSourceKind, Record<string, string>>>;

export default function DoiChieuKskWorkspace() {
    const { message, modal } = App.useApp();
    const [kskStorageBytes, setKskStorageBytes] = useState<number>(0);

    // 1. Package & Organization state
    const [organizationName, setOrganizationName] = useState<string>('');
    const [savedOrgs, setSavedOrgs] = useState<SavedOrganizationPackage[]>([]);
    const [selectedSavedOrgId, setSelectedSavedOrgId] = useState<string | undefined>(undefined);
    const [packageFile, setPackageFile] = useState<StoredSourceFile | null>(null);
    const [parsedPackage, setParsedPackage] = useState<ParsedContractPackage | null>(null);

    // 2. Examinee List state (Optional)
    const [examineeFile, setExamineeFile] = useState<StoredSourceFile | null>(null);
    const [parsedExaminees, setParsedExaminees] = useState<ParsedExamineeDataset | null>(null);

    // 3. Raw HIS files state (supports 1..N files)
    const [rawFiles, setRawFiles] = useState<StoredSourceFile[]>([]);
    const [parsedDataset, setParsedDataset] = useState<ParsedHisDataset | null>(null);

    // Saved configurations
    const [savedLabelMaps, setSavedLabelMaps] = useState<SavedLabelMapsByKind>({});
    const [deptGroupConfig, setDeptGroupConfig] =
        useState<DepartmentGroupConfig>(DEFAULT_DEPT_GROUP_CONFIG);

    // Reconciliation options
    const [onlyCountDone, setOnlyCountDone] = useState<boolean>(true);
    const [groupPatientBy, setGroupPatientBy] = useState<'MA_BENH_NHAN' | 'MA_BENH_AN'>('MA_BENH_NHAN');
    const [examineeMatchFields, setExamineeMatchFields] = useState<ExamineeMatchField[]>([
        'HO_TEN',
        'NGAY_SINH',
        'GIOI_TINH',
    ]);
    const [clinicalCountSource, setClinicalCountSource] = useState<ClinicalCountSource>('AUTO');
    const [codeMappings, setCodeMappings] = useState<Record<string, string[]>>({});

    // Export customization state
    const [exportColumns, setExportColumns] = useState<ExportColumnOption[]>(DEFAULT_SYSTEM_EXPORT_COLUMNS);
    const [includeServiceSheet, setIncludeServiceSheet] = useState<boolean>(true);
    const [includePatientSheet, setIncludePatientSheet] = useState<boolean>(true);
    const [includeAlertSheet, setIncludeAlertSheet] = useState<boolean>(true);
    const [includeMatrixSheet, setIncludeMatrixSheet] = useState<boolean>(true);
    const [includeUnitHisSheet, setIncludeUnitHisSheet] = useState<boolean>(true);
    const [includeOutsideUnitSheet, setIncludeOutsideUnitSheet] = useState<boolean>(false);
    const [multiRowMode, setMultiRowMode] = useState<ExportMultiRowMode>('MERGE_PATIENT');

    // Modals & Filters
    const [mappingDialog, setMappingDialog] = useState<ActiveMappingDialog | null>(null);
    const [isColModalOpen, setIsColModalOpen] = useState<boolean>(false);
    const [isMappingModalOpen, setIsMappingModalOpen] = useState<boolean>(false);
    const [isGroupRuleOpen, setIsGroupRuleOpen] = useState<boolean>(false);
    const [selectedPatient, setSelectedPatient] = useState<PatientReconcileRow | null>(null);
    const [patientSearch, setPatientSearch] = useState<string>('');
    const [unitHisSearch, setUnitHisSearch] = useState<string>('');
    const [unitHisFlagFilter, setUnitHisFlagFilter] = useState<'ALL' | 'ISSUES' | UnitHisRowFlag>('ALL');
    const [outsideSearch, setOutsideSearch] = useState<string>('');
    const [patientStatusFilter, setPatientStatusFilter] = useState<'ALL' | PatientReconcileStatus>('ALL');
    const [examineeFilter, setExamineeFilter] = useState<'ALL' | ExamineeMatchStatus>('ALL');
    const [exporting, setExporting] = useState<boolean>(false);

    // Direct in-UI fixes before Excel export (no source file edits required)
    const [manualExamineeLinks, setManualExamineeLinks] = useState<Record<string, string>>({});
    const [manualMergeExamineeIds, setManualMergeExamineeIds] = useState<string[]>([]);
    const [manualPatientEdits, setManualPatientEdits] = useState<Record<string, ManualPatientOverride>>({});
    const [quickFixTarget, setQuickFixTarget] = useState<QuickFixTarget | null>(null);

    // Multi-column condition filter & batch split-by-column export
    const [columnFilterEnabled, setColumnFilterEnabled] = useState<boolean>(false);
    const [columnConditionRules, setColumnConditionRules] = useState<ColumnConditionRule[]>([]);
    const [batchSplitEnabled, setBatchSplitEnabled] = useState<boolean>(false);
    const [batchSplitColumns, setBatchSplitColumns] = useState<BatchSplitColumnDef[]>([]);
    const [batchSplitMode, setBatchSplitMode] = useState<BatchSplitMode>('EXACT_VALUES');
    const [batchSplitKeywordText, setBatchSplitKeywordText] = useState<string>('');
    const [includeUnmatchedGroup, setIncludeUnmatchedGroup] = useState<boolean>(false);
    const [useAutoPackageFromHis, setUseAutoPackageFromHis] = useState<boolean>(false);
    const [exportingBatch, setExportingBatch] = useState<boolean>(false);

    // Optional pre-filter right on HIS file upload
    const [promptPreFilterOnHisUpload, setPromptPreFilterOnHisUpload] = useState<boolean>(false);
    const [preFilterDialog, setPreFilterDialog] = useState<ActiveHisPreFilterDialog | null>(null);

    useEffect(() => {
        try {
            const savedMappings = localStorage.getItem(STORAGE_KEY_MAPPINGS);
            if (savedMappings) {
                const parsed = JSON.parse(savedMappings) as Record<string, string[]>;
                if (parsed && typeof parsed === 'object') setCodeMappings(parsed);
            }
            const savedCols = localStorage.getItem(STORAGE_KEY_EXPORT_COLS);
            if (savedCols) {
                const parsed = JSON.parse(savedCols) as ExportColumnOption[];
                if (Array.isArray(parsed) && parsed.length > 0) setExportColumns(parsed);
            }
            const savedColMaps = localStorage.getItem(STORAGE_KEY_SAVED_COL_MAPS);
            if (savedColMaps) {
                const parsed = JSON.parse(savedColMaps) as SavedLabelMapsByKind;
                if (parsed && typeof parsed === 'object') setSavedLabelMaps(parsed);
            }
            const savedDeptRules = localStorage.getItem(STORAGE_KEY_DEPT_RULES);
            if (savedDeptRules) {
                const parsed = JSON.parse(savedDeptRules) as DepartmentGroupConfig;
                if (parsed && typeof parsed === 'object') setDeptGroupConfig(parsed);
            }
            const savedOrgStr = localStorage.getItem(STORAGE_KEY_SAVED_ORGS);
            if (savedOrgStr) {
                const parsed = JSON.parse(savedOrgStr) as SavedOrganizationPackage[];
                if (Array.isArray(parsed)) setSavedOrgs(parsed);
            }
        } catch {
            // Ignore malformed storage
        }
    }, []);

    const saveLabelMapForKind = (kind: MappingSourceKind, labelMapping: Record<string, string>) => {
        const next: SavedLabelMapsByKind = { ...savedLabelMaps, [kind]: labelMapping };
        setSavedLabelMaps(next);
        try {
            localStorage.setItem(STORAGE_KEY_SAVED_COL_MAPS, JSON.stringify(next));
        } catch {
            // Ignore storage quota errors
        }
    };

    const handleUpdateMappings = (next: Record<string, string[]>) => {
        setCodeMappings(next);
        try {
            localStorage.setItem(STORAGE_KEY_MAPPINGS, JSON.stringify(next));
        } catch {
            // Ignore storage quota errors
        }
    };

    const handleUpdateDeptConfig = (next: DepartmentGroupConfig) => {
        setDeptGroupConfig(next);
        try {
            localStorage.setItem(STORAGE_KEY_DEPT_RULES, JSON.stringify(next));
        } catch {
            // Ignore storage quota errors
        }
    };

    const handleResetDeptConfig = () => {
        handleUpdateDeptConfig(DEFAULT_DEPT_GROUP_CONFIG);
        message.success('Đã khôi phục quy tắc phân nhóm II / III mặc định.');
    };

    const handleUpdateExportColumns = (next: ExportColumnOption[]) => {
        setExportColumns(next);
        try {
            localStorage.setItem(STORAGE_KEY_EXPORT_COLS, JSON.stringify(next));
        } catch {
            // Ignore storage quota errors
        }
    };

    function mergeDynamicColumns(
        currentCols: ExportColumnOption[],
        hisCols: string[],
        examineeCols: string[]
    ): ExportColumnOption[] {
        const existingKeys = new Set(currentCols.map((c) => `${c.source}:${c.key}`));
        const extra: ExportColumnOption[] = [];

        for (const col of examineeCols) {
            if (!existingKeys.has(`EXAMINEE:${col}`)) {
                extra.push({
                    key: col,
                    label: col,
                    source: 'EXAMINEE',
                    enabled: DEFAULT_EXAMINEE_ENABLED_KEYS.has(col.toUpperCase()),
                });
            }
        }
        for (const col of hisCols) {
            if (!existingKeys.has(`HIS:${col}`)) {
                extra.push({
                    key: col,
                    label: col,
                    source: 'HIS',
                    enabled: false,
                });
            }
        }
        return [...currentCols, ...extra];
    }

    const handleResetExportColumns = () => {
        const merged = mergeDynamicColumns(
            DEFAULT_SYSTEM_EXPORT_COLUMNS,
            parsedDataset?.availableColumns || [],
            parsedExaminees?.availableColumns || []
        );
        handleUpdateExportColumns(merged);
        message.success('Đã khôi phục cấu hình cột đầu ra mặc định.');
    };

    const openMappingDialogForFile = (kind: MappingSourceKind, file: StoredSourceFile) => {
        setMappingDialog({
            kind,
            uid: file.uid,
            name: file.name,
            buffer: file.buffer,
            sheetName: file.sheetName,
            headerRowNumber: file.headerRowNumber,
            dataStartRowNumber: file.dataStartRowNumber,
            mapping: file.mapping,
        });
    };

    // Save / Load organization package in localStorage
    const handleSaveOrganizationPackage = () => {
        if (!parsedPackage) {
            message.warning('Cần nạp File Gói KSK trước khi lưu.');
            return;
        }
        const trimmedOrg = organizationName.trim();
        if (!trimmedOrg) {
            message.warning('Vui lòng nhập Tên cơ quan / đơn vị trước khi lưu.');
            return;
        }
        const existing = savedOrgs.find(
            (o) => o.organizationName.toLowerCase() === trimmedOrg.toLowerCase()
        );
        const entry: SavedOrganizationPackage = {
            id: existing?.id || `org-${Date.now()}`,
            organizationName: trimmedOrg,
            savedAt: new Date().toISOString(),
            packageData: parsedPackage,
            codeMappings,
        };
        const nextList = [entry, ...savedOrgs.filter((o) => o.id !== entry.id)];
        setSavedOrgs(nextList);
        setSelectedSavedOrgId(entry.id);
        try {
            localStorage.setItem(STORAGE_KEY_SAVED_ORGS, JSON.stringify(nextList));
            const usedBytes = getKskLocalStorageBytes();
            setKskStorageBytes(usedBytes);
            message.success(`Đã lưu gói khám của "${trimmedOrg}" vào trình duyệt.`);
            if (parsedPackage.rows.length > 500) {
                message.warning(
                    `Gói "${trimmedOrg}" có ${parsedPackage.rows.length} dòng (> 500 dòng). Lưu nhiều gói lớn có thể làm nhanh đầy bộ nhớ trình duyệt.`
                );
            } else if (usedBytes >= LOCAL_STORAGE_ESTIMATED_LIMIT_BYTES * 0.8) {
                message.warning(
                    `Bộ nhớ lưu trình duyệt đang ở mức cao (${formatBytesLabel(usedBytes)} / 5 MB). Nên xóa bớt các gói cũ không dùng.`
                );
            }
        } catch {
            message.error('Không thể lưu vào localStorage (đầy bộ nhớ ~5 MB). Vui lòng xóa bớt gói cũ.');
        }
    };

    const handleSelectSavedOrg = (orgId: string) => {
        const found = savedOrgs.find((o) => o.id === orgId);
        if (!found) return;
        setSelectedSavedOrgId(orgId);
        setOrganizationName(found.organizationName);
        setParsedPackage(found.packageData);
        setPackageFile(null);
        handleUpdateMappings(found.codeMappings || {});
        message.success(`Đã nạp gói đã lưu của "${found.organizationName}".`);
    };

    const handleDeleteSavedOrg = (orgId: string) => {
        const nextList = savedOrgs.filter((o) => o.id !== orgId);
        setSavedOrgs(nextList);
        if (selectedSavedOrgId === orgId) setSelectedSavedOrgId(undefined);
        try {
            localStorage.setItem(STORAGE_KEY_SAVED_ORGS, JSON.stringify(nextList));
            message.info('Đã xóa gói đã lưu.');
        } catch {
            // Ignore
        }
    };

    const confirmLargeFileIfNeeded = async (file: File): Promise<boolean> => {
        if (file.size >= FILE_CONFIRM_BYTES) {
            return new Promise((resolve) => {
                modal.confirm({
                    title: 'Cảnh báo file Excel dung lượng rất lớn',
                    content: `File "${file.name}" có dung lượng ${formatBytesLabel(file.size)} (≥ 40 MB). Trình duyệt xử lý hoàn toàn cục bộ trên RAM nên việc đọc file quá lớn có thể gây đơ tab tạm thời. Bạn có muốn tiếp tục không?`,
                    okText: 'Vẫn tiếp tục đọc',
                    cancelText: 'Hủy bỏ',
                    onOk: () => resolve(true),
                    onCancel: () => resolve(false),
                });
            });
        }
        if (file.size >= FILE_WARN_BYTES) {
            message.warning(
                `File "${file.name}" có dung lượng lớn (${formatBytesLabel(file.size)}). Quá trình đọc và đối chiếu có thể mất vài giây.`
            );
        }
        return true;
    };

    // Upload 1: Contract Package
    const handlePackageUpload: UploadProps['customRequest'] = async (info) => {
        const file = info.file as File;
        try {
            const allowed = await confirmLargeFileIfNeeded(file);
            if (!allowed) {
                info.onError?.(new Error('Đã hủy đọc file dung lượng lớn.'));
                return;
            }
            const buffer = await file.arrayBuffer();
            const inspected = inspectWorkbookForMapping(buffer, file.name, 'PACKAGE', {
                savedLabelMapping: savedLabelMaps.PACKAGE,
            });
            const stored: StoredSourceFile = {
                uid: `pkg-${Date.now()}`,
                name: file.name,
                fileSize: file.size,
                buffer,
                sheetName: inspected.selectedSheet,
                headerRowNumber: inspected.headerRowNumber,
                dataStartRowNumber: inspected.dataStartRowNumber,
                mapping: inspected.mapping,
                needsManualMap: inspected.missingRequiredKeys.length > 0,
            };

            if (stored.needsManualMap) {
                setPackageFile(stored);
                setParsedPackage(null);
                setSelectedSavedOrgId(undefined);
                openMappingDialogForFile('PACKAGE', stored);
                message.warning('File Gói KSK có tên cột khác chuẩn, vui lòng chọn/map cột để tiếp tục.');
                info.onSuccess?.('ok');
                return;
            }

            try {
                const parsed = parseContractPackageWithMapping(buffer, file.name, {
                    sheetName: stored.sheetName,
                    headerRowNumber: stored.headerRowNumber,
                    dataStartRowNumber: stored.dataStartRowNumber,
                    mapping: stored.mapping,
                });
                setPackageFile(stored);
                setParsedPackage(parsed);
                setSelectedSavedOrgId(undefined);
                message.success(`Đã đọc gói "${parsed.selectedSheet}" (${parsed.rows.length} dòng).`);
            } catch {
                const flagged = { ...stored, needsManualMap: true };
                setPackageFile(flagged);
                setParsedPackage(null);
                openMappingDialogForFile('PACKAGE', flagged);
                message.warning('Vui lòng chọn lại dòng tiêu đề / map cột cho File Gói KSK.');
            }
            info.onSuccess?.('ok');
        } catch (err) {
            const msg = err instanceof Error ? err.message : 'Không thể đọc file gói hợp đồng.';
            message.error(msg);
            info.onError?.(err instanceof Error ? err : new Error(msg));
        }
    };

    // Upload 2: Examinee List
    const handleExamineeUpload: UploadProps['customRequest'] = async (info) => {
        const file = info.file as File;
        try {
            const allowed = await confirmLargeFileIfNeeded(file);
            if (!allowed) {
                info.onError?.(new Error('Đã hủy đọc file dung lượng lớn.'));
                return;
            }
            const buffer = await file.arrayBuffer();
            const inspected = inspectWorkbookForMapping(buffer, file.name, 'EXAMINEE', {
                savedLabelMapping: savedLabelMaps.EXAMINEE,
            });
            const stored: StoredSourceFile = {
                uid: `ex-${Date.now()}`,
                name: file.name,
                fileSize: file.size,
                buffer,
                sheetName: inspected.selectedSheet,
                headerRowNumber: inspected.headerRowNumber,
                dataStartRowNumber: inspected.dataStartRowNumber,
                mapping: inspected.mapping,
                needsManualMap: inspected.missingRequiredKeys.length > 0,
            };

            if (stored.needsManualMap) {
                setExamineeFile(stored);
                setParsedExaminees(null);
                openMappingDialogForFile('EXAMINEE', stored);
                message.warning('File DS Khám có tên cột khác chuẩn, vui lòng chọn/map cột.');
                info.onSuccess?.('ok');
                return;
            }

            try {
                const parsed = parseExamineeListWithMapping(buffer, file.name, {
                    sheetName: stored.sheetName,
                    headerRowNumber: stored.headerRowNumber,
                    dataStartRowNumber: stored.dataStartRowNumber,
                    mapping: stored.mapping,
                });
                setExamineeFile(stored);
                setParsedExaminees(parsed);
                setExportColumns((prev) =>
                    mergeDynamicColumns(
                        prev,
                        parsedDataset?.availableColumns || [],
                        parsed.availableColumns
                    )
                );
                message.success(
                    `Đã đọc DS Khám "${parsed.selectedSheet}" (${parsed.rows.length} người).`
                );
            } catch (err) {
                const flagged = { ...stored, needsManualMap: true };
                setExamineeFile(flagged);
                setParsedExaminees(null);
                openMappingDialogForFile('EXAMINEE', flagged);
                message.warning(
                    err instanceof Error
                        ? `${err.message} Vui lòng kiểm tra lại Sheet hoặc Map cột.`
                        : 'Vui lòng chọn lại Sheet / Map cột cho DS Khám.'
                );
            }
            info.onSuccess?.('ok');
        } catch (err) {
            const msg = err instanceof Error ? err.message : 'Không thể đọc file danh sách khám.';
            message.error(msg);
            info.onError?.(err instanceof Error ? err : new Error(msg));
        }
    };

    const handleClearPackage = () => {
        setPackageFile(null);
        setParsedPackage(null);
        setSelectedSavedOrgId(undefined);
        message.info('Đã gỡ File Gói khám — hệ thống tự tổng hợp dịch vụ HIS vào Nhóm II, III.');
    };

    const handleClearExaminees = () => {
        setExamineeFile(null);
        setParsedExaminees(null);
        setExamineeFilter('ALL');
        message.info('Đã gỡ Danh sách Khám sức khỏe.');
    };

    const parseAllHisFiles = (filesList: StoredSourceFile[]) => {
        const readyFiles = filesList.filter((f) => !f.needsManualMap);
        if (readyFiles.length === 0) {
            setParsedDataset(null);
            return;
        }
        const parsed = parseRawHisWorkbooksWithMapping(
            readyFiles.map((f) => ({
                name: f.name,
                buffer: f.buffer,
                sheetName: f.sheetName,
                headerRowNumber: f.headerRowNumber,
                dataStartRowNumber: f.dataStartRowNumber,
                mapping: f.mapping,
                preFilterRules: f.preFilterRules,
            }))
        );
        setParsedDataset(parsed);
        setExportColumns((prev) =>
            mergeDynamicColumns(
                prev,
                parsed.availableColumns,
                parsedExaminees?.availableColumns || []
            )
        );
    };

    const openPreFilterDialogForFile = (
        file: StoredSourceFile,
        isPendingNewUpload: boolean
    ) => {
        const snapshot = buildHisPreFilterSnapshot(
            file.buffer,
            file.sheetName,
            file.headerRowNumber,
            file.dataStartRowNumber
        );
        setPreFilterDialog({
            uid: file.uid,
            fileName: file.name,
            snapshot,
            initialRules: file.preFilterRules || [],
            isPendingNewUpload,
        });
    };

    const handleApplyHisPreFilter = (rules: ColumnConditionRule[]) => {
        if (!preFilterDialog) return;
        const { uid, fileName } = preFilterDialog;
        const updatedFiles = rawFiles.map((f) =>
            f.uid === uid ? { ...f, preFilterRules: rules } : f
        );
        setRawFiles(updatedFiles);
        try {
            parseAllHisFiles(updatedFiles);
            message.success(
                rules.length > 0
                    ? `Đã lọc và nạp "${fileName}" theo ${rules.length} điều kiện.`
                    : `Đã nạp toàn bộ dữ liệu từ "${fileName}".`
            );
        } catch (err) {
            message.error(err instanceof Error ? err.message : 'Lỗi đọc file HIS sau khi lọc.');
        } finally {
            setPreFilterDialog(null);
        }
    };

    const handleLoadAllFromPreFilter = () => {
        if (!preFilterDialog) return;
        const { uid, fileName } = preFilterDialog;
        const updatedFiles = rawFiles.map((f) =>
            f.uid === uid ? { ...f, preFilterRules: undefined } : f
        );
        setRawFiles(updatedFiles);
        try {
            parseAllHisFiles(updatedFiles);
            message.success(`Đã nạp toàn bộ dữ liệu từ "${fileName}".`);
        } catch (err) {
            message.error(err instanceof Error ? err.message : 'Lỗi đọc file HIS.');
        } finally {
            setPreFilterDialog(null);
        }
    };

    const handleCancelHisPreFilter = () => {
        if (!preFilterDialog) return;
        const { uid, isPendingNewUpload } = preFilterDialog;
        if (isPendingNewUpload) {
            const remaining = rawFiles.filter((f) => f.uid !== uid);
            setRawFiles(remaining);
            if (remaining.length === 0) {
                setParsedDataset(null);
            } else {
                try {
                    parseAllHisFiles(remaining);
                } catch {
                    // Ignore
                }
            }
        }
        setPreFilterDialog(null);
    };

    // Upload 3: Raw HIS Files
    const handleRawFilesBeforeUpload: UploadProps['beforeUpload'] = async (file) => {
        try {
            const allowed = await confirmLargeFileIfNeeded(file);
            if (!allowed) return false;
            const buffer = await file.arrayBuffer();
            const inspected = inspectWorkbookForMapping(buffer, file.name, 'HIS', {
                savedLabelMapping: savedLabelMaps.HIS,
            });
            const newEntry: StoredSourceFile = {
                uid: file.uid || `${file.name}-${Date.now()}`,
                name: file.name,
                fileSize: file.size,
                buffer,
                sheetName: inspected.selectedSheet,
                headerRowNumber: inspected.headerRowNumber,
                dataStartRowNumber: inspected.dataStartRowNumber,
                mapping: inspected.mapping,
                needsManualMap: inspected.missingRequiredKeys.length > 0,
            };

            const nextFiles = [...rawFiles.filter((f) => f.name !== file.name), newEntry];
            setRawFiles(nextFiles);

            if (newEntry.needsManualMap) {
                openMappingDialogForFile('HIS', newEntry);
                message.warning(`File "${file.name}" cần chọn/map cột để đối chiếu.`);
                return false;
            }

            if (promptPreFilterOnHisUpload) {
                openPreFilterDialogForFile(newEntry, true);
                return false;
            }

            try {
                parseAllHisFiles(nextFiles);
                message.success(`Đã nạp "${file.name}" thành công.`);
            } catch {
                const flagged = nextFiles.map((f) =>
                    f.uid === newEntry.uid ? { ...f, needsManualMap: true } : f
                );
                setRawFiles(flagged);
                openMappingDialogForFile('HIS', { ...newEntry, needsManualMap: true });
                message.warning(`Vui lòng chọn lại dòng tiêu đề / map cột cho "${file.name}".`);
            }
        } catch (err) {
            message.error(err instanceof Error ? err.message : 'Lỗi đọc file dữ liệu thô.');
        }
        return false;
    };

    const handleRemoveRawFile = (uid: string) => {
        const nextFiles = rawFiles.filter((f) => f.uid !== uid);
        setRawFiles(nextFiles);
        if (nextFiles.length === 0) {
            setParsedDataset(null);
            return;
        }
        try {
            parseAllHisFiles(nextFiles);
        } catch (err) {
            message.error(err instanceof Error ? err.message : 'Lỗi cập nhật dữ liệu thô.');
        }
    };

    const handleApplyColumnMapping = (applied: AppliedMappingConfig) => {
        if (!mappingDialog) return;
        const { kind, uid } = mappingDialog;

        try {
            if (kind === 'PACKAGE' && packageFile) {
                const updated: StoredSourceFile = {
                    ...packageFile,
                    sheetName: applied.sheetName,
                    headerRowNumber: applied.headerRowNumber,
                    dataStartRowNumber: applied.dataStartRowNumber,
                    mapping: applied.mapping,
                    needsManualMap: false,
                };
                const parsed = parseContractPackageWithMapping(updated.buffer, updated.name, {
                    sheetName: updated.sheetName,
                    headerRowNumber: updated.headerRowNumber,
                    dataStartRowNumber: updated.dataStartRowNumber,
                    mapping: updated.mapping,
                });
                setPackageFile(updated);
                setParsedPackage(parsed);
                setSelectedSavedOrgId(undefined);
                saveLabelMapForKind('PACKAGE', applied.labelMapping);
                message.success(
                    `Đã áp dụng map cột cho gói "${parsed.selectedSheet}" (${parsed.rows.length} dòng).`
                );
            } else if (kind === 'EXAMINEE' && examineeFile) {
                const updated: StoredSourceFile = {
                    ...examineeFile,
                    sheetName: applied.sheetName,
                    headerRowNumber: applied.headerRowNumber,
                    dataStartRowNumber: applied.dataStartRowNumber,
                    mapping: applied.mapping,
                    needsManualMap: false,
                };
                const parsed = parseExamineeListWithMapping(updated.buffer, updated.name, {
                    sheetName: updated.sheetName,
                    headerRowNumber: updated.headerRowNumber,
                    dataStartRowNumber: updated.dataStartRowNumber,
                    mapping: updated.mapping,
                });
                setExamineeFile(updated);
                setParsedExaminees(parsed);
                setExportColumns((prev) =>
                    mergeDynamicColumns(
                        prev,
                        parsedDataset?.availableColumns || [],
                        parsed.availableColumns
                    )
                );
                saveLabelMapForKind('EXAMINEE', applied.labelMapping);
                message.success(`Đã áp dụng map cột DS Khám (${parsed.rows.length} người).`);
            } else if (kind === 'HIS') {
                const updatedFiles = rawFiles.map((f) =>
                    f.uid === uid
                        ? {
                              ...f,
                              sheetName: applied.sheetName,
                              headerRowNumber: applied.headerRowNumber,
                              dataStartRowNumber: applied.dataStartRowNumber,
                              mapping: applied.mapping,
                              needsManualMap: false,
                          }
                        : f
                );
                setRawFiles(updatedFiles);
                saveLabelMapForKind('HIS', applied.labelMapping);
                const mappedFile = updatedFiles.find((f) => f.uid === uid);
                if (
                    promptPreFilterOnHisUpload &&
                    mappedFile &&
                    !mappedFile.preFilterRules?.length
                ) {
                    setMappingDialog(null);
                    openPreFilterDialogForFile(mappedFile, false);
                    message.success(`Đã áp dụng map cột cho "${mappingDialog.name}". Chọn điều kiện lọc để nạp.`);
                    return;
                }
                parseAllHisFiles(updatedFiles);
                message.success(`Đã áp dụng map cột cho "${mappingDialog.name}".`);
            }

            setMappingDialog(null);
        } catch (err) {
            message.error(
                err instanceof Error ? err.message : 'Lỗi đọc dữ liệu với cấu hình cột vừa chọn.'
            );
        }
    };

    const handleResetAll = () => {
        setOrganizationName('');
        setSelectedSavedOrgId(undefined);
        setPackageFile(null);
        setParsedPackage(null);
        setExamineeFile(null);
        setParsedExaminees(null);
        setRawFiles([]);
        setParsedDataset(null);
        setPatientSearch('');
        setUnitHisSearch('');
        setUnitHisFlagFilter('ALL');
        setOutsideSearch('');
        setPatientStatusFilter('ALL');
        setExamineeFilter('ALL');
        setManualExamineeLinks({});
        setManualMergeExamineeIds([]);
        setManualPatientEdits({});
        setColumnFilterEnabled(false);
        setColumnConditionRules([]);
        setBatchSplitEnabled(false);
        setBatchSplitColumns([]);
        setBatchSplitMode('EXACT_VALUES');
        setBatchSplitKeywordText('');
        setIncludeUnmatchedGroup(false);
        setUseAutoPackageFromHis(false);
        setPromptPreFilterOnHisUpload(false);
        setPreFilterDialog(null);
        message.info('Đã làm mới toàn bộ dữ liệu làm việc.');
    };

    const handleResetManualFixes = () => {
        setManualExamineeLinks({});
        setManualMergeExamineeIds([]);
        setManualPatientEdits({});
        message.info('Đã hoàn tác toàn bộ chỉnh sửa thủ công.');
    };

    const handleQuickLinkExaminee = (examineeId: string, hisPatientKey: string, label: string) => {
        setManualExamineeLinks((prev) => ({ ...prev, [examineeId]: hisPatientKey }));
        message.success(`Đã khớp "${label}" vào dữ liệu HIS để xuất Excel.`);
    };

    const handleToggleMergeExaminee = (examineeId: string, hoTen: string) => {
        setManualMergeExamineeIds((prev) =>
            prev.includes(examineeId) ? prev : [...prev, examineeId]
        );
        message.success(`Đã gộp các Mã BA của "${hoTen}" thành 1 dòng.`);
    };

    const handleSaveQuickFix = (
        targetKey: string,
        override: ManualPatientOverride,
        linkedHisKey?: string | null
    ) => {
        setManualPatientEdits((prev) => ({ ...prev, [targetKey]: override }));
        if (quickFixTarget?.examineeId) {
            const exId = quickFixTarget.examineeId;
            if (linkedHisKey) {
                setManualExamineeLinks((prev) => ({ ...prev, [exId]: linkedHisKey }));
            } else if (linkedHisKey === null) {
                setManualExamineeLinks((prev) => {
                    const copy = { ...prev };
                    delete copy[exId];
                    return copy;
                });
            }
        }
        setQuickFixTarget(null);
        message.success('Đã lưu chỉnh sửa trực tiếp trên form (sẵn sàng xuất Excel).');
    };

    const effectiveDatasets = useMemo(() => {
        if (!parsedDataset) {
            return { hisDataset: null, examineeDataset: parsedExaminees };
        }
        if (!columnFilterEnabled || columnConditionRules.length === 0) {
            return { hisDataset: parsedDataset, examineeDataset: parsedExaminees };
        }
        return applyColumnConditionRules(
            parsedDataset,
            parsedExaminees,
            columnConditionRules,
            groupPatientBy
        );
    }, [
        parsedDataset,
        parsedExaminees,
        columnFilterEnabled,
        columnConditionRules,
        groupPatientBy,
    ]);

    const batchGroups = useMemo(() => {
        if (!columnFilterEnabled || !batchSplitEnabled || !effectiveDatasets.hisDataset) {
            return [];
        }
        return splitDatasetsIntoBatchGroups(
            effectiveDatasets.hisDataset,
            effectiveDatasets.examineeDataset,
            batchSplitColumns,
            batchSplitMode,
            batchSplitKeywordText,
            includeUnmatchedGroup,
            groupPatientBy
        );
    }, [
        columnFilterEnabled,
        batchSplitEnabled,
        effectiveDatasets.hisDataset,
        effectiveDatasets.examineeDataset,
        batchSplitColumns,
        batchSplitMode,
        batchSplitKeywordText,
        includeUnmatchedGroup,
        groupPatientBy,
    ]);

    const baseReconcileOptions: ReconcileOptions = useMemo(
        () => ({
            organizationName,
            onlyCountDone,
            excludePaidOutOfPackage: true,
            groupPatientBy,
            examineeMatchFields,
            clinicalCountSource,
            codeMappings,
            deptGroupConfig,
            manualExamineeLinks,
            manualMergeExamineeIds,
            manualPatientEdits,
        }),
        [
            organizationName,
            onlyCountDone,
            groupPatientBy,
            examineeMatchFields,
            clinicalCountSource,
            codeMappings,
            deptGroupConfig,
            manualExamineeLinks,
            manualMergeExamineeIds,
            manualPatientEdits,
        ]
    );

    const shouldAutoBuildPackageFromHis = useMemo(() => {
        if (!effectiveDatasets.hisDataset) return false;
        if (!parsedPackage) return true;
        return columnFilterEnabled && useAutoPackageFromHis;
    }, [effectiveDatasets.hisDataset, parsedPackage, columnFilterEnabled, useAutoPackageFromHis]);

    const effectivePackage = useMemo(() => {
        if (!effectiveDatasets.hisDataset) return parsedPackage;
        if (shouldAutoBuildPackageFromHis) {
            return buildPackageFromHisDataset(effectiveDatasets.hisDataset, deptGroupConfig);
        }
        return parsedPackage;
    }, [effectiveDatasets.hisDataset, shouldAutoBuildPackageFromHis, parsedPackage, deptGroupConfig]);

    const reconcileResult = useMemo(() => {
        if (!effectivePackage || !effectiveDatasets.hisDataset) return null;
        return runKskReconciliation(
            effectivePackage,
            effectiveDatasets.hisDataset,
            baseReconcileOptions,
            effectiveDatasets.examineeDataset
        );
    }, [
        effectivePackage,
        effectiveDatasets.hisDataset,
        effectiveDatasets.examineeDataset,
        baseReconcileOptions,
    ]);

    const filteredPatients = useMemo(() => {
        if (!reconcileResult) return [];
        const q = patientSearch.trim().toLowerCase();
        return reconcileResult.patientRows.filter((p) => {
            if (patientStatusFilter !== 'ALL' && p.status !== patientStatusFilter) return false;
            if (examineeFilter !== 'ALL' && p.examineeStatus !== examineeFilter) return false;
            if (!q) return true;
            return (
                p.maBenhNhan.toLowerCase().includes(q) ||
                p.hoTen.toLowerCase().includes(q) ||
                p.maBenhAnList.some((ba) => ba.toLowerCase().includes(q))
            );
        });
    }, [reconcileResult, patientSearch, patientStatusFilter, examineeFilter]);

    const filteredOutsidePatients = useMemo(() => {
        if (!reconcileResult) return [];
        const q = outsideSearch.trim().toLowerCase();
        if (!q) return reconcileResult.outsideUnitPatients;
        return reconcileResult.outsideUnitPatients.filter(
            (p) =>
                p.maBenhNhan.toLowerCase().includes(q) ||
                p.hoTen.toLowerCase().includes(q) ||
                p.maBenhAnList.some((ba) => ba.toLowerCase().includes(q)) ||
                p.diaChi.toLowerCase().includes(q)
        );
    }, [reconcileResult, outsideSearch]);

    const filteredUnitHisRows = useMemo(() => {
        if (!reconcileResult) return [];
        const q = unitHisSearch.trim().toLowerCase();
        return reconcileResult.unitHisRows.filter((r) => {
            const flag = reconcileResult.unitHisRowStatuses[r.id]?.flag || 'MATCHED';
            if (unitHisFlagFilter === 'ISSUES' && flag === 'MATCHED') return false;
            if (
                unitHisFlagFilter !== 'ALL' &&
                unitHisFlagFilter !== 'ISSUES' &&
                flag !== unitHisFlagFilter
            ) {
                return false;
            }
            if (!q) return true;
            return (
                r.maBenhNhan.toLowerCase().includes(q) ||
                r.maBenhAn.toLowerCase().includes(q) ||
                r.hoTen.toLowerCase().includes(q) ||
                r.maDichVu.toLowerCase().includes(q) ||
                r.tenDichVu.toLowerCase().includes(q)
            );
        });
    }, [reconcileResult, unitHisSearch, unitHisFlagFilter]);

    const unitHisIssueCount = useMemo(() => {
        if (!reconcileResult) return 0;
        return reconcileResult.unitHisRows.filter(
            (r) => (reconcileResult.unitHisRowStatuses[r.id]?.flag || 'MATCHED') !== 'MATCHED'
        ).length;
    }, [reconcileResult]);

    const unitHisPreviewColumns: ColumnsType<RawHisRow> = useMemo(() => {
        if (!reconcileResult) return [];
        const rawCols: ColumnsType<RawHisRow> = reconcileResult.unitHisColumns.map((colName) => {
            const lower = colName.toLowerCase();
            let width = Math.min(240, Math.max(110, colName.length * 8 + 28));
            if (lower === 'stt' || lower === 'giới tính') width = 75;
            else if (lower.includes('dịch vụ') && !lower.includes('mã')) width = 240;
            else if (lower.includes('khoa phòng') || lower.includes('địa chỉ') || lower.includes('kết quả'))
                width = 210;
            else if (lower.includes('họ tên')) width = 185;
            return {
                title: colName,
                key: colName,
                width,
                render: (_val: unknown, r: RawHisRow) => {
                    const cell = r.rawCells[colName];
                    if (cell === null || cell === undefined || cell === '') return '';
                    if (typeof cell === 'number' && (lower.includes('giá') || lower.includes('tiền'))) {
                        return currencyFormatter.format(cell);
                    }
                    return String(cell);
                },
            };
        });

        rawCols.push({
            title: 'ĐỐI CHIẾU VỚI RÀ SOÁT / QUYẾT TOÁN',
            key: '__reconcile_status',
            width: 245,
            fixed: 'right',
            render: (_val: unknown, r: RawHisRow) => {
                const st = reconcileResult.unitHisRowStatuses[r.id] || {
                    flag: 'MATCHED' as const,
                    label: 'Khớp trong gói',
                };
                const colorMap: Record<UnitHisRowFlag, string> = {
                    MATCHED: 'success',
                    NOT_DONE: 'gold',
                    OUT_OF_PACKAGE: 'magenta',
                    OUT_OF_PACKAGE_NOT_DONE: 'red',
                    WRONG_GENDER: 'orange',
                    PRICE_MISMATCH: 'volcano',
                };
                return <Tag color={colorMap[st.flag]}>{st.label}</Tag>;
            },
        });

        return rawCols;
    }, [reconcileResult]);

    const handleExportExcel = async () => {
        if (!reconcileResult) return;
        if (
            !includeServiceSheet &&
            !includePatientSheet &&
            !includeAlertSheet &&
            !includeMatrixSheet &&
            !includeUnitHisSheet &&
            !includeOutsideUnitSheet
        ) {
            message.warning('Vui lòng chọn ít nhất 1 Sheet để xuất Excel.');
            return;
        }
        setExporting(true);
        try {
            await exportReconcileToExcel(reconcileResult, exportColumns, {
                includeServiceSheet,
                includePatientSheet,
                includeAlertSheet,
                includeMatrixSheet,
                includeUnitHisSheet,
                includeOutsideUnitSheet,
                multiRowMode,
            });
            message.success('Đã xuất file Excel đối chiếu thành công.');
        } catch (err) {
            message.error(err instanceof Error ? err.message : 'Lỗi khi xuất file Excel.');
        } finally {
            setExporting(false);
        }
    };

    const handleToggleColumnFilter = (nextEnabled: boolean) => {
        setColumnFilterEnabled(nextEnabled);
        if (nextEnabled && columnConditionRules.length === 0) {
            const hisCols = parsedDataset?.availableColumns || [];
            const exCols = parsedExaminees?.availableColumns || [];
            const addrHis = hisCols.find((c) => c.toLowerCase().includes('địa chỉ'));
            const workEx = exCols.find(
                (c) =>
                    c.toLowerCase().includes('nơi làm việc') ||
                    c.toLowerCase().includes('địa chỉ')
            );
            const defaultCol = addrHis
                ? { source: 'HIS' as const, columnName: addrHis }
                : workEx
                  ? { source: 'EXAMINEE' as const, columnName: workEx }
                  : hisCols[0]
                    ? { source: 'HIS' as const, columnName: hisCols[0] }
                    : exCols[0]
                      ? { source: 'EXAMINEE' as const, columnName: exCols[0] }
                      : null;
            if (defaultCol) {
                setColumnConditionRules([
                    {
                        id: `rule-${Date.now()}`,
                        source: defaultCol.source,
                        columnName: defaultCol.columnName,
                        operator: 'IN_LIST',
                        selectedValues: [],
                        keywordText: '',
                    },
                ]);
            }
        }
    };

    const handleToggleBatchSplit = (nextEnabled: boolean) => {
        setBatchSplitEnabled(nextEnabled);
        if (nextEnabled && batchSplitColumns.length === 0) {
            const hisCols = parsedDataset?.availableColumns || [];
            const exCols = parsedExaminees?.availableColumns || [];
            const addrHis = hisCols.find((c) => c.toLowerCase().includes('địa chỉ'));
            const workEx = exCols.find(
                (c) =>
                    c.toLowerCase().includes('nơi làm việc') ||
                    c.toLowerCase().includes('địa chỉ')
            );
            if (addrHis) {
                setBatchSplitColumns([{ source: 'HIS', columnName: addrHis }]);
            } else if (workEx) {
                setBatchSplitColumns([{ source: 'EXAMINEE', columnName: workEx }]);
            } else if (hisCols[0]) {
                setBatchSplitColumns([{ source: 'HIS', columnName: hisCols[0] }]);
            }
        }
    };

    const handleExportBatchZip = async () => {
        if (!effectiveDatasets.hisDataset || batchGroups.length === 0) return;
        if (!shouldAutoBuildPackageFromHis && !parsedPackage) return;
        if (
            !includeServiceSheet &&
            !includePatientSheet &&
            !includeAlertSheet &&
            !includeMatrixSheet &&
            !includeUnitHisSheet &&
            !includeOutsideUnitSheet
        ) {
            message.warning('Vui lòng chọn ít nhất 1 Sheet để xuất Excel.');
            return;
        }
        setExportingBatch(true);
        try {
            const items = batchGroups.map((g) => {
                const orgTitle = organizationName.trim()
                    ? `${organizationName.trim()} - ${g.groupLabel}`
                    : g.groupLabel;
                const pkgForGroup =
                    shouldAutoBuildPackageFromHis || !parsedPackage
                        ? buildPackageFromHisDataset(g.dataset, deptGroupConfig)
                        : parsedPackage;
                const result = runKskReconciliation(
                    pkgForGroup,
                    g.dataset,
                    {
                        ...baseReconcileOptions,
                        organizationName: orgTitle,
                    },
                    g.examineeDataset
                );
                return { groupLabel: g.groupLabel, result };
            });

            const count = await exportBatchReconcileToZip(items, exportColumns, {
                includeServiceSheet,
                includePatientSheet,
                includeAlertSheet,
                includeMatrixSheet,
                includeUnitHisSheet,
                includeOutsideUnitSheet,
                multiRowMode,
            });
            message.success(`Đã xuất gói ZIP gồm ${count} file Excel theo từng nhóm.`);
        } catch (err) {
            message.error(err instanceof Error ? err.message : 'Lỗi khi xuất tách file ZIP.');
        } finally {
            setExportingBatch(false);
        }
    };

    const uniqueOutOfPackageCodeCount = useMemo(() => {
        if (!reconcileResult) return 0;
        return new Set(reconcileResult.outOfPackageRows.map((r) => r.maDichVu).filter(Boolean)).size;
    }, [reconcileResult]);

    const unmappedCodelessCount = useMemo(() => {
        if (!effectivePackage) return 0;
        return effectivePackage.rows.filter(
            (r) =>
                r.kind === 'SERVICE' &&
                !r.maDichVu &&
                !(codeMappings[getPackageMappingKey(r)]?.length)
        ).length;
    }, [effectivePackage, codeMappings]);

    const totalUploadedBytes = useMemo(() => {
        return (
            (packageFile?.fileSize || 0) +
            (examineeFile?.fileSize || 0) +
            rawFiles.reduce((acc, f) => acc + f.fileSize, 0)
        );
    }, [packageFile, examineeFile, rawFiles]);

    useEffect(() => {
        setKskStorageBytes(getKskLocalStorageBytes());
    }, [savedOrgs, codeMappings, deptGroupConfig, exportColumns, savedLabelMaps]);

    const serviceColumns: ColumnsType<ServiceSummaryRow> = [
        {
            title: 'STT',
            dataIndex: 'stt',
            width: 60,
            align: 'center',
            render: (val: string, r) => (
                <span className={r.kind === 'GROUP' ? 'font-bold text-sky-900' : ''}>{val}</span>
            ),
        },
        {
            title: 'DANH MỤC DỊCH VỤ',
            dataIndex: 'danhMuc',
            width: 300,
            render: (val: string, r) => (
                <div>
                    <div className={r.kind === 'GROUP' ? 'font-bold text-sky-900' : 'text-slate-800'}>
                        {val}
                    </div>
                    {r.yNghia && r.kind !== 'GROUP' ? (
                        <div className="text-xs text-slate-500">{r.yNghia}</div>
                    ) : null}
                    {r.khoaPhongThucHien ? (
                        <div className="text-[11px] text-sky-700">
                            Khoa TH: {r.khoaPhongThucHien}
                        </div>
                    ) : null}
                </div>
            ),
        },
        {
            title: 'NAM',
            dataIndex: 'appliesNam',
            width: 58,
            align: 'center',
            render: (val: boolean, r) => (r.kind === 'GROUP' ? '' : val ? <Tag color="blue">x</Tag> : ''),
        },
        {
            title: 'NỮ',
            dataIndex: 'appliesNu',
            width: 58,
            align: 'center',
            render: (val: boolean, r) => (r.kind === 'GROUP' ? '' : val ? <Tag color="magenta">x</Tag> : ''),
        },
        {
            title: 'ĐƠN GIÁ',
            dataIndex: 'donGiaApDung',
            width: 115,
            align: 'right',
            render: (val: number | null, r) =>
                r.kind === 'GROUP' || r.kind === 'CLINICAL_SUB' || val === null
                    ? ''
                    : currencyFormatter.format(val),
        },
        {
            title: 'SỐ LƯỢNG',
            dataIndex: 'slThucTe',
            width: 125,
            align: 'right',
            render: (val: number | null, r) => {
                if (r.kind === 'GROUP' || r.kind === 'CLINICAL_SUB' || val === null) return '';
                return (
                    <Tooltip title={`Nam: ${r.slNamThucTe} | Nữ: ${r.slNuThucTe}`}>
                        <span className="font-semibold text-slate-900">
                            {currencyFormatter.format(val)}
                        </span>
                        <span className="ml-1 text-xs text-slate-500">
                            ({r.slNamThucTe}/{r.slNuThucTe})
                        </span>
                    </Tooltip>
                );
            },
        },
        {
            title: 'THÀNH TIỀN',
            dataIndex: 'thanhTienThucTe',
            width: 135,
            align: 'right',
            render: (val: number | null, r) =>
                r.kind === 'GROUP' || r.kind === 'CLINICAL_SUB' || val === null ? (
                    ''
                ) : (
                    <span className="font-semibold text-emerald-700">
                        {currencyFormatter.format(val)}
                    </span>
                ),
        },
        {
            title: 'MÃ DỊCH VỤ',
            dataIndex: 'maDichVu',
            width: 165,
            align: 'center',
            render: (val: string, r) => {
                if (r.kind === 'GROUP') return '';
                const mapKey = getPackageMappingKey(r);
                const aliases = codeMappings[mapKey] || (val ? codeMappings[val] || [] : []);
                return (
                    <Space orientation="vertical" size={2}>
                        {val ? (
                            <Tag color="geekblue">{val}</Tag>
                        ) : aliases.length > 0 ? (
                            <Tag color="cyan">Gói trống → {aliases.join(', ')}</Tag>
                        ) : r.kind === 'CLINICAL_SUB' ? (
                            <Text type="secondary">—</Text>
                        ) : (
                            <Tag color="orange">Chưa có mã</Tag>
                        )}
                        {val && aliases.length > 0 ? (
                            <Tag color="cyan">+{aliases.join(', ')}</Tag>
                        ) : null}
                    </Space>
                );
            },
        },
        {
            title: 'ĐỐI CHIẾU',
            dataIndex: 'statusNote',
            width: 210,
            render: (val: string, r) => {
                if (r.kind === 'GROUP') return '';
                if (r.kind === 'CLINICAL_BASE') return <Tag color="cyan">{val}</Tag>;
                if (r.kind === 'CLINICAL_SUB') return <Text type="secondary">{val}</Text>;
                const hasWarning = (r.slThucTe ?? 0) === 0 || r.slChuaThucHien > 0 || r.hasPriceMismatch;
                return <Tag color={hasWarning ? 'warning' : 'success'}>{val}</Tag>;
            },
        },
    ];

    const patientColumns: ColumnsType<PatientReconcileRow> = [
        {
            title: 'Mã BN',
            dataIndex: 'maBenhNhan',
            width: 110,
            render: (v: string) => <span className="font-mono font-medium">{v || '—'}</span>,
        },
        {
            title: 'Mã Bệnh án',
            dataIndex: 'maBenhAnList',
            width: 145,
            render: (list: string[]) =>
                list.length > 0 ? (
                    <Space wrap size={4}>
                        {list.map((ba) => (
                            <Tag key={ba} color={list.length > 1 ? 'orange' : 'blue'}>
                                {ba}
                            </Tag>
                        ))}
                    </Space>
                ) : (
                    <Text type="secondary">—</Text>
                ),
        },
        {
            title: 'Họ và tên',
            dataIndex: 'hoTen',
            width: 200,
            render: (v: string, r) => (
                <div>
                    <div className="font-medium text-slate-800">{v}</div>
                    {r.ngaySinh ? <div className="text-xs text-slate-500">{r.ngaySinh}</div> : null}
                </div>
            ),
        },
        {
            title: 'Giới tính',
            dataIndex: 'gioiTinh',
            width: 90,
            align: 'center',
            render: (g: PatientReconcileRow['gioiTinh'], r) => (
                <Space orientation="vertical" size={2}>
                    {g === 'NAM' ? (
                        <Tag color="blue">Nam</Tag>
                    ) : g === 'NU' ? (
                        <Tag color="magenta">Nữ</Tag>
                    ) : (
                        <Tag>Khác</Tag>
                    )}
                    {r.examineeGenderMismatch ? <Tag color="red">Lệch DS</Tag> : null}
                </Space>
            ),
        },
        ...(reconcileResult?.hasExamineeList
            ? [
                  {
                      title: 'DS Khám',
                      dataIndex: 'examineeStatus',
                      width: 155,
                      align: 'center' as const,
                      render: (st: ExamineeMatchStatus) => {
                          if (st === 'TRONG_DS_DA_KHAM') return <Tag color="green">Trong DS - Có HIS</Tag>;
                          if (st === 'TRONG_DS_CHUA_CO_HIS')
                              return <Tag color="orange">Chưa có CLS HIS</Tag>;
                          if (st === 'NGOAI_DS_KHAM') return <Tag color="red">Ngoài DS khám</Tag>;
                          return '—';
                      },
                  },
              ]
            : []),
        {
            title: 'Định mức DV',
            key: 'progress',
            width: 110,
            align: 'center',
            render: (_v, r) => (
                <span className="font-medium">
                    {r.donePackageServiceCount}/{r.expectedServiceCount}
                </span>
            ),
        },
        {
            title: 'Trạng thái',
            dataIndex: 'status',
            width: 145,
            align: 'center',
            render: (st: PatientReconcileStatus) => {
                if (st === 'DU') return <Tag color="success">Đủ gói</Tag>;
                if (st === 'THIEU') return <Tag color="warning">Thiếu dịch vụ</Tag>;
                if (st === 'PHAT_SINH') return <Tag color="purple">Phát sinh ngoài gói</Tag>;
                return <Tag color="error">Thiếu & Phát sinh</Tag>;
            },
        },
        {
            title: 'Chi tiết thiếu / phát sinh',
            key: 'notes',
            render: (_v, r) => (
                <div className="space-y-1 text-xs">
                    {r.missingServices.length > 0 ? (
                        <div className="text-amber-700">
                            <strong>Thiếu ({r.missingServices.length}):</strong>{' '}
                            {r.missingServices.map((m) => m.danhMuc).join(', ')}
                        </div>
                    ) : null}
                    {r.outOfPackageServices.length > 0 ? (
                        <div className="text-purple-700">
                            <strong>Ngoài gói:</strong>{' '}
                            {r.outOfPackageServices.map((o) => `${o.tenDichVu} (${o.maDichVu})`).join(', ')}
                        </div>
                    ) : null}
                    {r.wrongGenderServices.length > 0 ? (
                        <div className="text-red-700">
                            <strong>Sai giới tính:</strong>{' '}
                            {r.wrongGenderServices.map((w) => w.tenDichVu).join(', ')}
                        </div>
                    ) : null}
                    {r.missingServices.length === 0 &&
                    r.outOfPackageServices.length === 0 &&
                    r.wrongGenderServices.length === 0 ? (
                        <Text type="secondary">Khớp hoàn toàn theo gói</Text>
                    ) : null}
                </div>
            ),
        },
        {
            title: 'Tiền trong gói',
            dataIndex: 'totalPackageAmount',
            width: 130,
            align: 'right',
            render: (val: number) => (
                <span className="font-semibold text-emerald-700">
                    {currencyFormatter.format(val)}
                </span>
            ),
        },
        {
            title: 'Thao tác',
            key: 'action',
            width: 145,
            align: 'center',
            render: (_v, r) => (
                <Space size={2}>
                    <Button size="small" type="link" onClick={() => setSelectedPatient(r)}>
                        Chi tiết
                    </Button>
                    <Button
                        size="small"
                        type="link"
                        icon={<EditOutlined />}
                        onClick={() =>
                            setQuickFixTarget({
                                targetKey: r.matchedExamineeId || r.patientKey,
                                examineeId: r.matchedExamineeId,
                                title: r.hoTen,
                                hoTen: r.hoTen,
                                ngaySinh: r.ngaySinh,
                                gioiTinh: r.gioiTinh,
                                cccd: r.cccd,
                                currentLinkedHisKey: r.matchedExamineeId
                                    ? manualExamineeLinks[r.matchedExamineeId]
                                    : undefined,
                            })
                        }
                    >
                        Sửa
                    </Button>
                </Space>
            ),
        },
    ];

    const rawAlertColumns: ColumnsType<RawHisRow> = [
        { title: 'Mã BN', dataIndex: 'maBenhNhan', width: 115 },
        { title: 'Mã BA', dataIndex: 'maBenhAn', width: 130 },
        { title: 'Họ tên', dataIndex: 'hoTen', width: 200 },
        { title: 'Giới tính', dataIndex: 'gioiTinhRaw', width: 90, align: 'center' },
        { title: 'Mã dịch vụ', dataIndex: 'maDichVu', width: 140 },
        { title: 'Tên dịch vụ', dataIndex: 'tenDichVu' },
        {
            title: 'Khoa thực hiện',
            dataIndex: 'khoaPhongThucHien',
            width: 190,
        },
        {
            title: 'Giá VP',
            dataIndex: 'giaVienPhi',
            width: 110,
            align: 'right',
            render: (v: number) => currencyFormatter.format(v),
        },
        {
            title: 'Thực hiện',
            dataIndex: 'thucHien',
            width: 130,
            render: (v: string, r) => <Tag color={r.isDone ? 'green' : 'orange'}>{v || 'N/A'}</Tag>,
        },
        {
            title: 'Thanh toán',
            dataIndex: 'thanhToan',
            width: 140,
            render: (v: string, r) => <Tag color={r.isPaid ? 'purple' : 'default'}>{v || 'N/A'}</Tag>,
        },
    ];

    const priceMismatchColumns: ColumnsType<PriceMismatchItem> = [
        { title: 'Mã BN', dataIndex: 'maBenhNhan', width: 115 },
        { title: 'Mã BA', dataIndex: 'maBenhAn', width: 130 },
        { title: 'Họ tên', dataIndex: 'hoTen', width: 200 },
        { title: 'Mã DV', dataIndex: 'maDichVu', width: 130 },
        { title: 'Tên dịch vụ', dataIndex: 'tenDichVu' },
        {
            title: 'Giá Hợp đồng',
            dataIndex: 'packagePrice',
            width: 130,
            align: 'right',
            render: (v: number) => currencyFormatter.format(v),
        },
        {
            title: 'Giá HIS',
            dataIndex: 'hisPrice',
            width: 130,
            align: 'right',
            render: (v: number) => (
                <span className="font-semibold text-red-600">{currencyFormatter.format(v)}</span>
            ),
        },
    ];

    const outsideColumns: ColumnsType<OutsideUnitPatientRow> = [
        { title: 'Mã BN', dataIndex: 'maBenhNhan', width: 115 },
        {
            title: 'Mã Bệnh án',
            dataIndex: 'maBenhAnList',
            width: 145,
            render: (list: string[]) => (
                <Space wrap size={4}>
                    {list.map((ba) => (
                        <Tag key={ba}>{ba}</Tag>
                    ))}
                </Space>
            ),
        },
        { title: 'Họ và tên', dataIndex: 'hoTen', width: 210 },
        { title: 'Ngày sinh', dataIndex: 'ngaySinh', width: 110, align: 'center' },
        {
            title: 'Giới tính',
            dataIndex: 'gioiTinh',
            width: 90,
            align: 'center',
            render: (g: OutsideUnitPatientRow['gioiTinh']) =>
                g === 'NAM' ? <Tag color="blue">Nam</Tag> : g === 'NU' ? <Tag color="magenta">Nữ</Tag> : 'Khác',
        },
        { title: 'CCCD / BHYT', key: 'idDoc', width: 150, render: (_v, r) => r.cccd || r.maBhyt || '—' },
        { title: 'Địa chỉ', dataIndex: 'diaChi' },
        { title: 'Số DV HIS', dataIndex: 'serviceCount', width: 95, align: 'right' },
        {
            title: 'Tiền HIS',
            dataIndex: 'totalAmount',
            width: 130,
            align: 'right',
            render: (v: number) => currencyFormatter.format(v),
        },
    ];

    return (
        <div className="mx-auto max-w-[1440px] p-4 md:p-6 space-y-5">
            {/* Header Bar */}
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
                <div>
                    <Title level={4} className="!mb-1 text-slate-900">
                        Đối chiếu Dữ liệu Khám Sức Khỏe (KSK) Tự động
                    </Title>
                    <Text type="secondary">
                        Đẩy trực tiếp file Excel bất kỳ — tự động phân nhóm I (mặc định) / II (CĐHA-TDCN) / III (Xét nghiệm) theo Khoa phòng thực hiện và xuất Phụ lục 1 + Bảng Rà soát.
                    </Text>
                </div>
                <Button icon={<ReloadOutlined />} onClick={handleResetAll}>
                    Làm mới
                </Button>
            </div>

            {/* 3 Input Sources */}
            <Row gutter={[16, 16]}>
                {/* 1. Contract Package + Organization Name */}
                <Col xs={24} lg={8}>
                    <Card
                        title={
                            <Space>
                                <FileExcelOutlined className="text-sky-600" />
                                <span>1. Gói KSK &amp; Tên Đơn vị</span>
                            </Space>
                        }
                        size="small"
                        className="h-full shadow-sm"
                    >
                        {/* Organization Name & Saved Orgs */}
                        <div className="mb-3 space-y-2">
                            <div className="flex gap-2">
                                <Input
                                    size="small"
                                    placeholder="Nhập tên cơ quan / đơn vị (VD: Thanh tra tỉnh Lạng Sơn)"
                                    value={organizationName}
                                    onChange={(e) => setOrganizationName(e.target.value)}
                                />
                                <Tooltip title="Lưu gói khám theo tên cơ quan vào trình duyệt">
                                    <Button
                                        size="small"
                                        icon={<SaveOutlined />}
                                        disabled={!parsedPackage}
                                        onClick={handleSaveOrganizationPackage}
                                    >
                                        Lưu gói
                                    </Button>
                                </Tooltip>
                            </div>
                            {savedOrgs.length > 0 ? (
                                <div className="flex items-center gap-2 text-xs">
                                    <span className="text-slate-500 shrink-0">Gói đã lưu:</span>
                                    <Select
                                        size="small"
                                        allowClear
                                        className="flex-1"
                                        placeholder="Chọn cơ quan đã lưu..."
                                        value={selectedSavedOrgId}
                                        onChange={(val) => {
                                            if (val) handleSelectSavedOrg(val);
                                            else setSelectedSavedOrgId(undefined);
                                        }}
                                        options={savedOrgs.map((o) => ({
                                            value: o.id,
                                            label: `${o.organizationName} (${o.packageData.rows.filter((r) => r.kind !== 'GROUP').length} DV)`,
                                        }))}
                                    />
                                    {selectedSavedOrgId ? (
                                        <Button
                                            size="small"
                                            type="text"
                                            danger
                                            icon={<DeleteOutlined />}
                                            onClick={() => handleDeleteSavedOrg(selectedSavedOrgId)}
                                            title="Xóa gói đã lưu này"
                                        />
                                    ) : null}
                                </div>
                            ) : null}
                            <div className="flex items-center justify-between text-[11px] text-slate-500">
                                <span>Bộ nhớ lưu trên trình duyệt:</span>
                                <span
                                    className={
                                        kskStorageBytes >= LOCAL_STORAGE_ESTIMATED_LIMIT_BYTES * 0.8
                                            ? 'font-semibold text-red-600'
                                            : 'text-slate-600'
                                    }
                                >
                                    {formatBytesLabel(kskStorageBytes)} / 5 MB
                                </span>
                            </div>
                        </div>

                        <Dragger
                            accept=".xls,.xlsx"
                            maxCount={1}
                            showUploadList={false}
                            customRequest={handlePackageUpload}
                        >
                            <p className="ant-upload-drag-icon">
                                <InboxOutlined />
                            </p>
                            <p className="ant-upload-text text-sm">
                                Kéo thả File Gói khám (.xls / .xlsx)
                            </p>
                            <p className="ant-upload-hint text-xs">
                                Đẩy file bất kỳ — tự nhận diện hoặc map cột linh hoạt
                            </p>
                        </Dragger>

                        {packageFile ? (
                            <div className="mt-3 rounded-lg border border-sky-100 bg-sky-50/70 p-2.5 text-xs space-y-1.5">
                                <div className="flex items-center justify-between gap-2">
                                    <span className="font-semibold text-sky-900 truncate">
                                        {packageFile.name}
                                    </span>
                                    <Space size={4}>
                                        {parsedPackage ? (
                                            <Tag color="blue">
                                                {parsedPackage.rows.filter((r) => r.kind !== 'GROUP').length} DV
                                            </Tag>
                                        ) : (
                                            <Tag color="warning">Cần map cột</Tag>
                                        )}
                                        <Button
                                            size="small"
                                            icon={<SlidersOutlined />}
                                            onClick={() => openMappingDialogForFile('PACKAGE', packageFile)}
                                        >
                                            Map cột
                                        </Button>
                                        <Button
                                            size="small"
                                            type="text"
                                            danger
                                            icon={<DeleteOutlined />}
                                            onClick={handleClearPackage}
                                            title="Gỡ File Gói khám"
                                        />
                                    </Space>
                                </div>
                                <div className="text-[11px] text-slate-500">
                                    Sheet: <strong>{packageFile.sheetName}</strong> | Tiêu đề dòng{' '}
                                    <strong>{packageFile.headerRowNumber}</strong>
                                </div>
                            </div>
                        ) : parsedPackage ? (
                            <div className="mt-3 rounded-lg border border-sky-100 bg-sky-50/70 p-2.5 text-xs">
                                <div className="flex items-center justify-between gap-2">
                                    <span className="font-semibold text-sky-900 truncate">
                                        Đang dùng gói đã lưu: {parsedPackage.fileName}
                                    </span>
                                    <Space size={4}>
                                        <Tag color="blue">
                                            {parsedPackage.rows.filter((r) => r.kind !== 'GROUP').length} DV
                                        </Tag>
                                        <Button
                                            size="small"
                                            type="text"
                                            danger
                                            icon={<DeleteOutlined />}
                                            onClick={handleClearPackage}
                                            title="Gỡ gói đã lưu"
                                        />
                                    </Space>
                                </div>
                            </div>
                        ) : null}
                    </Card>
                </Col>

                {/* 2. Examinee List (Optional) */}
                <Col xs={24} lg={8}>
                    <Card
                        title={
                            <Space>
                                <IdcardOutlined className="text-indigo-600" />
                                <span>2. Danh sách Khám sức khỏe (Tùy chọn)</span>
                            </Space>
                        }
                        size="small"
                        className="h-full shadow-sm"
                    >
                        <Dragger
                            accept=".xls,.xlsx"
                            maxCount={1}
                            showUploadList={false}
                            customRequest={handleExamineeUpload}
                        >
                            <p className="ant-upload-drag-icon">
                                <InboxOutlined />
                            </p>
                            <p className="ant-upload-text text-sm">
                                Kéo thả File DS Khám (.xls / .xlsx)
                            </p>
                            <p className="ant-upload-hint text-xs">
                                Đẩy danh sách bất kỳ — chọn cột Họ tên, Ngày sinh, Giới tính
                            </p>
                        </Dragger>

                        {examineeFile ? (
                            <div className="mt-3 rounded-lg border border-indigo-100 bg-indigo-50/70 p-2.5 text-xs space-y-2">
                                <div className="flex items-center justify-between gap-2">
                                    <span className="font-semibold text-indigo-900 truncate">
                                        {examineeFile.name}
                                    </span>
                                    <Space size={4}>
                                        {parsedExaminees ? (
                                            <Tag color="purple">{parsedExaminees.rows.length} người</Tag>
                                        ) : (
                                            <Tag color="warning">Cần map cột</Tag>
                                        )}
                                        <Button
                                            size="small"
                                            icon={<SlidersOutlined />}
                                            onClick={() => openMappingDialogForFile('EXAMINEE', examineeFile)}
                                        >
                                            Map cột
                                        </Button>
                                        <Button
                                            size="small"
                                            type="text"
                                            danger
                                            icon={<DeleteOutlined />}
                                            onClick={handleClearExaminees}
                                        />
                                    </Space>
                                </div>
                                <div className="space-y-1">
                                    <span className="text-slate-600 block">
                                        Các cột dùng khớp DS Khám ↔ HIS (chọn tổ hợp để khớp chính xác):
                                    </span>
                                    <Select
                                        mode="multiple"
                                        size="small"
                                        style={{ width: '100%' }}
                                        placeholder="Chọn cột liên kết..."
                                        value={examineeMatchFields}
                                        onChange={(vals: ExamineeMatchField[]) => {
                                            if (vals.length === 0) {
                                                message.warning('Cần chọn ít nhất 1 cột để khớp DS Khám với HIS.');
                                                return;
                                            }
                                            setExamineeMatchFields(vals);
                                        }}
                                        options={[
                                            { value: 'HO_TEN', label: 'Họ tên' },
                                            { value: 'NGAY_SINH', label: 'Ngày sinh' },
                                            { value: 'GIOI_TINH', label: 'Giới tính' },
                                            { value: 'CCCD', label: 'CCCD / CMND' },
                                            { value: 'MA_BHYT', label: 'Mã thẻ BHYT' },
                                            { value: 'MA_BENH_NHAN', label: 'Mã bệnh nhân' },
                                            { value: 'MA_BENH_AN', label: 'Mã bệnh án' },
                                        ]}
                                    />
                                </div>
                            </div>
                        ) : null}
                    </Card>
                </Col>

                {/* 3. Raw HIS Files */}
                <Col xs={24} lg={8}>
                    <Card
                        title={
                            <Space>
                                <TeamOutlined className="text-emerald-600" />
                                <span>3. Dữ liệu thô thực hiện HIS</span>
                            </Space>
                        }
                        size="small"
                        className="h-full shadow-sm"
                    >
                        <div className="mb-2 flex items-center justify-between gap-2 text-xs">
                            <Checkbox
                                checked={promptPreFilterOnHisUpload}
                                onChange={(e) => setPromptPreFilterOnHisUpload(e.target.checked)}
                            >
                                <span className="text-slate-700">
                                    Lọc điều kiện ngay khi upload file HIS (giảm nặng RAM)
                                </span>
                            </Checkbox>
                            {parsedDataset?.totalRawRowCount &&
                            parsedDataset.totalRawRowCount > parsedDataset.rows.length ? (
                                <Tag color="blue" className="m-0">
                                    {parsedDataset.rows.length.toLocaleString('vi-VN')}/
                                    {parsedDataset.totalRawRowCount.toLocaleString('vi-VN')} dòng
                                </Tag>
                            ) : null}
                        </div>

                        <Dragger
                            accept=".xls,.xlsx"
                            multiple
                            showUploadList={false}
                            beforeUpload={handleRawFilesBeforeUpload}
                        >
                            <p className="ant-upload-drag-icon">
                                <InboxOutlined />
                            </p>
                            <p className="ant-upload-text text-sm">
                                Kéo thả 1 hoặc nhiều File dữ liệu HIS (.xls / .xlsx)
                            </p>
                            <p className="ant-upload-hint text-xs">
                                Đẩy file bất kỳ — tự nhận diện hoặc bấm Map cột từng file
                            </p>
                        </Dragger>

                        {rawFiles.length > 0 ? (
                            <div className="mt-3 space-y-1.5">
                                {rawFiles.map((f) => (
                                    <div
                                        key={f.uid}
                                        className="flex items-center justify-between gap-2 rounded border border-emerald-100 bg-emerald-50/70 px-2.5 py-1.5 text-xs"
                                    >
                                        <span className="font-medium text-emerald-900 truncate flex-1">
                                            {f.name}
                                        </span>
                                        <Space size={4}>
                                            {f.needsManualMap ? (
                                                <Tag color="warning">Cần map</Tag>
                                            ) : null}
                                            {f.preFilterRules && f.preFilterRules.length > 0 ? (
                                                <Tag color="blue">
                                                    Lọc {f.preFilterRules.length} ĐK
                                                </Tag>
                                            ) : null}
                                            <Tooltip title="Lọc bớt dòng từ file HIS theo điều kiện cột">
                                                <Button
                                                    size="small"
                                                    icon={<FilterOutlined />}
                                                    disabled={f.needsManualMap}
                                                    onClick={() => openPreFilterDialogForFile(f, false)}
                                                >
                                                    Lọc nạp
                                                </Button>
                                            </Tooltip>
                                            <Button
                                                size="small"
                                                icon={<SlidersOutlined />}
                                                onClick={() => openMappingDialogForFile('HIS', f)}
                                            >
                                                Map cột
                                            </Button>
                                            <Button
                                                size="small"
                                                type="text"
                                                danger
                                                icon={<DeleteOutlined />}
                                                onClick={() => handleRemoveRawFile(f.uid)}
                                            />
                                        </Space>
                                    </div>
                                ))}
                            </div>
                        ) : null}

                        <Divider className="!my-3" />

                        <div className="space-y-2 text-xs">
                            <div className="flex flex-wrap items-center justify-between gap-2">
                                <Space size={6}>
                                    <Switch
                                        size="small"
                                        checked={onlyCountDone}
                                        onChange={setOnlyCountDone}
                                    />
                                    <span>Chỉ đếm &ldquo;Đã thực hiện&rdquo;</span>
                                </Space>
                                <Space size={6}>
                                    <Button
                                        size="small"
                                        icon={<ApartmentOutlined />}
                                        onClick={() => setIsGroupRuleOpen(true)}
                                    >
                                        Cấu hình nhóm II/III
                                    </Button>
                                    <Badge
                                        count={uniqueOutOfPackageCodeCount + unmappedCodelessCount}
                                        size="small"
                                        offset={[2, 0]}
                                    >
                                        <Button
                                            size="small"
                                            icon={<SwapOutlined />}
                                            disabled={!effectivePackage}
                                            onClick={() => setIsMappingModalOpen(true)}
                                        >
                                            Ánh xạ mã
                                        </Button>
                                    </Badge>
                                </Space>
                            </div>
                            <div className="flex flex-wrap items-center gap-2">
                                <span className="text-slate-600">Gom HIS:</span>
                                <Select
                                    size="small"
                                    className="flex-1"
                                    value={groupPatientBy}
                                    onChange={setGroupPatientBy}
                                    options={[
                                        { value: 'MA_BENH_NHAN', label: 'Mã bệnh nhân' },
                                        { value: 'MA_BENH_AN', label: 'Mã bệnh án' },
                                    ]}
                                />
                                {parsedExaminees ? (
                                    <Select
                                        size="small"
                                        className="flex-1"
                                        value={clinicalCountSource}
                                        onChange={setClinicalCountSource}
                                        options={[
                                            { value: 'AUTO', label: 'Công khám: Theo DS Khám' },
                                            { value: 'HIS_PATIENTS', label: 'Công khám: Chỉ theo HIS' },
                                        ]}
                                    />
                                ) : null}
                            </div>
                        </div>
                    </Card>
                </Col>
            </Row>

            {/* Column Filter & Batch Split Export */}
            <ColumnFilterExportCard
                enabled={columnFilterEnabled}
                onToggleEnabled={handleToggleColumnFilter}
                hisDataset={parsedDataset}
                examineeDataset={parsedExaminees}
                rules={columnConditionRules}
                onChangeRules={setColumnConditionRules}
                splitEnabled={batchSplitEnabled}
                onToggleSplitEnabled={handleToggleBatchSplit}
                hasUploadedPackage={Boolean(parsedPackage)}
                useAutoPackageFromHis={useAutoPackageFromHis}
                onToggleUseAutoPackageFromHis={setUseAutoPackageFromHis}
                splitColumns={batchSplitColumns}
                onChangeSplitColumns={setBatchSplitColumns}
                splitMode={batchSplitMode}
                onChangeSplitMode={setBatchSplitMode}
                splitKeywordText={batchSplitKeywordText}
                onChangeSplitKeywordText={setBatchSplitKeywordText}
                includeUnmatchedGroup={includeUnmatchedGroup}
                onChangeIncludeUnmatchedGroup={setIncludeUnmatchedGroup}
                batchGroups={batchGroups}
                filteredHisRowCount={effectiveDatasets.hisDataset?.rows.length || 0}
                filteredExamineeCount={effectiveDatasets.examineeDataset?.rows.length || 0}
                canExportBatch={Boolean(effectiveDatasets.hisDataset)}
                exportingBatch={exportingBatch}
                onExportBatchZip={handleExportBatchZip}
            />

            {/* Size & LocalStorage Warnings */}
            {totalUploadedBytes >= TOTAL_UPLOAD_WARN_BYTES ||
            (parsedDataset?.rows.length || 0) >= HIS_ROW_COUNT_WARN ||
            kskStorageBytes >= LOCAL_STORAGE_ESTIMATED_LIMIT_BYTES * 0.8 ? (
                <Alert
                    type="warning"
                    showIcon
                    title="Cảnh báo dung lượng dữ liệu & bộ nhớ trình duyệt"
                    description={
                        <ul className="list-disc pl-5 text-xs space-y-0.5 mb-0">
                            {totalUploadedBytes >= TOTAL_UPLOAD_WARN_BYTES ? (
                                <li>
                                    Tổng dung lượng các file Excel đang nạp là{' '}
                                    <strong>{formatBytesLabel(totalUploadedBytes)}</strong> (≥ 20 MB). Trình duyệt xử lý
                                    trực tiếp trên RAM nên thao tác đối chiếu/xuất Excel có thể chậm hơn bình thường.
                                </li>
                            ) : null}
                            {(parsedDataset?.rows.length || 0) >= HIS_ROW_COUNT_WARN ? (
                                <li>
                                    Số dòng dữ liệu HIS hiện là{' '}
                                    <strong>{currencyFormatter.format(parsedDataset?.rows.length || 0)} dòng</strong>{' '}
                                    (≥ 30.000 dòng). Khuyến nghị chỉ xuất dữ liệu theo từng đơn vị nếu file quá nặng.
                                </li>
                            ) : null}
                            {kskStorageBytes >= LOCAL_STORAGE_ESTIMATED_LIMIT_BYTES * 0.8 ? (
                                <li>
                                    Bộ nhớ <code>localStorage</code> dùng lưu gói khám &amp; cấu hình đã đạt{' '}
                                    <strong>{formatBytesLabel(kskStorageBytes)} / 5 MB</strong>. Vui lòng xóa bớt các gói
                                    cũ không dùng để tránh lỗi tràn bộ nhớ trình duyệt.
                                </li>
                            ) : null}
                        </ul>
                    }
                />
            ) : null}

            {/* Result Section */}
            {reconcileResult ? (
                <>
                    {/* KPI Summary */}
                    <Row gutter={[12, 12]}>
                        <Col xs={12} md={6}>
                            <Card size="small" className="shadow-sm">
                                <Statistic
                                    title={
                                        reconcileResult.hasExamineeList
                                            ? `Tổng người (DS: ${reconcileResult.totalRegisteredExaminees})`
                                            : 'Tổng người thực tế (Khám 1 lần/người)'
                                    }
                                    value={reconcileResult.totalPatients}
                                    prefix={<UserOutlined className="text-sky-600" />}
                                    suffix={
                                        <span className="text-xs font-normal text-slate-500">
                                            ({reconcileResult.malePatients} Nam / {reconcileResult.femalePatients} Nữ)
                                        </span>
                                    }
                                />
                            </Card>
                        </Col>
                        <Col xs={12} md={6}>
                            <Card size="small" className="shadow-sm">
                                <Statistic
                                    title="Tổng tiền quyết toán theo Gói"
                                    value={reconcileResult.totalActualAmount}
                                    precision={0}
                                    suffix="đ"
                                    styles={{ content: { color: '#047857' } }}
                                />
                            </Card>
                        </Col>
                        <Col xs={12} md={6}>
                            <Card size="small" className="shadow-sm">
                                <Statistic
                                    title={
                                        reconcileResult.hasExamineeList
                                            ? 'DS Khám chưa có CLS HIS / Ngoài DS'
                                            : 'Dòng chưa thực hiện'
                                    }
                                    value={
                                        reconcileResult.hasExamineeList
                                            ? reconcileResult.unmatchedExamineesCount
                                            : reconcileResult.notDoneRows.length
                                    }
                                    prefix={<AlertOutlined className="text-amber-500" />}
                                    suffix={
                                        reconcileResult.hasExamineeList ? (
                                            <span className="text-xs font-normal text-slate-500">
                                                / {reconcileResult.outsideUnitPatientCount} đơn vị khác (tách riêng)
                                            </span>
                                        ) : undefined
                                    }
                                    styles={{ content: { color: '#d97706' } }}
                                />
                            </Card>
                        </Col>
                        <Col xs={12} md={6}>
                            <Card size="small" className="shadow-sm">
                                <Statistic
                                    title="Phát sinh ngoài gói / Chưa TH"
                                    value={reconcileResult.outOfPackageRows.length}
                                    suffix={
                                        <span className="text-xs font-normal text-slate-500">
                                            ({currencyFormatter.format(reconcileResult.totalOutOfPackageAmount)} đ |{' '}
                                            {reconcileResult.notDoneRows.length} chưa TH)
                                        </span>
                                    }
                                    styles={{ content: { color: '#7e22ce' } }}
                                />
                            </Card>
                        </Col>
                    </Row>

                    {/* In-Form Warning Banners with Direct Fix Actions */}
                    {reconcileResult.unmatchedAlerts.length > 0 ||
                    reconcileResult.duplicateExamineeMaBaAlerts.length > 0 ||
                    Object.keys(manualExamineeLinks).length > 0 ||
                    manualMergeExamineeIds.length > 0 ||
                    Object.keys(manualPatientEdits).length > 0 ? (
                        <Card
                            size="small"
                            className="border-amber-300 bg-amber-50/60 shadow-sm"
                            title={
                                <div className="flex flex-wrap items-center justify-between gap-2">
                                    <Space>
                                        <AlertOutlined className="text-amber-600" />
                                        <span className="text-amber-950 font-semibold">
                                            Cảnh báo đối chiếu trên Form (có thể sửa / khớp trực tiếp trước khi xuất Excel)
                                        </span>
                                    </Space>
                                    {Object.keys(manualExamineeLinks).length > 0 ||
                                    manualMergeExamineeIds.length > 0 ||
                                    Object.keys(manualPatientEdits).length > 0 ? (
                                        <Button size="small" onClick={handleResetManualFixes}>
                                            Hoàn tác sửa tay
                                        </Button>
                                    ) : null}
                                </div>
                            }
                        >
                            <div className="space-y-3 text-xs">
                                {reconcileResult.unmatchedAlerts.length > 0 ? (
                                    <div className="space-y-1.5">
                                        <div className="font-semibold text-amber-900">
                                            1. Có {reconcileResult.unmatchedAlerts.length} người trong DS Khám chưa khớp được vào HIS:
                                        </div>
                                        <div className="max-h-48 overflow-y-auto space-y-1.5 pr-1">
                                            {reconcileResult.unmatchedAlerts.map(({ examinee, suggestedHisMatches }) => (
                                                <div
                                                    key={examinee.id}
                                                    className="flex flex-wrap items-center justify-between gap-2 rounded border border-amber-200 bg-white px-3 py-2"
                                                >
                                                    <div>
                                                        <span className="font-semibold text-slate-900">
                                                            {examinee.hoTen}
                                                        </span>{' '}
                                                        <Tag color="default">
                                                            DS: {examinee.ngaySinh || '—'} |{' '}
                                                            {examinee.gioiTinh === 'NAM'
                                                                ? 'Nam'
                                                                : examinee.gioiTinh === 'NU'
                                                                  ? 'Nữ'
                                                                  : 'Khác'}
                                                        </Tag>
                                                        {suggestedHisMatches.length > 0 ? (
                                                            <span className="text-red-700 font-medium">
                                                                → Nghi ngờ khớp HIS:{' '}
                                                                {suggestedHisMatches
                                                                    .map(
                                                                        (s) =>
                                                                            `${s.maBenhAnList.join(', ')} (${s.diffReasons.join(', ')})`
                                                                    )
                                                                    .join(' | ')}
                                                            </span>
                                                        ) : (
                                                            <span className="text-slate-500">
                                                                (Không tìm thấy người trùng tên trong HIS)
                                                            </span>
                                                        )}
                                                    </div>
                                                    <Space size={6} wrap>
                                                        {suggestedHisMatches.map((s) => (
                                                            <Button
                                                                key={s.patientKey}
                                                                size="small"
                                                                type="primary"
                                                                icon={<LinkOutlined />}
                                                                onClick={() =>
                                                                    handleQuickLinkExaminee(
                                                                        examinee.id,
                                                                        s.patientKey,
                                                                        `${examinee.hoTen} ↔ ${s.maBenhAnList.join(', ')}`
                                                                    )
                                                                }
                                                            >
                                                                Khớp với {s.maBenhAnList.join(', ')}
                                                            </Button>
                                                        ))}
                                                        <Button
                                                            size="small"
                                                            icon={<EditOutlined />}
                                                            onClick={() =>
                                                                setQuickFixTarget({
                                                                    targetKey: examinee.id,
                                                                    examineeId: examinee.id,
                                                                    title: examinee.hoTen,
                                                                    hoTen: examinee.hoTen,
                                                                    ngaySinh: examinee.ngaySinh,
                                                                    gioiTinh: examinee.gioiTinh,
                                                                    cccd: examinee.cccd,
                                                                    suggestedMatches: suggestedHisMatches,
                                                                    currentLinkedHisKey:
                                                                        manualExamineeLinks[examinee.id],
                                                                })
                                                            }
                                                        >
                                                            Sửa / Chọn HIS
                                                        </Button>
                                                    </Space>
                                                </div>
                                            ))}
                                        </div>
                                    </div>
                                ) : null}

                                {reconcileResult.duplicateExamineeMaBaAlerts.length > 0 ? (
                                    <div className="space-y-1.5">
                                        <div className="font-semibold text-rose-900">
                                            2. Phát hiện {reconcileResult.duplicateExamineeMaBaAlerts.length} người có từ 2 Mã bệnh án trở lên (đang giữ tách dòng riêng, không tự gộp):
                                        </div>
                                        <div className="space-y-1.5">
                                            {reconcileResult.duplicateExamineeMaBaAlerts.map((dup) => (
                                                <div
                                                    key={dup.examineeId}
                                                    className="flex flex-wrap items-center justify-between gap-2 rounded border border-rose-200 bg-white px-3 py-2"
                                                >
                                                    <div>
                                                        <span className="font-semibold text-slate-900">
                                                            {dup.hoTen}
                                                        </span>{' '}
                                                        <span className="text-slate-500">
                                                            ({dup.ngaySinh || '—'})
                                                        </span>{' '}
                                                        — các Mã BA:{' '}
                                                        {dup.maBenhAnList.map((ba) => (
                                                            <Tag key={ba} color="orange">
                                                                {ba}
                                                            </Tag>
                                                        ))}
                                                    </div>
                                                    <Button
                                                        size="small"
                                                        icon={<MergeCellsOutlined />}
                                                        onClick={() =>
                                                            handleToggleMergeExaminee(
                                                                dup.examineeId,
                                                                dup.hoTen
                                                            )
                                                        }
                                                    >
                                                        Gộp các Mã BA người này
                                                    </Button>
                                                </div>
                                            ))}
                                        </div>
                                    </div>
                                ) : null}
                            </div>
                        </Card>
                    ) : null}

                    {/* Export Bar */}
                    <Card size="small" className="border-emerald-200 bg-emerald-50/40 shadow-sm">
                        <div className="flex flex-wrap items-center justify-between gap-3">
                            <Space wrap size="middle">
                                <span className="font-semibold text-slate-800">Xuất Excel:</span>
                                <Checkbox
                                    checked={includeServiceSheet}
                                    onChange={(e) => setIncludeServiceSheet(e.target.checked)}
                                >
                                    Sheet 1: Phụ lục 1 (File Tổng)
                                </Checkbox>
                                <Checkbox
                                    checked={includePatientSheet}
                                    onChange={(e) => setIncludePatientSheet(e.target.checked)}
                                >
                                    Sheet 2: Chi tiết BN
                                </Checkbox>
                                <Checkbox
                                    checked={includeAlertSheet}
                                    onChange={(e) => setIncludeAlertSheet(e.target.checked)}
                                >
                                    Sheet 3: Cảnh báo
                                </Checkbox>
                                <Checkbox
                                    checked={includeMatrixSheet}
                                    onChange={(e) => setIncludeMatrixSheet(e.target.checked)}
                                >
                                    Sheet 4: Rà soát (BN × DV)
                                </Checkbox>
                                <Checkbox
                                    checked={includeUnitHisSheet}
                                    onChange={(e) => setIncludeUnitHisSheet(e.target.checked)}
                                >
                                    Sheet 5: HIS trong ĐV ({reconcileResult.unitHisRows.length})
                                </Checkbox>
                                {reconcileResult.outsideUnitPatientCount > 0 ? (
                                    <Checkbox
                                        checked={includeOutsideUnitSheet}
                                        onChange={(e) => setIncludeOutsideUnitSheet(e.target.checked)}
                                    >
                                        Sheet 6: Ngoài DS ({reconcileResult.outsideUnitPatientCount})
                                    </Checkbox>
                                ) : null}
                                <Select
                                    size="small"
                                    value={multiRowMode}
                                    onChange={setMultiRowMode}
                                    style={{ width: 245 }}
                                    options={[
                                        {
                                            value: 'MERGE_PATIENT',
                                            label: 'Sheet 2: Chia nhiều hàng (Gộp ô BN)',
                                        },
                                        {
                                            value: 'REPEAT_PATIENT',
                                            label: 'Sheet 2: Chia nhiều hàng (Lặp tên BN)',
                                        },
                                        {
                                            value: 'SINGLE_ROW',
                                            label: 'Sheet 2: 1 dòng / 1 Bệnh nhân',
                                        },
                                    ]}
                                />
                            </Space>

                            <Space wrap>
                                <Button
                                    icon={<SettingOutlined />}
                                    onClick={() => setIsColModalOpen(true)}
                                >
                                    Chọn cột Sheet 2 ({exportColumns.filter((c) => c.enabled).length})
                                </Button>
                                <Button
                                    type="primary"
                                    icon={<DownloadOutlined />}
                                    loading={exporting}
                                    onClick={handleExportExcel}
                                >
                                    Xuất Excel Kết quả (.xlsx)
                                </Button>
                                {columnFilterEnabled && batchSplitEnabled && batchGroups.length > 0 ? (
                                    <Button
                                        icon={<DownloadOutlined />}
                                        loading={exportingBatch}
                                        onClick={handleExportBatchZip}
                                    >
                                        Xuất tách {batchGroups.length} file (.zip)
                                    </Button>
                                ) : null}
                            </Space>
                        </div>
                    </Card>

                    {/* 3 Tabs Result (type="card" per project rule) */}
                    <Card className="shadow-sm">
                        <Tabs
                            type="card"
                            items={[
                                {
                                    key: 'services',
                                    label: `1. Phụ lục 1 — Danh mục Dịch vụ (${reconcileResult.serviceRows.filter((r) => r.kind !== 'GROUP').length})`,
                                    children: (
                                        <div>
                                            <Table<ServiceSummaryRow>
                                                rowKey="id"
                                                size="small"
                                                columns={serviceColumns}
                                                dataSource={reconcileResult.serviceRows}
                                                pagination={false}
                                                scroll={{ x: 1120 }}
                                                rowClassName={(r) =>
                                                    r.kind === 'GROUP'
                                                        ? 'bg-sky-50'
                                                        : r.kind === 'SERVICE' &&
                                                            ((r.slThucTe ?? 0) === 0 ||
                                                                r.slChuaThucHien > 0 ||
                                                                r.hasPriceMismatch)
                                                          ? 'bg-amber-50/60'
                                                          : ''
                                                }
                                            />
                                            <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 bg-slate-50 px-4 py-3">
                                                <div className="text-sm italic text-slate-700">
                                                    <strong>Tổng số tiền bằng chữ:</strong>{' '}
                                                    {numberToVietnameseCurrencyText(reconcileResult.totalActualAmount)}
                                                </div>
                                                <div className="text-base font-bold text-emerald-700">
                                                    Tổng cộng: {currencyFormatter.format(reconcileResult.totalActualAmount)} đ
                                                </div>
                                            </div>
                                        </div>
                                    ),
                                },
                                {
                                    key: 'patients',
                                    label: `2. Chi tiết từng Bệnh nhân (${reconcileResult.patientRows.length})`,
                                    children: (
                                        <div className="space-y-3">
                                            <div className="flex flex-wrap items-center justify-between gap-2">
                                                <Space wrap>
                                                    <Input
                                                        allowClear
                                                        prefix={<SearchOutlined />}
                                                        placeholder="Tìm Mã BN, Mã BA, Họ tên..."
                                                        value={patientSearch}
                                                        onChange={(e) => setPatientSearch(e.target.value)}
                                                        style={{ width: 240 }}
                                                    />
                                                    <Select
                                                        value={patientStatusFilter}
                                                        onChange={setPatientStatusFilter}
                                                        style={{ width: 190 }}
                                                        options={[
                                                            { value: 'ALL', label: 'Tất cả trạng thái DV' },
                                                            { value: 'DU', label: 'Đủ gói' },
                                                            { value: 'THIEU', label: 'Thiếu dịch vụ' },
                                                            { value: 'PHAT_SINH', label: 'Phát sinh ngoài gói' },
                                                            { value: 'THIEU_VA_PHAT_SINH', label: 'Thiếu & Phát sinh' },
                                                        ]}
                                                    />
                                                    {reconcileResult.hasExamineeList ? (
                                                        <Select
                                                            value={examineeFilter}
                                                            onChange={setExamineeFilter}
                                                            style={{ width: 210 }}
                                                            options={[
                                                                { value: 'ALL', label: 'Tất cả DS Khám' },
                                                                { value: 'TRONG_DS_DA_KHAM', label: 'Trong DS - Có HIS' },
                                                                { value: 'TRONG_DS_CHUA_CO_HIS', label: 'Trong DS - Chưa có CLS' },
                                                            ]}
                                                        />
                                                    ) : null}
                                                </Space>
                                                <Text type="secondary">
                                                    Hiển thị {filteredPatients.length}/{reconcileResult.patientRows.length} bệnh nhân
                                                </Text>
                                            </div>

                                            <Table<PatientReconcileRow>
                                                rowKey="patientKey"
                                                size="small"
                                                columns={patientColumns}
                                                dataSource={filteredPatients}
                                                pagination={{ pageSize: 15, showSizeChanger: true }}
                                                scroll={{ x: 1200 }}
                                            />
                                        </div>
                                    ),
                                },
                                {
                                    key: 'alerts',
                                    label: `3. Cảnh báo đơn vị (${
                                        reconcileResult.outOfPackageRows.length +
                                        reconcileResult.notDoneRows.length +
                                        reconcileResult.wrongGenderRows.length +
                                        reconcileResult.unmatchedExamineesCount
                                    })`,
                                    children: (
                                        <Tabs
                                            type="card"
                                            size="small"
                                            items={[
                                                ...(reconcileResult.hasExamineeList
                                                    ? [
                                                          {
                                                              key: 'unmatchedExaminee',
                                                              label: `Chưa có CLS HIS (${reconcileResult.unmatchedExamineesCount})`,
                                                              children: (
                                                                  <Table<PatientReconcileRow>
                                                                      rowKey="patientKey"
                                                                      size="small"
                                                                      columns={patientColumns}
                                                                      dataSource={reconcileResult.patientRows.filter(
                                                                          (p) => p.examineeStatus === 'TRONG_DS_CHUA_CO_HIS'
                                                                      )}
                                                                      pagination={{ pageSize: 12 }}
                                                                      scroll={{ x: 1120 }}
                                                                  />
                                                              ),
                                                          },
                                                          {
                                                              key: 'genderMismatch',
                                                              label: `Lệch giới tính DS↔HIS (${reconcileResult.genderMismatchPatients.length})`,
                                                              children: (
                                                                  <Table<PatientReconcileRow>
                                                                      rowKey="patientKey"
                                                                      size="small"
                                                                      columns={patientColumns}
                                                                      dataSource={reconcileResult.genderMismatchPatients}
                                                                      pagination={{ pageSize: 12 }}
                                                                      scroll={{ x: 1120 }}
                                                                  />
                                                              ),
                                                          },
                                                      ]
                                                    : []),
                                                {
                                                    key: 'out',
                                                    label: `Ngoài gói hợp đồng (${reconcileResult.outOfPackageRows.length})`,
                                                    children: (
                                                        <Table<RawHisRow>
                                                            rowKey="id"
                                                            size="small"
                                                            columns={rawAlertColumns}
                                                            dataSource={reconcileResult.outOfPackageRows}
                                                            pagination={{ pageSize: 12 }}
                                                            scroll={{ x: 960 }}
                                                        />
                                                    ),
                                                },
                                                {
                                                    key: 'notDone',
                                                    label: `Chưa thực hiện (${reconcileResult.notDoneRows.length})`,
                                                    children: (
                                                        <Table<RawHisRow>
                                                            rowKey="id"
                                                            size="small"
                                                            columns={rawAlertColumns}
                                                            dataSource={reconcileResult.notDoneRows}
                                                            pagination={{ pageSize: 12 }}
                                                            scroll={{ x: 960 }}
                                                        />
                                                    ),
                                                },
                                                {
                                                    key: 'wrongGender',
                                                    label: `Sai giới tính gói (${reconcileResult.wrongGenderRows.length})`,
                                                    children: (
                                                        <Table<RawHisRow>
                                                            rowKey="id"
                                                            size="small"
                                                            columns={rawAlertColumns}
                                                            dataSource={reconcileResult.wrongGenderRows}
                                                            pagination={{ pageSize: 12 }}
                                                            scroll={{ x: 960 }}
                                                        />
                                                    ),
                                                },
                                                {
                                                    key: 'multiMaBa',
                                                    label: `BN có từ 2 Mã BA (${reconcileResult.multiMaBaPatients.length})`,
                                                    children: (
                                                        <Table<PatientReconcileRow>
                                                            rowKey="patientKey"
                                                            size="small"
                                                            columns={patientColumns}
                                                            dataSource={reconcileResult.multiMaBaPatients}
                                                            pagination={{ pageSize: 12 }}
                                                            scroll={{ x: 1120 }}
                                                        />
                                                    ),
                                                },
                                                {
                                                    key: 'priceMismatch',
                                                    label: `Lệch đơn giá (${reconcileResult.priceMismatchRows.length})`,
                                                    children: (
                                                        <Table<PriceMismatchItem>
                                                            rowKey={(r) => `${r.maBenhAn}-${r.maDichVu}`}
                                                            size="small"
                                                            columns={priceMismatchColumns}
                                                            dataSource={reconcileResult.priceMismatchRows}
                                                            pagination={{ pageSize: 12 }}
                                                            scroll={{ x: 860 }}
                                                        />
                                                    ),
                                                },
                                            ]}
                                        />
                                    ),
                                },
                                {
                                    key: 'unitHis',
                                    label: `4. Dữ liệu HIS đơn vị (${reconcileResult.unitHisRows.length}${
                                        unitHisIssueCount > 0 ? ` — ${unitHisIssueCount} cần xem` : ''
                                    })`,
                                    children: (
                                        <div className="space-y-3">
                                            <Alert
                                                type={unitHisIssueCount > 0 ? 'warning' : 'success'}
                                                showIcon
                                                title={`Giữ nguyên toàn bộ ${reconcileResult.unitHisColumns.length} cột từ file HIS gốc — lọc còn ${reconcileResult.unitHisRows.length} dòng thuộc đơn vị (${unitHisIssueCount} dòng không khớp Rà soát / Chưa thực hiện)`}
                                                description="Sheet HIS_Trong_Don_Vi khi xuất Excel sẽ đặt ngay bên cạnh Ra_Soat_Tong_Hop và tự động tô vàng dòng Chưa thực hiện, tô hồng dòng Ngoài gói, tô cam dòng Sai giới tính / Lệch giá."
                                            />
                                            <div className="flex flex-wrap items-center justify-between gap-2">
                                                <Space wrap>
                                                    <Input
                                                        allowClear
                                                        prefix={<SearchOutlined />}
                                                        placeholder="Tìm Mã BN, Mã BA, Họ tên, Mã DV, Tên DV..."
                                                        value={unitHisSearch}
                                                        onChange={(e) => setUnitHisSearch(e.target.value)}
                                                        style={{ width: 300 }}
                                                    />
                                                    <Select
                                                        value={unitHisFlagFilter}
                                                        onChange={setUnitHisFlagFilter}
                                                        style={{ width: 260 }}
                                                        options={[
                                                            { value: 'ALL', label: 'Tất cả dòng HIS đơn vị' },
                                                            {
                                                                value: 'ISSUES',
                                                                label: `Chỉ dòng cần xem (${unitHisIssueCount})`,
                                                            },
                                                            { value: 'NOT_DONE', label: 'Chưa thực hiện' },
                                                            { value: 'OUT_OF_PACKAGE', label: 'Ngoài gói hợp đồng' },
                                                            {
                                                                value: 'OUT_OF_PACKAGE_NOT_DONE',
                                                                label: 'Ngoài gói & Chưa thực hiện',
                                                            },
                                                            { value: 'WRONG_GENDER', label: 'Sai giới tính gói' },
                                                            { value: 'PRICE_MISMATCH', label: 'Lệch đơn giá' },
                                                            { value: 'MATCHED', label: 'Khớp trong gói' },
                                                        ]}
                                                    />
                                                </Space>
                                                <Text type="secondary">
                                                    Hiển thị {filteredUnitHisRows.length}/{reconcileResult.unitHisRows.length} dòng HIS trong đơn vị
                                                </Text>
                                            </div>
                                            <Table<RawHisRow>
                                                rowKey="id"
                                                size="small"
                                                columns={unitHisPreviewColumns}
                                                dataSource={filteredUnitHisRows}
                                                pagination={{ pageSize: 15, showSizeChanger: true }}
                                                scroll={{
                                                    x: Math.max(
                                                        1250,
                                                        reconcileResult.unitHisColumns.length * 140 + 250
                                                    ),
                                                }}
                                                rowClassName={(r) => {
                                                    const flag =
                                                        reconcileResult.unitHisRowStatuses[r.id]?.flag ||
                                                        'MATCHED';
                                                    if (flag === 'NOT_DONE') return 'bg-yellow-50';
                                                    if (
                                                        flag === 'OUT_OF_PACKAGE' ||
                                                        flag === 'OUT_OF_PACKAGE_NOT_DONE'
                                                    ) {
                                                        return 'bg-pink-50/70';
                                                    }
                                                    if (flag === 'WRONG_GENDER' || flag === 'PRICE_MISMATCH') {
                                                        return 'bg-orange-50/80';
                                                    }
                                                    return '';
                                                }}
                                            />
                                        </div>
                                    ),
                                },
                                ...(reconcileResult.hasExamineeList
                                    ? [
                                          {
                                              key: 'outsideUnit',
                                              label: `5. Ngoài DS đơn vị (${reconcileResult.outsideUnitPatientCount})`,
                                              children: (
                                                  <div className="space-y-3">
                                                      <Alert
                                                          type="info"
                                                          showIcon
                                                          title={`Đã tách riêng ${reconcileResult.outsideUnitPatientCount} người (${reconcileResult.outsideUnitRowCount} dòng HIS) thuộc các đơn vị khác`}
                                                          description="Danh sách này không nằm trong DS Khám sức khỏe của đơn vị hiện tại nên không bị cộng vào Phụ lục 1, Chi tiết BN hay Bảng rà soát."
                                                      />
                                                      <div className="flex flex-wrap items-center justify-between gap-2">
                                                          <Input
                                                              allowClear
                                                              prefix={<SearchOutlined />}
                                                              placeholder="Tìm Mã BN, Mã BA, Họ tên, Địa chỉ..."
                                                              value={outsideSearch}
                                                              onChange={(e) => setOutsideSearch(e.target.value)}
                                                              style={{ width: 290 }}
                                                          />
                                                          <Text type="secondary">
                                                              Hiển thị {filteredOutsidePatients.length}/{reconcileResult.outsideUnitPatients.length} người
                                                          </Text>
                                                      </div>
                                                      <Table<OutsideUnitPatientRow>
                                                          rowKey="patientKey"
                                                          size="small"
                                                          columns={outsideColumns}
                                                          dataSource={filteredOutsidePatients}
                                                          pagination={{ pageSize: 15, showSizeChanger: true }}
                                                          scroll={{ x: 1080 }}
                                                      />
                                                  </div>
                                              ),
                                          },
                                      ]
                                    : []),
                            ]}
                        />
                    </Card>
                </>
            ) : (
                <Alert
                    type="info"
                    showIcon
                    icon={<CheckCircleOutlined />}
                    title="Sẵn sàng đối chiếu Khám Sức Khỏe"
                    description="Hãy tải lên File Dữ liệu thô HIS (3) để tự tổng hợp Nhóm I/II/III và xuất Excel ngay, hoặc tải thêm File Gói Hợp đồng (1) và File Danh sách Khám sức khỏe (2) để đối chiếu chéo theo gói."
                />
            )}

            {!reconcileResult && (packageFile || parsedPackage || rawFiles.length > 0 || examineeFile) ? (
                <Card size="small" className="shadow-sm">
                    <Empty description="Cần nạp File Dữ liệu thô HIS (3) đã map cột để chạy đối chiếu (File Gói khám là tùy chọn)" />
                </Card>
            ) : null}

            {/* Modals */}
            {mappingDialog ? (
                <ColumnMappingModal
                    key={`${mappingDialog.kind}-${mappingDialog.uid}`}
                    open={true}
                    sourceKind={mappingDialog.kind}
                    fileName={mappingDialog.name}
                    buffer={mappingDialog.buffer}
                    initialSheet={mappingDialog.sheetName}
                    initialHeaderRow={mappingDialog.headerRowNumber}
                    initialDataStartRow={mappingDialog.dataStartRowNumber}
                    initialMapping={mappingDialog.mapping}
                    onApply={handleApplyColumnMapping}
                    onCancel={() => setMappingDialog(null)}
                />
            ) : null}

            {preFilterDialog ? (
                <HisPreFilterModal
                    key={preFilterDialog.uid}
                    open={true}
                    fileName={preFilterDialog.fileName}
                    snapshot={preFilterDialog.snapshot}
                    initialRules={preFilterDialog.initialRules}
                    onApply={handleApplyHisPreFilter}
                    onLoadAll={handleLoadAllFromPreFilter}
                    onCancel={handleCancelHisPreFilter}
                />
            ) : null}

            <GroupRuleConfigModal
                open={isGroupRuleOpen}
                availableDepts={parsedDataset?.availablePerformingDepts || []}
                config={deptGroupConfig}
                onChange={handleUpdateDeptConfig}
                onReset={handleResetDeptConfig}
                onClose={() => setIsGroupRuleOpen(false)}
            />

            <ColumnSelectorModal
                open={isColModalOpen}
                columns={exportColumns}
                onChange={handleUpdateExportColumns}
                onReset={handleResetExportColumns}
                onClose={() => setIsColModalOpen(false)}
            />

            <CodeMappingModal
                open={isMappingModalOpen}
                packageRows={effectivePackage?.rows || []}
                outOfPackageRows={reconcileResult?.outOfPackageRows || []}
                allHisRows={parsedDataset?.rows || []}
                codeMappings={codeMappings}
                onChangeMappings={handleUpdateMappings}
                onClose={() => setIsMappingModalOpen(false)}
            />

            <PatientDetailModal
                patient={selectedPatient}
                onClose={() => setSelectedPatient(null)}
            />

            {quickFixTarget ? (
                <PatientQuickFixModal
                    key={`${quickFixTarget.targetKey}-${quickFixTarget.currentLinkedHisKey || ''}`}
                    open={true}
                    target={quickFixTarget}
                    outsidePatients={reconcileResult?.outsideUnitPatients || []}
                    onSaveEdit={handleSaveQuickFix}
                    onCancel={() => setQuickFixTarget(null)}
                />
            ) : null}
        </div>
    );
}
