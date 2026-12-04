import { parseDateStr } from './excel-rule-engine';

export type ExcelConditionOperator =
    | 'IS_EMPTY_OR_MINUS_ONE'
    | 'IS_EMPTY'
    | 'NOT_EMPTY'
    | 'IN_CATALOG'
    | 'NOT_IN_CATALOG'
    | 'EQUALS'
    | 'NOT_EQUALS'
    | 'IN_LIST'
    | 'NOT_IN_LIST'
    | 'CONTAINS'
    | 'NOT_CONTAINS'
    | 'LT_COL'
    | 'LTE_COL'
    | 'GT_COL'
    | 'GTE_COL';

export interface ExcelRowCondition {
    id?: string;
    colName: string;
    operator: ExcelConditionOperator;
    value?: string;
    values?: string[];
    compareCol?: string;
    catalogKey?: string;
    splitTokens?: boolean;
}

export interface ExcelRowRuleSpec {
    id: string;
    name: string;
    ruleType?: string;
    ruleKind?: string;
    conditionLogic?: string;
    conditions?: ExcelRowCondition[] | null;
    errorMessage?: string | null;
    active?: boolean;
}

export interface ExcelCatalogOption {
    key: string;
    label: string;
}

export const EXCEL_CATALOG_OPTIONS: ExcelCatalogOption[] = [
    { key: 'Mau05_REQUIRE_MACHINE', label: 'DVKT bắt buộc có Mã máy (Mẫu 05)' },
    { key: 'Mau06_MA_MAY', label: 'Mã máy Thiết bị y tế (Mẫu 06/TB)' },
    { key: 'Mau05Catalog.MA_DICH_VU', label: 'Danh mục DVKT (Mẫu 05)' },
    { key: 'Mau05_TRA_KQ_SAU', label: 'DVKT trả kết quả sau ngày ra viện (Mẫu 05)' },
    { key: 'ICD10_PL1_TT25', label: 'Bệnh dài ngày Phụ lục I TT25/2025' },
];

export interface ExcelOperatorOption {
    value: ExcelConditionOperator;
    label: string;
    needsValue?: boolean;
    needsValuesList?: boolean;
    needsCatalog?: boolean;
    needsCompareCol?: boolean;
    supportsSplitTokens?: boolean;
}

export const EXCEL_OPERATOR_OPTIONS: ExcelOperatorOption[] = [
    { value: 'IS_EMPTY_OR_MINUS_ONE', label: 'Rỗng / Null / -1' },
    { value: 'IS_EMPTY', label: 'Rỗng / Null (chỉ trống)' },
    { value: 'NOT_EMPTY', label: 'Khác rỗng (có dữ liệu)' },
    { value: 'IN_CATALOG', label: 'Thuộc Danh mục hệ thống', needsCatalog: true, supportsSplitTokens: true },
    { value: 'NOT_IN_CATALOG', label: 'Không thuộc Danh mục hệ thống', needsCatalog: true, supportsSplitTokens: true },
    { value: 'EQUALS', label: 'Bằng giá trị (=)', needsValue: true },
    { value: 'NOT_EQUALS', label: 'Khác giá trị (!=)', needsValue: true },
    { value: 'IN_LIST', label: 'Nằm trong danh sách tự nhập', needsValuesList: true, supportsSplitTokens: true },
    { value: 'NOT_IN_LIST', label: 'Không nằm trong danh sách tự nhập', needsValuesList: true, supportsSplitTokens: true },
    { value: 'CONTAINS', label: 'Chứa chuỗi', needsValue: true },
    { value: 'NOT_CONTAINS', label: 'Không chứa chuỗi', needsValue: true },
    { value: 'LT_COL', label: 'Nhỏ hơn giá trị Cột khác (<)', needsCompareCol: true },
    { value: 'LTE_COL', label: 'Nhỏ hơn hoặc bằng Cột khác (<=)', needsCompareCol: true },
    { value: 'GT_COL', label: 'Lớn hơn giá trị Cột khác (>)', needsCompareCol: true },
    { value: 'GTE_COL', label: 'Lớn hơn hoặc bằng Cột khác (>=)', needsCompareCol: true },
];

export interface ExcelRowRulePreset {
    key: string;
    title: string;
    name: string;
    conditionLogic: 'AND' | 'OR';
    conditions: ExcelRowCondition[];
    errorMessage: string;
}

