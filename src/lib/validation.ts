import { HosoRecord, XMLGroup, getXmlDataList } from './xml';
import { calculateBedDaysForRecord, parseAllowedMaNhom, parseExcludedMaBenh } from '@/app/(modules)/xml-checker/_components/bedDaysCalculator';
import { auditBhytRatesForRecord, auditNhanThuocTheoHenForRecord, auditDoiTuong113RateForRecord } from '@/app/(modules)/xml-checker/_components/bhytRateCalculator';
import { auditKcbTypeForRecord, loadKcbAuditOptionsFromStorage } from '@/app/(modules)/xml-checker/_components/kcbTypeCalculator';
import { auditDoiTuongKcbForRecord, loadDoiTuongAuditOptionsFromStorage } from '@/app/(modules)/xml-checker/_components/doiTuongKcbCalculator';
import { splitMachineCodes } from './machineCodeHelper';

export type RuleType = 'Xuất toán' | 'Cảnh báo';

export interface ValidationRule {
    id: string;
    active: boolean;
    type: RuleType;
    xmlType: string;
    field?: string;
    name: string;
    description?: string;
    code: string; // The evaluation logic
    mathExpression?: string; // Optional: Code for mathematical calculation
    checkNotNull?: boolean; // Optional: Check if field is not null
    conditionField?: string; // Optional: Field to check condition on
    conditionValue?: string; // Optional: Comma-separated values for the condition field
    conditionMaDichVu?: string; // Optional: Field name for service code
    conditionMaDichVuValue?: string; // Optional: Comma-separated values for service code
    excludeConditionField?: string; // Optional: Field to check exclusion condition on
    excludeConditionValue?: string; // Optional: Comma-separated values for exclusion
    errorMessage?: string; // Optional: Custom error message to display
    isGroupCount?: boolean; // Add Group Count Flag
    minCountVal?: number | null; // Min occurrences (e.g. > 1 -> min = 2, or maxCount)
    maxCountVal?: number | null; // Max occurrences allowed
}

export interface ValidationResult {
    ruleId: string;
    ruleName: string;
    type: RuleType;
    xmlType: string;
    field?: string;
    message: string;
    isError: boolean;
    index?: number; // Row index for list items
}

const XML_LIST_PATHS: Record<string, string> = {
    'XML1': 'TONG_HOP',
    'XML2': 'CHITIEU_CHITIET_THUOC.DSACH_CHI_TIET_THUOC.CHI_TIET_THUOC',
    'XML3': 'CHITIEU_CHITIET_DVKT_VTYT.DSACH_CHI_TIET_DVKT.CHI_TIET_DVKT',
    'XML4': 'CHITIEU_CHITIET_DICHVUCANLAMSANG.DSACH_CHI_TIET_CLS.CHI_TIET_CLS',
    'XML5': 'CHITIEU_CHITIET_DIENBIENLAMSANG.DSACH_CHI_TIET_DIEN_BIEN_BENH.CHI_TIET_DIEN_BIEN_BENH',
    'XML7': 'CHITIEU_DU_LIEU_GIAY_RA_VIEN.GIAY_RA_VIEN',
    'XML9': 'CHITIEU_DU_LIEU_GIAY_CHUNG_SINH.DSACH_GIAYCHUNGSINH.DU_LIEU_GIAY_CHUNG_SINH',
    'XML10': 'TRUE',
    'XML11': 'TRUE',
    'XML13': 'TRUE',
    'XML14': 'TRUE',
    'XML15': 'TRUE'
};

/**
 * A basic validation engine that evaluates rules against a HosoRecord.
 * Rules can reference different XML groups.
 */
export class ValidationEngine {
    private rules: ValidationRule[] = [];
    private masterData: Record<string, Set<string>> = {};
    private allRecords: HosoRecord[] = [];
    private _priceMapCache: Map<string, Set<number>> | null = null;
    private _mismatchMaps: Record<string, Map<string, string>> = {};
    private _priceMismatchMaps: Record<string, Map<string, Set<string>>> = {};
    private externalContext: Record<string, any> = {};
    private dynamicMessage: string | null = null;
    private currentRecord: HosoRecord | null = null;
    private currentRule: ValidationRule | null = null;

    constructor(rules: ValidationRule[] = [], masterData: Record<string, Set<string>> = {}) {
        this.rules = rules;
        this.masterData = masterData;
    }

    public setContextRecords(records: HosoRecord[]) {
        this.allRecords = records;
    }

    public setExternalContext(context: Record<string, any>) {
        this.externalContext = context;
    }

    private resolvePathValues(record: HosoRecord, path: string): any[] {
        const parts = path.trim().split('.');
        if (parts.length === 1) {
            return [record.summary?.[path]];
        }
        const xmlType = parts[0];
        const field = parts[1];
        if (xmlType === 'XML1') return [record.summary?.[field]];
        
        const group = record.groups.find(g => g.type === xmlType);
        if (!group) return [];
        const list = getXmlDataList(group);
        if (!list || !Array.isArray(list)) return [];
        
        return list.map(item => item[field]).filter(v => v !== undefined && v !== null);
    }

    setRules(rules: ValidationRule[]) {
        this.rules = rules;
    }

