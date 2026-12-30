'use client';

import React, { useState, useMemo, useEffect } from 'react';
import {
    Modal, Table, Tag, Card, Row, Col, Statistic, Select, Input, DatePicker,
    Button, Space, Tooltip, Badge, Alert, Typography, Spin, message, Checkbox, Tabs
} from 'antd';
import {
    FileExcelOutlined, SearchOutlined, CheckCircleOutlined,
    CloseCircleOutlined, WarningOutlined, FilterOutlined,
    ReloadOutlined, DesktopOutlined, ToolOutlined, InfoCircleOutlined
} from '@ant-design/icons';
import type { ColumnsType } from 'antd/es/table';
import ExcelJS from 'exceljs';
import { saveAs } from 'file-saver';
import dayjs from 'dayjs';

import {
    MachineAuditItem,
    MachineAuditSummary,
    TraKqSauExemptionMode,
    auditMachineRecords
} from './machineAuditCalculator';
import { MachineCatalogItem, RequiredServiceItem } from '@/app/api/xml-checker/machine-audit-data/route';
import type { ValidationRule } from '@/lib/validation';
import DeepAuditSaveButton from './DeepAuditSaveButton';
import {
    NgayRaRange,
    filterRecordsByNgayRaRange,
    buildRecordLookupMap,
    getMachineAuditRowKey,
    mapMachineItemsToXmlErrors,
    extractXmlDateKey,
    buildNgayRaFilterOptions
} from './deepAuditUtils';

const { Text } = Typography;

interface MachineAuditModalProps {
    isOpen: boolean;
    onClose: () => void;
    records: any[];
    departments?: Record<string, string>;
    rules?: ValidationRule[];
    onSelectRecord?: (record: any) => void;
}

