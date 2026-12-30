'use client';

import React, { useState, useEffect } from 'react';
import ExcelJS from 'exceljs';
import { saveAs } from 'file-saver';
import { HosoRecord, parseXmlContent, getXmlDataList, ExtendedHosoRecord } from '@/lib/xml';
import { addRecordsToDB, loadRecordsFromDB, clearDB } from '@/lib/db';
import { collectXmlSourcesFromFiles, CollectedXmlSources } from '@/lib/zipXmlReader';

import { DEFAULT_RULES, ValidationEngine, ValidationRule, ValidationResult } from '@/lib/validation';
import { useRules } from "@/hooks/useRules";
import { copyToClipboard } from '@/utils/clipboard';
import { getBasePath } from '@/utils/config';
import { addWorkingDays, calculateRemainingTime } from '@/utils/dateUtils';


import { useAuth } from '@/contexts/AuthContext';
import { useRouter } from 'next/navigation';
import {
    Table, Button, Upload, Tabs, Tag, message, Card, Input, Space,
    Descriptions, Badge, Spin, Progress, Modal, Select, Tooltip, Row, Col, Alert, Switch, Dropdown, Menu, InputNumber, DatePicker
} from 'antd';
import {
    InboxOutlined, UploadOutlined, FileExcelOutlined, SearchOutlined,
    CheckCircleOutlined, CloseCircleOutlined, ReloadOutlined, DeleteOutlined,
    CloudUploadOutlined, CloudDownloadOutlined, ContainerOutlined, SettingOutlined, ToolOutlined, ExperimentOutlined,
    MedicineBoxOutlined, CheckOutlined, EditOutlined, ClockCircleOutlined,
    DesktopOutlined, AuditOutlined, DownOutlined, IdcardOutlined
} from '@ant-design/icons';
import type { UploadProps, MenuProps } from 'antd';
import BedDaysAuditModal from '@/app/(modules)/xml-checker/_components/BedDaysAuditModal';
import MachineAuditModal from '@/app/(modules)/xml-checker/_components/MachineAuditModal';
import KcbTypeAuditModal from '@/app/(modules)/xml-checker/_components/KcbTypeAuditModal';
import DoiTuongKcbAuditModal from '@/app/(modules)/xml-checker/_components/DoiTuongKcbAuditModal';
import { calculateBedDaysForRecord, parseAllowedMaNhom, parseExcludedMaBenh } from '@/app/(modules)/xml-checker/_components/bedDaysCalculator';
import {
    auditKcbTypeForRecord,
    DEFAULT_KCB_TYPE_AUDIT_OPTIONS,
    KcbTypeAuditOptions,
    loadKcbAuditOptionsFromStorage,
    saveKcbAuditOptionsToStorage,
} from '@/app/(modules)/xml-checker/_components/kcbTypeCalculator';
import {
    auditDoiTuongKcbForRecord,
    DEFAULT_DOITUONG_KCB_AUDIT_OPTIONS,
    DoiTuongKcbAuditOptions,
    loadDoiTuongAuditOptionsFromStorage,
    saveDoiTuongAuditOptionsToStorage,
} from '@/app/(modules)/xml-checker/_components/doiTuongKcbCalculator';
import type { ColumnsType } from 'antd/es/table';
import dayjs from 'dayjs';

const { Dragger } = Upload;
const { TabPane } = Tabs;
const { Option } = Select;

// --- Helper Functions (Generic) ---
const renderValue = (val: any) => {
    if (val === null || val === undefined) return '';
    if (typeof val === 'object') {
        return val.__cdata !== undefined ? String(val.__cdata) : '';
    }
    return String(val);
};

const formatDateTime = (dateStr: any) => {
    const s = renderValue(dateStr);
    if (!s) return '';
    if (s.length === 12) { // YYYYMMDDHHmm
        return `${s.substring(6, 8)}/${s.substring(4, 6)}/${s.substring(0, 4)} ${s.substring(8, 10)}:${s.substring(10, 12)}`;
    }
    if (s.length >= 14) {
        return `${s.substring(6, 8)}/${s.substring(4, 6)}/${s.substring(0, 4)} ${s.substring(8, 10)}:${s.substring(10, 12)}`;
    }
    if (s.length >= 8) {
        return `${s.substring(6, 8)}/${s.substring(4, 6)}/${s.substring(0, 4)}`;
    }
    return s;
};

// Helper: Get Columns for Generic Table
const getDynamicColumns = (
    dataList: any[],
    rules: ValidationRule[] = [],
    xmlType: string = '',
    filters: Record<string, string> = {},
    setFilters: React.Dispatch<React.SetStateAction<Record<string, string>>>
) => {
    // 1. Gather all keys
    const keys = new Set<string>();
    dataList.forEach(item => {
        if (item && typeof item === 'object') {
            Object.keys(item).forEach(k => {
                if (k !== '__cdata' && !k.startsWith('_') && k !== 'STT' && k !== 'MA_LK') {
                    keys.add(k);
                }
            });
        }
    });

    if (xmlType) {
        rules.filter(r => r.xmlType === xmlType && r.active && r.field && r.field !== '___CUSTOM___').forEach(r => {
            if (r.field && !keys.has(r.field)) {
                keys.add(r.field);
            }
        });
    }

    const sortedKeys = Array.from(keys).sort((a, b) => {
        const priority = ['MA_LK', 'NGAY_YL', 'NGAY_TH_YL', 'NGAY_KQ', 'MA_DICH_VU', 'TEN_DICH_VU', 'MA_THUOC', 'TEN_THUOC'];
        const idxA = priority.indexOf(a);
        const idxB = priority.indexOf(b);
        if (idxA !== -1 && idxB !== -1) return idxA - idxB;
        if (idxA !== -1) return -1;
        if (idxB !== -1) return 1;
        return 0;
    });

    // 2. Build Antd Columns
    const columns: ColumnsType<any> = [
        {
            title: 'STT',
            key: 'stt',
            width: 60,
            align: 'center',
            render: (_: any, __: any, index: number) => index + 1,
            fixed: 'left',
        },
        ...sortedKeys.map(key => ({
            title: (
                <div className="flex flex-col gap-1">
                    <span>{key}</span>
                    <Input
                        placeholder="Tìm..."
                        size="small"
                        allowClear
                        value={filters?.[key] || ''}
                        onChange={(e) => setFilters(prev => ({ ...prev, [key]: e.target.value }))}
                        onClick={(e) => e.stopPropagation()}
                        className="font-normal"
                    />
                </div>
            ),
            dataIndex: key,
            key: key,
            width: 150,
            ellipsis: true,
            render: (text: any) => {
                const val = (key.includes('NGAY') || key.includes('THOI_GIAN')) ? formatDateTime(text) : renderValue(text);
                return (
                    <Tooltip title={val} placement="topLeft">
                        <span onClick={() => {
                            copyToClipboard(val);
                            message.info('Copied!');
                        }} className="cursor-copy text-xs text-slate-700 font-medium">{val}</span>
                    </Tooltip>
                );
            },
            sorter: (a: any, b: any) => {
                const vA = renderValue(a[key]);
                const vB = renderValue(b[key]);
                return vA.localeCompare(vB);
            },
        }))
    ];

    return columns;
};

const fetchIcd10Map = async (recordsToValidate: ExtendedHosoRecord[]): Promise<Record<string, any>> => {
    const allCodes = new Set<string>();
    const extractCodeStr = (v: unknown): string => {
        if (v === null || v === undefined) return '';
        if (typeof v === 'object') {
            const obj = v as Record<string, unknown>;
            if (obj.__cdata !== undefined) return String(obj.__cdata).trim();
            if (obj['#text'] !== undefined) return String(obj['#text']).trim();
        }
        return String(v).trim();
    };
    const addSingleCode = (rawVal: unknown) => {
        const s = extractCodeStr(rawVal);
        if (s) {
            allCodes.add(s);
            allCodes.add(s.toUpperCase());
        }
    };
    const addMultiCodes = (rawVal: unknown) => {
        const s = extractCodeStr(rawVal);
        if (!s) return;
        s.split(';').forEach(k => {
            const trimmed = k.trim();
            if (trimmed) {
                allCodes.add(trimmed);
                allCodes.add(trimmed.toUpperCase());
            }
        });
    };

    recordsToValidate.forEach(r => {
        // XML1: MA_BENH_CHINH có 1 mã; MA_BENH_KT, MA_BENH_YHCT có thể nhiều mã cách nhau dấu ';'
        addSingleCode(r.summary?.MA_BENH);
        addSingleCode(r.summary?.MA_BENH_CHINH);
        addMultiCodes(r.summary?.MA_BENHKHAC);
        addMultiCodes(r.summary?.MA_BENH_KT);
        addMultiCodes(r.summary?.MA_BENH_YHCT);

        // XML2 & XML3: MA_BENH trên từng dòng chi tiết có thể nhiều mã cách nhau dấu ';'
        r.groups?.forEach(g => {
            if (g.type === 'XML2' || g.type === 'XML3') {
                const items = getXmlDataList(g);
                if (Array.isArray(items)) {
                    items.forEach(item => addMultiCodes(item?.MA_BENH));
                }
            }
        });
    });

    if (allCodes.size === 0) return {};

    try {
        const icdRes = await fetch(`${getBasePath()}/api/icd10/validate`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ codes: Array.from(allCodes) })
        });
        if (icdRes.ok) {
            const data = await icdRes.json();
            return data.data || {};
        }
    } catch (e) {
        console.error('Lỗi khi fetch ICD-10:', e);
    }
    return {};
};