    validate(record: HosoRecord): ValidationResult[] {
        this.currentRecord = record;
        const results: ValidationResult[] = [];
        const activeRules = this.rules.filter(r => r.active);

        // Create a root context with all XML data available
        const rootContext: Record<string, any> = {};
        record.groups.forEach(g => {
            if (g.type === 'XML1' && g.data?.TONG_HOP) {
                rootContext[g.type] = g.data.TONG_HOP;
            } else {
                rootContext[g.type] = g.data;
            }
        });

        // Merge external context (e.g. icd10Map, department rules)
        Object.assign(rootContext, this.externalContext);

        // Add shortcuts for strict XML structure if needed, or helper to get list

        activeRules.forEach(rule => {
            this.currentRule = rule;
            try {
                // Determine if this rule targets a list type and needs iteration
                const targetXmlType = rule.xmlType?.startsWith('XML') ? (rule.xmlType.split('_')[0] || rule.xmlType) : (rule.xmlType || 'XML1');
                const listPath = XML_LIST_PATHS[targetXmlType] || XML_LIST_PATHS[rule.xmlType];

                if (targetXmlType === 'XML1' || !listPath) {
                    // Nếu không phải XML1 và dữ liệu của XML này hoàn toàn trống -> Bỏ qua không kiểm tra
                    if (targetXmlType !== 'XML1') {
                        const xmlData = rootContext[targetXmlType] || rootContext[rule.xmlType];
                        if (!xmlData || (typeof xmlData === 'object' && Object.keys(xmlData).length === 0) || (typeof xmlData === 'string' && xmlData.trim() === '')) {
                            return; // Skip rule
                        }
                    }

                    // Single object validation (XML1 or others)
                    // Merge fields from the specific XML type into top level
                    let xmlDataForContext = rootContext[targetXmlType] || rootContext[rule.xmlType] || {};
                    if (xmlDataForContext && typeof xmlDataForContext === 'object') {
                        const keys = Object.keys(xmlDataForContext);
                        // Unwrap if it has exactly one child object (e.g. CHI_TIEU_DU_LIEU_TOM_TAT_HO_SO_BENH_AN)
                        if (keys.length === 1 && typeof xmlDataForContext[keys[0]] === 'object' && !Array.isArray(xmlDataForContext[keys[0]])) {
                            xmlDataForContext = xmlDataForContext[keys[0]];
                        }
                    }

                    let context = {
                        ...rootContext,
                        ...xmlDataForContext
                    };

                    const isBedDaysRule = rule.code?.includes('CHECK_BED_DAYS') || rule.code?.includes('CHECK_BED_DAYS_DAYCARE') || rule.id === 'rule_bed_days_audit' || rule.id === 'rule_bed_days_daycare_audit';
                    const isBhytRateRule = rule.code?.includes('CHECK_TYLE_TT_BHYT') || rule.id === 'rule_bhyt_rate_audit';
                    const isNhanThuocTheoHenRule = rule.code?.includes('CHECK_NHAN_THUOC_THEO_HEN') || rule.id === 'rule_nhan_thuoc_theo_hen_audit';
                    const isDoiTuong113Rule = rule.code?.includes('CHECK_DOITUONG_113_RATE') || rule.id === 'rule_doituong_113_rate_audit';
                    const isLoaiKcbTt25Rule = rule.code?.includes('CHECK_LOAI_KCB_TT25') || rule.id === 'rule_loai_kcb_tt25_audit';
                    const isDoiTuongPl5Rule = rule.code?.includes('CHECK_DOITUONG_KCB_PL5') || rule.id === 'rule_doituong_kcb_pl5_audit';

                    if (!isBedDaysRule && !isBhytRateRule && !isNhanThuocTheoHenRule && !isDoiTuong113Rule && !isLoaiKcbTt25Rule && !isDoiTuongPl5Rule && rule.conditionField && rule.conditionValue) {
                        const parts = rule.conditionField.split('.');
                        let conditionVal: any = context;
                        for(const part of parts) {
                            if (conditionVal === undefined || conditionVal === null) break;
                            if (conditionVal[part] !== undefined) {
                                conditionVal = conditionVal[part];
                            } else {
                                const actualKey = Object.keys(conditionVal).find(k => k.toLowerCase() === part.toLowerCase());
                                if (actualKey) {
                                    conditionVal = conditionVal[actualKey];
                                } else {
                                    conditionVal = undefined;
                                }
                            }
                        }

                        const allowedValues = rule.conditionValue.split(/[;,\n]+/).map((s: string) => s.trim());
                        const valStr = this.getDataValue(conditionVal);

                        if (!valStr || !allowedValues.includes(valStr)) {
                            return; // Bỏ qua, điều kiện không thỏa mãn
                        }
                    }

                    if (!isBedDaysRule && !isBhytRateRule && !isNhanThuocTheoHenRule && !isDoiTuong113Rule && !isDoiTuongPl5Rule && rule.excludeConditionField && rule.excludeConditionValue) {
                        let excludeVal = context[rule.excludeConditionField];
                        if (excludeVal === undefined) {
                            const actualKey = Object.keys(context).find(k => k.toLowerCase() === rule.excludeConditionField?.toLowerCase());
                            if (actualKey) excludeVal = context[actualKey];
                        }
                        const excludedValues = rule.excludeConditionValue.split(/[;,\n]+/).map((s: string) => s.trim());
                        const valStr = this.getDataValue(excludeVal);
                        if (valStr && excludedValues.includes(valStr)) return;
                    }

                    // Xử lý chuyên biệt cho Rule Kiểm soát Tỷ lệ thanh toán BHYT
                    // Phân bổ lỗi về cả XML1 (tổng quan) và từng dòng cụ thể của XML2 / XML3
                    if (isBhytRateRule) {
                        const audit = auditBhytRatesForRecord(record);
                        if (audit.isError) {
                            // 1. Kết quả tổng quan trên XML1 (hiển thị trên danh sách hồ sơ & báo cáo xuất toán)
                            const summaryMsg = audit.detailedReason
                                ? `${audit.summaryMessage}. ${audit.detailedReason}`
                                : audit.summaryMessage;
                            results.push({
                                ruleId: rule.id,
                                ruleName: rule.name,
                                type: rule.type,
                                xmlType: 'XML1',
                                field: 'MA_THE_BHYT',
                                message: summaryMsg,
                                isError: rule.type === 'Xuất toán'
                            });

                            // 2. Kết quả chi tiết cho TỪNG DÒNG lỗi ở XML2 (Thuốc) và XML3 (DVKT & Vật tư)
                            audit.errors.forEach(err => {
                                if (err.xmlType === 'XML2' || err.xmlType === 'XML3') {
                                    results.push({
                                        ruleId: rule.id,
                                        ruleName: rule.name,
                                        type: rule.type,
                                        xmlType: err.xmlType,
                                        field: err.field || 'TYLE_TT_BH',
                                        message: err.message,
                                        isError: rule.type === 'Xuất toán',
                                        index: err.index
                                    });
                                }
                            });
                        }
                        return;
                    }

                    // Xử lý chuyên biệt cho Rule Nhận thuốc theo hẹn (MA_LOAI_KCB = 07)
                    // Phân bổ lỗi về cả XML1 (tổng quan) và từng dòng chi tiết của XML3 (bôi đỏ DVKT vi phạm)
                    if (isNhanThuocTheoHenRule) {
                        const audit = auditNhanThuocTheoHenForRecord(record);
                        if (audit.isError) {
                            // 1. Kết quả tổng quan trên XML1
                            const summaryMsg = audit.detailedReason
                                ? `${audit.summaryMessage}. ${audit.detailedReason}`
                                : audit.summaryMessage;
                            results.push({
                                ruleId: rule.id,
                                ruleName: rule.name,
                                type: rule.type,
                                xmlType: 'XML1',
                                field: 'MA_LOAI_KCB',
                                message: summaryMsg,
                                isError: rule.type === 'Xuất toán'
                            });

                            // 2. Kết quả chi tiết cho từng dòng XML3 vi phạm
                            audit.xml3Violations.forEach(item => {
                                results.push({
                                    ruleId: rule.id,
                                    ruleName: rule.name,
                                    type: rule.type,
                                    xmlType: 'XML3',
                                    field: 'MA_DICH_VU',
                                    message: item.message,
                                    isError: rule.type === 'Xuất toán',
                                    index: item.index
                                });
                            });
                        }
                        return;
                    }

                    // Xử lý chuyên biệt cho Rule Đối tượng 1.13 chỉ được hưởng 50% (cấm >= 80%)
                    // Phân bổ lỗi về cả XML1 (tổng quan) và từng dòng chi tiết của XML2 / XML3
                    if (isDoiTuong113Rule) {
                        const audit = auditDoiTuong113RateForRecord(record);
                        if (audit.isError) {
                            // 1. Kết quả tổng quan trên XML1
                            const summaryMsg = audit.detailedReason
                                ? `${audit.summaryMessage}. ${audit.detailedReason}`
                                : audit.summaryMessage;
                            results.push({
                                ruleId: rule.id,
                                ruleName: rule.name,
                                type: rule.type,
                                xmlType: 'XML1',
                                field: 'MA_DOITUONG_KCB',
                                message: summaryMsg,
                                isError: rule.type === 'Xuất toán'
                            });

                            // 2. Kết quả chi tiết cho từng dòng vi phạm ở XML2 và XML3
                            audit.violations.forEach(v => {
                                results.push({
                                    ruleId: rule.id,
                                    ruleName: rule.name,
                                    type: rule.type,
                                    xmlType: v.xmlType,
                                    field: v.field || 'MUC_HUONG',
                                    message: v.message,
                                    isError: rule.type === 'Xuất toán',
                                    index: v.index
                                });
                            });
                        }
                        return;
                    }

                    // Xử lý chuyên biệt cho Rule Rà soát Mã đối tượng KCB (Phụ lục 5 & QĐ 3276)
                    // Báo tổng hợp trên XML1 và đẩy chi tiết từng dòng sai MUC_HUONG về XML2 / XML3
                    if (isDoiTuongPl5Rule) {
                        const pl2Set = this.masterData?.['ICD10_PL2_TT01'];
                        const pl1Set = this.masterData?.['ICD10_PL1_TT25'];
                        const opts = { ...loadDoiTuongAuditOptionsFromStorage(), checkDrugDelivery07: false };
                        const audit = auditDoiTuongKcbForRecord(record, pl2Set, pl1Set, opts);
                        if (audit.isError) {
                            results.push({
                                ruleId: rule.id,
                                ruleName: rule.name,
                                type: rule.type,
                                xmlType: 'XML1',
                                field: rule.field || 'MA_DOITUONG_KCB',
                                message: audit.summaryReason || rule.errorMessage || rule.name,
                                isError: rule.type === 'Xuất toán'
                            });
                            if (opts.checkBenefitRate && audit.mucHuongViolations && audit.mucHuongViolations.length > 0) {
                                audit.mucHuongViolations.forEach(v => {
                                    results.push({
                                        ruleId: rule.id,
                                        ruleName: rule.name,
                                        type: rule.type,
                                        xmlType: v.xmlType,
                                        field: v.field || 'MUC_HUONG',
                                        message: v.message,
                                        isError: rule.type === 'Xuất toán',
                                        index: v.index
                                    });
                                });
                            }
                        }
                        return;
                    }

                    let isError = false;

                    if (rule.code && rule.code.trim()) {
                        this.dynamicMessage = null;
                        isError = this.evaluateRuleCode(rule.code, context);
                    }

                    if (!isError && rule.mathExpression && rule.mathExpression.trim()) {
                        try {
                            isError = this.evaluateMath(rule.mathExpression, context);
                        } catch (e) {
                            isError = false;
                        }
                    }

                    const hasExplicitCodeForField = Boolean(
                        (rule.code && rule.field && rule.code.includes(rule.field)) ||
                        (rule.mathExpression && rule.field && rule.mathExpression.includes(rule.field))
                    );

                    if (!isError && rule.checkNotNull && rule.field && !hasExplicitCodeForField) {
                        const val = context[rule.field];
                        if (val === undefined || val === null || String(val).trim() === '') isError = true;
                    }

                    if (isError) {
                        results.push(this.createResult(rule, undefined, undefined, context));
                    }
                } else {
                    // List validation (XML2, 3, 4, 5)
                    // Find the group
                    const group = record.groups.find(g => g.type === targetXmlType || g.type === rule.xmlType);
                    const list = getXmlDataList(group);

                    // const rawData = rootContext[rule.xmlType];
                    // const list = this.getListData(rawData, listPath);

                    if (list && Array.isArray(list)) {
                        if (rule.isGroupCount) {
                            let matchCount = 0;
                            const debugMatchedRows: number[] = [];

                            list.forEach((item, index) => {
                                // Check Generic Condition if specified
                                if (rule.conditionField && rule.conditionValue) {
                                    let conditionVal = item[rule.conditionField];
                                    if (conditionVal === undefined) {
                                        const actualKey = Object.keys(item).find(k => k.toLowerCase() === rule.conditionField?.toLowerCase());
                                        if (actualKey) conditionVal = item[actualKey];
                                    }
                                    const allowedValues = rule.conditionValue.split(',').map((s: string) => s.trim());
                                    const valStr = conditionVal !== null && conditionVal !== undefined ? String(conditionVal).trim() : '';
                                    if (!valStr || !allowedValues.includes(valStr)) return;
                                }

                                if (rule.conditionMaDichVuValue) {
                                    const fieldToCheck = rule.conditionMaDichVu || 'MA_DICH_VU';
                                    let conditionVal = item[fieldToCheck];
                                    const allowedValues = rule.conditionMaDichVuValue.split(/[;,\n]+/).map((s: string) => s.trim());
                                    const valStr = this.getDataValue(conditionVal);
                                    if (!valStr || !allowedValues.includes(valStr)) return;
                                }

                                if (rule.excludeConditionField && rule.excludeConditionValue) {
                                    let excludeVal = item[rule.excludeConditionField];
                                    if (excludeVal === undefined) {
                                        const actualKey = Object.keys(item).find(k => k.toLowerCase() === rule.excludeConditionField?.toLowerCase());
                                        if (actualKey) excludeVal = item[actualKey];
                                    }
                                    const excludedValues = rule.excludeConditionValue.split(/[;,\n]+/).map((s: string) => s.trim());
                                    const valStr = this.getDataValue(excludeVal);
                                    if (valStr && excludedValues.includes(valStr)) return;
                                }

                                const itemContext = {
                                    ...rootContext,
                                    [rule.xmlType]: item,
                                    'XML': item,
                                    '__CURRENT_LIST__': list
                                };
                                const extendedContext = { ...itemContext, ...item };

                                let isMatch = true;
                                if (rule.code && rule.code.trim()) {
                                    this.dynamicMessage = null;
                                    // For Group Count, code evaluation = true means it MATCHES the condition to be counted
                                    isMatch = this.evaluateRuleCode(rule.code, extendedContext);
                                }

                                if (isMatch && rule.mathExpression && rule.mathExpression.trim()) {
                                    try {
                                        isMatch = this.evaluateMath(rule.mathExpression, extendedContext);
                                    } catch (e) {
                                        isMatch = false;
                                    }
                                }

                                if (isMatch) {
                                    matchCount++;
                                    debugMatchedRows.push(index + 1);
                                }
                            });

                            let isError = false;
                            if (rule.minCountVal !== undefined && rule.minCountVal !== null) {
                                if (matchCount < rule.minCountVal) isError = true;
                            }
                            if (rule.maxCountVal !== undefined && rule.maxCountVal !== null) {
                                if (matchCount > rule.maxCountVal) isError = true;
                            }

                            if (isError) {
                                // Thay vì tạo 1 result gộp, ta tạo result cho TỪNG dòng đã match
                                // Để UI có thể map và hiển thị lên bảng (cần index list)
                                debugMatchedRows.forEach(rowIndex => {
                                    const debugMsg = `(Cảnh báo số lượng vi phạm hạn mức cấu hình: ${matchCount})`;
                                    const rowCtx = list[rowIndex - 1] ? { ...rootContext, ...list[rowIndex - 1] } : rootContext;
                                    results.push(this.createResult(rule, rowIndex - 1, debugMsg, rowCtx)); // rowIndex was 1-indexed, convert back to 0-indexed
                                });
                                // Nếu đếm ra 0 bản ghi nhưng MinCount = 1 (Tức là thiếu) -> Push 1 bản ghi lỗi trắng
                                if (debugMatchedRows.length === 0) {
                                    const debugMsg = `(Hồ sơ không có đủ dữ liệu theo yêu cầu, Số lượng: 0, Yêu cầu tối thiểu: ${rule.minCountVal})`;
                                    results.push(this.createResult(rule, undefined, debugMsg, rootContext));
                                }
                            }
                        } else {
                            list.forEach((item, index) => {
                                // Check Generic Condition if specified
                                if (rule.conditionField && rule.conditionValue) {
                                    let conditionVal = item[rule.conditionField];
                                    if (conditionVal === undefined) {
                                        const actualKey = Object.keys(item).find(k => k.toLowerCase() === rule.conditionField?.toLowerCase());
                                        if (actualKey) conditionVal = item[actualKey];
                                    }

                                    // Support comma-separated list of allowed values
                                    const allowedValues = rule.conditionValue.split(/[;,\n]+/).map((s: string) => s.trim());

                                    // Check if value exists and matches one of the allowed values
                                    // Use this.getDataValue to safely extract the string from objects like { "#text": "15" }
                                    const valStr = this.getDataValue(conditionVal);

                                    if (!valStr || !allowedValues.includes(valStr)) {
                                        if (rule.code && rule.code.includes('BedCatalog')) {
                                            console.log(`[DEBUG] Rule ${rule.id} SKIPPED row ${index} because condition failed. conditionVal: ${JSON.stringify(conditionVal)}, valStr: ${valStr}, allowed: ${allowedValues}`);
                                        }
                                        return;
                                    }
                                }

                                // DEBUG INFO
                                let debugMsg = '';

                                if (rule.conditionMaDichVuValue) {
                                    const fieldToCheck = rule.conditionMaDichVu || 'MA_DICH_VU';
                                    let conditionVal = item[fieldToCheck];

                                    const allowedValues = rule.conditionMaDichVuValue.split(/[;,\n]+/).map((s: string) => s.trim());
                                    const valStr = this.getDataValue(conditionVal);

                                    if (!valStr || !allowedValues.includes(valStr)) {
                                        return;
                                    }
                                }
                                // End check

                                if (rule.excludeConditionField && rule.excludeConditionValue) {
                                    let excludeVal = item[rule.excludeConditionField];
                                    if (excludeVal === undefined) {
                                        const actualKey = Object.keys(item).find(k => k.toLowerCase() === rule.excludeConditionField?.toLowerCase());
                                        if (actualKey) excludeVal = item[actualKey];
                                    }
                                    const excludedValues = rule.excludeConditionValue.split(/[;,\n]+/).map((s: string) => s.trim());
                                    const valStr = this.getDataValue(excludeVal);
                                    if (valStr && excludedValues.includes(valStr)) {
                                        return;
                                    }
                                }

                                const itemContext = {
                                    ...rootContext,
                                    [rule.xmlType]: item, // Overwrite the raw list with the specific item for this key
                                    'XML': item, // Generic alias for the current item
                                    '__CURRENT_LIST__': list
                                };

                                const extendedContext = { ...itemContext, ...item }; // Merge item props to top level for convenience

                                let isError = false;

                                if (rule.code && rule.code.trim()) {
                                    this.dynamicMessage = null;
                                    isError = this.evaluateRuleCode(rule.code, extendedContext);
                                    if (rule.code.includes('BedCatalog')) {
                                        console.log(`[DEBUG] Rule ${rule.id} | XMLType: ${rule.xmlType} | row index: ${index} | MA_KHOA: ${item.MA_KHOA} | MA_GIUONG: ${item.MA_GIUONG} | isError: ${isError}`);
                                    }
                                }

                                if (!isError && rule.mathExpression && rule.mathExpression.trim()) {
                                    try {
                                        isError = this.evaluateMath(rule.mathExpression, extendedContext);
                                    } catch (e) {
                                        isError = false;
                                    }
                                }

                                const hasExplicitCodeForField = Boolean(
                                    (rule.code && rule.field && rule.code.includes(rule.field)) ||
                                    (rule.mathExpression && rule.field && rule.mathExpression.includes(rule.field))
                                );

                                if (!isError && rule.checkNotNull && rule.field && !hasExplicitCodeForField) {
                                    const val = extendedContext[rule.field];
                                    if (val === undefined || val === null || String(val).trim() === '') isError = true;
                                }

                                if (isError) {
                                    results.push(this.createResult(rule, index, debugMsg, extendedContext));
                                }
                            });
                        }
                    }
                }

            } catch (err) {
                console.error(`Error evaluating rule ${rule.id}:`, err);
            }
        });

        return results;
    }

    private getListData(data: any, path: string): any[] {
        if (!data) return [];
        let current = data;
        const parts = path.split('.');
        for (const part of parts) {
            if (current === undefined || current === null) return [];
            current = current[part];
        }
        const list = Array.isArray(current) ? current : (current ? [current] : []);
        // Filter boolean to match the UI rendering which uses .filter(Boolean)
        // This ensures indices (0, 1, 2...) are consistent between Validator and UI
        return list.filter((item: any) => item);
    }

