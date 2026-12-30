'use client';

import React, { useEffect, useMemo, useState } from 'react';
import {
    Alert,
    Badge,
    Button,
    Card,
    Checkbox,
    Col,
    Collapse,
    DatePicker,
    Divider,
    Input,
    InputNumber,
    Modal,
    Row,
    Select,
    Space,
    Statistic,
    Table,
    Tabs,
    Tag,
    Tooltip,
    Typography,
} from 'antd';
import type { ColumnsType } from 'antd/es/table';
import {
    AuditOutlined,
    BookOutlined,
    CheckCircleOutlined,
    DeleteOutlined,
    ExclamationCircleOutlined,
    EyeOutlined,
    FileExcelOutlined,
    IdcardOutlined,
    PlusOutlined,
    ReloadOutlined,
    SearchOutlined,
    SettingOutlined,
} from '@ant-design/icons';
import ExcelJS from 'exceljs';
import { saveAs } from 'file-saver';
import dayjs from 'dayjs';
import DeepAuditSaveButton from './DeepAuditSaveButton';
import {
    NgayRaRange,
    filterRecordsByNgayRaRange,
    isDoiTuongPl5Savable,
    mapDoiTuongPl5ItemsToXmlErrors,
    extractXmlDateKey,
    buildNgayRaFilterOptions,
} from './deepAuditUtils';

import { ExtendedHosoRecord } from '@/lib/xml';
import {
    auditDoiTuongKcbBatch,
    BaseSalaryScheduleItem,
    DEFAULT_BASE_SALARY_SCHEDULES,
    DEFAULT_DOITUONG_KCB_AUDIT_OPTIONS,
    DOITUONG_KCB_ERROR_META,
    DoiTuongKcbAuditOptions,
    DoiTuongKcbCodeSummary,
    DoiTuongKcbDepartmentSummary,
    DoiTuongKcbErrorType,
    DoiTuongKcbRecordAudit,
    HOSPITAL_PROFILE_OPTIONS,
    HospitalLevelProfile,
    normalizeSalaryEffectiveDate,
    PL5_DOITUONG_CATALOG,
    resolveBaseSalaryForDate,
} from './doiTuongKcbCalculator';

const { Text } = Typography;

export interface DoiTuongKcbAuditModalProps {
    isOpen: boolean;
    onClose: () => void;
    records: ExtendedHosoRecord[];
    pl2IcdMap: Record<string, string>;
    pl1IcdMap: Record<string, string>;
    pl2ConditionMap?: Record<string, string>;
    pl1ConditionMap?: Record<string, string>;
    icdLoading?: boolean;
    departments?: Record<string, string>;
    options: DoiTuongKcbAuditOptions;
    onOptionsChange: (nextOptions: DoiTuongKcbAuditOptions) => void;
    onSelectRecord?: (record: ExtendedHosoRecord) => void;
    isRuleActive?: boolean;
}

const ERROR_TYPE_LIST: DoiTuongKcbErrorType[] = [
    'MISSING_GIAY_CHUYEN_TUYEN_13',
    'MISSING_GIAY_HEN_15',
    'INPATIENT_WITH_OUTPATIENT_CODE',
    'OUTPATIENT_WITH_INPATIENT_CODE',
    'HAS_PL2_MUST_USE_116',
    '116_NOT_IN_PL2',
    'PL2_CONDITION_NOT_MET',
    'PL2_CONDITION_NEED_VERIFY',
    '116_INPATIENT_PRIORITY_115',
    'HAS_PL1_MUST_USE_117',
    '117_NOT_IN_PL1',
    'PL1_CONDITION_NOT_MET',
    'PL1_CONDITION_NEED_VERIFY',
    '11_MISMATCH_DKBD',
    'SHOULD_BE_11_PRIORITY',
    'WRONG_HOSPITAL_LEVEL',
    '17_NOT_NEWBORN',
    '07_DRUG_ONLY_MISMATCH',
    'WRONG_BENEFIT_RATE',
    'MISSING_OR_INVALID_CODE',
];

