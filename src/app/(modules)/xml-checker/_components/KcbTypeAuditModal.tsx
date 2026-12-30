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
    Radio,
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
} from 'antd';
import type { ColumnsType } from 'antd/es/table';
import {
    AuditOutlined,
    BookOutlined,
    CheckCircleOutlined,
    ClockCircleOutlined,
    ExclamationCircleOutlined,
    EyeOutlined,
    FileExcelOutlined,
    FilterOutlined,
    ReloadOutlined,
    SearchOutlined,
    SettingOutlined,
    WarningOutlined,
} from '@ant-design/icons';
import ExcelJS from 'exceljs';
import { saveAs } from 'file-saver';
import dayjs from 'dayjs';
import DeepAuditSaveButton from './DeepAuditSaveButton';
import {
    NgayRaRange,
    filterRecordsByNgayRaRange,
    mapKcbTypeItemsToXmlErrors,
    extractXmlDateKey,
    buildNgayRaFilterOptions,
} from './deepAuditUtils';

import { ExtendedHosoRecord, getXmlDataList } from '@/lib/xml';
import { MA_LOAI_KCB_MAP } from './bedDaysCalculator';
import {
    auditKcbTypesBatch,
    DEFAULT_KCB_TYPE_AUDIT_OPTIONS,
    formatOutOfHoursOrderSummary,
    KCB_TYPE_ERROR_META,
    KcbTypeAuditOptions,
    KcbTypeCodeSummary,
    KcbTypeDepartmentSummary,
    KcbTypeErrorType,
    KcbTypeRecordAudit,
    normalizeMaNhom,
    XML3_MA_NHOM_OPTIONS,
} from './kcbTypeCalculator';

const { Text } = Typography;

export interface KcbTypeAuditModalProps {
    isOpen: boolean;
    onClose: () => void;
    records: ExtendedHosoRecord[];
    pl1IcdMap: Record<string, string>;
    pl1Loading?: boolean;
    departments?: Record<string, string>;
    options: KcbTypeAuditOptions;
    onOptionsChange: (nextOptions: KcbTypeAuditOptions) => void;
    onSelectRecord?: (record: ExtendedHosoRecord) => void;
    isRuleActive?: boolean;
}

const formatDurationText = (minutes: number): string => {
    const mins = Math.max(0, Math.round(minutes));
    const h = Math.floor(mins / 60);
    const m = mins % 60;
    if (h === 0) return `${m}p`;
    if (m === 0) return `${h}h`;
    return `${h}h${String(m).padStart(2, '0')}p`;
};

const ERROR_TYPE_LIST: KcbTypeErrorType[] = [
    '01_INVALID_BED_OR_INPATIENT',
    '02_HAS_PL1_DISEASE',
    '05_08_NO_PL1_DISEASE',
    '03_UNDER_4H',
    '04_UNDER_4H',
    '04_OVERNIGHT',
    '04_INPATIENT_BED',
    '05_HAS_DVKT',
    '06_INVALID_FOR_HOSPITAL',
    '07_NON_DRUG_COST',
    '08_NO_DVKT',
    '09_OVER_4H_OR_BED',
];