    public interpolateMessage(template: string, context?: any): string {
        if (!template || !context || !template.includes('{')) return template;
        return template.replace(/\{([a-zA-Z0-9_\.]+)\}/g, (match, fieldPath) => {
            const parts = fieldPath.split('.');
            let val: any = context;
            for (const part of parts) {
                if (val === undefined || val === null) break;
                if (val[part] !== undefined) {
                    val = val[part];
                } else if (typeof val === 'object') {
                    const actualKey = Object.keys(val).find(k => k.toLowerCase() === part.toLowerCase());
                    if (actualKey) val = val[actualKey];
                    else {
                        val = undefined;
                        break;
                    }
                } else {
                    val = undefined;
                    break;
                }
            }
            if (val === undefined || val === null) return match;
            const str = this.getDataValue(val);
            return str !== '' ? str : match;
        });
    }

    private createResult(rule: ValidationRule, index?: number, debugInfo?: string, context?: any): ValidationResult {
        let msg = this.dynamicMessage ? this.dynamicMessage : (rule.errorMessage || rule.name);
        if (context) {
            msg = this.interpolateMessage(msg, context);
        }
        return {
            ruleId: rule.id,
            ruleName: rule.name,
            type: rule.type,
            xmlType: rule.xmlType,
            field: rule.field,
            message: msg + (debugInfo ? ` ${debugInfo}` : ''),
            isError: rule.type === 'Xuất toán',
            index
        };
    }

    // Helper to extract value from simple or complex XML node
    private getDataValue(val: any): string {
        if (val === undefined || val === null) return '';
        if (typeof val === 'object' && val.__cdata !== undefined) return String(val.__cdata).trim();
        // If it's an object but not cdata, it might be text node? 
        // fast-xml-parser usually puts text in #text if attributes exist.
        if (typeof val === 'object' && val['#text'] !== undefined) return String(val['#text']).trim();
        return String(val).trim();
    }

    // Helper: Parse XML Date String (YYYYMMDDHHmm or YYYYMMDD)
    private parseDate(str: any): Date | null {
        if (!str) return null;
        const s = String(str).trim();
        if (s.length === 12) {
            // YYYYMMDDHHmm
            const year = parseInt(s.substring(0, 4));
            const month = parseInt(s.substring(4, 6)) - 1;
            const day = parseInt(s.substring(6, 8));
            const hour = parseInt(s.substring(8, 10));
            const minute = parseInt(s.substring(10, 12));
            return new Date(year, month, day, hour, minute);
        }
        if (s.length === 8) {
            // YYYYMMDD
            const year = parseInt(s.substring(0, 4));
            const month = parseInt(s.substring(4, 6)) - 1;
            const day = parseInt(s.substring(6, 8));
            return new Date(year, month, day);
        }
        // Try standard Date parse
        const d = new Date(s);
        return isNaN(d.getTime()) ? null : d;
    }

    public evaluateRule(rule: ValidationRule, record: HosoRecord): { isMatch: boolean, error?: string, evaluatedMessage?: string } {
        try {
            this.currentRecord = record;
            this.currentRule = rule;
            const rootContext: Record<string, any> = {};
            // ... (keep context setup)
            record.groups.forEach(g => {
                if (g.type === 'XML1' && g.data?.TONG_HOP) {
                    rootContext[g.type] = g.data.TONG_HOP;
                } else {
                    rootContext[g.type] = g.data;
                }
            });
            rootContext['root'] = rootContext;

            const checkLogic = (ctx: any) => {
                let isError = false;

                // 1. Check strict Logic Code
                if (rule.code && rule.code.trim()) {
                    isError = this.evaluateRuleCode(rule.code, ctx, true);
                }

                // 2. Check Math Expression (if present)
                if (!isError && rule.mathExpression && rule.mathExpression.trim()) {
                    try {
                        isError = this.evaluateMath(rule.mathExpression, ctx);
                    } catch (e) {
                        isError = false;
                    }
                }

                const hasExplicitCodeForField = Boolean(
                    (rule.code && rule.field && rule.code.includes(rule.field)) ||
                    (rule.mathExpression && rule.field && rule.mathExpression.includes(rule.field))
                );

                // 3. Check Not Null (if checked)
                if (!isError && rule.checkNotNull && rule.field && !hasExplicitCodeForField) {
                    const val = ctx[rule.field];
                    // USE HELPER HERE
                    const strVal = this.getDataValue(val);
                    if (strVal === '') isError = true;
                }

                return isError;
            };

            const listPath = XML_LIST_PATHS[rule.xmlType];

            if (rule.xmlType === 'XML1' || !listPath) {
                if (rule.xmlType !== 'XML1') {
                    const xmlData = rootContext[rule.xmlType];
                    if (!xmlData || (typeof xmlData === 'object' && Object.keys(xmlData).length === 0) || (typeof xmlData === 'string' && xmlData.trim() === '')) {
                        return { isMatch: false };
                    }
                }

                let xmlDataForContext = rootContext[rule.xmlType] || {};
                if (xmlDataForContext && typeof xmlDataForContext === 'object') {
                    const keys = Object.keys(xmlDataForContext);
                    if (keys.length === 1 && typeof xmlDataForContext[keys[0]] === 'object' && !Array.isArray(xmlDataForContext[keys[0]])) {
                        xmlDataForContext = xmlDataForContext[keys[0]];
                    }
                }

                const context = { ...rootContext, ...xmlDataForContext };

                    if (rule.conditionField && rule.conditionValue) {
                        const parts = rule.conditionField.split('.');
                        let conditionVal: any = context;
                        for(const part of parts) {
                            if (conditionVal === undefined || conditionVal === null) break;
                            if (conditionVal[part] !== undefined) {
                                conditionVal = conditionVal[part];
                            } else {
                                const actualKey = Object.keys(conditionVal).find(k => k.toLowerCase() === part.toLowerCase());
                                if (actualKey) {
                                    conditionVal = conditionVal[actualKey];
                                } else {
                                    conditionVal = undefined;
                                }
                            }
                        }

                        const allowedValues = rule.conditionValue.split(/[;,\n]+/).map((s: string) => s.trim());
                        const valStr = this.getDataValue(conditionVal);

                    if (!valStr || !allowedValues.includes(valStr)) {
                        return { isMatch: false }; // Bỏ qua, điều kiện không thỏa mãn
                    }
                }

                if (rule.excludeConditionField && rule.excludeConditionValue) {
                    let excludeVal = context[rule.excludeConditionField];
                    if (excludeVal === undefined) {
                        const actualKey = Object.keys(context).find(k => k.toLowerCase() === rule.excludeConditionField?.toLowerCase());
                        if (actualKey) excludeVal = context[actualKey];
                    }
                    const excludedValues = rule.excludeConditionValue.split(/[;,\n]+/).map((s: string) => s.trim());
                    const valStr = this.getDataValue(excludeVal);
                    if (valStr && excludedValues.includes(valStr)) {
                        return { isMatch: false };
                    }
                }

                try {
                    const result = checkLogic(context);
                    const evalMsg = result ? this.interpolateMessage(rule.errorMessage || rule.name, context) : undefined;
                    return { isMatch: result, evaluatedMessage: evalMsg };
                } catch (e: any) {
                    return { isMatch: false, error: e.message || String(e) };
                }
            }

            const group = record.groups.find(g => g.type === rule.xmlType);
            const list = getXmlDataList(group);

            if (!list || !Array.isArray(list) || list.length === 0) {
                return { isMatch: false };
            }

            if (rule.isGroupCount) {
                let matchCount = 0;
                for (const item of list) {
                    if (rule.conditionField && rule.conditionValue) {
                        let conditionVal = item[rule.conditionField];
                        if (conditionVal === undefined) {
                            const actualKey = Object.keys(item).find(k => k.toLowerCase() === rule.conditionField?.toLowerCase());
                            if (actualKey) conditionVal = item[actualKey];
                        }
                        const allowedValues = rule.conditionValue.split(/[;,\n]+/).map((s: string) => s.trim());
                        const valStr = this.getDataValue(conditionVal);
                        if (!valStr || !allowedValues.includes(valStr)) continue;
                    }

                    if (rule.conditionMaDichVuValue) {
                        const fieldToCheck = rule.conditionMaDichVu || 'MA_DICH_VU';
                        let conditionVal = item[fieldToCheck];
                        const allowedValues = rule.conditionMaDichVuValue.split(/[;,\n]+/).map((s: string) => s.trim());
                        const valStr = this.getDataValue(conditionVal);
                        if (!valStr || !allowedValues.includes(valStr)) continue;
                    }

                    if (rule.excludeConditionField && rule.excludeConditionValue) {
                        let excludeVal = item[rule.excludeConditionField];
                        if (excludeVal === undefined) {
                            const actualKey = Object.keys(item).find(k => k.toLowerCase() === rule.excludeConditionField?.toLowerCase());
                            if (actualKey) excludeVal = item[actualKey];
                        }
                        const excludedValues = rule.excludeConditionValue.split(/[;,\n]+/).map((s: string) => s.trim());
                        const valStr = this.getDataValue(excludeVal);
                        if (valStr && excludedValues.includes(valStr)) continue;
                    }

                    const itemContext = {
                        ...rootContext,
                        [rule.xmlType]: item,
                        'XML': item,
                        '__CURRENT_LIST__': list,
                        ...item
                    };

                    let isMatch = true;
                    if (rule.code && rule.code.trim()) {
                        isMatch = this.evaluateRuleCode(rule.code, itemContext);
                    }
                    if (isMatch && rule.mathExpression && rule.mathExpression.trim()) {
                        try {
                            isMatch = this.evaluateMath(rule.mathExpression, itemContext);
                        } catch (e) {
                            isMatch = false;
                        }
                    }

                    if (isMatch) matchCount++;
                }

                let isError = false;
                if (rule.minCountVal !== undefined && rule.minCountVal !== null) {
                    if (matchCount < rule.minCountVal) isError = true;
                }
                if (rule.maxCountVal !== undefined && rule.maxCountVal !== null) {
                    if (matchCount > rule.maxCountVal) isError = true;
                }

                if (isError) {
                    const evalMsg = this.interpolateMessage(rule.errorMessage || rule.name, rootContext);
                    return { isMatch: true, error: `Số lượng bản ghi thỏa mãn: ${matchCount}`, evaluatedMessage: evalMsg };
                } else {
                    return { isMatch: false };
                }
            } else {
                for (const item of list) {
                    if (rule.conditionField && rule.conditionValue) {
                        let conditionVal = item[rule.conditionField];
                        if (conditionVal === undefined) {
                            const actualKey = Object.keys(item).find(k => k.toLowerCase() === rule.conditionField?.toLowerCase());
                            if (actualKey) conditionVal = item[actualKey];
                        }
                        // USE HELPER HERE + Split by regex
                        const allowedValues = rule.conditionValue.split(/[;,\n]+/).map((s: string) => s.trim());
                        const valStr = this.getDataValue(conditionVal);

                        if (!valStr || !allowedValues.includes(valStr)) {
                            continue;
                        }
                    }

                    if (rule.conditionMaDichVuValue) {
                        const fieldToCheck = rule.conditionMaDichVu || 'MA_DICH_VU';
                        let conditionVal = item[fieldToCheck];

                        const allowedValues = rule.conditionMaDichVuValue.split(/[;,\n]+/).map((s: string) => s.trim());
                        // USE HELPER HERE
                        const valStr = this.getDataValue(conditionVal);

                        // ONE-TIME DEBUG LOG
                        // if (rule.conditionMaDichVuValue.includes('23.0058.1487') && !allowedValues.includes(valStr)) {
                        //    console.log(`[DEBUG MISMATCH] Rule ${rule.id} expects ${rule.conditionMaDichVuValue}. Got '${valStr}' from ${fieldToCheck}. Allowed: ${JSON.stringify(allowedValues)}`);
                        // }

                        if (!valStr || !allowedValues.includes(valStr)) {
                            continue;
                        }
                    }

                    if (rule.excludeConditionField && rule.excludeConditionValue) {
                        let excludeVal = item[rule.excludeConditionField];
                        if (excludeVal === undefined) {
                            const actualKey = Object.keys(item).find(k => k.toLowerCase() === rule.excludeConditionField?.toLowerCase());
                            if (actualKey) excludeVal = item[actualKey];
                        }
                        const excludedValues = rule.excludeConditionValue.split(/[;,\n]+/).map((s: string) => s.trim());
                        const valStr = this.getDataValue(excludeVal);
                        if (valStr && excludedValues.includes(valStr)) {
                            continue;
                        }
                    }

                    const itemContext = {
                        ...rootContext,
                        [rule.xmlType]: item,
                        'XML': item,
                        '__CURRENT_LIST__': list,
                        ...item
                    };

                    try {
                        if (checkLogic(itemContext)) {
                            const evalMsg = this.interpolateMessage(rule.errorMessage || rule.name, itemContext);
                            return { isMatch: true, evaluatedMessage: evalMsg };
                        }
                    } catch (e: any) {
                        return { isMatch: false, error: `Row error: ${e.message || String(e)}` };
                    }
                }
            }

            return { isMatch: false };

        } catch (error: any) {
            return { isMatch: false, error: error.message || String(error) };
        }
    }

