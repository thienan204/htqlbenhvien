'use client';

import React, { useState, useEffect, useMemo } from 'react';
import { Table, Button, Tag, message, Card, Breadcrumb, Select, Space, Tooltip, Modal, Input, AutoComplete, DatePicker, Checkbox, Alert } from 'antd';
import { FileExcelOutlined, ArrowLeftOutlined, FilterOutlined, CloudUploadOutlined } from '@ant-design/icons';
import Link from 'next/link';
import { useSearchParams, useRouter } from 'next/navigation';
import dayjs, { Dayjs } from 'dayjs';
import ExcelJS from 'exceljs';
import { saveAs } from 'file-saver';
import { loadRecordsFromDB } from '@/lib/db';
import { ExtendedHosoRecord, getXmlDataList } from '@/lib/xml';
import { copyToClipboard } from '@/utils/clipboard';
import { getBasePath } from '@/utils/config';

// --- Helper Functions ---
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

/**
 * Chuẩn hóa chuỗi ngày hiển thị (DD/MM/YYYY ...) hoặc YYYYMMDD thành số YYYYMMDD để so sánh khoảng ngày chính xác.
 */
const extractReportDateNum = (dateStr?: string | null): number | null => {
    if (!dateStr) return null;
    const s = String(dateStr).trim();
    const vnMatch = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})/);
    if (vnMatch) {
        return Number(`${vnMatch[3]}${vnMatch[2].padStart(2, '0')}${vnMatch[1].padStart(2, '0')}`);
    }
    const ymdMatch = s.match(/^(\d{4})[-/]?(\d{2})[-/]?(\d{2})/);
    if (ymdMatch) {
        return Number(`${ymdMatch[1]}${ymdMatch[2]}${ymdMatch[3]}`);
    }
    return null;
};

interface SaveErrorsPreviewStats {
    totalRequested: number;
    newCount: number;
    explainedDuplicateCount: number;
    pendingDuplicateCount: number;
}

// --- Types ---
interface ReportRow {
    key: string;
    stt: number;
    ma_lk: string;
    ma_bn: string;
    ho_ten: string;
    ma_the: string;
    ma_benh_chinh: string;
    ma_benh_kt: string;
    ma_benh_yhct: string;
    ngay_vao: string;
    ngay_ra: string;
    ngay_yl: string;
    ngay_th_yl: string;
    ngay_kq: string;
    ngay_vao_noi_tru: string;
    ma_dv: string;
    ten_dv: string;
    don_gia_bh: string;
    ma_khoa: string;
    ten_khoa: string;
    ma_khoa_rv?: string;
    ten_khoa_rv?: string;
    chi_tiet_loi: string;
    ten_quy_tac: string;
    rule_name: string;
    ma_doituong_kcb: string;
    ma_giuong: string;
    pp_vo_cam: string;
    ma_bac_si: string;
    nguoi_thuc_hien: string;
    isError: boolean;
}

const getMaKhoaRv = (record: ExtendedHosoRecord) => {
    // 1. Ưu tiên tìm trong XML7 (MA_KHOA_RV)
    const xml7Group = record.groups?.find((g: any) => g.type === 'XML7');
    if (xml7Group) {
        const xml7List = getXmlDataList(xml7Group);
        const firstXml7 = xml7List?.[xml7List.length - 1] || xml7List?.[0] || (xml7Group.data as any)?.CHITIEU_DU_LIEU_GIAY_RA_VIEN?.GIAY_RA_VIEN || (xml7Group.data as any)?.GIAY_RA_VIEN || xml7Group.data;
        const target = Array.isArray(firstXml7) ? (firstXml7[firstXml7.length - 1] || firstXml7[0]) : firstXml7;
        const val = renderValue(target?.MA_KHOA_RV || target?.ma_khoa_rv);
        if (val && val.trim() !== '') return val.trim();
    }
    // 2. Không có XML7 thì tìm trong XML1 (MA_KHOA_RV hoặc MA_KHOA)
    const valXml1Rv = renderValue(record.summary?.MA_KHOA_RV);
    if (valXml1Rv && valXml1Rv.trim() !== '') return valXml1Rv.trim();
    const valXml1 = renderValue(record.summary?.MA_KHOA);
    if (valXml1 && valXml1.trim() !== '') return valXml1.trim();
    return '';
};