export const EXCEL_ROW_RULE_PRESETS: ExcelRowRulePreset[] = [
    {
        key: 'MA_MAY_EMPTY_FOR_REQUIRED',
        title: 'Mẫu 1: DV Mẫu 05 yêu cầu mã máy nhưng MA_MAY rỗng / -1',
        name: 'Kiểm tra MA_MAY rỗng hoặc -1 (DVKT bắt buộc Mẫu 05)',
        conditionLogic: 'AND',
        conditions: [
            {
                colName: 'MA_DICH_VU',
                operator: 'IN_CATALOG',
                catalogKey: 'Mau05_REQUIRE_MACHINE',
                splitTokens: false,
            },
            {
                colName: 'MA_MAY',
                operator: 'IS_EMPTY_OR_MINUS_ONE',
            },
        ],
        errorMessage: 'DVKT {MA_DICH_VU} bắt buộc có Mã máy theo Mẫu 05 nhưng MA_MAY đang rỗng hoặc -1 ({MA_MAY})',
    },
    {
        key: 'MA_MAY_NOT_IN_MAU06',
        title: 'Mẫu 2: MA_MAY không tồn tại trong Danh mục Mẫu 06/TB (kiểm tra từng mã)',
        name: 'Kiểm tra MA_MAY không tồn tại trong Danh mục Thiết bị (Mẫu 06/TB)',
        conditionLogic: 'AND',
        conditions: [
            {
                colName: 'MA_MAY',
                operator: 'NOT_EMPTY',
            },
            {
                colName: 'MA_MAY',
                operator: 'NOT_EQUALS',
                value: '-1',
            },
            {
                colName: 'MA_MAY',
                operator: 'NOT_IN_CATALOG',
                catalogKey: 'Mau06_MA_MAY',
                splitTokens: true,
            },
        ],
        errorMessage: 'Mã máy [{MA_MAY}] (lỗi: {INVALID_TOKENS}) của DV {MA_DICH_VU} không tồn tại trong Danh mục Thiết bị (Mẫu 06/TB)',
    },
    {
        key: 'NGAY_KQ_LT_NGAY_TH_YL',
        title: 'Mẫu 3: So sánh NGAY_KQ nhỏ hơn NGAY_TH_YL',
        name: 'NGAY_KQ nhỏ hơn NGAY_TH_YL',
        conditionLogic: 'AND',
        conditions: [
            {
                colName: 'NGAY_KQ',
                operator: 'LT_COL',
                compareCol: 'NGAY_TH_YL',
            },
        ],
        errorMessage: 'NGAY_KQ ({NGAY_KQ}) nhỏ hơn NGAY_TH_YL ({NGAY_TH_YL})',
    },
];

export function findColumnIndex(colName: string | undefined, headers: string[]): number {
    if (!colName) return -1;
    const target = String(colName).trim().toLowerCase();
    if (!target) return -1;
    return headers.findIndex(h => h && String(h).trim().toLowerCase() === target);
}

export function getRequiredColumnsForRowRule(rule: ExcelRowRuleSpec): string[] {
    const cols = new Set<string>();
    const conditions = Array.isArray(rule.conditions) ? rule.conditions : [];
    for (const cond of conditions) {
        if (cond.colName && cond.colName.trim()) cols.add(cond.colName.trim());
        if (cond.compareCol && cond.compareCol.trim()) cols.add(cond.compareCol.trim());
    }
    return Array.from(cols);
}

export function getRequiredCatalogKeysForRowRules(rules: ExcelRowRuleSpec[]): string[] {
    const keys = new Set<string>();
    for (const rule of rules) {
        if (rule.ruleKind !== 'ROW_CHECK') continue;
        const conditions = Array.isArray(rule.conditions) ? rule.conditions : [];
        for (const cond of conditions) {
            if ((cond.operator === 'IN_CATALOG' || cond.operator === 'NOT_IN_CATALOG') && cond.catalogKey) {
                keys.add(cond.catalogKey);
            }
        }
    }
    return Array.from(keys);
}

export function normalizeCatalogDataMap(rawMap: Record<string, string[] | Set<string>>): Record<string, Set<string>> {
    const normalized: Record<string, Set<string>> = {};
    for (const [key, list] of Object.entries(rawMap || {})) {
        const set = new Set<string>();
        const iter = list instanceof Set ? Array.from(list) : Array.isArray(list) ? list : [];
        for (const val of iter) {
            if (val === null || val === undefined) continue;
            const s = String(val).trim().toUpperCase();
            if (s) set.add(s);
        }
        normalized[key] = set;
    }
    return normalized;
}

