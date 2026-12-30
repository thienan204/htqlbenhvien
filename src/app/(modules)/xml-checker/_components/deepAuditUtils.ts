import type { Dayjs } from 'dayjs';
import type { HosoRecord } from '@/lib/xml';
import type { MachineAuditItem } from './machineAuditCalculator';
import type { BedDaysRecordAudit } from './bedDaysCalculator';
import type { KcbTypeRecordAudit } from './kcbTypeCalculator';
import type { DoiTuongKcbRecordAudit } from './doiTuongKcbCalculator';

export type NgayRaRange = [Dayjs | null, Dayjs | null] | null;

export type XmlErrorAuditType =
    | 'MACHINE_AUDIT'
    | 'BED_DAYS_AUDIT'
    | 'KCB_TYPE_AUDIT'
    | 'PL5_AUDIT'
    | 'DETAILED_REPORT';

export type XmlErrorRoutingTarget = 'DEPT' | 'IT_ONLY';

export type XmlErrorDefaultRoutingMap = Record<XmlErrorAuditType, XmlErrorRoutingTarget>;

export const AUDIT_TYPE_LABELS: Record<XmlErrorAuditType, string> = {
    MACHINE_AUDIT: 'Đối soát Mã máy XML3',
    BED_DAYS_AUDIT: 'Kiểm soát Tiền ngày giường',
    KCB_TYPE_AUDIT: 'Rà soát Loại KCB (TT25)',
    PL5_AUDIT: 'Rà soát Mã đối tượng KCB (PL5)',
    DETAILED_REPORT: 'Báo cáo chi tiết kiểm tra XML',
};

export interface XmlErrorDbPayload {
    ma_lk: string;
    ma_bn: string;
    ma_khoa: string;
    ho_ten: string;
    ma_the: string;
    ngay_vao: string | Date | null;
    ngay_ra: string | Date | null;
    ngay_yl?: string | Date | null;
    ngay_th_yl?: string | Date | null;
    ngay_kq?: string | Date | null;
    ngay_vao_noi_tru?: string | Date | null;
    ma_dv?: string;
    ten_dv?: string;
    ma_doituong_kcb?: string;
    don_gia_bh?: string;
    ma_may?: string;
    ten_khoa?: string;
    ma_khoa_rv?: string;
    ten_khoa_rv?: string;
    chi_tiet_loi: string;
    khoang_thoi_gian_trung?: string;
    sourceType: 'XML';
}

/**
 * Chuẩn hóa chuỗi ngày XML (YYYYMMDDHHmm, YYYYMMDD, YYYY-MM-DD...) về số YYYYMMDD để so sánh nhanh theo ngày.
 */
export function extractXmlDateNum(val: unknown): number | null {
    if (val === null || val === undefined) return null;
    const digits = String(val).replace(/\D/g, '');
    if (digits.length < 8) return null;
    const num = Number(digits.slice(0, 8));
    return Number.isFinite(num) ? num : null;
}

export interface NgayRaSelectOption {
    value: string;
    label: string;
    count: number;
}

/**
 * Chuẩn hóa chuỗi ngày XML về khóa 'YYYYMMDD' (hoặc 'UNKNOWN').
 */
export function extractXmlDateKey(val: unknown): string {
    const num = extractXmlDateNum(val);
    return num !== null ? String(num) : 'UNKNOWN';
}

/**
 * Định dạng khóa 'YYYYMMDD' sang 'DD/MM/YYYY'.
 */
export function formatXmlDateKeyLabel(dateKey: string): string {
    if (!dateKey || dateKey === 'UNKNOWN' || dateKey.length !== 8) {
        return 'Không xác định';
    }
    return `${dateKey.slice(6, 8)}/${dateKey.slice(4, 6)}/${dateKey.slice(0, 4)}`;
}

/**
 * Gom nhóm & đếm số dòng/hồ sơ theo từng ngày ra viện (sắp xếp mới nhất lên đầu).
 */
