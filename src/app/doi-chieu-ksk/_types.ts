export type GenderType = 'NAM' | 'NU' | 'KHAC';

export type PackageRowKind = 'GROUP' | 'CLINICAL_BASE' | 'CLINICAL_SUB' | 'SERVICE';

export type ServiceGroupCategory = 'CLINICAL' | 'CDHA_TDCN' | 'XET_NGHIEM';

export type MappingSourceKind = 'PACKAGE' | 'EXAMINEE' | 'HIS';

export type SourceColumnMapping = Record<string, number | null>;

export interface DepartmentGroupConfig {
    departmentOverrides: Record<string, 'CDHA_TDCN' | 'XET_NGHIEM'>;
    cdhaKeywords: string[];
    xetNghiemKeywords: string[];
}

export interface InspectedSheetColumn {
    index: number;
    colLetter: string;
    label: string;
    sampleValue: string;
}

export interface InspectedPreviewRow {
    rowNumber: number;
    cells: string[];
}

export interface InspectedWorkbookState {
    fileName: string;
    sheetNames: string[];
    selectedSheet: string;
    totalRows: number;
    headerRowNumber: number;
    dataStartRowNumber: number;
    columns: InspectedSheetColumn[];
    previewRows: InspectedPreviewRow[];
    mapping: SourceColumnMapping;
    missingRequiredKeys: string[];
}

export interface MappingFieldDef {
    key: string;
    label: string;
    required?: boolean;
    hint?: string;
}

export interface ContractPackageRow {
    id: string;
    rowIndex: number;
    kind: PackageRowKind;
    stt: string;
    danhMuc: string;
    yNghia: string;
    appliesNam: boolean;
    appliesNu: boolean;
    donGiaNam: number | null;
    donGiaNu: number | null;
    donGiaChung: number | null;
    soLuongDuKien: number | null;
    maDichVu: string;
    originalCategory?: ServiceGroupCategory;
}

export interface ParsedContractPackage {
    fileName: string;
    sheetNames: string[];
    selectedSheet: string;
    packageTitle: string;
    formatDetected: 'SIX_COL_QUOTE' | 'APPENDIX_WITH_QTY';
    rows: ContractPackageRow[];
}

export interface SavedOrganizationPackage {
    id: string;
    organizationName: string;
    savedAt: string;
    packageData: ParsedContractPackage;
    codeMappings: Record<string, string[]>;
}

export interface RawHisRow {
    id: string;
    sourceFileName: string;
    rowNumber: number;
    maBenhNhan: string;
    maBenhAn: string;
    hoTen: string;
    ngaySinh: string;
    gioiTinh: GenderType;
    gioiTinhRaw: string;
    cccd: string;
    maBhyt: string;
    diaChi: string;
    sdt: string;
    maDichVu: string;
    tenDichVu: string;
    khoaPhongThucHien: string;
    soLuong: number;
    giaBHYT: number;
    giaVienPhi: number;
    thanhToan: string;
    thucHien: string;
    isDone: boolean;
    isPaid: boolean;
    rawCells: Record<string, string | number | null>;
}

export interface ParsedHisDataset {
    fileNames: string[];
    rows: RawHisRow[];
    totalRawRowCount?: number;
    availableColumns: string[];
    availablePerformingDepts: string[];
}

export interface ExamineeRecord {
    id: string;
    rowNumber: number;
    stt: string;
    hoTen: string;
    ngaySinh: string;
    gioiTinh: GenderType;
    gioiTinhRaw: string;
    noiLamViec: string;
    cccd: string;
    dotKham: string;
    sdt: string;
    diaChi: string;
    maBhyt: string;
    maBenhNhan: string;
    maBenhAn: string;
    rawCells: Record<string, string | number | null>;
}

export interface ParsedExamineeDataset {
    fileName: string;
    sheetNames: string[];
    selectedSheet: string;
    rows: ExamineeRecord[];
    availableColumns: string[];
}