export function splitMultiValueTokens(rawVal: unknown): string[] {
    if (rawVal === null || rawVal === undefined) return [];
    return String(rawVal)
        .split(/[;,|\n]+/)
        .map(s => s.trim())
        .filter(Boolean);
}

function isEmptyRaw(rawVal: unknown): boolean {
    if (rawVal === null || rawVal === undefined) return true;
    const s = String(rawVal).trim();
    return s === '' || s.toLowerCase() === 'null';
}

function isEmptyOrMinusOneRaw(rawVal: unknown): boolean {
    if (isEmptyRaw(rawVal)) return true;
    const s = String(rawVal).trim();
    return s === '-1';
}

function compareTwoValues(valA: unknown, valB: unknown): number | null {
    if (isEmptyRaw(valA) || isEmptyRaw(valB)) return null;

    // Ưu tiên so sánh ngày giờ nếu cả hai đều parse được hợp lệ
    if (!(typeof valA === 'number' && valA < 10000) && !(typeof valB === 'number' && valB < 10000)) {
        const dA = parseDateStr(valA);
        const dB = parseDateStr(valB);
        if (dA && dB) {
            return dA.getTime() - dB.getTime();
        }
    }

    const numA = Number(String(valA).replace(/,/g, '').trim());
    const numB = Number(String(valB).replace(/,/g, '').trim());
    if (!isNaN(numA) && !isNaN(numB)) {
        return numA - numB;
    }

    return String(valA).trim().localeCompare(String(valB).trim());
}

interface SingleConditionEvalResult {
    matched: boolean;
    invalidTokens: string[];
}

function evaluateSingleCondition(
    row: Record<string | number, unknown>,
    headers: string[],
    cond: ExcelRowCondition,
    catalogs: Record<string, Set<string>>
): SingleConditionEvalResult {
    const colIdx = findColumnIndex(cond.colName, headers);
    if (colIdx === -1) {
        return { matched: false, invalidTokens: [] };
    }

    const rawVal = row[colIdx];
    const strVal = isEmptyRaw(rawVal) ? '' : String(rawVal).trim();
    const upperVal = strVal.toUpperCase();

    switch (cond.operator) {
        case 'IS_EMPTY':
            return { matched: isEmptyRaw(rawVal), invalidTokens: [] };

        case 'IS_EMPTY_OR_MINUS_ONE':
            return { matched: isEmptyOrMinusOneRaw(rawVal), invalidTokens: [] };

        case 'NOT_EMPTY':
            return { matched: !isEmptyRaw(rawVal), invalidTokens: [] };

        case 'EQUALS': {
            const target = String(cond.value ?? '').trim().toUpperCase();
            return { matched: upperVal === target, invalidTokens: [] };
        }

        case 'NOT_EQUALS': {
            const target = String(cond.value ?? '').trim().toUpperCase();
            return { matched: upperVal !== target, invalidTokens: [] };
        }

        case 'CONTAINS': {
            const target = String(cond.value ?? '').trim().toUpperCase();
            return { matched: Boolean(target) && upperVal.includes(target), invalidTokens: [] };
        }

        case 'NOT_CONTAINS': {
            const target = String(cond.value ?? '').trim().toUpperCase();
            return { matched: Boolean(target) && !upperVal.includes(target), invalidTokens: [] };
        }

        case 'IN_CATALOG':
        case 'NOT_IN_CATALOG': {
            const catalogSet = cond.catalogKey ? catalogs[cond.catalogKey] : undefined;
            if (!catalogSet || catalogSet.size === 0) {
                return { matched: false, invalidTokens: [] };
            }
            const shouldSplit = cond.splitTokens !== false;
            const tokens = shouldSplit ? splitMultiValueTokens(rawVal) : strVal ? [strVal] : [];
            if (tokens.length === 0) {
                return { matched: false, invalidTokens: [] };
            }

            if (cond.operator === 'IN_CATALOG') {
                const matched = tokens.some(t => catalogSet.has(t.toUpperCase()));
                return { matched, invalidTokens: [] };
            } else {
                // NOT_IN_CATALOG: kiểm tra từng token; chỉ cần 1 token không thuộc danh mục là báo lỗi
                const invalidTokens = tokens.filter(t => !catalogSet.has(t.toUpperCase()));
                return {
                    matched: invalidTokens.length > 0,
                    invalidTokens,
                };
            }
        }

        case 'IN_LIST':
        case 'NOT_IN_LIST': {
            const listSet = new Set(
                (cond.values || [])
                    .flatMap(v => splitMultiValueTokens(v))
                    .map(v => v.toUpperCase())
            );
            if (listSet.size === 0) return { matched: false, invalidTokens: [] };
            const shouldSplit = cond.splitTokens !== false;
            const tokens = shouldSplit ? splitMultiValueTokens(rawVal) : strVal ? [strVal] : [];
            if (tokens.length === 0) return { matched: false, invalidTokens: [] };

            if (cond.operator === 'IN_LIST') {
                return { matched: tokens.some(t => listSet.has(t.toUpperCase())), invalidTokens: [] };
            } else {
                const invalidTokens = tokens.filter(t => !listSet.has(t.toUpperCase()));
                return { matched: invalidTokens.length > 0, invalidTokens };
            }
        }

        case 'LT_COL':
        case 'LTE_COL':
        case 'GT_COL':
        case 'GTE_COL': {
            const compareIdx = findColumnIndex(cond.compareCol, headers);
            if (compareIdx === -1) return { matched: false, invalidTokens: [] };
            const diff = compareTwoValues(rawVal, row[compareIdx]);
            if (diff === null) return { matched: false, invalidTokens: [] };

            if (cond.operator === 'LT_COL') return { matched: diff < 0, invalidTokens: [] };
            if (cond.operator === 'LTE_COL') return { matched: diff <= 0, invalidTokens: [] };
            if (cond.operator === 'GT_COL') return { matched: diff > 0, invalidTokens: [] };
            return { matched: diff >= 0, invalidTokens: [] };
        }

        default:
            return { matched: false, invalidTokens: [] };
    }
}