export default function KcbTypeAuditModal({
    isOpen,
    onClose,
    records,
    pl1IcdMap,
    pl1Loading = false,
    departments = {},
    options,
    onOptionsChange,
    onSelectRecord,
    isRuleActive = true,
}: KcbTypeAuditModalProps) {
    const [activeTab, setActiveTab] = useState<string>('detail');
    const [filterErrorType, setFilterErrorType] = useState<string>('ALL');
    const [filterMaLoaiKcb, setFilterMaLoaiKcb] = useState<string>('ALL');
    const [filterDept, setFilterDept] = useState<string>('ALL');
    const [ngayRaRange, setNgayRaRange] = useState<NgayRaRange>(null);
    const [filterNgayRa, setFilterNgayRa] = useState<string>('ALL');
    const [selectedRowKeys, setSelectedRowKeys] = useState<React.Key[]>([]);
    const [showErrorsOnly, setShowErrorsOnly] = useState<boolean>(true);
    const [searchText, setSearchText] = useState<string>('');
    const [icdSearchText, setIcdSearchText] = useState<string>('');
    const [exporting, setExporting] = useState<boolean>(false);

    // Phát hiện thêm các MA_NHOM thực tế có trong XML3 (ngoài danh mục chuẩn)
    const dynamicXml3Groups = useMemo(() => {
        const knownCodes = new Set(XML3_MA_NHOM_OPTIONS.map(o => o.code));
        const extraMap = new Map<string, string>();

        for (const rec of records) {
            const xml3Group = rec.groups?.find(g => g.type === 'XML3');
            const items = getXmlDataList(xml3Group);
            if (!Array.isArray(items)) continue;
            for (const item of items) {
                const code = normalizeMaNhom(item.MA_NHOM);
                if (code && !knownCodes.has(code) && !extraMap.has(code)) {
                    extraMap.set(code, `Nhóm ${code} (Từ XML3)`);
                }
            }
        }
        return Array.from(extraMap.entries()).map(([code, label]) => ({
            code,
            label,
            defaultDvkt: false,
        }));
    }, [records]);

    const allMaNhomCheckboxes = useMemo(
        () => [...XML3_MA_NHOM_OPTIONS, ...dynamicXml3Groups].filter(o => o.code !== '13'),
        [dynamicXml3Groups]
    );

    const dateFilteredRecords = useMemo(
        () => filterRecordsByNgayRaRange(records, ngayRaRange),
        [records, ngayRaRange]
    );

    const batchResult = useMemo(() => {
        return auditKcbTypesBatch(dateFilteredRecords, pl1IcdMap, options, departments);
    }, [dateFilteredRecords, pl1IcdMap, options, departments]);

    const departmentOptions = useMemo(() => {
        const map = new Map<string, string>();
        for (const a of batchResult.allAudits) {
            if (a.maKhoa && !map.has(a.maKhoa)) {
                map.set(a.maKhoa, a.tenKhoa || a.maKhoa);
            }
        }
        return Array.from(map.entries())
            .map(([value, name]) => ({
                value,
                label: name && name !== value ? `${value} - ${name}` : value,
            }))
            .sort((a, b) => a.value.localeCompare(b.value));
    }, [batchResult.allAudits]);

    const ngayRaOptions = useMemo(
        () => buildNgayRaFilterOptions(
            batchResult.allAudits.filter(a => a.isError),
            a => a.ngayRaStr,
            'lỗi'
        ),
        [batchResult.allAudits]
    );

    const filteredAudits = useMemo(() => {
        const q = searchText.trim().toLowerCase();
        return batchResult.allAudits.filter(item => {
            if (showErrorsOnly && !item.isError) return false;
            if (filterErrorType !== 'ALL' && !item.errorTypes.includes(filterErrorType as KcbTypeErrorType)) {
                return false;
            }
            if (filterMaLoaiKcb !== 'ALL' && item.maLoaiKcb !== filterMaLoaiKcb) {
                return false;
            }
            if (filterDept !== 'ALL' && item.maKhoa !== filterDept) {
                return false;
            }
            if (filterNgayRa !== 'ALL' && extractXmlDateKey(item.ngayRaStr) !== filterNgayRa) {
                return false;
            }
            if (q) {
                const dvktMatch = item.dvktItems.some(
                    d => d.maDv.toLowerCase().includes(q) || d.tenDv.toLowerCase().includes(q)
                );
                const oohMatch = item.outOfHoursItems.some(
                    o => o.maDichVu.toLowerCase().includes(q) || o.tenDichVu.toLowerCase().includes(q)
                );
                const matchFields =
                    item.maLk.toLowerCase().includes(q) ||
                    item.maBn.toLowerCase().includes(q) ||
                    item.hoTen.toLowerCase().includes(q) ||
                    item.maBenhChinh.toLowerCase().includes(q) ||
                    item.tenBenhChinh.toLowerCase().includes(q) ||
                    item.maBenhKtList.some(c => c.toLowerCase().includes(q)) ||
                    item.summaryReason.toLowerCase().includes(q) ||
                    dvktMatch ||
                    oohMatch;
                if (!matchFields) return false;
            }
            return true;
        });
    }, [batchResult.allAudits, showErrorsOnly, filterErrorType, filterMaLoaiKcb, filterDept, filterNgayRa, searchText]);

    const defaultSavableAudits = useMemo(
        () => filteredAudits.filter(item => item.isError),
        [filteredAudits]
    );

    const filteredKeyMap = useMemo(() => {
        const map = new Map<string, KcbTypeRecordAudit>();
        filteredAudits.forEach(item => map.set(item.maLk, item));
        return map;
    }, [filteredAudits]);

    const activeSelectedKeys = useMemo(
        () => selectedRowKeys.filter(k => filteredKeyMap.has(String(k))),
        [selectedRowKeys, filteredKeyMap]
    );

    useEffect(() => {
        setSelectedRowKeys([]);
        setFilterNgayRa('ALL');
    }, [ngayRaRange, isOpen]);

    const buildSavePayloads = () => {
        const targets = activeSelectedKeys.length > 0
            ? activeSelectedKeys.map(k => filteredKeyMap.get(String(k))).filter((x): x is KcbTypeRecordAudit => Boolean(x))
            : defaultSavableAudits;
        return mapKcbTypeItemsToXmlErrors(targets, departments);
    };

    const pl1IcdEntries = useMemo(() => {
        const q = icdSearchText.trim().toLowerCase();
        return Object.entries(pl1IcdMap)
            .map(([code, name]) => ({ code, name }))
            .filter(entry => !q || entry.code.toLowerCase().includes(q) || entry.name.toLowerCase().includes(q))
            .sort((a, b) => a.code.localeCompare(b.code));
    }, [pl1IcdMap, icdSearchText]);

    const updateOption = <K extends keyof KcbTypeAuditOptions>(key: K, value: KcbTypeAuditOptions[K]) => {
        onOptionsChange({
            ...options,
            [key]: value,
        });
    };

    const handleResetOptions = () => {
        onOptionsChange({ ...DEFAULT_KCB_TYPE_AUDIT_OPTIONS });
    };

    const handleQuickKpiClick = (errType: KcbTypeErrorType | 'ALL') => {
        setShowErrorsOnly(true);
        setFilterMaLoaiKcb('ALL');
        setFilterDept('ALL');
        setSearchText('');
        setFilterErrorType(errType);
        setActiveTab('detail');
    };

    const handleResetTableFilters = () => {
        setFilterErrorType('ALL');
        setFilterMaLoaiKcb('ALL');
        setFilterDept('ALL');
        setNgayRaRange(null);
        setFilterNgayRa('ALL');
        setSearchText('');
        setShowErrorsOnly(true);
    };

    // Xuất Excel nhiều sheet chuyên nghiệp
    const handleExportExcel = async (exportMode: 'FILTERED' | 'ALL_ERRORS' = 'FILTERED') => {
        try {
            setExporting(true);
            const workbook = new ExcelJS.Workbook();
            workbook.creator = 'HTQL Benh Vien - XML Checker TT25/2025';
            workbook.created = new Date();

            const borderThin: Partial<ExcelJS.Borders> = {
                top: { style: 'thin', color: { argb: 'FFD1D5DB' } },
                left: { style: 'thin', color: { argb: 'FFD1D5DB' } },
                bottom: { style: 'thin', color: { argb: 'FFD1D5DB' } },
                right: { style: 'thin', color: { argb: 'FFD1D5DB' } },
            };

            const styleHeaderRow = (row: ExcelJS.Row, bgArgb = 'FF1E3A8A') => {
                row.height = 28;
                row.eachCell(cell => {
                    cell.font = { name: 'Arial', size: 10, bold: true, color: { argb: 'FFFFFFFF' } };
                    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: bgArgb } };
                    cell.alignment = { vertical: 'middle', horizontal: 'center', wrapText: true };
                    cell.border = borderThin;
                });
            };

            // === SHEET 1: TONG HOP THEO KHOA ===
            const wsDept = workbook.addWorksheet('Tong_Hop_Theo_Khoa', {
                views: [{ state: 'frozen', ySplit: 4 }],
            });
            wsDept.mergeCells('A1:R1');
            wsDept.getCell('A1').value = 'BÁO CÁO TỔNG HỢP RÀ SOÁT MÃ LOẠI KCB (THÔNG TƯ 25/2025/TT-BYT)';
            wsDept.getCell('A1').font = { name: 'Arial', size: 14, bold: true, color: { argb: 'FF1E3A8A' } };
            wsDept.getCell('A1').alignment = { vertical: 'middle', horizontal: 'center' };
            wsDept.getRow(1).height = 28;

            wsDept.mergeCells('A2:R2');
            wsDept.getCell('A2').value = `Ngày xuất: ${dayjs().format('DD/MM/YYYY HH:mm')} | Tổng hồ sơ: ${batchResult.totalRecords} | Hồ sơ sai loại KCB: ${batchResult.totalErrors} | Danh mục PL I TT25: ${Object.keys(pl1IcdMap).length} mã`;
            wsDept.getCell('A2').font = { name: 'Arial', size: 10, italic: true, color: { argb: 'FF475569' } };
            wsDept.getCell('A2').alignment = { vertical: 'middle', horizontal: 'center' };
            wsDept.getRow(2).height = 20;

            const deptHeaders = [
                'STT',
                'Mã Khoa',
                'Tên Khoa',
                'Tổng Hồ sơ',
                'Số HS Sai',
                'Tỷ lệ đúng (%)',
                '01 Lỗi',
                '02 → 05/08',
                '05/08 → 02',
                '03 → 09 (<4h)',
                '04 → 09 (<4h)',
                '04 Ngoài giờ',
                '04 Giường NT',
                '05 → 08 (DVKT)',
                '06 Sai tuyến',
                '07 Ngoài thuốc',
                '08 → 05',
                '09 → 03',
            ];
            wsDept.columns = [
                { width: 6 },
                { width: 12 },
                { width: 28 },
                { width: 12 },
                { width: 12 },
                { width: 14 },
                { width: 10 },
                { width: 13 },
                { width: 13 },
                { width: 13 },
                { width: 13 },
                { width: 13 },
                { width: 13 },
                { width: 14 },
                { width: 13 },
                { width: 14 },
                { width: 11 },
                { width: 11 },
            ];

            const deptHeaderRow = wsDept.getRow(4);
            deptHeaderRow.values = deptHeaders;
            styleHeaderRow(deptHeaderRow);

            batchResult.departmentSummaries.forEach((d, idx) => {
                const row = wsDept.addRow([
                    idx + 1,
                    d.maKhoa,
                    d.tenKhoa,
                    d.totalRecords,
                    d.errorRecords,
                    d.complianceRate,
                    d.countByType['01_INVALID_BED_OR_INPATIENT'],
                    d.countByType['02_HAS_PL1_DISEASE'],
                    d.countByType['05_08_NO_PL1_DISEASE'],
                    d.countByType['03_UNDER_4H'],
                    d.countByType['04_UNDER_4H'],
                    d.countByType['04_OVERNIGHT'],
                    d.countByType['04_INPATIENT_BED'],
                    d.countByType['05_HAS_DVKT'],
                    d.countByType['06_INVALID_FOR_HOSPITAL'],
                    d.countByType['07_NON_DRUG_COST'],
                    d.countByType['08_NO_DVKT'],
                    d.countByType['09_OVER_4H_OR_BED'],
                ]);
                row.eachCell((cell, colNumber) => {
                    cell.font = { name: 'Arial', size: 10 };
                    cell.border = borderThin;
                    cell.alignment = {
                        vertical: 'middle',
                        horizontal: colNumber === 3 ? 'left' : 'center',
                    };
                    if (colNumber === 5 && d.errorRecords > 0) {
                        cell.font = { name: 'Arial', size: 10, bold: true, color: { argb: 'FFDC2626' } };
                    }
                });
            });

            // === SHEET 1B: TONG HOP THEO MA LOAI KCB (01 - 11) ===
            const wsKcb = workbook.addWorksheet('Tong_Hop_Theo_Ma_KCB', {
                views: [{ state: 'frozen', ySplit: 4 }],
            });
            wsKcb.mergeCells('A1:H1');
            wsKcb.getCell('A1').value = 'THỐNG KÊ RÀ SOÁT ĐẦY ĐỦ THEO TỪNG MÃ LOẠI KCB (01 - 11)';
            wsKcb.getCell('A1').font = { name: 'Arial', size: 13, bold: true, color: { argb: 'FF1E3A8A' } };
            wsKcb.getCell('A1').alignment = { vertical: 'middle', horizontal: 'center' };
            wsKcb.getRow(1).height = 26;

            wsKcb.mergeCells('A2:H2');
            wsKcb.getCell('A2').value = `Ngày xuất: ${dayjs().format('DD/MM/YYYY HH:mm')} | Tổng hồ sơ: ${batchResult.totalRecords} | Tổng vi phạm: ${batchResult.totalErrors}`;
            wsKcb.getCell('A2').font = { name: 'Arial', size: 10, italic: true, color: { argb: 'FF475569' } };
            wsKcb.getCell('A2').alignment = { vertical: 'middle', horizontal: 'center' };
            wsKcb.getRow(2).height = 20;

            wsKcb.columns = [
                { width: 12 },
                { width: 34 },
                { width: 12 },
                { width: 12 },
                { width: 12 },
                { width: 14 },
                { width: 38 },
                { width: 48 },
            ];
            const kcbHeaderRow = wsKcb.getRow(4);
            kcbHeaderRow.values = [
                'Mã KCB',
                'Tên loại hình KCB',
                'Tổng HS',
                'Hợp lệ',
                'Vi phạm',
                'Tỷ lệ đúng (%)',
                'Chi tiết lỗi phát hiện',
                'Phạm vi quy tắc rà soát',
            ];
            styleHeaderRow(kcbHeaderRow, 'FF1D4ED8');

            batchResult.kcbCodeSummaries.forEach(item => {
                const row = wsKcb.addRow([
                    item.maLoaiKcb,
                    item.tenLoaiKcb,
                    item.totalRecords,
                    item.validRecords,
                    item.errorRecords,
                    item.complianceRate,
                    item.errorBreakdownText || '-',
                    item.auditScopeNote,
                ]);
                row.eachCell((cell, col) => {
                    cell.font = { name: 'Arial', size: 10 };
                    cell.border = borderThin;
                    cell.alignment = {
                        vertical: 'middle',
                        horizontal: [1, 3, 4, 5, 6].includes(col) ? 'center' : 'left',
                        wrapText: true,
                    };
                    if (col === 5 && item.errorRecords > 0) {
                        cell.font = { name: 'Arial', size: 10, bold: true, color: { argb: 'FFDC2626' } };
                    }
                });
            });

            // === SHEET 2: CHI TIET VI PHAM ===
            const wsDetail = workbook.addWorksheet('Chi_Tiet_Vi_Pham', {
                views: [{ state: 'frozen', ySplit: 4 }],
            });
            const exportList =
                exportMode === 'ALL_ERRORS' || (filteredAudits.length === 0 && batchResult.errorAudits.length > 0)
                    ? batchResult.errorAudits
                    : filteredAudits;
            wsDetail.mergeCells('A1:X1');
            wsDetail.getCell('A1').value = `CHI TIẾT HỒ SƠ RÀ SOÁT MÃ LOẠI KCB (TT25/2025/TT-BYT) — ${exportList.length} HỒ SƠ`;
            wsDetail.getCell('A1').font = { name: 'Arial', size: 13, bold: true, color: { argb: 'FF1E3A8A' } };
            wsDetail.getCell('A1').alignment = { vertical: 'middle', horizontal: 'center' };
            wsDetail.getRow(1).height = 26;

            wsDetail.mergeCells('A2:X2');
            wsDetail.getCell('A2').value =
                exportMode === 'ALL_ERRORS' || (filteredAudits.length === 0 && batchResult.errorAudits.length > 0)
                    ? `Phạm vi xuất: Toàn bộ hồ sơ vi phạm (${exportList.length} hồ sơ)`
                    : `Bộ lọc đang áp dụng: ${showErrorsOnly ? 'Chỉ hồ sơ lỗi' : 'Tất cả hồ sơ'} | Loại lỗi: ${filterErrorType === 'ALL' ? 'Tất cả' : KCB_TYPE_ERROR_META[filterErrorType as KcbTypeErrorType]?.label || filterErrorType} | Mã KCB: ${filterMaLoaiKcb} | Khoa: ${filterDept}`;
            wsDetail.getCell('A2').font = { name: 'Arial', size: 10, italic: true, color: { argb: 'FF475569' } };
            wsDetail.getCell('A2').alignment = { vertical: 'middle', horizontal: 'center' };
            wsDetail.getRow(2).height = 20;

            const detailHeaders = [
                'STT',
                'MA_LK',
                'MA_BN',
                'Họ tên BN',
                'Mã Khoa',
                'Tên Khoa',
                'MA_LOAI_KCB (XML1)',
                'MA_LOAI_KCB Đề xuất',
                'MA_LOAI_RV (XML1)',
                'NGAY_VAO',
                'NGAY_VAO_NOI_TRU',
                'NGAY_RA',
                'Tổng TG (Phút / Giờ)',
                'Giờ HC (07h-17h)',
                'Giờ BA qua đêm (17h-07h)',
                'MA_BENH_CHINH',
                'MA_BENH_KT',
                'Bệnh PL I TT25 khớp',
                'Số DVKT XML3 (trừ khám)',
                'Chi tiết DVKT phát sinh (kèm NGAY_YL / NGAY_TH_YL / NGAY_KQ)',
                'Chi tiết phát sinh ngoài giờ 17h-07h (NGAY_YL / NGAY_TH_YL / NGAY_KQ)',
                'Nhóm lỗi vi phạm',
                'Chi tiết vi phạm & Căn cứ TT25',
                'Tổng chi phí BV',
            ];
            wsDetail.columns = [
                { width: 6 },
                { width: 16 },
                { width: 14 },
                { width: 22 },
                { width: 10 },
                { width: 22 },
                { width: 16 },
                { width: 16 },
                { width: 16 },
                { width: 18 },
                { width: 18 },
                { width: 18 },
                { width: 16 },
                { width: 16 },
                { width: 18 },
                { width: 15 },
                { width: 20 },
                { width: 28 },
                { width: 14 },
                { width: 48 },
                { width: 52 },
                { width: 26 },
                { width: 55 },
                { width: 16 },
            ];

            const detailHeaderRow = wsDetail.getRow(4);
            detailHeaderRow.values = detailHeaders;
            styleHeaderRow(detailHeaderRow, 'FF0F766E');

            exportList.forEach((item, idx) => {
                const pl1Str = item.matchedPl1Diseases.map(d => `${d.code} (${d.source}): ${d.name}`).join('; ');
                const dvktStr =
                    item.dvktItems
                        .slice(0, 10)
                        .map(
                            d =>
                                `[Nhóm ${d.maNhom}] ${d.maDv} - ${d.tenDv} (NGAY_YL: ${d.ngayYl || '-'} | NGAY_TH_YL: ${d.ngayThYl || '-'} | NGAY_KQ: ${d.ngayKq || '-'})`
                        )
                        .join('; ') + (item.dvktItems.length > 10 ? ` ... (+${item.dvktItems.length - 10})` : '');
                const outOfHoursStr =
                    item.outOfHoursItems.length > 0
                        ? item.outOfHoursItems.slice(0, 15).map(o => formatOutOfHoursOrderSummary(o)).join('; ') +
                          (item.outOfHoursItems.length > 15
                              ? ` ... (+${item.outOfHoursItems.length - 15} dòng ngoài giờ khác)`
                              : '')
                        : '';
                const errTypeLabels = item.violations.map(v => v.shortLabel).join('; ');

                const row = wsDetail.addRow([
                    idx + 1,
                    item.maLk,
                    item.maBn,
                    item.hoTen,
                    item.maKhoa,
                    item.tenKhoa,
                    `${item.maLoaiKcb} - ${item.tenLoaiKcb}`,
                    item.isError ? item.suggestedMaLoaiKcb : 'Hợp lệ',
                    item.maLoaiRv ? `${item.maLoaiRv} - ${item.tenLoaiRv}` : '',
                    item.ngayVaoDisplay || item.ngayVaoStr,
                    item.ngayVaoNoiTruDisplay || item.ngayVaoNoiTruStr,
                    item.ngayRaDisplay || item.ngayRaStr,
                    item.hasTimePrecision ? `${item.durationMinutes}p (${item.durationHours}h)` : 'Thiếu giờ',
                    item.hasTimePrecision ? `${item.officeMinutes}p (${item.officeHours}h)` : '',
                    item.hasTimePrecision ? `${item.overnightMinutes}p (${item.overnightHours}h)` : '',
                    item.maBenhChinh,
                    item.maBenhKtList.join('; '),
                    pl1Str,
                    item.dvktItems.length,
                    dvktStr,
                    outOfHoursStr,
                    errTypeLabels || 'Hợp lệ',
                    item.summaryReason || 'Đạt quy định TT25/2025/TT-BYT',
                    item.totalChiPhi,
                ]);

                row.eachCell((cell, col) => {
                    cell.font = { name: 'Arial', size: 10 };
                    cell.border = borderThin;
                    cell.alignment = {
                        vertical: 'top',
                        horizontal: [1, 5, 7, 8, 9, 16, 19].includes(col) ? 'center' : col === 24 ? 'right' : 'left',
                        wrapText: true,
                    };
                    if (col === 8 && item.isError) {
                        cell.font = { name: 'Arial', size: 10, bold: true, color: { argb: 'FFB91C1C' } };
                        cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFEE2E2' } };
                    }
                    if (col === 21 && item.outOfHoursItems.length > 0) {
                        cell.font = { name: 'Arial', size: 10, bold: true, color: { argb: 'FF6B21A8' } };
                        cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF3E8FF' } };
                    }
                    if (col === 24) {
                        cell.numFmt = '#,##0';
                    }
                });
            });

            // === SHEET 3: CHI TIET PHAT SINH NGOAI GIO 17H-07H (MA 04) ===
            const outOfHoursRows: Array<{ audit: KcbTypeRecordAudit; order: KcbTypeRecordAudit['outOfHoursItems'][number] }> = [];
            for (const audit of exportList) {
                for (const order of audit.outOfHoursItems) {
                    outOfHoursRows.push({ audit, order });
                }
            }
            const wsOoh = workbook.addWorksheet('Chi_Tiet_Ngoai_Gio_04', {
                views: [{ state: 'frozen', ySplit: 4 }],
            });
            wsOoh.mergeCells('A1:O1');
            wsOoh.getCell('A1').value = `CHI TIẾT CHI PHÍ / Y LỆNH PHÁT SINH NGOÀI GIỜ (17:00 → 07:00 SÁNG HÔM SAU) ĐỐI VỚI MÃ 04 — ${outOfHoursRows.length} DÒNG`;
            wsOoh.getCell('A1').font = { name: 'Arial', size: 13, bold: true, color: { argb: 'FF6B21A8' } };
            wsOoh.getCell('A1').alignment = { vertical: 'middle', horizontal: 'center' };
            wsOoh.getRow(1).height = 26;

            wsOoh.mergeCells('A2:O2');
            wsOoh.getCell('A2').value = `Khung giờ hành chính: ${String(options.daycareOfficeStartHour).padStart(2, '0')}:00 - ${String(options.daycareOfficeEndHour).padStart(2, '0')}:00 | Dung sai: ${options.daycareOvernightToleranceMinutes} phút | Các cột vi phạm ngoài giờ được tô đỏ đậm.`;
            wsOoh.getCell('A2').font = { name: 'Arial', size: 10, italic: true, color: { argb: 'FF475569' } };
            wsOoh.getCell('A2').alignment = { vertical: 'middle', horizontal: 'center' };
            wsOoh.getRow(2).height = 20;

            wsOoh.columns = [
                { width: 6 },
                { width: 15 },
                { width: 14 },
                { width: 22 },
                { width: 10 },
                { width: 22 },
                { width: 10 },
                { width: 10 },
                { width: 18 },
                { width: 34 },
                { width: 15 },
                { width: 20 },
                { width: 20 },
                { width: 20 },
                { width: 24 },
            ];
            const oohHeaderRow = wsOoh.getRow(4);
            oohHeaderRow.values = [
                'STT',
                'MA_LK',
                'MA_BN',
                'Họ tên BN',
                'Mã Khoa',
                'Tên Khoa',
                'Bảng XML',
                'Mã nhóm',
                'Mã DV / Thuốc',
                'Tên DV / Thuốc',
                'Thành tiền',
                'NGAY_YL',
                'NGAY_TH_YL',
                'NGAY_KQ',
                'Mốc phát sinh ngoài giờ',
            ];
            styleHeaderRow(oohHeaderRow, 'FF6B21A8');

            outOfHoursRows.forEach(({ audit, order }, idx) => {
                const row = wsOoh.addRow([
                    idx + 1,
                    audit.maLk,
                    audit.maBn,
                    audit.hoTen,
                    audit.maKhoa,
                    audit.tenKhoa,
                    order.sourceXml,
                    order.maNhom,
                    order.maDichVu,
                    order.tenDichVu,
                    order.thanhTien,
                    order.ngayYlDisplay || order.ngayYlRaw || '',
                    order.ngayThYlDisplay || order.ngayThYlRaw || '',
                    order.ngayKqDisplay || order.ngayKqRaw || '',
                    order.violatedFields.join(', '),
                ]);
                row.eachCell((cell, col) => {
                    cell.font = { name: 'Arial', size: 10 };
                    cell.border = borderThin;
                    cell.alignment = {
                        vertical: 'middle',
                        horizontal: [1, 5, 7, 8, 12, 13, 14].includes(col) ? 'center' : col === 11 ? 'right' : 'left',
                        wrapText: true,
                    };
                    if (col === 11) cell.numFmt = '#,##0';
                    if (col === 12 && order.violatedFields.includes('NGAY_YL')) {
                        cell.font = { name: 'Arial', size: 10, bold: true, color: { argb: 'FFB91C1C' } };
                        cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFEE2E2' } };
                    }
                    if (col === 13 && order.violatedFields.includes('NGAY_TH_YL')) {
                        cell.font = { name: 'Arial', size: 10, bold: true, color: { argb: 'FFB91C1C' } };
                        cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFEE2E2' } };
                    }
                    if (col === 14 && order.violatedFields.includes('NGAY_KQ')) {
                        cell.font = { name: 'Arial', size: 10, bold: true, color: { argb: 'FFB91C1C' } };
                        cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFEE2E2' } };
                    }
                });
            });

            // === SHEET 4: CAU HINH AP DUNG ===
            const wsConfig = workbook.addWorksheet('Cau_Hinh_Ap_Dung');
            wsConfig.columns = [{ width: 42 }, { width: 58 }];
            const cfgHeader = wsConfig.addRow(['Tham số cấu hình rà soát (TT25/2025/TT-BYT)', 'Giá trị đang áp dụng']);
            styleHeaderRow(cfgHeader, 'FF334155');
            const oohFieldList = [
                options.outOfHoursCheckNgayYl ? 'NGAY_YL' : null,
                options.outOfHoursCheckNgayThYl ? 'NGAY_TH_YL' : null,
                options.outOfHoursCheckNgayKq ? 'NGAY_KQ' : null,
            ]
                .filter(Boolean)
                .join(', ');
            const configRows: Array<[string, string]> = [
                ['Số lượng mã bệnh Phụ lục I TT25 đã nạp', `${Object.keys(pl1IcdMap).length} mã ICD-10`],
                ['Kiểm tra mã 01 có tiền giường / NGAY_VAO_NOI_TRU', options.check01InvalidBedOrNoiTru ? 'BẬT' : 'TẮT'],
                ['Kiểm tra mã 01 khám kéo dài nhiều ngày', options.check01MultiDay ? 'BẬT' : 'TẮT'],
                ['Kiểm tra mã 02 với bệnh Phụ lục I TT25', options.check02AgainstPl1 ? 'BẬT' : 'TẮT'],
                ['Bao gồm Mã bệnh kèm theo (MA_BENH_KT)', options.includeMaBenhKtFor02 ? 'CÓ' : 'KHÔNG (Chỉ Bệnh chính)'],
                ['Bao gồm Mã bệnh YHCT (MA_BENH_YHCT)', options.includeMaBenhYhctFor02 ? 'CÓ' : 'KHÔNG'],
                ['Kiểm tra chiều ngược lại (05/08 không thuộc PL I → 02)', options.checkReverse05_08 ? 'BẬT' : 'TẮT'],
                ['Kiểm tra mã 03 nội trú dưới 4 giờ → 09', options.check03Under4Hours ? 'BẬT' : 'TẮT'],
                ['Ngưỡng xác định dưới 4 giờ', options.fourHourThresholdMode === 'STRICT_LT' ? '< 240 phút (Nghiêm ngặt TT25)' : '≤ 240 phút (Đồng bộ TT39)'],
                ['Kiểm tra mã 04 dưới 4 giờ → 09', options.check04Under4Hours ? 'BẬT' : 'TẮT'],
                ['Kiểm tra mã 04 lưu qua đêm / ngoài giờ hành chính', options.check04Overnight ? 'BẬT' : 'TẮT'],
                [
                    'Phương thức phát hiện ngoài giờ mã 04',
                    options.daycareOvernightMethod === 'BY_OUT_OF_HOURS_ORDERS'
                        ? 'Quét chi phí/y lệnh phát sinh ngoài giờ (XML2 Thuốc & XML3 DVKT)'
                        : options.daycareOvernightMethod === 'BY_ADMISSION_DISCHARGE'
                          ? 'Cắt khoảng NGAY_VAO → NGAY_RA theo khung 17h - 07h'
                          : 'Kết hợp cả hai phương thức',
                ],
                ['Mốc thời gian kiểm tra ngoài giờ (XML2/XML3)', oohFieldList || 'Không chọn'],
                [
                    'Phạm vi XML & lọc nhiễu ngoài giờ mã 04',
                    `XML2 Thuốc: ${options.outOfHoursIncludeXml2Drugs ? 'CÓ' : 'KHÔNG'} | XML3 DVKT: ${options.outOfHoursIncludeXml3Dvkt ? 'CÓ' : 'KHÔNG'} | Bỏ qua Giường 14,15: ${options.outOfHoursIgnoreBedGroups ? 'CÓ' : 'KHÔNG'} | Bỏ qua 00:00: ${options.outOfHoursIgnoreExactMidnight ? 'CÓ' : 'KHÔNG'}`,
                ],
                ['Khung giờ hành chính ban ngày (tính cả buổi trưa)', `${String(options.daycareOfficeStartHour).padStart(2, '0')}:00 → ${String(options.daycareOfficeEndHour).padStart(2, '0')}:00`],
                ['Dung sai phút ngoài giờ HC (mã 04)', `${options.daycareOvernightToleranceMinutes} phút`],
                ['Kiểm tra mã 04 kê giường nội trú XML3', options.check04InpatientBed ? `BẬT (Nhóm ${options.inpatientBedGroupFor04})` : 'TẮT'],
                ['Kiểm tra mã 05 có phát sinh DVKT → 08', options.check05WithDvktTo08 ? 'BẬT' : 'TẮT'],
                ['Chế độ nhóm DVKT XML3 cho mã 05 → 08', options.dvktCheckMode === 'ALL_EXCEPT_EXAM' ? 'Tất cả nhóm XML3 trừ Tiền khám (13)' : `Các nhóm chọn: ${options.dvktMaNhomList.join(', ')}`],
                ['Kiểm tra dự phòng DVKT trên XML1', options.checkXml1DvktFallback ? 'BẬT' : 'TẮT'],
                ['Cảnh báo mã 06 tại BVĐK', options.check06ForGeneralHospital ? 'BẬT' : 'TẮT'],
                ['Kiểm tra mã 07 phát sinh chi phí ngoài thuốc', options.check07NonDrugCost ? 'BẬT' : 'TẮT'],
                ['Kiểm tra chiều ngược mã 08 không có DVKT → 05', options.check08WithoutDvktTo05 ? 'BẬT' : 'TẮT'],
                ['Kiểm tra chiều ngược mã 09 (≥ 4h / có tiền giường) → 03', options.check09Over4HoursOrBed ? 'BẬT' : 'TẮT'],
            ];
            configRows.forEach(([k, v]) => {
                const r = wsConfig.addRow([k, v]);
                r.eachCell(c => {
                    c.font = { name: 'Arial', size: 10 };
                    c.border = borderThin;
                    c.alignment = { vertical: 'middle', wrapText: true };
                });
            });

            const buffer = await workbook.xlsx.writeBuffer();
            const blob = new Blob([buffer], {
                type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
            });
            saveAs(blob, `RaSoat_MaLoaiKCB_TT25_${dayjs().format('YYYYMMDD_HHmm')}.xlsx`);
        } finally {
            setExporting(false);
        }
    };

    const detailColumns: ColumnsType<KcbTypeRecordAudit> = [
        {
            title: 'STT',
            key: 'stt',
            width: 55,
            align: 'center',
            fixed: 'left',
            render: (_v, _r, idx) => idx + 1,
        },
        {
            title: 'Hồ sơ / Bệnh nhân',
            key: 'patient',
            width: 210,
            fixed: 'left',
            render: (_, record) => (
                <div className="space-y-0.5 text-xs">
                    <div className="flex items-center gap-1 flex-wrap">
                        <Text strong copyable={{ text: record.maLk }} className="text-blue-700 font-mono">
                            {record.maLk}
                        </Text>
                        {onSelectRecord && (
                            <Tooltip title="Mở xem chi tiết XML hồ sơ này">
                                <Button
                                    size="small"
                                    type="link"
                                    icon={<EyeOutlined />}
                                    className="px-1 h-5 text-xs"
                                    onClick={() => {
                                        onSelectRecord(record.rawRecord as ExtendedHosoRecord);
                                        onClose();
                                    }}
                                />
                            </Tooltip>
                        )}
                    </div>
                    <div className="font-semibold text-slate-800">{record.hoTen || 'Chưa rõ tên'}</div>
                    <div className="text-slate-500">
                        Mã BN: <span className="font-mono">{record.maBn}</span>
                    </div>
                    <div className="text-slate-600">
                        Khoa: <Tag color="cyan" className="mr-0">{record.maKhoa}</Tag> {record.tenKhoa !== record.maKhoa ? record.tenKhoa : ''}
                    </div>
                </div>
            ),
        },
        {
            title: 'Mã KCB & Đề xuất',
            key: 'kcbCompare',
            width: 155,
            align: 'center',
            render: (_, record) => (
                <div className="space-y-1 text-xs">
                    <div>
                        <span className="text-slate-500 block">Hiện tại (XML1):</span>
                        <Tag color={record.isError ? 'red' : 'green'} className="font-bold text-xs">
                            {record.maLoaiKcb || 'N/A'} - {record.tenLoaiKcb}
                        </Tag>
                    </div>
                    {record.isError && (
                        <div>
                            <span className="text-slate-500 block">Đề xuất TT25:</span>
                            <Tag color="gold" className="font-bold text-xs border-amber-500 text-amber-900">
                                → Mã {record.suggestedMaLoaiKcb}
                            </Tag>
                        </div>
                    )}
                    {record.maLoaiRv && (
                        <div className="text-[11px] text-slate-500">
                            RV: <Tag className="text-[11px] m-0">{record.maLoaiRv}</Tag> {record.tenLoaiRv}
                        </div>
                    )}
                </div>
            ),
        },
        {
            title: 'Thời gian ĐT / Giờ HC & Qua đêm',
            key: 'timeInfo',
            width: 215,
            render: (_, record) => (
                <div className="space-y-0.5 text-xs">
                    <div>
                        <span className="text-slate-500">Vào: </span>
                        <span className="font-mono">{record.ngayVaoDisplay || '-'}</span>
                    </div>
                    {record.ngayVaoNoiTruDisplay && (
                        <div>
                            <span className="text-slate-500">Vào NT: </span>
                            <span className="font-mono text-blue-700">{record.ngayVaoNoiTruDisplay}</span>
                        </div>
                    )}
                    <div>
                        <span className="text-slate-500">Ra: </span>
                        <span className="font-mono">{record.ngayRaDisplay || '-'}</span>
                    </div>
                    {record.hasTimePrecision ? (
                        <div className="pt-1 flex flex-wrap gap-1">
                            <Tag color={record.durationMinutes < 240 ? 'magenta' : 'default'} className="m-0 text-[11px]">
                                Tổng: {formatDurationText(record.durationMinutes)}
                            </Tag>
                            {record.maLoaiKcb === '04' && (
                                <>
                                    <Tag color="blue" className="m-0 text-[11px]">
                                        HC: {formatDurationText(record.officeMinutes)}
                                    </Tag>
                                    {record.overnightMinutes > 0 && (
                                        <Tag color="purple" className="m-0 text-[11px]">
                                            Qua đêm: {formatDurationText(record.overnightMinutes)}
                                        </Tag>
                                    )}
                                </>
                            )}
                        </div>
                    ) : (
                        <Tag color="warning" className="text-[11px]">Thiếu HH:mm</Tag>
                    )}
                </div>
            ),
        },
        {
            title: 'Chẩn đoán & Phụ lục I TT25',
            key: 'icdInfo',
            width: 230,
            render: (_, record) => (
                <div className="space-y-1 text-xs">
                    <div>
                        <span className="text-slate-500">Chính: </span>
                        <Tag color="geekblue" className="font-mono font-bold">{record.maBenhChinh || '-'}</Tag>
                        {record.tenBenhChinh && (
                            <div className="text-[11px] text-slate-600 line-clamp-2">{record.tenBenhChinh}</div>
                        )}
                    </div>
                    {record.maBenhKtList.length > 0 && (
                        <div className="text-[11px] text-slate-600">
                            <span className="text-slate-500">KT: </span>
                            <span className="font-mono">{record.maBenhKtList.join('; ')}</span>
                        </div>
                    )}
                    {record.matchedPl1Diseases.length > 0 ? (
                        <div className="bg-rose-50 border border-rose-200 rounded px-1.5 py-1 text-[11px]">
                            <div className="font-semibold text-rose-700">Thuộc Phụ lục I TT25:</div>
                            {record.matchedPl1Diseases.map(d => (
                                <div key={`${d.source}-${d.code}`} className="text-rose-800">
                                    • <b>{d.code}</b> ({d.source === 'MA_BENH_CHINH' ? 'Chính' : d.source === 'MA_BENH_KT' ? 'KT' : 'YHCT'}): {d.name}
                                </div>
                            ))}
                        </div>
                    ) : (
                        <div className="text-[11px] text-slate-400">Không khớp mã bệnh PL I TT25</div>
                    )}
                </div>
            ),
        },
        {
            title: 'DVKT & Phát sinh ngoài giờ (17h-07h)',
            key: 'dvktInfo',
            width: 280,
            render: (_, record) => {
                if (record.dvktItems.length === 0 && record.outOfHoursItems.length === 0) {
                    return <span className="text-xs text-slate-400">Không có DVKT / chi phí ngoài giờ</span>;
                }
                return (
                    <div className="space-y-1.5 text-xs">
                        {record.outOfHoursItems.length > 0 && (
                            <div className="bg-purple-50 border border-purple-300 rounded p-1.5 space-y-1">
                                <div className="font-semibold text-purple-800 text-[11px]">
                                    Phát sinh ngoài giờ (17h-07h): {record.outOfHoursItems.length} dòng • {record.outOfHoursTotalCost.toLocaleString('vi-VN')} đ
                                </div>
                                <div className="max-h-28 overflow-y-auto space-y-1 text-[11px]">
                                    {record.outOfHoursItems.slice(0, 5).map((o, idx) => (
                                        <div key={`${o.sourceXml}-${o.maDichVu}-${idx}`} className="bg-white/90 rounded px-1 py-0.5 border border-purple-100">
                                            <div className="font-medium text-slate-800">
                                                <Tag color="purple" className="m-0 mr-1 text-[10px] px-1">
                                                    {o.sourceXml}-N{o.maNhom}
                                                </Tag>
                                                {o.tenDichVu}
                                            </div>
                                            <div className="text-[10px] font-mono text-slate-600 mt-0.5 flex flex-wrap gap-x-2">
                                                <span className={o.violatedFields.includes('NGAY_YL') ? 'text-rose-700 font-bold' : ''}>
                                                    YL: {o.ngayYlDisplay || '-'}
                                                </span>
                                                <span className={o.violatedFields.includes('NGAY_TH_YL') ? 'text-rose-700 font-bold' : ''}>
                                                    TH: {o.ngayThYlDisplay || '-'}
                                                </span>
                                                <span className={o.violatedFields.includes('NGAY_KQ') ? 'text-rose-700 font-bold' : ''}>
                                                    KQ: {o.ngayKqDisplay || '-'}
                                                </span>
                                            </div>
                                        </div>
                                    ))}
                                    {record.outOfHoursItems.length > 5 && (
                                        <div className="text-purple-700 italic">
                                            + {record.outOfHoursItems.length - 5} dòng ngoài giờ khác...
                                        </div>
                                    )}
                                </div>
                            </div>
                        )}
                        {record.dvktItems.length > 0 && (
                            <div className="space-y-1">
                                <Tag color="blue" className="m-0 font-semibold">
                                    {record.dvktItems.length} DVKT • {record.dvktTotalCost.toLocaleString('vi-VN')} đ
                                </Tag>
                                <div className="max-h-20 overflow-y-auto space-y-0.5 text-[11px] text-slate-700">
                                    {record.dvktItems.slice(0, 4).map((d, idx) => (
                                        <div key={`${d.maDv}-${idx}`}>
                                            <Tag className="m-0 mr-1 text-[10px] px-1">N{d.maNhom}</Tag>
                                            {d.tenDv}
                                            {(d.ngayYl || d.ngayThYl || d.ngayKq) && (
                                                <span className="text-[10px] text-slate-500 font-mono ml-1">
                                                    ({d.ngayYl || '-'} | {d.ngayThYl || '-'} | {d.ngayKq || '-'})
                                                </span>
                                            )}
                                        </div>
                                    ))}
                                    {record.dvktItems.length > 4 && (
                                        <div className="text-slate-400 italic">+ {record.dvktItems.length - 4} DVKT khác...</div>
                                    )}
                                </div>
                            </div>
                        )}
                    </div>
                );
            },
        },
        {
            title: 'Lỗi vi phạm & Căn cứ TT25/2025',
            key: 'violations',
            width: 310,
            render: (_, record) => {
                if (!record.isError) {
                    return (
                        <Tag color="success" icon={<CheckCircleOutlined />}>
                            Hợp lệ TT25/2025
                        </Tag>
                    );
                }
                return (
                    <div className="space-y-1.5 text-xs">
                        <div className="flex flex-wrap gap-1">
                            {record.violations.map(v => {
                                const meta = KCB_TYPE_ERROR_META[v.type];
                                return (
                                    <Tag key={v.type} color={meta.tagColor} className="m-0 font-semibold">
                                        {meta.shortLabel}
                                    </Tag>
                                );
                            })}
                        </div>
                        {record.violations.map((v, i) => (
                            <div key={`${v.type}-${i}`} className="bg-slate-50 border border-slate-200 rounded p-1.5 text-slate-700 leading-relaxed">
                                {v.message}
                            </div>
                        ))}
                    </div>
                );
            },
        },
    ];

    const deptColumns: ColumnsType<KcbTypeDepartmentSummary> = [
        { title: 'STT', key: 'stt', width: 55, align: 'center', render: (_v, _r, i) => i + 1 },
        { title: 'Mã Khoa', dataIndex: 'maKhoa', key: 'maKhoa', width: 95, align: 'center', render: v => <Tag color="cyan">{v}</Tag> },
        { title: 'Tên Khoa', dataIndex: 'tenKhoa', key: 'tenKhoa', width: 200 },
        { title: 'Tổng HS', dataIndex: 'totalRecords', key: 'totalRecords', width: 90, align: 'center' },
        {
            title: 'Số HS lỗi',
            dataIndex: 'errorRecords',
            key: 'errorRecords',
            width: 95,
            align: 'center',
            render: (v: number) => <Text strong type={v > 0 ? 'danger' : 'success'}>{v}</Text>,
        },
        {
            title: 'Tỷ lệ đúng',
            dataIndex: 'complianceRate',
            key: 'complianceRate',
            width: 100,
            align: 'center',
            render: (v: number) => (
                <Tag color={v >= 95 ? 'green' : v >= 80 ? 'gold' : 'red'}>{v}%</Tag>
            ),
        },
        {
            title: '01 Lỗi',
            key: 't01',
            width: 70,
            align: 'center',
            render: (_, r) => r.countByType['01_INVALID_BED_OR_INPATIENT'] || 0,
        },
        {
            title: '02→05/08',
            key: 't1',
            width: 80,
            align: 'center',
            render: (_, r) => r.countByType['02_HAS_PL1_DISEASE'] || 0,
        },
        {
            title: '05/08→02',
            key: 't2',
            width: 80,
            align: 'center',
            render: (_, r) => r.countByType['05_08_NO_PL1_DISEASE'] || 0,
        },
        {
            title: '03→09',
            key: 't3',
            width: 75,
            align: 'center',
            render: (_, r) => r.countByType['03_UNDER_4H'] || 0,
        },
        {
            title: '04→09',
            key: 't4',
            width: 75,
            align: 'center',
            render: (_, r) => r.countByType['04_UNDER_4H'] || 0,
        },
        {
            title: '04 Ngoài giờ',
            key: 't5',
            width: 90,
            align: 'center',
            render: (_, r) => r.countByType['04_OVERNIGHT'] || 0,
        },
        {
            title: '05→08',
            key: 't6',
            width: 75,
            align: 'center',
            render: (_, r) => r.countByType['05_HAS_DVKT'] || 0,
        },
        {
            title: '06 Lỗi',
            key: 't06',
            width: 70,
            align: 'center',
            render: (_, r) => r.countByType['06_INVALID_FOR_HOSPITAL'] || 0,
        },
        {
            title: '07 Lỗi',
            key: 't07',
            width: 70,
            align: 'center',
            render: (_, r) => r.countByType['07_NON_DRUG_COST'] || 0,
        },
        {
            title: '08→05',
            key: 't08',
            width: 70,
            align: 'center',
            render: (_, r) => r.countByType['08_NO_DVKT'] || 0,
        },
        {
            title: '09→03',
            key: 't09',
            width: 70,
            align: 'center',
            render: (_, r) => r.countByType['09_OVER_4H_OR_BED'] || 0,
        },
    ];

    const configPanel = (
        <div className="space-y-3 text-xs">
            <Row gutter={[12, 12]}>
                {/* Khối 1: Mã 01, 02 & Chiều ngược 05/08 */}
                <Col xs={24} lg={12}>
                    <Card
                        size="small"
                        title={<span className="text-xs font-bold text-rose-700">1. Mã 01, Mã 02 & Chiều ngược 05/08 (Phụ lục I TT25)</span>}
                        className="h-full border-rose-200 bg-rose-50/30"
                    >
                        <div className="space-y-2">
                            <div className="flex items-center justify-between gap-2">
                                <span>Kiểm tra <b>Mã 01 (Khám bệnh)</b> phát sinh giường / <Text code>NGAY_VAO_NOI_TRU</Text>:</span>
                                <Switch
                                    size="small"
                                    checked={options.check01InvalidBedOrNoiTru}
                                    onChange={val => updateOption('check01InvalidBedOrNoiTru', val)}
                                />
                            </div>
                            <div className="flex items-center justify-between gap-2">
                                <span>Kiểm tra <b>Mã 01</b> khám kéo dài nhiều ngày (khác ngày &amp; ≥ 4h):</span>
                                <Switch
                                    size="small"
                                    checked={options.check01MultiDay}
                                    onChange={val => updateOption('check01MultiDay', val)}
                                />
                            </div>
                            <Divider className="my-1.5" />
                            <div className="flex items-center justify-between gap-2">
                                <span>Kiểm tra <b>Mã 02</b> có bệnh thuộc Phụ lục I TT25 (Bắt buộc 05/08):</span>
                                <Switch
                                    size="small"
                                    checked={options.check02AgainstPl1}
                                    onChange={val => updateOption('check02AgainstPl1', val)}
                                />
                            </div>
                            <div className="flex items-center justify-between gap-2">
                                <span><b>Chiều ngược lại:</b> Cảnh báo Mã <b>05 / 08</b> nhưng bệnh KHÔNG thuộc PL I TT25 (→ 02):</span>
                                <Switch
                                    size="small"
                                    checked={options.checkReverse05_08}
                                    onChange={val => updateOption('checkReverse05_08', val)}
                                />
                            </div>
                            <Divider className="my-1.5" />
                            <div className="flex flex-wrap items-center gap-3">
                                <span className="text-slate-600 font-medium">Phạm vi mã bệnh kiểm tra:</span>
                                <Tag color="blue" className="m-0">MA_BENH_CHINH (Mặc định)</Tag>
                                <Checkbox
                                    checked={options.includeMaBenhKtFor02}
                                    onChange={e => updateOption('includeMaBenhKtFor02', e.target.checked)}
                                >
                                    Cả <Text code>MA_BENH_KT</Text>
                                </Checkbox>
                                <Checkbox
                                    checked={options.includeMaBenhYhctFor02}
                                    onChange={e => updateOption('includeMaBenhYhctFor02', e.target.checked)}
                                >
                                    Cả <Text code>MA_BENH_YHCT</Text>
                                </Checkbox>
                            </div>
                        </div>
                    </Card>
                </Col>

                {/* Khối 2: Mã 03 (<4h) & Mã 04 (Ban ngày / Qua đêm) */}
                <Col xs={24} lg={12}>
                    <Card
                        size="small"
                        title={<span className="text-xs font-bold text-purple-700">2. Mã 03 (&lt; 4h → 09) & Mã 04 (Điều trị ban ngày)</span>}
                        className="h-full border-purple-200 bg-purple-50/30"
                    >
                        <div className="space-y-2">
                            <div className="flex items-center justify-between gap-2 flex-wrap">
                                <span>Kiểm tra <b>Mã 03</b> nội trú dưới 4 giờ → 09:</span>
                                <Space size={6}>
                                    <Radio.Group
                                        size="small"
                                        value={options.fourHourThresholdMode}
                                        onChange={e => updateOption('fourHourThresholdMode', e.target.value)}
                                        optionType="button"
                                        options={[
                                            { label: '< 4h (<240p)', value: 'STRICT_LT' },
                                            { label: '≤ 4h (≤240p)', value: 'LTE' },
                                        ]}
                                    />
                                    <Switch
                                        size="small"
                                        checked={options.check03Under4Hours}
                                        onChange={val => updateOption('check03Under4Hours', val)}
                                    />
                                </Space>
                            </div>
                            <div className="flex items-center justify-between gap-2">
                                <span>Kiểm tra <b>Mã 04</b> dưới 4 giờ → 09:</span>
                                <Switch
                                    size="small"
                                    checked={options.check04Under4Hours}
                                    onChange={val => updateOption('check04Under4Hours', val)}
                                />
                            </div>
                            <div className="flex items-center justify-between gap-2">
                                <span>Kiểm tra <b>Mã 04</b> lưu qua đêm / phát sinh ngoài giờ (17h → 07h sáng hôm sau):</span>
                                <Switch
                                    size="small"
                                    checked={options.check04Overnight}
                                    onChange={val => updateOption('check04Overnight', val)}
                                />
                            </div>
                            {options.check04Overnight && (
                                <div className="bg-white/80 rounded p-2 border border-purple-100 space-y-2">
                                    <div className="flex flex-wrap items-center gap-2">
                                        <span className="font-medium text-slate-700">Cách kiểm tra:</span>
                                        <Select
                                            size="small"
                                            value={options.daycareOvernightMethod}
                                            onChange={v => updateOption('daycareOvernightMethod', v)}
                                            className="w-72"
                                            options={[
                                                {
                                                    value: 'BY_OUT_OF_HOURS_ORDERS',
                                                    label: 'Quét chi phí/y lệnh ngoài giờ (XML2, XML3)',
                                                },
                                                {
                                                    value: 'BY_ADMISSION_DISCHARGE',
                                                    label: 'Cắt khoảng NGAY_VAO → NGAY_RA (17h-07h)',
                                                },
                                                { value: 'BOTH', label: 'Kết hợp cả hai cách' },
                                            ]}
                                        />
                                    </div>
                                    <div className="flex flex-wrap items-center gap-2">
                                        <span>Giờ HC:</span>
                                        <InputNumber
                                            size="small"
                                            min={5}
                                            max={10}
                                            value={options.daycareOfficeStartHour}
                                            onChange={v => updateOption('daycareOfficeStartHour', Number(v ?? 7))}
                                            className="w-14"
                                            suffix="h"
                                        />
                                        <span>→</span>
                                        <InputNumber
                                            size="small"
                                            min={15}
                                            max={21}
                                            value={options.daycareOfficeEndHour}
                                            onChange={v => updateOption('daycareOfficeEndHour', Number(v ?? 17))}
                                            className="w-14"
                                            suffix="h"
                                        />
                                        <span>Dung sai:</span>
                                        <Select
                                            size="small"
                                            value={options.daycareOvernightToleranceMinutes}
                                            onChange={v => updateOption('daycareOvernightToleranceMinutes', v)}
                                            className="w-24"
                                            options={[
                                                { value: 0, label: '0 phút' },
                                                { value: 15, label: '15 phút' },
                                                { value: 30, label: '30 phút' },
                                                { value: 60, label: '60 phút' },
                                            ]}
                                        />
                                        {(options.daycareOvernightMethod === 'BY_ADMISSION_DISCHARGE' ||
                                            options.daycareOvernightMethod === 'BOTH') && (
                                            <Select
                                                size="small"
                                                value={options.daycareOvernightMode}
                                                onChange={v => updateOption('daycareOvernightMode', v)}
                                                className="w-52"
                                                options={[
                                                    { value: 'ANY_NIGHT_WINDOW', label: 'Mọi phút trong khung 17h-07h' },
                                                    { value: 'CROSS_MIDNIGHT_OR_MULTI_DAY', label: 'Chỉ khi qua đêm (khác ngày)' },
                                                ]}
                                            />
                                        )}
                                    </div>
                                    {(options.daycareOvernightMethod === 'BY_OUT_OF_HOURS_ORDERS' ||
                                        options.daycareOvernightMethod === 'BOTH') && (
                                        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 pt-1 border-t border-purple-100">
                                            <span className="text-slate-600 font-medium">Mốc giờ quét:</span>
                                            <Checkbox
                                                checked={options.outOfHoursCheckNgayYl}
                                                onChange={e => updateOption('outOfHoursCheckNgayYl', e.target.checked)}
                                            >
                                                <Text code>NGAY_YL</Text>
                                            </Checkbox>
                                            <Checkbox
                                                checked={options.outOfHoursCheckNgayThYl}
                                                onChange={e => updateOption('outOfHoursCheckNgayThYl', e.target.checked)}
                                            >
                                                <Text code>NGAY_TH_YL</Text>
                                            </Checkbox>
                                            <Checkbox
                                                checked={options.outOfHoursCheckNgayKq}
                                                onChange={e => updateOption('outOfHoursCheckNgayKq', e.target.checked)}
                                            >
                                                <Text code>NGAY_KQ</Text>
                                            </Checkbox>
                                            <Checkbox
                                                checked={options.outOfHoursIncludeXml2Drugs}
                                                onChange={e => updateOption('outOfHoursIncludeXml2Drugs', e.target.checked)}
                                            >
                                                Thuốc XML2
                                            </Checkbox>
                                            <Checkbox
                                                checked={options.outOfHoursIncludeXml3Dvkt}
                                                onChange={e => updateOption('outOfHoursIncludeXml3Dvkt', e.target.checked)}
                                            >
                                                DVKT XML3
                                            </Checkbox>
                                            <Checkbox
                                                checked={options.outOfHoursIgnoreBedGroups}
                                                onChange={e => updateOption('outOfHoursIgnoreBedGroups', e.target.checked)}
                                            >
                                                Bỏ qua Giường (14,15)
                                            </Checkbox>
                                            <Checkbox
                                                checked={options.outOfHoursIgnoreExactMidnight}
                                                onChange={e => updateOption('outOfHoursIgnoreExactMidnight', e.target.checked)}
                                            >
                                                Bỏ qua 00:00
                                            </Checkbox>
                                        </div>
                                    )}
                                </div>
                            )}
                            <div className="flex items-center justify-between gap-2">
                                <span>Kiểm tra <b>Mã 04</b> kê nhầm giường nội trú XML3 (nhóm {options.inpatientBedGroupFor04}):</span>
                                <Space size={4}>
                                    <Select
                                        size="small"
                                        value={options.inpatientBedGroupFor04}
                                        onChange={v => updateOption('inpatientBedGroupFor04', v)}
                                        className="w-24"
                                        disabled={!options.check04InpatientBed}
                                        options={[
                                            { value: '15', label: 'Nhóm 15' },
                                            { value: '14', label: 'Nhóm 14' },
                                        ]}
                                    />
                                    <Switch
                                        size="small"
                                        checked={options.check04InpatientBed}
                                        onChange={val => updateOption('check04InpatientBed', val)}
                                    />
                                </Space>
                            </div>
                            <Divider className="my-1.5" />
                            <div className="flex items-center justify-between gap-2">
                                <span><b>Chiều ngược Mã 09:</b> Nội trú &lt; 4h nhưng nằm ≥ 4h hoặc có tiền giường (→ 03):</span>
                                <Switch
                                    size="small"
                                    checked={options.check09Over4HoursOrBed}
                                    onChange={val => updateOption('check09Over4HoursOrBed', val)}
                                />
                            </div>
                        </div>
                    </Card>
                </Col>

                {/* Khối 3: Mã 05, 06, 07, 08 */}
                <Col xs={24}>
                    <Card
                        size="small"
                        title={<span className="text-xs font-bold text-blue-700">3. Mã 05 ↔ 08 (DVKT XML3), Mã 06 &amp; Mã 07 (Nhận thuốc theo hẹn)</span>}
                        className="border-blue-200 bg-blue-50/30"
                        extra={
                            <Space size={8}>
                                <Checkbox
                                    checked={options.checkXml1DvktFallback}
                                    onChange={e => updateOption('checkXml1DvktFallback', e.target.checked)}
                                >
                                    Kiểm tra dự phòng tiền DVKT trên XML1
                                </Checkbox>
                                <Switch
                                    size="small"
                                    checked={options.check05WithDvktTo08}
                                    onChange={val => updateOption('check05WithDvktTo08', val)}
                                />
                            </Space>
                        }
                    >
                        <div className="space-y-2.5">
                            <div className="flex flex-wrap items-center gap-x-6 gap-y-2 bg-white/80 rounded p-2 border border-blue-100">
                                <Checkbox
                                    checked={options.check08WithoutDvktTo05}
                                    onChange={e => updateOption('check08WithoutDvktTo05', e.target.checked)}
                                >
                                    <b>Chiều ngược 08 → 05:</b> Kê 08 nhưng không có DVKT (chỉ khám + thuốc)
                                </Checkbox>
                                <Checkbox
                                    checked={options.check06ForGeneralHospital}
                                    onChange={e => updateOption('check06ForGeneralHospital', e.target.checked)}
                                >
                                    <b>Mã 06:</b> Cảnh báo kê nhầm lưu PKĐK khu vực / TYT tại BVĐK
                                </Checkbox>
                                <Checkbox
                                    checked={options.check07NonDrugCost}
                                    onChange={e => updateOption('check07NonDrugCost', e.target.checked)}
                                >
                                    <b>Mã 07:</b> Nhận thuốc theo hẹn phát sinh chi phí ngoài thuốc
                                </Checkbox>
                            </div>
                        {options.check05WithDvktTo08 && (
                            <div className="space-y-2">
                                <div className="flex flex-wrap items-center justify-between gap-2">
                                    <Radio.Group
                                        size="small"
                                        value={options.dvktCheckMode}
                                        onChange={e => updateOption('dvktCheckMode', e.target.value)}
                                        options={[
                                            { value: 'SELECTED_GROUPS', label: 'Chỉ tính các nhóm MA_NHOM chọn dưới đây' },
                                            { value: 'ALL_EXCEPT_EXAM', label: 'Bất kỳ dòng XML3 nào khác Tiền khám (Nhóm 13)' },
                                        ]}
                                    />
                                    <Button size="small" icon={<ReloadOutlined />} onClick={handleResetOptions}>
                                        Khôi phục mặc định
                                    </Button>
                                </div>
                                {options.dvktCheckMode === 'SELECTED_GROUPS' && (
                                    <Checkbox.Group
                                        value={options.dvktMaNhomList}
                                        onChange={vals => updateOption('dvktMaNhomList', vals as string[])}
                                        className="w-full"
                                    >
                                        <Row gutter={[8, 4]}>
                                            {allMaNhomCheckboxes.map(opt => (
                                                <Col key={opt.code} xs={12} sm={8} md={6}>
                                                    <Checkbox value={opt.code} className="text-xs">
                                                        {opt.label}
                                                    </Checkbox>
                                                </Col>
                                            ))}
                                        </Row>
                                    </Checkbox.Group>
                                )}
                                <div className="text-[11px] text-slate-500">
                                    Lưu ý: <b>Tiền khám bệnh (MA_NHOM = 13)</b> và <b>Thuốc (XML2)</b> luôn được loại trừ khỏi DVKT theo đúng quy định mã 05 (&quot;có khám bệnh và lĩnh thuốc&quot;).
                                </div>
                            </div>
                        )}
                        </div>
                    </Card>
                </Col>
            </Row>
        </div>
    );

    return (
        <Modal
            title={
                <div className="flex items-center justify-between pr-8 flex-wrap gap-2">
                    <div className="flex items-center gap-2">
                        <AuditOutlined className="text-rose-600 text-xl" />
                        <span className="font-bold text-base text-slate-800">
                            Rà soát sai sót Mã loại KCB (Thông tư 25/2025/TT-BYT)
                        </span>
                        <Tag color="blue" className="m-0">
                            {pl1Loading ? 'Đang nạp PL I...' : `${Object.keys(pl1IcdMap).length} mã bệnh PL I TT25`}
                        </Tag>
                    </div>
                    <Space wrap>
                        <DeepAuditSaveButton
                            auditType="KCB_TYPE_AUDIT"
                            selectedCount={activeSelectedKeys.length}
                            defaultCount={defaultSavableAudits.length}
                            buildPayloads={buildSavePayloads}
                            onSaved={() => setSelectedRowKeys([])}
                        />
                        {batchResult.totalErrors > 0 && filteredAudits.length !== batchResult.totalErrors && (
                            <Button
                                icon={<FileExcelOutlined />}
                                loading={exporting}
                                onClick={() => handleExportExcel('ALL_ERRORS')}
                            >
                                Xuất tất cả lỗi ({batchResult.totalErrors})
                            </Button>
                        )}
                        <Button
                            type="primary"
                            icon={<FileExcelOutlined />}
                            loading={exporting}
                            onClick={() => handleExportExcel(filteredAudits.length === 0 && batchResult.totalErrors > 0 ? 'ALL_ERRORS' : 'FILTERED')}
                            style={{ backgroundColor: '#15803d', borderColor: '#15803d' }}
                        >
                            {filteredAudits.length === 0 && batchResult.totalErrors > 0
                                ? `Xuất Excel toàn bộ lỗi (${batchResult.totalErrors})`
                                : `Xuất Excel Rà soát (${filteredAudits.length})`}
                        </Button>
                    </Space>
                </div>
            }
            open={isOpen}
            onCancel={onClose}
            width="95%"
            style={{ top: 20, maxWidth: 1500 }}
            footer={
                <div className="flex justify-between items-center">
                    <Text type="secondary" className="text-xs">
                        Cấu hình tuỳ chọn kiểm tra tự động lưu trên trình duyệt. Căn cứ: Phụ lục Mã loại KCB - Thông tư 25/2025/TT-BYT (30/06/2025).
                    </Text>
                    <Button onClick={onClose}>Đóng</Button>
                </div>
            }
            destroyOnHidden
        >
            <div className="space-y-3">
                {!isRuleActive && (
                    <Alert
                        type="warning"
                        showIcon
                        title="Quy tắc kiểm tra TT25 đang TẮT ở mục Quy tắc (/rules) — huy hiệu cảnh báo ngoài bảng chính bằng 0, nhưng bạn vẫn có thể rà soát trực tiếp tại đây."
                    />
                )}

                {Object.keys(pl1IcdMap).length === 0 && !pl1Loading && (
                    <Alert
                        type="error"
                        showIcon
                        title="Chưa tải được danh mục bệnh Phụ lục I TT25 từ cơ sở dữ liệu (0 mã). Các quy tắc kiểm tra mã 02 và 05/08 ngược tạm thời chưa khớp được danh mục ICD-10."
                    />
                )}

                {/* KPI TỔNG QUAN */}
                <Row gutter={[10, 10]}>
                    <Col xs={12} sm={6} md={3}>
                        <Card
                            size="small"
                            hoverable
                            onClick={() => handleQuickKpiClick('ALL')}
                            className={`cursor-pointer ${filterErrorType === 'ALL' ? 'border-rose-500 ring-1 ring-rose-300 bg-rose-50/40' : ''}`}
                        >
                            <Statistic
                                title={<span className="text-xs font-semibold text-slate-600">Tổng HS Vi phạm</span>}
                                value={batchResult.totalErrors}
                                suffix={<span className="text-xs text-slate-400">/ {batchResult.totalRecords}</span>}
                                styles={{ content: { color: batchResult.totalErrors > 0 ? '#dc2626' : '#16a34a', fontSize: 20, fontWeight: 700 } }}
                            />
                        </Card>
                    </Col>
                    {ERROR_TYPE_LIST.map(errType => {
                        const meta = KCB_TYPE_ERROR_META[errType];
                        const count = batchResult.countByType[errType];
                        const active = filterErrorType === errType;
                        return (
                            <Col key={errType} xs={12} sm={6} md={3}>
                                <Card
                                    size="small"
                                    hoverable
                                    onClick={() => handleQuickKpiClick(errType)}
                                    className={`cursor-pointer ${active ? 'border-blue-500 ring-1 ring-blue-300 bg-blue-50/40' : ''}`}
                                >
                                    <Statistic
                                        title={
                                            <Tooltip title={meta.label}>
                                                <span className="text-xs font-semibold text-slate-600 truncate block">
                                                    {meta.shortLabel}
                                                </span>
                                            </Tooltip>
                                        }
                                        value={count}
                                        styles={{ content: { color: count > 0 ? '#b91c1c' : '#64748b', fontSize: 19, fontWeight: 700 } }}
                                    />
                                </Card>
                            </Col>
                        );
                    })}
                </Row>

                {/* BẢNG TUỲ CHỌN CẤU HÌNH */}
                <Collapse
                    size="small"
                    defaultActiveKey={['options']}
                    items={[
                        {
                            key: 'options',
                            label: (
                                <Space>
                                    <SettingOutlined className="text-blue-600" />
                                    <span className="font-semibold text-slate-700">
                                        Tuỳ chọn kiểm tra chi tiết (Bệnh KT, Chiều ngược 05/08, Mốc 4h, Khung 17h-07h, Nhóm DVKT XML3)
                                    </span>
                                    <Tag color="geekblue" className="m-0">
                                        {options.includeMaBenhKtFor02 ? 'Chính + KT' : 'Chỉ Bệnh chính'}
                                    </Tag>
                                    <Tag color="purple" className="m-0">
                                        {options.fourHourThresholdMode === 'STRICT_LT' ? '< 4h' : '≤ 4h'}
                                    </Tag>
                                    <Tag color="blue" className="m-0">
                                        DVKT: {options.dvktCheckMode === 'ALL_EXCEPT_EXAM' ? 'Tất cả trừ 13' : `Nhóm ${options.dvktMaNhomList.join(',')}`}
                                    </Tag>
                                    <Tag color="volcano" className="m-0">
                                        04: {options.daycareOvernightMethod === 'BY_OUT_OF_HOURS_ORDERS' ? 'Quét y lệnh ngoài giờ' : options.daycareOvernightMethod === 'BY_ADMISSION_DISCHARGE' ? 'Cắt NGAY_VAO-RA' : 'Cả hai'}
                                    </Tag>
                                </Space>
                            ),
                            children: configPanel,
                        },
                    ]}
                />

                {/* TABS NỘI DUNG */}
                <Tabs
                    type="card"
                    activeKey={activeTab}
                    onChange={setActiveTab}
                    items={[
                        {
                            key: 'detail',
                            label: (
                                <span>
                                    <ExclamationCircleOutlined /> Chi tiết rà soát ({filteredAudits.length})
                                </span>
                            ),
                            children: (
                                <div className="space-y-3">
                                    {/* Thanh bộ lọc */}
                                    <div className="flex flex-wrap items-center gap-2 bg-slate-50 p-2.5 rounded border border-slate-200">
                                        <Input
                                            allowClear
                                            placeholder="Tìm MA_LK, MA_BN, Tên BN, Mã bệnh, Tên DVKT..."
                                            prefix={<SearchOutlined className="text-slate-400" />}
                                            value={searchText}
                                            onChange={e => setSearchText(e.target.value)}
                                            className="w-72"
                                        />
                                        <Select
                                            value={filterErrorType}
                                            onChange={setFilterErrorType}
                                            className="w-64"
                                            prefix={<FilterOutlined />}
                                            options={[
                                                { value: 'ALL', label: 'Tất cả loại lỗi vi phạm' },
                                                ...ERROR_TYPE_LIST.map(t => ({
                                                    value: t,
                                                    label: `${KCB_TYPE_ERROR_META[t].shortLabel} (${batchResult.countByType[t]})`,
                                                })),
                                            ]}
                                        />
                                        <Select
                                            value={filterMaLoaiKcb}
                                            onChange={setFilterMaLoaiKcb}
                                            className="w-56"
                                            options={[
                                                { value: 'ALL', label: 'Tất cả Mã loại KCB' },
                                                ...Object.entries(MA_LOAI_KCB_MAP).map(([code, name]) => ({
                                                    value: code,
                                                    label: `${code} - ${name}`,
                                                })),
                                            ]}
                                        />
                                        <Select
                                            showSearch
                                            optionFilterProp="label"
                                            value={filterDept}
                                            onChange={setFilterDept}
                                            className="w-56"
                                            options={[
                                                { value: 'ALL', label: 'Tất cả Khoa phòng' },
                                                ...departmentOptions,
                                            ]}
                                        />
                                        <DatePicker.RangePicker
                                            value={ngayRaRange}
                                            onChange={vals => setNgayRaRange(vals)}
                                            format="DD/MM/YYYY"
                                            placeholder={['Từ ngày ra', 'Đến ngày ra']}
                                            allowEmpty={[true, true]}
                                            className="w-60"
                                        />
                                        <Select
                                            showSearch
                                            optionFilterProp="label"
                                            value={filterNgayRa}
                                            onChange={setFilterNgayRa}
                                            className="w-60"
                                            options={[
                                                { value: 'ALL', label: `Tất cả Ngày ra viện (${ngayRaOptions.reduce((s, o) => s + o.count, 0)} lỗi)` },
                                                ...ngayRaOptions,
                                            ]}
                                        />
                                        <Checkbox
                                            checked={showErrorsOnly}
                                            onChange={e => setShowErrorsOnly(e.target.checked)}
                                        >
                                            Chỉ hiển thị hồ sơ vi phạm
                                        </Checkbox>
                                        {(filterErrorType !== 'ALL' || filterMaLoaiKcb !== 'ALL' || filterDept !== 'ALL' || filterNgayRa !== 'ALL' || Boolean(ngayRaRange && (ngayRaRange[0] || ngayRaRange[1])) || searchText) && (
                                            <Button size="small" icon={<ReloadOutlined />} onClick={handleResetTableFilters}>
                                                Đặt lại bộ lọc
                                            </Button>
                                        )}
                                    </div>

                                    <Table<KcbTypeRecordAudit>
                                        rowKey="maLk"
                                        rowSelection={{
                                            selectedRowKeys: activeSelectedKeys,
                                            onChange: keys => setSelectedRowKeys(keys),
                                        }}
                                        size="small"
                                        bordered
                                        tableLayout="fixed"
                                        columns={detailColumns}
                                        dataSource={filteredAudits}
                                        scroll={{ x: 1460, y: 460 }}
                                        pagination={{
                                            defaultPageSize: 15,
                                            showSizeChanger: true,
                                            pageSizeOptions: ['15', '30', '50', '100'],
                                            showTotal: (total, range) => `${range[0]}-${range[1]} / ${total} hồ sơ`,
                                        }}
                                        rowClassName={rec => (rec.isError ? 'bg-rose-50/20 hover:bg-rose-50/40' : '')}
                                    />
                                </div>
                            ),
                        },
                        {
                            key: 'kcbSummary',
                            label: (
                                <span>
                                    <AuditOutlined /> Thống kê theo Mã KCB ({batchResult.kcbCodeSummaries.length})
                                </span>
                            ),
                            children: (
                                <Table<KcbTypeCodeSummary>
                                    rowKey="maLoaiKcb"
                                    size="small"
                                    bordered
                                    tableLayout="fixed"
                                    dataSource={batchResult.kcbCodeSummaries}
                                    scroll={{ x: 1120, y: 480 }}
                                    pagination={false}
                                    columns={[
                                        {
                                            title: 'Mã KCB',
                                            dataIndex: 'maLoaiKcb',
                                            key: 'maLoaiKcb',
                                            width: 90,
                                            align: 'center',
                                            render: (code: string, row) => (
                                                <Tooltip title="Bấm để xem hồ sơ thuộc mã KCB này">
                                                    <Tag
                                                        color={row.errorRecords > 0 ? 'red' : row.totalRecords > 0 ? 'blue' : 'default'}
                                                        className="cursor-pointer font-bold font-mono"
                                                        onClick={() => {
                                                            setFilterErrorType('ALL');
                                                            setFilterMaLoaiKcb(code);
                                                            setShowErrorsOnly(row.errorRecords > 0);
                                                            setActiveTab('detail');
                                                        }}
                                                    >
                                                        {code}
                                                    </Tag>
                                                </Tooltip>
                                            ),
                                        },
                                        {
                                            title: 'Tên loại hình KCB (QĐ 130 / TT25)',
                                            dataIndex: 'tenLoaiKcb',
                                            key: 'tenLoaiKcb',
                                            width: 240,
                                        },
                                        {
                                            title: 'Tổng HS',
                                            dataIndex: 'totalRecords',
                                            key: 'totalRecords',
                                            width: 90,
                                            align: 'center',
                                            render: (v: number) => <Text strong>{v}</Text>,
                                        },
                                        {
                                            title: 'Hợp lệ',
                                            dataIndex: 'validRecords',
                                            key: 'validRecords',
                                            width: 90,
                                            align: 'center',
                                            render: (v: number) => <Text type="success">{v}</Text>,
                                        },
                                        {
                                            title: 'Vi phạm',
                                            dataIndex: 'errorRecords',
                                            key: 'errorRecords',
                                            width: 90,
                                            align: 'center',
                                            render: (v: number) => <Text strong type={v > 0 ? 'danger' : 'secondary'}>{v}</Text>,
                                        },
                                        {
                                            title: 'Tỷ lệ đúng',
                                            dataIndex: 'complianceRate',
                                            key: 'complianceRate',
                                            width: 95,
                                            align: 'center',
                                            render: (v: number, row) =>
                                                row.totalRecords > 0 ? (
                                                    <Tag color={v >= 95 ? 'green' : v >= 80 ? 'gold' : 'red'}>{v}%</Tag>
                                                ) : (
                                                    <span className="text-slate-400">-</span>
                                                ),
                                        },
                                        {
                                            title: 'Lỗi phát hiện',
                                            dataIndex: 'errorBreakdownText',
                                            key: 'errorBreakdownText',
                                            width: 210,
                                            render: (v: string) =>
                                                v ? <span className="text-xs text-rose-700 font-medium">{v}</span> : <span className="text-slate-400 text-xs">Không có lỗi</span>,
                                        },
                                        {
                                            title: 'Phạm vi quy tắc kiểm tra',
                                            dataIndex: 'auditScopeNote',
                                            key: 'auditScopeNote',
                                            width: 260,
                                            render: (v: string) => <span className="text-xs text-slate-600">{v}</span>,
                                        },
                                    ]}
                                />
                            ),
                        },
                        {
                            key: 'dept',
                            label: (
                                <span>
                                    <WarningOutlined /> Tổng hợp theo Khoa ({batchResult.departmentSummaries.length})
                                </span>
                            ),
                            children: (
                                <Table<KcbTypeDepartmentSummary>
                                    rowKey="maKhoa"
                                    size="small"
                                    bordered
                                    tableLayout="fixed"
                                    columns={deptColumns}
                                    dataSource={batchResult.departmentSummaries}
                                    scroll={{ x: 1180, y: 480 }}
                                    pagination={{
                                        defaultPageSize: 20,
                                        showSizeChanger: true,
                                    }}
                                />
                            ),
                        },
                        {
                            key: 'guide',
                            label: (
                                <span>
                                    <BookOutlined /> Quy định TT25 & Tra cứu {Object.keys(pl1IcdMap).length} bệnh Phụ lục I
                                </span>
                            ),
                            children: (
                                <div className="space-y-3">
                                    <Alert
                                        type="info"
                                        showIcon
                                        icon={<ClockCircleOutlined />}
                                        title="Tóm tắt quy tắc kiểm tra Mã loại KCB (Thông tư 25/2025/TT-BYT ngày 30/06/2025)"
                                        description={
                                            <ul className="list-disc pl-5 space-y-1 text-xs mt-1 mb-0">
                                                <li><b>Mã 01 (Khám bệnh):</b> Khám bệnh ngoại trú thông thường, không phát sinh tiền giường nội trú (<Text code>14/15</Text>) và không có <Text code>NGAY_VAO_NOI_TRU</Text>.</li>
                                                <li><b>Mã 02 (Điều trị ngoại trú):</b> Không áp dụng đối với các bệnh cần chữa trị dài ngày thuộc <b>Phụ lục I TT25/2025/TT-BYT</b> (Nếu thuộc PL I → dùng mã <b>05</b> hoặc <b>08</b>). Ngược lại, hồ sơ kê mã <b>05/08</b> nhưng bệnh không thuộc PL I → rà soát chuyển về <b>02</b>.</li>
                                                <li><b>Mã 03 (Điều trị nội trú):</b> Trường hợp thời gian điều trị nội trú <b>dưới 4 giờ</b> → bắt buộc sử dụng mã <b>09</b>.</li>
                                                <li><b>Mã 04 (Điều trị ban ngày):</b> Điều trị ban ngày trong giờ hành chính (<Text code>07:00 - 17:00</Text> tính cả buổi trưa), không phát sinh chi phí/y lệnh ngoài giờ (<Text code>17:00 - 07:00</Text> hôm sau). Không áp dụng điều trị dưới 4 giờ (<b>mã 09</b>).</li>
                                                <li><b>Mã 05 (Ngoại trú dài ngày PL I TT25, khám &amp; lĩnh thuốc):</b> Nếu có thực hiện DVKT (XN, CĐHA, chạy thận nhân tạo, PTTT...) → bắt buộc dùng mã <b>08</b>, không dùng <b>05</b>.</li>
                                                <li><b>Mã 06 (Lưu tại PKĐK khu vực / Nhà hộ sinh / TYT):</b> Cảnh báo nếu kê nhầm tại Bệnh viện đa khoa tuyến tỉnh.</li>
                                                <li><b>Mã 07 (Nhận thuốc theo hẹn):</b> Không thuộc trường hợp đi KCB, nghiêm cấm phát sinh chi phí ngoài thuốc (tiền khám, XN, CĐHA, PTTT, giường...).</li>
                                                <li><b>Mã 08 (Ngoại trú dài ngày PL I TT25, có DVKT):</b> Ngược lại với mã 05, nếu không thực hiện DVKT nào (chỉ khám + thuốc) thì dùng mã <b>05</b>; nếu không thuộc PL I → dùng <b>02</b>.</li>
                                                <li><b>Mã 09 (Điều trị nội trú dưới 04 giờ):</b> Nếu thời gian điều trị thực tế từ 4 giờ trở lên hoặc phát sinh tiền giường → phải dùng mã <b>03</b> (hoặc <b>04</b>).</li>
                                            </ul>
                                        }
                                    />
                                    <div className="flex items-center justify-between gap-2">
                                        <Input
                                            allowClear
                                            placeholder="Tra cứu nhanh mã ICD-10 hoặc tên bệnh thuộc Phụ lục I TT25..."
                                            prefix={<SearchOutlined />}
                                            value={icdSearchText}
                                            onChange={e => setIcdSearchText(e.target.value)}
                                            className="w-96"
                                        />
                                        <Badge count={pl1IcdEntries.length} overflowCount={9999} color="blue" showZero>
                                            <span className="pr-3 text-xs font-semibold text-slate-600">Kết quả tìm thấy</span>
                                        </Badge>
                                    </div>
                                    <Table
                                        rowKey="code"
                                        size="small"
                                        bordered
                                        tableLayout="fixed"
                                        scroll={{ y: 340 }}
                                        dataSource={pl1IcdEntries}
                                        pagination={{ defaultPageSize: 20, showSizeChanger: true }}
                                        columns={[
                                            {
                                                title: 'STT',
                                                key: 'stt',
                                                width: 60,
                                                align: 'center',
                                                render: (_v, _r, idx) => idx + 1,
                                            },
                                            {
                                                title: 'Mã ICD-10',
                                                dataIndex: 'code',
                                                key: 'code',
                                                width: 130,
                                                align: 'center',
                                                render: (v: string) => <Tag color="blue" className="font-mono font-bold">{v}</Tag>,
                                            },
                                            {
                                                title: 'Tên bệnh theo Phụ lục I TT25/2025/TT-BYT',
                                                dataIndex: 'name',
                                                key: 'name',
                                            },
                                        ]}
                                    />
                                </div>
                            ),
                        },
                    ]}
                />
            </div>
        </Modal>
    );
}

