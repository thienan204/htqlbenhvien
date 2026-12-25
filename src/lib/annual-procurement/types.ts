export type ProcurementDomain = 'CNTT' | 'VTYT' | 'HANH_CHINH' | 'KHAC';

export type CampaignType = 'MAIN' | 'SUPPLEMENT';

export type CampaignStatus = 'OPEN' | 'CLOSED';

export type ProcurementRequestStatus =
    | 'DRAFT'
    | 'SUBMITTED'
    | 'RECEIVED'
    | 'RETURNED'
    | 'APPROVED';

export type ProcurementSourceType = 'WEB_FORM' | 'PAPER_OCR' | 'FILE_IMPORT';

export interface ProcurementUserContextDTO {
    authenticated: boolean;
    userId: string | null;
    username: string | null;
    name: string;
    role: string | null;
    ma_khoa: string | null;
    ten_khoa: string | null;
    isGlobalAdmin: boolean;
    adminDomains: ProcurementDomain[];
}

export interface CampaignDTO {
    id: string;
    asset_domain: ProcurementDomain;
    year: number;
    code: string;
    title: string;
    campaignType: CampaignType;
    hospitalName: string;
    reportTitle: string | null;
    deadline: string | null;
    description: string | null;
    status: CampaignStatus;
    createdBy: string | null;
    createdAt: string;
    updatedAt: string;
    _count?: {
        requests: number;
    };
}

export interface ProcurementItemDTO {
    id?: string;
    requestId?: string;
    rowOrder: number;
    catalogId?: string | null;
    itemName: string;
    standardName?: string | null;
    unit: string;
    requestedQty: number;
    approvedQty?: number | null;
    purpose?: string | null;
    reason?: string | null;
    note?: string | null;
    reviewNote?: string | null;
}

export interface ProcurementRequestDTO {
    id: string;
    campaignId: string;
    asset_domain: ProcurementDomain;
    ma_khoa: string;
    ten_khoa: string;
    hospitalName: string;
    reportTitle: string;
    locationName: string;
    reportDate: string;
    preparerStaffId: string | null;
    preparerName: string;
    deptHeadStaffId: string | null;
    deptHeadName: string;
    status: ProcurementRequestStatus;
    sourceType: ProcurementSourceType;
    signedScanUrl: string | null;
    signedScanName: string | null;
    submittedAt: string | null;
    submittedBy: string | null;
    receivedAt: string | null;
    receivedBy: string | null;
    returnReason: string | null;
    note: string | null;
    createdAt: string;
    updatedAt: string;
    items: ProcurementItemDTO[];
}

export interface DepartmentOptionDTO {
    ma_khoa: string;
    ten_khoa: string;
    ten_khoa_bv: string | null;
    type: string;
}

export interface StaffOptionDTO {
    id: string;
    ho_ten: string;
    ma_khoa: string;
    chuc_vu: string;
    ten_khoa: string;
}

export interface CatalogSuggestionDTO {
    id: string;
    code: string;
    standard_name: string;
    unit: string | null;
    asset_domain: ProcurementDomain;
    group_name: string | null;
    aliases: string[];
}

export interface DepartmentProgressDTO {
    ma_khoa: string;
    ten_khoa: string;
    type: string;
    requestId: string | null;
    status: ProcurementRequestStatus | 'NOT_STARTED';
    sourceType: ProcurementSourceType | null;
    itemCount: number;
    totalRequestedQty: number;
    totalApprovedQty: number;
    preparerName: string;
    deptHeadName: string;
    signedScanUrl: string | null;
    submittedAt: string | null;
    receivedAt: string | null;
    returnReason: string | null;
    updatedAt: string | null;
}

export interface NameGroupDTO {
    key: string;
    rawName: string;
    rawNameNorm: string;
    standardName: string | null;
    catalogId: string | null;
    unitSuggestions: string[];
    rowCount: number;
    departmentCount: number;
    departments: string[];
    totalRequestedQty: number;
    totalApprovedQty: number;
    hasMappedRule: boolean;
}

export interface SummaryByItemDTO {
    key: string;
    displayName: string;
    isStandardized: boolean;
    catalogId: string | null;
    unit: string;
    totalRequestedQty: number;
    totalApprovedQty: number;
    departmentCount: number;
    rawNames: Array<{
        rawName: string;
        departmentCount: number;
        qty: number;
    }>;
    departmentsBreakdown: Array<{
        ma_khoa: string;
        ten_khoa: string;
        rawName: string;
        requestedQty: number;
        approvedQty: number | null;
        purpose: string | null;
        reason: string | null;
        status: ProcurementRequestStatus;
    }>;
}

export interface OcrVisionSettingsDTO {
    provider: 'LOCAL_BROWSER_OCR' | 'INTERNAL_OLLAMA_VISION' | 'OPENAI_COMPATIBLE' | 'GEMINI';
    endpointUrl: string;
    modelName: string;
    hasApiKey: boolean;
    maskedApiKey: string;
}

export interface ParsedPaperResultDTO {
    ten_khoa_detected: string | null;
    matched_ma_khoa: string | null;
    year_detected: number | null;
    reportDate_detected: string | null;
    preparerName_detected: string | null;
    deptHeadName_detected: string | null;
    rawText: string;
    engineUsed: string;
    items: ProcurementItemDTO[];
    warnings: string[];
}