export default function DoiTuongKcbAuditModal({
    isOpen,
    onClose,
    records,
    pl2IcdMap,
    pl1IcdMap,
    pl2ConditionMap = {},
    pl1ConditionMap = {},
    icdLoading = false,
    departments = {},
    options,
    onOptionsChange,
    onSelectRecord,
    isRuleActive = true,
}: DoiTuongKcbAuditModalProps) {
    const [activeTab, setActiveTab] = useState<string>('detail');
    const [filterErrorType, setFilterErrorType] = useState<string>('ALL');
    const [filterCode, setFilterCode] = useState<string>('ALL');
    const [filterDept, setFilterDept] = useState<string>('ALL');
    const [ngayRaRange, setNgayRaRange] = useState<NgayRaRange>(null);
    const [filterNgayRa, setFilterNgayRa] = useState<string>('ALL');
    const [selectedRowKeys, setSelectedRowKeys] = useState<React.Key[]>([]);
    const [showErrorsOnly, setShowErrorsOnly] = useState<boolean>(true);
    const [includeWarningsInFilter, setIncludeWarningsInFilter] = useState<boolean>(true);
    const [searchText, setSearchText] = useState<string>('');
    const [pl2SearchText, setPl2SearchText] = useState<string>('');
    const [pl2OnlyWithCond, setPl2OnlyWithCond] = useState<boolean>(false);
    const [exporting, setExporting] = useState<boolean>(false);

    const dateFilteredRecords = useMemo(
        () => filterRecordsByNgayRaRange(records, ngayRaRange),
        [records, ngayRaRange]
    );

    const batch = useMemo(() => {
        if (!isOpen || dateFilteredRecords.length === 0) {
            return auditDoiTuongKcbBatch([], pl2IcdMap, pl1IcdMap, options, departments, pl2ConditionMap, pl1ConditionMap);
        }
        return auditDoiTuongKcbBatch(dateFilteredRecords, pl2IcdMap, pl1IcdMap, options, departments, pl2ConditionMap, pl1ConditionMap);
    }, [isOpen, dateFilteredRecords, pl2IcdMap, pl1IcdMap, pl2ConditionMap, pl1ConditionMap, options, departments]);

    const pl2Count = useMemo(() => Object.keys(pl2IcdMap || {}).length, [pl2IcdMap]);
    const currentProfileMeta = useMemo(
        () => HOSPITAL_PROFILE_OPTIONS.find(p => p.value === options.hospitalProfile) || HOSPITAL_PROFILE_OPTIONS[0],
        [options.hospitalProfile]
    );

    const paperMissingCount =
        (batch.byErrorType.MISSING_GIAY_CHUYEN_TUYEN_13 || 0) +
        (batch.byErrorType.MISSING_GIAY_HEN_15 || 0);
    const scopeMismatchCount =
        (batch.byErrorType.INPATIENT_WITH_OUTPATIENT_CODE || 0) +
        (batch.byErrorType.OUTPATIENT_WITH_INPATIENT_CODE || 0);
    const pl2MismatchCount =
        (batch.byErrorType.HAS_PL2_MUST_USE_116 || 0) +
        (batch.byErrorType['116_NOT_IN_PL2'] || 0) +
        (batch.byErrorType.PL2_CONDITION_NOT_MET || 0);
    const condVerifyCount =
        (batch.byErrorType.PL2_CONDITION_NEED_VERIFY || 0) +
        (batch.byErrorType.PL1_CONDITION_NEED_VERIFY || 0);
    const dkbdPriorityCount =
        (batch.byErrorType['11_MISMATCH_DKBD'] || 0) +
        (batch.byErrorType.SHOULD_BE_11_PRIORITY || 0);
    const levelOrRateCount =
        (batch.byErrorType.WRONG_HOSPITAL_LEVEL || 0) +
        (batch.byErrorType.WRONG_BENEFIT_RATE || 0) +
        (batch.byErrorType['17_NOT_NEWBORN'] || 0) +
        (batch.byErrorType['07_DRUG_ONLY_MISMATCH'] || 0) +
        (batch.byErrorType.MISSING_OR_INVALID_CODE || 0);

    const filteredRecords = useMemo(() => {
        return batch.records.filter(r => {
            if (filterErrorType === 'GROUP_COND_VERIFY') {
                if (
                    !r.errorTypes.includes('PL2_CONDITION_NEED_VERIFY') &&
                    !r.errorTypes.includes('PL1_CONDITION_NEED_VERIFY')
                ) {
                    return false;
                }
            } else if (showErrorsOnly) {
                const matchesDisplay = includeWarningsInFilter ? (r.isError || r.hasConditionWarning) : r.isError;
                if (!matchesDisplay) return false;
            }

            if (filterErrorType === 'GROUP_PAPER') {
                if (!r.errorTypes.includes('MISSING_GIAY_CHUYEN_TUYEN_13') && !r.errorTypes.includes('MISSING_GIAY_HEN_15')) {
                    return false;
                }
            } else if (filterErrorType === 'GROUP_SCOPE') {
                if (!r.errorTypes.includes('INPATIENT_WITH_OUTPATIENT_CODE') && !r.errorTypes.includes('OUTPATIENT_WITH_INPATIENT_CODE')) {
                    return false;
                }
            } else if (filterErrorType === 'GROUP_PL2') {
                if (
                    !r.errorTypes.includes('HAS_PL2_MUST_USE_116') &&
                    !r.errorTypes.includes('116_NOT_IN_PL2') &&
                    !r.errorTypes.includes('PL2_CONDITION_NOT_MET')
                ) {
                    return false;
                }
            } else if (filterErrorType === 'GROUP_DKBD') {
                if (!r.errorTypes.includes('11_MISMATCH_DKBD') && !r.errorTypes.includes('SHOULD_BE_11_PRIORITY')) {
                    return false;
                }
            } else if (filterErrorType === 'GROUP_LEVEL_RATE') {
                if (
                    !r.errorTypes.includes('WRONG_HOSPITAL_LEVEL') &&
                    !r.errorTypes.includes('WRONG_BENEFIT_RATE') &&
                    !r.errorTypes.includes('17_NOT_NEWBORN') &&
                    !r.errorTypes.includes('07_DRUG_ONLY_MISMATCH') &&
                    !r.errorTypes.includes('MISSING_OR_INVALID_CODE')
                ) {
                    return false;
                }
            } else if (filterErrorType !== 'ALL' && filterErrorType !== 'GROUP_COND_VERIFY') {
                if (!r.errorTypes.includes(filterErrorType as DoiTuongKcbErrorType)) return false;
            }

            if (filterCode !== 'ALL') {
                const codeVal = r.maDoiTuongKcb || '(Trống)';
                if (codeVal !== filterCode) return false;
            }
            if (filterDept !== 'ALL' && r.maKhoa !== filterDept) return false;
            if (filterNgayRa !== 'ALL' && extractXmlDateKey(r.ngayRaStr) !== filterNgayRa) return false;

            if (searchText.trim()) {
                const q = searchText.trim().toLowerCase();
                const hit =
                    r.maLk.toLowerCase().includes(q) ||
                    r.maBn.toLowerCase().includes(q) ||
                    r.hoTen.toLowerCase().includes(q) ||
                    r.maDoiTuongKcb.toLowerCase().includes(q) ||
                    r.giayChuyenTuyen.toLowerCase().includes(q) ||
                    r.maBenhChinh.toLowerCase().includes(q) ||
                    r.maDkbd.toLowerCase().includes(q) ||
                    r.summaryReason.toLowerCase().includes(q);
                if (!hit) return false;
            }
            return true;
        });
    }, [batch.records, showErrorsOnly, includeWarningsInFilter, filterErrorType, filterCode, filterDept, filterNgayRa, searchText]);

    const defaultSavableRecords = useMemo(
        () => filteredRecords.filter(isDoiTuongPl5Savable),
        [filteredRecords]
    );

    const filteredKeyMap = useMemo(() => {
        const map = new Map<string, DoiTuongKcbRecordAudit>();
        filteredRecords.forEach(item => map.set(item.maLk, item));
        return map;
    }, [filteredRecords]);

    const activeSelectedKeys = useMemo(
        () => selectedRowKeys.filter(k => filteredKeyMap.has(String(k))),
        [selectedRowKeys, filteredKeyMap]
    );

    useEffect(() => {
        setSelectedRowKeys([]);
        setFilterNgayRa('ALL');
    }, [ngayRaRange, isOpen]);

    const ngayRaOptions = useMemo(
        () => buildNgayRaFilterOptions(
            batch.records.filter(r => (includeWarningsInFilter ? isDoiTuongPl5Savable(r) : r.isError)),
            r => r.ngayRaStr,
            'HS'
        ),
        [batch.records, includeWarningsInFilter]
    );

    const buildSavePayloads = () => {
        const targets = activeSelectedKeys.length > 0
            ? activeSelectedKeys.map(k => filteredKeyMap.get(String(k))).filter((x): x is DoiTuongKcbRecordAudit => Boolean(x))
            : defaultSavableRecords;
        return mapDoiTuongPl5ItemsToXmlErrors(targets, departments);
    };

    const deptOptions = useMemo(
        () =>
            batch.departmentSummaries.map(d => ({
                value: d.maKhoa,
                label: `${d.maKhoa} - ${d.tenKhoa} (${d.errorRecords}/${d.totalRecords} lỗi)`,
            })),
        [batch.departmentSummaries]
    );

    const codeFilterOptions = useMemo(
        () =>
            batch.codeSummaries.map(c => ({
                value: c.code,
                label: `${c.code} (${c.errorRecords}/${c.totalRecords} HS)`,
            })),
        [batch.codeSummaries]
    );

    const pl2CatalogList = useMemo(() => {
        const seenNorm = new Set<string>();
        const entries: Array<{ code: string; name: string; condition: string }> = [];
        for (const [code, name] of Object.entries(pl2IcdMap || {})) {
            const norm = code.replace(/[†*]/g, '').trim().toUpperCase();
            if (seenNorm.has(norm) && code === norm) continue;
            seenNorm.add(norm);
            const condition = pl2ConditionMap[code] || pl2ConditionMap[norm] || '';
            if (pl2OnlyWithCond && !condition) continue;
            entries.push({ code, name, condition });
        }
        if (!pl2SearchText.trim()) return entries.slice(0, 200);
        const q = pl2SearchText.trim().toLowerCase();
        return entries
            .filter(
                item =>
                    item.code.toLowerCase().includes(q) ||
                    item.name.toLowerCase().includes(q) ||
                    item.condition.toLowerCase().includes(q)
            )
            .slice(0, 200);
    }, [pl2IcdMap, pl2ConditionMap, pl2SearchText, pl2OnlyWithCond]);

    const updateOption = <K extends keyof DoiTuongKcbAuditOptions>(key: K, val: DoiTuongKcbAuditOptions[K]) => {
        onOptionsChange({ ...options, [key]: val });
    };

    const handleResetOptions = () => {
        onOptionsChange({
            ...DEFAULT_DOITUONG_KCB_AUDIT_OPTIONS,
            baseSalarySchedules: DEFAULT_BASE_SALARY_SCHEDULES.map(s => ({ ...s })),
        });
    };

    const salarySchedules: BaseSalaryScheduleItem[] = useMemo(() => {
        const list = Array.isArray(options.baseSalarySchedules) && options.baseSalarySchedules.length > 0
            ? options.baseSalarySchedules
            : DEFAULT_BASE_SALARY_SCHEDULES;
        return list;
    }, [options.baseSalarySchedules]);

    const latestSalaryInfo = useMemo(
        () => resolveBaseSalaryForDate(undefined, salarySchedules),
        [salarySchedules]
    );

    const handleUpdateSchedule = (id: string, patch: Partial<BaseSalaryScheduleItem>) => {
        const next = salarySchedules.map(item => (item.id === id ? { ...item, ...patch } : item));
        updateOption('baseSalarySchedules', next);
    };

    const handleAddSchedule = () => {
        const next: BaseSalaryScheduleItem[] = [
            {
                id: `lcb_${Date.now()}`,
                effectiveFrom: dayjs().format('YYYYMMDD'),
                amount: 2520000,
                note: 'Mốc lương cơ bản mới',
            },
            ...salarySchedules,
        ];
        updateOption('baseSalarySchedules', next);
    };

    const handleDeleteSchedule = (id: string) => {
        if (salarySchedules.length <= 1) return;
        updateOption(
            'baseSalarySchedules',
            salarySchedules.filter(item => item.id !== id)
        );
    };

    const handleResetSchedules = () => {
        updateOption(
            'baseSalarySchedules',
            DEFAULT_BASE_SALARY_SCHEDULES.map(s => ({ ...s }))
        );
    };

    const handleExportExcel = async () => {
        if (batch.totalRecords === 0) return;
        try {
            setExporting(true);
            const wb = new ExcelJS.Workbook();
            wb.creator = 'HTQLBV - XML Checker (PL5)';
            wb.created = new Date();

            const styleHeader = (row: ExcelJS.Row, bgArgb: string) => {
                row.font = { bold: true, color: { argb: 'FFFFFFFF' }, size: 11 };
                row.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: bgArgb } };
                row.alignment = { vertical: 'middle', horizontal: 'center', wrapText: true };
                row.height = 28;
            };

            const applyRowBorders = (row: ExcelJS.Row) => {
                row.eachCell({ includeEmpty: true }, cell => {
                    cell.border = {
                        top: { style: 'thin', color: { argb: 'FFE2E8F0' } },
                        bottom: { style: 'thin', color: { argb: 'FFE2E8F0' } },
                        left: { style: 'thin', color: { argb: 'FFE2E8F0' } },
                        right: { style: 'thin', color: { argb: 'FFE2E8F0' } },
                    };
                });
            };

            // Sheet 1: Chi tiết lỗi & cảnh báo đối chiếu điều kiện
            const flaggedRecords = batch.records.filter(r => r.isError || r.hasConditionWarning);
            const detailSource = flaggedRecords.length > 0 ? flaggedRecords : batch.records;
            const wsDetail = wb.addWorksheet('Chi tiết lỗi Mã ĐT');
            wsDetail.columns = [
                { header: 'STT', key: 'stt', width: 7 },
                { header: 'Mức độ', key: 'severityLabel', width: 18 },
                { header: 'Mã LK', key: 'maLk', width: 15 },
                { header: 'Mã BN', key: 'maBn', width: 14 },
                { header: 'Họ và tên', key: 'hoTen', width: 24 },
                { header: 'Khoa', key: 'tenKhoa', width: 24 },
                { header: 'Loại KCB', key: 'maLoaiKcb', width: 18 },
                { header: 'Mã ĐKBD / CSKCB', key: 'dkbdInfo', width: 18 },
                { header: 'GIAY_CHUYEN_TUYEN', key: 'giayChuyenTuyen', width: 20 },
                { header: 'Bệnh chính (XML1)', key: 'maBenhChinh', width: 15 },
                { header: 'Bệnh Phụ lục II TT01', key: 'pl2Info', width: 28 },
                { header: 'Tình trạng, điều kiện PL I/II', key: 'conditionInfo', width: 42 },
                { header: 'TYLE_TT_BH (XML2/3)', key: 'tyleTtBh', width: 18 },
                { header: 'TYLE_TT_DV (XML3)', key: 'tyleTtDv', width: 16 },
                { header: 'MUC_HUONG (Thực tế)', key: 'actualMucHuong', width: 18 },
                { header: 'MUC_HUONG (Chuẩn QĐ3276)', key: 'expectedMucHuong', width: 22 },
                { header: 'Tổng chi BH / 15% LCB', key: 'costVs15', width: 24 },
                { header: 'Mã ĐT đang kê', key: 'maDoiTuongKcb', width: 14 },
                { header: 'Đề xuất chuẩn PL5', key: 'suggestedCode', width: 16 },
                { header: 'Chi tiết lỗi & Căn cứ', key: 'summaryReason', width: 55 },
                { header: 'Tiền BHTT', key: 'totalBhtt', width: 15 },
            ];
            styleHeader(wsDetail.getRow(1), 'FF4338CA');

            detailSource.forEach((item, idx) => {
                const condParts = [
                    ...item.matchedPl2Diseases
                        .filter(d => d.conditionEval?.rawCondition)
                        .map(d => `[PL II - ${d.code}] ${d.conditionEval?.rawCondition}`),
                    ...item.matchedPl1Diseases
                        .filter(d => d.conditionEval?.rawCondition)
                        .map(d => `[PL I - ${d.code}] ${d.conditionEval?.rawCondition}`),
                ];
                const severityLabel = item.isError
                    ? 'Lỗi PL5'
                    : item.hasConditionWarning
                      ? 'Cần đối chiếu ĐK'
                      : 'Hợp lệ';
                const row = wsDetail.addRow({
                    stt: idx + 1,
                    severityLabel,
                    maLk: item.maLk,
                    maBn: item.maBn,
                    hoTen: item.hoTen,
                    tenKhoa: item.tenKhoa || item.maKhoa,
                    maLoaiKcb: item.maLoaiKcb ? `${item.maLoaiKcb} - ${item.tenLoaiKcb}` : '',
                    dkbdInfo: `${item.maDkbd || '--'} / ${item.maCskcb || '--'}`,
                    giayChuyenTuyen: item.giayChuyenTuyen || '(Trống)',
                    maBenhChinh: item.maBenhChinh || '',
                    pl2Info: item.matchedPl2Diseases.map(d => `${d.code} (${d.name})`).join('; '),
                    conditionInfo: condParts.join('\n') || '--',
                    tyleTtBh: item.tyleTtBhValues.join('; ') || '--',
                    tyleTtDv: item.tyleTtDvValues.join('; ') || '--',
                    actualMucHuong: item.actualMucHuongValues.join('; ') || '--',
                    expectedMucHuong: item.expectedMucHuongValues.map(v => `${v}%`).join('; ') || '--',
                    costVs15: `${item.totalTongChiBh.toLocaleString('vi-VN')}đ / 15%: ${item.appliedThreshold15.toLocaleString('vi-VN')}đ${item.isUnder15Percent ? ' (<15% LCB)' : ''}`,
                    maDoiTuongKcb: item.maDoiTuongKcb || '(Trống)',
                    suggestedCode: item.suggestedCode || '',
                    summaryReason: item.summaryReason || 'Hợp lệ',
                    totalBhtt: item.totalBhtt,
                });
                row.alignment = { vertical: 'middle', wrapText: true };
                row.getCell('totalBhtt').numFmt = '#,##0';
                if (item.isError) {
                    row.getCell('maDoiTuongKcb').fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFEE2E2' } };
                    row.getCell('maDoiTuongKcb').font = { bold: true, color: { argb: 'FFDC2626' } };
                    if (item.suggestedCode) {
                        row.getCell('suggestedCode').fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFD1FAE5' } };
                        row.getCell('suggestedCode').font = { bold: true, color: { argb: 'FF047857' } };
                    }
                } else if (item.hasConditionWarning) {
                    row.getCell('severityLabel').fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFEF3C7' } };
                    row.getCell('severityLabel').font = { bold: true, color: { argb: 'FFB45309' } };
                }
                applyRowBorders(row);
            });

            // Sheet 2: Thống kê theo Mã đối tượng
            const wsCode = wb.addWorksheet('Thống kê theo Mã ĐT');
            wsCode.columns = [
                { header: 'STT', key: 'stt', width: 7 },
                { header: 'Mã ĐT KCB', key: 'code', width: 14 },
                { header: 'Tên đối tượng (Phụ lục 5)', key: 'name', width: 42 },
                { header: 'Tổng hồ sơ', key: 'totalRecords', width: 14 },
                { header: 'Số hồ sơ lỗi', key: 'errorRecords', width: 14 },
                { header: 'Tổng T_BHTT', key: 'totalBhtt', width: 18 },
            ];
            styleHeader(wsCode.getRow(1), 'FF0284C7');
            batch.codeSummaries.forEach((c, idx) => {
                const row = wsCode.addRow({ stt: idx + 1, ...c });
                row.getCell('totalBhtt').numFmt = '#,##0';
                applyRowBorders(row);
            });

            // Sheet 3: Thống kê theo Khoa
            const wsDept = wb.addWorksheet('Thống kê theo Khoa');
            wsDept.columns = [
                { header: 'STT', key: 'stt', width: 7 },
                { header: 'Mã khoa', key: 'maKhoa', width: 14 },
                { header: 'Tên khoa phòng', key: 'tenKhoa', width: 28 },
                { header: 'Tổng HS', key: 'totalRecords', width: 12 },
                { header: 'Số HS lỗi', key: 'errorRecords', width: 12 },
                { header: 'Thiếu giấy 1.3/1.5', key: 'missingPaperCount', width: 18 },
                { header: 'Sai Ngoại/Nội trú', key: 'scopeMismatchCount', width: 18 },
                { header: 'Sai bệnh PL II', key: 'pl2MismatchCount', width: 16 },
                { header: 'Sai cấp / Tỷ lệ / Khác', key: 'rateOrOtherCount', width: 20 },
            ];
            styleHeader(wsDept.getRow(1), 'FF0D9488');
            batch.departmentSummaries.forEach((d, idx) => {
                const row = wsDept.addRow({ stt: idx + 1, ...d });
                applyRowBorders(row);
            });

            const buf = await wb.xlsx.writeBuffer();
            saveAs(
                new Blob([buf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }),
                `RaSoat_MaDoiTuong_PL5_${dayjs().format('YYYYMMDD_HHmmss')}.xlsx`
            );
        } finally {
            setExporting(false);
        }
    };

    const detailColumns: ColumnsType<DoiTuongKcbRecordAudit> = [
        {
            title: 'STT',
            width: 55,
            align: 'center',
            render: (_: unknown, __: DoiTuongKcbRecordAudit, idx: number) => (
                <span className="text-slate-500 text-xs font-medium">{idx + 1}</span>
            ),
        },
        {
            title: 'Mã LK / Bệnh nhân',
            key: 'patient',
            width: 195,
            render: (_: unknown, r: DoiTuongKcbRecordAudit) => (
                <div>
                    <Button
                        type="link"
                        size="small"
                        className="p-0 h-auto font-semibold text-blue-600"
                        icon={<EyeOutlined />}
                        onClick={() => {
                            if (onSelectRecord) {
                                onSelectRecord(r.rawRecord as ExtendedHosoRecord);
                                onClose();
                            }
                        }}
                    >
                        {r.maLk}
                    </Button>
                    <div className="text-xs text-slate-600">
                        BN: <span className="font-mono font-medium">{r.maBn}</span>
                    </div>
                    <div className="text-xs font-medium text-slate-800 truncate" title={r.hoTen}>
                        {r.hoTen}
                    </div>
                    <div className="text-[11px] text-slate-500 truncate" title={r.tenKhoa}>
                        {r.tenKhoa || r.maKhoa}
                    </div>
                </div>
            ),
        },
        {
            title: 'Loại KCB & ĐKKCB',
            key: 'kcbInfo',
            width: 175,
            render: (_: unknown, r: DoiTuongKcbRecordAudit) => (
                <div className="text-xs space-y-1">
                    <div>
                        <Tag color="geekblue" className="font-mono m-0 mr-1">{r.maLoaiKcb || '--'}</Tag>
                        <span className="text-slate-700">{r.tenLoaiKcb}</span>
                    </div>
                    <div className="text-[11px] text-slate-500 font-mono">
                        ĐKBD: <span className="text-slate-700">{r.maDkbd || '--'}</span>
                    </div>
                    <div className="text-[11px] text-slate-500 font-mono">
                        CSKCB: <span className="text-slate-700">{r.maCskcb || '--'}</span>
                    </div>
                </div>
            ),
        },
        {
            title: 'GIAY_CHUYEN_TUYEN',
            dataIndex: 'giayChuyenTuyen',
            key: 'giayChuyenTuyen',
            width: 155,
            align: 'center',
            render: (val: string, r: DoiTuongKcbRecordAudit) => {
                const needPaper = r.maDoiTuongKcb === '1.3' || r.maDoiTuongKcb === '1.5';
                if (!val) {
                    return needPaper ? (
                        <Tag color="error" className="m-0">Trống (Thiếu giấy)</Tag>
                    ) : (
                        <span className="text-slate-400 text-xs">--</span>
                    );
                }
                return (
                    <Tooltip title={`Mã nơi đi: ${r.maNoiDi || '--'}`}>
                        <Tag color="cyan" className="font-mono m-0 max-w-full truncate">
                            {val}
                        </Tag>
                    </Tooltip>
                );
            },
        },
        {
            title: 'Mã bệnh & Phụ lục I/II TT01',
            key: 'disease',
            width: 260,
            render: (_: unknown, r: DoiTuongKcbRecordAudit) => (
                <div className="text-xs space-y-1">
                    <div>
                        <span className="text-slate-400">Chính: </span>
                        <Tag color="blue" className="font-mono m-0">{r.maBenhChinh || '--'}</Tag>
                    </div>
                    {r.matchedPl2Diseases.length > 0 ? (
                        <div className="space-y-1">
                            {r.matchedPl2Diseases.map((d, idx) => {
                                const evalRes = d.conditionEval;
                                const condBadge = !evalRes || evalRes.status === 'UNCONDITIONAL' ? null : evalRes.status === 'AUTO_MET' ? (
                                    <Tag color="green" className="m-0 text-[10px] px-1 py-0 leading-tight">
                                        {evalRes.isImmediateBenefit && evalRes.clinicalChecksNeeded.length === 0
                                            ? 'Hưởng ngay'
                                            : 'Đạt ĐK (XML)'}
                                    </Tag>
                                ) : evalRes.status === 'AUTO_FAILED' ? (
                                    <Tag color="red" className="m-0 text-[10px] px-1 py-0 leading-tight">Không đạt ĐK</Tag>
                                ) : (
                                    <Tag color="orange" className="m-0 text-[10px] px-1 py-0 leading-tight">Cần đối chiếu ĐK</Tag>
                                );
                                return (
                                    <div key={`pl2_${d.code}_${idx}`} className="space-y-0.5">
                                        <div className="flex flex-wrap items-center gap-1">
                                            <Tag color="cyan" className="m-0 text-[11px] whitespace-normal h-auto py-0.5">
                                                PL II: {d.code}
                                            </Tag>
                                            {condBadge}
                                        </div>
                                        {evalRes?.rawCondition && evalRes.status !== 'AUTO_MET' && (
                                            <Tooltip title={evalRes.rawCondition}>
                                                <div className="text-[10px] text-amber-800 bg-amber-50 border border-amber-200 rounded px-1.5 py-0.5 line-clamp-2">
                                                    ĐK: {evalRes.rawCondition}
                                                </div>
                                            </Tooltip>
                                        )}
                                    </div>
                                );
                            })}
                        </div>
                    ) : (
                        <div className="text-[11px] text-slate-400">Không thuộc PL II TT01</div>
                    )}
                    {r.matchedPl1Diseases.length > 0 && (
                        <div className="flex flex-wrap items-center gap-1">
                            <Tag color="green" className="m-0 text-[10px] px-1 py-0">
                                PL I: {r.matchedPl1Diseases.map(d => d.code).join(', ')}
                            </Tag>
                        </div>
                    )}
                    {r.maBenhKtList.length > 0 && (
                        <div className="text-[11px] text-slate-500 truncate" title={r.maBenhKtList.join('; ')}>
                            Kèm: {r.maBenhKtList.join('; ')}
                        </div>
                    )}
                </div>
            ),
        },
        {
            title: 'Tỷ lệ & MUC_HUONG (XML2/3)',
            key: 'rateMucHuong',
            width: 225,
            render: (_: unknown, r: DoiTuongKcbRecordAudit) => {
                const hasRateErr = r.errorTypes.includes('WRONG_BENEFIT_RATE');
                const mhStr = r.actualMucHuongValues.join(', ') || '--';
                const expStr = r.expectedMucHuongValues.map(v => `${v}%`).join(', ') || '--';
                const bhStr = r.tyleTtBhValues.join(', ') || '--';
                const dvStr = r.tyleTtDvValues.join(', ') || '--';
                return (
                    <div className="text-[11px] space-y-0.5 leading-tight">
                        <div>
                            <span className="text-slate-400">MUC_HUONG: </span>
                            <Tag color={hasRateErr ? 'red' : 'green'} className="font-mono font-bold m-0 mr-1">
                                {mhStr}
                            </Tag>
                            <span className="text-slate-500">(Chuẩn: <b className="text-slate-700">{expStr}</b>)</span>
                        </div>
                        <div className="text-slate-500 font-mono">
                            TYLE_TT_BH: <span className="text-slate-700">{bhStr}</span>
                            {' | '}DV: <span className="text-slate-700">{dvStr}</span>
                        </div>
                        <div className="text-slate-500">
                            Chi BH: <span className="font-mono text-slate-700">{r.totalTongChiBh.toLocaleString('vi-VN')}đ</span>
                            {r.isUnder15Percent && (
                                <Tag color="blue" className="m-0 ml-1 text-[10px] px-1 py-0 leading-tight">
                                    &lt;15% LCB ({r.appliedThreshold15.toLocaleString('vi-VN')}đ)
                                </Tag>
                            )}
                        </div>
                    </div>
                );
            },
        },
        {
            title: 'Mã ĐT đang kê',
            key: 'currentCode',
            width: 130,
            align: 'center',
            render: (_: unknown, r: DoiTuongKcbRecordAudit) => (
                <div className="text-center">
                    <Tag
                        color={r.isError ? 'red' : r.hasConditionWarning ? 'orange' : 'success'}
                        className="font-mono font-bold text-sm px-2.5 py-0.5 m-0"
                    >
                        {r.maDoiTuongKcb || '(Trống)'}
                    </Tag>
                    {r.tenDoiTuongKcb && (
                        <div className="text-[11px] text-slate-500 mt-1 leading-tight">
                            {r.tenDoiTuongKcb}
                        </div>
                    )}
                </div>
            ),
        },
        {
            title: 'Đề xuất PL5',
            dataIndex: 'suggestedCode',
            key: 'suggestedCode',
            width: 115,
            align: 'center',
            render: (val: string, r: DoiTuongKcbRecordAudit) => {
                if (!r.isError && !r.hasConditionWarning) return <Tag color="success">Hợp lệ</Tag>;
                if (!r.isError && r.hasConditionWarning) {
                    return <Tag color="orange" className="m-0">Check ĐK ({val || r.maDoiTuongKcb})</Tag>;
                }
                return val ? (
                    <Tag color="green" className="font-mono font-bold text-sm px-2 py-0.5 m-0">
                        {val}
                    </Tag>
                ) : (
                    <span className="text-xs text-slate-400">--</span>
                );
            },
        },
        {
            title: 'Chi tiết lỗi & Căn cứ',
            key: 'violations',
            width: 360,
            render: (_: unknown, r: DoiTuongKcbRecordAudit) => {
                if (!r.isError && !r.hasConditionWarning) {
                    return <Text type="success" className="text-xs">Khớp quy định Phụ lục 5</Text>;
                }
                return (
                    <div className="space-y-1.5">
                        <div className="flex flex-wrap gap-1">
                            {r.violations.map((v, i) => (
                                <Tag key={`${v.type}_${i}`} color={DOITUONG_KCB_ERROR_META[v.type].tagColor} className="m-0 text-[11px]">
                                    {v.shortLabel}
                                </Tag>
                            ))}
                        </div>
                        {r.violations.map((v, i) => (
                            <div key={`msg_${i}`} className="text-xs text-slate-700 leading-snug">
                                • {v.message}
                            </div>
                        ))}
                    </div>
                );
            },
        },
    ];

    const codeColumns: ColumnsType<DoiTuongKcbCodeSummary> = [
        { title: 'Mã ĐT KCB', dataIndex: 'code', width: 110, align: 'center', render: v => <Tag color="blue" className="font-mono font-bold">{v}</Tag> },
        { title: 'Mô tả theo Phụ lục 5', dataIndex: 'name' },
        { title: 'Tổng hồ sơ', dataIndex: 'totalRecords', width: 110, align: 'right' },
        {
            title: 'Số HS vi phạm',
            dataIndex: 'errorRecords',
            width: 130,
            align: 'right',
            render: v => (v > 0 ? <Tag color="red" className="font-bold m-0">{v}</Tag> : <span className="text-slate-400">0</span>),
        },
        {
            title: 'Tổng T_BHTT',
            dataIndex: 'totalBhtt',
            width: 150,
            align: 'right',
            render: (v: number) => v.toLocaleString('vi-VN'),
        },
    ];

    const deptColumns: ColumnsType<DoiTuongKcbDepartmentSummary> = [
        { title: 'Mã khoa', dataIndex: 'maKhoa', width: 100, align: 'center' },
        { title: 'Tên khoa phòng', dataIndex: 'tenKhoa' },
        { title: 'Tổng HS', dataIndex: 'totalRecords', width: 95, align: 'right' },
        {
            title: 'HS Lỗi',
            dataIndex: 'errorRecords',
            width: 95,
            align: 'right',
            render: v => (v > 0 ? <Tag color="red" className="font-bold m-0">{v}</Tag> : 0),
        },
        { title: 'Thiếu giấy 1.3/1.5', dataIndex: 'missingPaperCount', width: 145, align: 'right' },
        { title: 'Sai Ngoại/Nội trú', dataIndex: 'scopeMismatchCount', width: 145, align: 'right' },
        { title: 'Sai bệnh PL II', dataIndex: 'pl2MismatchCount', width: 125, align: 'right' },
        { title: 'Sai cấp / Tỷ lệ / ĐKKCB', dataIndex: 'rateOrOtherCount', width: 170, align: 'right' },
    ];

    return (
        <Modal
            open={isOpen}
            onCancel={onClose}
            width={1360}
            style={{ top: 18 }}
            footer={
                <div className="flex items-center justify-between">
                    <span className="text-xs text-slate-500">
                        Phạm vi đối chiếu Phụ lục II TT01: <b>{options.includeMaBenhKtForPl2 || options.includeMaBenhYhctForPl2 ? 'Bệnh chính + kèm/YHCT' : 'Chỉ MA_BENH_CHINH'}</b> • Cấu hình BV: <b>{currentProfileMeta.shortLabel}</b>
                    </span>
                    <Button onClick={onClose}>Đóng</Button>
                </div>
            }
            title={
                <div className="flex flex-wrap items-center justify-between gap-3 pr-8 border-b pb-3">
                    <div className="flex items-center gap-2.5">
                        <div className="bg-indigo-600 text-white p-2 rounded-lg flex items-center justify-center">
                            <IdcardOutlined className="text-lg" />
                        </div>
                        <div>
                            <div className="text-base font-bold text-slate-800 flex items-center gap-2">
                                <span>Rà soát Mã đối tượng KCB (Phụ lục 5 - QĐ-BYT 2025)</span>
                                <Tag color={pl2Count > 0 ? 'cyan' : 'warning'} className="m-0 font-normal">
                                    {icdLoading ? 'Đang nạp PL II TT01...' : `${pl2Count.toLocaleString('vi-VN')} mã bệnh PL II TT01`}
                                </Tag>
                            </div>
                            <div className="text-xs text-slate-500 font-normal">
                                Kiểm tra 1.13/1.15/1.16 (Ngoại/Nội trú &amp; Phụ lục II), GIAY_CHUYEN_TUYEN (1.3/1.5), ĐKKCB (1.1), cấp BV &amp; tỷ lệ hưởng
                            </div>
                        </div>
                    </div>
                    <Space wrap>
                        <DeepAuditSaveButton
                            auditType="PL5_AUDIT"
                            selectedCount={activeSelectedKeys.length}
                            defaultCount={defaultSavableRecords.length}
                            buildPayloads={buildSavePayloads}
                            onSaved={() => setSelectedRowKeys([])}
                        />
                        <Button
                            type="primary"
                            icon={<FileExcelOutlined />}
                            onClick={handleExportExcel}
                            loading={exporting}
                            disabled={batch.totalRecords === 0}
                            style={{ backgroundColor: '#10b981', borderColor: '#10b981' }}
                        >
                            Xuất Excel Rà soát ({batch.totalErrorRecords + (batch.totalConditionWarningRecords > 0 && !options.countConditionWarningsAsError ? batch.totalConditionWarningRecords : 0)})
                        </Button>
                    </Space>
                </div>
            }
        >
            {!isRuleActive && (
                <Alert
                    type="warning"
                    showIcon
                    icon={<ExclamationCircleOutlined />}
                    className="mb-3"
                    message="Quy tắc Rà soát Mã đối tượng KCB (Phụ lục 5) đang TẮT trên trang /rules (Badge ngoài bảng XML sẽ không đếm; bạn vẫn có thể rà soát thủ công tại đây)."
                />
            )}

            {/* KPI Cards */}
            <Row gutter={[10, 10]} className="mb-3">
                <Col xs={12} sm={8} md={4}>
                    <Card
                        size="small"
                        hoverable
                        onClick={() => { setShowErrorsOnly(true); setFilterErrorType('ALL'); setActiveTab('detail'); }}
                        className={`cursor-pointer ${filterErrorType === 'ALL' ? 'border-red-500 bg-red-50' : 'border-slate-200'}`}
                    >
                        <Statistic
                            title={<span className="text-xs font-semibold text-red-700">Tổng HS Vi phạm</span>}
                            value={batch.totalErrorRecords}
                            suffix={<span className="text-xs text-slate-500 font-normal">/ {batch.totalRecords}</span>}
                            styles={{ content: { color: '#dc2626', fontWeight: 'bold', fontSize: 20 } }}
                        />
                    </Card>
                </Col>
                <Col xs={12} sm={8} md={4}>
                    <Card
                        size="small"
                        hoverable
                        onClick={() => { setShowErrorsOnly(true); setFilterErrorType('GROUP_PAPER'); setActiveTab('detail'); }}
                        className={`cursor-pointer ${filterErrorType === 'GROUP_PAPER' ? 'border-pink-500 bg-pink-50' : 'border-slate-200'}`}
                    >
                        <Statistic
                            title={<span className="text-xs font-semibold text-pink-700">1.3 / 1.5 Thiếu giấy</span>}
                            value={paperMissingCount}
                            styles={{ content: { color: paperMissingCount > 0 ? '#be185d' : '#64748b', fontWeight: 'bold', fontSize: 20 } }}
                        />
                    </Card>
                </Col>
                <Col xs={12} sm={8} md={4}>
                    <Card
                        size="small"
                        hoverable
                        onClick={() => { setShowErrorsOnly(true); setFilterErrorType('GROUP_SCOPE'); setActiveTab('detail'); }}
                        className={`cursor-pointer ${filterErrorType === 'GROUP_SCOPE' ? 'border-orange-500 bg-orange-50' : 'border-slate-200'}`}
                    >
                        <Statistic
                            title={<span className="text-xs font-semibold text-orange-700">1.13–1.18 Sai Ngoại/Nội</span>}
                            value={scopeMismatchCount}
                            styles={{ content: { color: scopeMismatchCount > 0 ? '#c2410c' : '#64748b', fontWeight: 'bold', fontSize: 20 } }}
                        />
                    </Card>
                </Col>
                <Col xs={12} sm={8} md={4}>
                    <Card
                        size="small"
                        hoverable
                        onClick={() => { setShowErrorsOnly(true); setFilterErrorType('GROUP_PL2'); setActiveTab('detail'); }}
                        className={`cursor-pointer ${filterErrorType === 'GROUP_PL2' ? 'border-amber-500 bg-amber-50' : 'border-slate-200'}`}
                    >
                        <Statistic
                            title={<span className="text-xs font-semibold text-amber-700">Sai bệnh Phụ lục II</span>}
                            value={pl2MismatchCount}
                            styles={{ content: { color: pl2MismatchCount > 0 ? '#b45309' : '#64748b', fontWeight: 'bold', fontSize: 20 } }}
                        />
                    </Card>
                </Col>
                <Col xs={12} sm={8} md={4}>
                    <Card
                        size="small"
                        hoverable
                        onClick={() => { setShowErrorsOnly(true); setFilterErrorType('GROUP_DKBD'); setActiveTab('detail'); }}
                        className={`cursor-pointer ${filterErrorType === 'GROUP_DKBD' ? 'border-indigo-500 bg-indigo-50' : 'border-slate-200'}`}
                    >
                        <Statistic
                            title={<span className="text-xs font-semibold text-indigo-700">1.1 Sai ĐKKCB / Ưu tiên</span>}
                            value={dkbdPriorityCount}
                            styles={{ content: { color: dkbdPriorityCount > 0 ? '#4338ca' : '#64748b', fontWeight: 'bold', fontSize: 20 } }}
                        />
                    </Card>
                </Col>
                <Col xs={12} sm={8} md={4}>
                    <Card
                        size="small"
                        hoverable
                        onClick={() => { setShowErrorsOnly(true); setFilterErrorType('GROUP_LEVEL_RATE'); setActiveTab('detail'); }}
                        className={`cursor-pointer ${filterErrorType === 'GROUP_LEVEL_RATE' ? 'border-blue-500 bg-blue-50' : 'border-slate-200'}`}
                    >
                        <Statistic
                            title={<span className="text-xs font-semibold text-slate-700">Sai cấp BV / Tỷ lệ / Khác</span>}
                            value={levelOrRateCount}
                            styles={{ content: { color: levelOrRateCount > 0 ? '#1d4ed8' : '#64748b', fontWeight: 'bold', fontSize: 20 } }}
                        />
                    </Card>
                </Col>
            </Row>

            {batch.totalConditionWarningRecords > 0 && (
                <Alert
                    type="info"
                    showIcon
                    className="mb-3"
                    title={
                        <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                            <span>
                                Phát hiện <b>{batch.totalConditionWarningRecords}</b> hồ sơ có mã bệnh Phụ lục I/II kèm{' '}
                                <b>&quot;Tình trạng, điều kiện&quot;</b> lâm sàng cần đối chiếu bệnh án (chưa tự khẳng định sai từ XML).
                            </span>
                            <Button
                                size="small"
                                type="primary"
                                ghost
                                onClick={() => {
                                    setFilterErrorType('GROUP_COND_VERIFY');
                                    setShowErrorsOnly(true);
                                    setIncludeWarningsInFilter(true);
                                    setActiveTab('detail');
                                }}
                            >
                                Lọc xem {batch.totalConditionWarningRecords} HS cần đối chiếu ĐK
                            </Button>
                        </div>
                    }
                />
            )}
            <Collapse
                size="small"
                className="mb-3 bg-slate-50 border-slate-200"
                items={[
                    {
                        key: 'config',
                        label: (
                            <div className="flex flex-wrap items-center gap-2 text-xs font-semibold text-slate-700">
                                <SettingOutlined className="text-indigo-600" />
                                <span>Cấu hình Cấp Bệnh viện &amp; Tùy chọn kiểm tra Phụ lục 5</span>
                                <Tag color="blue" className="m-0 font-normal">{currentProfileMeta.shortLabel}</Tag>
                                <Tag color="cyan" className="m-0 font-normal">
                                    PL II: {options.includeMaBenhKtForPl2 || options.includeMaBenhYhctForPl2 ? 'Bệnh chính + kèm/YHCT' : 'Chỉ MA_BENH_CHINH'}
                                </Tag>
                                <Tag color="green" className="m-0 font-normal">
                                    LCB mới nhất: {latestSalaryInfo.amount.toLocaleString('vi-VN')}đ (15%: {latestSalaryInfo.threshold15.toLocaleString('vi-VN')}đ)
                                </Tag>
                            </div>
                        ),
                        children: (
                            <div className="space-y-3 text-xs">
                                <Row gutter={[16, 12]}>
                                    <Col xs={24} md={12}>
                                        <div className="bg-white p-3 rounded border border-slate-200 space-y-2">
                                            <div className="font-bold text-slate-700">1. Cấp chuyên môn kỹ thuật của Bệnh viện</div>
                                            <Select
                                                value={options.hospitalProfile}
                                                onChange={(val: HospitalLevelProfile) => updateOption('hospitalProfile', val)}
                                                className="w-full"
                                                options={HOSPITAL_PROFILE_OPTIONS.map(p => ({ value: p.value, label: p.label }))}
                                            />
                                            <div className="text-[11px] text-slate-500">{currentProfileMeta.description}</div>
                                            <Space wrap className="pt-1">
                                                <Checkbox
                                                    checked={options.checkHospitalLevel}
                                                    onChange={e => updateOption('checkHospitalLevel', e.target.checked)}
                                                >
                                                    Cảnh báo mã khác Cấp BV đang chọn
                                                </Checkbox>
                                                <Checkbox
                                                    checked={options.allowCode33ForBasic}
                                                    onChange={e => updateOption('allowCode33ForBasic', e.target.checked)}
                                                >
                                                    Cho phép mã 3.3 (tuyến huyện cũ)
                                                </Checkbox>
                                            </Space>
                                        </div>
                                    </Col>
                                    <Col xs={24} md={12}>
                                        <div className="bg-white p-3 rounded border border-slate-200 space-y-2">
                                            <div className="flex items-center justify-between">
                                                <span className="font-bold text-slate-700">2. Phạm vi bệnh Phụ lục II &amp; Chứng từ</span>
                                                <Button size="small" icon={<ReloadOutlined />} onClick={handleResetOptions}>
                                                    Khôi phục mặc định
                                                </Button>
                                            </div>
                                            <Space wrap>
                                                <Checkbox
                                                    checked={options.checkPl2Diseases}
                                                    onChange={e => updateOption('checkPl2Diseases', e.target.checked)}
                                                >
                                                    Đối chiếu bệnh Phụ lục II (1.13 / 1.14 / 1.16)
                                                </Checkbox>
                                                <Checkbox
                                                    checked={options.checkAppendixConditions}
                                                    onChange={e => updateOption('checkAppendixConditions', e.target.checked)}
                                                >
                                                    Đối soát Tình trạng, điều kiện PL I &amp; II (TT01/2025)
                                                </Checkbox>
                                                <Checkbox
                                                    checked={options.countConditionWarningsAsError}
                                                    onChange={e => updateOption('countConditionWarningsAsError', e.target.checked)}
                                                >
                                                    Gộp cảnh báo &quot;Cần đối chiếu ĐK&quot; vào Tổng HS lỗi
                                                </Checkbox>
                                                <Checkbox
                                                    checked={options.includeMaBenhKtForPl2}
                                                    onChange={e => updateOption('includeMaBenhKtForPl2', e.target.checked)}
                                                >
                                                    Quét thêm MA_BENH_KT
                                                </Checkbox>
                                                <Checkbox
                                                    checked={options.includeMaBenhYhctForPl2}
                                                    onChange={e => updateOption('includeMaBenhYhctForPl2', e.target.checked)}
                                                >
                                                    Quét thêm MA_BENH_YHCT
                                                </Checkbox>
                                                <Checkbox
                                                    checked={options.warn116Priority115ForInpatient}
                                                    onChange={e => updateOption('warn116Priority115ForInpatient', e.target.checked)}
                                                >
                                                    Cảnh báo Nội trú PL II gắn 1.16 (ưu tiên 1.15)
                                                </Checkbox>
                                            </Space>
                                            <Divider className="my-1.5" />
                                            <Space wrap>
                                                <Checkbox
                                                    checked={options.checkGiayChuyenTuyen13}
                                                    onChange={e => updateOption('checkGiayChuyenTuyen13', e.target.checked)}
                                                >
                                                    1.3 bắt buộc GIAY_CHUYEN_TUYEN
                                                </Checkbox>
                                                <Checkbox
                                                    checked={options.checkGiayHen15}
                                                    onChange={e => updateOption('checkGiayHen15', e.target.checked)}
                                                >
                                                    1.5 bắt buộc GIAY_CHUYEN_TUYEN
                                                </Checkbox>
                                                <Checkbox
                                                    checked={options.checkInOutpatientScope}
                                                    onChange={e => updateOption('checkInOutpatientScope', e.target.checked)}
                                                >
                                                    Kiểm tra Ngoại/Nội trú (1.13, 1.15...)
                                                </Checkbox>
                                                <Checkbox
                                                    checked={options.checkDkbd11}
                                                    onChange={e => updateOption('checkDkbd11', e.target.checked)}
                                                >
                                                    Kiểm tra 1.1 ĐKKCB ban đầu
                                                </Checkbox>
                                                <Checkbox
                                                    checked={options.checkBenefitRate}
                                                    onChange={e => updateOption('checkBenefitRate', e.target.checked)}
                                                >
                                                    Kiểm tra MUC_HUONG (QĐ 3276)
                                                </Checkbox>
                                                <Checkbox
                                                    checked={options.checkDrugDelivery07}
                                                    onChange={e => updateOption('checkDrugDelivery07', e.target.checked)}
                                                >
                                                    Kiểm tra 7.x lĩnh thuốc
                                                </Checkbox>
                                                <span className="inline-flex items-center gap-1">
                                                    <Checkbox
                                                        checked={options.checkNewborn17}
                                                        onChange={e => updateOption('checkNewborn17', e.target.checked)}
                                                    >
                                                        1.7 sơ sinh ≤
                                                    </Checkbox>
                                                    <InputNumber
                                                        size="small"
                                                        min={1}
                                                        max={60}
                                                        value={options.newbornMaxDays}
                                                        onChange={v => updateOption('newbornMaxDays', Number(v) || 28)}
                                                        style={{ width: 58 }}
                                                    />
                                                    <span>ngày</span>
                                                </span>
                                            </Space>
                                        </div>
                                    </Col>
                                </Row>

                                <div className="bg-white p-3 rounded border border-slate-200 space-y-2">
                                    <div className="flex flex-wrap items-center justify-between gap-2">
                                        <div>
                                            <span className="font-bold text-slate-700">
                                                3. Khai báo Mức lương cơ bản theo ngày hiệu lực (tự động áp dụng theo NGAY_VAO khám bệnh)
                                            </span>
                                            <div className="text-[11px] text-slate-500">
                                                Hệ thống so sánh NGAY_VAO của hồ sơ với các mốc ngày bên dưới để chọn mức lương cơ bản &amp; ngưỡng 15% tương ứng.
                                            </div>
                                        </div>
                                        <Space size="small">
                                            <Button size="small" type="dashed" icon={<PlusOutlined />} onClick={handleAddSchedule}>
                                                Thêm mốc lương CB
                                            </Button>
                                            <Button size="small" icon={<ReloadOutlined />} onClick={handleResetSchedules}>
                                                Mặc định (2.520.000đ)
                                            </Button>
                                        </Space>
                                    </div>
                                    <div className="space-y-1.5">
                                        {salarySchedules.map(item => {
                                            const normDate = normalizeSalaryEffectiveDate(item.effectiveFrom);
                                            const threshold15 = Math.round((Number(item.amount) || 0) * 0.15);
                                            return (
                                                <div key={item.id} className="flex flex-wrap items-center gap-2 bg-slate-50 p-2 rounded border border-slate-200">
                                                    <span className="text-slate-500">Áp dụng từ ngày:</span>
                                                    <DatePicker
                                                        size="small"
                                                        format="DD/MM/YYYY"
                                                        allowClear={false}
                                                        value={normDate ? dayjs(normDate, 'YYYYMMDD') : undefined}
                                                        onChange={d => {
                                                            if (d) handleUpdateSchedule(item.id, { effectiveFrom: d.format('YYYYMMDD') });
                                                        }}
                                                        style={{ width: 130 }}
                                                    />
                                                    <span className="text-slate-500">Mức lương CB:</span>
                                                    <InputNumber
                                                        size="small"
                                                        min={100000}
                                                        step={10000}
                                                        value={item.amount}
                                                        onChange={v => handleUpdateSchedule(item.id, { amount: Number(v) || 0 })}
                                                        formatter={val => `${val ?? ''}`.replace(/\B(?=(\d{3})+(?!\d))/g, ',')}
                                                        parser={val => Number((val || '').replace(/,/g, ''))}
                                                        style={{ width: 145 }}
                                                        addonAfter="đ"
                                                    />
                                                    <Tag color="blue" className="m-0 font-mono">
                                                        15% = {threshold15.toLocaleString('vi-VN')} đ
                                                    </Tag>
                                                    <Input
                                                        size="small"
                                                        placeholder="Ghi chú..."
                                                        value={item.note || ''}
                                                        onChange={e => handleUpdateSchedule(item.id, { note: e.target.value })}
                                                        style={{ flex: 1, minWidth: 160 }}
                                                    />
                                                    <Button
                                                        size="small"
                                                        danger
                                                        icon={<DeleteOutlined />}
                                                        disabled={salarySchedules.length <= 1}
                                                        onClick={() => handleDeleteSchedule(item.id)}
                                                    />
                                                </div>
                                            );
                                        })}
                                    </div>
                                </div>
                            </div>
                        ),
                    },
                ]}
            />

            <Tabs
                type="card"
                activeKey={activeTab}
                onChange={setActiveTab}
                items={[
                    {
                        key: 'detail',
                        label: (
                            <span>
                                <AuditOutlined className="mr-1" />
                                Chi tiết rà soát <Badge count={filteredRecords.length} overflowCount={9999} className="ml-1" />
                            </span>
                        ),
                        children: (
                            <div className="space-y-3">
                                <div className="flex flex-wrap items-center justify-between gap-2 bg-slate-50 p-2.5 rounded border border-slate-200">
                                    <Space wrap>
                                        <Select
                                            value={filterErrorType}
                                            onChange={setFilterErrorType}
                                            style={{ width: 250 }}
                                            options={[
                                                { value: 'ALL', label: `Tất cả loại lỗi (${batch.totalErrorRecords})` },
                                                { value: 'GROUP_PAPER', label: `Nhóm 1.3 / 1.5 Thiếu giấy (${paperMissingCount})` },
                                                { value: 'GROUP_SCOPE', label: `Nhóm Ngoại/Nội trú 1.13–1.18 (${scopeMismatchCount})` },
                                                { value: 'GROUP_PL2', label: `Nhóm bệnh Phụ lục II (${pl2MismatchCount})` },
                                                { value: 'GROUP_COND_VERIFY', label: `Cần đối chiếu ĐK PL I/II (${condVerifyCount})` },
                                                { value: 'GROUP_DKBD', label: `Nhóm 1.1 ĐKKCB / Ưu tiên (${dkbdPriorityCount})` },
                                                { value: 'GROUP_LEVEL_RATE', label: `Nhóm Sai cấp BV / Tỷ lệ / Khác (${levelOrRateCount})` },
                                                ...ERROR_TYPE_LIST.map(t => ({
                                                    value: t,
                                                    label: `${DOITUONG_KCB_ERROR_META[t].shortLabel} (${batch.byErrorType[t] || 0})`,
                                                })),
                                            ]}
                                        />
                                        <Select
                                            value={filterCode}
                                            onChange={setFilterCode}
                                            style={{ width: 175 }}
                                            options={[
                                                { value: 'ALL', label: 'Tất cả Mã ĐT KCB' },
                                                ...codeFilterOptions,
                                            ]}
                                        />
                                        <Select
                                            value={filterDept}
                                            onChange={setFilterDept}
                                            style={{ width: 225 }}
                                            showSearch
                                            optionFilterProp="label"
                                            options={[
                                                { value: 'ALL', label: 'Tất cả Khoa phòng' },
                                                ...deptOptions,
                                            ]}
                                        />
                                        <Input
                                            placeholder="Tìm Mã LK, BN, Tên, Mã bệnh, Giấy CT..."
                                            prefix={<SearchOutlined className="text-slate-400" />}
                                            value={searchText}
                                            onChange={e => setSearchText(e.target.value)}
                                            style={{ width: 250 }}
                                            allowClear
                                        />
                                        <DatePicker.RangePicker
                                            value={ngayRaRange}
                                            onChange={vals => setNgayRaRange(vals)}
                                            format="DD/MM/YYYY"
                                            placeholder={['Từ ngày ra', 'Đến ngày ra']}
                                            allowEmpty={[true, true]}
                                            style={{ width: 245 }}
                                        />
                                        <Select
                                            value={filterNgayRa}
                                            onChange={setFilterNgayRa}
                                            style={{ width: 235 }}
                                            showSearch
                                            optionFilterProp="label"
                                            options={[
                                                { value: 'ALL', label: `Tất cả Ngày ra viện (${ngayRaOptions.reduce((s, o) => s + o.count, 0)} HS)` },
                                                ...ngayRaOptions,
                                            ]}
                                        />
                                        <Checkbox checked={showErrorsOnly} onChange={e => setShowErrorsOnly(e.target.checked)}>
                                            Chỉ hiện HS lỗi / cảnh báo
                                        </Checkbox>
                                        {showErrorsOnly && (
                                            <Checkbox
                                                checked={includeWarningsInFilter}
                                                onChange={e => setIncludeWarningsInFilter(e.target.checked)}
                                            >
                                                Gồm cần đối chiếu ĐK ({batch.totalConditionWarningRecords})
                                            </Checkbox>
                                        )}
                                    </Space>
                                    <span className="text-xs text-slate-500">
                                        Hiển thị <b>{filteredRecords.length}</b> / {batch.totalRecords} HS
                                    </span>
                                </div>

                                <Table
                                    columns={detailColumns}
                                    dataSource={filteredRecords}
                                    rowKey={r => r.maLk}
                                    rowSelection={{
                                        selectedRowKeys: activeSelectedKeys,
                                        onChange: keys => setSelectedRowKeys(keys),
                                    }}
                                    size="small"
                                    bordered
                                    scroll={{ x: 1545, y: 420 }}
                                    pagination={{
                                        pageSize: 15,
                                        showSizeChanger: true,
                                        pageSizeOptions: ['15', '30', '50', '100'],
                                        showTotal: (total, range) => `${range[0]}-${range[1]} / ${total} hồ sơ`,
                                    }}
                                    locale={{
                                        emptyText: (
                                            <div className="py-8 text-center text-slate-400">
                                                <CheckCircleOutlined className="text-3xl text-emerald-500 mb-2" />
                                                <div>Không phát hiện hồ sơ sai Mã đối tượng KCB theo bộ lọc hiện tại.</div>
                                            </div>
                                        ),
                                    }}
                                />
                            </div>
                        ),
                    },
                    {
                        key: 'codeSummary',
                        label: `Thống kê theo Mã ĐT (${batch.codeSummaries.length})`,
                        children: (
                            <Table
                                columns={codeColumns}
                                dataSource={batch.codeSummaries}
                                rowKey={r => r.code}
                                size="small"
                                bordered
                                pagination={false}
                                scroll={{ y: 440 }}
                            />
                        ),
                    },
                    {
                        key: 'deptSummary',
                        label: `Thống kê theo Khoa (${batch.departmentSummaries.length})`,
                        children: (
                            <Table
                                columns={deptColumns}
                                dataSource={batch.departmentSummaries}
                                rowKey={r => r.maKhoa}
                                size="small"
                                bordered
                                pagination={false}
                                scroll={{ y: 440 }}
                            />
                        ),
                    },
                    {
                        key: 'catalog',
                        label: (
                            <span>
                                <BookOutlined className="mr-1" />
                                Tra cứu 26 mã PL5 &amp; Bệnh PL II ({pl2Count})
                            </span>
                        ),
                        children: (
                            <Row gutter={16}>
                                <Col xs={24} lg={14}>
                                    <div className="text-xs font-bold text-slate-700 mb-2">
                                        Bảng 26 Mã đối tượng đến KCB (Phụ lục 5 — Ưu tiên từ trên xuống)
                                    </div>
                                    <Table
                                        size="small"
                                        bordered
                                        pagination={false}
                                        scroll={{ y: 400 }}
                                        rowKey={r => r.code}
                                        dataSource={PL5_DOITUONG_CATALOG}
                                        columns={[
                                            { title: 'STT', dataIndex: 'stt', width: 52, align: 'center' },
                                            { title: 'Mã ĐT', dataIndex: 'code', width: 78, align: 'center', render: v => <Tag color="red" className="font-mono font-bold m-0">{v}</Tag> },
                                            { title: 'Trường hợp áp dụng', dataIndex: 'description' },
                                            { title: 'Mức hưởng', dataIndex: 'benefitDesc', width: 210 },
                                        ]}
                                    />
                                </Col>
                                <Col xs={24} lg={10}>
                                    <div className="flex items-center justify-between gap-2 mb-2">
                                        <span className="text-xs font-bold text-slate-700">
                                            ICD-10 Phụ lục II TT01 ({pl2Count.toLocaleString('vi-VN')} mã)
                                        </span>
                                        <Space size="small">
                                            <Checkbox
                                                checked={pl2OnlyWithCond}
                                                onChange={e => setPl2OnlyWithCond(e.target.checked)}
                                            >
                                                <span className="text-[11px]">Có ĐK</span>
                                            </Checkbox>
                                            <Input
                                                size="small"
                                                placeholder="Tìm mã/tên bệnh/ĐK PL II..."
                                                value={pl2SearchText}
                                                onChange={e => setPl2SearchText(e.target.value)}
                                                style={{ width: 195 }}
                                                allowClear
                                            />
                                        </Space>
                                    </div>
                                    <Table
                                        size="small"
                                        bordered
                                        pagination={false}
                                        scroll={{ y: 400 }}
                                        rowKey={r => r.code}
                                        dataSource={pl2CatalogList}
                                        columns={[
                                            { title: 'Mã ICD', dataIndex: 'code', width: 85, render: v => <Tag color="cyan" className="font-mono m-0">{v}</Tag> },
                                            { title: 'Tên bệnh (Phụ lục II)', dataIndex: 'name', width: 170 },
                                            {
                                                title: 'Tình trạng, điều kiện',
                                                dataIndex: 'condition',
                                                render: (val: string) =>
                                                    val ? (
                                                        <span className="text-[11px] text-amber-900 whitespace-pre-wrap">{val}</span>
                                                    ) : (
                                                        <span className="text-[11px] text-slate-400">—</span>
                                                    ),
                                            },
                                        ]}
                                    />
                                </Col>
                            </Row>
                        ),
                    },
                ]}
            />
        </Modal>
    );
}