export function formatExcelRowErrorMessage(
    rule: ExcelRowRuleSpec,
    row: Record<string | number, unknown>,
    headers: string[],
    invalidTokens: string[]
): string {
    const template = (rule.errorMessage || '').trim();
    if (!template) {
        return invalidTokens.length > 0
            ? `${rule.name} (Không hợp lệ: ${invalidTokens.join(', ')})`
            : rule.name;
    }

    let msg = template.replace(/\{INVALID_TOKENS\}/gi, invalidTokens.join(', ') || '');
    msg = msg.replace(/\{([^}]+)\}/g, (_match, rawCol) => {
        const colIdx = findColumnIndex(String(rawCol), headers);
        if (colIdx === -1) return `{${rawCol}}`;
        const val = row[colIdx];
        if (val instanceof Date) return val.toLocaleString('vi-VN');
        return val === null || val === undefined || String(val).trim() === '' ? '(trống)' : String(val);
    });
    return msg;
}

export interface RowRuleEvaluationOutput {
    violated: boolean;
    message: string;
    invalidTokens: string[];
}

/**
 * Đánh giá 1 quy tắc ROW_CHECK trên 1 dòng Excel
 */
export function evaluateExcelRowRule(
    row: Record<string | number, unknown>,
    headers: string[],
    rule: ExcelRowRuleSpec,
    catalogs: Record<string, Set<string>>
): RowRuleEvaluationOutput {
    const conditions = Array.isArray(rule.conditions) ? rule.conditions : [];
    if (conditions.length === 0) {
        return { violated: false, message: '', invalidTokens: [] };
    }

    const logic = String(rule.conditionLogic || 'AND').toUpperCase() === 'OR' ? 'OR' : 'AND';
    const invalidTokensSet = new Set<string>();

    if (logic === 'AND') {
        for (const cond of conditions) {
            const res = evaluateSingleCondition(row, headers, cond, catalogs);
            if (!res.matched) {
                return { violated: false, message: '', invalidTokens: [] };
            }
            res.invalidTokens.forEach(t => invalidTokensSet.add(t));
        }
        const invalidTokens = Array.from(invalidTokensSet);
        return {
            violated: true,
            message: formatExcelRowErrorMessage(rule, row, headers, invalidTokens),
            invalidTokens,
        };
    } else {
        let anyMatched = false;
        for (const cond of conditions) {
            const res = evaluateSingleCondition(row, headers, cond, catalogs);
            if (res.matched) {
                anyMatched = true;
                res.invalidTokens.forEach(t => invalidTokensSet.add(t));
            }
        }
        if (!anyMatched) {
            return { violated: false, message: '', invalidTokens: [] };
        }
        const invalidTokens = Array.from(invalidTokensSet);
        return {
            violated: true,
            message: formatExcelRowErrorMessage(rule, row, headers, invalidTokens),
            invalidTokens,
        };
    }
}