    private evaluateMath(expression: string, context: any): boolean {
        try {
            // Using raw expression without auto-fix
            let expr = expression;

            // Helper: Calculate difference in hours (d1 - d2)
            const diffHours = (d1: any, d2: any): number => {
                const date1 = this.parseDate(d1);
                const date2 = this.parseDate(d2);
                if (!date1 || !date2) return 999999; // Return huge number if invalid dates to avoid false positives in < checks
                const diffMs = date1.getTime() - date2.getTime();
                return diffMs / (1000 * 60 * 60);
            };

            const EXISTS_IN = (listName: string, value: any): boolean => {
                if (!this.masterData || !this.masterData[listName] || value === null || value === undefined) return false;
                const valStr = String(value);
                const trimmed = valStr.trim();
                if (!trimmed) return false;
                const set = this.masterData[listName];

                // 1. Kiểm tra nguyên cả chuỗi trước (Full Match - cả có dấu cách, phân biệt/không phân biệt hoa thường)
                if (set.has(valStr) || set.has(trimmed) || set.has(trimmed.toUpperCase())) return true;
                const lower = trimmed.toLowerCase();
                for (const item of set) {
                    if (item.toLowerCase() === lower) return true;
                }

                // 2. So khớp linh hoạt khoảng trắng (loại bỏ khoảng trắng ở giữa và 2 đầu)
                const noSpace = trimmed.replace(/\s+/g, '').toLowerCase();
                for (const item of set) {
                    if (item.replace(/\s+/g, '').toLowerCase() === noSpace) return true;
                }

                // 3. Nếu chuỗi có dấu chấm phẩy ';', thử kiểm tra từng phần tử con
                const parts = trimmed.split(';').map(s => s.trim()).filter(Boolean);
                if (parts.length > 1) {
                    const allParts = parts.every(p => {
                        if (set.has(p) || set.has(p.toUpperCase())) return true;
                        const pLower = p.toLowerCase();
                        const pNoSpace = p.replace(/\s+/g, '').toLowerCase();
                        for (const item of set) {
                            if (item.toLowerCase() === pLower) return true;
                            if (item.replace(/\s+/g, '').toLowerCase() === pNoSpace) return true;
                        }
                        return false;
                    });
                    if (allParts) return true;
                }

                return false;
            };

            const CHECK_DUPLICATE_DIFF = (pathSame: string, valSame: any, pathDiff: string, valDiff: any): boolean => {
                const sameValStr = valSame !== null && valSame !== undefined ? String(valSame).trim() : '';
                const diffValStr = valDiff !== null && valDiff !== undefined ? String(valDiff).trim() : '';
                if (!sameValStr) return false;

                return this.allRecords.some(r => {
                    const sameValues = this.resolvePathValues(r, pathSame);
                    const hasSame = sameValues.some(v => String(v).trim() === sameValStr);
                    if (!hasSame) return false;
                    
                    const diffValues = this.resolvePathValues(r, pathDiff);
                    const hasDifferent = diffValues.some(v => String(v).trim() !== diffValStr);
                    return hasDifferent;
                });
            };

            const CHECK_DUPLICATE_IN_LIST = (...args: any[]): boolean => {
                if (!context.__CURRENT_LIST__ || !Array.isArray(context.__CURRENT_LIST__)) return false;
                if (args.length === 0 || args.length % 2 !== 0) return false;

                // Nếu bất kỳ giá trị kiểm tra nào bị rỗng thì bỏ qua không quy thành duplicate
                for (let i = 1; i < args.length; i += 2) {
                    const val = this.getDataValue(args[i]);
                    if (!val) return false;
                }

                let count = 0;
                for (const row of context.__CURRENT_LIST__) {
                    let isMatch = true;
                    for (let i = 0; i < args.length; i += 2) {
                        const fieldName = String(args[i]).trim();
                        const expectedValue = this.getDataValue(args[i + 1]);
                        const rowVal = this.getDataValue(row[fieldName]);
                        
                        if (rowVal !== expectedValue) {
                            isMatch = false;
                            break;
                        }
                    }

                    if (isMatch) {
                        count++;
                        if (count > 1) return true;
                    }
                }
                return false;
            };

            const GET_PRICE_MAP = () => {
                if (this._priceMapCache) return this._priceMapCache;
                this._priceMapCache = new Map();
                const set = this.masterData['Mau05_PRICE_MAP'];
                if (set) {
                    for (const item of set) {
                        const [m, p] = item.split(':::');
                        if (!this._priceMapCache.has(m)) {
                            this._priceMapCache.set(m, new Set<number>());
                        }
                        this._priceMapCache.get(m)!.add(Number(p));
                    }
                }
                return this._priceMapCache;
            };

            const CHECK_MAU05_PRICE_MISMATCH = (maDichVu: any, donGia: any): boolean => {
                const mdv = String(maDichVu).trim();
                if (!mdv) return false;
                const map = GET_PRICE_MAP();
                if (!map.has(mdv)) return false; 
                const expectedPrices = map.get(mdv)!;
                const actualPrice = Number(donGia);
                
                let hasMatch = false;
                for (const expectedPrice of expectedPrices) {
                    if (Math.round(expectedPrice) === Math.round(actualPrice)) {
                        hasMatch = true;
                        break;
                    }
                }
                return !hasMatch; 
            };

            const CHECK_MISMATCH = (mapRef: string, keyVal: any, actualVal: any): boolean => {
                const kv = String(keyVal).trim();
                if (!kv) return false;
                
                const set = this.masterData[mapRef];
                if (!set) return false;

                if (!this._mismatchMaps[mapRef]) {
                    const map = new Map<string, string>();
                    for (const item of set) {
                        const [m, p] = item.split(':::');
                        map.set(m, p);
                    }
                    this._mismatchMaps[mapRef] = map;
                }

                const map = this._mismatchMaps[mapRef];
                if (!map.has(kv)) return false; 
                
                const expectedVal = map.get(kv);
                const eNum = Number(expectedVal);
                const aNum = Number(actualVal);
                
                if (!isNaN(eNum) && !isNaN(aNum) && expectedVal !== '' && String(actualVal).trim() !== '') {
                     return eNum !== aNum;
                }
                
                return String(expectedVal).trim() !== String(actualVal).trim();
            };

            const CHECK_PRICE_MISMATCH_MAU03_04 = (mapRef: string, keyVal: any, actualVal: any): boolean => {
                const kv = String(keyVal).trim();
                if (!kv) return false;
                
                const set = this.masterData[mapRef];
                if (!set) return false;

                if (!this._priceMismatchMaps[mapRef]) {
                    const map = new Map<string, Set<string>>();
                    for (const item of set) {
                        const [m, p] = item.split(':::');
                        if (!map.has(m)) {
                            map.set(m, new Set<string>());
                        }
                        map.get(m)!.add(p);
                    }
                    this._priceMismatchMaps[mapRef] = map;
                }

                const map = this._priceMismatchMaps[mapRef];
                if (!map.has(kv)) return false; 
                
                const expectedVals = map.get(kv)!;
                const aNum = Number(actualVal);
                const isActualNum = !isNaN(aNum) && String(actualVal).trim() !== '';
                
                let hasMatch = false;

                for (const expectedVal of expectedVals) {
                    const eNum = Number(expectedVal);
                    const isExpectedNum = !isNaN(eNum) && expectedVal !== '';

                    if (isExpectedNum && isActualNum) {
                        // So sánh làm tròn để giải quyết sai số (ví dụ: 4899.999 và 4900)
                        if (Math.round(eNum) === Math.round(aNum)) {
                            hasMatch = true;
                            break;
                        }
                    } else {
                        if (String(expectedVal).trim() === String(actualVal).trim()) {
                            hasMatch = true;
                            break;
                        }
                    }
                }
                
                // Trả về true nếu KHÔNG CÓ giá trị nào khớp (tức là Mismatch)
                return !hasMatch;
            };

            // Only expose specific safe keys and the context objects
            // We expose all keys in context for maximum flexibility
            // Inject Helpers
            const helpers = {
                Math: Math,
                Number: Number,
                parseFloat: parseFloat,
                parseInt: parseInt,
                parseDate: this.parseDate.bind(this),
                diffHours: diffHours,
                EXISTS_IN: EXISTS_IN,
                CHECK_DUPLICATE_DIFF: CHECK_DUPLICATE_DIFF,
                CHECK_DUPLICATE_IN_LIST: CHECK_DUPLICATE_IN_LIST,
                CHECK_MAU05_PRICE_MISMATCH: CHECK_MAU05_PRICE_MISMATCH,
                CHECK_MISMATCH: CHECK_MISMATCH,
                CHECK_PRICE_MISMATCH_MAU03_04: CHECK_PRICE_MISMATCH_MAU03_04,
                ROUND: (num: any, decimals = 2) => {
                    const factor = Math.pow(10, decimals);
                    return Math.round((Number(num) || 0) * factor) / factor;
                },
                SUM: (...args: any[]) => {
                    let total = 0;
                    for (const arg of args) {
                        total += Math.round((Number(arg) || 0) * 10000);
                    }
                    return total / 10000;
                },
                CHECK_BED_DAYS: () => {
                    if (!this.currentRecord) return false;
                    const conditionValue = (this.currentRule?.conditionField === 'MA_NHOM' && this.currentRule?.conditionValue)
                        ? this.currentRule.conditionValue
                        : (this.currentRule?.conditionValue || '14,15');
                    const allowedMaNhom = parseAllowedMaNhom(conditionValue);
                    const excludeVal = this.currentRule?.excludeConditionValue;
                    const excludedMaBenh = parseExcludedMaBenh(excludeVal);
                    const audit = calculateBedDaysForRecord(this.currentRecord, allowedMaNhom, {}, excludedMaBenh);
                    if (audit.maLoaiKcb === '04') return false; // Để Rule Điều trị ban ngày xử lý
                    if (audit.status !== 'CORRECT') {
                        this.dynamicMessage = audit.detailedReason
                            ? `${audit.statusDesc}. ${audit.detailedReason}`
                            : audit.statusDesc;
                        return true;
                    }
                    return false;
                },
                CHECK_BED_DAYS_DAYCARE: () => {
                    if (!this.currentRecord) return false;
                    const conditionValue = (this.currentRule?.conditionField === 'MA_NHOM' && this.currentRule?.conditionValue)
                        ? this.currentRule.conditionValue
                        : (this.currentRule?.conditionValue || '14,15');
                    const allowedMaNhom = parseAllowedMaNhom(conditionValue);
                    const excludeVal = this.currentRule?.excludeConditionValue;
                    const excludedMaBenh = parseExcludedMaBenh(excludeVal);
                    const audit = calculateBedDaysForRecord(this.currentRecord, allowedMaNhom, {}, excludedMaBenh);
                    if (audit.maLoaiKcb !== '04') return false; // Chỉ áp dụng cho điều trị ban ngày
                    if (audit.status !== 'CORRECT') {
                        this.dynamicMessage = audit.detailedReason
                            ? `${audit.statusDesc}. ${audit.detailedReason}`
                            : audit.statusDesc;
                        return true;
                    }
                    return false;
                },
                CHECK_TYLE_TT_BHYT: () => {
                    if (!this.currentRecord) return false;
                    const audit = auditBhytRatesForRecord(this.currentRecord);
                    if (audit.isError) {
                        this.dynamicMessage = audit.detailedReason
                            ? `${audit.summaryMessage}. ${audit.detailedReason}`
                            : audit.summaryMessage;
                        return true;
                    }
                    return false;
                },
                CHECK_NHAN_THUOC_THEO_HEN: () => {
                    if (!this.currentRecord) return false;
                    const audit = auditNhanThuocTheoHenForRecord(this.currentRecord);
                    if (audit.isError) {
                        this.dynamicMessage = audit.detailedReason
                            ? `${audit.summaryMessage}. ${audit.detailedReason}`
                            : audit.summaryMessage;
                        return true;
                    }
                    return false;
                },
                CHECK_DOITUONG_113_RATE: () => {
                    if (!this.currentRecord) return false;
                    const audit = auditDoiTuong113RateForRecord(this.currentRecord);
                    if (audit.isError) {
                        this.dynamicMessage = audit.detailedReason
                            ? `${audit.summaryMessage}. ${audit.detailedReason}`
                            : audit.summaryMessage;
                        return true;
                    }
                    return false;
                },
                CHECK_LOAI_KCB_TT25: () => {
                    if (!this.currentRecord) return false;
                    const pl1Set = this.masterData?.['ICD10_PL1_TT25'];
                    const opts = { ...loadKcbAuditOptionsFromStorage(), check07NonDrugCost: false };
                    const audit = auditKcbTypeForRecord(this.currentRecord, pl1Set, opts);
                    if (audit.isError) {
                        this.dynamicMessage = audit.summaryReason;
                        return true;
                    }
                    return false;
                },
                CHECK_DOITUONG_KCB_PL5: () => {
                    if (!this.currentRecord) return false;
                    const pl2Set = this.masterData?.['ICD10_PL2_TT01'];
                    const pl1Set = this.masterData?.['ICD10_PL1_TT25'];
                    const opts = { ...loadDoiTuongAuditOptionsFromStorage(), checkDrugDelivery07: false };
                    const audit = auditDoiTuongKcbForRecord(this.currentRecord, pl2Set, pl1Set, opts);
                    if (audit.isError) {
                        this.dynamicMessage = audit.summaryReason;
                        return true;
                    }
                    return false;
                }
            };

            const keys = [...Object.keys(context), ...Object.keys(helpers)];
            const values = [...Object.values(context), ...Object.values(helpers)];

            // Create function from expression
            // Replace '==' with '==='? No, loose equality is often desired in JS/XML data 
            // but strict == in JS is loose. 
            // Note: expression 'A == B' returns boolean. 

            const fn = new Function(...keys, `return ${expr};`);
            return !!fn(...values);
        } catch (e: any) {
            // console.error("Math Eval Failed:", e);
            throw new Error(`Lỗi biểu thức: ${e.message}`);
        }
    }