export function buildNgayRaFilterOptions<T>(
    items: T[],
    getNgayRa: (item: T) => unknown,
    unitLabel = 'lỗi'
): NgayRaSelectOption[] {
    const map = new Map<string, number>();
    items.forEach((item) => {
        const key = extractXmlDateKey(getNgayRa(item));
        map.set(key, (map.get(key) || 0) + 1);
    });

    return Array.from(map.entries())
        .sort((a, b) => {
            if (a[0] === 'UNKNOWN') return 1;
            if (b[0] === 'UNKNOWN') return -1;
            return b[0].localeCompare(a[0]);
        })
        .map(([key, count]) => ({
            value: key,
            label:
                key === 'UNKNOWN'
                    ? `Không rõ ngày ra (${count} ${unitLabel})`
                    : `Ra viện ${formatXmlDateKeyLabel(key)} (${count} ${unitLabel})`,
            count,
        }));
}

/**
 * Lọc danh sách HosoRecord theo khoảng ngày ra viện (XML1.NGAY_RA), bao gồm cả 2 đầu mút.
 */
export function filterRecordsByNgayRaRange<T extends { summary?: { NGAY_RA?: unknown } }>(
    records: T[],
    range: NgayRaRange
): T[] {
    if (!range || (!range[0] && !range[1])) {
        return records;
    }
    const startNum = range[0] ? Number(range[0].format('YYYYMMDD')) : null;
    const endNum = range[1] ? Number(range[1].format('YYYYMMDD')) : null;

    return records.filter((rec) => {
        const raNum = extractXmlDateNum(rec?.summary?.NGAY_RA);
        if (raNum === null) return false;
        if (startNum !== null && raNum < startNum) return false;
        if (endNum !== null && raNum > endNum) return false;
        return true;
    });
}

/**
 * Tạo Map tra cứu nhanh HosoRecord theo MA_LK.
 */
export function buildRecordLookupMap(records: HosoRecord[]): Map<string, HosoRecord> {
    const map = new Map<string, HosoRecord>();
    records.forEach((rec) => {
        const maLk = String(rec?.summary?.MA_LK || '').trim();
        if (maLk && !map.has(maLk)) {
            map.set(maLk, rec);
        }
    });
    return map;
}

interface SummaryBaseInfo {
    ma_bn: string;
    ho_ten: string;
    ma_the: string;
    ngay_vao: string;
    ngay_ra: string;
    ngay_vao_noi_tru?: string;
    ma_doituong_kcb?: string;
    ma_khoa: string;
    ten_khoa: string;
    ma_khoa_rv: string;
    ten_khoa_rv: string;
}

function extractSummaryBaseInfo(
    record: HosoRecord | undefined,
    departments: Record<string, string>,
    fallback: {
        maBn?: string;
        hoTen?: string;
        maKhoa?: string;
        tenKhoa?: string;
        maKhoaRv?: string;
        tenKhoaRv?: string;
        ngayVao?: string;
        ngayRa?: string;
        ngayVaoNoiTru?: string;
    }
): SummaryBaseInfo {
    const s = record?.summary;
    const maKhoa = String(s?.MA_KHOA || fallback.maKhoa || '').trim();
    const maKhoaRv = String(s?.MA_KHOA_RV || fallback.maKhoaRv || maKhoa).trim();
    const tenKhoa = departments[maKhoa] || fallback.tenKhoa || maKhoa;
    const tenKhoaRv = departments[maKhoaRv] || fallback.tenKhoaRv || maKhoaRv;
    const ngayVaoNoiTru = String(s?.NGAY_VAO_NOI_TRU || fallback.ngayVaoNoiTru || '').trim();
    const maDoiTuongKcb = String(s?.MA_DOITUONG_KCB || '').trim();

    return {
        ma_bn: String(s?.MA_BN || fallback.maBn || '').trim(),
        ho_ten: String(s?.HO_TEN || fallback.hoTen || '').trim(),
        ma_the: String(s?.MA_THE_BHYT || s?.MA_THE || '').trim(),
        ngay_vao: String(s?.NGAY_VAO || fallback.ngayVao || '').trim(),
        ngay_ra: String(s?.NGAY_RA || fallback.ngayRa || '').trim(),
        ...(ngayVaoNoiTru ? { ngay_vao_noi_tru: ngayVaoNoiTru } : {}),
        ...(maDoiTuongKcb ? { ma_doituong_kcb: maDoiTuongKcb } : {}),
        ma_khoa: maKhoa,
        ten_khoa: tenKhoa,
        ma_khoa_rv: maKhoaRv,
        ten_khoa_rv: tenKhoaRv,
    };
}