const fetchMasterDataForRules = async (rulesToProcess: ValidationRule[]): Promise<Record<string, Set<string>>> => {
    if (!rulesToProcess || rulesToProcess.length === 0) return {};
    const refs = new Set<string>();
    rulesToProcess.forEach(rule => {
        if (!rule.active) return;
        
        if (rule.code) {
            const matches = rule.code.matchAll(/EXISTS_IN\(\s*['"]([^'"]+)['"]/g);
            for (const match of matches) {
                if (match[1]) refs.add(match[1]);
            }
            
            const mismatchMatches = rule.code.matchAll(/CHECK_MISMATCH\(\s*['"]([^'"]+)['"]/g);
            for (const match of mismatchMatches) {
                if (match[1]) refs.add(match[1]);
            }
            
            const priceMismatchMatches = rule.code.matchAll(/CHECK_PRICE_MISMATCH_MAU03_04\(\s*['"]([^'"]+)['"]/g);
            for (const match of priceMismatchMatches) {
                if (match[1]) refs.add(match[1]);
            }

            if (rule.code.includes('CHECK_MAU05_PRICE_MISMATCH')) {
                refs.add('Mau05_PRICE_MAP');
            }
            if (rule.code.includes('CHECK_LOAI_KCB_TT25')) {
                refs.add('ICD10_PL1_TT25');
            }
            if (rule.code.includes('CHECK_DOITUONG_KCB_PL5')) {
                refs.add('ICD10_PL1_TT25');
                refs.add('ICD10_PL2_TT01');
            }
        }
        if (rule.mathExpression) {
            const mathMatches = rule.mathExpression.matchAll(/EXISTS_IN\(\s*['"]([^'"]+)['"]/g);
            for (const match of mathMatches) {
                if (match[1]) refs.add(match[1]);
            }
            
            const mathMismatchMatches = rule.mathExpression.matchAll(/CHECK_MISMATCH\(\s*['"]([^'"]+)['"]/g);
            for (const match of mathMismatchMatches) {
                if (match[1]) refs.add(match[1]);
            }
            
            const mathPriceMismatchMatches = rule.mathExpression.matchAll(/CHECK_PRICE_MISMATCH_MAU03_04\(\s*['"]([^'"]+)['"]/g);
            for (const match of mathPriceMismatchMatches) {
                if (match[1]) refs.add(match[1]);
            }

            if (rule.mathExpression.includes('CHECK_MAU05_PRICE_MISMATCH')) {
                refs.add('Mau05_PRICE_MAP');
            }
            if (rule.mathExpression.includes('CHECK_LOAI_KCB_TT25')) {
                refs.add('ICD10_PL1_TT25');
            }
            if (rule.mathExpression.includes('CHECK_DOITUONG_KCB_PL5')) {
                refs.add('ICD10_PL1_TT25');
                refs.add('ICD10_PL2_TT01');
            }
        }
    });

    if (refs.size === 0) return {};

    try {
        const params = Array.from(refs).map(r => `refs=${encodeURIComponent(r)}`).join('&');
        const res = await fetch(`${getBasePath()}/api/dynamic-master?${params}&_t=${Date.now()}`, {
            cache: 'no-store'
        });
        if (res.ok) {
            const data = await res.json();
            const parsedData: Record<string, Set<string>> = {};
            for (const key in data) {
                parsedData[key] = new Set(data[key]);
            }
            return parsedData;
        }
    } catch (error) {
        console.error("Error fetching dynamic master data:", error);
    }
    return {};
};

const applyIcd10Validation = (r: ExtendedHosoRecord, icd10Map: Record<string, any>) => {
    if (!r.validationResults) r.validationResults = [];
    
    const maBenh = r.summary?.MA_BENH;
    if (maBenh && icd10Map[maBenh]) {
        const icdInfo = icd10Map[maBenh];
        if (icdInfo.found) {
            if (icdInfo.is_not_main_disease) {
                r.validationResults.push({
                    ruleId: 'ICD10_NOT_MAIN',
                    ruleName: 'Mã không được dùng làm bệnh chính',
                    type: 'Xuất toán',
                    xmlType: 'XML1',
                    field: 'MA_BENH',
                    message: `Mã bệnh chính ${maBenh} không được dùng làm bệnh chính theo Thông tư 06`,
                    isError: true
                });
            }
            if (icdInfo.not_recommended_main) {
                r.validationResults.push({
                    ruleId: 'ICD10_NOT_REC_MAIN',
                    ruleName: 'Không khuyến khích làm bệnh chính',
                    type: 'Cảnh báo',
                    xmlType: 'XML1',
                    field: 'MA_BENH',
                    message: `Mã bệnh chính ${maBenh} không khuyến khích dùng làm bệnh chính`,
                    isError: true
                });
            }
            if (icdInfo.requires_more_specific) {
                r.validationResults.push({
                    ruleId: 'ICD10_REQ_SPECIFIC',
                    ruleName: 'Bắt buộc có mã chi tiết hơn',
                    type: 'Cảnh báo',
                    xmlType: 'XML1',
                    field: 'MA_BENH',
                    message: `Mã bệnh ${maBenh} yêu cầu mã chi tiết hơn (4 hoặc 5 ký tự)`,
                    isError: true
                });
            }
            if (icdInfo.is_death_cause_only) {
                r.validationResults.push({
                    ruleId: 'ICD10_DEATH_ONLY',
                    ruleName: 'Chỉ dùng cho nguyên nhân tử vong',
                    type: 'Xuất toán',
                    xmlType: 'XML1',
                    field: 'MA_BENH',
                    message: `Mã bệnh ${maBenh} chỉ được sử dụng cho nguyên nhân tử vong`,
                    isError: true
                });
            }
        }
    }
    
    if (r.summary?.MA_BENHKHAC) {
        const khac = String(r.summary.MA_BENHKHAC).split(';');
        khac.forEach(k => {
            const code = k.trim();
            if (code && icd10Map[code]) {
                const icdInfo = icd10Map[code];
                if (icdInfo.found) {
                    if (icdInfo.requires_more_specific) {
                        r.validationResults.push({
                            ruleId: 'ICD10_REQ_SPECIFIC_KHAC',
                            ruleName: 'Bắt buộc có mã chi tiết hơn',
                            type: 'Cảnh báo',
                            xmlType: 'XML1',
                            field: 'MA_BENHKHAC',
                            message: `Mã bệnh kèm theo ${code} yêu cầu mã chi tiết hơn`,
                            isError: true
                        });
                    }
                    if (icdInfo.is_death_cause_only) {
                        r.validationResults.push({
                            ruleId: 'ICD10_DEATH_ONLY',
                            ruleName: 'Chỉ dùng cho nguyên nhân tử vong',
                            type: 'Xuất toán',
                            xmlType: 'XML1',
                            field: 'MA_BENHKHAC',
                            message: `Mã bệnh kèm theo ${code} chỉ được sử dụng cho nguyên nhân tử vong`,
                            isError: true
                        });
                    }
                }
            }
        });
    }
};

export default function XmlReader() {
    const { user: authUser } = useAuth();
    const canUploadFile = authUser?.role === 'ADMIN' || authUser?.role === 'CNTT' || authUser?.role === 'BHYT';
    
    const router = useRouter();
    const [records, setRecords] = useState<ExtendedHosoRecord[]>([]);
    const [departments, setDepartments] = useState<Record<string, string>>({});
    const [selectedRecord, setSelectedRecord] = useState<ExtendedHosoRecord | null>(null);
    const [sortOrder, setSortOrder] = useState<'asc' | 'desc' | null>(null);
    const [selectedKhoa, setSelectedKhoa] = useState<string | null>(null);


    const [activeTab, setActiveTab] = useState<string>('XML1');
    const [user, setUser] = useState<any>(null);
    interface ProcessingProgressState {
        current: number;
        total: number;
        stageText?: string;
        percent?: number;
    }
    const [processingProgress, setProcessingProgress] = useState<ProcessingProgressState | null>(null);
    const isUploadingRef = React.useRef(false);
    
    // Special char scanner states
    const [isSpecialCharModalVisible, setIsSpecialCharModalVisible] = useState(false);
    const [specialCharMaLk, setSpecialCharMaLk] = useState('');
    const [specialCharLoading, setSpecialCharLoading] = useState(false);
    const [specialCharResults, setSpecialCharResults] = useState<any[] | null>(null);
    const [specialCharFilterXml, setSpecialCharFilterXml] = useState<string | null>(null);
    const [specialCharFilterField, setSpecialCharFilterField] = useState<string | null>(null);

    const { rules, saveRules, isLoaded: isRulesLoaded, reloadRules } = useRules();
    
    // Modal đối soát mã máy XML3 & Đề xuất Mẫu 06
    const [isMachineAuditModalOpen, setIsMachineAuditModalOpen] = useState(false);
    const mau06Rule = React.useMemo(() => {
        const matches = rules.filter(r => r.id === 'rule_mau06_machine_catalog_audit' || r.code?.includes('Mau06_MA_MAY'));
        return matches.find(r => r.active) || matches[0];
    }, [rules]);
    const mau05Rule = React.useMemo(() => {
        const matches = rules.filter(r => r.id === '1768445961548' || r.code?.includes('Mau05_REQUIRE_MACHINE'));
        return matches.find(r => r.active) || matches[0];
    }, [rules]);
    const isMau06RuleActive = mau06Rule ? Boolean(mau06Rule.active) : true;
    const isMau05RuleActive = mau05Rule ? Boolean(mau05Rule.active) : true;

    const machineErrorCount = React.useMemo(() => {
        if (!isMau06RuleActive && !isMau05RuleActive) return 0;
        return records.filter(r => r.validationResults?.some(v => {
            if (!isMau06RuleActive && (v.ruleId === 'rule_mau06_machine_catalog_audit' || v.ruleId === mau06Rule?.id || v.message?.toLowerCase().includes('mẫu 06'))) {
                return false;
            }
            if (!isMau05RuleActive && (v.ruleId === '1768445961548' || v.ruleId === mau05Rule?.id || v.message?.toLowerCase().includes('bắt buộc phải có mã máy'))) {
                return false;
            }
            return (
                v.ruleId === 'rule_mau06_machine_catalog_audit' ||
                v.ruleId === '1768445961548' ||
                v.ruleId?.includes('mau06') ||
                v.ruleName?.toLowerCase().includes('mã máy') ||
                v.message?.toLowerCase().includes('mã máy') ||
                v.message?.toLowerCase().includes('mẫu 06') ||
                v.message?.toLowerCase().includes('mau06')
            );
        })).length;
    }, [records, isMau06RuleActive, isMau05RuleActive, mau06Rule, mau05Rule]);

    // Modal đối soát tiền ngày giường & Khoa phòng
    const [isBedAuditModalOpen, setIsBedAuditModalOpen] = useState(false);
    const bedDaysRule = rules.find(r => r.id === 'rule_bed_days_audit' || r.code?.includes('CHECK_BED_DAYS') || r.name?.includes('ngày giường'));
    const isBedDaysRuleActive = bedDaysRule ? Boolean(bedDaysRule.active) : false;
    const allowedMaNhomForBed = (bedDaysRule?.conditionField === 'MA_NHOM' && bedDaysRule?.conditionValue)
        ? bedDaysRule.conditionValue
        : (bedDaysRule?.conditionValue || '14,15');
    const excludedMaBenhForBed = bedDaysRule?.excludeConditionValue;

    const bedErrorCount = React.useMemo(() => {
        // Nếu quy tắc bị TẮT (disable) -> Tuyệt đối không hiển thị huy hiệu báo lỗi (trả về 0)
        if (!isBedDaysRuleActive) return 0;

        // 1. Nếu hồ sơ đã có kết quả validation từ rule_bed_days_audit hoặc quy tắc ngày giường
        const fromValidation = records.filter(r => r.validationResults?.some(v => 
            v.ruleId === 'rule_bed_days_audit' || 
            v.ruleName?.includes('Kiểm soát Tiền ngày giường') || 
            (v.message?.includes('ngày giường') && (v.message?.includes('THỪA') || v.message?.includes('THIẾU') || v.message?.includes('Xuất toán')))
        )).length;

        if (fromValidation > 0) return fromValidation;

        // 2. Fallback tính trực tiếp trên records nếu chưa chạy lại kiểm tra (để badge luôn khớp số ca thừa trong Modal)
        if (records.length === 0) return 0;
        const allowedNhom = parseAllowedMaNhom(allowedMaNhomForBed);
        const excludedMaBenh = parseExcludedMaBenh(excludedMaBenhForBed);
        return records.filter(r => {
            const audit = calculateBedDaysForRecord(r, allowedNhom, departments, excludedMaBenh);
            return audit.status === 'OVER_BED' || audit.status === 'INVALID_KCB';
        }).length;
    }, [records, isBedDaysRuleActive, allowedMaNhomForBed, excludedMaBenhForBed, departments]);

    // Modal Rà soát Mã loại KCB (Thông tư 25/2025/TT-BYT)
    const [isKcbTypeAuditModalOpen, setIsKcbTypeAuditModalOpen] = useState(false);
    const [pl1IcdMap, setPl1IcdMap] = useState<Record<string, string>>({});
    const [pl1ConditionMap, setPl1ConditionMap] = useState<Record<string, string>>({});
    const [pl1Loading, setPl1Loading] = useState<boolean>(false);
    const [kcbAuditOptions, setKcbAuditOptions] = useState<KcbTypeAuditOptions>(DEFAULT_KCB_TYPE_AUDIT_OPTIONS);

    useEffect(() => {
        setKcbAuditOptions(loadKcbAuditOptionsFromStorage());
    }, []);

    const handleKcbAuditOptionsChange = (nextOptions: KcbTypeAuditOptions) => {
        setKcbAuditOptions(nextOptions);
        saveKcbAuditOptionsToStorage(nextOptions);
    };

    const kcbTt25Rule = rules.find(
        r => r.id === 'rule_loai_kcb_tt25_audit' || r.code?.includes('CHECK_LOAI_KCB_TT25')
    );
    const isKcbTt25RuleActive = kcbTt25Rule ? Boolean(kcbTt25Rule.active) : true;

    const kcbTypeErrorCount = React.useMemo(() => {
        if (!isKcbTt25RuleActive || records.length === 0) return 0;
        return records.filter(r => auditKcbTypeForRecord(r, pl1IcdMap, kcbAuditOptions, departments).isError).length;
    }, [records, isKcbTt25RuleActive, pl1IcdMap, kcbAuditOptions, departments]);

    // Modal Rà soát Mã đối tượng KCB (Phụ lục 5 QĐ-BYT 2025 & Phụ lục II TT01/2025)
    const [isDoiTuongAuditModalOpen, setIsDoiTuongAuditModalOpen] = useState(false);
    const [pl2IcdMap, setPl2IcdMap] = useState<Record<string, string>>({});
    const [pl2ConditionMap, setPl2ConditionMap] = useState<Record<string, string>>({});
    const [pl2Loading, setPl2Loading] = useState<boolean>(false);
    const [doiTuongAuditOptions, setDoiTuongAuditOptions] = useState<DoiTuongKcbAuditOptions>(DEFAULT_DOITUONG_KCB_AUDIT_OPTIONS);

    useEffect(() => {
        setDoiTuongAuditOptions(loadDoiTuongAuditOptionsFromStorage());
    }, []);

    const handleDoiTuongAuditOptionsChange = (nextOptions: DoiTuongKcbAuditOptions) => {
        setDoiTuongAuditOptions(nextOptions);
        saveDoiTuongAuditOptionsToStorage(nextOptions);
    };

    const doiTuongPl5Rule = rules.find(
        r => r.id === 'rule_doituong_kcb_pl5_audit' || r.code?.includes('CHECK_DOITUONG_KCB_PL5')
    );
    const isDoiTuongPl5RuleActive = doiTuongPl5Rule ? Boolean(doiTuongPl5Rule.active) : true;

    const doiTuongErrorCount = React.useMemo(() => {
        if (!isDoiTuongPl5RuleActive || records.length === 0) return 0;
        return records.filter(r =>
            auditDoiTuongKcbForRecord(
                r,
                pl2IcdMap,
                pl1IcdMap,
                doiTuongAuditOptions,
                departments,
                undefined,
                undefined,
                pl2ConditionMap,
                pl1ConditionMap
            ).isError
        ).length;
    }, [records, isDoiTuongPl5RuleActive, pl2IcdMap, pl1IcdMap, pl2ConditionMap, pl1ConditionMap, doiTuongAuditOptions, departments]);

    const totalAuditErrorCount = machineErrorCount + bedErrorCount + kcbTypeErrorCount + doiTuongErrorCount;

    const auditMenuItems: MenuProps['items'] = [
        {
            key: 'machine',
            icon: <DesktopOutlined style={{ color: '#4f46e5', fontSize: 15 }} />,
            label: (
                <div className="flex items-center justify-between gap-4 min-w-[250px] py-0.5">
                    <div>
                        <div className="font-semibold text-slate-800">Đối soát mã máy XML</div>
                        <div className="text-[11px] text-slate-500">Kiểm tra & đề xuất mã máy XML3 theo Mẫu 06</div>
                    </div>
                    <Badge count={machineErrorCount} overflowCount={999} showZero color={machineErrorCount > 0 ? '#4f46e5' : '#94a3b8'} />
                </div>
            ),
        },
        {
            key: 'bed',
            icon: <MedicineBoxOutlined style={{ color: '#0284c7', fontSize: 15 }} />,
            label: (
                <div className="flex items-center justify-between gap-4 min-w-[250px] py-0.5">
                    <div>
                        <div className="font-semibold text-slate-800">Kiểm soát Ngày giường</div>
                        <div className="text-[11px] text-slate-500">Đối chiếu XML1 vs XML3 theo Thông tư 39</div>
                    </div>
                    <Badge count={bedErrorCount} overflowCount={999} showZero color={bedErrorCount > 0 ? '#0284c7' : '#94a3b8'} />
                </div>
            ),
        },
        {
            key: 'kcb_tt25',
            icon: <AuditOutlined style={{ color: '#be123c', fontSize: 15 }} />,
            label: (
                <div className="flex items-center justify-between gap-4 min-w-[250px] py-0.5">
                    <div>
                        <div className="font-semibold text-slate-800">Rà soát Loại KCB (TT25)</div>
                        <div className="text-[11px] text-slate-500">Kiểm tra mã 02, 03, 04, 05, 08, 09 (TT25/2025)</div>
                    </div>
                    <Badge count={kcbTypeErrorCount} overflowCount={999} showZero color={kcbTypeErrorCount > 0 ? '#be123c' : '#94a3b8'} />
                </div>
            ),
        },
        {
            key: 'doituong_pl5',
            icon: <IdcardOutlined style={{ color: '#7c3aed', fontSize: 15 }} />,
            label: (
                <div className="flex items-center justify-between gap-4 min-w-[250px] py-0.5">
                    <div>
                        <div className="font-semibold text-slate-800">Rà soát Mã đối tượng KCB (PL5)</div>
                        <div className="text-[11px] text-slate-500">1.13/1.15/1.16 (PL II), 1.3/1.5 (Giấy CT), 1.1</div>
                    </div>
                    <Badge count={doiTuongErrorCount} overflowCount={999} showZero color={doiTuongErrorCount > 0 ? '#7c3aed' : '#94a3b8'} />
                </div>
            ),
        },
    ];

    const handleAuditMenuClick: MenuProps['onClick'] = ({ key }) => {
        if (key === 'machine') setIsMachineAuditModalOpen(true);
        else if (key === 'bed') setIsBedAuditModalOpen(true);
        else if (key === 'kcb_tt25') setIsKcbTypeAuditModalOpen(true);
        else if (key === 'doituong_pl5') setIsDoiTuongAuditModalOpen(true);
    };

    const [mainFilter, setMainFilter] = useState<string>('ERROR');
    const [searchText, setSearchText] = useState('');
    const [showDetailErrorsOnly, setShowDetailErrorsOnly] = useState(false);
    const [colFilters, setColFilters] = useState<Record<string, string>>({});
    const [detailFilters, setDetailFilters] = useState<Record<string, string>>({});
    const [headerDepartmentFilter, setHeaderDepartmentFilter] = useState<string | null>(null);
    const [hasGiayHenFilter, setHasGiayHenFilter] = useState<boolean>(false);
    const [headerMaDTFilter, setHeaderMaDTFilter] = useState<string | null>(null);
    const [headerMaLoaiKCBFilter, setHeaderMaLoaiKCBFilter] = useState<string | null>(null);
    const [tablePagination, setTablePagination] = useState({ current: 1, pageSize: 10 });
    const [initialDBLoadDone, setInitialDBLoadDone] = useState(false);
    const [masterData, setMasterData] = useState<Record<string, Set<string>>>({});
    const [sentRecordsSet, setSentRecordsSet] = useState<Set<string>>(new Set());
    const [sentMaBnSet, setSentMaBnSet] = useState<Set<string>>(new Set());
    const [sentRecordsDetails, setSentRecordsDetails] = useState<Record<string, any>>({});
    const [editDeadlineDays, setEditDeadlineDays] = useState<number>(3);
    const [isConfigModalVisible, setIsConfigModalVisible] = useState(false);

    // Trạng thái hồ sơ đã sửa (Lưu bền vững trên Local máy tính của người dùng)
    const [localEditedRecords, setLocalEditedRecords] = useState<Set<string>>(new Set());

    useEffect(() => {
        try {
            const saved = localStorage.getItem('xml_checker_local_edited_records');
            if (saved) {
                const list = JSON.parse(saved);
                if (Array.isArray(list)) {
                    setLocalEditedRecords(new Set(list));
                }
            }
        } catch (e) {
            console.warn('Could not load local edited records from localStorage:', e);
        }
    }, []);

    const toggleLocalEditedRecord = (maLk: string) => {
        if (!maLk) return;
        setLocalEditedRecords(prev => {
            const next = new Set(prev);
            if (next.has(maLk)) {
                next.delete(maLk);
            } else {
                next.add(maLk);
            }
            try {
                localStorage.setItem('xml_checker_local_edited_records', JSON.stringify(Array.from(next)));
            } catch (e) {
                console.warn('Could not save local edited records to localStorage:', e);
            }
            return next;
        });
    };

    // Quét động danh sách thời gian còn lại thực tế có trong dữ liệu records
    const remainingTimeOptions = React.useMemo(() => {
        const set = new Set<string>();
        records.forEach(r => {
            const ngayRaStr = String(r.summary?.NGAY_RA || '');
            if (ngayRaStr && ngayRaStr.length >= 8) {
                const year = parseInt(ngayRaStr.substring(0, 4));
                const month = parseInt(ngayRaStr.substring(4, 6)) - 1;
                const day = parseInt(ngayRaStr.substring(6, 8));
                let hour = 0; let min = 0;
                if (ngayRaStr.length >= 12) {
                    hour = parseInt(ngayRaStr.substring(8, 10));
                    min = parseInt(ngayRaStr.substring(10, 12));
                }
                const dateNgayRa = new Date(year, month, day, hour, min);
                const deadline = addWorkingDays(dateNgayRa, editDeadlineDays);
                const timeInfo = calculateRemainingTime(deadline);
                if (timeInfo?.text) {
                    set.add(timeInfo.text);
                }
            }
        });

        // Sắp xếp tự nhiên: "Còn 1 ngày", "Còn 2 ngày"..., "Đã quá hạn"
        const list = Array.from(set).sort((a, b) => {
            if (a.includes('Còn') && b.includes('Còn')) {
                const numA = parseInt(a.replace(/\D/g, '') || '0', 10);
                const numB = parseInt(b.replace(/\D/g, '') || '0', 10);
                return numA - numB;
            }
            if (a.includes('Còn')) return -1;
            if (b.includes('Còn')) return 1;
            return a.localeCompare(b);
        });

        return list.map(val => ({ value: val, label: val }));
    }, [records, editDeadlineDays]);
    
    // DB Fetching State
    const [dbDateRange, setDbDateRange] = useState<[dayjs.Dayjs | null, dayjs.Dayjs | null]>([null, null]);
    const [isLoadingDB, setIsLoadingDB] = useState(false);

    const checkSentRecordsStatus = async (recordsList: ExtendedHosoRecord[]) => {
        try {
            const maLienKetList = Array.from(new Set(recordsList.map(r => String(r.summary?.MA_LK)).filter(Boolean)));
            const maBnList = Array.from(new Set(recordsList.map(r => String(r.summary?.MA_BN)).filter(Boolean)));

            if (maLienKetList.length === 0 && maBnList.length === 0) return;

            const res = await fetch(`${getBasePath()}/api/ho-so-da-gui/check-exists`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ maLienKetList, maBnList })
            });

            if (res.ok) {
                const data = await res.json();
                setSentRecordsSet(prev => {
                    const next = new Set(prev);
                    (data.exists || []).forEach((m: string) => next.add(m));
                    return next;
                });
                setSentMaBnSet(prev => {
                    const next = new Set(prev);
                    (data.existsMaBN || []).forEach((m: string) => next.add(m));
                    return next;
                });
                if (data.details) {
                    setSentRecordsDetails(prev => ({ ...prev, ...data.details }));
                }
            }
        } catch (e) {
            console.error('Error checking sent records status:', e);
        }
    };

    const validateAllRecords = async (
        targetRecords: ExtendedHosoRecord[], 
        customRules?: ValidationRule[],
        progressOptions?: { startPercent: number; endPercent: number; stagePrefix: string }
    ): Promise<ExtendedHosoRecord[]> => {
        if (!targetRecords || targetRecords.length === 0) return [];

        const startPct = progressOptions?.startPercent ?? 0;
        const endPct = progressOptions?.endPercent ?? 100;
        const stagePrefix = progressOptions?.stagePrefix ?? 'Đang kiểm tra quy tắc bảo hiểm';

        setProcessingProgress({ 
            current: 0, 
            total: targetRecords.length,
            stageText: `${stagePrefix}: 0/${targetRecords.length} hồ sơ...`,
            percent: startPct
        });

        try {
            const latestRules = customRules || (await reloadRules());
            const latestMaster = await fetchMasterDataForRules(latestRules);
            setMasterData(latestMaster);

            const currentRecords = targetRecords.map(r => ({ ...r }));
            const validator = new ValidationEngine(latestRules, latestMaster);
            validator.setContextRecords(currentRecords);

            const icd10Map = await fetchIcd10Map(currentRecords);
            validator.setExternalContext({ icd10Map });

            const VALIDATION_CHUNK_SIZE = 50;
            for (let i = 0; i < currentRecords.length; i += VALIDATION_CHUNK_SIZE) {
                const chunk = currentRecords.slice(i, i + VALIDATION_CHUNK_SIZE);
                chunk.forEach(r => {
                    r.validationResults = validator.validate(r);
                });
                const processed = Math.min(i + chunk.length, currentRecords.length);
                const subPct = processed / currentRecords.length;
                const overallPct = Math.round(startPct + subPct * (endPct - startPct));

                setProcessingProgress({ 
                    current: processed, 
                    total: currentRecords.length,
                    stageText: `${stagePrefix}: ${processed}/${currentRecords.length} hồ sơ...`,
                    percent: overallPct
                });
                await new Promise(resolve => setTimeout(resolve, 0));
            }

            return currentRecords;
        } finally {
            if (!progressOptions) {
                setProcessingProgress(null);
            }
        }
    };

    const fetchDataFromDB = async () => {
        if (!dbDateRange[0] || !dbDateRange[1]) {
            message.warning("Vui lòng chọn Từ ngày - Đến ngày để tải dữ liệu từ CSDL");
            return;
        }
        setIsLoadingDB(true);
        try {
            const fromDateStr = dbDateRange[0].startOf('day').format('YYYYMMDDHHmm');
            const toDateStr = dbDateRange[1].endOf('day').format('YYYYMMDDHHmm');
            const res = await fetch(`${getBasePath()}/api/xml1/fetch-full?fromDate=${fromDateStr}&toDate=${toDateStr}`);
            
            if (res.ok) {
                const rawData = await res.json();
                const normalizedData: ExtendedHosoRecord[] = (Array.isArray(rawData) ? rawData : []).map((r: any, idx: number) => ({
                    ...r,
                    sourceFile: r.sourceFile || 'CSDL',
                    uuid:
                        (r.uuid && String(r.uuid).trim()) ||
                        (r.id && String(r.id).trim()) ||
                        (r.summary?.MA_LK ? `${String(r.summary.MA_LK).trim()}_${idx}` : `csdl_${Date.now()}_${idx}`),
                }));
                
                // Kiểm tra trạng thái hồ sơ đã gửi cổng GĐ
                checkSentRecordsStatus(normalizedData);

                // Chạy kiểm tra lỗi toàn diện với bộ quy tắc mới nhất
                const validatedData = await validateAllRecords(normalizedData);
                setRecords(validatedData);
                await clearDB().catch(e => console.error(e));
                await addRecordsToDB(validatedData).catch(e => console.error(e));
                message.success(`Đã tải và kiểm tra xong ${normalizedData.length} hồ sơ từ CSDL.`);
            } else {
                const isJson = res.headers.get('content-type')?.includes('application/json');
                if (isJson) {
                    const err = await res.json();
                    message.error(`Lỗi: ${err.error}`);
                } else {
                    await res.text(); // consume the body
                    message.error(`Lỗi máy chủ (Vượt quá dung lượng tải). Vui lòng chọn khoảng thời gian ngắn hơn.`);
                }
            }
        } catch (error: any) {
            console.error("Error loading data from DB:", error);
            message.error(`Lỗi kết nối: ${error.message}`);
        } finally {
            setIsLoadingDB(false);
        }
    };
    const [isMasterDataLoaded, setIsMasterDataLoaded] = useState(false);
    const isFirstRuleLoad = React.useRef(true);

    // Load DB
    useEffect(() => {
        let ignore = false;

        const fetchConfig = async () => {
            try {
                const res = await fetch(`${getBasePath()}/api/configs`);
                if (res.ok && !ignore) {
                    const data = await res.json();
                    if (data && typeof data.value === 'number') {
                        setEditDeadlineDays(data.value);
                    }
                }
            } catch (e) {
                console.error("Error fetching config", e);
            }
        };
        fetchConfig();

        const fetchDepts = async () => {
            try {
                const res = await fetch(`${getBasePath()}/api/departments`);
                if (res.ok && !ignore) {
                    const data = await res.json();
                    const map: Record<string, string> = {};
                    data.forEach((d: any) => map[d.ma_khoa] = d.ten_khoa);
                    setDepartments(map);
                }
            } catch (e) {
                console.error("Error fetching departments", e);
            }
        };
        fetchDepts();

        const fetchUser = async () => {
            try {
                const res = await fetch(`${getBasePath()}/api/auth/me`);
                if (res.ok && !ignore) {
                    const data = await res.json();
                    if (data.authenticated && data.user) {
                        setUser(data.user);
                    }
                }
            } catch (e) {
                console.error("Error fetching user", e);
            }
        };
        fetchUser();

        const fetchPl1Icd = async () => {
            try {
                setPl1Loading(true);
                const res = await fetch(`${getBasePath()}/api/xml-checker/tt25-icd10`, { cache: 'no-store' });
                if (res.ok) {
                    const json = await res.json();
                    if (!ignore && json?.map) {
                        setPl1IcdMap(json.map);
                        if (json?.conditionMap) setPl1ConditionMap(json.conditionMap);
                    }
                }
            } catch (e) {
                console.error('Error fetching TT25 Phu luc I ICD-10 map:', e);
            } finally {
                if (!ignore) setPl1Loading(false);
            }
        };
        fetchPl1Icd();

        const fetchPl2Icd = async () => {
            try {
                setPl2Loading(true);
                const res = await fetch(`${getBasePath()}/api/xml-checker/tt01-pl2-icd10`, { cache: 'no-store' });
                if (res.ok) {
                    const json = await res.json();
                    if (!ignore && json?.map) {
                        setPl2IcdMap(json.map);
                        if (json?.conditionMap) setPl2ConditionMap(json.conditionMap);
                    }
                }
            } catch (e) {
                console.error('Error fetching TT01 Phu luc II ICD-10 map:', e);
            } finally {
                if (!ignore) setPl2Loading(false);
            }
        };
        fetchPl2Icd();



        const initDB = async () => {
            // Dùng session cookie để nhận diện việc mở/đóng toàn bộ trình duyệt (cookie không set expires)
            const hasBrowserSession = document.cookie.includes('xml_reader_session_active=1');
            
            if (!hasBrowserSession) {
                // Khởi động lại trình duyệt -> Dọn dẹp DB cũ
                document.cookie = "xml_reader_session_active=1; path=/";
                await clearDB();
                if (!ignore) setInitialDBLoadDone(true);
            } else {
                // Luôn load dữ liệu từ IndexedDB để không bị mất khi chuyển tab/trang hoặc tắt tab
                const saved = await loadRecordsFromDB();
                if (ignore) return;
                if (saved.length > 0) {
                    setRecords(saved);
                    checkSentRecordsStatus(saved);
                }
                setInitialDBLoadDone(true);
            }
        };
        initDB();

        return () => {
            ignore = true;
        };
    }, []);

    // Fetch dynamic master data required by rules
    useEffect(() => {
        if (!isRulesLoaded) return;
        
        let ignore = false;
        setIsMasterDataLoaded(false);

        fetchMasterDataForRules(rules).then(parsedData => {
            if (!ignore) {
                setMasterData(parsedData);
                setIsMasterDataLoaded(true);
            }
        }).catch(err => {
            console.error("Error fetching dynamic master data:", err);
            if (!ignore) setIsMasterDataLoaded(true);
        });

        return () => {
            ignore = true;
        };
    }, [rules, isRulesLoaded]);


    // Re-validate when rules change
    useEffect(() => {
        if (!isRulesLoaded) return;
        if (!initialDBLoadDone) return;
        if (!isMasterDataLoaded) return;

        let ignore = false;
        
        // Dùng async function ngoài setRecords để không block UI
        const runAsyncRevalidation = () => {
            // Lấy current records state mà không cần đưa vào dependency array
            setRecords(prev => {
                if (prev.length === 0 || ignore) return prev;
                
                // Ngăn chặn việc tự động validate lại (gây giật màn hình Đang xử lý...)
                // nếu dữ liệu được load từ IndexedDB đã có sẵn kết quả validate.
                // Người dùng có thể chủ động bấm "Chạy lại kiểm tra" nếu muốn áp dụng rule mới.
                const needsValidation = prev.some(r => !r.validationResults);
                if (!needsValidation) return prev;

                // Khởi chạy async processing tách biệt với luồng render
                setTimeout(async () => {
                    if (ignore) return;
                    setProcessingProgress({ current: 0, total: prev.length });
                    
                    const validator = new ValidationEngine(rules, masterData);
                    validator.setContextRecords(prev);
                    
                    const icd10Map = await fetchIcd10Map(prev);
                    validator.setExternalContext({ icd10Map });
                    
                    const newRecords = [...prev];
                    const VALIDATION_CHUNK_SIZE = 50;
                    for (let i = 0; i < newRecords.length; i += VALIDATION_CHUNK_SIZE) {
                        if (ignore) return;
                        const chunk = newRecords.slice(i, i + VALIDATION_CHUNK_SIZE);
                        chunk.forEach(r => {
                            r.validationResults = validator.validate(r);
                        });
                        setProcessingProgress({ current: i + chunk.length, total: prev.length });
                        await new Promise(resolve => setTimeout(resolve, 0));
                    }
                    
                    if (ignore) return;
                    setRecords(newRecords);
                    setProcessingProgress(null);
                    
                    if (selectedRecord) {
                        const updatedSelected = newRecords.find(r => r.id === selectedRecord.id ||
                            (r.sourceFile === selectedRecord.sourceFile && r.summary?.MA_LK === selectedRecord.summary?.MA_LK));
                        if (updatedSelected) setSelectedRecord(updatedSelected);
                    }
                }, 0);
                
                // Trả về prev tạm thời trong lúc chờ async chạy xong
                return prev;
            });
        };
        
        runAsyncRevalidation();

        return () => {
            ignore = true;
        };
    }, [rules, isRulesLoaded, initialDBLoadDone, masterData]); // Remove selectedRecord to avoid loop, handled inside

    // Handle File Upload (hỗ trợ cả .xml rời và file nén .zip)
    const handleFileUpload = async (fileList: File[]) => {
        if (!fileList || fileList.length === 0) return;
        if (isUploadingRef.current) return;
        isUploadingRef.current = true;

        let collected: CollectedXmlSources | null = null;
        try {
            const hasZip = fileList.some(f => f.name.toLowerCase().endsWith('.zip'));
            if (hasZip) {
                setProcessingProgress({
                    current: 0,
                    total: fileList.length,
                    stageText: 'Đang mở và quét danh sách file XML trong gói nén (.zip)...',
                    percent: 0
                });
            }

            collected = await collectXmlSourcesFromFiles(fileList);
            if (collected.ignoredFiles.length > 0) {
                message.warning(`Bỏ qua ${collected.ignoredFiles.length} tệp không phải .xml/.zip.`);
            }

            const xmlSources = collected.sources;
            if (xmlSources.length === 0) {
                message.warning("Không tìm thấy file XML nào trong các tệp đã chọn.");
                return;
            }

            // Clear existing data before processing new valid upload
            setRecords([]);
            await clearDB();

            const BATCH_SIZE = 10;
            let processedFileCount = 0;
            const allUploadedMaLk = new Set<string>();
            const allParsedRecords: ExtendedHosoRecord[] = [];
            const actionVerb = collected.zipFilesCount > 0 ? 'Giải nén & đọc XML' : 'Đọc file XML';

            setProcessingProgress({ 
                current: 0, 
                total: xmlSources.length,
                stageText: `Bước 1/2: ${actionVerb}: 0/${xmlSources.length} file...`,
                percent: 0
            });

            // Bước 1: Giải nén (nếu có .zip) & Parse XML theo từng batch để tránh nghẽn RAM
            for (let i = 0; i < xmlSources.length; i += BATCH_SIZE) {
                const batch = xmlSources.slice(i, i + BATCH_SIZE);

                await Promise.all(batch.map(async (src) => {
                    try {
                        const text = await src.readText();
                        const parsed = parseXmlContent(text);
                        parsed.records.forEach(r => {
                            const newRecord: ExtendedHosoRecord = {
                                ...r,
                                sourceFile: src.fileName,
                                uuid: (typeof crypto !== 'undefined' && crypto.randomUUID) ? crypto.randomUUID() : Math.random().toString(36).substring(2, 15) + Math.random().toString(36).substring(2, 15)
                            };
                            allParsedRecords.push(newRecord);
                            if (newRecord.summary?.MA_LK) allUploadedMaLk.add(String(newRecord.summary.MA_LK));
                        });
                    } catch (error: any) {
                        message.error(`Lỗi đọc file ${src.fileName}: ${error.message}`);
                    }
                }));

                processedFileCount += batch.length;
                const processed = Math.min(processedFileCount, xmlSources.length);
                const step1Pct = Math.round((processed / xmlSources.length) * 40);

                setProcessingProgress({ 
                    current: processed, 
                    total: xmlSources.length,
                    stageText: `Bước 1/2: ${actionVerb}: ${processed}/${xmlSources.length} file...`,
                    percent: step1Pct
                });
                await new Promise(resolve => setTimeout(resolve, 0));
            }

            if (allParsedRecords.length === 0) {
                message.warning("Không tìm thấy dữ liệu hồ sơ hợp lệ trong các file XML đã chọn.");
                setProcessingProgress(null);
                return;
            }

            // Bước 2: Chạy validation toàn diện với thang đo từ 40% -> 100%
            const validatedRecords = await validateAllRecords(allParsedRecords, undefined, {
                startPercent: 40,
                endPercent: 100,
                stagePrefix: 'Bước 2/2: Kiểm tra quy tắc bảo hiểm'
            });

            // Bước 3: Lưu toàn bộ hồ sơ đã kiểm tra xong vào IndexedDB và React State
            await addRecordsToDB(validatedRecords);
            setRecords(validatedRecords);

            // Bước 4: Kiểm tra hồ sơ đã gửi cổng Giám định BHYT
            checkSentRecordsStatus(validatedRecords);

            if (collected.zipFilesCount > 0) {
                message.success(`Đã xử lý xong ${xmlSources.length} file XML từ ${collected.zipFilesCount} gói .zip (${validatedRecords.length} hồ sơ).`);
            } else {
                message.success(`Đã xử lý xong ${xmlSources.length} file (${validatedRecords.length} hồ sơ).`);
            }

        } catch (err: any) {
            console.error('Lỗi khi tải và kiểm tra file XML:', err);
            message.error(err.message || 'Có lỗi xảy ra trong quá trình xử lý');
        } finally {
            if (collected) {
                await collected.cleanup();
            }
            setProcessingProgress(null);
            isUploadingRef.current = false;
        }
    };

    const uploadProps: UploadProps = {
        name: 'file',
        multiple: true,
        accept: '.xml,.zip',
        showUploadList: false,
        beforeUpload: (file, fileList) => {
            if (isUploadingRef.current) {
                return false;
            }
            if (!isRulesLoaded) {
                if (file === fileList[0]) message.warning("Đang nạp bộ quy tắc kiểm tra... Vui lòng thử lại sau giây lát.");
                return false;
            }
            if (!isMasterDataLoaded) {
                if (file === fileList[0]) message.warning("Đang nạp bộ từ khóa tự động... Vui lòng kéo thả lại file sau giây lát.");
                return false;
            }
            // Antd calls beforeUpload for EACH file. We only want to run ONCE per batch.
            if (fileList.length > 0 && file === fileList[0]) {
                handleFileUpload(fileList);
            }
            return false;
        },
        fileList: []
    };

    const handleSaveErrorsToDB = async () => {
        const targetRecords = getFilteredRecords();
        if (targetRecords.length === 0) {
            message.warning("Không có dữ liệu để lưu");
            return;
        }

        const errorsToSave: any[] = [];
        targetRecords.forEach((record) => {
            const errors = record.validationResults.filter(v => v.isError);
            if (errors.length > 0) {
                const ngayVaoNoiTru = record.summary?.NGAY_VAO_NOI_TRU;
                // Trích xuất mã khoa ra viện (Ưu tiên XML7 -> XML1)
                const xml7Group = record.groups?.find((g: any) => g.type === 'XML7');
                let maKhoaRv = '';
                if (xml7Group) {
                    const xml7List = getXmlDataList(xml7Group);
                    const firstXml7 = xml7List?.[xml7List.length - 1] || xml7List?.[0] || (xml7Group.data as any)?.CHITIEU_DU_LIEU_GIAY_RA_VIEN?.GIAY_RA_VIEN || (xml7Group.data as any)?.GIAY_RA_VIEN || xml7Group.data;
                    const target = Array.isArray(firstXml7) ? (firstXml7[firstXml7.length - 1] || firstXml7[0]) : firstXml7;
                    const val = renderValue(target?.MA_KHOA_RV || target?.ma_khoa_rv);
                    if (val && val.trim() !== '') maKhoaRv = val.trim();
                }
                if (!maKhoaRv) {
                    const valXml1Rv = renderValue(record.summary?.MA_KHOA_RV);
                    if (valXml1Rv && valXml1Rv.trim() !== '') {
                        maKhoaRv = valXml1Rv.trim();
                    } else {
                        const valXml1 = renderValue(record.summary?.MA_KHOA);
                        if (valXml1 && valXml1.trim() !== '') maKhoaRv = valXml1.trim();
                    }
                }
                const tenKhoaRv = departments[maKhoaRv] || '';

                errors.forEach(err => {
                    let code = '';
                    let name = '';
                    let ngayYL = null;
                    let ngayTHYL = null;
                    let ngayKQ = null;
                    let maKhoa = renderValue(record.summary?.MA_KHOA);
                    let maBacSi = '';
                    let tenBacSi = '';
                    let nguoiTH = '';
                    let tenNguoiTH = '';
                    let maMay = '';
                    let donGiaBH = '';

                    if (err.xmlType && err.index !== undefined) {
                        const group = record.groups.find(g => g.type === err.xmlType);
                        if (group) {
                            const list = getXmlDataList(group);
                            const item = list[err.index];
                            if (item) {
                                code = item.MA_DICH_VU || item.MA_THUOC || item.MA_VAT_TU || '';
                                name = item.TEN_DICH_VU || item.TEN_THUOC || item.TEN_VAT_TU || '';
                                ngayYL = item.NGAY_YL;
                                ngayTHYL = item.NGAY_TH_YL;
                                ngayKQ = item.NGAY_KQ;
                                if (item.MA_KHOA) maKhoa = renderValue(item.MA_KHOA);
                                
                                maBacSi = item.MA_BAC_SI || item.MA_BS || '';
                                tenBacSi = item.TEN_BAC_SI || item.TEN_BS || '';
                                nguoiTH = item.NGUOI_THUC_HIEN || item.MA_NGUOI_TH || '';
                                tenNguoiTH = item.TEN_NGUOI_THUC_HIEN || '';
                                maMay = item.MA_MAY || '';
                                donGiaBH = item.DON_GIA || item.DON_GIA_BH || '';
                            }
                        }
                    }

                    errorsToSave.push({
                        ma_lk: renderValue(record.summary?.MA_LK),
                        ma_bn: renderValue(record.summary?.MA_BN),
                        ma_khoa: maKhoa,
                        ten_khoa: departments[maKhoa] || '',
                        ma_khoa_rv: maKhoaRv,
                        ten_khoa_rv: tenKhoaRv,
                        ho_ten: renderValue(record.summary?.HO_TEN),
                        ma_the: renderValue(record.summary?.MA_THE_BHYT),
                        ngay_vao: record.summary?.NGAY_VAO,
                        ngay_ra: record.summary?.NGAY_RA,
                        ngay_yl: ngayYL,
                        ngay_th_yl: ngayTHYL,
                        ngay_kq: ngayKQ,
                        ngay_vao_noi_tru: ngayVaoNoiTru,
                        ma_dv: renderValue(code),
                        ten_dv: renderValue(name),
                        ma_doituong_kcb: renderValue(record.summary?.MA_DOITUONG_KCB),
                        ma_bac_si: maBacSi,
                        ten_bac_si: tenBacSi,
                        nguoi_th: nguoiTH,
                        ten_nguoi_th: tenNguoiTH,
                        ma_may: maMay,
                        don_gia_bh: donGiaBH,
                        chi_tiet_loi: `[${err.xmlType}] ${err.message || err.ruleName}`,
                        sourceType: 'XML'
                    });
                });
            }
        });

        if (errorsToSave.length === 0) {
            message.info("Không có hồ sơ nào bị lỗi để lưu");
            return;
        }

        try {
            message.loading({ content: 'Đang lưu lỗi vào hệ thống...', key: 'saveErrors' });
            const res = await fetch(`${getBasePath()}/api/error-management/xml-errors`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ errors: errorsToSave })
            });

            if (res.ok) {
                const data = await res.json();
                message.success({ content: `Lưu thành công ${data.count} lỗi vào hệ thống!`, key: 'saveErrors' });
            } else {
                const err = await res.json();
                message.error({ content: `Lỗi: ${err.error}`, key: 'saveErrors' });
            }
        } catch (error) {
            message.error({ content: 'Không thể kết nối đến máy chủ', key: 'saveErrors' });
        }
    };


    const computeRecordChecksum = async (hoso: ExtendedHosoRecord): Promise<string> => {
        try {
            const xmlDataMap: Record<string, any[]> = {};
            hoso.groups?.forEach((g: any) => {
                xmlDataMap[g.type] = getXmlDataList(g);
            });
            const jsonStr = JSON.stringify(xmlDataMap);
            const hashBuf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(jsonStr));
            return Array.from(new Uint8Array(hashBuf)).map(b => b.toString(16).padStart(2, '0')).join('');
        } catch (e) {
            return '';
        }
    };

    const handleSaveToDBForViewer = async () => {
        const targetRecords = getFilteredRecords();
        if (targetRecords.length === 0) {
            message.warning("Không có hồ sơ nào để lưu");
            return;
        }

        try {
            message.loading({ content: 'Đang kiểm tra tính toàn vẹn và trùng lặp hồ sơ...', key: 'saveXMLDB' });
            
            // Tính checksum song song cho từng hồ sơ để so sánh với CSDL
            const items = await Promise.all(targetRecords.map(async (r) => {
                const maLk = String(r.id || r.summary?.MA_LK);
                const checksum = await computeRecordChecksum(r);
                return { maLk, checksum };
            }));

            const checkRes = await fetch(`${getBasePath()}/api/xml1/check-exists`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ items })
            });

            if (!checkRes.ok) {
                throw new Error('Lỗi khi kiểm tra dữ liệu với máy chủ');
            }

            const checkData = await checkRes.json();
            message.destroy('saveXMLDB');

            const { unchangedCount = 0, changedCount = 0, newCount = 0, unchanged = [], changed = [], exists = [] } = checkData;

            // =========================================================================
            // CHỈ XỬ LÝ RIÊNG CHO TRƯỜNG HỢP CHECK VÀO "CÓ GIẤY HẸN (XML14)"
            // Quy tắc: Nếu hồ sơ đã có MA_LK trong CSDL rồi thì KHÔNG CHO LƯU / GHI ĐÈ
            // =========================================================================
            if (hasGiayHenFilter) {
                const existingSet = new Set(exists || [...unchanged, ...changed]);
                const existingRecords = targetRecords.filter(r => existingSet.has(String(r.id || r.summary?.MA_LK)));
                const newRecordsToSave = targetRecords.filter(r => !existingSet.has(String(r.id || r.summary?.MA_LK)));

                // Tình huống 1: Toàn bộ hồ sơ đang lọc đều đã có MA_LK trong CSDL -> Chặn hoàn toàn
                if (newRecordsToSave.length === 0) {
                    Modal.warning({
                        title: 'Không thể lưu hồ sơ có giấy hẹn',
                        content: (
                            <div className="py-2">
                                <p className="text-base text-gray-700">
                                    Toàn bộ <b>{targetRecords.length}</b> hồ sơ có giấy hẹn này <b>đã tồn tại trong CSDL</b> (đã có Mã liên kết).
                                </p>
                                <p className="text-sm text-red-600 font-medium mt-2">
                                    🚫 Theo quy định đối với hồ sơ Giấy hẹn (XML14), hệ thống không cho phép lưu lại hoặc ghi đè hồ sơ đã có trong CSDL!
                                </p>
                            </div>
                        ),
                        okText: 'Đã hiểu'
                    });
                    return;
                }

                // Tình huống 2: Một số hồ sơ đã có MA_LK, một số hồ sơ mới hoàn toàn -> Bỏ qua hồ sơ đã có, chỉ lưu hồ sơ mới
                if (existingRecords.length > 0) {
                    Modal.confirm({
                        title: 'Xác nhận lưu hồ sơ có giấy hẹn mới',
                        content: (
                            <div className="py-1">
                                <p className="text-red-600 mb-1">
                                    • Bỏ qua: <b>{existingRecords.length}</b> hồ sơ đã có MA_LK trong CSDL (chặn ghi đè theo quy tắc giấy hẹn).
                                </p>
                                <p className="text-blue-600 mb-1">
                                    • Lưu mới: <b>{newRecordsToSave.length}</b> hồ sơ chưa từng có trong CSDL.
                                </p>
                                <p className="font-semibold text-gray-800 mt-3">
                                    Bạn có muốn tiếp tục lưu {newRecordsToSave.length} hồ sơ mới này vào CSDL không?
                                </p>
                            </div>
                        ),
                        okText: `Lưu ${newRecordsToSave.length} hồ sơ mới`,
                        cancelText: 'Hủy bỏ',
                        onOk: () => proceedSaveToDBForViewer(newRecordsToSave, existingRecords.length)
                    });
                    return;
                }

                // Tình huống 3: Toàn bộ đều là hồ sơ mới chưa từng có trong CSDL -> Cho lưu bình thường
                proceedSaveToDBForViewer(newRecordsToSave, 0);
                return;
            }

            // =========================================================================
            // TRƯỜNG HỢP BÌNH THƯỜNG (KHÔNG CHECK GIẤY HẸN): GIỮ NGUYÊN CƠ CHẾ HIỆN TẠI
            // =========================================================================
            // TRƯỜNG HỢP 1: TOÀN BỘ HỒ SƠ ĐÃ TỒN TẠI VÀ KHÔNG CÓ THAY ĐỔI NÀO -> DỪNG LẠI NGAY LẬP TỨC
            if (unchangedCount === targetRecords.length) {
                Modal.info({
                    title: 'Dữ liệu đã đồng bộ hoàn tất',
                    content: (
                        <div className="py-2">
                            <p className="text-base text-gray-700">
                                Toàn bộ <b>{targetRecords.length}</b> hồ sơ này đã tồn tại trong CSDL và <b>hoàn toàn không có thay đổi nào</b>.
                            </p>
                            <p className="text-sm text-green-600 font-medium mt-2">
                                ✅ Hệ thống tự động dừng lại, không cần lưu lại!
                            </p>
                        </div>
                    ),
                    okText: 'Đã hiểu'
                });
                return;
            }

            // TRƯỜNG HỢP 2: CÓ HỒ SƠ MỚI HOẶC CÓ HỒ SƠ THAY ĐỔI
            const unchangedSet = new Set(unchanged);
            // Chỉ giữ lại những hồ sơ thực sự cần lưu (mới hoặc có thay đổi)
            const recordsToSave = targetRecords.filter(r => !unchangedSet.has(String(r.id || r.summary?.MA_LK)));

            if (recordsToSave.length === 0) {
                message.info('Không có hồ sơ nào có thay đổi cần lưu');
                return;
            }

            // Nếu có hồ sơ trùng khớp không đổi và có hồ sơ cần cập nhật/thêm mới
            if (unchangedCount > 0) {
                Modal.confirm({
                    title: 'Xác nhận cập nhật hồ sơ vào CSDL',
                    content: (
                        <div className="py-1">
                            <p className="text-gray-600 mb-1">
                                • Tự động bỏ qua: <b>{unchangedCount}</b> hồ sơ trùng khớp và không có thay đổi.
                            </p>
                            {newCount > 0 && (
                                <p className="text-blue-600 mb-1">
                                    • Lưu mới: <b>{newCount}</b> hồ sơ chưa từng có trong CSDL.
                                </p>
                            )}
                            {changedCount > 0 && (
                                <p className="text-orange-600 mb-1">
                                    • Cập nhật phiên bản mới: <b>{changedCount}</b> hồ sơ có thay đổi nội dung.
                                </p>
                            )}
                            <p className="font-semibold text-gray-800 mt-3">
                                Bạn có muốn tiếp tục lưu {recordsToSave.length} hồ sơ này không?
                            </p>
                        </div>
                    ),
                    okText: `Lưu ${recordsToSave.length} hồ sơ`,
                    cancelText: 'Hủy bỏ',
                    onOk: () => proceedSaveToDBForViewer(recordsToSave, unchangedCount)
                });
                return;
            }

            // Toàn bộ là hồ sơ mới chưa từng có trong DB
            proceedSaveToDBForViewer(recordsToSave, 0);

        } catch (error: any) {
            message.error({ content: `Lỗi kết nối: ${error.message}`, key: 'saveXMLDB' });
        }
    };

    const proceedSaveToDBForViewer = async (targetRecords: ExtendedHosoRecord[], skippedCount: number = 0) => {
        try {
            message.loading({ content: `Đang gửi dữ liệu (0/${targetRecords.length})...`, key: 'saveXMLDB' });
            
            const CHUNK_SIZE = 50;
            let actualSavedCount = 0;
            let actualDuplicateCount = 0;
            let errorCount = 0;

            for (let i = 0; i < targetRecords.length; i += CHUNK_SIZE) {
                const chunk = targetRecords.slice(i, i + CHUNK_SIZE);
                const payload = chunk.map(r => ({
                    id: r.id || r.summary?.MA_LK,
                    summary: r.summary,
                    groups: r.groups,
                }));

                const blob = new Blob([JSON.stringify(payload)], { type: 'application/json' });
                const formData = new FormData();
                formData.append('file', blob, 'filtered_records.json');

                const res = await fetch(`${getBasePath()}/api/xml-import-json`, {
                    method: 'POST',
                    body: formData
                });

                if (res.ok) {
                    const data = await res.json().catch(() => ({}));
                    actualSavedCount += (data.count || 0);
                    actualDuplicateCount += (data.duplicateCount || 0);
                    const processed = Math.min(i + CHUNK_SIZE, targetRecords.length);
                    message.loading({ content: `Đang gửi dữ liệu (${processed}/${targetRecords.length})...`, key: 'saveXMLDB' });
                } else {
                    errorCount += chunk.length;
                    const isJson = res.headers.get('content-type')?.includes('application/json');
                    if (isJson) {
                        const err = await res.json();
                        console.error('Lưu chunk thất bại:', err);
                    } else {
                        const text = await res.text();
                        console.error('Lỗi máy chủ/Nginx trả về dạng HTML (có thể do quá tải):', text.substring(0, 200));
                    }
                }
            }

            const totalSkipped = skippedCount + actualDuplicateCount;

            if (errorCount === 0) {
                if (actualSavedCount > 0) {
                    message.success({ 
                        content: `Đã hoàn tất! Lưu thành công ${actualSavedCount} hồ sơ vào CSDL${totalSkipped > 0 ? ` (đã bỏ qua ${totalSkipped} hồ sơ trùng khớp không đổi)` : ''}.`, 
                        key: 'saveXMLDB',
                        duration: 5
                    });
                } else {
                    message.info({
                        content: `Không có dữ liệu mới để lưu (đã bỏ qua ${totalSkipped} hồ sơ đã tồn tại trong CSDL).`,
                        key: 'saveXMLDB',
                        duration: 5
                    });
                }
            } else {
                message.warning({ 
                    content: `Đã lưu ${actualSavedCount} hồ sơ. Có ${errorCount} hồ sơ bị lỗi khi lưu do file quá nặng.`, 
                    key: 'saveXMLDB' 
                });
            }
        } catch (error: any) {
            message.error({ content: `Lỗi kết nối: ${error.message}`, key: 'saveXMLDB' });
        }
    };

    // --- Header Actions ---
    const renderHeaderActions = () => (
        <div className="flex justify-end gap-3 mb-4">
            <Button
                onClick={handleSaveErrorsToDB}
                icon={<CloudUploadOutlined />}
                type="primary"
                className="bg-blue-600 shadow-md shadow-blue-200"
            >
                Lưu lỗi vào CSDL
            </Button>
            <Button
                onClick={() => router.push('/report')}
                icon={<FileExcelOutlined />}
                className="bg-white text-green-700 border-green-200 hover:border-green-400 hover:text-green-800"
            >
                Xem báo cáo chi tiết
            </Button>
            <Button
                onClick={handleExportExcel}
                icon={<FileExcelOutlined />}
                className="bg-green-600 text-white hover:bg-green-700 border-none shadow-md shadow-green-200"
            >
                Xuất Excel Tổng Hợp
            </Button>
        </div>
    );

    // Columns for Main List of Records
    const mainColumns: ColumnsType<ExtendedHosoRecord> = [
        {
            title: 'STT',
            key: 'index',
            width: 60,
            align: 'center',
            render: (_, __, i) => i + 1
        },
        {
            title: (
                <div className="flex flex-col gap-1 items-center">
                    <span className="whitespace-nowrap font-medium text-xs">Đã sửa</span>
                    <Select
                        size="small"
                        placeholder="Lọc..."
                        allowClear
                        style={{ width: 85 }}
                        value={colFilters.IS_EDITED || undefined}
                        onChange={(val) => setColFilters(prev => ({ ...prev, IS_EDITED: val || '' }))}
                        onClick={(e) => e.stopPropagation()}
                        options={[
                            { value: 'EDITED', label: 'Đã sửa' },
                            { value: 'NOT_EDITED', label: 'Chưa' }
                        ]}
                    />
                </div>
            ),
            key: 'is_local_edited',
            width: 95,
            align: 'center',
            render: (_, record) => {
                const maLk = String(record.summary?.MA_LK || record.id || '');
                const isEdited = localEditedRecords.has(maLk);
                return (
                    <Tooltip title={isEdited ? 'Nhấp để HỦY đánh dấu đã sửa (Lưu trên máy này)' : 'Nhấp để ĐÁNH DẤU đã sửa xong (Lưu trên máy này)'}>
                        <Button
                            size="small"
                            type={isEdited ? 'primary' : 'default'}
                            className={`text-xs px-2 h-6 flex items-center justify-center gap-1 rounded-md transition-all ${
                                isEdited
                                    ? 'bg-emerald-600 hover:bg-emerald-700 border-none text-white shadow-xs font-semibold'
                                    : 'text-slate-400 border-dashed border-slate-300 hover:border-emerald-500 hover:text-emerald-600 bg-white'
                            }`}
                            onClick={(e) => {
                                e.stopPropagation();
                                toggleLocalEditedRecord(maLk);
                            }}
                        >
                            {isEdited ? <><CheckOutlined style={{ fontSize: 10 }} /> Đã sửa</> : 'Chưa'}
                        </Button>
                    </Tooltip>
                );
            }
        },
        {
            title: 'Trạng thái',
            key: 'status',
            width: 100,
            align: 'center',
            render: (_, record) => {
                const errors = record.validationResults.filter(v => v.isError);
                return errors.length > 0
                    ? <Tag icon={<CloseCircleOutlined />} color="error">Lỗi ({errors.length})</Tag>
                    : <Tag icon={<CheckCircleOutlined />} color="success">Đạt</Tag>;
            },
            filterDropdown: ({ setSelectedKeys, selectedKeys, confirm, clearFilters }: any) => (
                <div className="p-2 bg-white rounded-xl shadow-xl border border-slate-100 w-48 font-sans">
                    <div className="flex flex-col gap-1">
                        <div className="px-3 py-2 text-xs font-bold text-slate-400 uppercase tracking-wider">Lọc trạng thái</div>
                        {[
                            { label: 'Có lỗi', value: 'ERROR', color: 'bg-red-500' },
                            { label: 'Hợp lệ', value: 'VALID', color: 'bg-green-500' }
                        ].map(opt => {
                            const isSelected = selectedKeys.includes(opt.value);
                            return (
                                <div
                                    key={opt.value}
                                    className={`px-3 py-2 rounded-lg cursor-pointer transition-all flex items-center justify-between ${isSelected ? 'bg-blue-50 text-blue-700 font-medium' : 'hover:bg-slate-50 text-slate-600'}`}
                                    onClick={() => {
                                        const newKeys = isSelected ? [] : [opt.value];
                                        setSelectedKeys(newKeys);
                                        confirm({ closeDropdown: true });
                                    }}
                                >
                                    <div className="flex items-center gap-2">
                                        <div className={`w-2 h-2 rounded-full ${opt.color}`} />
                                        <span>{opt.label}</span>
                                    </div>
                                    {isSelected && <CheckCircleOutlined />}
                                </div>
                            );
                        })}
                        <div className="h-px bg-slate-100 my-1" />
                        <Button
                            type="text"
                            size="small"
                            className="text-slate-400 hover:text-slate-600 text-xs w-full text-left pl-3"
                            onClick={() => { clearFilters && clearFilters(); confirm({ closeDropdown: true }); }}
                        >
                            Xóa bộ lọc
                        </Button>
                    </div>
                </div>
            ),
            onFilter: (value, record) => {
                const hasError = record.validationResults.some(v => v.isError);
                return value === 'ERROR' ? hasError : !hasError;
            }
        },
        {
            title: (
                <div className="flex flex-col gap-1 items-center">
                    <span>Trạng thái Sửa BA</span>
                </div>
            ),
            key: 'edit_status',
            width: 110,
            align: 'center',
            filters: [
                { text: 'Đã gửi GĐ', value: 'SENT_GD' },
                { text: 'Chưa gửi GĐ', value: 'NOT_SENT_GD' },
                { text: 'Còn hạn', value: 'VALID' },
                { text: 'Hết hạn', value: 'EXPIRED' }
            ],
            onFilter: (value, record) => {
                const maLk = String(record.summary?.MA_LK || '');
                const maBn = String(record.summary?.MA_BN || '');
                const isSent = sentRecordsSet.has(maLk) || sentMaBnSet.has(maBn);
                
                const ngayRaStr = String(record.summary?.NGAY_RA || '');
                let isExpired = false;
                if (ngayRaStr && ngayRaStr.length >= 8) {
                    const year = parseInt(ngayRaStr.substring(0, 4));
                    const month = parseInt(ngayRaStr.substring(4, 6)) - 1;
                    const day = parseInt(ngayRaStr.substring(6, 8));
                    let hour = 0; let min = 0;
                    if (ngayRaStr.length >= 12) {
                        hour = parseInt(ngayRaStr.substring(8, 10));
                        min = parseInt(ngayRaStr.substring(10, 12));
                    }
                    const dateNgayRa = new Date(year, month, day, hour, min);
                    const deadline = addWorkingDays(dateNgayRa, editDeadlineDays);
                    isExpired = calculateRemainingTime(deadline).isExpired;
                }

                if (value === 'SENT_GD') return isSent;
                if (value === 'NOT_SENT_GD') return !isSent;
                if (value === 'VALID') return !isExpired;
                if (value === 'EXPIRED') return isExpired;
                return true;
            },
            render: (_, record) => {
                const maLk = String(record.summary?.MA_LK || '');
                const maBn = String(record.summary?.MA_BN || '');
                const isSent = sentRecordsSet.has(maLk) || sentMaBnSet.has(maBn);
                const sentInfo = sentRecordsDetails[maLk] || sentRecordsDetails[maBn];

                const ngayRaStr = String(record.summary?.NGAY_RA || '');
                let timeInfo = null;
                if (ngayRaStr && ngayRaStr.length >= 8) {
                    const year = parseInt(ngayRaStr.substring(0, 4));
                    const month = parseInt(ngayRaStr.substring(4, 6)) - 1;
                    const day = parseInt(ngayRaStr.substring(6, 8));
                    let hour = 0; let min = 0;
                    if (ngayRaStr.length >= 12) {
                        hour = parseInt(ngayRaStr.substring(8, 10));
                        min = parseInt(ngayRaStr.substring(10, 12));
                    }
                    const dateNgayRa = new Date(year, month, day, hour, min);
                    const deadline = addWorkingDays(dateNgayRa, editDeadlineDays);
                    timeInfo = calculateRemainingTime(deadline);
                }

                return (
                    <div className="flex flex-col items-center justify-center gap-1 py-0.5">
                        {isSent && (
                            <Tooltip
                                title={
                                    <div className="text-xs space-y-1 p-0.5">
                                        <div className="font-bold text-amber-300">Cảnh báo: Hồ sơ đã gửi Giám định BHYT</div>
                                        {sentInfo?.maBN && <div>Mã BA: <span className="font-semibold text-white">{sentInfo.maBN}</span></div>}
                                        {sentInfo?.maLienKet && <div>Mã LK: <span className="font-semibold text-white">{sentInfo.maLienKet}</span></div>}
                                        {sentInfo?.ngayGuiHS && <div>Ngày gửi: <span className="text-white">{sentInfo.ngayGuiHS}</span></div>}
                                        {sentInfo?.trangThaiHS && <div>Trạng thái HS: <span className="text-white">{sentInfo.trangThaiHS}</span></div>}
                                        {sentInfo?.trangThaiTT && <div>Trạng thái TT: <span className="text-white">{sentInfo.trangThaiTT}</span></div>}
                                    </div>
                                }
                            >
                                <Tag color="warning" className="m-0 font-semibold border-amber-400 bg-amber-50 text-amber-700 shadow-xs cursor-pointer">
                                    Đã gửi GĐ
                                </Tag>
                            </Tooltip>
                        )}
                        {timeInfo ? (
                            timeInfo.isExpired ? (
                                <Tag color="error" className="m-0 border-red-300">Hết hạn</Tag>
                            ) : (
                                <Tag color="success" className="m-0 border-green-300">Còn hạn</Tag>
                            )
                        ) : (
                            <Tag className="m-0">Không rõ</Tag>
                        )}
                    </div>
                );
            }
        },
        {
            title: (
                <div className="flex flex-col gap-1 items-center">
                    <span className="flex items-center justify-center gap-1.5 whitespace-nowrap font-medium text-xs">
                        Thời gian còn lại
                        {user?.role === 'ADMIN' && (
                            <Tooltip title={`Cấu hình hạn sửa (đang là ${editDeadlineDays} ngày)`}>
                                <SettingOutlined 
                                    className="cursor-pointer text-slate-400 hover:text-blue-600 transition-colors"
                                    onClick={(e) => { e.stopPropagation(); setIsConfigModalVisible(true); }}
                                />
                            </Tooltip>
                        )}
                    </span>
                    <Select
                        size="small"
                        placeholder="Lọc hạn..."
                        allowClear
                        style={{ width: 105 }}
                        value={colFilters.REMAINING_TIME || undefined}
                        onChange={(val) => setColFilters(prev => ({ ...prev, REMAINING_TIME: val || '' }))}
                        onClick={(e) => e.stopPropagation()}
                        options={remainingTimeOptions}
                    />
                </div>
            ),
            key: 'remaining_time',
            width: 115,
            align: 'center',
            render: (_, record) => {
                const ngayRaStr = String(record.summary?.NGAY_RA || '');
                if (!ngayRaStr || ngayRaStr.length < 8) return '-';
                
                const year = parseInt(ngayRaStr.substring(0, 4));
                const month = parseInt(ngayRaStr.substring(4, 6)) - 1;
                const day = parseInt(ngayRaStr.substring(6, 8));
                let hour = 0; let min = 0;
                if (ngayRaStr.length >= 12) {
                    hour = parseInt(ngayRaStr.substring(8, 10));
                    min = parseInt(ngayRaStr.substring(10, 12));
                }
                const dateNgayRa = new Date(year, month, day, hour, min);
                const deadline = addWorkingDays(dateNgayRa, editDeadlineDays);
                const timeInfo = calculateRemainingTime(deadline);
                
                return <span className={timeInfo.isExpired ? 'text-red-500 font-medium text-xs' : 'text-green-600 font-medium text-xs'}>{timeInfo.text}</span>;
            }
        },
        {
            title: (
                <div className="flex flex-col gap-1">
                    <span>Mã LK</span>
                    <Input
                        placeholder="Tìm..."
                        size="small"
                        allowClear
                        value={colFilters.MA_LK}
                        onChange={(e) => setColFilters(prev => ({ ...prev, MA_LK: e.target.value }))}
                        onClick={(e) => e.stopPropagation()}
                    />
                </div>
            ),
            dataIndex: ['summary', 'MA_LK'],
            key: 'MA_LK',
            width: 100,
            render: (text, record) => {
                const maLk = String(text || '');
                const maBn = String(record.summary?.MA_BN || '');
                const isSent = sentRecordsSet.has(maLk) || sentMaBnSet.has(maBn);
                return (
                    <div className="flex items-center gap-1">
                        <span>{text}</span>
                        {isSent && <Tag color="orange" className="m-0 px-1 text-[10px] leading-tight font-bold border-orange-300">Đã gửi</Tag>}
                    </div>
                );
            }
        },
        {
            title: (
                <div className="flex flex-col gap-1">
                    <span>Mã BN</span>
                    <Input
                        placeholder="Tìm..."
                        size="small"
                        allowClear
                        value={colFilters.MA_BN}
                        onChange={(e) => setColFilters(prev => ({ ...prev, MA_BN: e.target.value }))}
                        onClick={(e) => e.stopPropagation()}
                    />
                </div>
            ),
            dataIndex: ['summary', 'MA_BN'],
            key: 'MA_BN',
            width: 120,
        },
        {
            title: 'Khoa ra viện',
            key: 'KHOA_RA_VIEN',
            width: 150,
            render: (_, record) => {
                let maKhoa = '';
                const xml7Group = record.groups?.find(g => g.type === 'XML7');
                if (xml7Group) {
                    const list = getXmlDataList(xml7Group);
                    if (list.length > 0) {
                        maKhoa = list[list.length - 1]?.MA_KHOA || '';
                    }
                }
                if (!maKhoa) {
                    const codes = String(record.summary?.MA_KHOA || '').split(';');
                    maKhoa = codes[codes.length - 1] || '';
                }
                const tenKhoa = departments[maKhoa] || maKhoa;
                const displayText = maKhoa !== tenKhoa ? `${maKhoa} - ${tenKhoa}` : maKhoa;
                return (
                    <div className="text-slate-600 truncate" title={displayText}>
                        {displayText}
                    </div>
                );
            }
        },
        {
            title: 'Họ tên',
            dataIndex: ['summary', 'HO_TEN'],
            key: 'HO_TEN',
            width: 200,
        },
        {
            title: 'Ngày vào',
            dataIndex: ['summary', 'NGAY_VAO'],
            key: 'NGAY_VAO',
            render: (text) => formatDateTime(text)
        },
        {
            title: (
                <div className="flex flex-col gap-1">
                    <span>Ngày ra</span>
                    <Input
                        placeholder="Tìm..."
                        size="small"
                        allowClear
                        value={colFilters.NGAY_RA}
                        onChange={(e) => setColFilters(prev => ({ ...prev, NGAY_RA: e.target.value }))}
                        onClick={(e) => e.stopPropagation()}
                    />
                </div>
            ),
            dataIndex: ['summary', 'NGAY_RA'],
            key: 'NGAY_RA',
            render: (text) => formatDateTime(text)
        },
        {
            title: (
                <div className="flex flex-col gap-1">
                    <span>Mã Khoa</span>
                    <Input
                        placeholder="Tìm..."
                        size="small"
                        allowClear
                        value={colFilters.MA_KHOA}
                        onChange={(e) => setColFilters(prev => ({ ...prev, MA_KHOA: e.target.value }))}
                        onClick={(e) => e.stopPropagation()}
                    />
                </div>
            ),
            key: 'MA_KHOA',
            width: 100,
            render: (_, record) => {
                const code = renderValue(record.summary?.MA_KHOA);
                return <div className="font-medium text-blue-700">{code}</div>;
            }
        },
        {
            title: 'Tên Khoa',
            key: 'TEN_KHOA',
            width: 200,
            render: (_, record) => {
                const code = renderValue(record.summary?.MA_KHOA);
                const name = code.split(';').map((c: string) => departments[c] || c).join('; ');
                return <div className="text-slate-600 truncate" title={name}>{name}</div>;
            }
        },
        {
            title: 'Mã ĐT',
            dataIndex: ['summary', 'MA_DOITUONG_KCB'],
            key: 'MA_DOITUONG_KCB',
            width: 80,
            render: (text) => <div className="text-center font-medium bg-slate-100 rounded px-1">{text}</div>
        },
        {
            title: (
                <div className="flex flex-col gap-1">
                    <span>Mã Loại KCB</span>
                    <Input
                        placeholder="Tìm..."
                        size="small"
                        allowClear
                        value={colFilters.MA_LOAI_KCB}
                        onChange={(e) => setColFilters(prev => ({ ...prev, MA_LOAI_KCB: e.target.value }))}
                        onClick={(e) => e.stopPropagation()}
                    />
                </div>
            ),
            dataIndex: ['summary', 'MA_LOAI_KCB'],
            key: 'MA_LOAI_KCB',
            width: 120,
            render: (text) => <div className="text-center font-medium bg-blue-50 text-blue-700 rounded px-1">{text}</div>
        },
        {
            title: 'File Nguồn',
            dataIndex: 'sourceFile',
            key: 'sourceFile',
            ellipsis: true
        }
    ];

    // Filter main records (client side filtering for simple cases if needed, but Table handles it mostly)
    // We only use this global 'filtered' for Export currently or custom filtering logic outside Table
    const getFilteredRecords = () => {
        let result = records.filter(r => {
            const isErr = r.validationResults.some(v => v.isError);
            const isSent = sentRecordsSet.has(String(r.summary?.MA_LK)) || sentMaBnSet.has(String(r.summary?.MA_BN));
            
            if (mainFilter === 'ALL_SENT') return isSent;
            if (mainFilter === 'ALL_UNSENT') return !isSent;
            if (mainFilter === 'ERROR') return isErr;
            if (mainFilter === 'ERROR_SENT') return isErr && isSent;
            if (mainFilter === 'ERROR_UNSENT') return isErr && !isSent;
            if (mainFilter === 'VALID') return !isErr;
            if (mainFilter === 'VALID_SENT') return !isErr && isSent;
            if (mainFilter === 'VALID_UNSENT') return !isErr && !isSent;
            return true;
        });

        // Column Filters
        if (colFilters.MA_LK) {
            const k = colFilters.MA_LK.toLowerCase();
            result = result.filter(r => String(r.summary?.MA_LK || '').toLowerCase().includes(k));
        }
        if (colFilters.MA_BN) {
            const k = colFilters.MA_BN.toLowerCase();
            result = result.filter(r => String(r.summary?.MA_BN || '').toLowerCase().includes(k));
        }
        if (colFilters.MA_KHOA) {
            const k = colFilters.MA_KHOA.toLowerCase();
            result = result.filter(r => String(r.summary?.MA_KHOA || '').toLowerCase().includes(k));
        }
        if (colFilters.MA_LOAI_KCB) {
            const k = colFilters.MA_LOAI_KCB.toLowerCase();
            result = result.filter(r => String(r.summary?.MA_LOAI_KCB || '').toLowerCase().includes(k));
        }
        if (colFilters.NGAY_RA) {
            const k = colFilters.NGAY_RA.toLowerCase();
            result = result.filter(r => {
                const formatted = formatDateTime(r.summary?.NGAY_RA) || '';
                const raw = String(r.summary?.NGAY_RA || '');
                return formatted.toLowerCase().includes(k) || raw.toLowerCase().includes(k);
            });
        }

        if (colFilters.REMAINING_TIME) {
            result = result.filter(r => {
                const ngayRaStr = String(r.summary?.NGAY_RA || '');
                if (!ngayRaStr || ngayRaStr.length < 8) return false;
                const year = parseInt(ngayRaStr.substring(0, 4));
                const month = parseInt(ngayRaStr.substring(4, 6)) - 1;
                const day = parseInt(ngayRaStr.substring(6, 8));
                let hour = 0; let min = 0;
                if (ngayRaStr.length >= 12) {
                    hour = parseInt(ngayRaStr.substring(8, 10));
                    min = parseInt(ngayRaStr.substring(10, 12));
                }
                const dateNgayRa = new Date(year, month, day, hour, min);
                const deadline = addWorkingDays(dateNgayRa, editDeadlineDays);
                const timeInfo = calculateRemainingTime(deadline);
                return timeInfo?.text === colFilters.REMAINING_TIME;
            });
        }

        if (colFilters.IS_EDITED) {
            result = result.filter(r => {
                const maLk = String(r.summary?.MA_LK || r.id || '');
                const isEdited = localEditedRecords.has(maLk);
                if (colFilters.IS_EDITED === 'EDITED') return isEdited;
                if (colFilters.IS_EDITED === 'NOT_EDITED') return !isEdited;
                return true;
            });
        }

        if (headerMaDTFilter) {
            result = result.filter(r => String(r.summary?.MA_DOITUONG_KCB || '').toLowerCase() === headerMaDTFilter.toLowerCase());
        }
        if (headerMaLoaiKCBFilter) {
            result = result.filter(r => String(r.summary?.MA_LOAI_KCB || '').toLowerCase() === headerMaLoaiKCBFilter.toLowerCase());
        }

        if (headerDepartmentFilter) {
            result = result.filter(r => {
                const xml7Group = r.groups?.find(g => g.type === 'XML7');
                const xml7Data = xml7Group?.data || [];
                
                let codes: string[] = [];
                if (xml7Data.length > 0) {
                    // Lấy mã khoa ở bản ghi cuối cùng của XML7 (Khoa ra viện)
                    const lastRecord = xml7Data[xml7Data.length - 1];
                    codes = [String(lastRecord.MA_KHOA_RV || lastRecord.MA_KHOA || '')];
                } else {
                    // Nếu không có XML7 thì lấy MA_KHOA từ XML1
                    codes = String(r.summary?.MA_KHOA || '').split(';').filter(Boolean);
                }
                
                return codes.includes(headerDepartmentFilter);
            });
        }

        if (hasGiayHenFilter) {
            result = result.filter(r => {
                const xml14Group = r.groups?.find(g => g.type === 'XML14');
                if (!xml14Group) return false;
                
                const list = getXmlDataList(xml14Group);
                return list.some((item: any) => {
                    const val = renderValue(item.SO_GIAYHEN_KL);
                    return val && val.trim() !== '';
                });
            });
        }

        if (searchText) {
            const lower = searchText.toLowerCase();
            result = result.filter(r =>
            (r.summary?.HO_TEN?.toLowerCase().includes(lower) ||
                r.summary?.MA_LK?.toLowerCase().includes(lower))
            );
        }
        return result;
    };

    const handleScanSpecialChars = () => {
        if (!specialCharMaLk.trim()) {
            message.warning('Vui lòng nhập Mã Liên Kết (MA_LK)');
            return;
        }
        
        setSpecialCharLoading(true);
        const malk = specialCharMaLk.trim();
        const targetRecord = records.find(r => renderValue(r.summary?.MA_LK) === malk);
        
        if (!targetRecord) {
            message.error(`Không tìm thấy hồ sơ có MA_LK = ${malk} trong danh sách hiện tại! Vui lòng tải file hoặc lấy từ DB trước.`);
            setSpecialCharLoading(false);
            return;
        }

        const results: any[] = [];
        const scanObj = (obj: any, path: string) => {
            if (!obj) return;
            if (typeof obj === 'string') {
                const regex = /[@#$^~{}|<>\\]|[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/g;
                let match;
                while ((match = regex.exec(obj)) !== null) {
                    results.push({ path, value: obj, char: match[0] });
                    break;
                }
            } else if (Array.isArray(obj)) {
                obj.forEach((item, idx) => scanObj(item, `${path}[${idx}]`));
            } else if (typeof obj === 'object') {
                for (const [key, value] of Object.entries(obj)) {
                    if (key.startsWith('__')) continue;
                    scanObj(value, path ? `${path}.${key}` : key);
                }
            }
        };

        scanObj(targetRecord.summary, 'XML1');
        targetRecord.groups.forEach(group => {
            const list = getXmlDataList(group);
            scanObj(list, group.type);
        });

        setSpecialCharResults(results);
        if (results.length === 0) {
            message.success('Hồ sơ sạch! Không phát hiện ký tự đặc biệt.');
        }
        setSpecialCharLoading(false);
    };

    const handleExportExcel = async () => {
        // Logic same as before, adapting to getFilteredRecords()
        const targetRecords = getFilteredRecords();
        if (targetRecords.length === 0) {
            message.warning("Không có dữ liệu để xuất");
            return;
        }

        const workbook = new ExcelJS.Workbook();
        const worksheet = workbook.addWorksheet('Báo cáo lỗi');
        worksheet.columns = [
            { header: 'STT', key: 'stt', width: 5 },
            { header: 'Mã LK', key: 'ma_lk', width: 14 },
            { header: 'Mã BN', key: 'ma_bn', width: 14 },
            { header: 'Mã Khoa', key: 'ma_khoa', width: 10 },
            { header: 'Tên Khoa', key: 'ten_khoa', width: 25 },
            { header: 'Họ tên', key: 'ho_ten', width: 25 },
            { header: 'Mã thẻ', key: 'ma_the', width: 20 },
            { header: 'Ngày vào', key: 'ngay_vao', width: 16 },
            { header: 'Ngày ra', key: 'ngay_ra', width: 16 },
            { header: 'Ngày YL', key: 'ngay_yl', width: 16 },
            { header: 'Ngày TH YL', key: 'ngay_th_yl', width: 16 },
            { header: 'Ngày KQ', key: 'ngay_kq', width: 16 },
            { header: 'Ngày Vào Nội Trú', key: 'ngay_vao_noi_tru', width: 16 },
            { header: 'Mã DV/Thuốc', key: 'ma_dv', width: 15 },
            { header: 'Tên DV/Thuốc', key: 'ten_dv', width: 40 },
            { header: 'Đơn giá BH', key: 'don_gia_bh', width: 15 },
            { header: 'Mã đối tượng KCB', key: 'ma_doituong_kcb', width: 15 },
            { header: 'Chi tiết lỗi', key: 'error', width: 60 },
        ];
        worksheet.getRow(1).font = { bold: true };

        targetRecords.forEach((record, index) => {
            const errors = record.validationResults.filter(v => v.isError);
            const ngayVaoNoiTru = formatDateTime(record.summary?.NGAY_VAO_NOI_TRU);

            if (errors.length === 0) {
                worksheet.addRow({
                    stt: index + 1,
                    ma_lk: renderValue(record.summary?.MA_LK),
                    ma_bn: renderValue(record.summary?.MA_BN),
                    ma_khoa: renderValue(record.summary?.MA_KHOA),
                    ho_ten: renderValue(record.summary?.HO_TEN),
                    ma_the: renderValue(record.summary?.MA_THE_BHYT),
                    ngay_vao: formatDateTime(record.summary?.NGAY_VAO),
                    ngay_ra: formatDateTime(record.summary?.NGAY_RA),

                    ngay_vao_noi_tru: ngayVaoNoiTru,
                    ma_doituong_kcb: renderValue(record.summary?.MA_DOITUONG_KCB)
                });
            } else {
                errors.forEach(err => {
                    let code = '';
                    let name = '';
                    let ngayYL = '';
                    let ngayTHYL = '';
                    let ngayKQ = '';
                    let donGiaBh = '';
                    let maKhoa = renderValue(record.summary?.MA_KHOA);

                    if (err.xmlType && err.index !== undefined) {
                        const group = record.groups.find(g => g.type === err.xmlType);
                        if (group) {
                            const list = getXmlDataList(group);
                            const item = list[err.index];
                            if (item) {
                                code = item.MA_DICH_VU || item.MA_THUOC || item.MA_VAT_TU || '';
                                name = item.TEN_DICH_VU || item.TEN_THUOC || item.TEN_VAT_TU || '';
                                ngayYL = formatDateTime(item.NGAY_YL);
                                ngayTHYL = formatDateTime(item.NGAY_TH_YL);
                                ngayKQ = formatDateTime(item.NGAY_KQ);
                                donGiaBh = renderValue(item.DON_GIA_BH);
                                if (item.MA_KHOA) maKhoa = renderValue(item.MA_KHOA);
                            }
                        }
                    }
                    worksheet.addRow({
                        stt: index + 1,
                        ma_lk: renderValue(record.summary?.MA_LK),
                        ma_bn: renderValue(record.summary?.MA_BN),
                        ma_khoa: maKhoa,
                        ten_khoa: maKhoa.split(';').map((c: string) => departments[c] || c).join('; '),
                        ho_ten: renderValue(record.summary?.HO_TEN),
                        ma_the: renderValue(record.summary?.MA_THE_BHYT),
                        ngay_vao: formatDateTime(record.summary?.NGAY_VAO),
                        ngay_ra: formatDateTime(record.summary?.NGAY_RA),
                        ngay_yl: ngayYL,
                        ngay_th_yl: ngayTHYL,
                        ngay_kq: ngayKQ,
                        ngay_vao_noi_tru: ngayVaoNoiTru,
                        ma_doituong_kcb: renderValue(record.summary?.MA_DOITUONG_KCB),
                        ma_dv: renderValue(code),
                        ten_dv: renderValue(name),
                        don_gia_bh: donGiaBh,
                        error: `[${err.xmlType}] ${err.message || err.ruleName}`
                    });
                });
            }
        });

        const buffer = await workbook.xlsx.writeBuffer();
        const blob = new Blob([buffer], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
        saveAs(blob, `Bao_cao_loi_${new Date().toISOString().slice(0, 10)}.xlsx`);
    };

    // Render Detail View
    const renderDetailView = () => {
        if (!selectedRecord) return null;

        const isSent = sentRecordsSet.has(String(selectedRecord.summary?.MA_LK)) || sentMaBnSet.has(String(selectedRecord.summary?.MA_BN));
        const hasError = selectedRecord.validationResults.some(v => v.isError);
        const maLk = String(selectedRecord.summary?.MA_LK || selectedRecord.id || '');
        const isEdited = localEditedRecords.has(maLk);

        // Tính thời hạn sửa bệnh án
        let timeInfo: { text: string; isExpired: boolean } | null = null;
        const ngayRaStr = String(selectedRecord.summary?.NGAY_RA || '');
        if (ngayRaStr && ngayRaStr.length >= 8) {
            const year = parseInt(ngayRaStr.substring(0, 4));
            const month = parseInt(ngayRaStr.substring(4, 6)) - 1;
            const day = parseInt(ngayRaStr.substring(6, 8));
            let hour = 0; let min = 0;
            if (ngayRaStr.length >= 12) {
                hour = parseInt(ngayRaStr.substring(8, 10));
                min = parseInt(ngayRaStr.substring(10, 12));
            }
            const dateNgayRa = new Date(year, month, day, hour, min);
            const deadline = addWorkingDays(dateNgayRa, editDeadlineDays);
            timeInfo = calculateRemainingTime(deadline);
        }

        const items = selectedRecord.groups.map(group => {
            const list = getXmlDataList(group);

            // Apply Filters to List and keep track of original index
            const filteredList = list.map((item, index) => ({ item, originalIndex: index })).filter(({ item }) => {
                return Object.entries(detailFilters).every(([key, value]) => {
                    if (!value) return true;
                    // Generic value lookup
                    const val = renderValue(item[key]);
                    return val.toLowerCase().includes(value.toLowerCase());
                });
            }).map(({ item, originalIndex }) => ({ ...item, __originalIndex: originalIndex }));

            const columns = getDynamicColumns(filteredList, rules, group.type, detailFilters, setDetailFilters);
            const isActive = activeTab === group.type;
            const hasError = selectedRecord.validationResults.some(v => v.xmlType === group.type && v.isError);
            const errorCount = selectedRecord.validationResults.filter(v => v.xmlType === group.type && v.isError).length;

            return {
                key: group.type,
                label: (
                    <div className={`flex items-center gap-2 px-3 py-1.5 rounded-xl transition-all border ${isActive
                        ? 'bg-blue-600 text-white border-blue-600 shadow-lg shadow-blue-200'
                        : hasError
                            ? 'bg-red-50 text-red-700 border-red-200 hover:bg-red-100'
                            : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
                        }`}>
                        <span className="font-bold text-xs tracking-wide">{group.type}</span>
                        <Badge
                            count={filteredList.length}
                            style={{
                                backgroundColor: isActive ? 'rgba(255,255,255,0.25)' : '#f1f5f9',
                                color: isActive ? '#fff' : '#64748b',
                                boxShadow: 'none',
                                fontWeight: 700,
                                fontSize: '11px',
                                lineHeight: '18px'
                            }}
                        />
                        {errorCount > 0 &&
                            <Badge
                                count={errorCount}
                                style={{
                                    backgroundColor: '#ef4444',
                                    color: '#fff',
                                    boxShadow: 'none',
                                    fontWeight: 700,
                                    fontSize: '11px',
                                    lineHeight: '18px'
                                }}
                            />
                        }
                    </div>
                ),
                children: (
                    <div className="p-8 bg-slate-50 min-h-[600px]">
                        {/* Specialized Rendering for XML7 or Generic */}
                        {!['XML1', 'XML7', 'XML8', 'XML9', 'XML11'].includes(group.type) && filteredList.length === 0 ? (
                            <div className="flex flex-col items-center justify-center py-20 bg-white rounded-2xl border border-dashed border-slate-300">
                                <FileExcelOutlined style={{ fontSize: 48, color: '#94a3b8' }} />
                                <div className="text-slate-400 mt-4 font-medium">Không có dữ liệu {group.type}</div>
                            </div>
                        ) : (
                            (filteredList.length <= 2) ? (
                                <div className="space-y-6">
                                    {filteredList.map((item, idx) => (
                                        <div key={idx} className="bg-white p-6 rounded-2xl shadow-sm border border-slate-200">
                                            {filteredList.length > 1 && <div className="mb-4 font-bold text-slate-500">Bản ghi #{idx + 1}</div>}
                                            <Descriptions bordered column={{ xxl: 3, xl: 3, lg: 2, md: 1, sm: 1, xs: 1 }} size="middle"
                                                styles={{
                                                    label: { background: '#f8fafc', width: '200px', fontWeight: 600, color: '#475569' },
                                                    content: { background: '#fff' }
                                                }}
                                            >
                                                {Object.entries(item || {}).map(([k, v]) => {
                                                    const isError = selectedRecord.validationResults.some(r => r.xmlType === group.type && r.field === k && r.isError && (r.index === undefined || r.index === idx));
                                                    return (
                                                        <Descriptions.Item
                                                            label={<span className={isError ? "text-red-600" : ""}>{k}</span>}
                                                            key={k}
                                                            className={isError ? "bg-red-50/50" : ""}
                                                        >
                                                            <span className={isError ? "text-red-700 font-medium" : "text-slate-700"}>
                                                                {(k.includes('NGAY') || k.includes('THOI_GIAN')) ? formatDateTime(v) : renderValue(v)}
                                                            </span>
                                                        </Descriptions.Item>
                                                    );
                                                })}
                                            </Descriptions>
                                        </div>
                                    ))}
                                </div>
                            ) : (
                                (() => {
                                    const dataSource = filteredList.map((item, idx) => {
                                        const originalIdx = item.__originalIndex;
                                        const rowErrors = selectedRecord.validationResults
                                            .filter(v => v.xmlType === group.type && v.index === originalIdx && v.isError)
                                            .map(v => v.message || v.ruleName);
                                        return {
                                            ...item,
                                            __key: `${group.type}_${idx}`,
                                            __idx: idx,
                                            __errors: rowErrors.length > 0 ? rowErrors.join('; ') : null
                                        };
                                    });

                                    const tableColumns = [...columns];
                                    tableColumns.splice(1, 0, {
                                        title: 'Trạng thái',
                                        key: '__errors',
                                        dataIndex: '__errors',
                                        width: 150,
                                        fixed: 'left',
                                        render: (text: any) => text ? <Tag color="error">Có lỗi</Tag> : <Tag color="success">Hợp lệ</Tag>,
                                        filterDropdown: ({ setSelectedKeys, selectedKeys, confirm, clearFilters }: any) => (
                                            <div className="p-2 bg-white rounded-xl shadow-xl border border-slate-100 w-48 font-sans">
                                                <div className="flex flex-col gap-1">
                                                    <div className="px-3 py-2 text-xs font-bold text-slate-400 uppercase tracking-wider">Lọc trạng thái</div>
                                                    {[
                                                        { label: 'Có lỗi', value: 'ERROR', color: 'bg-red-500' },
                                                        { label: 'Hợp lệ', value: 'VALID', color: 'bg-green-500' }
                                                    ].map(opt => {
                                                        const isSelected = selectedKeys.includes(opt.value);
                                                        return (
                                                            <div
                                                                key={opt.value}
                                                                className={`px-3 py-2 rounded-lg cursor-pointer transition-all flex items-center justify-between ${isSelected ? 'bg-blue-50 text-blue-700 font-medium' : 'hover:bg-slate-50 text-slate-600'}`}
                                                                onClick={() => {
                                                                    const newKeys = isSelected ? [] : [opt.value];
                                                                    setSelectedKeys(newKeys);
                                                                    confirm({ closeDropdown: true });
                                                                }}
                                                            >
                                                                <div className="flex items-center gap-2">
                                                                    <div className={`w-2 h-2 rounded-full ${opt.color}`} />
                                                                    <span>{opt.label}</span>
                                                                </div>
                                                                {isSelected && <CheckCircleOutlined />}
                                                            </div>
                                                        );
                                                    })}
                                                    <div className="h-px bg-slate-100 my-1" />
                                                    <Button
                                                        type="text"
                                                        size="small"
                                                        className="text-slate-400 hover:text-slate-600 text-xs w-full text-left pl-3"
                                                        onClick={() => { clearFilters && clearFilters(); confirm({ closeDropdown: true }); }}
                                                    >
                                                        Xóa bộ lọc
                                                    </Button>
                                                </div>
                                            </div>
                                        ),
                                        onFilter: (value: any, record: any) => value === 'ERROR' ? !!record.__errors : !record.__errors,
                                        defaultFilteredValue: ['ERROR']
                                    });

                                    tableColumns.splice(2, 0, {
                                        title: 'Chi tiết lỗi',
                                        key: '__errorMsg',
                                        dataIndex: '__errors',
                                        width: 300,
                                        render: (text: any) => text ? (
                                            <div className="text-red-600 whitespace-pre-wrap">
                                                {text.split('; ').map((err: string, i: number) => (
                                                    <div key={i} className="mb-1 flex items-start gap-1">
                                                        <div className="mt-1.5 w-1 h-1 bg-red-400 rounded-full shrink-0" />
                                                        <span>{err}</span>
                                                    </div>
                                                ))}
                                            </div>
                                        ) : null
                                    });

                                    return (
                                        <div className="bg-white p-6 rounded-2xl shadow-sm border border-slate-200">
                                            <Table
                                                dataSource={dataSource}
                                                columns={tableColumns}
                                                size="middle"
                                                scroll={{ x: 1200, y: 500 }}
                                                pagination={{ defaultPageSize: 10, showSizeChanger: true }}
                                                rowKey="__key"
                                                rowClassName={(record: any) => record.__errors ? 'bg-red-50/30 hover:bg-red-50 !important' : ''}
                                                bordered
                                            />
                                        </div>
                                    );
                                })()
                            )
                        )}
                    </div>
                )
            };
        });

        const isValActive = activeTab === 'VALIDATION';
        // Add Validation Result Tab
        items.push({
            key: 'VALIDATION',
            label: (
                <div className={`flex items-center gap-2 px-4 py-2 rounded-xl transition-all border ${isValActive
                    ? 'bg-red-600 text-white border-red-600 shadow-lg shadow-red-200'
                    : 'bg-white text-red-600 border-red-200 hover:bg-red-50'
                    }`}>
                    <CheckCircleOutlined className={isValActive ? "text-white" : (selectedRecord.validationResults.some(v => v.isError) ? "text-red-500" : "text-green-500")} />
                    <span className="font-bold text-sm tracking-wide">KẾT QUẢ KIỂM TRA</span>
                    {selectedRecord.validationResults.filter(v => v.isError).length > 0 &&
                        <Badge
                            count={selectedRecord.validationResults.filter(v => v.isError).length}
                            style={{
                                backgroundColor: isValActive ? 'rgba(255,255,255,0.25)' : '#ef4444',
                                color: isValActive ? '#fff' : '#fff',
                                boxShadow: 'none',
                                fontWeight: 700
                            }}
                        />
                    }
                </div>
            ),
            children: (
                <div className="p-8 bg-slate-50 min-h-[600px]">
                    <div className="bg-white p-6 rounded-2xl shadow-sm border border-slate-200">
                        {selectedRecord.validationResults.length === 0 ? (
                            <div className="flex flex-col items-center justify-center py-12">
                                <CheckCircleOutlined style={{ fontSize: 64, color: '#22c55e' }} />
                                <h3 className="text-slate-700 text-xl font-bold mt-4">Tuyệt vời!</h3>
                                <p className="text-slate-500">Hồ sơ này hoàn toàn hợp lệ theo các quy tắc hiện tại.</p>
                            </div>
                        ) : (
                            <div>
                                <h3 className="text-lg font-bold text-slate-700 mb-6 flex items-center">
                                    <div className="w-1 h-6 bg-red-500 rounded-full mr-3"></div>
                                    Chi tiết lỗi phát hiện
                                </h3>
                                <div className="space-y-3">
                                    {selectedRecord.validationResults.map((err, idx) => (
                                        <div key={idx} className={`p-4 rounded-xl border-l-4 ${err.isError ? 'bg-red-50 border-red-500' : 'bg-orange-50 border-orange-400'}`}>
                                            <div className="flex items-start">
                                                <div className="flex-1">
                                                    <div className={`font-bold text-sm ${err.isError ? 'text-red-700' : 'text-orange-700'}`}>
                                                        {err.ruleName}
                                                    </div>
                                                    <div className="text-slate-600 mt-1">{err.message}</div>
                                                    <div className="flex items-center gap-2 mt-2">
                                                        <Tag className="m-0 bg-white border-0 font-mono text-xs font-semibold text-slate-500">[{err.xmlType}]</Tag>
                                                        <span className="text-xs text-slate-400 font-mono">Field: {err.field} {err.index !== undefined ? `@ Row ${err.index + 1}` : ''}</span>
                                                        {(err.ruleId === 'rule_bed_days_audit' || err.message?.includes('ngày giường') || err.message?.includes('THỪA') || err.message?.includes('THIẾU')) && (
                                                            <Button
                                                                size="small"
                                                                type="link"
                                                                icon={<MedicineBoxOutlined />}
                                                                className="text-xs text-blue-600 font-semibold p-0 h-auto"
                                                                onClick={(e) => {
                                                                    e.stopPropagation();
                                                                    setIsBedAuditModalOpen(true);
                                                                }}
                                                            >
                                                                Mở bảng đối soát ngày giường
                                                            </Button>
                                                        )}
                                                    </div>
                                                </div>
                                            </div>
                                        </div>
                                    ))}
                                </div>
                            </div>
                        )}
                    </div>
                </div>
            )
        });

        return (
            <Card
                title={
                    <div className="flex justify-between items-center py-1">
                        <Space size="large" className="flex-wrap items-center">
                            <Button
                                type="text"
                                icon={<UploadOutlined />}
                                onClick={() => setSelectedRecord(null)}
                                className="flex items-center text-slate-500 hover:text-blue-600 hover:bg-blue-50"
                            >
                                Quay lại
                            </Button>
                            <div className="h-8 w-px bg-slate-200"></div>

                            {/* Nút check/đánh dấu Đã sửa ngay tại Header Chi tiết hồ sơ */}
                            <Tooltip title={isEdited ? 'Nhấp để HỦY đánh dấu đã sửa (Đồng bộ với danh sách ngoài)' : 'Nhấp để ĐÁNH DẤU hồ sơ này đã sửa xong (Đồng bộ với danh sách ngoài)'}>
                                <Button
                                    size="middle"
                                    type={isEdited ? 'primary' : 'default'}
                                    className={`flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl text-xs font-semibold transition-all ${
                                        isEdited
                                            ? 'bg-emerald-600 hover:bg-emerald-700 border-none text-white shadow-sm'
                                            : 'text-slate-600 border-dashed border-slate-300 hover:border-emerald-500 hover:text-emerald-600 bg-white hover:bg-emerald-50/30'
                                    }`}
                                    onClick={(e) => {
                                        e.stopPropagation();
                                        toggleLocalEditedRecord(maLk);
                                        if (isEdited) {
                                            message.info('Đã chuyển trạng thái: Chưa sửa');
                                        } else {
                                            message.success('Đã đánh dấu hồ sơ: ĐÃ SỬA XONG');
                                        }
                                    }}
                                >
                                    {isEdited ? (
                                        <>
                                            <CheckCircleOutlined className="text-white text-sm" />
                                            <span>Đã sửa</span>
                                        </>
                                    ) : (
                                        <>
                                            <EditOutlined className="text-slate-400 text-sm" />
                                            <span>Chưa sửa (Bấm để đánh dấu)</span>
                                        </>
                                    )}
                                </Button>
                            </Tooltip>

                            <div className="h-8 w-px bg-slate-200"></div>
                            <div className="flex items-center gap-4">
                                <div className="text-[10px] text-slate-400 font-bold uppercase tracking-wider">Chi tiết hồ sơ</div>
                                <div className="h-4 w-px bg-slate-300"></div>
                                <div className="text-lg font-bold text-slate-800 flex items-center gap-2">
                                    {selectedRecord.summary?.HO_TEN}
                                    <Tooltip title="Click để copy Mã LK">
                                        <Tag
                                            color="blue"
                                            className="m-0 rounded-full px-2 text-xs cursor-pointer hover:opacity-80 active:scale-95 transition-all"
                                            onClick={(e) => {
                                                e.stopPropagation();
                                                copyToClipboard(selectedRecord.summary?.MA_LK || '');
                                                message.success('Đã copy Mã LK!');
                                            }}
                                        >
                                            {selectedRecord.summary?.MA_LK}
                                        </Tag>
                                    </Tooltip>
                                    {selectedRecord.summary?.MA_BN && (
                                        <Tooltip title="Click để copy Mã BN">
                                            <Tag
                                                color="purple"
                                                className="m-0 rounded-full px-2 text-xs cursor-pointer hover:opacity-80 active:scale-95 transition-all"
                                                onClick={(e) => {
                                                    e.stopPropagation();
                                                    copyToClipboard(selectedRecord.summary?.MA_BN || '');
                                                    message.success('Đã copy Mã BN!');
                                                }}
                                            >
                                                {selectedRecord.summary?.MA_BN}
                                            </Tag>
                                        </Tooltip>
                                    )}

                                    {/* Tag Hạn sửa bệnh án nếu có */}
                                    {timeInfo && (
                                        <Tooltip title={`Hạn sửa bệnh án: ${editDeadlineDays} ngày làm việc kể từ ngày ra viện`}>
                                            <Tag
                                                color={timeInfo.isExpired ? 'error' : 'success'}
                                                className="m-0 rounded-full px-2.5 py-0.5 text-xs font-medium flex items-center gap-1"
                                            >
                                                <ClockCircleOutlined />
                                                <span>{timeInfo.isExpired ? 'Hết hạn' : 'Còn hạn'} ({timeInfo.text})</span>
                                            </Tag>
                                        </Tooltip>
                                    )}

                                    {/* Tag Đã gửi Cổng giám định BHYT */}
                                    {isSent && (
                                        <Tag color="cyan" className="m-0 rounded-full px-2 text-xs font-medium">
                                            Đã gửi Cổng GD
                                        </Tag>
                                    )}
                                </div>
                            </div>
                        </Space>
                        <Space size="middle">
                            <span className="text-slate-500 font-medium">Chỉ hiện lỗi</span>
                            <Switch checked={showDetailErrorsOnly} onChange={setShowDetailErrorsOnly} />
                        </Space>
                    </div>
                }
                className="shadow-2xl rounded-3xl overflow-hidden border border-slate-100"
                styles={{
                    body: { padding: 0, background: '#f8fafc' },
                    header: { background: '#fff', borderBottom: '1px solid #e2e8f0', padding: '20px 32px' }
                }}
            >
                {isSent && hasError && (
                    <div className="px-8 pt-6">
                        <Alert
                            title="Cảnh báo: Hồ sơ này đã được gửi lên hệ thống BHXH nhưng vẫn có lỗi!"
                            type="warning"
                            showIcon
                            className="font-medium bg-amber-50 border-amber-300 text-amber-800 rounded-xl"
                        />
                    </div>
                )}
                {isSent && !hasError && (
                    <div className="px-8 pt-6">
                        <Alert
                            title="Thông tin: Hồ sơ này đã được gửi lên hệ thống BHXH."
                            type="info"
                            showIcon
                            className="font-medium bg-blue-50 border-blue-300 text-blue-800 rounded-xl"
                        />
                    </div>
                )}
                <Tabs type="card" 
                    activeKey={activeTab}
                    onChange={(key) => {
                        setActiveTab(key);
                        setDetailFilters({});
                    }}
                    items={items}
                    className="custom-tabs px-8 py-4 bg-white border-b border-slate-100"
                    tabBarStyle={{ margin: 0, border: 'none', paddingLeft: '32px' }}
                    tabBarGutter={12}
                />
            </Card>
        );
    };

    return (
        <div className="w-full max-w-[1920px] mx-auto px-[30px] py-6 space-y-6">
            {processingProgress && (
                <div className="fixed inset-0 bg-white/80 z-50 flex items-center justify-center backdrop-blur-sm">
                    <div className="text-center p-6 bg-white rounded-2xl shadow-xl border border-slate-100 max-w-md w-full mx-4">
                        <Spin size="large" />
                        <div className="mt-4 font-bold text-base text-slate-800">
                            {processingProgress.stageText || `Đang xử lý ${processingProgress.current}/${processingProgress.total}...`}
                        </div>
                        <div className="mt-3">
                            <Progress 
                                percent={processingProgress.percent !== undefined 
                                    ? processingProgress.percent 
                                    : Math.min(100, Math.round((processingProgress.current / Math.max(1, processingProgress.total)) * 100))} 
                                status="active" 
                            />
                        </div>
                    </div>
                </div>
            )}



            {!selectedRecord ? (
                <div className="space-y-6">
                    {/* Header Actions */}
                    {/* Upload Area */}
                    {/* Source Selection Area */}
                    <div className="flex flex-col md:flex-row justify-center gap-6 mb-4 items-stretch">
                        {/* Option 1: Upload from local (restricted by role) */}
                        {canUploadFile && (
                            <div className="flex-1 max-w-md bg-white p-6 rounded-xl border border-slate-200 shadow-sm flex flex-col items-center justify-center">
                                <div className="text-sm font-semibold text-slate-600 mb-3 uppercase tracking-wider text-center">Tải file từ máy tính</div>
                                <Dragger {...uploadProps} style={{ padding: '10px 20px', border: '2px dashed #1890ff', background: '#f0faff', borderRadius: '8px', cursor: 'pointer', width: '100%' }} showUploadList={false}>
                                    <div className="flex flex-col items-center group">
                                        <div className="p-1.5 bg-blue-100 rounded-full mb-1.5 group-hover:bg-blue-200 transition-colors">
                                            <CloudUploadOutlined style={{ fontSize: '20px', color: '#1890ff' }} />
                                        </div>
                                        <div className="text-sm font-medium text-gray-700">Tải file XML / ZIP</div>
                                        <div className="text-[10px] text-gray-500">Kéo thả hoặc click (.xml, .zip)</div>
                                    </div>
                                </Dragger>
                            </div>
                        )}

                        {/* Option 2: Load from DB */}
                        <div className="flex-1 max-w-md bg-white p-6 rounded-xl border border-slate-200 shadow-sm flex flex-col items-center justify-center">
                            <div className="text-sm font-semibold text-slate-600 mb-3 uppercase tracking-wider text-center">Tải từ Cơ sở dữ liệu</div>
                            <Space orientation="vertical" className="w-full">
                                <DatePicker.RangePicker
                                    placeholder={["Từ ngày (Ngày ra)", "Đến ngày (Ngày ra)"]}
                                    format="DD/MM/YYYY"
                                    style={{ width: '100%' }}
                                    value={dbDateRange}
                                    onChange={(dates) => setDbDateRange(dates as [dayjs.Dayjs | null, dayjs.Dayjs | null])}
                                    allowClear
                                />
                                <Button 
                                    type="primary" 
                                    icon={<CloudDownloadOutlined />} 
                                    onClick={fetchDataFromDB} 
                                    className="bg-green-600 hover:bg-green-700 w-full"
                                    loading={isLoadingDB}
                                    disabled={!isMasterDataLoaded}
                                >
                                    Tải dữ liệu
                                </Button>
                            </Space>
                        </div>
                    </div>

                    {(() => {
                        const displayedRecords = getFilteredRecords();
                        return (
                            <>
                                {/* Header Actions */}
                                <div className="flex flex-col gap-4 bg-white py-3 px-4 rounded-lg shadow-sm border">
                                    {/* Top Row: Info and Primary Actions */}
                                    <div className="flex flex-wrap justify-between items-center gap-4">
                                        <div className="flex items-center gap-2 text-slate-600 font-medium whitespace-nowrap">
                                            <div className="bg-blue-50 text-blue-600 p-1.5 rounded-lg">
                                                <ContainerOutlined />
                                            </div>
                                            <span>
                                                Hiển thị <span className="font-bold text-blue-600">{displayedRecords.length}</span> / <span className="font-bold text-slate-800">{records.length}</span> hồ sơ
                                            </span>
                                        </div>
                                        <Space wrap className="justify-end">
                                            {user?.role === 'ADMIN' && (
                                                <Button 
                                                    icon={<CloudUploadOutlined />} 
                                                    type="default"
                                                    className="text-purple-600 border-purple-200 hover:border-purple-400 hover:text-purple-700 bg-purple-50"
                                                    onClick={handleSaveToDBForViewer}
                                                    title="Lưu những hồ sơ lỗi (theo filter) vào Database để có thể xem lại ở XML Viewer"
                                                >
                                                    Lưu DB (XML Viewer)
                                                </Button>
                                            )}
                                            <Badge count={totalAuditErrorCount} overflowCount={999} offset={[-4, 4]}>
                                                <Dropdown
                                                    trigger={['click']}
                                                    menu={{ items: auditMenuItems, onClick: handleAuditMenuClick }}
                                                    placement="bottomRight"
                                                >
                                                    <Button
                                                        icon={<AuditOutlined />}
                                                        style={{ backgroundColor: '#4338ca', color: 'white', border: 'none' }}
                                                        className="font-semibold hover:opacity-90 shadow-sm"
                                                        title="Chọn công cụ đối soát chuyên sâu (Mã máy XML, Ngày giường, Loại KCB TT25)"
                                                    >
                                                        Đối soát chuyên sâu <DownOutlined className="text-[11px] ml-1" />
                                                    </Button>
                                                </Dropdown>
                                            </Badge>
                                            <Button icon={<ToolOutlined />} onClick={() => setIsSpecialCharModalVisible(true)} style={{ backgroundColor: '#f59e0b', color: 'white', border: 'none' }}>
                                                Quét ký tự đặc biệt
                                            </Button>
                                            <Button
                                                icon={<FileExcelOutlined />}
                                                onClick={() => router.push(`/report?filter=${mainFilter}`)}
                                                className="text-green-600 border-green-200 hover:text-green-700 hover:border-green-400"
                                            >
                                                Xem báo cáo
                                            </Button>
                                            <Button
                                                type="primary"
                                                icon={<FileExcelOutlined />}
                                                onClick={handleExportExcel}
                                                disabled={records.length === 0}
                                            >
                                                Xuất Excel
                                            </Button>
                                            <Button
                                                icon={<ReloadOutlined />}
                                                onClick={async () => {
                                                    if (records.length === 0) {
                                                        message.info('Không có hồ sơ nào để kiểm tra.');
                                                        return;
                                                    }

                                                    // Run asynchronously to prevent browser freeze
                                                    setTimeout(async () => {
                                                        try {
                                                            const latestRules = await reloadRules();
                                                            const validatedRecords = await validateAllRecords(records, latestRules);
                                                            setRecords(validatedRecords);
                                                            await addRecordsToDB(validatedRecords).catch(e => console.error(e));
                                                            checkSentRecordsStatus(validatedRecords).catch(e => console.error(e));
                                                            message.success('Đã tải lại quy tắc mới nhất và cập nhật cho dữ liệu hiện tại.');
                                                        } catch (error) {
                                                            console.error(error);
                                                            message.error('Có lỗi xảy ra khi chạy lại kiểm tra.');
                                                        }
                                                    }, 0);
                                                }}
                                            >
                                                Chạy lại kiểm tra
                                            </Button>
                                        </Space>
                                    </div>
                                    
                                    {/* Bottom Row: Filters */}
                                    <div className="flex flex-wrap items-center gap-4 pt-3 border-t border-slate-100">

                                        <Space wrap>
                                            <Select
                                                placeholder="Lọc theo Khoa"
                                                allowClear
                                                showSearch
                                                style={{ width: 250 }}
                                                optionFilterProp="label"
                                                filterOption={(input, option: any) =>
                                                    (option?.label ?? '').toLowerCase().includes(input.toLowerCase())
                                                }
                                                options={Object.entries(departments).map(([code, name]) => ({
                                                    value: code,
                                                    label: `${code} - ${name}`
                                                }))}
                                                value={headerDepartmentFilter}
                                                onChange={setHeaderDepartmentFilter}
                                            />
                                            <div className="flex items-center gap-2 px-3 py-1 bg-slate-50 border border-slate-200 rounded-lg">
                                                <span className="text-sm font-medium text-slate-600">Có giấy hẹn (XML14)</span>
                                                <Switch size="small" checked={hasGiayHenFilter} onChange={setHasGiayHenFilter} />
                                            </div>
                                            <Select
                                                value={mainFilter}
                                                onChange={setMainFilter}
                                                style={{ width: 220 }}
                                                options={[
                                                    { value: 'ALL', label: 'Tất cả hồ sơ' },
                                                    { value: 'ALL_SENT', label: 'Tất cả (Đã gửi)' },
                                                    { value: 'ALL_UNSENT', label: 'Tất cả (Chưa gửi)' },
                                                    { value: 'ERROR', label: 'Hồ sơ lỗi (Tất cả)' },
                                                    { value: 'ERROR_SENT', label: 'Hồ sơ lỗi (Đã gửi)' },
                                                    { value: 'ERROR_UNSENT', label: 'Hồ sơ lỗi (Chưa gửi)' },
                                                    { value: 'VALID', label: 'Hồ sơ đúng (Tất cả)' },
                                                    { value: 'VALID_SENT', label: 'Hồ sơ đúng (Đã gửi)' },
                                                    { value: 'VALID_UNSENT', label: 'Hồ sơ đúng (Chưa gửi)' }
                                                ]}
                                            />
                                            <Select
                                                placeholder="Mã ĐT"
                                                allowClear
                                                style={{ width: 100 }}
                                                options={Array.from(new Set(records.map(r => String(r.summary?.MA_DOITUONG_KCB || '')).filter(Boolean))).map(v => ({ value: v, label: v }))}
                                                value={headerMaDTFilter}
                                                onChange={setHeaderMaDTFilter}
                                            />
                                            <Select
                                                placeholder="Mã Loại KCB"
                                                allowClear
                                                style={{ width: 140 }}
                                                options={Array.from(new Set(records.map(r => String(r.summary?.MA_LOAI_KCB || '')).filter(Boolean))).map(v => ({ value: v, label: v }))}
                                                value={headerMaLoaiKCBFilter}
                                                onChange={setHeaderMaLoaiKCBFilter}
                                            />
                                        </Space>
                                    </div>
                                </div>

                                {/* Main Table */}
                                <div className="bg-white rounded-lg shadow-sm border p-4">
                                    <Table
                                        columns={mainColumns}
                                        dataSource={displayedRecords}
                                        rowKey={(r) => r.uuid || r.id}
                                        rowClassName={(record) => {
                                            const maLk = String(record.summary?.MA_LK || record.id || '');
                                            return localEditedRecords.has(maLk) ? 'bg-emerald-50/40 hover:bg-emerald-100/50 transition-colors' : '';
                                        }}
                                        pagination={{
                                            current: tablePagination.current,
                                            pageSize: tablePagination.pageSize,
                                            showSizeChanger: true,
                                            locale: { items_per_page: '/ trang' },
                                            showTotal: (total, range) => `${range[0]}-${range[1]} của ${total} hồ sơ`
                                        }}
                                        onChange={(paginationParams) => {
                                            setTablePagination({ 
                                                current: paginationParams.current || 1, 
                                                pageSize: paginationParams.pageSize || 10 
                                            });
                                        }}
                                        onRow={(record) => ({
                                            onClick: () => {
                                                setSelectedRecord(record);
                                                setActiveTab('XML1');
                                            },
                                            style: { cursor: 'pointer' }
                                        })}
                                        size="middle"
                                        bordered
                                        scroll={{ x: 'max-content' }}
                                    />
                                </div>
                            </>
                        );
                    })()}
                </div>
            ) : (
                renderDetailView()
            )}

            <Modal
                title="Cấu hình Hạn sửa Bệnh án"
                open={isConfigModalVisible}
                onOk={async () => {
                    try {
                        const res = await fetch(`${getBasePath()}/api/configs`, {
                            method: 'POST',
                            headers: { 'Content-Type': 'application/json' },
                            body: JSON.stringify({ value: editDeadlineDays })
                        });
                        if (res.ok) {
                            message.success('Đã lưu cấu hình thành công!');
                            setIsConfigModalVisible(false);
                        } else {
                            message.error('Lỗi khi lưu cấu hình.');
                        }
                    } catch (e) {
                        message.error('Lỗi kết nối.');
                    }
                }}
                onCancel={() => setIsConfigModalVisible(false)}
            >
                <div className="flex flex-col gap-4 py-4">
                    <Alert 
                        title="Hạn sửa bệnh án được tính từ Ngày Ra Viện cộng thêm số ngày quy định (không tính Thứ 7, Chủ Nhật)."
                        type="info" 
                        showIcon 
                    />
                    <div className="flex items-center gap-4">
                        <span className="font-medium">Số ngày cho phép sửa (sau xuất viện):</span>
                        <InputNumber
                            min={0}
                            max={365}
                            value={editDeadlineDays}
                            onChange={(val) => setEditDeadlineDays(val || 0)}
                        />
                    </div>
                </div>
            </Modal>

            {/* Modal Quét Ký Tự Đặc Biệt */}
            <Modal
                title={<div><ToolOutlined className="text-orange-500 mr-2" /> Quét Ký tự Đặc biệt toàn bộ Hồ sơ (Deep Scan)</div>}
                open={isSpecialCharModalVisible}
                onCancel={() => { 
                    setIsSpecialCharModalVisible(false); 
                    setSpecialCharResults(null); 
                    setSpecialCharMaLk(''); 
                    setSpecialCharFilterXml(null);
                    setSpecialCharFilterField(null);
                }}
                footer={null}
                width={800}
                destroyOnHidden
            >
                <div className="p-2">
                    <p className="text-slate-600 mb-4">Nhập <b>Mã Liên Kết (MA_LK)</b> của hồ sơ để hệ thống quét sâu vào toàn bộ 15 bảng XML, tìm kiếm các ký tự lạ hoặc ký tự không thể in được (non-printable).</p>
                    
                    <div className="flex gap-2 mb-6">
                        <Input 
                            size="large"
                            placeholder="Nhập MA_LK (Ví dụ: 12345678)"
                            value={specialCharMaLk}
                            onChange={e => setSpecialCharMaLk(e.target.value)}
                            onPressEnter={handleScanSpecialChars}
                            prefix={<SearchOutlined className="text-slate-400" />}
                        />
                        <Button 
                            type="primary" 
                            size="large" 
                            icon={<ExperimentOutlined />} 
                            onClick={() => {
                                setSpecialCharFilterXml(null);
                                setSpecialCharFilterField(null);
                                handleScanSpecialChars();
                            }}
                            loading={specialCharLoading}
                        >
                            Quét ngay
                        </Button>
                    </div>

                    {specialCharResults && (
                        <div className="mt-4">
                            <div className="flex justify-between items-center mb-3">
                                <h3 className="font-bold text-lg">Kết quả ({specialCharResults.length} phát hiện):</h3>
                                
                                {specialCharResults.length > 0 && (
                                    <Space>
                                        <Select
                                            placeholder="Lọc XML"
                                            allowClear
                                            style={{ width: 120 }}
                                            value={specialCharFilterXml}
                                            onChange={(val) => {
                                                setSpecialCharFilterXml(val);
                                                setSpecialCharFilterField(null);
                                            }}
                                            options={Array.from(new Set(specialCharResults.map(r => r.path.match(/^(XML\d+)/)?.[1] || 'XML?'))).sort().map(x => ({ label: x, value: x }))}
                                        />
                                        <Select
                                            placeholder="Lọc Field"
                                            allowClear
                                            style={{ width: 180 }}
                                            value={specialCharFilterField}
                                            onChange={(val) => setSpecialCharFilterField(val)}
                                            disabled={!specialCharFilterXml}
                                            options={
                                                specialCharFilterXml 
                                                    ? Array.from(new Set(
                                                        specialCharResults
                                                            .filter(r => (r.path.match(/^(XML\d+)/)?.[1] || 'XML?') === specialCharFilterXml)
                                                            .map(r => r.path.split('.').pop() || 'Unknown')
                                                    )).sort().map(f => ({ label: f, value: f }))
                                                    : []
                                            }
                                        />
                                    </Space>
                                )}
                            </div>
                            
                            {specialCharResults.length === 0 ? (
                                <Alert 
                                    type="success" 
                                    showIcon 
                                    title="Hồ sơ Sạch" 
                                    description="Không tìm thấy bất kỳ ký tự đặc biệt/ký tự ẩn nào trong toàn bộ các bảng XML của MA_LK này." 
                                />
                            ) : (() => {
                                const displayResults = specialCharResults.filter(r => {
                                    const xmlType = r.path.match(/^(XML\d+)/)?.[1] || 'XML?';
                                    if (specialCharFilterXml && xmlType !== specialCharFilterXml) return false;
                                    const field = r.path.split('.').pop() || 'Unknown';
                                    if (specialCharFilterField && field !== specialCharFilterField) return false;
                                    return true;
                                });

                                if (displayResults.length === 0) {
                                    return (
                                        <div className="text-center p-8 text-slate-500 border border-dashed rounded bg-slate-50">
                                            Không có kết quả nào phù hợp với bộ lọc hiện tại.
                                        </div>
                                    );
                                }

                                return (
                                    <div className="max-h-96 overflow-y-auto pr-2">
                                        <div className="flex flex-col gap-3">
                                            {displayResults.map((res, idx) => {
                                                const xmlTypeMatch = res.path.match(/^(XML\d+)/);
                                                const xmlType = xmlTypeMatch ? xmlTypeMatch[1] : 'XML?';
                                                
                                                return (
                                                    <div key={idx} className="p-3 bg-red-50 rounded border border-red-200">
                                                        <div className="flex items-center mb-1">
                                                            <Tag color="volcano" className="font-bold">{xmlType}</Tag>
                                                            <span className="font-mono text-sm text-slate-700 bg-white px-2 py-0.5 rounded border border-slate-200 break-all">{res.path}</span>
                                                        </div>
                                                        <div className="mt-2 text-slate-800">
                                                            <span>Phát hiện ký tự lạ: </span>
                                                            <Tag color="red" className="font-bold text-base px-3 py-1">
                                                                {res.char === ' ' ? '(Space)' : (res.char.charCodeAt(0) < 32 ? `(Mã ASCII: ${res.char.charCodeAt(0)})` : res.char)}
                                                            </Tag>
                                                        </div>
                                                        <div className="mt-2 text-xs text-slate-500 truncate" title={res.value}>
                                                            Giá trị gốc: "{res.value}"
                                                        </div>
                                                    </div>
                                                );
                                            })}
                                        </div>
                                    </div>
                                );
                            })()}
                        </div>
                    )}
                </div>
            </Modal>

            {/* Modal Đối soát Tiền ngày giường & Khoa/Phòng */}
            <BedDaysAuditModal
                isOpen={isBedAuditModalOpen}
                onClose={() => setIsBedAuditModalOpen(false)}
                records={records}
                allowedMaNhom={allowedMaNhomForBed}
                excludedMaBenh={excludedMaBenhForBed}
                departments={departments}
                isRuleActive={isBedDaysRuleActive}
                sentRecordsSet={sentRecordsSet}
                sentMaBnSet={sentMaBnSet}
                onSelectRecord={(rec) => {
                    setSelectedRecord(rec as ExtendedHosoRecord);
                    setActiveTab('XML1');
                }}
            />

            {/* Modal Đối soát mã máy XML3 & Đề xuất Mẫu 06 */}
            <MachineAuditModal
                isOpen={isMachineAuditModalOpen}
                onClose={() => setIsMachineAuditModalOpen(false)}
                records={records}
                departments={departments}
                rules={rules}
                onSelectRecord={(rec) => {
                    setSelectedRecord(rec as ExtendedHosoRecord);
                    setActiveTab('XML3');
                }}
            />

            {/* Modal Rà soát Mã loại KCB (Thông tư 25/2025/TT-BYT) */}
            <KcbTypeAuditModal
                isOpen={isKcbTypeAuditModalOpen}
                onClose={() => setIsKcbTypeAuditModalOpen(false)}
                records={records}
                pl1IcdMap={pl1IcdMap}
                pl1Loading={pl1Loading}
                departments={departments}
                options={kcbAuditOptions}
                onOptionsChange={handleKcbAuditOptionsChange}
                isRuleActive={isKcbTt25RuleActive}
                onSelectRecord={(rec) => {
                    setSelectedRecord(rec as ExtendedHosoRecord);
                    setActiveTab('XML1');
                }}
            />

            {/* Modal Rà soát Mã đối tượng KCB (Phụ lục 5 QĐ-BYT 2025) */}
            <DoiTuongKcbAuditModal
                isOpen={isDoiTuongAuditModalOpen}
                onClose={() => setIsDoiTuongAuditModalOpen(false)}
                records={records}
                pl2IcdMap={pl2IcdMap}
                pl1IcdMap={pl1IcdMap}
                pl2ConditionMap={pl2ConditionMap}
                pl1ConditionMap={pl1ConditionMap}
                icdLoading={pl1Loading || pl2Loading}
                departments={departments}
                options={doiTuongAuditOptions}
                onOptionsChange={handleDoiTuongAuditOptionsChange}
                isRuleActive={isDoiTuongPl5RuleActive}
                onSelectRecord={(rec) => {
                    setSelectedRecord(rec as ExtendedHosoRecord);
                    setActiveTab('XML1');
                }}
            />
        </div>
    );
}