    private evaluateRuleCode(code: string, context: any, throwError = false): boolean {
        try {
            // Clean up code
            let cleanCode = code.trim();
            if (cleanCode.startsWith('DK_LOI') && cleanCode.includes('=')) {
                const firstEq = cleanCode.indexOf('=');
                if (cleanCode[firstEq + 1] !== '=') {
                    cleanCode = cleanCode.substring(firstEq + 1).trim();
                }
            }

            const getVal = (path: string): any => {
                path = path.trim();
                
                // Handle concatenation (e.g. MA_KHOA + '_' + MA_GIUONG)
                if (path.includes('+') && !path.startsWith("'") && !path.startsWith('"')) {
                    const parts = path.split('+');
                    return parts.map(p => {
                        const val = getVal(p);
                        if (val === null || val === undefined) return '';
                        if (typeof val === 'object' && val['#text'] !== undefined) return String(val['#text']).trim();
                        if (typeof val === 'object' && val.__cdata !== undefined) return String(val.__cdata).trim();
                        return String(val);
                    }).join('');
                }

                // Handle String Literals
                if ((path.startsWith("'") && path.endsWith("'")) || (path.startsWith('"') && path.endsWith('"'))) {
                    return path.substring(1, path.length - 1);
                }
                // Handle Numbers
                if (!isNaN(Number(path)) && path !== '') {
                    return Number(path);
                }

                // Optimization: Check for direct property on context first
                if (path in context) {
                    let val = context[path];
                    if (val && typeof val === 'object' && val.__cdata !== undefined) return val.__cdata;
                    return val;
                }

                const parts = path.split('.');
                let current = context;
                for (const part of parts) {
                    if (current === undefined || current === null) return null;

                    // Unwrap __cdata or #text if the property exists on string (like .length)
                    if (current && typeof current === 'object') {
                        if (current.__cdata !== undefined && String(current.__cdata)[part as any] !== undefined) {
                            current = String(current.__cdata);
                        } else if (current['#text'] !== undefined && String(current['#text'])[part as any] !== undefined) {
                            current = String(current['#text']);
                        }
                    }

                    if (current[part] !== undefined) {
                        current = current[part];
                    } else {
                        // Case-insensitive fallback
                        const keys = Object.keys(current);
                        const foundKey = keys.find(k => k.toLowerCase() === part.toLowerCase());
                        if (foundKey) {
                            current = current[foundKey];
                        } else {
                            return null;
                        }
                    }
                }
                if (current && typeof current === 'object' && current.__cdata !== undefined) {
                    return current.__cdata;
                }
                if (current && typeof current === 'object' && current['#text'] !== undefined) {
                    return current['#text'];
                }
                return current;
            };

            // 0. Handle EXISTS_IN Helper (Dynamic substitution)
            cleanCode = cleanCode.replace(/(!?)EXISTS_IN\(\s*['"]([^'"]+)['"]\s*,\s*([^,)]+)(?:\s*,\s*['"]?([^'")]+)['"]?)?\s*\)/g, (match, notOp, listName, field) => {
                const val = getVal(field.trim());
                const valStr = val !== null && val !== undefined ? String(val) : '';
                const trimmed = valStr.trim();
                let exists = false;
                if (this.masterData && this.masterData[listName] && trimmed !== '') {
                    const set = this.masterData[listName];

                    // 1. Kiểm tra nguyên cả chuỗi trước (cả phân biệt hoa thường và không phân biệt)
                    if (set.has(valStr) || set.has(trimmed) || set.has(trimmed.toUpperCase())) {
                        exists = true;
                    } else {
                        const lower = trimmed.toLowerCase();
                        for (const item of set) {
                            if (item.toLowerCase() === lower) {
                                exists = true;
                                break;
                            }
                        }
                    }

                    // 2. So khớp linh hoạt khoảng trắng (loại bỏ khoảng trắng ở giữa và 2 đầu)
                    if (!exists) {
                        const noSpace = trimmed.replace(/\s+/g, '').toLowerCase();
                        for (const item of set) {
                            if (item.replace(/\s+/g, '').toLowerCase() === noSpace) {
                                exists = true;
                                break;
                            }
                        }
                    }

                    // 3. Nếu cả chuỗi không khớp và có dấu ';', kiểm tra từng phần tử con
                    if (!exists) {
                        const isMachineCatalog =
                            listName.toUpperCase().includes('MAU06') ||
                            field.trim().toUpperCase().endsWith('MA_MAY');
                        const parts = isMachineCatalog
                            ? splitMachineCodes(trimmed).map(s => s.trim()).filter(Boolean)
                            : trimmed.split(';').map(s => s.trim()).filter(Boolean);
                        if (parts.length > 1) {
                            exists = parts.every(p => {
                                if (set.has(p) || set.has(p.toUpperCase())) return true;
                                const pLower = p.toLowerCase();
                                const pNoSpace = p.replace(/\s+/g, '').toLowerCase();
                                for (const item of set) {
                                    if (item.toLowerCase() === pLower) return true;
                                    if (item.replace(/\s+/g, '').toLowerCase() === pNoSpace) return true;
                                }
                                return false;
                            });
                        }
                    }
                }
                const result = notOp ? !exists : exists;
                
                if (listName.includes('BedCatalog') || listName.includes('Mau06')) {
                    console.log(`[EVAL] match: ${match} | valStr: ${valStr} | existsInDB: ${exists} | notOp: ${notOp} | result: ${result}`);
                }
                
                // Return string representation of boolean
                return result ? "true" : "false";
            });

            // 0.5. Handle CHECK_DUPLICATE_DIFF
            cleanCode = cleanCode.replace(/CHECK_DUPLICATE_DIFF\(\s*['"]([^'"]+)['"]\s*,\s*([^,]+)\s*,\s*['"]([^'"]+)['"]\s*,\s*([^)]+)\s*\)/g, (match, pathSame, sameValueRef, pathDiff, diffValueRef) => {
                const valSame = getVal(sameValueRef.trim());
                const valDiff = getVal(diffValueRef.trim());
                const sameValStr = valSame !== null && valSame !== undefined ? String(valSame).trim() : '';
                const diffValStr = valDiff !== null && valDiff !== undefined ? String(valDiff).trim() : '';

                if (!sameValStr) return "false";

                const hasConflict = this.allRecords.some(r => {
                    const sameValues = this.resolvePathValues(r, pathSame);
                    const hasSame = sameValues.some(v => String(v).trim() === sameValStr);
                    if (!hasSame) return false;
                    
                    const diffValues = this.resolvePathValues(r, pathDiff);
                    const hasDifferent = diffValues.some(v => String(v).trim() !== diffValStr);
                    return hasDifferent;
                });

                return hasConflict ? "true" : "false";
            });