export type ExamineeMatchField =
    | 'HO_TEN'
    | 'NGAY_SINH'
    | 'GIOI_TINH'
    | 'CCCD'
    | 'MA_BHYT'
    | 'MA_BENH_NHAN'
    | 'MA_BENH_AN';

export type ClinicalCountSource = 'AUTO' | 'EXAMINEE_LIST' | 'HIS_PATIENTS';

export interface ManualPatientOverride {
    hoTen?: string;
    ngaySinh?: string;
    gioiTinh?: GenderType;
    cccd?: string;
}

export interface UnmatchedSuggestedHisMatch {
    patientKey: string;
    maBenhNhan: string;
    maBenhAnList: string[];
    hoTen: string;
    ngaySinh: string;
    gioiTinh: GenderType;
    cccd: string;
    diffReasons: string[];
}

export interface UnmatchedExamineeAlert {
    examinee: ExamineeRecord;
    suggestedHisMatches: UnmatchedSuggestedHisMatch[];
}

export interface DuplicateExamineeMaBaAlert {
    examineeId: string;
    hoTen: string;
    ngaySinh: string;
    gioiTinh: GenderType;
    maBenhAnList: string[];
    patientKeys: string[];
}

export interface ReconcileOptions {
    organizationName: string;
    onlyCountDone: boolean;
    excludePaidOutOfPackage: boolean;
    groupPatientBy: 'MA_BENH_NHAN' | 'MA_BENH_AN';
    examineeMatchFields: ExamineeMatchField[];
    clinicalCountSource: ClinicalCountSource;
    /** Map from package maDichVu -> list of alias HIS maDichVu codes */
    codeMappings: Record<string, string[]>;
    deptGroupConfig: DepartmentGroupConfig;
    /** Manual 1-click links: examinee.id -> outside HIS patientKey */
    manualExamineeLinks?: Record<string, string>;
    /** Examinee IDs explicitly chosen by user to merge multiple Mã BA into 1 row */
    manualMergeExamineeIds?: string[];
    /** Manual field edits before Excel export (keyed by patientKey or examinee.id) */
    manualPatientEdits?: Record<string, ManualPatientOverride>;
}

export interface ServiceSummaryRow extends ContractPackageRow {
    effectiveCode: string;
    assignedCategory: ServiceGroupCategory;
    khoaPhongThucHien: string;
    slNamThucTe: number;
    slNuThucTe: number;
    slThucTe: number | null;
    slChuaThucHien: number;
    slSaiGioiTinh: number;
    donGiaApDung: number | null;
    thanhTienThucTe: number | null;
    thanhTienDuKien: number | null;
    hasPriceMismatch: boolean;
    statusNote: string;
}

export interface MissingServiceInfo {
    maDichVu: string;
    danhMuc: string;
    reason: 'CHUA_CHI_DINH' | 'CHUA_THUC_HIEN';
}

export type PatientReconcileStatus = 'DU' | 'THIEU' | 'PHAT_SINH' | 'THIEU_VA_PHAT_SINH';

export type ExamineeMatchStatus =
    | 'KHONG_AP_DUNG'
    | 'TRONG_DS_DA_KHAM'
    | 'TRONG_DS_CHUA_CO_HIS'
    | 'NGOAI_DS_KHAM';

export interface PatientServiceCellState {
    amount: number | null;
    status: 'DONE' | 'MISSING' | 'NOT_APPLICABLE';
}

export interface PatientReconcileRow {
    patientKey: string;
    matchedExamineeId?: string;
    maBenhNhan: string;
    maBenhAnList: string[];
    hoTen: string;
    ngaySinh: string;
    cccd: string;
    gioiTinh: GenderType;
    examineeStatus: ExamineeMatchStatus;
    examineeGenderMismatch: boolean;
    expectedServiceCount: number;
    donePackageServiceCount: number;
    missingServices: MissingServiceInfo[];
    outOfPackageServices: RawHisRow[];
    wrongGenderServices: RawHisRow[];
    totalPackageAmount: number;
    totalOutOfPackageAmount: number;
    status: PatientReconcileStatus;
    serviceCells: Record<string, PatientServiceCellState>;
    hisRows: RawHisRow[];
    rawInfo: Record<string, string | number | null>;
    examineeInfo: Record<string, string | number | null>;
}