export default function DetailedReport() {
    const searchParams = useSearchParams();
    const router = useRouter();
    const initialFilter = (searchParams.get('filter') as any) || 'ALL';

    const [loading, setLoading] = useState(true);
    const [fullDataSource, setFullDataSource] = useState<ReportRow[]>([]);
    const [departments, setDepartments] = useState<Record<string, string>>({});
    const [staffList, setStaffList] = useState<Record<string, string>>({});
    const [filterType, setFilterType] = useState<string>(initialFilter);
    const [ngayRaRange, setNgayRaRange] = useState<[Dayjs | null, Dayjs | null] | null>(null);
    const [searchErrorText, setSearchErrorText] = useState('');
    const [sentRecordsSet, setSentRecordsSet] = useState<Set<string>>(new Set());
    const [isSaving, setIsSaving] = useState(false);
    const [isSaveModalVisible, setIsSaveModalVisible] = useState(false);
    const [saveNote, setSaveNote] = useState('');
    const [saveFileName, setSaveFileName] = useState('');
    const [savePreviewOpen, setSavePreviewOpen] = useState(false);
    const [savePreviewStats, setSavePreviewStats] = useState<SaveErrorsPreviewStats | null>(null);
    const [pendingErrorsPayload, setPendingErrorsPayload] = useState<Array<Record<string, unknown>>>([]);
    const [allowReopenExplained, setAllowReopenExplained] = useState(true);
    const [isSubmittingErrors, setIsSubmittingErrors] = useState(false);

    const resolveTenKhoa = (maKhoa: string) => {
        if (!maKhoa) return '';
        return maKhoa.split(';').map(k => {
            const code = k.trim();
            return departments[code] || code;
        }).join('; ');
    };

    const resolveStaffName = (code?: string | null): string => {
        if (!code) return '';
        const clean = String(code).trim();
        if (staffList[clean]) return staffList[clean];
        if (staffList[clean.toUpperCase()]) return staffList[clean.toUpperCase()];
        if (clean.includes(';') || clean.includes(',')) {
            return clean.split(/[;,]+/)
                .map(c => c.trim())
                .filter(Boolean)
                .map(c => staffList[c] || staffList[c.toUpperCase()] || c)
                .join('; ');
        }
        return '';
    };

    useEffect(() => {
        const fetchDepts = async () => {
            try {
                const res = await fetch(`${getBasePath()}/api/departments`);
                if (res.ok) {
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

        const fetchStaff = async () => {
            try {
                const res = await fetch(`${getBasePath()}/api/staff`);
                if (res.ok) {
                    const data = await res.json();
                    const map: Record<string, string> = {};
                    data.forEach((s: any) => {
                        if (!s.ho_ten) return;
                        const hoTen = String(s.ho_ten).trim();
                        // 1. Map theo mã nhân viên
                        if (s.ma_nv) {
                            const nv = String(s.ma_nv).trim();
                            map[nv] = hoTen;
                            map[nv.toUpperCase()] = hoTen;
                        }
                        if (s.ma_nhan_vien) {
                            const nv = String(s.ma_nhan_vien).trim();
                            map[nv] = hoTen;
                            map[nv.toUpperCase()] = hoTen;
                        }
                        // 2. Map theo số chứng chỉ hành nghề (so_cchn / CCHN)
                        if (Array.isArray(s.certificates)) {
                            s.certificates.forEach((c: any) => {
                                if (c.so_cchn) {
                                    const cchn = String(c.so_cchn).trim();
                                    map[cchn] = hoTen;
                                    map[cchn.toUpperCase()] = hoTen;
                                }
                            });
                        }
                    });
                    setStaffList(map);
                }
            } catch (e) {
                console.error("Error fetching staff", e);
            }
        };
        fetchStaff();

        const fetchData = async () => {
            try {
                const records = await loadRecordsFromDB();
                
                // Fetch sent status
                const maLienKetList = Array.from(new Set(records.map(r => String(r.summary?.MA_LK)).filter(Boolean)));
                if (maLienKetList.length > 0) {
                    try {
                        const res = await fetch(`${getBasePath()}/api/ho-so-da-gui/check-exists`, {
                            method: 'POST',
                            headers: { 'Content-Type': 'application/json' },
                            body: JSON.stringify({ maLienKetList })
                        });
                        if (res.ok) {
                            const data = await res.json();
                            setSentRecordsSet(new Set(data.exists || []));
                        }
                    } catch (e) {
                        console.error('Error checking sent records cache:', e);
                    }
                }

                const rows: ReportRow[] = [];
                let index = 1;

                records.forEach((record, recIdx) => {
                    const errors = record.validationResults.filter(v => v.isError);
                    const ngayVaoNoiTru = formatDateTime(record.summary?.NGAY_VAO_NOI_TRU);
                    const maKhoaRv = getMaKhoaRv(record);
                    const tenKhoaRv = departments[maKhoaRv] || '';

                    if (errors.length === 0) {
                        rows.push({
                            key: `${record.id}_${recIdx}_valid`,
                            stt: index++,
                            ma_lk: renderValue(record.summary?.MA_LK),
                            ma_bn: renderValue(record.summary?.MA_BN),
                            ho_ten: renderValue(record.summary?.HO_TEN),
                            ma_the: renderValue(record.summary?.MA_THE_BHYT),
                            ma_benh_chinh: renderValue(record.summary?.MA_BENH_CHINH),
                            ma_benh_kt: renderValue(record.summary?.MA_BENH_KT),
                            ma_benh_yhct: renderValue(record.summary?.MA_BENH_YHCT),
                            ngay_vao: formatDateTime(record.summary?.NGAY_VAO),
                            ngay_ra: formatDateTime(record.summary?.NGAY_RA),
                            ngay_yl: '',
                            ngay_th_yl: '',
                            ngay_kq: '',
                            ngay_vao_noi_tru: ngayVaoNoiTru,
                            ma_dv: '',
                            ten_dv: '',
                            don_gia_bh: '',
                            ma_khoa: renderValue(record.summary?.MA_KHOA),
                            ten_khoa: departments[renderValue(record.summary?.MA_KHOA)] || '',
                            ma_khoa_rv: maKhoaRv,
                            ten_khoa_rv: tenKhoaRv,
                            chi_tiet_loi: '',
                            ten_quy_tac: '',
                            rule_name: '',
                            isError: false,
                            ma_doituong_kcb: renderValue(record.summary?.MA_DOITUONG_KCB),
                            ma_giuong: '',
                            pp_vo_cam: '',
                            ma_bac_si: renderValue(record.summary?.MA_BAC_SI),
                            nguoi_thuc_hien: ''
                        });
                    } else {
                        errors.forEach((err, errIdx) => {
                            let code = '';
                            let name = '';
                            let ngayYL = '';
                            let ngayTHYL = '';
                            let ngayKQ = '';
                            let donGiaBh = '';
                            let maKhoa = renderValue(record.summary?.MA_KHOA);
                            let maGiuong = '';
                            let ppVoCam = '';
                            let maBacSi = renderValue(record.summary?.MA_BAC_SI);
                            let nguoiThucHien = '';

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
                                        if (item.MA_GIUONG) {
                                            maGiuong = renderValue(item.MA_GIUONG);
                                        } else if (item.MA_MAY) {
                                            maGiuong = renderValue(item.MA_MAY);
                                        }
                                        if (item.PP_VO_CAM) ppVoCam = renderValue(item.PP_VO_CAM);
                                        if (item.MA_BAC_SI) maBacSi = renderValue(item.MA_BAC_SI);
                                        if (item.NGUOI_THUC_HIEN) nguoiThucHien = renderValue(item.NGUOI_THUC_HIEN);
                                    }
                                }
                            }

                            rows.push({
                                key: `${record.id}_${recIdx}_error_${errIdx}`,
                                stt: index++, // Excel usually increments row count
                                ma_lk: renderValue(record.summary?.MA_LK),
                                ma_bn: renderValue(record.summary?.MA_BN),
                                ho_ten: renderValue(record.summary?.HO_TEN),
                                ma_the: renderValue(record.summary?.MA_THE_BHYT),
                                ma_benh_chinh: renderValue(record.summary?.MA_BENH_CHINH),
                                ma_benh_kt: renderValue(record.summary?.MA_BENH_KT),
                                ma_benh_yhct: renderValue(record.summary?.MA_BENH_YHCT),
                                ngay_vao: formatDateTime(record.summary?.NGAY_VAO),
                                ngay_ra: formatDateTime(record.summary?.NGAY_RA),
                                ngay_yl: ngayYL,
                                ngay_th_yl: ngayTHYL,
                                ngay_kq: ngayKQ,
                                ngay_vao_noi_tru: ngayVaoNoiTru,
                                ma_dv: renderValue(code),
                                ten_dv: renderValue(name),
                                don_gia_bh: donGiaBh,
                                ma_khoa: maKhoa,
                                ten_khoa: departments[maKhoa] || '',
                                ma_khoa_rv: maKhoaRv,
                                ten_khoa_rv: tenKhoaRv,
                                chi_tiet_loi: `[${err.xmlType}] ${err.message || err.ruleName}`,
                                ten_quy_tac: `[${err.xmlType}] ${err.ruleName || 'Quy tắc chưa đặt tên'}`,
                                rule_name: err.ruleName || '',
                                isError: true,
                                ma_doituong_kcb: renderValue(record.summary?.MA_DOITUONG_KCB),
                                ma_giuong: maGiuong,
                                pp_vo_cam: ppVoCam,
                                ma_bac_si: maBacSi,
                                nguoi_thuc_hien: nguoiThucHien
                            });
                        });
                    }
                });

                // Sort by MA_BN then MA_DV as requested
                rows.sort((a, b) => {
                    const bnCompare = (a.ma_bn || '').localeCompare(b.ma_bn || '');
                    if (bnCompare !== 0) return bnCompare;
                    return (a.ma_dv || '').localeCompare(b.ma_dv || '');
                });

                setFullDataSource(rows);
            } catch (error) {
                console.error("Error loading data:", error);
                message.error("Lỗi tải dữ liệu");
            } finally {
                setLoading(false);
            }
        };

        fetchData();
    }, []);

    // Filter Logic: Lọc theo trạng thái + khoảng Từ ngày đến ngày ra viện (XML1)
    const statusAndDateFilteredRows = useMemo(() => {
        let base = fullDataSource;

        switch (filterType) {
            case 'ALL': break;
            case 'ALL_SENT': base = base.filter(r => sentRecordsSet.has(r.ma_lk)); break;
            case 'ALL_UNSENT': base = base.filter(r => !sentRecordsSet.has(r.ma_lk)); break;
            case 'ERROR': base = base.filter(r => r.isError); break;
            case 'ERROR_SENT': base = base.filter(r => r.isError && sentRecordsSet.has(r.ma_lk)); break;
            case 'ERROR_UNSENT': base = base.filter(r => r.isError && !sentRecordsSet.has(r.ma_lk)); break;
            case 'VALID': base = base.filter(r => !r.isError); break;
            case 'VALID_SENT': base = base.filter(r => !r.isError && sentRecordsSet.has(r.ma_lk)); break;
            case 'VALID_UNSENT': base = base.filter(r => !r.isError && !sentRecordsSet.has(r.ma_lk)); break;
            default: break;
        }

        const startDate = ngayRaRange?.[0];
        const endDate = ngayRaRange?.[1];
        if (startDate || endDate) {
            const startNum = startDate ? Number(startDate.format('YYYYMMDD')) : null;
            const endNum = endDate ? Number(endDate.format('YYYYMMDD')) : null;
            base = base.filter(r => {
                const rowDateNum = extractReportDateNum(r.ngay_ra);
                if (rowDateNum === null) return false;
                if (startNum !== null && rowDateNum < startNum) return false;
                if (endNum !== null && rowDateNum > endNum) return false;
                return true;
            });
        }

        return base;
    }, [fullDataSource, filterType, sentRecordsSet, ngayRaRange]);

    // Filter Logic: Gom nhóm theo Tên quy tắc trên tập đã lọc
    const uniqueRules = useMemo(() => {
        const ruleCountMap = new Map<string, { count: number, value: string }>();
        statusAndDateFilteredRows.forEach(r => {
            if (r.ten_quy_tac) {
                const current = ruleCountMap.get(r.ten_quy_tac) || { count: 0, value: r.ten_quy_tac };
                current.count += 1;
                ruleCountMap.set(r.ten_quy_tac, current);
            }
        });
        return Array.from(ruleCountMap.values())
            .sort((a, b) => b.count - a.count || a.value.localeCompare(b.value))
            .map(item => ({
                value: item.value,
                label: `${item.value} (${item.count})`
            }));
    }, [statusAndDateFilteredRows]);

    const filteredDataSource = useMemo(() => {
        if (!searchErrorText) return statusAndDateFilteredRows;
        const lowerSearch = searchErrorText.toLowerCase().trim();
        return statusAndDateFilteredRows.filter(r =>
            (r.ten_quy_tac || '').toLowerCase().includes(lowerSearch) ||
            (r.chi_tiet_loi || '').toLowerCase().includes(lowerSearch)
        );
    }, [statusAndDateFilteredRows, searchErrorText]);

    // Update URL when filter changes
    const handleFilterChange = (value: string) => {
        setFilterType(value);
        router.replace(`?filter=${value}`);
    };

    const handleExportExcel = async () => {
        if (filteredDataSource.length === 0) {
            message.warning("Không có dữ liệu để xuất");
            return;
        }

        const workbook = new ExcelJS.Workbook();
        const worksheet = workbook.addWorksheet('Báo cáo lỗi');
        worksheet.columns = [
            { header: 'STT', key: 'stt', width: 5 },
            { header: 'Mã BN', key: 'ma_bn', width: 14 },
            { header: 'Tên quy tắc', key: 'ten_quy_tac', width: 30 },
            { header: 'Mã Khoa', key: 'ma_khoa', width: 10 },
            { header: 'Tên Khoa', key: 'ten_khoa', width: 25 },
            { header: 'Họ tên', key: 'ho_ten', width: 25 },
            { header: 'Mã Bệnh Chính', key: 'ma_benh_chinh', width: 15 },
            { header: 'Mã Bệnh KT', key: 'ma_benh_kt', width: 15 },
            { header: 'Mã Bệnh YHCT', key: 'ma_benh_yhct', width: 15 },
            { header: 'Ngày vào', key: 'ngay_vao', width: 16 },
            { header: 'Ngày ra', key: 'ngay_ra', width: 16 },
            { header: 'Mã Bác sĩ', key: 'ma_bac_si', width: 12 },
            { header: 'Tên Bác sĩ', key: 'ten_bac_si', width: 25 },
            { header: 'Mã NTH', key: 'nguoi_thuc_hien', width: 12 },
            { header: 'Tên NTH', key: 'ten_nguoi_thuc_hien', width: 25 },
            { header: 'Ngày YL', key: 'ngay_yl', width: 16 },
            { header: 'Ngày TH YL', key: 'ngay_th_yl', width: 16 },
            { header: 'Ngày KQ', key: 'ngay_kq', width: 16 },
            { header: 'Ngày Vào Nội Trú', key: 'ngay_vao_noi_tru', width: 16 },
            { header: 'Mã DV/Thuốc', key: 'ma_dv', width: 15 },
            { header: 'Chi tiết lỗi', key: 'chi_tiet_loi', width: 60 },
            { header: 'PP Vô Cảm', key: 'pp_vo_cam', width: 12 },
            { header: 'Mã giường / Mã máy', key: 'ma_giuong', width: 16 },
            { header: 'Tên DV/Thuốc', key: 'ten_dv', width: 40 },
            { header: 'Đơn giá BH', key: 'don_gia_bh', width: 15 },
            { header: 'Mã LK', key: 'ma_lk', width: 14 },
            { header: 'Mã thẻ', key: 'ma_the', width: 20 },
            { header: 'Mã đối tượng KCB', key: 'ma_doituong_kcb', width: 15 },
        ];
        worksheet.getRow(1).font = { bold: true };

        // Recalculate STT for export
        filteredDataSource.forEach((row, idx) => {
            worksheet.addRow({
                ...row,
                stt: idx + 1,
                ten_khoa: resolveTenKhoa(row.ma_khoa),
                ten_bac_si: resolveStaffName(row.ma_bac_si),
                ten_nguoi_thuc_hien: resolveStaffName(row.nguoi_thuc_hien)
            });
        });

        const buffer = await workbook.xlsx.writeBuffer();
        const blob = new Blob([buffer], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
        saveAs(blob, `Bao_cao_${filterType}_${new Date().toISOString().slice(0, 10)}.xlsx`);
    };

    const executeSaveErrors = async (errorsPayload: Array<Record<string, unknown>>, reopenExplained: boolean) => {
        try {
            setIsSubmittingErrors(true);
            message.loading({ content: 'Đang lưu lỗi vào hệ thống...', key: 'saveErrors' });
            const res = await fetch(`${getBasePath()}/api/error-management/xml-errors`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ errors: errorsPayload, allowReopenExplained: reopenExplained })
            });

            if (res.ok) {
                const data = await res.json();
                const reopened = Number(data.reopenedCount || 0);
                const pendingSkipped = Number(data.pendingDuplicateCount || 0);
                if (data.count === 0 && data.duplicateCount > 0) {
                    message.warning({
                        content: `Không có lỗi nào được lưu (đã bỏ qua ${pendingSkipped} lỗi Chưa xử lý${data.explainedDuplicateCount > 0 && !reopenExplained ? `, ${data.explainedDuplicateCount} lỗi Đã xử lý` : ''})!`,
                        key: 'saveErrors'
                    });
                } else if (data.duplicateCount > 0 || reopened > 0) {
                    const details: string[] = [];
                    if (reopened > 0) details.push(`gồm ${reopened} lỗi Đã xử lý nhưng vẫn còn lỗi`);
                    if (data.duplicateCount > 0) details.push(`bỏ qua ${data.duplicateCount} lỗi trùng`);
                    message.success({
                        content: `Lưu thành công ${data.count} lỗi vào hệ thống (${details.join('; ')})!`,
                        key: 'saveErrors'
                    });
                } else {
                    message.success({ content: `Lưu thành công ${data.count} lỗi vào hệ thống!`, key: 'saveErrors' });
                }
                setSavePreviewOpen(false);
                setPendingErrorsPayload([]);
                setSavePreviewStats(null);
            } else {
                const err = await res.json();
                message.error({ content: `Lỗi: ${err.error}`, key: 'saveErrors' });
            }
        } catch (error) {
            message.error({ content: 'Không thể kết nối đến máy chủ', key: 'saveErrors' });
        } finally {
            setIsSubmittingErrors(false);
        }
    };

    const handleSaveErrorsToDB = async () => {
        const errorRows = filteredDataSource.filter(r => r.isError);
        
        if (errorRows.length === 0) {
            message.warning("Không có dữ liệu lỗi để lưu");
            return;
        }

        const errorsToSave = errorRows.map(item => {
            const parseDateString = (d: any) => {
                if (!d) return null;
                if (d instanceof Date) return isNaN(d.getTime()) ? null : d;
                const dStr = String(d).trim();
                if (!dStr) return null;
                if (/^\d{14}$/.test(dStr)) {
                    return new Date(`${dStr.slice(0, 4)}-${dStr.slice(4, 6)}-${dStr.slice(6, 8)}T${dStr.slice(8, 10)}:${dStr.slice(10, 12)}:${dStr.slice(12, 14)}`);
                }
                if (/^\d{12}$/.test(dStr)) {
                    return new Date(`${dStr.slice(0, 4)}-${dStr.slice(4, 6)}-${dStr.slice(6, 8)}T${dStr.slice(8, 10)}:${dStr.slice(10, 12)}:00`);
                }
                if (/^\d{8}$/.test(dStr)) {
                    return new Date(`${dStr.slice(0, 4)}-${dStr.slice(4, 6)}-${dStr.slice(6, 8)}T00:00:00`);
                }
                const vnMatch = dStr.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})(?:\s+(\d{1,2}):(\d{1,2})(?::(\d{1,2}))?)?$/);
                if (vnMatch) {
                    const day = vnMatch[1].padStart(2, '0');
                    const month = vnMatch[2].padStart(2, '0');
                    const year = vnMatch[3];
                    const hour = (vnMatch[4] || '00').padStart(2, '0');
                    const min = (vnMatch[5] || '00').padStart(2, '0');
                    const sec = (vnMatch[6] || '00').padStart(2, '0');
                    const parsed = new Date(`${year}-${month}-${day}T${hour}:${min}:${sec}`);
                    return isNaN(parsed.getTime()) ? null : parsed;
                }
                const parsed = new Date(dStr);
                return isNaN(parsed.getTime()) ? null : parsed;
            };

            return {
                ma_lk: item.ma_lk || '',
                ma_bn: item.ma_bn || '',
                ma_khoa: item.ma_khoa || '',
                ho_ten: item.ho_ten || '',
                ma_the: item.ma_the || '',
                ngay_vao: parseDateString(item.ngay_vao),
                ngay_ra: parseDateString(item.ngay_ra),
                ngay_yl: parseDateString(item.ngay_yl),
                ngay_th_yl: parseDateString(item.ngay_th_yl),
                ngay_kq: parseDateString(item.ngay_kq),
                ngay_vao_noi_tru: parseDateString(item.ngay_vao_noi_tru),
                ma_dv: item.ma_dv || '',
                ten_dv: item.ten_dv || '',
                don_gia_bh: item.don_gia_bh || '',
                ten_khoa: resolveTenKhoa(item.ma_khoa),
                ma_khoa_rv: item.ma_khoa_rv || '',
                ten_khoa_rv: item.ma_khoa_rv ? resolveTenKhoa(item.ma_khoa_rv) : (item.ten_khoa_rv || ''),
                ma_doituong_kcb: item.ma_doituong_kcb || '',
                chi_tiet_loi: item.chi_tiet_loi || 'Lỗi XML',
                sourceType: 'XML'
            };
        });

        try {
            message.loading({ content: 'Đang kiểm tra dữ liệu trùng trước khi lưu...', key: 'saveErrors' });
            const dryRes = await fetch(`${getBasePath()}/api/error-management/xml-errors`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ errors: errorsToSave, dryRun: true })
            });

            if (!dryRes.ok) {
                const err = await dryRes.json();
                message.error({ content: `Lỗi: ${err.error}`, key: 'saveErrors' });
                return;
            }

            const dryData: SaveErrorsPreviewStats = await dryRes.json();
            if (dryData.pendingDuplicateCount === 0 && dryData.explainedDuplicateCount === 0) {
                await executeSaveErrors(errorsToSave, true);
            } else {
                message.destroy('saveErrors');
                setPendingErrorsPayload(errorsToSave);
                setSavePreviewStats(dryData);
                setAllowReopenExplained(true);
                setSavePreviewOpen(true);
            }
        } catch (error) {
            message.error({ content: 'Không thể kết nối đến máy chủ', key: 'saveErrors' });
        }
    };

    const confirmSaveFromPreview = async () => {
        if (pendingErrorsPayload.length === 0) return;
        await executeSaveErrors(pendingErrorsPayload, allowReopenExplained);
    };

    const handleSaveToServer = () => {
        if (filteredDataSource.length === 0) {
            message.warning("Không có dữ liệu để lưu");
            return;
        }
        const now = new Date();
        const timestamp = `${now.getFullYear()}${(now.getMonth()+1).toString().padStart(2,'0')}${now.getDate().toString().padStart(2,'0')}_${now.getHours().toString().padStart(2,'0')}${now.getMinutes().toString().padStart(2,'0')}${now.getSeconds().toString().padStart(2,'0')}`;
        setSaveFileName(`Bao_cao_${filterType}_${timestamp}`);
        setSaveNote('');
        setIsSaveModalVisible(true);
    };

    const confirmSaveToServer = async () => {
        setIsSaveModalVisible(false);
        setIsSaving(true);
        try {
            const workbook = new ExcelJS.Workbook();
            const worksheet = workbook.addWorksheet('Báo cáo lỗi');
            worksheet.columns = [
                { header: 'STT', key: 'stt', width: 5 },
                { header: 'Mã BN', key: 'ma_bn', width: 14 },
                { header: 'Tên quy tắc', key: 'ten_quy_tac', width: 30 },
                { header: 'Mã Khoa', key: 'ma_khoa', width: 10 },
                { header: 'Tên Khoa', key: 'ten_khoa', width: 25 },
                { header: 'Mã Khoa RV', key: 'ma_khoa_rv', width: 12 },
                { header: 'Tên Khoa RV', key: 'ten_khoa_rv', width: 25 },
                { header: 'Họ tên', key: 'ho_ten', width: 25 },
                { header: 'Mã Bệnh Chính', key: 'ma_benh_chinh', width: 15 },
                { header: 'Mã Bệnh KT', key: 'ma_benh_kt', width: 15 },
                { header: 'Mã Bệnh YHCT', key: 'ma_benh_yhct', width: 15 },
                { header: 'Ngày vào', key: 'ngay_vao', width: 16 },
                { header: 'Ngày ra', key: 'ngay_ra', width: 16 },
                { header: 'Mã Bác sĩ', key: 'ma_bac_si', width: 12 },
                { header: 'Tên Bác sĩ', key: 'ten_bac_si', width: 25 },
                { header: 'Mã NTH', key: 'nguoi_thuc_hien', width: 12 },
                { header: 'Tên NTH', key: 'ten_nguoi_thuc_hien', width: 25 },
                { header: 'Ngày YL', key: 'ngay_yl', width: 16 },
                { header: 'Ngày TH YL', key: 'ngay_th_yl', width: 16 },
                { header: 'Ngày KQ', key: 'ngay_kq', width: 16 },
                { header: 'Ngày Vào Nội Trú', key: 'ngay_vao_noi_tru', width: 16 },
                { header: 'Mã DV/Thuốc', key: 'ma_dv', width: 15 },
                { header: 'Chi tiết lỗi', key: 'chi_tiet_loi', width: 60 },
                { header: 'PP Vô Cảm', key: 'pp_vo_cam', width: 12 },
                { header: 'Mã giường / Mã máy', key: 'ma_giuong', width: 16 },
                { header: 'Tên DV/Thuốc', key: 'ten_dv', width: 40 },
                { header: 'Đơn giá BH', key: 'don_gia_bh', width: 15 },
                { header: 'Mã LK', key: 'ma_lk', width: 14 },
                { header: 'Mã thẻ', key: 'ma_the', width: 20 },
                { header: 'Mã đối tượng KCB', key: 'ma_doituong_kcb', width: 15 },
            ];
            worksheet.getRow(1).font = { bold: true };

            filteredDataSource.forEach((row, idx) => {
                worksheet.addRow({
                    ...row,
                    stt: idx + 1,
                    ten_khoa: resolveTenKhoa(row.ma_khoa),
                    ten_bac_si: resolveStaffName(row.ma_bac_si),
                    ten_nguoi_thuc_hien: resolveStaffName(row.nguoi_thuc_hien)
                });
            });

            const buffer = await workbook.xlsx.writeBuffer();
            const blob = new Blob([buffer], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
            
            const safeName = (saveFileName || `Bao_cao_${filterType}`).replace(/[^a-zA-Z0-9.\-_]/g, '_');
            const fileName = `${safeName}.xlsx`;

            const formData = new FormData();
            formData.append('file', blob, fileName);
            formData.append('note', saveNote);

            const res = await fetch('/api/saved-reports', {
                method: 'POST',
                body: formData
            });

            const data = await res.json();
            if (res.ok) {
                message.success('Đã lưu file lên máy chủ thành công!');
            } else {
                message.error('Lỗi khi lưu file: ' + data.error);
            }
        } catch (error) {
            console.error('Error saving to server:', error);
            message.error('Có lỗi xảy ra khi lưu file');
        } finally {
            setIsSaving(false);
        }
    };

    const renderCopyable = (text: string) => {
        if (!text) return text;
        return (
            <Tooltip title="Click để copy">
                <span
                    className="cursor-pointer hover:text-blue-600 hover:underline transition-colors block truncate"
                    onClick={(e) => {
                        e.stopPropagation(); // Prevent row click
                        copyToClipboard(text);
                        message.success('Đã copy: ' + text);
                    }}
                >
                    {text}
                </span>
            </Tooltip>
        );
    };

    const createOnCell = (dataIndex: keyof ReportRow) => (record: ReportRow) => {
        return {
            onClick: (e: React.MouseEvent) => {
                const text = String(record[dataIndex] || '');
                if (text) {
                    copyToClipboard(text);
                    message.success('Đã copy: ' + text);
                }
                setSelectedRowKey(record.key);
            },
            style: { cursor: 'pointer' }
        };
    };

    const columns = [
        { title: 'STT', dataIndex: 'stt', key: 'stt', width: 50, fixed: 'left' as const, align: 'center' as const, render: (_: any, __: any, index: number) => index + 1 },
        { title: 'Mã BN', dataIndex: 'ma_bn', key: 'ma_bn', width: 120, onCell: createOnCell('ma_bn') },
        {
            title: 'Mã Khoa',
            dataIndex: 'ma_khoa',
            key: 'ma_khoa',
            width: 100,
            onCell: createOnCell('ma_khoa'),
            render: (text: string) => <span className="font-bold text-blue-700">{text}</span>
        },
        {
            title: 'Tên Khoa',
            dataIndex: 'ten_khoa',
            key: 'ten_khoa',
            width: 200,
            render: (_: any, record: ReportRow) => <span className="text-slate-600">{resolveTenKhoa(record.ma_khoa)}</span>
        },
        {
            title: 'Khoa RV',
            dataIndex: 'ma_khoa_rv',
            key: 'ma_khoa_rv',
            width: 160,
            render: (_: any, record: ReportRow) => (
                <span className="text-slate-600 text-xs" title={record.ma_khoa_rv ? `${record.ma_khoa_rv} - ${resolveTenKhoa(record.ma_khoa_rv)}` : ''}>
                    {record.ma_khoa_rv ? `${record.ma_khoa_rv} - ${resolveTenKhoa(record.ma_khoa_rv)}` : '-'}
                </span>
            )
        },
        { title: 'Họ tên', dataIndex: 'ho_ten', key: 'ho_ten', width: 180, onCell: createOnCell('ho_ten') },
        { title: 'Mã Bệnh Chính', dataIndex: 'ma_benh_chinh', key: 'ma_benh_chinh', width: 120, onCell: createOnCell('ma_benh_chinh') },
        { title: 'Mã Bệnh KT', dataIndex: 'ma_benh_kt', key: 'ma_benh_kt', width: 120, onCell: createOnCell('ma_benh_kt') },
        { title: 'Mã Bệnh YHCT', dataIndex: 'ma_benh_yhct', key: 'ma_benh_yhct', width: 120, onCell: createOnCell('ma_benh_yhct') },
        { title: 'Ngày vào', dataIndex: 'ngay_vao', key: 'ngay_vao', width: 140, onCell: createOnCell('ngay_vao') },
        { title: 'Ngày ra', dataIndex: 'ngay_ra', key: 'ngay_ra', width: 140, onCell: createOnCell('ngay_ra') },
        { title: 'Mã Bác sĩ', dataIndex: 'ma_bac_si', key: 'ma_bac_si', width: 120, onCell: createOnCell('ma_bac_si') },
        { 
            title: 'Tên Bác sĩ', 
            dataIndex: 'ten_bac_si', 
            key: 'ten_bac_si', 
            width: 180, 
            render: (_: any, record: ReportRow) => {
                const name = resolveStaffName(record.ma_bac_si);
                return <span className="text-slate-700 truncate block font-medium" title={name}>{name}</span>;
            }
        },
        { title: 'Mã NTH', dataIndex: 'nguoi_thuc_hien', key: 'nguoi_thuc_hien', width: 120, onCell: createOnCell('nguoi_thuc_hien') },
        { 
            title: 'Tên NTH', 
            dataIndex: 'ten_nguoi_thuc_hien', 
            key: 'ten_nguoi_thuc_hien', 
            width: 180, 
            render: (_: any, record: ReportRow) => {
                const name = resolveStaffName(record.nguoi_thuc_hien);
                return <span className="text-slate-700 truncate block font-medium" title={name}>{name}</span>;
            }
        },
        { title: 'Ngày TH YL', dataIndex: 'ngay_th_yl', key: 'ngay_th_yl', width: 140, onCell: createOnCell('ngay_th_yl') },
        { title: 'Ngày KQ', dataIndex: 'ngay_kq', key: 'ngay_kq', width: 140, onCell: createOnCell('ngay_kq') },
        { title: 'Ngày Vào NT', dataIndex: 'ngay_vao_noi_tru', key: 'ngay_vao_noi_tru', width: 140, onCell: createOnCell('ngay_vao_noi_tru') },
        { title: 'Ngày YL', dataIndex: 'ngay_yl', key: 'ngay_yl', width: 140, onCell: createOnCell('ngay_yl') },
        { title: 'Mã DV/Thuốc', dataIndex: 'ma_dv', key: 'ma_dv', width: 120, onCell: createOnCell('ma_dv'), sorter: (a: ReportRow, b: ReportRow) => (a.ma_dv || '').localeCompare(b.ma_dv || '') },
        {
            title: 'Chi tiết lỗi',
            dataIndex: 'chi_tiet_loi',
            key: 'chi_tiet_loi',
            width: 320,
            onCell: createOnCell('chi_tiet_loi'),
            render: (_: any, record: ReportRow) => record.chi_tiet_loi ? (
                <Tooltip title={record.chi_tiet_loi}>
                    <div>
                        {record.ten_quy_tac && (
                            <div className="font-semibold text-blue-700 text-xs mb-0.5">{record.ten_quy_tac}</div>
                        )}
                        <div className="truncate text-red-600 text-xs">{record.chi_tiet_loi}</div>
                    </div>
                </Tooltip>
            ) : <Tag color="success">Hợp lệ</Tag>,
            filters: [
                { text: 'Chỉ có lỗi', value: 'hasError' },
                { text: 'Hợp lệ', value: 'valid' }
            ],
            onFilter: (value: any, record: ReportRow) => {
                if (value === 'hasError') return record.isError;
                if (value === 'valid') return !record.isError;
                return true;
            },
        },
        { title: 'PP Vô Cảm', dataIndex: 'pp_vo_cam', key: 'pp_vo_cam', width: 100, onCell: createOnCell('pp_vo_cam') },
        { title: 'Mã giường / Mã máy', dataIndex: 'ma_giuong', key: 'ma_giuong', width: 130, onCell: createOnCell('ma_giuong') },
        {
            title: 'Tên DV/Thuốc', dataIndex: 'ten_dv', key: 'ten_dv', width: 250, ellipsis: true, onCell: createOnCell('ten_dv'), render: (text: string) => (
                <Tooltip title={text}>
                    <div className="truncate">{text}</div>
                </Tooltip>
            )
        },
        { title: 'Đơn giá BH', dataIndex: 'don_gia_bh', key: 'don_gia_bh', width: 120, onCell: createOnCell('don_gia_bh') },
        { 
            title: 'Mã LK', dataIndex: 'ma_lk', key: 'ma_lk', width: 140, onCell: createOnCell('ma_lk'),
            render: (text: string) => {
                const isSent = sentRecordsSet.has(text);
                return (
                    <div className="flex items-center gap-1">
                        <span>{text}</span>
                        {isSent && <Tag color="orange" className="m-0 px-1 text-[10px] leading-tight font-bold border-orange-300">Đã gửi</Tag>}
                    </div>
                );
            }
        },
        { title: 'Mã thẻ', dataIndex: 'ma_the', key: 'ma_the', width: 150, onCell: createOnCell('ma_the') },
        { title: 'Mã đối tượng', dataIndex: 'ma_doituong_kcb', key: 'ma_doituong_kcb', width: 120, onCell: createOnCell('ma_doituong_kcb') },
    ];

    const [selectedRowKey, setSelectedRowKey] = useState<string | null>(null);

    const handleRowClick = (record: ReportRow) => {
        setSelectedRowKey(record.key);
    };

    return (
        <div className="min-h-screen bg-slate-50 p-6 pt-12">
            <div className="max-w-[1800px] mx-auto space-y-6">
                <Breadcrumb
                    items={[
                        { title: <Link href="/xml-checker">Trang chủ</Link> },
                        { title: 'Báo cáo chi tiết' },
                    ]}
                />

                <Card
                    title={
                        <div className="flex items-center gap-3">
                            <Link href="/xml-checker">
                                <Button icon={<ArrowLeftOutlined />} type="text" shape="circle" />
                            </Link>
                            <span className="text-xl font-bold bg-gradient-to-r from-blue-700 to-cyan-600 bg-clip-text text-transparent">
                                Báo cáo chi tiết
                            </span>
                        </div>
                    }
                    extra={
                        <Space wrap size="small">
                            <DatePicker.RangePicker
                                format="DD/MM/YYYY"
                                placeholder={['Từ ngày ra', 'Đến ngày ra']}
                                value={ngayRaRange}
                                onChange={(dates) => setNgayRaRange(dates as [Dayjs | null, Dayjs | null] | null)}
                                allowEmpty={[true, true]}
                                style={{ width: 245 }}
                            />
                            <AutoComplete
                                placeholder="Tìm hoặc chọn tên quy tắc..."
                                allowClear
                                style={{ width: 320 }}
                                options={uniqueRules}
                                value={searchErrorText}
                                onChange={(val) => setSearchErrorText(val)}
                                filterOption={(inputValue, option) =>
                                    (option?.value ?? '').toUpperCase().includes(inputValue.toUpperCase()) ||
                                    (String(option?.label ?? '')).toUpperCase().includes(inputValue.toUpperCase())
                                }
                            />
                            <Select
                                value={filterType}
                                onChange={handleFilterChange}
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
                            <Button
                                type="primary"
                                icon={<FileExcelOutlined />}
                                onClick={handleExportExcel}
                                className="bg-green-600 hover:bg-green-700"
                            >
                                Xuất Excel
                            </Button>
                            <Button
                                type="primary"
                                icon={<CloudUploadOutlined />}
                                onClick={handleSaveToServer}
                                loading={isSaving}
                                className="bg-blue-600 hover:bg-blue-700"
                            >
                                Lưu Excel máy chủ
                            </Button>
                            <Button
                                type="primary"
                                icon={<CloudUploadOutlined />}
                                onClick={handleSaveErrorsToDB}
                                className="bg-purple-600 hover:bg-purple-700 shadow-md shadow-purple-200"
                            >
                                Lưu lỗi vào CSDL
                            </Button>
                        </Space>
                    }
                    variant="borderless"
                    className="shadow-md rounded-2xl"
                >
                    <Table
                        dataSource={filteredDataSource}
                        columns={columns}
                        loading={loading}
                        scroll={{ x: 1800, y: 'calc(100vh - 250px)' }}
                        pagination={{
                            defaultPageSize: 20,
                            showSizeChanger: true,
                            pageSizeOptions: ['20', '50', '100', '500'],
                            showTotal: (total) => `Tổng ${total} bản ghi`
                        }}
                        size="small"
                        onRow={(record) => ({
                            onClick: () => setSelectedRowKey(record.key), // Only Select
                        })}
                        rowClassName={(record) => record.key === selectedRowKey
                            ? 'bg-yellow-100 font-medium'
                            : (record.isError ? "bg-red-50/50 hover:bg-red-50" : "")
                        }
                        bordered
                    />
                </Card>

                <Modal
                    title="Nhập thông tin cho báo cáo lưu"
                    open={isSaveModalVisible}
                    onOk={confirmSaveToServer}
                    onCancel={() => setIsSaveModalVisible(false)}
                    okText="Lưu"
                    cancelText="Hủy"
                >
                    <div className="space-y-4">
                        <div>
                            <div className="mb-1 font-medium text-slate-600">Tên file (không bao gồm .xlsx)</div>
                            <Input
                                placeholder="Nhập tên file"
                                value={saveFileName}
                                onChange={(e) => setSaveFileName(e.target.value)}
                            />
                        </div>
                        <div>
                            <div className="mb-1 font-medium text-slate-600">Ghi chú (tùy chọn)</div>
                            <Input.TextArea
                                rows={4}
                                placeholder="Nhập ghi chú (VD: số liệu từ ngày... đến ngày...)"
                                value={saveNote}
                                onChange={(e) => setSaveNote(e.target.value)}
                            />
                        </div>
                    </div>
                </Modal>

                <Modal
                    title="Cảnh báo lỗi đã từng lưu vào CSDL"
                    open={savePreviewOpen}
                    onOk={confirmSaveFromPreview}
                    onCancel={() => {
                        setSavePreviewOpen(false);
                        setPendingErrorsPayload([]);
                        setSavePreviewStats(null);
                    }}
                    okText={`Xác nhận lưu (${(savePreviewStats?.newCount || 0) + (allowReopenExplained ? (savePreviewStats?.explainedDuplicateCount || 0) : 0)} lỗi)`}
                    cancelText="Hủy"
                    confirmLoading={isSubmittingErrors}
                    okButtonProps={{
                        disabled: ((savePreviewStats?.newCount || 0) + (allowReopenExplained ? (savePreviewStats?.explainedDuplicateCount || 0) : 0)) === 0
                    }}
                    width={580}
                >
                    {savePreviewStats && (
                        <div className="space-y-3 pt-1">
                            <div className="text-sm text-slate-600">
                                Hệ thống kiểm tra <b>{savePreviewStats.totalRequested}</b> dòng lỗi chuẩn bị lưu và phát hiện có dữ liệu đã lưu từ trước:
                            </div>

                            <div className="grid grid-cols-1 gap-2 rounded-lg border border-slate-200 bg-slate-50 p-3 text-sm">
                                <div className="flex items-center justify-between">
                                    <span className="text-emerald-700 font-medium">1. Lỗi mới hoàn toàn (sẽ lưu):</span>
                                    <Tag color="success" className="m-0 font-bold">{savePreviewStats.newCount} dòng</Tag>
                                </div>
                                <div className="flex items-center justify-between">
                                    <span className="text-amber-700 font-medium">2. Đã lưu &amp; Đã xử lý nhưng nay vẫn còn lỗi:</span>
                                    <Tag color="warning" className="m-0 font-bold">{savePreviewStats.explainedDuplicateCount} dòng</Tag>
                                </div>
                                <div className="flex items-center justify-between">
                                    <span className="text-red-700 font-medium">3. Đã lưu &amp; Chưa xử lý (chặn lưu trùng):</span>
                                    <Tag color="error" className="m-0 font-bold">{savePreviewStats.pendingDuplicateCount} dòng</Tag>
                                </div>
                            </div>

                            {savePreviewStats.explainedDuplicateCount > 0 && (
                                <div className="rounded-lg border border-amber-200 bg-amber-50 p-3">
                                    <Checkbox
                                        checked={allowReopenExplained}
                                        onChange={(e) => setAllowReopenExplained(e.target.checked)}
                                    >
                                        <span className="font-medium text-slate-800">
                                            Cho phép tạo dòng lỗi mới cho các việc Đã xử lý nhưng vẫn còn lỗi ({savePreviewStats.explainedDuplicateCount} dòng)
                                        </span>
                                    </Checkbox>
                                    <div className="text-xs text-slate-500 mt-1 pl-6">
                                        Bản ghi cũ đã xử lý vẫn được giữ nguyên lịch sử; dòng lỗi mới sẽ tạo ở trạng thái Chờ xử lý (PENDING).
                                    </div>
                                </div>
                            )}

                            {((savePreviewStats.newCount || 0) + (allowReopenExplained ? (savePreviewStats.explainedDuplicateCount || 0) : 0)) === 0 && (
                                <Alert
                                    type="warning"
                                    showIcon
                                    title="Không có dòng lỗi nào hợp lệ để lưu (các lỗi chưa xử lý không được phép lưu trùng)."
                                />
                            )}
                        </div>
                    )}
                </Modal>
            </div>
        </div>
    );
}