export default function MachineAuditModal({
    isOpen,
    onClose,
    records,
    departments = {},
    rules = [],
    onSelectRecord
}: MachineAuditModalProps) {
    const [loading, setLoading] = useState<boolean>(false);
    const [mau06List, setMau06List] = useState<MachineCatalogItem[]>([]);
    const [requiredServiceCodes, setRequiredServiceCodes] = useState<Set<string>>(new Set());
    const [requiredServices, setRequiredServices] = useState<RequiredServiceItem[]>([]);
    const [traKqSauServiceCodes, setTraKqSauServiceCodes] = useState<Set<string>>(new Set());

    // Tabs & Filters
    const [activeTab, setActiveTab] = useState<'ERRORS' | 'TRA_KQ_SAU'>('ERRORS');
    const [filterErrorType, setFilterErrorType] = useState<string>('ALL');
    const [filterXml4Status, setFilterXml4Status] = useState<string>('ALL');
    const [filterDept, setFilterDept] = useState<string>('ALL');
    const [ngayRaRange, setNgayRaRange] = useState<NgayRaRange>(null);
    const [filterNgayRa, setFilterNgayRa] = useState<string>('ALL');
    const [selectedRowKeys, setSelectedRowKeys] = useState<React.Key[]>([]);
    const [searchText, setSearchText] = useState<string>('');

    // Tùy chọn xử lý khoảng trắng mã máy
    const [trimEnds, setTrimEnds] = useState<boolean>(false);
    const [removeMiddle, setRemoveMiddle] = useState<boolean>(false);

    // Tùy chọn đồng bộ điều kiện lọc & trạng thái từ Cấu hình Quy tắc (/rules)
    const [applyRules, setApplyRules] = useState<boolean>(true);
    // Chế độ xử lý DV Mẫu 05 có Trả KQ sau (mặc định đối chiếu XML4: có giá trị -> Tab 1, rỗng -> Tab 2)
    const [traKqSauMode, setTraKqSauMode] = useState<TraKqSauExemptionMode>(() => {
        if (typeof window !== 'undefined') {
            const saved = window.localStorage.getItem('xml_checker_machine_tra_kq_sau_mode_v2');
            if (saved === 'XML4_BASED' || saved === 'ALL_TRA_KQ_SAU' || saved === 'ONLY_AFTER_DISCHARGE' || saved === 'NONE') {
                return saved;
            }
        }
        return 'XML4_BASED';
    });

    const handleChangeTraKqSauMode = (val: TraKqSauExemptionMode) => {
        setTraKqSauMode(val);
        if (typeof window !== 'undefined') {
            window.localStorage.setItem('xml_checker_machine_tra_kq_sau_mode_v2', val);
        }
    };

    // Lấy cấu hình 2 quy tắc mã máy từ trang /rules
    const mau06Rule = useMemo(() => {
        const matches = rules.filter(r =>
            r.id === 'rule_mau06_machine_catalog_audit' ||
            r.code?.includes('Mau06_MA_MAY')
        );
        return matches.find(r => r.active) || matches[0];
    }, [rules]);

    const mau05Rule = useMemo(() => {
        const matches = rules.filter(r =>
            r.id === '1768445961548' ||
            r.code?.includes('Mau05_REQUIRE_MACHINE')
        );
        return matches.find(r => r.active) || matches[0];
    }, [rules]);

    // 1. Tải danh mục Mẫu 06 và dịch vụ Mẫu 05 bắt buộc mã máy
    const fetchCatalogData = async () => {
        try {
            setLoading(true);
            const res = await fetch('/api/xml-checker/machine-audit-data');
            const data = await res.json();
            if (data.success) {
                setMau06List(data.mau06List || []);
                setRequiredServiceCodes(new Set(data.requiredServiceCodes || []));
                setRequiredServices(data.requiredServices || []);
                setTraKqSauServiceCodes(new Set(data.traKqSauServiceCodes || []));
            } else {
                message.error('Không thể tải danh mục Mẫu 06 & Mẫu 05.');
            }
        } catch (error) {
            console.error('Lỗi tải danh mục Mẫu 06:', error);
            message.error('Có lỗi xảy ra khi nạp danh mục máy Mẫu 06.');
        } finally {
            setLoading(false);
        }
    };

    useEffect(() => {
        if (isOpen && mau06List.length === 0) {
            fetchCatalogData();
        }
    }, [isOpen]);

    // 1.5 Lọc hồ sơ đầu vào theo khoảng ngày ra viện (XML1.NGAY_RA)
    const dateFilteredRecords = useMemo(
        () => filterRecordsByNgayRaRange(records, ngayRaRange),
        [records, ngayRaRange]
    );

    const recordLookupMap = useMemo(
        () => buildRecordLookupMap(dateFilteredRecords),
        [dateFilteredRecords]
    );

    // 2. Chạy đối soát toàn bộ hồ sơ (kết quả đã được sắp xếp MA_LK -> MA_BN -> NGAY_YL -> MA_DICH_VU)
    const auditResult = useMemo(() => {
        if (!isOpen || dateFilteredRecords.length === 0) {
            return {
                items: [] as MachineAuditItem[],
                traKqSauItems: [] as MachineAuditItem[],
                summary: {
                    totalXml3Scanned: 0,
                    totalErrors: 0,
                    totalNotInMau06: 0,
                    totalMissingRequired: 0,
                    totalSkippedTraKqSau: 0,
                    totalWithSuggestions: 0,
                    totalHosoAffected: 0
                } as MachineAuditSummary
            };
        }
        return auditMachineRecords(dateFilteredRecords, mau06List, requiredServiceCodes, departments, {
            trimEnds,
            removeMiddle,
            applyRules,
            mau06Rule,
            mau05Rule,
            requiredServices,
            traKqSauServiceCodes,
            traKqSauMode
        });
    }, [dateFilteredRecords, mau06List, requiredServiceCodes, requiredServices, traKqSauServiceCodes, departments, isOpen, trimEnds, removeMiddle, applyRules, traKqSauMode, mau06Rule, mau05Rule]);

    const { items: allAuditItems, traKqSauItems, summary } = auditResult;
    const currentTabSourceItems = activeTab === 'ERRORS' ? allAuditItems : traKqSauItems;

    // 3. Danh sách các khoa xuất hiện trong tab đang xem
    const departmentOptions = useMemo(() => {
        const set = new Set<string>();
        currentTabSourceItems.forEach(item => {
            if (item.maKhoa) set.add(item.maKhoa);
        });
        return Array.from(set).map(k => ({
            value: k,
            label: `${k} - ${departments[k] || k}`
        }));
    }, [currentTabSourceItems, departments]);

    // Danh sách các Ngày ra viện xuất hiện trong tab đang xem (kèm đếm số dòng)
    const ngayRaOptions = useMemo(
        () => buildNgayRaFilterOptions(
            currentTabSourceItems,
            item => item.ngayRa,
            activeTab === 'ERRORS' ? 'dòng lỗi' : 'dòng'
        ),
        [currentTabSourceItems, activeTab]
    );

    // 4. Lọc dữ liệu dùng chung cho cả 2 tab
    const applyCommonFilters = (items: MachineAuditItem[], isErrorTab: boolean) => {
        return items.filter(item => {
            if (isErrorTab) {
                if (filterErrorType === 'NOT_IN_MAU06' && item.errorType !== 'NOT_IN_MAU06') return false;
                if (filterErrorType === 'MISSING_REQUIRED' && item.errorType !== 'MISSING_REQUIRED') return false;
                if (filterErrorType === 'TRA_KQ_SAU_HAS_XML4' && !(item.isTraKqSauService && item.xml4HasResult)) return false;
                if (filterErrorType === 'HAS_SUGGESTION' && !item.suggestedMaMay) return false;
                if (filterErrorType === 'NO_SUGGESTION' && item.suggestedMaMay) return false;
            } else {
                if (filterXml4Status === 'XML4_EMPTY' && (!item.xml4HasRecord || item.xml4HasResult)) return false;
                if (filterXml4Status === 'NO_XML4_ROW' && item.xml4HasRecord) return false;
                if (filterXml4Status === 'XML4_HAS_RESULT' && !item.xml4HasResult) return false;
            }

            if (filterDept !== 'ALL' && item.maKhoa !== filterDept) return false;
            if (filterNgayRa !== 'ALL' && extractXmlDateKey(item.ngayRa) !== filterNgayRa) return false;

            if (searchText.trim()) {
                const s = searchText.toLowerCase().trim();
                const matchLk = item.maLk.toLowerCase().includes(s);
                const matchBn = item.maBn.toLowerCase().includes(s);
                const matchHoTen = item.hoTen.toLowerCase().includes(s);
                const matchDv = item.maDichVu.toLowerCase().includes(s) || item.tenDichVu.toLowerCase().includes(s) || item.maNhom.toLowerCase().includes(s) || item.maLoaiRv.toLowerCase().includes(s) || item.tenLoaiRv.toLowerCase().includes(s) || item.maKhoaXml3.toLowerCase().includes(s) || item.maKhoa.toLowerCase().includes(s) || item.tenKhoa.toLowerCase().includes(s);
                const matchMayXml = item.maMayXml.toLowerCase().includes(s);
                const matchMayDeXuat = item.suggestedMaMay.toLowerCase().includes(s) || item.suggestedTenTb.toLowerCase().includes(s) || item.suggestedTenBv.toLowerCase().includes(s) || item.suggestedKyHieu.toLowerCase().includes(s);
                const matchDates = item.ngayThYlFormatted.toLowerCase().includes(s) || item.ngayKqFormatted.toLowerCase().includes(s);
                const matchXml4 = (item.xml4ResultText || '').toLowerCase().includes(s);
                if (!matchLk && !matchBn && !matchHoTen && !matchDv && !matchMayXml && !matchMayDeXuat && !matchDates && !matchXml4) {
                    return false;
                }
            }

            return true;
        });
    };

    const filteredItems = useMemo(
        () => applyCommonFilters(allAuditItems, true),
        [allAuditItems, filterErrorType, filterDept, filterNgayRa, searchText]
    );

    const filteredTraKqSauItems = useMemo(
        () => applyCommonFilters(traKqSauItems, false),
        [traKqSauItems, filterXml4Status, filterDept, filterNgayRa, searchText]
    );

    const displayedItems = activeTab === 'ERRORS' ? filteredItems : filteredTraKqSauItems;

    const displayedKeyMap = useMemo(() => {
        const map = new Map<string, MachineAuditItem>();
        displayedItems.forEach(item => map.set(getMachineAuditRowKey(item), item));
        return map;
    }, [displayedItems]);

    const activeSelectedKeys = useMemo(
        () => selectedRowKeys.filter(k => displayedKeyMap.has(String(k))),
        [selectedRowKeys, displayedKeyMap]
    );

    useEffect(() => {
        setSelectedRowKeys([]);
        setFilterNgayRa('ALL');
    }, [activeTab, ngayRaRange, isOpen]);

    const buildSavePayloads = () => {
        const targets = activeSelectedKeys.length > 0
            ? activeSelectedKeys.map(k => displayedKeyMap.get(String(k))).filter((x): x is MachineAuditItem => Boolean(x))
            : displayedItems;
        return mapMachineItemsToXmlErrors(targets, recordLookupMap, departments, activeTab === 'TRA_KQ_SAU');
    };

    // 5. Thống kê theo Khoa để xuất sheet tổng hợp
    const departmentSummaries = useMemo(() => {
        const map = new Map<string, {
            maKhoa: string;
            tenKhoa: string;
            totalErrors: number;
            notInMau06Count: number;
            missingCount: number;
            suggestedCount: number;
            affectedLks: Set<string>;
        }>();

        allAuditItems.forEach(item => {
            const k = item.maKhoa || 'KHONG_XAC_DINH';
            let dept = map.get(k);
            if (!dept) {
                dept = {
                    maKhoa: k,
                    tenKhoa: departments[k] || item.tenKhoa || k,
                    totalErrors: 0,
                    notInMau06Count: 0,
                    missingCount: 0,
                    suggestedCount: 0,
                    affectedLks: new Set()
                };
                map.set(k, dept);
            }
            dept.totalErrors++;
            if (item.errorType === 'NOT_IN_MAU06') dept.notInMau06Count++;
            if (item.errorType === 'MISSING_REQUIRED') dept.missingCount++;
            if (item.suggestedMaMay) dept.suggestedCount++;
            dept.affectedLks.add(item.maLk);
        });

        return Array.from(map.values()).sort((a, b) => b.totalErrors - a.totalErrors);
    }, [allAuditItems, departments]);

    // 6. XUẤT EXCEL CHUYÊN NGHIỆP BẰNG EXCELJS (ĐÃ SẮP XẾP CHUẨN MA_LK -> MA_BN -> NGAY_YL -> MA_DICH_VU)
    const handleExportExcel = async () => {
        if (allAuditItems.length === 0 && traKqSauItems.length === 0) {
            message.warning('Không có dòng dữ liệu mã máy nào để xuất Excel.');
            return;
        }

        const workbook = new ExcelJS.Workbook();
        workbook.creator = 'HTQLBV - XML Checker';
        workbook.created = new Date();

        // Helper tạo Sheet chi tiết các dòng lỗi mã máy với đầy đủ thông tin ngày vào, ngày ra
        const buildDetailWorksheet = (
            wb: ExcelJS.Workbook,
            sheetTitle: string,
            items: MachineAuditItem[],
            headerColorHex: string = 'FF1E3A8A'
        ) => {
            // Excel giới hạn tên sheet tối đa 31 ký tự và cấm các ký tự đặc biệt: \ / ? * [ ] :
            const cleanSheetName = sheetTitle.replace(/[\\/?*\[\]:]/g, '_').substring(0, 31);
            const ws = wb.addWorksheet(cleanSheetName);

            ws.columns = [
                { header: 'STT', key: 'stt', width: 8 },
                { header: 'Mã LK', key: 'maLk', width: 14 },
                { header: 'Mã BN', key: 'maBn', width: 14 },
                { header: 'Họ và tên', key: 'hoTen', width: 22 },
                { header: 'Ngày vào (XML1)', key: 'ngayVao', width: 18 },
                { header: 'Ngày ra (XML1)', key: 'ngayRa', width: 18 },
                { header: 'Mã loại RV (XML1)', key: 'maLoaiRv', width: 15 },
                { header: 'Ngày Y lệnh', key: 'ngayYl', width: 18 },
                { header: 'Ngày TH YL (XML3)', key: 'ngayThYl', width: 18 },
                { header: 'Ngày KQ (XML3)', key: 'ngayKq', width: 18 },
                { header: 'Mã nhóm (XML3)', key: 'maNhom', width: 14 },
                { header: 'Mã dịch vụ', key: 'maDichVu', width: 14 },
                { header: 'Tên dịch vụ kỹ thuật', key: 'tenDichVu', width: 36 },
                { header: 'Mã khoa (XML3)', key: 'maKhoa', width: 15 },
                { header: 'Tên khoa phòng', key: 'tenKhoa', width: 24 },
                { header: 'Mã máy ở XML', key: 'maMayXml', width: 28 },
                { header: 'Trạng thái vi phạm', key: 'errorLabel', width: 36 },
                { header: 'Kết quả XML4', key: 'xml4ResultText', width: 34 },
                { header: 'Mã máy đề xuất (Mẫu 06)', key: 'suggestedMaMay', width: 26 },
                { header: 'Tên thiết bị đề xuất', key: 'suggestedTenTb', width: 32 },
                { header: 'Tên BV (Mẫu 06)', key: 'suggestedTenBv', width: 28 },
                { header: 'Ký hiệu / Serial (Mẫu 06)', key: 'suggestedKyHieu', width: 24 },
                { header: 'Căn cứ đề xuất', key: 'suggestedReason', width: 32 },
                { header: 'Số lượng', key: 'soLuong', width: 10 },
                { header: 'Đơn giá', key: 'donGia', width: 14 },
                { header: 'Thành tiền', key: 'thanhTien', width: 16 }
            ];

            // Header styling
            const headerRow = ws.getRow(1);
            headerRow.font = { bold: true, color: { argb: 'FFFFFFFF' }, size: 11 };
            headerRow.fill = {
                type: 'pattern',
                pattern: 'solid',
                fgColor: { argb: headerColorHex }
            };
            headerRow.alignment = { vertical: 'middle', horizontal: 'center', wrapText: true };
            headerRow.height = 32;

            // Thêm từng dòng dữ liệu (Dữ liệu đã được sắp xếp MA_LK -> MA_BN -> NGAY_YL -> MA_DICH_VU)
            items.forEach((item, idx) => {
                const row = ws.addRow({
                    stt: idx + 1,
                    maLk: item.maLk,
                    maBn: item.maBn,
                    hoTen: item.hoTen,
                    ngayVao: item.ngayVaoFormatted || item.ngayVao,
                    ngayRa: item.ngayRaFormatted || item.ngayRa,
                    maLoaiRv: item.maLoaiRv || '',
                    ngayYl: item.ngayYlFormatted || item.ngayYl,
                    ngayThYl: item.ngayThYlFormatted || item.ngayThYl || '',
                    ngayKq: item.ngayKqFormatted || item.ngayKq || '',
                    maNhom: item.maNhom || '',
                    maDichVu: item.maDichVu,
                    tenDichVu: item.tenDichVu,
                    maKhoa: item.maKhoaXml3 || item.maKhoa,
                    tenKhoa: item.tenKhoa,
                    maMayXml: item.maMayXml || '(Để trống)',
                    errorLabel: item.errorLabel,
                    xml4ResultText: item.isTraKqSauService
                        ? (item.xml4HasResult
                            ? item.xml4ResultText
                            : (item.xml4HasRecord ? '(XML4 rỗng - Chờ KQ)' : '(Chưa có dòng XML4)'))
                        : '',
                    suggestedMaMay: item.suggestedMaMay || '(Chưa có)',
                    suggestedTenTb: item.suggestedTenTb || '',
                    suggestedTenBv: item.suggestedTenBv || '',
                    suggestedKyHieu: item.suggestedKyHieu || '',
                    suggestedReason: item.suggestedReason || '',
                    soLuong: item.soLuong,
                    donGia: item.donGia,
                    thanhTien: item.thanhTien
                });

                // Định dạng alignment
                row.getCell('stt').alignment = { horizontal: 'center' };
                row.getCell('maLk').alignment = { horizontal: 'center' };
                row.getCell('maBn').alignment = { horizontal: 'center' };
                row.getCell('ngayVao').alignment = { horizontal: 'center' };
                row.getCell('ngayRa').alignment = { horizontal: 'center' };
                row.getCell('maLoaiRv').alignment = { horizontal: 'center' };
                row.getCell('ngayYl').alignment = { horizontal: 'center' };
                row.getCell('ngayThYl').alignment = { horizontal: 'center' };
                row.getCell('ngayKq').alignment = { horizontal: 'center' };
                row.getCell('maNhom').alignment = { horizontal: 'center' };
                row.getCell('maDichVu').alignment = { horizontal: 'center' };
                row.getCell('maKhoa').alignment = { horizontal: 'center' };
                row.getCell('maMayXml').alignment = { horizontal: 'center', wrapText: true };
                row.getCell('errorLabel').alignment = { vertical: 'middle', wrapText: true };
                row.getCell('xml4ResultText').alignment = { vertical: 'middle', wrapText: true };
                row.getCell('suggestedMaMay').alignment = { horizontal: 'center', wrapText: true };
                row.getCell('soLuong').numFmt = '#,##0.00';
                row.getCell('donGia').numFmt = '#,##0';
                row.getCell('thanhTien').numFmt = '#,##0';

                // Tô màu cảnh báo vi phạm
                if (item.errorType === 'NOT_IN_MAU06') {
                    row.getCell('maMayXml').font = { color: { argb: 'FFDC2626' }, bold: true };
                    row.getCell('errorLabel').fill = {
                        type: 'pattern',
                        pattern: 'solid',
                        fgColor: { argb: 'FFFEE2E2' } // Light red
                    };
                } else {
                    row.getCell('maMayXml').font = { color: { argb: 'FFD97706' }, italic: true };
                    row.getCell('errorLabel').fill = {
                        type: 'pattern',
                        pattern: 'solid',
                        fgColor: { argb: 'FFFEF3C7' } // Light yellow
                    };
                }

                // Tô màu xanh cho các dòng có đề xuất mã máy thành công
                if (item.suggestedMaMay) {
                    row.getCell('suggestedMaMay').font = { color: { argb: 'FF047857' }, bold: true };
                    row.getCell('suggestedMaMay').fill = {
                        type: 'pattern',
                        pattern: 'solid',
                        fgColor: { argb: 'FFD1FAE5' } // Light green
                    };
                }

                // Border mỏng
                row.eachCell({ includeEmpty: true }, cell => {
                    cell.border = {
                        top: { style: 'thin', color: { argb: 'FFE5E7EB' } },
                        bottom: { style: 'thin', color: { argb: 'FFE5E7EB' } },
                        left: { style: 'thin', color: { argb: 'FFE5E7EB' } },
                        right: { style: 'thin', color: { argb: 'FFE5E7EB' } }
                    };
                });
            });
        };

        // -------------------------------------------------------------
        // Sheet 1: Tất cả lỗi mã máy XML3 (kèm thông tin Ngày vào, Ngày ra)
        // -------------------------------------------------------------
        if (allAuditItems.length > 0) {
            buildDetailWorksheet(workbook, 'Tất cả lỗi mã máy', allAuditItems, 'FF1E3A8A');
        }

        // Sheet riêng cho danh sách Theo dõi DV Trả KQ sau (XML4) nếu có
        if (traKqSauItems.length > 0) {
            buildDetailWorksheet(workbook, 'DV Tra KQ sau (XML4)', traKqSauItems, 'FF7C3AED');
        }

        // -------------------------------------------------------------
        // Sheet 2: Tổng hợp lỗi theo Khoa phòng
        // -------------------------------------------------------------
        const wsDept = workbook.addWorksheet('Tổng hợp lỗi theo Khoa');
        wsDept.columns = [
            { header: 'STT', key: 'stt', width: 8 },
            { header: 'Mã Khoa', key: 'maKhoa', width: 14 },
            { header: 'Tên Khoa Phòng', key: 'tenKhoa', width: 28 },
            { header: 'Số hồ sơ lỗi', key: 'hosoCount', width: 16 },
            { header: 'Tổng dòng lỗi XML3', key: 'totalErrors', width: 20 },
            { header: 'Mã máy ngoài Mẫu 06', key: 'notInMau06Count', width: 22 },
            { header: 'Thiếu mã máy bắt buộc', key: 'missingCount', width: 22 },
            { header: 'Số dòng đã đề xuất', key: 'suggestedCount', width: 20 },
            { header: 'Tỷ lệ đề xuất (%)', key: 'rate', width: 18 }
        ];

        const deptHeader = wsDept.getRow(1);
        deptHeader.font = { bold: true, color: { argb: 'FFFFFFFF' } };
        deptHeader.fill = {
            type: 'pattern',
            pattern: 'solid',
            fgColor: { argb: 'FF0284C7' }
        };
        deptHeader.height = 28;

        departmentSummaries.forEach((d, idx) => {
            const rate = d.totalErrors > 0 ? Math.round((d.suggestedCount / d.totalErrors) * 100) : 0;
            const r = wsDept.addRow({
                stt: idx + 1,
                maKhoa: d.maKhoa,
                tenKhoa: d.tenKhoa,
                hosoCount: d.affectedLks.size,
                totalErrors: d.totalErrors,
                notInMau06Count: d.notInMau06Count,
                missingCount: d.missingCount,
                suggestedCount: d.suggestedCount,
                rate: `${rate}%`
            });
            r.alignment = { vertical: 'middle' };
            r.getCell('stt').alignment = { horizontal: 'center' };
            r.getCell('maKhoa').alignment = { horizontal: 'center' };
            r.getCell('hosoCount').alignment = { horizontal: 'right' };
            r.getCell('totalErrors').alignment = { horizontal: 'right' };
            r.getCell('notInMau06Count').alignment = { horizontal: 'right' };
            r.getCell('missingCount').alignment = { horizontal: 'right' };
            r.getCell('suggestedCount').alignment = { horizontal: 'right' };
            r.getCell('rate').alignment = { horizontal: 'center' };

            r.eachCell({ includeEmpty: true }, cell => {
                cell.border = {
                    top: { style: 'thin', color: { argb: 'FFE5E7EB' } },
                    bottom: { style: 'thin', color: { argb: 'FFE5E7EB' } },
                    left: { style: 'thin', color: { argb: 'FFE5E7EB' } },
                    right: { style: 'thin', color: { argb: 'FFE5E7EB' } }
                };
            });
        });

        // -------------------------------------------------------------
        // Sheet 3+: Từng Sheet chi tiết lọc theo NGAY_RA (ngày ra viện BN)
        // -------------------------------------------------------------
        const itemsByNgayRa = new Map<string, MachineAuditItem[]>();
        allAuditItems.forEach(item => {
            const d = item.ngayRaDateOnly || 'Khong_Xac_Dinh';
            if (!itemsByNgayRa.has(d)) {
                itemsByNgayRa.set(d, []);
            }
            itemsByNgayRa.get(d)!.push(item);
        });

        // Sắp xếp ngày ra tăng dần theo trình tự thời gian
        const sortedNgayRaList = Array.from(itemsByNgayRa.keys()).sort((a, b) => {
            const partsA = a.split('-');
            const partsB = b.split('-');
            if (partsA.length === 3 && partsB.length === 3) {
                const da = `${partsA[2]}${partsA[1]}${partsA[0]}`;
                const db = `${partsB[2]}${partsB[1]}${partsB[0]}`;
                return da.localeCompare(db);
            }
            return a.localeCompare(b);
        });

        sortedNgayRaList.forEach(dateStr => {
            const items = itemsByNgayRa.get(dateStr) || [];
            const sheetName = `Ra ${dateStr}`;
            // Header màu xanh Teal trang nhã cho các sheet theo ngày ra viện
            buildDetailWorksheet(workbook, sheetName, items, 'FF0D9488');
        });

        const buffer = await workbook.xlsx.writeBuffer();
        const blob = new Blob([buffer], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
        saveAs(blob, `DoiSoat_MaMay_XML_${dayjs().format('YYYYMMDD_HHmmss')}.xlsx`);
        message.success('Đã xuất file Excel đối soát mã máy thành công!');
    };

    // Columns cho Table
    const columns: ColumnsType<MachineAuditItem> = [
        {
            title: 'STT',
            dataIndex: 'stt',
            key: 'stt',
            width: 60,
            align: 'center',
            render: (val: number) => <span className="text-slate-500 font-medium">{val}</span>
        },
        {
            title: 'Mã LK / Bệnh nhân',
            key: 'maLk',
            width: 170,
            render: (_: any, r: MachineAuditItem) => (
                <div>
                    <div className="font-semibold text-blue-600 flex items-center gap-1">
                        <span>{r.maLk}</span>
                    </div>
                    <div className="text-xs text-slate-500">
                        Mã BN: <span className="font-medium text-slate-700">{r.maBn}</span>
                    </div>
                    <div className="text-xs text-slate-800 font-medium truncate" title={r.hoTen}>
                        {r.hoTen}
                    </div>
                </div>
            )
        },
        {
            title: 'Thời gian Vào - Ra (XML1)',
            key: 'thoiGianVaoRa',
            width: 160,
            render: (_: any, r: MachineAuditItem) => (
                <div className="text-xs">
                    <div>
                        <span className="text-slate-400">Vào: </span>
                        <span className="text-slate-700 font-mono">{r.ngayVaoFormatted || '--'}</span>
                    </div>
                    <div className="mt-0.5">
                        <span className="text-slate-400">Ra: </span>
                        <span className="text-emerald-700 font-mono font-medium">{r.ngayRaFormatted || '--'}</span>
                    </div>
                </div>
            )
        },
        {
            title: 'Mã loại RV (XML1)',
            key: 'maLoaiRv',
            width: 135,
            align: 'center',
            render: (_: any, r: MachineAuditItem) => {
                if (!r.maLoaiRv) return <span className="text-slate-400 text-xs">--</span>;
                return (
                    <Tooltip title={r.tenLoaiRv || `Mã loại RV: ${r.maLoaiRv}`}>
                        <div className="text-center">
                            <Tag color="purple" className="font-mono font-semibold m-0">
                                {r.maLoaiRv}
                            </Tag>
                            {r.tenLoaiRv && (
                                <div className="text-[11px] text-slate-600 mt-0.5 truncate max-w-[120px]">
                                    {r.tenLoaiRv}
                                </div>
                            )}
                        </div>
                    </Tooltip>
                );
            }
        },
        {
            title: 'Ngày Y lệnh',
            dataIndex: 'ngayYlFormatted',
            key: 'ngayYlFormatted',
            width: 140,
            align: 'center',
            render: (val: string, r: MachineAuditItem) => (
                <span className="text-slate-700 text-xs font-mono">
                    {val || r.ngayYl}
                </span>
            )
        },
        {
            title: 'Ngày TH YL (XML3)',
            dataIndex: 'ngayThYlFormatted',
            key: 'ngayThYlFormatted',
            width: 140,
            align: 'center',
            render: (val: string, r: MachineAuditItem) => {
                const display = val || r.ngayThYl;
                return display ? (
                    <span className="text-slate-700 text-xs font-mono">{display}</span>
                ) : (
                    <span className="text-slate-400 text-xs">--</span>
                );
            }
        },
        {
            title: 'Ngày KQ (XML3)',
            dataIndex: 'ngayKqFormatted',
            key: 'ngayKqFormatted',
            width: 145,
            align: 'center',
            render: (val: string, r: MachineAuditItem) => {
                const display = val || r.ngayKq;
                if (!display) {
                    return <span className="text-slate-400 text-xs">--</span>;
                }
                return (
                    <Tooltip
                        title={
                            r.isTraKqSauService
                                ? 'Dịch vụ có bật tùy chọn Trả kết quả sau ngày RV (Mẫu 05)'
                                : r.isKqAfterRa
                                  ? 'NGAY_KQ sau NGAY_RA nhưng dịch vụ KHÔNG bật Trả KQ sau trong Mẫu 05'
                                  : undefined
                        }
                    >
                        <div className="flex flex-col items-center gap-0.5">
                            <span className="text-slate-700 text-xs font-mono">{display}</span>
                            {r.isKqAfterRa && (
                                <Tag color={r.isTraKqSauService ? 'cyan' : 'volcano'} className="text-[10px] m-0 px-1 py-0 leading-tight">
                                    Sau ngày RV
                                </Tag>
                            )}
                        </div>
                    </Tooltip>
                );
            }
        },
        {
            title: 'Dịch vụ kỹ thuật (XML3)',
            key: 'dichVu',
            width: 240,
            render: (_: any, r: MachineAuditItem) => (
                <div>
                    <div className="text-xs font-semibold text-slate-800">{r.tenDichVu}</div>
                    <div className="text-xs text-slate-500 font-mono mt-0.5">
                        Mã DV: <span className="text-blue-700 font-medium">{r.maDichVu}</span>
                    </div>
                    <div className="text-xs text-slate-500 mt-0.5">
                        Khoa: <span className="text-slate-700">{r.tenKhoa || r.maKhoa}</span>
                    </div>
                    {r.isTraKqSauService && (
                        <div className="mt-1">
                            {r.xml4HasResult ? (
                                <Tooltip title={r.xml4ResultText}>
                                    <Tag color="volcano" className="text-[11px] whitespace-normal break-words h-auto py-0.5 m-0 max-w-full">
                                        XML4 có KQ: {r.xml4ResultText}
                                    </Tag>
                                </Tooltip>
                            ) : (
                                <Tag color="purple" className="text-[11px] m-0">
                                    {r.xml4HasRecord ? 'Trả KQ sau • XML4 rỗng' : 'Trả KQ sau • Chưa có XML4'}
                                </Tag>
                            )}
                        </div>
                    )}
                </div>
            )
        },
        {
            title: 'Mã nhóm (XML3)',
            dataIndex: 'maNhom',
            key: 'maNhom',
            width: 115,
            align: 'center',
            render: (val: string) => val ? (
                <Tag color="geekblue" className="font-mono font-semibold m-0">
                    {val}
                </Tag>
            ) : <span className="text-slate-400 text-xs">--</span>
        },
        {
            title: 'Mã khoa (XML3)',
            key: 'maKhoaXml3',
            width: 115,
            align: 'center',
            render: (_: any, r: MachineAuditItem) => {
                const code = r.maKhoaXml3 || r.maKhoa;
                if (!code) return <span className="text-slate-400 text-xs">--</span>;
                return (
                    <Tooltip title={r.tenKhoa || code}>
                        <Tag color="blue" className="font-mono font-semibold m-0">
                            {code}
                        </Tag>
                    </Tooltip>
                );
            }
        },
        {
            title: 'Mã máy ở XML',
            dataIndex: 'maMayXml',
            key: 'maMayXml',
            width: 210,
            align: 'center',
            render: (val: string, r: MachineAuditItem) => {
                if (!val || !val.trim()) {
                    return <Tag color="warning" icon={<WarningOutlined />}>Để trống</Tag>;
                }
                const validTokens = r.validMaMayTokens || [];
                const invalidTokens = r.invalidMaMayTokens || [];
                const totalTokens = validTokens.length + invalidTokens.length;

                if (totalTokens > 1) {
                    return (
                        <div className="w-full flex flex-col gap-1 items-center overflow-hidden">
                            {validTokens.map((tok, i) => (
                                <Tooltip key={`v_${i}_${tok}`} title="Có trong Mẫu 06">
                                    <Tag color="success" className="font-mono font-semibold whitespace-normal break-all m-0 max-w-full">
                                        {tok}
                                    </Tag>
                                </Tooltip>
                            ))}
                            {invalidTokens.map((tok, i) => (
                                <Tooltip key={`inv_${i}_${tok}`} title="Ngoài Mẫu 06">
                                    <Tag color="error" className="font-mono font-semibold whitespace-normal break-all m-0 max-w-full">
                                        {tok}
                                    </Tag>
                                </Tooltip>
                            ))}
                            <div className="text-[11px] text-red-500 mt-0.5">
                                {validTokens.length > 0
                                    ? `${invalidTokens.length}/${totalTokens} mã ngoài Mẫu 06`
                                    : `${invalidTokens.length} mã ngoài Mẫu 06`}
                            </div>
                        </div>
                    );
                }

                if (r.errorType === 'MISSING_REQUIRED') {
                    return (
                        <div className="w-full overflow-hidden">
                            <Tag color="warning" icon={<WarningOutlined />} className="font-mono m-0 max-w-full">
                                {val}
                            </Tag>
                            <div className="text-[11px] text-amber-600 mt-0.5">Giá trị rỗng</div>
                        </div>
                    );
                }

                return (
                    <div className="w-full overflow-hidden">
                        <Tag color="error" className="font-mono font-semibold whitespace-normal break-all m-0 max-w-full">
                            {val}
                        </Tag>
                        <div className="text-[11px] text-red-500 mt-0.5">Ngoài Mẫu 06</div>
                    </div>
                );
            }
        },
        {
            title: activeTab === 'ERRORS' ? 'Lỗi vi phạm' : 'Trạng thái theo dõi',
            dataIndex: 'errorLabel',
            key: 'errorLabel',
            width: 195,
            render: (val: string, r: MachineAuditItem) => (
                <Tag
                    color={activeTab === 'TRA_KQ_SAU' ? 'purple' : (r.errorType === 'NOT_IN_MAU06' ? 'red' : 'orange')}
                    className="font-medium whitespace-normal break-words h-auto py-0.5 m-0 max-w-full"
                >
                    {val}
                </Tag>
            )
        },
        {
            title: 'Mã máy đề xuất (Mẫu 06)',
            key: 'suggestedMaMay',
            width: 250,
            render: (_: any, r: MachineAuditItem) => {
                if (!r.suggestedMaMay) {
                    return (
                        <span className="text-slate-400 italic text-xs">
                            Chưa tìm thấy máy phù hợp
                        </span>
                    );
                }
                const candidates = (r.suggestedCandidates && r.suggestedCandidates.length > 0)
                    ? r.suggestedCandidates
                    : [{ maMay: r.suggestedMaMay, tenTb: r.suggestedTenTb, tenBv: r.suggestedTenBv, kyHieu: r.suggestedKyHieu }];

                return (
                    <div className="bg-emerald-50 p-2 rounded border border-emerald-200 space-y-1.5 overflow-hidden">
                        {candidates.map((c, idx) => (
                            <div key={`${c.maMay}_${idx}`} className={idx > 0 ? 'pt-1.5 border-t border-emerald-200/80' : ''}>
                                <div className="flex items-center gap-1 flex-wrap">
                                    <Tag color="success" className="font-mono font-bold text-xs m-0 whitespace-normal break-all max-w-full">
                                        {c.maMay}
                                    </Tag>
                                    {candidates.length > 1 && (
                                        <span className="text-[10px] text-emerald-700 font-semibold">#{idx + 1}</span>
                                    )}
                                </div>
                                <div className="text-xs text-emerald-800 font-medium mt-0.5 truncate" title={c.tenTb}>
                                    {c.tenTb}
                                </div>
                                {c.kyHieu && (
                                    <div className="text-[11px] text-slate-600 break-all">
                                        Serial/Model: <span className="font-semibold text-slate-800 font-mono">{c.kyHieu}</span>
                                    </div>
                                )}
                            </div>
                        ))}
                    </div>
                );
            }
        },
        {
            title: 'Tên BV (Mẫu 06)',
            key: 'suggestedTenBv',
            width: 210,
            render: (_: any, r: MachineAuditItem) => {
                if (!r.suggestedMaMay) {
                    return <span className="text-slate-400 text-xs">--</span>;
                }
                const candidates = (r.suggestedCandidates && r.suggestedCandidates.length > 0)
                    ? r.suggestedCandidates
                    : [{ maMay: r.suggestedMaMay, tenTb: r.suggestedTenTb, tenBv: r.suggestedTenBv, kyHieu: r.suggestedKyHieu }];
                const hasAnyTenBv = candidates.some(c => Boolean(c.tenBv));
                if (!hasAnyTenBv) {
                    return <span className="text-slate-400 italic text-xs">Chưa có Tên BV</span>;
                }
                return (
                    <div className="space-y-1 break-words">
                        {candidates.map((c, idx) => (
                            <div key={`${c.maMay}_bv_${idx}`} className={`text-xs text-slate-800 font-medium ${idx > 0 ? 'pt-1 border-t border-slate-200' : ''}`}>
                                {candidates.length > 1 && (
                                    <span className="text-[10px] text-emerald-700 font-semibold mr-1">#{idx + 1}:</span>
                                )}
                                <span>{c.tenBv || '--'}</span>
                            </div>
                        ))}
                    </div>
                );
            }
        },
        {
            title: 'Căn cứ đề xuất',
            dataIndex: 'suggestedReason',
            key: 'suggestedReason',
            width: 210,
            render: (val: string, r: MachineAuditItem) => {
                if (!r.suggestedMaMay) {
                    return <span className="text-slate-400 text-xs">--</span>;
                }
                const isExact = val.includes('chính xác');
                return (
                    <div className="text-xs">
                        <Tag color={isExact ? 'green' : 'cyan'} className="whitespace-normal break-words h-auto py-0.5 mb-1 m-0 max-w-full">
                            {val}
                        </Tag>
                    </div>
                );
            }
        }
    ];

    return (
        <Modal
            open={isOpen}
            onCancel={onClose}
            width={1300}
            style={{ top: 20 }}
            title={
                <div className="flex items-center justify-between pr-8 border-b pb-3">
                    <div className="flex items-center gap-2">
                        <div className="bg-blue-600 text-white p-2 rounded-lg flex items-center justify-center">
                            <DesktopOutlined className="text-lg" />
                        </div>
                        <div>
                            <div className="text-lg font-bold text-slate-800">
                                Đối soát và Đề xuất Mã máy sai XML3
                            </div>
                            <div className="text-xs text-slate-500 font-normal">
                                Tự động quét và khớp Serial/Model thiết bị với Danh mục Mẫu 06 của bệnh viện
                            </div>
                        </div>
                    </div>
                    <Space>
                        <Button
                            icon={<ReloadOutlined />}
                            onClick={fetchCatalogData}
                            loading={loading}
                        >
                            Tải lại Mẫu 06
                        </Button>
                        <DeepAuditSaveButton
                            auditType="MACHINE_AUDIT"
                            selectedCount={activeSelectedKeys.length}
                            defaultCount={displayedItems.length}
                            buildPayloads={buildSavePayloads}
                            onSaved={() => setSelectedRowKeys([])}
                        />
                        <Button
                            type="primary"
                            icon={<FileExcelOutlined />}
                            style={{ backgroundColor: '#10b981', borderColor: '#10b981' }}
                            onClick={handleExportExcel}
                            disabled={allAuditItems.length === 0 && traKqSauItems.length === 0}
                        >
                            Xuất Excel ({allAuditItems.length} lỗi{traKqSauItems.length > 0 ? ` + ${traKqSauItems.length} KQ sau` : ''})
                        </Button>
                    </Space>
                </div>
            }
            footer={
                <div className="flex items-center justify-between py-2 border-t">
                    <div className="text-xs text-slate-500 flex items-center gap-1">
                        <InfoCircleOutlined className="text-blue-500" />
                        <span>
                            Thứ tự sắp xếp file Excel & danh sách: <b className="text-slate-700">Mã LK &rarr; Mã BN &rarr; Ngày Y lệnh &rarr; Mã Dịch vụ</b>
                        </span>
                    </div>
                    <Button onClick={onClose}>Đóng</Button>
                </div>
            }
        >
            <Spin spinning={loading} tip="Đang tải danh mục Mẫu 06 và phân tích dữ liệu...">
                {/* 1. Thống kê KPI Cards */}
                <Row gutter={[16, 16]} className="my-4">
                    <Col xs={24} sm={12} md={6}>
                        <Card size="small" className="border-slate-200 bg-slate-50 shadow-sm">
                            <Statistic
                                title={<span className="text-xs font-semibold text-slate-600">Tổng dòng XML3 đã quét</span>}
                                value={summary.totalXml3Scanned}
                                styles={{ content: { color: '#0f172a', fontWeight: 'bold' } }}
                                prefix={<ToolOutlined className="text-slate-400 mr-1" />}
                            />
                            <div className="text-[11px] text-slate-500 mt-1">
                                Từ {dateFilteredRecords.length} hồ sơ{ngayRaRange && (ngayRaRange[0] || ngayRaRange[1]) ? ` (lọc / ${records.length})` : ' tải lên'}
                            </div>
                        </Card>
                    </Col>
                    <Col xs={24} sm={12} md={6}>
                        <Card size="small" className="border-red-200 bg-red-50 shadow-sm">
                            <Statistic
                                title={<span className="text-xs font-semibold text-red-700">Tổng dòng sai mã máy</span>}
                                value={summary.totalErrors}
                                styles={{ content: { color: '#dc2626', fontWeight: 'bold' } }}
                                prefix={<CloseCircleOutlined className="text-red-500 mr-1" />}
                            />
                            <div className="text-[11px] text-red-600 mt-1">
                                Ảnh hưởng {summary.totalHosoAffected} hồ sơ ({summary.totalNotInMau06} ngoài Mẫu 06, {summary.totalMissingRequired} thiếu)
                                {traKqSauItems.length > 0 && (
                                    <span
                                        className="block text-purple-700 font-medium cursor-pointer hover:underline"
                                        onClick={() => setActiveTab('TRA_KQ_SAU')}
                                    >
                                        Tab 2 (Theo dõi Trả KQ sau): {traKqSauItems.length} dòng &rarr;
                                    </span>
                                )}
                            </div>
                        </Card>
                    </Col>
                    <Col xs={24} sm={12} md={6}>
                        <Card size="small" className="border-emerald-200 bg-emerald-50 shadow-sm">
                            <Statistic
                                title={<span className="text-xs font-semibold text-emerald-700">Đã đề xuất mã máy</span>}
                                value={summary.totalWithSuggestions}
                                styles={{ content: { color: '#059669', fontWeight: 'bold' } }}
                                prefix={<CheckCircleOutlined className="text-emerald-500 mr-1" />}
                            />
                            <div className="text-[11px] text-emerald-600 mt-1">
                                Tỷ lệ khớp: {summary.totalErrors > 0 ? Math.round((summary.totalWithSuggestions / summary.totalErrors) * 100) : 0}% dòng lỗi
                            </div>
                        </Card>
                    </Col>
                    <Col xs={24} sm={12} md={6}>
                        <Card size="small" className="border-blue-200 bg-blue-50 shadow-sm">
                            <Statistic
                                title={<span className="text-xs font-semibold text-blue-700">Thiết bị trong Mẫu 06</span>}
                                value={mau06List.length}
                                styles={{ content: { color: '#2563eb', fontWeight: 'bold' } }}
                                prefix={<DesktopOutlined className="text-blue-500 mr-1" />}
                            />
                            <div className="text-[11px] text-blue-600 mt-1">
                                {requiredServiceCodes.size} DV yêu cầu mã máy • {traKqSauServiceCodes.size} DV trả KQ sau
                            </div>
                        </Card>
                    </Col>
                </Row>

                {/* Tabs phân tách Lỗi bắt buộc vs Theo dõi DV Trả KQ sau (XML4) */}
                <Tabs
                    type="card"
                    activeKey={activeTab}
                    onChange={(key) => {
                        setActiveTab(key as 'ERRORS' | 'TRA_KQ_SAU');
                        setFilterDept('ALL');
                        setSelectedRowKeys([]);
                    }}
                    className="mb-2"
                    items={[
                        {
                            key: 'ERRORS',
                            label: (
                                <span className="font-semibold">
                                    Lỗi thiếu &amp; sai mã máy{' '}
                                    <Badge
                                        count={allAuditItems.length}
                                        showZero
                                        overflowCount={99999}
                                        style={{ backgroundColor: allAuditItems.length > 0 ? '#dc2626' : '#10b981' }}
                                        className="ml-1"
                                    />
                                </span>
                            )
                        },
                        {
                            key: 'TRA_KQ_SAU',
                            label: (
                                <span className="font-semibold">
                                    Theo dõi DV Trả KQ sau (XML4){' '}
                                    <Badge
                                        count={traKqSauItems.length}
                                        showZero
                                        overflowCount={99999}
                                        style={{ backgroundColor: traKqSauItems.length > 0 ? '#7c3aed' : '#94a3b8' }}
                                        className="ml-1"
                                    />
                                </span>
                            )
                        }
                    ]}
                />

                {activeTab === 'TRA_KQ_SAU' && (
                    <Alert
                        type="info"
                        showIcon
                        className="mb-3"
                        title={
                            <span className="text-xs">
                                Danh sách dịch vụ thuộc nhóm <b>Trả KQ sau (Mẫu 05)</b> đang để trống <b>MA_MAY</b> và <b>XML4 chưa có kết quả</b> (rỗng hoặc chưa có dòng XML4). Sau khi phòng XN cập nhật kết quả thật, hãy gắn lại Mã máy, ký số và gửi lại cổng BHXH. Nếu XML4 đã có giá trị kết quả, hệ thống tự động đẩy sang Tab 1 để báo lỗi thiếu mã máy.
                            </span>
                        }
                    />
                )}

                {/* 2. Thanh lọc và tìm kiếm */}
                <div className="bg-slate-50 p-3 rounded-lg border border-slate-200 mb-4 flex flex-wrap items-center justify-between gap-3">
                    <Space wrap>
                        {activeTab === 'ERRORS' ? (
                            <Select
                                value={filterErrorType}
                                onChange={setFilterErrorType}
                                style={{ width: 250 }}
                                options={[
                                    { value: 'ALL', label: `Tất cả lỗi vi phạm (${allAuditItems.length})` },
                                    { value: 'NOT_IN_MAU06', label: `Mã máy ngoài Mẫu 06 (${summary.totalNotInMau06})` },
                                    { value: 'MISSING_REQUIRED', label: `Thiếu mã máy bắt buộc (${summary.totalMissingRequired})` },
                                    { value: 'TRA_KQ_SAU_HAS_XML4', label: `Trả KQ sau nhưng XML4 có KQ (${allAuditItems.filter(i => i.isTraKqSauService && i.xml4HasResult).length})` },
                                    { value: 'HAS_SUGGESTION', label: `Đã có đề xuất (${summary.totalWithSuggestions})` },
                                    { value: 'NO_SUGGESTION', label: `Chưa có đề xuất (${summary.totalErrors - summary.totalWithSuggestions})` }
                                ]}
                            />
                        ) : (
                            <Select
                                value={filterXml4Status}
                                onChange={setFilterXml4Status}
                                style={{ width: 250 }}
                                options={[
                                    { value: 'ALL', label: `Tất cả trạng thái XML4 (${traKqSauItems.length})` },
                                    { value: 'XML4_EMPTY', label: `XML4 rỗng (${traKqSauItems.filter(i => i.xml4HasRecord && !i.xml4HasResult).length})` },
                                    { value: 'NO_XML4_ROW', label: `Chưa có dòng XML4 (${traKqSauItems.filter(i => !i.xml4HasRecord).length})` },
                                    { value: 'XML4_HAS_RESULT', label: `XML4 đã có KQ (${traKqSauItems.filter(i => i.xml4HasResult).length})` }
                                ]}
                            />
                        )}

                        <Select
                            value={filterDept}
                            onChange={setFilterDept}
                            placeholder="Lọc theo Khoa"
                            style={{ width: 220 }}
                            showSearch
                            optionFilterProp="label"
                            options={[
                                { value: 'ALL', label: 'Tất cả các Khoa' },
                                ...departmentOptions
                            ]}
                        />

                        <DatePicker.RangePicker
                            value={ngayRaRange}
                            onChange={(vals) => setNgayRaRange(vals)}
                            format="DD/MM/YYYY"
                            placeholder={['Từ ngày ra', 'Đến ngày ra']}
                            allowEmpty={[true, true]}
                            style={{ width: 250 }}
                        />

                        <Input
                            placeholder="Tìm Mã LK, BN, Tên DV, Mã máy..."
                            prefix={<SearchOutlined className="text-slate-400" />}
                            value={searchText}
                            onChange={e => setSearchText(e.target.value)}
                            style={{ width: 280 }}
                            allowClear
                        />

                        <Select
                            value={filterNgayRa}
                            onChange={setFilterNgayRa}
                            placeholder="Lọc theo Ngày ra viện"
                            style={{ width: 235 }}
                            showSearch
                            optionFilterProp="label"
                            options={[
                                { value: 'ALL', label: `Tất cả Ngày ra viện (${currentTabSourceItems.length})` },
                                ...ngayRaOptions
                            ]}
                        />

                        <div className="flex items-center gap-3 bg-white px-3 py-1 rounded border border-slate-200">
                            <span className="text-xs font-semibold text-slate-600">Khoảng trắng mã máy:</span>
                            <Checkbox
                                checked={trimEnds}
                                onChange={e => setTrimEnds(e.target.checked)}
                            >
                                <span className="text-xs text-slate-700">Bỏ khoảng trắng 2 đầu</span>
                            </Checkbox>
                            <Checkbox
                                checked={removeMiddle}
                                onChange={e => setRemoveMiddle(e.target.checked)}
                            >
                                <span className="text-xs text-slate-700">Bỏ khoảng trắng ở giữa</span>
                            </Checkbox>
                        </div>

                        <Tooltip
                            title={
                                <div className="text-xs space-y-1">
                                    <div>Tự động đồng bộ trạng thái Bật/Tắt &amp; điều kiện lọc (MA_NHOM, Mã DV...) từ trang Quy tắc (/rules):</div>
                                    <div>• Mẫu 06: {mau06Rule ? (mau06Rule.active ? 'Đang BẬT' : 'Đang TẮT') : 'Mặc định BẬT'} {mau06Rule?.conditionField ? `(${mau06Rule.conditionField}=${mau06Rule.conditionValue})` : ''}</div>
                                    <div>• Mẫu 05: {mau05Rule ? (mau05Rule.active ? 'Đang BẬT' : 'Đang TẮT') : 'Mặc định BẬT'} {mau05Rule?.conditionField ? `(${mau05Rule.conditionField}=${mau05Rule.conditionValue})` : ''}</div>
                                </div>
                            }
                        >
                            <div className="flex items-center bg-indigo-50 px-3 py-1 rounded border border-indigo-200">
                                <Checkbox
                                    checked={applyRules}
                                    onChange={e => setApplyRules(e.target.checked)}
                                >
                                    <span className="text-xs font-semibold text-indigo-700">
                                        Áp dụng điều kiện Rule (/rules)
                                    </span>
                                </Checkbox>
                            </div>
                        </Tooltip>

                        <Tooltip
                            title={
                                <div className="text-xs space-y-1">
                                    <div>Chế độ xử lý lỗi trống MA_MAY theo danh mục Trả KQ sau của Mẫu 05 ({traKqSauServiceCodes.size} DV):</div>
                                    <div>• <b>Đối chiếu XML4 (Khuyến nghị)</b>: Nếu GIA_TRI/MO_TA/KET_LUAN trong XML4 đã có dữ liệu &rarr; đưa sang <b>Tab 1</b> (lỗi thiếu mã máy); nếu XML4 rỗng &rarr; đưa sang <b>Tab 2</b> để theo dõi cập nhật &amp; ký số lại.</div>
                                    <div>• <b>Đưa tất cả sang Tab 2</b>: Tách toàn bộ DV Trả KQ sau sang Tab 2.</div>
                                    <div>• <b>Chỉ đưa sang Tab 2 khi NGAY_KQ &gt; NGAY_RA</b>: Chỉ tách ca có ngày KQ sau ngày ra viện.</div>
                                    <div>• <b>Không tách Tab 2</b>: Bắt lỗi toàn bộ tại Tab 1.</div>
                                    <div>* Nếu đã nhập MA_MAY sai Mẫu 06 vẫn báo lỗi bình thường ở Tab 1.</div>
                                </div>
                            }
                        >
                            <div className="flex items-center gap-2 bg-emerald-50 px-3 py-1 rounded border border-emerald-200">
                                <span className="text-xs font-semibold text-emerald-700 whitespace-nowrap">
                                    Trả KQ sau (Mẫu 05):
                                </span>
                                <Select
                                    size="small"
                                    value={traKqSauMode}
                                    onChange={handleChangeTraKqSauMode}
                                    style={{ width: 295 }}
                                    options={[
                                        { value: 'XML4_BASED', label: 'Đối chiếu XML4 (Có KQ → Tab 1; Rỗng → Tab 2)' },
                                        { value: 'ALL_TRA_KQ_SAU', label: 'Đưa tất cả DV Trả KQ sau sang Tab 2' },
                                        { value: 'ONLY_AFTER_DISCHARGE', label: 'Chỉ tách Tab 2 khi NGAY_KQ > NGAY_RA' },
                                        { value: 'NONE', label: 'Không tách Tab 2 (Check toàn bộ ở Tab 1)' }
                                    ]}
                                />
                            </div>
                        </Tooltip>
                    </Space>

                    <div className="text-xs text-slate-500 font-medium">
                        Hiển thị <b className="text-blue-600">{displayedItems.length}</b> / <b>{currentTabSourceItems.length}</b> {activeTab === 'ERRORS' ? 'dòng lỗi' : 'dòng chờ KQ'}
                    </div>
                </div>

                {/* 3. Bảng dữ liệu đối soát */}
                <Table
                    columns={columns}
                    dataSource={displayedItems}
                    rowKey={getMachineAuditRowKey}
                    rowSelection={{
                        selectedRowKeys: activeSelectedKeys,
                        onChange: (keys) => setSelectedRowKeys(keys),
                    }}
                    size="small"
                    bordered
                    tableLayout="fixed"
                    pagination={{
                        pageSize: 15,
                        showSizeChanger: true,
                        pageSizeOptions: ['15', '30', '50', '100'],
                        showTotal: (total, range) => `${range[0]}-${range[1]} / ${total} ${activeTab === 'ERRORS' ? 'dòng vi phạm' : 'dòng theo dõi'}`
                    }}
                    scroll={{ x: 2485, y: 460 }}
                    locale={{
                        emptyText: currentTabSourceItems.length === 0 ? (
                            <div className="py-8 text-center text-slate-400">
                                <CheckCircleOutlined className="text-3xl text-emerald-500 mb-2" />
                                <div>
                                    {activeTab === 'ERRORS'
                                        ? 'Tuyệt vời! Không phát hiện dòng dịch vụ XML3 nào bị sai mã máy.'
                                        : 'Không có dịch vụ Trả kết quả sau nào đang chờ cập nhật mã máy.'}
                                </div>
                            </div>
                        ) : (
                            <div className="py-8 text-center text-slate-400">
                                Không tìm thấy dòng dữ liệu nào phù hợp với bộ lọc hiện tại.
                            </div>
                        )
                    }}
                />
            </Spin>
        </Modal>
    );
}