export interface OutsideUnitPatientRow {
    patientKey: string;
    maBenhNhan: string;
    maBenhAnList: string[];
    hoTen: string;
    ngaySinh: string;
    gioiTinh: GenderType;
    cccd: string;
    maBhyt: string;
    diaChi: string;
    serviceCount: number;
    doneCount: number;
    totalAmount: number;
    hisRows: RawHisRow[];
}

export interface PriceMismatchItem {
    maBenhNhan: string;
    maBenhAn: string;
    hoTen: string;
    maDichVu: string;
    tenDichVu: string;
    packagePrice: number;
    hisPrice: number;
}

export type UnitHisRowFlag =
    | 'MATCHED'
    | 'NOT_DONE'
    | 'OUT_OF_PACKAGE'
    | 'OUT_OF_PACKAGE_NOT_DONE'
    | 'WRONG_GENDER'
    | 'PRICE_MISMATCH';

export interface UnitHisRowStatus {
    flag: UnitHisRowFlag;
    label: string;
}

export interface ReconcileResult {
    organizationName: string;
    packageTitle: string;
    hasExamineeList: boolean;
    totalRegisteredExaminees: number;
    matchedExamineesCount: number;
    unmatchedExamineesCount: number;
    outsideUnitPatientCount: number;
    outsideUnitRowCount: number;
    outsideUnitPatients: OutsideUnitPatientRow[];
    totalPatients: number;
    malePatients: number;
    femalePatients: number;
    otherGenderPatients: number;
    multiMaBaPatients: PatientReconcileRow[];
    genderMismatchPatients: PatientReconcileRow[];
    unmatchedAlerts: UnmatchedExamineeAlert[];
    duplicateExamineeMaBaAlerts: DuplicateExamineeMaBaAlert[];
    serviceRows: ServiceSummaryRow[];
    patientRows: PatientReconcileRow[];
    notDoneRows: RawHisRow[];
    outOfPackageRows: RawHisRow[];
    wrongGenderRows: RawHisRow[];
    priceMismatchRows: PriceMismatchItem[];
    totalContractExpectedAmount: number;
    totalActualAmount: number;
    totalOutOfPackageAmount: number;
    /** Exact original column headers (in order) from the uploaded HIS workbook(s) */
    unitHisColumns: string[];
    /** All raw HIS rows belonging to patients inside the unit (filtered by DS Khám, original row order) */
    unitHisRows: RawHisRow[];
    /** Reconciliation status annotation for each row id in unitHisRows */
    unitHisRowStatuses: Record<string, UnitHisRowStatus>;
}

export type ExportMultiRowMode = 'MERGE_PATIENT' | 'REPEAT_PATIENT' | 'SINGLE_ROW';

export interface ExportColumnOption {
    key: string;
    label: string;
    source: 'SYSTEM' | 'HIS' | 'EXAMINEE';
    enabled: boolean;
}

export type ColumnFilterSource = 'HIS' | 'EXAMINEE';

export type ColumnFilterOperator = 'IN_LIST' | 'CONTAINS_ANY' | 'NOT_CONTAINS_ANY';

export interface ColumnConditionRule {
    id: string;
    source: ColumnFilterSource;
    columnName: string;
    operator: ColumnFilterOperator;
    selectedValues: string[];
    keywordText: string;
}

export type BatchSplitMode = 'EXACT_VALUES' | 'KEYWORD_GROUPS';

export interface BatchSplitColumnDef {
    source: ColumnFilterSource;
    columnName: string;
}

export interface BatchSplitGroupPreview {
    groupKey: string;
    groupLabel: string;
    hisRowCount: number;
    hisPatientCount: number;
    examineeCount: number;
    dataset: ParsedHisDataset;
    examineeDataset: ParsedExamineeDataset | null;
}