export function getMachineAuditRowKey(r: MachineAuditItem): string {
    return `${r.maLk}_${r.ngayYl}_${r.maDichVu}_${r.stt}`;
}

/**
 * Chuyển đổi danh sách dòng dịch vụ XML3 từ Đối soát Mã máy sang payload lưu DB.
 */
export function mapMachineItemsToXmlErrors(
    items: MachineAuditItem[],
    recordMap: Map<string, HosoRecord>,
    departments: Record<string, string>,
    isTraKqSauTab = false
): XmlErrorDbPayload[] {
    return items.map((item) => {
        const rec = recordMap.get(item.maLk);
        const base = extractSummaryBaseInfo(rec, departments, {
            maBn: item.maBn,
            hoTen: item.hoTen,
            maKhoa: item.maKhoa,
            tenKhoa: item.tenKhoa,
            ngayVao: item.ngayVao,
            ngayRa: item.ngayRa,
        });

        const parts: string[] = [
            isTraKqSauTab ? '[Theo dõi Trả KQ sau - Mã máy XML3]' : '[Đối soát Mã máy XML3]',
            item.errorLabel || (isTraKqSauTab ? 'DV Trả KQ sau chưa gắn mã máy' : 'Lỗi mã máy'),
        ];
        if (item.invalidMaMayTokens && item.invalidMaMayTokens.length > 0) {
            parts.push(`Mã máy sai Mẫu 06: ${item.invalidMaMayTokens.join(';')}`);
        }
        if (item.suggestedMaMay) {
            const detailSuggest = item.suggestedTenTb ? ` (${item.suggestedTenTb})` : '';
            parts.push(`Đề xuất mã máy: ${item.suggestedMaMay}${detailSuggest}`);
        }
        if (item.suggestedReason) parts.push(item.suggestedReason);
        if (item.maKhoaXml3 && item.maKhoaXml3 !== base.ma_khoa) {
            parts.push(`Khoa CĐ XML3: ${item.maKhoaXml3}`);
        }

        return {
            ma_lk: item.maLk,
            ...base,
            ngay_yl: item.ngayYl || undefined,
            ngay_th_yl: item.ngayThYl || undefined,
            ngay_kq: item.ngayKq || undefined,
            ma_dv: item.maDichVu || undefined,
            ten_dv: item.tenDichVu || undefined,
            ma_may: item.maMayXml || '',
            chi_tiet_loi: parts.join(' | '),
            sourceType: 'XML',
        };
    });
}

/**
 * Kiểm tra bản ghi Kiểm soát Ngày giường có phải ca cần lưu lỗi/cảnh báo không.
 */
export function isBedDaysSavable(item: BedDaysRecordAudit): boolean {
    return item.status !== 'CORRECT' || item.warn09 || item.warnNgoaiTruGiuong;
}

/**
 * Chuyển đổi danh sách hồ sơ từ Kiểm soát Ngày giường sang payload lưu DB (1 dòng/MA_LK).
 */
export function mapBedDaysItemsToXmlErrors(
    items: BedDaysRecordAudit[],
    departments: Record<string, string>
): XmlErrorDbPayload[] {
    return items.map((item) => {
        const base = extractSummaryBaseInfo(item.rawRecord, departments, {
            maBn: item.maBn,
            hoTen: item.hoTen,
            maKhoa: item.maKhoa,
            tenKhoa: item.tenKhoa,
            maKhoaRv: item.maKhoaRv,
            tenKhoaRv: item.tenKhoaRv,
            ngayVao: item.ngayVaoStr,
            ngayRa: item.ngayRaStr,
            ngayVaoNoiTru: item.ngayVaoNoiTruStr,
        });

        const diffText = item.diffDays > 0 ? `+${item.diffDays}` : `${item.diffDays}`;
        const parts: string[] = [
            '[Kiểm soát Ngày giường]',
            `${item.statusDesc} (Chuẩn: ${item.sChuan} | Thực tế XML3: ${item.sThucTe} | Chênh: ${diffText})`,
        ];
        if (item.warn09) parts.push('Cảnh báo mã 09 (nằm <= 4 giờ)');
        if (item.warnNgoaiTruGiuong) parts.push('Ngoại trú kê giường nội trú');
        if (item.detailedReason) parts.push(item.detailedReason);
        if (item.tenKhoaChiDinhStr) parts.push(`Khoa CĐ: ${item.tenKhoaChiDinhStr}`);

        return {
            ma_lk: item.maLk,
            ...base,
            chi_tiet_loi: parts.join(' | '),
            sourceType: 'XML',
        };
    });
}

