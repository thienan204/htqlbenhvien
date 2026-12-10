export type AssetDomain = 'HANH_CHINH' | 'CNTT' | 'VTYT' | 'KHAC';

export const ASSET_DOMAIN_META: Record<AssetDomain, { label: string; color: string; shortLabel: string }> = {
    HANH_CHINH: { label: 'Thiết bị Hành chính / CCDC', color: 'blue', shortLabel: 'Hành chính' },
    CNTT: { label: 'Thiết bị CNTT', color: 'purple', shortLabel: 'CNTT' },
    VTYT: { label: 'Vật tư - Thiết bị Y tế', color: 'green', shortLabel: 'Vật tư TBYT' },
    KHAC: { label: 'Tài sản khác', color: 'default', shortLabel: 'Khác' },
};

export const ASSET_DOMAIN_OPTIONS: Array<{ value: AssetDomain; label: string }> = [
    { value: 'HANH_CHINH', label: 'Thiết bị Hành chính / CCDC' },
    { value: 'CNTT', label: 'Thiết bị CNTT' },
    { value: 'VTYT', label: 'Vật tư - Thiết bị Y tế' },
    { value: 'KHAC', label: 'Tài sản khác' },
];

export type InventoryMappableField =
    | 'stt'
    | 'ten_tscd'
    | 'model'
    | 'serial_number'
    | 'hang_nam_sx'
    | 'noi_su_dung'
    | 'kt_so_luong'
    | 'kt_nguyen_gia'
    | 'kt_gia_tri_con_lai'
    | 'kk_so_luong'
    | 'kk_nguyen_gia'
    | 'kk_gia_tri_con_lai'
    | 'cl_so_luong'
    | 'cl_nguyen_gia'
    | 'cl_gia_tri_con_lai'
    | 'ghi_chu'
    | 'co_qd_giao_quan_ly';

export type ColumnMappingIndices = Partial<Record<InventoryMappableField, number>>;

export interface ExcelColumnCandidate {
    colIndex: number;
    colLetter: string;
    headerLabel: string;
    sampleValues: string[];
}

export interface ParseExcelOptions {
    sheetName?: string;
    columnOverrides?: ColumnMappingIndices;
}

export interface TeamMemberDTO {
    id?: string;
    staff_id?: string | null;
    title_prefix: string;
    full_name: string;
    position?: string | null;
    department_name?: string | null;
    role_in_team: string;
    member_order?: number;
}

export interface InventoryItemDTO {
    id?: string;
    temp_id?: string;
    session_id?: string;
    ma_khoa?: string;
    catalog_id?: string | null;
    catalog_name?: string | null;
    equipment_id?: string | null;
    asset_domain: AssetDomain;
    group_name?: string | null;
    stt?: string | null;
    ten_tscd: string;
    model?: string | null;
    serial_number?: string | null;
    hang_nam_sx?: string | null;
    noi_su_dung?: string | null;
    kt_so_luong: number;
    kt_nguyen_gia: number;
    kt_gia_tri_con_lai: number;
    kk_so_luong: number;
    kk_nguyen_gia: number;
    kk_gia_tri_con_lai: number;
    cl_so_luong: number;
    cl_nguyen_gia: number;
    cl_gia_tri_con_lai: number;
    ghi_chu?: string | null;
    co_qd_giao_quan_ly?: string | null;
    split_qr_on_sync?: boolean;
    synced_equipment_ids?: string[];
    row_order?: number;
}

export interface ParsedInventoryExcelDTO {
    unit_name: string;
    department_label: string;
    inventory_time: string;
    inventory_year: number;
    team_name: string;
    members: TeamMemberDTO[];
    items: InventoryItemDTO[];
    warnings: string[];
    sheet_name?: string;
    available_sheets?: string[];
    column_mapping?: ColumnMappingIndices;
    detected_columns?: ExcelColumnCandidate[];
}

export interface ExportInventorySessionInput {
    unit_name?: string;
    department_name: string;
    inventory_time?: string | null;
    inventory_year: number;
    inventory_date?: Date | string | null;
    team_name?: string | null;
    members: TeamMemberDTO[];
    items: Array<InventoryItemDTO & { catalog?: { standard_name: string } | null }>;
    use_standard_name?: boolean;
}