            // 0.6. Handle CHECK_MAU05_PRICE_MISMATCH
            cleanCode = cleanCode.replace(/CHECK_MAU05_PRICE_MISMATCH\(\s*([^,]+)\s*,\s*([^)]+)\s*\)/g, (match, maDichVuRef, donGiaRef) => {
                const mdvVal = getVal(maDichVuRef.trim());
                const donGiaVal = getVal(donGiaRef.trim());
                const mdvStr = mdvVal !== null && mdvVal !== undefined ? String(mdvVal).trim() : '';
                
                if (!mdvStr) return "false";
                
                const set = this.masterData['Mau05_PRICE_MAP'];
                if (!set) return "false";

                let expectedPrice: number | null = null;
                for (const item of set) {
                    const [m, p] = item.split(':::');
                    if (m === mdvStr) {
                        expectedPrice = Number(p);
                        break;
                    }
                }

                if (expectedPrice === null) return "false";
                const actualPrice = Number(donGiaVal);
                return expectedPrice !== actualPrice ? "true" : "false";
            });

            // 0.6.5. Handle CHECK_ICD10
            cleanCode = cleanCode.replace(/CHECK_ICD10\(\s*['"]([^'"]+)['"]\s*,\s*([^)]+)\s*\)/g, (match, ruleName, field) => {
                const val = getVal(field.trim());
                const valStr = val !== null && val !== undefined ? String(val).trim() : '';
                
                if (!valStr) return "false";
                
                const map = this.externalContext?.icd10Map;
                if (!map) return "false";

                const codes = valStr.split(';').map(s => s.trim()).filter(Boolean);
                let hasError = false;

                for (const code of codes) {
                    const info = map[code];
                    if (info && info[ruleName] === true) {
                        hasError = true;
                        break;
                    }
                }
                
                return hasError ? "true" : "false";
            });

            // 0.6.6. Handle CHECK_NOT_IN_ICD10
            cleanCode = cleanCode.replace(/CHECK_NOT_IN_ICD10\(\s*([^)]+)\s*\)/g, (match, field) => {
                const cleanField = field.trim();
                const val = getVal(cleanField);
                const valStr = val !== null && val !== undefined ? String(val).trim() : '';
                
                if (!valStr) return "false"; // Empty is handled by other rules if required
                
                const map = this.externalContext?.icd10Map;
                if (!map) return "false"; // Cannot validate

                // MA_BENH_CHINH ở XML1 chỉ có 1 mã; các trường khác (MA_BENH_KT, MA_BENH_YHCT, MA_BENH XML2/3) cách nhau bằng ';'
                const codes = cleanField.toUpperCase() === 'MA_BENH_CHINH'
                    ? [valStr]
                    : valStr.split(';').map(s => s.trim()).filter(Boolean);
                let isMissing = false;
                const missingList: string[] = [];

                for (const code of codes) {
                    const info = map[code] || map[code.toUpperCase()];
                    if (!info || info.found === false) {
                        isMissing = true;
                        if (!missingList.includes(code)) {
                            missingList.push(code);
                        }
                    }
                }
                
                if (isMissing) {
                    const msg = `${cleanField} [${missingList.join(', ')}] không nằm trong Danh mục ICD TT06`;
                    if (this.dynamicMessage) {
                        this.dynamicMessage += ` | ${msg}`;
                    } else {
                        this.dynamicMessage = msg;
                    }
                }
                
                return isMissing ? "true" : "false";
            });

            // 0.6.6.1. Handle IS_BHYT_HOSO() và IS_BHYT_LINE()
            const checkIsBhytRecord = (): boolean => {
                const summaryObj: any = this.currentRecord?.summary || context?.XML1 || context || {};
                const maDoiTuong = String(this.getDataValue(summaryObj.MA_DOITUONG_KCB ?? summaryObj.MA_DOITUONG ?? getVal('XML1.MA_DOITUONG_KCB')) || '').trim();
                if (maDoiTuong === '9') return false;

                const tBhttVal = this.getDataValue(summaryObj.T_BHTT ?? getVal('XML1.T_BHTT'));
                const tBhttNum = Number(tBhttVal);
                if (tBhttVal !== '' && !isNaN(tBhttNum) && tBhttNum > 0) return true;

                const maThe = String(this.getDataValue(summaryObj.MA_THE_BHYT ?? summaryObj.MA_THE ?? getVal('XML1.MA_THE_BHYT')) || '').trim();
                const tTongChiBh = Number(this.getDataValue(summaryObj.T_TONGCHI_BH ?? getVal('XML1.T_TONGCHI_BH')));
                if (maThe !== '' && !isNaN(tTongChiBh) && tTongChiBh > 0) return true;

                return false;
            };

            cleanCode = cleanCode.replace(/IS_BHYT_HOSO\(\s*\)/g, () => {
                return checkIsBhytRecord() ? "true" : "false";
            });

            cleanCode = cleanCode.replace(/IS_BHYT_LINE\(\s*\)/g, () => {
                if (!checkIsBhytRecord()) return "false";
                const phamVi = String(this.getDataValue(getVal('PHAM_VI')) || '').trim();
                if (phamVi === '2') return "false";

                const rawTyle = this.getDataValue(getVal('TYLE_TT_BH'));
                if (rawTyle !== '' && !isNaN(Number(rawTyle)) && Number(rawTyle) === 0) return "false";

                const rawLineBhtt = this.getDataValue(getVal('T_BHTT'));
                const rawLineThanhTienBh = this.getDataValue(getVal('THANH_TIEN_BH'));
                const lineBhtt = rawLineBhtt !== '' ? Number(rawLineBhtt) : null;
                const lineThanhTienBh = rawLineThanhTienBh !== '' ? Number(rawLineThanhTienBh) : null;

                if (lineBhtt !== null && !isNaN(lineBhtt) && lineBhtt > 0) return "true";
                if (lineThanhTienBh !== null && !isNaN(lineThanhTienBh) && lineThanhTienBh > 0) return "true";
                if (rawTyle !== '' && !isNaN(Number(rawTyle)) && Number(rawTyle) > 0 && lineBhtt === null && lineThanhTienBh === null) return "true";
                if (lineBhtt === null && lineThanhTienBh === null && rawTyle === '') return "true";

                return "false";
            });

            // 0.6.6.2. Handle HAS_ANY_ICD('Z00.0,Z02.*', MA_BENH_CHINH, MA_BENH_KT, ...)
            cleanCode = cleanCode.replace(/HAS_ANY_ICD\(\s*['"]([^'"]*)['"]\s*,\s*([^)]+)\s*\)/g, (match, rawTargets, rawFields) => {
                const targetPatterns = String(rawTargets)
                    .split(/[;,\n]+/)
                    .map(s => s.trim().toUpperCase())
                    .filter(Boolean);
                if (targetPatterns.length === 0) return "false";

                const fields = String(rawFields).split(',').map(f => f.trim()).filter(Boolean);
                const matchedHits: string[] = [];

                const matchesPattern = (code: string, pattern: string): boolean => {
                    if (pattern.endsWith('*')) {
                        const prefix = pattern.slice(0, -1);
                        return prefix !== '' && code.startsWith(prefix);
                    }
                    return code === pattern;
                };

                for (const f of fields) {
                    const val = getVal(f);
                    const valStr = val !== null && val !== undefined ? String(val).trim() : '';
                    if (!valStr) continue;

                    const codes = f.toUpperCase() === 'MA_BENH_CHINH'
                        ? [valStr.toUpperCase()]
                        : valStr.split(';').map(s => s.trim().toUpperCase()).filter(Boolean);

                    const matchedCodesForField = codes.filter(c =>
                        targetPatterns.some(pattern => matchesPattern(c, pattern))
                    );
                    if (matchedCodesForField.length > 0) {
                        matchedHits.push(`${f} [${Array.from(new Set(matchedCodesForField)).join(', ')}]`);
                    }
                }

                if (matchedHits.length > 0) {
                    const msg = `Phát hiện mã bệnh không thanh toán BHYT: ${matchedHits.join(' ; ')}`;
                    this.dynamicMessage = this.dynamicMessage ? `${this.dynamicMessage} | ${msg}` : msg;
                    return "true";
                }
                return "false";
            });

            // 0.6.6.5. Handle CHECK_MAX_CODES
            cleanCode = cleanCode.replace(/CHECK_MAX_CODES\(\s*([^,]+)\s*,\s*([^,]+)\s*,\s*([^)]+)\s*\)/g, (match, fieldName, requiredPrefix, maxCountStr) => {
                const fieldVal = getVal(fieldName.trim());
                const prefix = requiredPrefix.trim().replace(/['"]/g, '');
                const maxCount = parseInt(maxCountStr.trim(), 10);
                const valStr = fieldVal !== null && fieldVal !== undefined ? String(fieldVal).trim() : '';
                if (!valStr) return "false";
                
                const codes = valStr.split(';').map(s => s.trim()).filter(Boolean);
                const matchingCodes = codes.filter(c => c.startsWith(prefix));
                if (matchingCodes.length > maxCount) {
                    this.dynamicMessage = `Chỉ được phép tối đa ${maxCount} mã bắt đầu bằng ${prefix}, hiện có: ${matchingCodes.length} (${matchingCodes.join(', ')})`;
                    return "true";
                }
                return "false";
            });

            // 0.6.6.9. Handle CHECK_BED_DAYS
            cleanCode = cleanCode.replace(/CHECK_BED_DAYS\([^)]*\)/g, () => {
                if (!this.currentRecord) return "false";
                const conditionValue = (this.currentRule?.conditionField === 'MA_NHOM' && this.currentRule?.conditionValue)
                    ? this.currentRule.conditionValue
                    : (this.currentRule?.conditionValue || '14,15');
                const allowedMaNhom = parseAllowedMaNhom(conditionValue);

                const excludeVal = this.currentRule?.excludeConditionValue;
                const excludedMaBenh = parseExcludedMaBenh(excludeVal);

                const audit = calculateBedDaysForRecord(this.currentRecord, allowedMaNhom, {}, excludedMaBenh);
                if (audit.maLoaiKcb === '04') return "false"; // Bỏ qua nếu là điều trị ban ngày
                if (audit.status !== 'CORRECT') {
                    this.dynamicMessage = audit.detailedReason
                        ? `${audit.statusDesc}. ${audit.detailedReason}`
                        : audit.statusDesc;
                    return "true";
                }
                return "false";
            });

            // 0.6.6.9.b Handle CHECK_BED_DAYS_DAYCARE
            cleanCode = cleanCode.replace(/CHECK_BED_DAYS_DAYCARE\([^)]*\)/g, () => {
                if (!this.currentRecord) return "false";
                const conditionValue = (this.currentRule?.conditionField === 'MA_NHOM' && this.currentRule?.conditionValue)
                    ? this.currentRule.conditionValue
                    : (this.currentRule?.conditionValue || '14,15');
                const allowedMaNhom = parseAllowedMaNhom(conditionValue);

                const excludeVal = this.currentRule?.excludeConditionValue;
                const excludedMaBenh = parseExcludedMaBenh(excludeVal);

                const audit = calculateBedDaysForRecord(this.currentRecord, allowedMaNhom, {}, excludedMaBenh);
                if (audit.maLoaiKcb !== '04') return "false"; // Chỉ áp dụng điều trị ban ngày
                if (audit.status !== 'CORRECT') {
                    this.dynamicMessage = audit.detailedReason
                        ? `${audit.statusDesc}. ${audit.detailedReason}`
                        : audit.statusDesc;
                    return "true";
                }
                return "false";
            });

            // 0.6.6.10. Handle CHECK_TYLE_TT_BHYT
            cleanCode = cleanCode.replace(/CHECK_TYLE_TT_BHYT\([^)]*\)/g, () => {
                if (!this.currentRecord) return "false";
                const audit = auditBhytRatesForRecord(this.currentRecord);
                if (audit.isError) {
                    this.dynamicMessage = audit.detailedReason
                        ? `${audit.summaryMessage}. ${audit.detailedReason}`
                        : audit.summaryMessage;
                    return "true";
                }
                return "false";
            });

            // 0.6.6.11. Handle CHECK_NHAN_THUOC_THEO_HEN
            cleanCode = cleanCode.replace(/CHECK_NHAN_THUOC_THEO_HEN\([^)]*\)/g, () => {
                if (!this.currentRecord) return "false";
                const audit = auditNhanThuocTheoHenForRecord(this.currentRecord);
                if (audit.isError) {
                    this.dynamicMessage = audit.detailedReason
                        ? `${audit.summaryMessage}. ${audit.detailedReason}`
                        : audit.summaryMessage;
                    return "true";
                }
                return "false";
            });

            // 0.6.6.12. Handle CHECK_DOITUONG_113_RATE
            cleanCode = cleanCode.replace(/CHECK_DOITUONG_113_RATE\([^)]*\)/g, () => {
                if (!this.currentRecord) return "false";
                const audit = auditDoiTuong113RateForRecord(this.currentRecord);
                if (audit.isError) {
                    this.dynamicMessage = audit.detailedReason
                        ? `${audit.summaryMessage}. ${audit.detailedReason}`
                        : audit.summaryMessage;
                    return "true";
                }
                return "false";
            });

            // 0.6.6.13. Handle CHECK_LOAI_KCB_TT25
            cleanCode = cleanCode.replace(/CHECK_LOAI_KCB_TT25\([^)]*\)/g, () => {
                if (!this.currentRecord) return "false";
                const pl1Set = this.masterData?.['ICD10_PL1_TT25'];
                const opts = { ...loadKcbAuditOptionsFromStorage(), check07NonDrugCost: false };
                const audit = auditKcbTypeForRecord(this.currentRecord, pl1Set, opts);
                if (audit.isError) {
                    this.dynamicMessage = audit.summaryReason;
                    return "true";
                }
                return "false";
            });

            // 0.6.6.14. Handle CHECK_DOITUONG_KCB_PL5
            cleanCode = cleanCode.replace(/CHECK_DOITUONG_KCB_PL5\([^)]*\)/g, () => {
                if (!this.currentRecord) return "false";
                const pl2Set = this.masterData?.['ICD10_PL2_TT01'];
                const pl1Set = this.masterData?.['ICD10_PL1_TT25'];
                const opts = { ...loadDoiTuongAuditOptionsFromStorage(), checkDrugDelivery07: false };
                const audit = auditDoiTuongKcbForRecord(this.currentRecord, pl2Set, pl1Set, opts);
                if (audit.isError) {
                    this.dynamicMessage = audit.summaryReason;
                    return "true";
                }
                return "false";
            });

            // 0.6.7. Handle CHECK_OVERLAP_BHYT(MA_THE, NGAY_VAO, NGAY_RA, MA_LK)
            cleanCode = cleanCode.replace(/CHECK_OVERLAP_BHYT\(\s*([^,]+)\s*,\s*([^,]+)\s*,\s*([^,]+)\s*,\s*([^)]+)\s*\)/g, (match, maTheRef, ngayVaoRef, ngayRaRef, maLkRef) => {
                const maThe = getVal(maTheRef.trim());
                const ngayVao = getVal(ngayVaoRef.trim());
                const ngayRa = getVal(ngayRaRef.trim());
                const maLk = getVal(maLkRef.trim());
                
                const maTheStr = maThe !== null && maThe !== undefined ? String(maThe).trim() : '';
                const maLkStr = maLk !== null && maLk !== undefined ? String(maLk).trim() : '';
                
                if (!maTheStr || !maLkStr) return "false";
                
                const currentVaoDate = this.parseDate(ngayVao);
                const currentRaDate = this.parseDate(ngayRa);
                
                if (!currentVaoDate || !currentRaDate) return "false";
                
                let hasOverlap = false;
                for (const r of this.allRecords) {
                    const rMaLk = String(r.summary?.MA_LK || '').trim();
                    const rMaThe = String(r.summary?.MA_THE || r.summary?.MA_THE_BHYT || '').trim();
                    
                    if (rMaLk === maLkStr) continue; // Bỏ qua chính hồ sơ này
                    if (rMaThe !== maTheStr) continue; // Bỏ qua thẻ BHYT khác
                    
                    const rVaoDate = this.parseDate(r.summary?.NGAY_VAO);
                    const rRaDate = this.parseDate(r.summary?.NGAY_RA);
                    const rMaBn = String(r.summary?.MA_BN || '').trim();
                    
                    if (rVaoDate && rRaDate) {
                        // Tính đè: (Bắt đầu 1 < Kết thúc 2) && (Bắt đầu 2 < Kết thúc 1)
                        if (currentVaoDate.getTime() < rRaDate.getTime() && rVaoDate.getTime() < currentRaDate.getTime()) {
                            hasOverlap = true;
                            
                            const formatXMLDate = (d: string) => {
                                if (!d || d.length < 12) return d;
                                return `${d.substring(6,8)}/${d.substring(4,6)}/${d.substring(0,4)} ${d.substring(8,10)}:${d.substring(10,12)}`;
                            };
                            
                            const msg = `Thẻ BHYT ${maTheStr} bị trùng lấp thời gian điều trị với hồ sơ (MA_LK: ${rMaLk} | MA_BN: ${rMaBn}) (${formatXMLDate(String(r.summary?.NGAY_VAO || ''))} - ${formatXMLDate(String(r.summary?.NGAY_RA || ''))})`;
                            if (this.dynamicMessage) {
                                if (!this.dynamicMessage.includes(rMaLk)) {
                                    this.dynamicMessage += ` | ${msg}`;
                                }
                            } else {
                                this.dynamicMessage = msg;
                            }
                        }
                    }
                }
                
                return hasOverlap ? "true" : "false";
            });
            cleanCode = cleanCode.replace(/CHECK_MAX_CODES\(\s*([^,]+)\s*,\s*(\d+)\s*\)/g, (match, field, maxCountStr) => {
                const val = getVal(field.trim());
                const valStr = val !== null && val !== undefined ? String(val).trim() : '';
                if (!valStr) return "false";
                
                const maxCount = parseInt(maxCountStr, 10);
                const codes = valStr.split(';').map(s => s.trim()).filter(Boolean);
                
                return codes.length > maxCount ? "true" : "false";
            });

            // 0.6.7. Handle ENDS_WITH
            cleanCode = cleanCode.replace(/ENDS_WITH\(\s*([^,]+)\s*,\s*['"]([^'"]+)['"]\s*\)/g, (match, fieldRef, suffix) => {
                const val = getVal(fieldRef.trim());
                if (val === null || val === undefined) return "false";
                return String(val).endsWith(suffix) ? "true" : "false";
            });

            // 0.6.8. Handle STARTS_WITH
            cleanCode = cleanCode.replace(/STARTS_WITH\(\s*([^,]+)\s*,\s*['"]([^'"]+)['"]\s*\)/g, (match, fieldRef, prefix) => {
                const val = getVal(fieldRef.trim());
                if (val === null || val === undefined) return "false";
                return String(val).startsWith(prefix) ? "true" : "false";
            });

            // 0.6.9. Handle CONTAINS
            cleanCode = cleanCode.replace(/CONTAINS\(\s*([^,]+)\s*,\s*['"]([^'"]+)['"]\s*\)/g, (match, fieldRef, substr) => {
                const val = getVal(fieldRef.trim());
                if (val === null || val === undefined) return "false";
                return String(val).includes(substr) ? "true" : "false";
            });

            // 0.7. Handle CHECK_MISMATCH (Regex fallback for code strings)
            cleanCode = cleanCode.replace(/CHECK_MISMATCH\(\s*['"]([^'"]+)['"]\s*,\s*([^,]+)\s*,\s*([^)]+)\s*\)/g, (match, mapRef, keyRef, actualRef) => {
                const keyVal = getVal(keyRef.trim());
                const actualVal = getVal(actualRef.trim());
                
                const kv = keyVal !== null && keyVal !== undefined ? String(keyVal).trim() : '';
                if (!kv) return "false";
                
                const set = this.masterData[mapRef];
                if (!set) return "false";

                let expectedVal: string | null = null;
                for (const item of set) {
                    const [m, p] = item.split(':::');
                    if (m === kv) {
                        expectedVal = p;
                        break;
                    }
                }

                if (expectedVal === null) return "false";
                
                const eNum = Number(expectedVal);
                const aNum = Number(actualVal);
                
                if (!isNaN(eNum) && !isNaN(aNum) && expectedVal !== '' && String(actualVal).trim() !== '') {
                     return eNum !== aNum ? "true" : "false";
                }
                return String(expectedVal).trim() !== String(actualVal).trim() ? "true" : "false";
            });

            // 0.8. Handle CHECK_PRICE_MISMATCH_MAU03_04 (Regex fallback for code strings)
            cleanCode = cleanCode.replace(/CHECK_PRICE_MISMATCH_MAU03_04\(\s*['"]([^'"]+)['"]\s*,\s*([^,]+)\s*,\s*([^)]+)\s*\)/g, (match, mapRef, keyRef, actualRef) => {
                const keyVal = getVal(keyRef.trim());
                const actualVal = getVal(actualRef.trim());
                
                const kv = keyVal !== null && keyVal !== undefined ? String(keyVal).trim() : '';
                if (!kv) return "false";
                
                const set = this.masterData[mapRef];
                if (!set) return "false";

                const expectedVals: string[] = [];
                for (const item of set) {
                    const [m, p] = item.split(':::');
                    if (m === kv) {
                        expectedVals.push(p);
                    }
                }

                if (expectedVals.length === 0) return "false";
                
                const aNum = Number(actualVal);
                const isActualNum = !isNaN(aNum) && String(actualVal).trim() !== '';
                
                let hasMatch = false;
                for (const expectedVal of expectedVals) {
                    const eNum = Number(expectedVal);
                    const isExpectedNum = !isNaN(eNum) && expectedVal !== '';

                    if (isExpectedNum && isActualNum) {
                        if (Math.round(eNum) === Math.round(aNum)) {
                            hasMatch = true;
                            break;
                        }
                    } else {
                        if (String(expectedVal).trim() === String(actualVal).trim()) {
                            hasMatch = true;
                            break;
                        }
                    }
                }
                
                return !hasMatch ? "true" : "false";
            });

            // 1. Handle PARENTHESES (Basic support for wrapping single expression)
            // Remove fully wrapping parentheses first
            while (cleanCode.startsWith('(') && cleanCode.endsWith(')')) {
                // Verify that this pair actually wraps the ENTIRE expression
                let depth = 0;
                let isWrapped = true;
                for (let i = 0; i < cleanCode.length - 1; i++) {
                    if (cleanCode[i] === '(') depth++;
                    if (cleanCode[i] === ')') depth--;
                    if (depth === 0) {
                        isWrapped = false;
                        break;
                    }
                }
                if (isWrapped) {
                    cleanCode = cleanCode.substring(1, cleanCode.length - 1).trim();
                } else {
                    break;
                }
            }

            if (cleanCode === 'true') return true;
            if (cleanCode === 'false') return false;

            const splitRespectingParentheses = (str: string, delimiter: string) => {
                const result = [];
                let current = '';
                let depth = 0;
                for (let i = 0; i < str.length; i++) {
                    if (str[i] === '(') depth++;
                    if (str[i] === ')') depth--;
                    
                    if (depth === 0 && str.substring(i, i + delimiter.length) === delimiter) {
                        result.push(current);
                        current = '';
                        i += delimiter.length - 1; // Skip the rest of the delimiter
                    } else {
                        current += str[i];
                    }
                }
                result.push(current);
                return result.map(s => s.trim());
            };

            // 2. Handle LOGICAL OR (||)
            const orParts = splitRespectingParentheses(cleanCode, '||');
            if (orParts.length > 1) {
                return orParts.some(part => this.evaluateRuleCode(part, context, throwError));
            }

            // 3. Handle LOGICAL AND (&&)
            const andParts = splitRespectingParentheses(cleanCode, '&&');
            if (andParts.length > 1) {
                // All parts must be true
                const result = andParts.every(part => {
                    const partResult = this.evaluateRuleCode(part, context, throwError);
                    console.log(`[EVAL &&] part="${part}" => ${partResult}`);
                    return partResult;
                });
                console.log(`[EVAL &&] final result for "${cleanCode}" => ${result}`);
                return result;
            }

            // 4. Comparison operations
            const ops = ['<=', '>=', '==', '!=', '===', '!==', '<', '>'];

            for (const op of ops) {
                const operatorIndex = cleanCode.indexOf(op);

                if (operatorIndex !== -1) {
                    const left = cleanCode.substring(0, operatorIndex).trim();
                    const right = cleanCode.substring(operatorIndex + op.length).trim();

                    // Special case for null/undefined checks
                    if (right === 'null' || right === 'undefined') {
                        const val = getVal(left);
                        if (op === '==' || op === '===') return val === null || val === undefined || val === '';
                        if (op === '!=' || op === '!==') return val !== null && val !== undefined && val !== '';
                    }

                    const valLeft = getVal(left);
                    const valRight = getVal(right);

                    // Skip comparison if either side is missing (unless checking for missing)
                    if (valLeft === null || valRight === null) return false;

                    switch (op) {
                        case '<': return valLeft < valRight;
                        case '>': return valLeft > valRight;
                        case '<=': return valLeft <= valRight;
                        case '>=': return valLeft >= valRight;
                        case '==':
                        case '===': return valLeft == valRight;
                        case '!=':
                        case '!==': return valLeft != valRight;
                    }

                    break;
                }
            }
            return false;
        } catch (e) {
            if (throwError) throw e;
            return false;
        }
    }
}