/**
 * Chuyển đổi danh sách hồ sơ từ Rà soát Loại KCB (TT25) sang payload lưu DB (1 dòng/MA_LK).
 */
export function mapKcbTypeItemsToXmlErrors(
    items: KcbTypeRecordAudit[],
    departments: Record<string, string>
): XmlErrorDbPayload[] {
    return items.map((item) => {
        const base = extractSummaryBaseInfo(item.rawRecord, departments, {
            maBn: item.maBn,
            hoTen: item.hoTen,
            maKhoa: item.maKhoaXml1 || item.maKhoa,
            tenKhoa: item.tenKhoa,
            maKhoaRv: item.maKhoaRv,
            ngayVao: item.ngayVaoStr,
            ngayRa: item.ngayRaStr,
            ngayVaoNoiTru: item.ngayVaoNoiTruStr,
        });

        const suggestText = item.suggestedMaLoaiKcb ? ` -> Đề xuất: ${item.suggestedMaLoaiKcb}` : '';
        const detail = item.summaryReason || item.violations.map((v) => v.message).join('; ');
        const parts: string[] = [
            '[Rà soát Loại KCB TT25]',
            `Hiện tại: ${item.maLoaiKcb} (${item.tenLoaiKcb})${suggestText}`,
        ];
        if (detail) parts.push(detail);
        if (item.maKhoa && item.maKhoa !== base.ma_khoa) {
            parts.push(`Khoa liên quan: ${item.maKhoa}`);
        }

        return {
            ma_lk: item.maLk,
            ...base,
            chi_tiet_loi: parts.join(' | '),
            sourceType: 'XML',
        };
    });
}

/**
 * Kiểm tra bản ghi Rà soát Mã ĐT KCB (PL5) có phải hồ sơ lỗi hoặc cảnh báo cần lưu không.
 */
export function isDoiTuongPl5Savable(item: DoiTuongKcbRecordAudit): boolean {
    return item.isError || item.hasConditionWarning;
}

/**
 * Chuyển đổi danh sách hồ sơ từ Rà soát Mã đối tượng KCB (PL5) sang payload lưu DB (1 dòng/MA_LK).
 */
export function mapDoiTuongPl5ItemsToXmlErrors(
    items: DoiTuongKcbRecordAudit[],
    departments: Record<string, string>
): XmlErrorDbPayload[] {
    return items.map((item) => {
        const fallbackPrimaryDept = item.maKhoa.split(';')[0]?.trim() || '';
        const base = extractSummaryBaseInfo(item.rawRecord, departments, {
            maBn: item.maBn,
            hoTen: item.hoTen,
            maKhoa: fallbackPrimaryDept,
            tenKhoa: item.tenKhoa,
            ngayVao: item.ngayVaoStr,
            ngayRa: item.ngayRaStr,
        });

        const suggestText = item.suggestedCode ? ` -> Đề xuất: ${item.suggestedCode}` : '';
        const parts: string[] = [
            '[Rà soát Mã ĐT KCB PL5]',
            `ĐT hiện tại: ${item.maDoiTuongKcb}${suggestText}`,
        ];
        if (item.summaryReason) parts.push(item.summaryReason);
        if (item.maKhoa) parts.push(`Khoa ĐT: ${item.maKhoa}`);

        return {
            ma_lk: item.maLk,
            ...base,
            chi_tiet_loi: parts.join(' | '),
            sourceType: 'XML',
        };
    });
}