// Initial Default Rules (from screenshot)
export const DEFAULT_RULES: ValidationRule[] = [
    {
        id: 'rule_bed_days_audit',
        active: true,
        checkNotNull: false,
        type: 'Xuất toán',
        xmlType: 'XML1',
        field: 'SO_NGAY_DTRI',
        name: 'Kiểm soát Tiền ngày giường Nội trú (24/24h) (XML1 vs XML3)',
        code: 'CHECK_BED_DAYS(MA_LOAI_KCB, NGAY_VAO_NOI_TRU, NGAY_RA, KET_QUA_DTRI, MA_LOAI_RV)',
        conditionField: 'MA_NHOM',
        conditionValue: '14,15',
        excludeConditionField: 'MA_BENH_CHINH',
        excludeConditionValue: 'Z38.0,Z38,Z38.1,Z38.2,Z38.3,Z38.4,Z38.5,Z38.6,Z38.7,Z38.8',
        description: 'Đối chiếu số ngày giường nội trú chuẩn (mã KCB 03, 09) theo 4 nhóm ca (T <= 4h, cùng ngày > 4h, khác ngày ra viện thường, khác ngày tử vong/chuyển viện) với tổng số lượng giường XML3 (nhóm 14, 15).',
        errorMessage: 'Lệch số lượng ngày giường nội trú chuẩn so với thực tế kê khai trong XML3'
    },
    {
        id: 'rule_bed_days_daycare_audit',
        active: true,
        checkNotNull: false,
        type: 'Xuất toán',
        xmlType: 'XML1',
        field: 'SO_NGAY_DTRI',
        name: 'Kiểm soát Tiền ngày giường Điều trị ban ngày (07h - 17h) (XML1 vs XML3)',
        code: 'CHECK_BED_DAYS_DAYCARE(MA_LOAI_KCB, NGAY_VAO, NGAY_RA)',
        conditionField: 'MA_NHOM',
        conditionValue: '14,15',
        description: 'Đối chiếu số ngày giường điều trị ban ngày (mã KCB 04) trong khung giờ hành chính (07:00 - 17:00). Mốc tính 1 ngày giường là ≥ 4 giờ trong giờ hành chính.',
        errorMessage: 'Lệch số lượng ngày giường điều trị ban ngày chuẩn (khung giờ HC 07h-17h) so với thực tế kê khai trong XML3'
    },
    {
        id: 'rule_bhyt_rate_audit',
        active: true,
        checkNotNull: false,
        type: 'Xuất toán',
        xmlType: 'XML1',
        field: 'MA_THE_BHYT',
        name: 'Kiểm soát Tỷ lệ thanh toán BHYT (XML1 vs XML2, XML3)',
        code: 'CHECK_TYLE_TT_BHYT(MA_THE_BHYT, GT_THE_TU, GT_THE_DEN, NGAY_MIEN_CCT)',
        description: 'Đối chiếu tỷ lệ thanh toán BHYT (TYLE_TT_BH) trên XML2 và XML3 theo ký tự thứ 3 của thẻ BHYT (1,2,5=100%, 3=95%, 4=80%), thời hạn thẻ và mốc miễn cùng chi trả (NGAY_MIEN_CCT).',
        errorMessage: 'Sai lệch tỷ lệ thanh toán BHYT giữa thẻ và chi tiết dịch vụ/thuốc (XML2, XML3)'
    },
    {
        id: 'rule_nhan_thuoc_theo_hen_audit',
        active: true,
        checkNotNull: false,
        type: 'Xuất toán',
        xmlType: 'XML1',
        field: 'MA_LOAI_KCB',
        name: 'Kiểm tra KCB Nhận thuốc theo hẹn (MA_LOAI_KCB = 07) không được phát sinh chi phí ngoài thuốc',
        code: 'CHECK_NHAN_THUOC_THEO_HEN(MA_LOAI_KCB)',
        description: 'Căn cứ Phụ lục 01 QĐ 824/QĐ-BYT & QĐ 1804/QĐ-BYT (chỉ tiêu số 7): Loại hình KCB nhận thuốc theo hẹn (07) không thuộc trường hợp đi KCB, nghiêm cấm phát sinh các chi phí ngoài chi phí thuốc (tiền khám, xét nghiệm, CĐHA, PTTT, ngày giường...).',
        errorMessage: 'Hồ sơ Nhận thuốc theo hẹn (MA_LOAI_KCB = 07) nhưng phát sinh chi phí ngoài thuốc (xét nghiệm, CĐHA, khám, giường...)'
    },
    {
        id: 'rule_doituong_113_rate_audit',
        active: false,
        checkNotNull: false,
        type: 'Xuất toán',
        xmlType: 'XML1',
        field: 'MA_DOITUONG_KCB',
        name: 'Kiểm tra Mức hưởng BHYT (MUC_HUONG) của đối tượng 1.13 theo QĐ 3276/QĐ-BYT (Đã gộp vào PL5)',
        code: 'CHECK_DOITUONG_113_RATE(MA_DOITUONG_KCB, MUC_HUONG)',
        description: 'Kiểm tra mức hưởng BHYT (MUC_HUONG) đối tượng 1.13 theo QĐ 3276/QĐ-BYT (01/01/2025-30/06/2026: 0%; từ 01/07/2026: 50% × Mức hưởng thẻ). Đã gộp vào rule Rà soát Mã đối tượng KCB (rule_doituong_kcb_pl5_audit) để tránh báo trùng.',
        errorMessage: 'Đối tượng KCB 1.13 kê khai sai MUC_HUONG theo quy định QĐ 3276/QĐ-BYT'
    },
    {
        id: 'rule_loai_kcb_tt25_audit',
        active: true,
        checkNotNull: false,
        type: 'Xuất toán',
        xmlType: 'XML1',
        field: 'MA_LOAI_KCB',
        name: 'Rà soát hợp lệ Mã loại KCB (02, 03, 04, 05, 08, 09) theo Thông tư 25/2025/TT-BYT',
        code: 'CHECK_LOAI_KCB_TT25(MA_LOAI_KCB, MA_BENH_CHINH, NGAY_VAO, NGAY_RA)',
        description: 'Kiểm tra theo TT25/2025/TT-BYT: (1) Mã 02 không dùng cho bệnh dài ngày thuộc Phụ lục I TT25 & chiều ngược lại 05/08; (2) Mã 03/04 điều trị dưới 4h phải dùng mã 09; (3) Mã 04 ban ngày không lưu qua đêm (17h-07h); (4) Mã 05 có phát sinh DVKT phải chuyển sang mã 08.',
        errorMessage: 'Mã loại KCB (MA_LOAI_KCB) chưa đúng quy định Thông tư 25/2025/TT-BYT'
    },
    {
        id: 'rule_doituong_kcb_pl5_audit',
        active: true,
        checkNotNull: false,
        type: 'Xuất toán',
        xmlType: 'XML1',
        field: 'MA_DOITUONG_KCB',
        name: 'Rà soát Mã đối tượng KCB (Phụ lục 5 QĐ-BYT 2025 & Phụ lục II TT 01/2025)',
        code: 'CHECK_DOITUONG_KCB_PL5(MA_DOITUONG_KCB, MA_LOAI_KCB, MA_BENH_CHINH, GIAY_CHUYEN_TUYEN)',
        description: 'Kiểm tra chéo 26 mã Phụ lục 5: (1) 1.3/1.5 bắt buộc có XML1.GIAY_CHUYEN_TUYEN; (2) 1.13/1.14/1.18 chỉ ngoại trú, 1.15/3.6 chỉ nội trú; (3) 1.13/1.14 vs 1.16 theo Phụ lục II TT01/2025; (4) Đúng ĐKKCB 1.1, cấp BV cơ bản 50-70đ, tuổi sơ sinh 1.7 và tỷ lệ hưởng.',
        errorMessage: 'Mã đối tượng KCB (MA_DOITUONG_KCB) chưa đúng quy định Phụ lục 5'
    },
    {
        id: 'overlap_bhyt_1',
        active: true,
        checkNotNull: false,
        type: 'Xuất toán',
        xmlType: 'XML1',
        name: 'Trùng BHYT (Đè thời gian)',
        code: 'CHECK_OVERLAP_BHYT(MA_THE, NGAY_VAO, NGAY_RA, MA_LK)',
        errorMessage: 'Phát hiện đè thời gian điều trị với một hồ sơ khác cùng phiên tải lên.'
    },
    {
        id: '1768445961548',
        active: true,
        checkNotNull: false,
        type: 'Xuất toán',
        xmlType: 'XML3',
        field: 'MA_MAY',
        name: 'DVKT bắt buộc có mã máy nhưng MA_MAY để trống',
        description: 'Đối chiếu danh mục DVKT bắt buộc có mã máy từ Mẫu 05 với trường MA_MAY trong XML3 (miễn trừ các dịch vụ có bật tùy chọn Trả kết quả sau trên Mẫu 05).',
        code: "EXISTS_IN('Mau05_REQUIRE_MACHINE', MA_DICH_VU) && MA_MAY == null && !EXISTS_IN('Mau05_TRA_KQ_SAU', MA_DICH_VU)",
        errorMessage: 'Dịch vụ kỹ thuật [TEN_DICH_VU] (Mã: [MA_DICH_VU]) bắt buộc phải có Mã máy thực hiện (MA_MAY) theo quy định BHXH nhưng trong XML3 đang để trống'
    },
    {
        id: 'rule_mau06_machine_catalog_audit',
        active: true,
        checkNotNull: false,
        type: 'Xuất toán',
        xmlType: 'XML3',
        field: 'MA_MAY',
        name: 'Mã máy thực hiện (MA_MAY) không tồn tại trong Danh mục Thiết bị y tế (Mẫu 06/TB)',
        description: 'Kiểm tra mã máy thực hiện trong XML3: Nếu có kê khai mã máy (khác null và không rỗng) thì bắt buộc mã máy đó phải có trong Danh mục Thiết bị y tế Mẫu 06/TB đã phê duyệt. Báo lỗi nếu mã máy không tồn tại trong danh mục.',
        code: "MA_MAY != null && MA_MAY != '' && !EXISTS_IN('Mau06_MA_MAY', MA_MAY)",
        errorMessage: 'Mã máy thực hiện [{MA_MAY}] của dịch vụ {TEN_DICH_VU} (Mã: {MA_DICH_VU}) không tồn tại trong Danh mục Thiết bị y tế (Mẫu 06/TB) của bệnh viện'
    },
    {
        id: '1',
        active: true,
        checkNotNull: false,
        type: 'Xuất toán',
        xmlType: 'XML3',
        name: 'Không có ngày kết quả',
        code: 'NGAY_KQ == null',
        errorMessage: 'Dịch vụ yêu cầu có kết quả nhưng chưa có ngày kết quả'
    },
    {
        id: '2',
        active: true,
        checkNotNull: false,
        type: 'Xuất toán',
        xmlType: 'XML3',
        field: 'NGAY_YL',
        name: 'Y lệnh trước khi vào viện',
        code: 'NGAY_YL < XML1.NGAY_VAO',
        errorMessage: 'Ngày y lệnh nhỏ hơn ngày vào viện'
    },
    {
        id: '3',
        active: true,
        checkNotNull: false,
        type: 'Xuất toán',
        xmlType: 'XML3',
        field: 'NGAY_TH_YL',
        name: 'Ngày thực hiện sau ngày kết quả',
        code: 'NGAY_TH_YL > XML3.NGAY_KQ',
        errorMessage: 'Ngày thực hiện lớn hơn ngày kết quả'
    },
    {
        id: '4',
        active: true,
        checkNotNull: false,
        type: 'Xuất toán',
        xmlType: 'XML3',
        field: 'NGAY_KQ',
        name: 'Ngày kết quả sau ngày ra viện',
        code: "NGAY_KQ > XML1.NGAY_RA && !EXISTS_IN('Mau05_TRA_KQ_SAU', MA_DICH_VU)",
        errorMessage: 'Ngày kết quả lớn hơn ngày ra viện (không thuộc danh mục DVKT được phép trả kết quả sau)'
    },
    {
        id: '5',
        active: true,
        checkNotNull: false,
        type: 'Cảnh báo',
        xmlType: 'XML3',
        field: 'NGAY_TH_YL',
        name: 'Ngày thực hiện trước ngày y lệnh',
        code: 'NGAY_TH_YL < NGAY_YL',
        errorMessage: 'Ngày thực hiện nhỏ hơn ngày y lệnh'
    },
    {
        id: '6',
        active: true,
        checkNotNull: false,
        type: 'Xuất toán',
        xmlType: 'XML7',
        field: 'MA_TTDV',
        name: 'Thiếu mã tình trạng dịch vụ (Trạm y tế)',
        code: '(MA_TTDV == null || MA_TTDV == "") && XML1.MA_LOAI_KCB == "03"',
        errorMessage: 'Thiếu MA_TTDV đối với hồ sơ Trạm y tế (03)'
    },
    {
        id: '7',
        active: true,
        checkNotNull: false,
        type: 'Cảnh báo',
        xmlType: 'XML1',
        field: 'MA_THE_TAM',
        name: 'Sai định dạng Mã thẻ tạm',
        code: '(MA_THE_TAM != null && MA_THE_TAM != "") && (MA_THE_TAM.length != 15)',
        errorMessage: 'Mã thẻ tạm phải có độ dài 15 ký tự'
    },
    {
        id: '8',
        active: true,
        checkNotNull: false,
        type: 'Xuất toán',
        xmlType: 'XML1',
        field: 'MA_BENH',
        name: 'Mã không được dùng làm bệnh chính',
        code: "CHECK_ICD10('is_not_main_disease', MA_BENH)",
        errorMessage: 'Mã bệnh không được dùng làm bệnh chính theo TT06'
    },
    {
        id: '9',
        active: true,
        checkNotNull: false,
        type: 'Cảnh báo',
        xmlType: 'XML1',
        field: 'MA_BENH',
        name: 'Không khuyến khích làm bệnh chính',
        code: "CHECK_ICD10('not_recommended_main', MA_BENH)",
        errorMessage: 'Không khuyến khích dùng mã này làm bệnh chính'
    },
    {
        id: '10',
        active: true,
        checkNotNull: false,
        type: 'Cảnh báo',
        xmlType: 'XML1',
        field: 'MA_BENH',
        name: 'Bắt buộc có mã chi tiết hơn',
        code: "CHECK_ICD10('requires_more_specific', MA_BENH)",
        errorMessage: 'Mã bệnh yêu cầu mã chi tiết hơn (4 hoặc 5 ký tự)'
    },
    {
        id: '11',
        active: true,
        checkNotNull: false,
        type: 'Xuất toán',
        xmlType: 'XML1',
        field: 'MA_BENH',
        name: 'Chỉ dùng cho nguyên nhân tử vong',
        code: "CHECK_ICD10('is_death_cause_only', MA_BENH)",
        errorMessage: 'Mã bệnh này chỉ được sử dụng cho nguyên nhân tử vong'
    },
    {
        id: '12',
        active: true,
        checkNotNull: false,
        type: 'Xuất toán',
        xmlType: 'XML1',
        field: 'MA_BENH_KT',
        name: 'Mã bệnh kèm theo vượt quá số lượng',
        code: "CHECK_MAX_CODES(MA_BENH_KT, 12)",
        errorMessage: 'Mã bệnh kèm theo (MA_BENH_KT) có nhiều hơn 12 mã bệnh'
    },
    {
        id: 'rule_icd_non_bhyt_xml1',
        active: true,
        checkNotNull: false,
        type: 'Xuất toán',
        xmlType: 'XML1',
        field: 'MA_BENH_KT',
        name: 'Cảnh báo mã bệnh khám sức khỏe / không thanh toán BHYT (XML1)',
        description: 'Kiểm tra hồ sơ có thanh toán BHYT nhưng có mã bệnh thuộc danh sách tự khai báo (mặc định Z00.0) tại MA_BENH_CHINH, MA_BENH_KT hoặc MA_BENH_YHCT. Có thể tự thêm/sửa danh sách mã trong ngoặc đơn (cách nhau dấu phẩy hoặc ;, hỗ trợ dấu *).',
        code: "IS_BHYT_HOSO() && HAS_ANY_ICD('Z00.0', MA_BENH_CHINH, MA_BENH_KT, MA_BENH_YHCT)",
        errorMessage: 'Hồ sơ BHYT chứa mã bệnh khám sức khỏe / không được thanh toán BHYT trên XML1'
    },
    {
        id: 'rule_icd_non_bhyt_xml2',
        active: true,
        checkNotNull: false,
        type: 'Xuất toán',
        xmlType: 'XML2',
        field: 'MA_BENH',
        name: 'Cảnh báo mã bệnh khám sức khỏe / không thanh toán BHYT (XML2 - Thuốc)',
        description: 'Kiểm tra từng dòng thuốc thanh toán BHYT trong XML2 có chứa mã bệnh thuộc danh sách tự khai báo (mặc định Z00.0) tại MA_BENH hay không. Có thể tự thêm mã bệnh trong ngoặc đơn.',
        code: "IS_BHYT_LINE() && HAS_ANY_ICD('Z00.0', MA_BENH)",
        errorMessage: 'Dòng thuốc BHYT (XML2) chứa mã bệnh khám sức khỏe / không được thanh toán BHYT'
    },
    {
        id: 'rule_icd_non_bhyt_xml3',
        active: true,
        checkNotNull: false,
        type: 'Xuất toán',
        xmlType: 'XML3',
        field: 'MA_BENH',
        name: 'Cảnh báo mã bệnh khám sức khỏe / không thanh toán BHYT (XML3 - DVKT)',
        description: 'Kiểm tra từng dòng DVKT/VTYT thanh toán BHYT trong XML3 có chứa mã bệnh thuộc danh sách tự khai báo (mặc định Z00.0) tại MA_BENH hay không. Có thể tự thêm mã bệnh trong ngoặc đơn.',
        code: "IS_BHYT_LINE() && HAS_ANY_ICD('Z00.0', MA_BENH)",
        errorMessage: 'Dòng DVKT/VTYT BHYT (XML3) chứa mã bệnh khám sức khỏe / không được thanh toán BHYT'
    },
    {
        id: 'rule_icd10_yhct_audit',
        active: true,
        checkNotNull: false,
        type: 'Xuất toán',
        xmlType: 'XML1',
        field: 'MA_BENH_YHCT',
        name: 'MA_BENH_YHCT không nằm trong Danh mục ICD TT06 2026',
        description: 'Kiểm tra các mã bệnh YHCT (XML1, phân cách dấu ;) có tồn tại trong Danh mục ICD-10 chuẩn của bệnh viện hay không.',
        code: "CHECK_NOT_IN_ICD10(MA_BENH_YHCT)",
        errorMessage: 'MA_BENH_YHCT không nằm trong Danh mục ICD TT06 2026'
    },
    {
        id: 'rule_icd10_xml2_audit',
        active: true,
        checkNotNull: false,
        type: 'Xuất toán',
        xmlType: 'XML2',
        field: 'MA_BENH',
        name: 'Mã bệnh (MA_BENH) trong XML2 không nằm trong Danh mục ICD TT06 2026',
        description: 'Kiểm tra trường MA_BENH trên từng dòng thuốc XML2 (có thể nhiều mã cách nhau dấu ;) xem có mã nào không tồn tại trong Danh mục ICD-10 chuẩn hay không.',
        code: "CHECK_NOT_IN_ICD10(MA_BENH)",
        errorMessage: 'Mã bệnh (MA_BENH) trong XML2 không nằm trong Danh mục ICD TT06 2026'
    },
    {
        id: 'rule_icd10_xml3_audit',
        active: true,
        checkNotNull: false,
        type: 'Xuất toán',
        xmlType: 'XML3',
        field: 'MA_BENH',
        name: 'Mã bệnh (MA_BENH) trong XML3 không nằm trong Danh mục ICD TT06 2026',
        description: 'Kiểm tra trường MA_BENH trên từng dòng DVKT/VTYT XML3 (có thể nhiều mã cách nhau dấu ;) xem có mã nào không tồn tại trong Danh mục ICD-10 chuẩn hay không.',
        code: "CHECK_NOT_IN_ICD10(MA_BENH)",
        errorMessage: 'Mã bệnh (MA_BENH) trong XML3 không nằm trong Danh mục ICD TT06 2026'
    }
];
