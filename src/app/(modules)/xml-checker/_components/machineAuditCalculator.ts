import { HosoRecord, getXmlDataList } from '@/lib/xml';
import { MachineCatalogItem, RequiredServiceItem } from '@/app/api/xml-checker/machine-audit-data/route';
import type { ValidationRule } from '@/lib/validation';
import { MA_LOAI_RV_MAP } from './bedDaysCalculator';
import { splitMachineCodes } from '@/lib/machineCodeHelper';

export type MachineAuditErrorType = 'NOT_IN_MAU06' | 'MISSING_REQUIRED';

export type TraKqSauExemptionMode = 'XML4_BASED' | 'ALL_TRA_KQ_SAU' | 'ONLY_AFTER_DISCHARGE' | 'NONE';

export interface SuggestedMachineCandidate {
    maMay: string;
    tenTb: string;
    tenBv: string;
    kyHieu: string;
}

export interface MachineAuditItem {
    stt?: number;
    maLk: string;
    maBn: string;
    hoTen: string;
    ngayVao: string;
    ngayVaoFormatted: string;
    ngayRa: string;
    ngayRaFormatted: string;
    ngayRaDateOnly: string;
    maLoaiRv: string;
    tenLoaiRv: string;
    ngayYl: string;
    ngayYlFormatted: string;
    ngayThYl: string;
    ngayThYlFormatted: string;
    ngayKq: string;
    ngayKqFormatted: string;
    isTraKqSauService?: boolean;
    isKqAfterRa?: boolean;
    xml4HasRecord?: boolean;
    xml4HasResult?: boolean;
    xml4ResultText?: string;
    maNhom: string;
    maDichVu: string;
    tenDichVu: string;
    maKhoa: string;
    maKhoaXml3: string;
    tenKhoa: string;
    maMayXml: string;
    validMaMayTokens?: string[];
    invalidMaMayTokens?: string[];
    errorType: MachineAuditErrorType;
    errorLabel: string;
    suggestedMaMay: string;
    suggestedTenTb: string;
    suggestedTenBv: string;
    suggestedKyHieu: string;
    suggestedCandidates?: SuggestedMachineCandidate[];
    suggestedReason: string;
    soLuong: number;
    donGia: number;
    thanhTien: number;
}

export interface MachineAuditSummary {
    totalXml3Scanned: number;
    totalErrors: number;
    totalNotInMau06: number;
    totalMissingRequired: number;
    totalSkippedTraKqSau: number;
    totalWithSuggestions: number;
    totalHosoAffected: number;
}

/**
 * Định dạng ngày YL XML (thường là YYYYMMDDHHmm hoặc YYYYMMDD) sang DD/MM/YYYY HH:mm
 */
export function formatXmlDate(rawDate?: string | null): string {
    if (!rawDate) return '';
    const clean = String(rawDate).trim();
    if (clean.length >= 12) {
        // YYYYMMDDHHmm
        const y = clean.substring(0, 4);
        const m = clean.substring(4, 6);
        const d = clean.substring(6, 8);
        const h = clean.substring(8, 10);
        const mi = clean.substring(10, 12);
        return `${d}/${m}/${y} ${h}:${mi}`;
    }
    if (clean.length >= 8) {
        // YYYYMMDD
        const y = clean.substring(0, 4);
        const m = clean.substring(4, 6);
        const d = clean.substring(6, 8);
        return `${d}/${m}/${y}`;
    }
    return clean;
}

/**
 * Định dạng ngày ra viện dạng DD-MM-YYYY (thích hợp cho tên Sheet Excel hoặc lọc theo ngày)
 */
export function formatXmlDateOnly(rawDate?: string | null): string {
    if (!rawDate) return '';
    const clean = String(rawDate).trim();
    if (clean.length >= 8) {
        const y = clean.substring(0, 4);
        const m = clean.substring(4, 6);
        const d = clean.substring(6, 8);
        return `${d}-${m}-${y}`;
    }
    return clean;
}

/**
 * Chuyển đổi chuỗi ngày giờ XML (YYYYMMDDHHmm[ss], YYYYMMDD, DD/MM/YYYY...) sang epoch ms để so sánh chính xác
 */
export function parseXmlDateToMs(rawDate?: string | null): number | null {
    if (!rawDate) return null;
    const clean = String(rawDate).trim();
    if (!clean) return null;

    const digitsMatch = clean.match(/^(\d{4})(\d{2})(\d{2})(?:(\d{2})(\d{2})(\d{2})?)?$/);
    if (digitsMatch) {
        const y = Number(digitsMatch[1]);
        const m = Number(digitsMatch[2]) - 1;
        const d = Number(digitsMatch[3]);
        const hh = digitsMatch[4] !== undefined ? Number(digitsMatch[4]) : 0;
        const mm = digitsMatch[5] !== undefined ? Number(digitsMatch[5]) : 0;
        const ss = digitsMatch[6] !== undefined ? Number(digitsMatch[6]) : 0;
        const dt = new Date(y, m, d, hh, mm, ss);
        return isNaN(dt.getTime()) ? null : dt.getTime();
    }

    const vnMatch = clean.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})(?:\s+(\d{1,2}):(\d{1,2})(?::(\d{1,2}))?)?/);
    if (vnMatch) {
        const d = Number(vnMatch[1]);
        const m = Number(vnMatch[2]) - 1;
        const y = Number(vnMatch[3]);
        const hh = vnMatch[4] !== undefined ? Number(vnMatch[4]) : 0;
        const mm = vnMatch[5] !== undefined ? Number(vnMatch[5]) : 0;
        const ss = vnMatch[6] !== undefined ? Number(vnMatch[6]) : 0;
        const dt = new Date(y, m, d, hh, mm, ss);
        return isNaN(dt.getTime()) ? null : dt.getTime();
    }

    const parsed = Date.parse(clean);
    return isNaN(parsed) ? null : parsed;
}

/**
 * Kiểm tra NGAY_KQ của XML3 có nằm sau NGAY_RA của XML1 hay không
 */
export function isNgayKqAfterNgayRa(ngayKq?: string | null, ngayRa?: string | null): boolean {
    const kqMs = parseXmlDateToMs(ngayKq);
    const raMs = parseXmlDateToMs(ngayRa);
    if (kqMs === null || raMs === null) return false;
    return kqMs > raMs;
}

/**
 * Trích xuất trường dữ liệu riêng trên 1 item XML3 (hỗ trợ #text / __cdata và không phân biệt hoa thường)
 */
function extractItemField(item: any, fieldName: string): string {
    if (!item || typeof item !== 'object') return '';
    let rawVal = item[fieldName];
    if (rawVal === undefined) {
        const actualKey = Object.keys(item).find(k => k.toLowerCase() === fieldName.toLowerCase());
        if (actualKey) rawVal = item[actualKey];
    }
    if (rawVal === null || rawVal === undefined) return '';
    if (typeof rawVal === 'object') {
        if (rawVal.__cdata !== undefined) return String(rawVal.__cdata).trim();
        if (rawVal['#text'] !== undefined) return String(rawVal['#text']).trim();
    }
    return String(rawVal).trim();
}

interface Xml4RowEntry {
    ngayKq: string;
    resultText: string;
    hasResult: boolean;
}

/**
 * Tạo bảng tra cứu nhanh kết quả XML4 (CHI_TIET_CLS) theo MA_DICH_VU cho một hồ sơ.
 * Kiểm tra đồng thời 3 thẻ GIA_TRI, MO_TA, KET_LUAN.
 */
function buildXml4ServiceMap(record: HosoRecord): Map<string, Xml4RowEntry[]> {
    const map = new Map<string, Xml4RowEntry[]>();
    const xml4Group = record.groups?.find(g => g.type === 'XML4');
    if (!xml4Group) return map;

    const xml4List = getXmlDataList(xml4Group);
    if (!Array.isArray(xml4List)) return map;

    for (const row of xml4List) {
        const maDv = extractItemField(row, 'MA_DICH_VU').toUpperCase();
        if (!maDv) continue;

        const giaTri = extractItemField(row, 'GIA_TRI');
        const moTa = extractItemField(row, 'MO_TA');
        const ketLuan = extractItemField(row, 'KET_LUAN');
        const ngayKq = extractItemField(row, 'NGAY_KQ');

        const textParts: string[] = [];
        for (const val of [giaTri, moTa, ketLuan]) {
            if (val && !textParts.includes(val)) {
                textParts.push(val);
            }
        }
        const resultText = textParts.join(' | ');
        const entry: Xml4RowEntry = {
            ngayKq,
            resultText,
            hasResult: resultText.trim() !== ''
        };

        const arr = map.get(maDv) || [];
        arr.push(entry);
        map.set(maDv, arr);
    }
    return map;
}

/**
 * Kiểm tra một dịch vụ XML3 đã có giá trị kết quả thực tế trong XML4 hay chưa.
 * Nếu có nhiều lần làm cùng dịch vụ, ưu tiên khớp theo NGAY_KQ trước.
 */
function inspectXml4ServiceResult(
    xml4Map: Map<string, Xml4RowEntry[]>,
    maDichVu: string,
    ngayKqXml3: string
): { xml4HasRecord: boolean; xml4HasResult: boolean; xml4ResultText: string } {
    const key = maDichVu.trim().toUpperCase();
    if (!key) {
        return { xml4HasRecord: false, xml4HasResult: false, xml4ResultText: '' };
    }
    const entries = xml4Map.get(key);
    if (!entries || entries.length === 0) {
        return { xml4HasRecord: false, xml4HasResult: false, xml4ResultText: '' };
    }

    const cleanKq = ngayKqXml3.trim();
    const matchedByDate = cleanKq ? entries.filter(e => e.ngayKq === cleanKq) : [];
    const targetEntries = matchedByDate.length > 0 ? matchedByDate : entries;

    const nonEmptyTexts = Array.from(
        new Set(targetEntries.filter(e => e.hasResult).map(e => e.resultText))
    );
    return {
        xml4HasRecord: true,
        xml4HasResult: nonEmptyTexts.length > 0,
        xml4ResultText: nonEmptyTexts.join(' ; ')
    };
}

/**
 * Chuẩn hóa chuỗi để so khớp serial / model
 */
function normalizeSerial(text?: string | null): string {
    if (!text) return '';
    let s = String(text).toUpperCase().trim();
    // Bỏ tiền tố thông dụng
    s = s.replace(/^(SN|SERI|SERIAL|S\/N|NO|MODEL|KY_HIEU|MÃ_MÁY|MAMAY|MAY)[\s:_\-\.]+/i, '');
    // Bỏ khoảng trắng và dấu phân tách thừa
    return s.replace(/[\s\-_:\.\/]/g, '');
}

/**
 * Chuẩn hóa chuỗi tiếng Việt không dấu để so khớp từ khóa
 */
function removeVietnameseTones(str: string): string {
    return str
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .replace(/đ/g, 'd')
        .replace(/Đ/g, 'D')
        .toLowerCase()
        .trim();
}

/**
 * Các bộ từ khóa nhận diện loại máy y tế phổ biến
 */
const DEVICE_KEYWORD_GROUPS: { keywords: string[]; deviceMatch: string[] }[] = [
    {
        keywords: ['x-quang', 'xquang', 'chup xquang', 'chup x-quang', 'chieu x-quang'],
        deviceMatch: ['x-quang', 'xquang', 'x quang', 'tang sang']
    },
    {
        keywords: ['sieu am', 'doppler', '4d', '2d', 'tim mạch'],
        deviceMatch: ['sieu am', 'ultrasound', 'doppler']
    },
    {
        keywords: ['cat lop vi tinh', 'ct scanner', 'chup ct', 'clvt'],
        deviceMatch: ['cat lop', 'ct scanner', 'clvt', 'ct scan']
    },
    {
        keywords: ['cong huong tu', 'mri'],
        deviceMatch: ['cong huong tu', 'mri']
    },
    {
        keywords: ['noi soi', 'da day', 'dai trang', 'tai mui hong', 'phe quan'],
        deviceMatch: ['noi soi', 'endoscopy', 'video']
    },
    {
        keywords: ['dien tim', 'dien tam do', 'ecg', 'ekg'],
        deviceMatch: ['dien tim', 'dien tam do', 'ecg']
    },
    {
        keywords: ['dien nao', 'eeg'],
        deviceMatch: ['dien nao', 'eeg']
    },
    {
        keywords: ['do chuc nang ho hap', 'ho hap ke'],
        deviceMatch: ['ho hap', 'spirometer']
    },
    {
        keywords: ['sinh hoa', 'xet nghiem mau', 'huyet hoc', 'mien dich', 'nuoc tieu'],
        deviceMatch: ['sinh hoa', 'huyet hoc', 'mien dich', 'nuoc tieu', 'xet nghiem']
    },
    {
        keywords: ['tan soi', 'laser', 'song xung kich'],
        deviceMatch: ['tan soi', 'laser']
    },
    {
        keywords: ['chay than', 'loc mau', 'than nhan tao'],
        deviceMatch: ['chay than', 'than nhan tao', 'loc mau', 'dialysis']
    },
    {
        keywords: ['duong mau mao mach', 'duong huyet', 'duong mau tai giuong'],
        deviceMatch: ['duong huyet', 'duong mau', 'glucose', 'accu', 'onetouch', 'test duong']
    },
    {
        keywords: ['khi mau', 'khi mau dong mach'],
        deviceMatch: ['khi mau', 'blood gas', 'abl', 'gem']
    },
    {
        keywords: ['tho may', 'thong khi nhan tao'],
        deviceMatch: ['may tho', 'tho', 'ventilator']
    },
    {
        keywords: ['bom tiem dien', 'truyen dich', 'may truyen dich'],
        deviceMatch: ['bom tiem', 'truyen dich']
    },
    {
        keywords: ['monitor', 'theo doi benh nhan', 'do spo2'],
        deviceMatch: ['monitor', 'theo doi', 'spo2']
    },
    {
        keywords: ['khi dung', 'xong khi dung'],
        deviceMatch: ['khi dung', 'nebulizer']
    },
    {
        keywords: ['soc dien', 'pha rung'],
        deviceMatch: ['soc dien', 'pha rung', 'defibrillator']
    }
];

function buildSuggestionResult(
    machines: MachineCatalogItem[],
    suggestedReason: string
): {
    suggestedMaMay: string;
    suggestedTenTb: string;
    suggestedTenBv: string;
    suggestedKyHieu: string;
    suggestedCandidates: SuggestedMachineCandidate[];
    suggestedReason: string;
} {
    // Loại bỏ trùng lặp theo MA_MAY và sắp xếp ổn định
    const uniqueMap = new Map<string, MachineCatalogItem>();
    machines.forEach(m => {
        if (m.MA_MAY && !uniqueMap.has(m.MA_MAY)) {
            uniqueMap.set(m.MA_MAY, m);
        }
    });
    const uniqueList = Array.from(uniqueMap.values());
    const candidates: SuggestedMachineCandidate[] = uniqueList.map(m => ({
        maMay: m.MA_MAY,
        tenTb: m.TEN_TB || '',
        tenBv: m.TEN_BV || '',
        kyHieu: m.KY_HIEU || ''
    }));
    return {
        suggestedMaMay: candidates.map(c => c.maMay).join('; '),
        suggestedTenTb: Array.from(new Set(candidates.map(c => c.tenTb).filter(Boolean))).join('; '),
        suggestedTenBv: Array.from(new Set(candidates.map(c => c.tenBv).filter(Boolean))).join('; '),
        suggestedKyHieu: Array.from(new Set(candidates.map(c => c.kyHieu).filter(Boolean))).join('; '),
        suggestedCandidates: candidates,
        suggestedReason
    };
}

export interface MachineSuggestContext {
    machineServiceMap: Map<string, Set<string>>;
    serviceMachineTypeMap: Map<string, string>;
    learnedDeptServiceMap: Map<string, MachineCatalogItem[]>;
    invalidTokens?: string[];
}

/**
 * Tìm đề xuất mã máy Mẫu 06 cho 1 dòng dịch vụ XML3
 * - Hỗ trợ đề xuất nhiều máy nếu khoa có >= 2 máy cùng đáp ứng dịch vụ
 * - Khi XML3 chứa nhiều mã máy độc lập, ưu tiên đối chiếu serial cho từng mã bị lỗi
 * - Chỉ tìm trong đúng MA_KHOA của XML3 (nếu khoa không có thì để trống để người dùng tự gắn)
 */
export function findSuggestedMachine(
    maMayXml: string,
    maDichVu: string,
    tenDichVu: string,
    maKhoa: string,
    mau06List: MachineCatalogItem[],
    ctx?: MachineSuggestContext
): {
    suggestedMaMay: string;
    suggestedTenTb: string;
    suggestedTenBv: string;
    suggestedKyHieu: string;
    suggestedCandidates: SuggestedMachineCandidate[];
    suggestedReason: string;
} {
    const rawXmlMachine = maMayXml.trim();
    const candidateRawTokens = ctx?.invalidTokens && ctx.invalidTokens.length > 0
        ? ctx.invalidTokens
        : splitMachineCodes(rawXmlMachine);
    const searchNormTokens = Array.from(
        new Set(
            (candidateRawTokens.length > 0 ? candidateRawTokens : [rawXmlMachine])
                .map(t => normalizeSerial(t))
                .filter(Boolean)
        )
    );

    // =========================================================================
    // Cấp 1: Khớp chính xác Ký hiệu / Serial (KY_HIEU)
    // =========================================================================
    const exactMatchedAll: MachineCatalogItem[] = [];
    for (const normToken of searchNormTokens) {
        if (normToken.length < 2) continue;
        const exactMatches = mau06List.filter(m => {
            const normKyHieu = normalizeSerial(m.KY_HIEU);
            return normKyHieu && normKyHieu === normToken;
        });
        if (exactMatches.length > 0) {
            const sameDeptMatches = maKhoa ? exactMatches.filter(m => m.ma_khoa_su_dung === maKhoa) : [];
            const chosen = sameDeptMatches.length > 0 ? sameDeptMatches : [exactMatches[0]];
            exactMatchedAll.push(...chosen);
        }
    }
    if (exactMatchedAll.length > 0) {
        const matchedLabels = Array.from(new Set(exactMatchedAll.map(m => m.KY_HIEU).filter(Boolean))).join(', ');
        return buildSuggestionResult(
            exactMatchedAll,
            `Khớp chính xác Serial/Ký hiệu (${matchedLabels})`
        );
    }

    // =========================================================================
    // Cấp 2: Khớp tương đối / chuỗi con Serial / Model (KY_HIEU)
    // =========================================================================
    const subMatchedAll: MachineCatalogItem[] = [];
    for (const normToken of searchNormTokens) {
        if (normToken.length < 4) continue;
        const subMatches = mau06List.filter(m => {
            const normKyHieu = normalizeSerial(m.KY_HIEU);
            if (!normKyHieu || normKyHieu.length < 3) return false;
            return normToken.includes(normKyHieu) || normKyHieu.includes(normToken);
        });
        if (subMatches.length > 0) {
            const sameDeptMatches = maKhoa ? subMatches.filter(m => m.ma_khoa_su_dung === maKhoa) : [];
            const chosen = sameDeptMatches.length > 0 ? sameDeptMatches : [subMatches[0]];
            subMatchedAll.push(...chosen);
        }
    }
    if (subMatchedAll.length > 0) {
        const matchedLabels = Array.from(new Set(subMatchedAll.map(m => m.KY_HIEU).filter(Boolean))).join(', ');
        return buildSuggestionResult(
            subMatchedAll,
            `Khớp tương đối Serial/Ký hiệu (${matchedLabels})`
        );
    }

    // Các cấp tiếp theo dựa theo Khoa phòng (MA_KHOA của XML3) — nếu không có ở đúng khoa thì để trống
    const deptMachines = maKhoa ? mau06List.filter(m => m.ma_khoa_su_dung === maKhoa) : [];

    // =========================================================================
    // Cấp 3: Khớp đích danh Mã dịch vụ gắn trên Mẫu 06 (ma_dich_vu_thuc_hien) & đúng Khoa
    // =========================================================================
    if (maKhoa && maDichVu && ctx) {
        const directMatched = deptMachines.filter(m => {
            const dvSet = ctx.machineServiceMap.get(m.id);
            return dvSet ? dvSet.has(maDichVu) : false;
        });
        if (directMatched.length > 0) {
            return buildSuggestionResult(
                directMatched,
                `Khớp trực tiếp Mã DV (${maDichVu}) & Khoa (${maKhoa})${directMatched.length > 1 ? ` - ${directMatched.length} máy` : ''}`
            );
        }
    }

    // =========================================================================
    // Cấp 4: Khớp theo Loại máy (Mau05.yeu_cau_may_moc = Mau06.loai_may_code) & đúng Khoa
    // =========================================================================
    if (maKhoa && maDichVu && ctx) {
        const requiredTypeCode = ctx.serviceMachineTypeMap.get(maDichVu);
        if (requiredTypeCode) {
            const typeMatched = deptMachines.filter(m => m.loai_may_code === requiredTypeCode);
            if (typeMatched.length > 0) {
                return buildSuggestionResult(
                    typeMatched,
                    `Khớp Loại máy (${requiredTypeCode}) & Khoa (${maKhoa})${typeMatched.length > 1 ? ` - ${typeMatched.length} máy` : ''}`
                );
            }
        }
    }

    // =========================================================================
    // Cấp 5: Tham chiếu từ các dòng XML3 hợp lệ cùng Khoa & Mã dịch vụ trong lô hồ sơ
    // =========================================================================
    if (maKhoa && maDichVu && ctx) {
        const learned = ctx.learnedDeptServiceMap.get(`${maKhoa}|||${maDichVu}`);
        if (learned && learned.length > 0) {
            return buildSuggestionResult(
                learned,
                `Tham chiếu hồ sơ hợp lệ cùng Khoa (${maKhoa}) & Mã DV (${maDichVu})`
            );
        }
    }

    // =========================================================================
    // Cấp 6: Khớp từ khóa tên dịch vụ & tên thiết bị TRONG ĐÚNG KHOA XML3
    // =========================================================================
    if (maKhoa && deptMachines.length > 0) {
        const normTenDv = removeVietnameseTones(tenDichVu);
        const matchedGroup = DEVICE_KEYWORD_GROUPS.find(grp =>
            grp.keywords.some(kw => normTenDv.includes(kw))
        );

        if (matchedGroup) {
            const deptMatchedMachines = deptMachines.filter(m => {
                const normTb = removeVietnameseTones(m.TEN_TB || '');
                return matchedGroup.deviceMatch.some(dm => normTb.includes(dm));
            });

            if (deptMatchedMachines.length > 0) {
                return buildSuggestionResult(
                    deptMatchedMachines,
                    `Khớp Khoa (${maKhoa}) & Loại thiết bị (${deptMatchedMachines[0].TEN_TB})`
                );
            }
        }
    }

    // =========================================================================
    // Cấp 7: Nếu Khoa đó chỉ có duy nhất 01 thiết bị trong Mẫu 06
    // =========================================================================
    if (maKhoa && deptMachines.length === 1) {
        return buildSuggestionResult(
            [deptMachines[0]],
            `Khoa (${maKhoa}) chỉ có 01 thiết bị trong Mẫu 06`
        );
    }

    return {
        suggestedMaMay: '',
        suggestedTenTb: '',
        suggestedTenBv: '',
        suggestedKyHieu: '',
        suggestedCandidates: [],
        suggestedReason: 'Chưa xác định được máy phù hợp'
    };
}

/**
 * Chuẩn hóa khoảng trắng của mã máy theo 2 tùy chọn độc lập:
 * - trimEnds: bỏ khoảng trắng 2 đầu
 * - removeMiddle: bỏ khoảng trắng ở giữa (bên trong chuỗi)
 */
export function normalizeMachineWhitespace(
    text?: string | null,
    trimEnds: boolean = false,
    removeMiddle: boolean = false
): string {
    if (text === null || text === undefined) return '';
    let s = String(text);
    if (!trimEnds && !removeMiddle) return s;
    if (trimEnds && removeMiddle) return s.replace(/\s+/g, '');
    if (trimEnds) return s.trim();
    if (removeMiddle) {
        const leading = s.match(/^\s*/)?.[0] || '';
        const trailing = s.match(/\s*$/)?.[0] || '';
        return leading + s.trim().replace(/\s+/g, '') + trailing;
    }
    return s;
}

/**
 * Trích xuất giá trị trường dữ liệu từ item XML3 hoặc summary XML1 (hỗ trợ cả prefix XML1. và không phân biệt hoa thường)
 */
function extractXmlFieldValue(item: any, record: HosoRecord, fieldName: string): string {
    if (!fieldName) return '';
    const cleanField = fieldName.trim();

    let rawVal: any = undefined;
    if (cleanField.toUpperCase().startsWith('XML1.')) {
        const subKey = cleanField.slice(5);
        const summary: any = record.summary || {};
        rawVal = summary[subKey];
        if (rawVal === undefined) {
            const actualKey = Object.keys(summary).find(k => k.toLowerCase() === subKey.toLowerCase());
            if (actualKey) rawVal = summary[actualKey];
        }
    } else {
        rawVal = item?.[cleanField];
        if (rawVal === undefined && item) {
            const actualKey = Object.keys(item).find(k => k.toLowerCase() === cleanField.toLowerCase());
            if (actualKey) rawVal = item[actualKey];
        }
        if (rawVal === undefined && record.summary) {
            const summary: any = record.summary;
            rawVal = summary[cleanField];
            if (rawVal === undefined) {
                const actualKey = Object.keys(summary).find(k => k.toLowerCase() === cleanField.toLowerCase());
                if (actualKey) rawVal = summary[actualKey];
            }
        }
    }

    if (rawVal === null || rawVal === undefined) return '';
    if (typeof rawVal === 'object' && rawVal['#text'] !== undefined) {
        return String(rawVal['#text']).trim();
    }
    return String(rawVal).trim();
}

/**
 * Kiểm tra xem 1 dòng XML3 có thỏa mãn điều kiện kích hoạt của Rule (/rules) hay không:
 * - Trạng thái active
 * - Trường điều kiện (conditionField / conditionValue, ví dụ: MA_NHOM)
 * - Mã dịch vụ điều kiện (conditionMaDichVuValue)
 * - Trường loại trừ (excludeConditionField / excludeConditionValue, ví dụ loại trừ MA_NHOM = 10)
 */
export function matchesRuleConditions(item: any, record: HosoRecord, rule?: ValidationRule): boolean {
    if (!rule) return true;
    if (rule.active === false) return false;

    // 1. Điều kiện bắt buộc (VD: conditionField = 'MA_NHOM', conditionValue = '1,2,3,8,18')
    if (rule.conditionField && rule.conditionValue) {
        const valStr = extractXmlFieldValue(item, record, rule.conditionField);
        const allowedValues = rule.conditionValue.split(/[;,\n]+/).map(s => s.trim()).filter(Boolean);
        if (allowedValues.length > 0 && (!valStr || !allowedValues.includes(valStr))) {
            return false;
        }
    }

    // 2. Điều kiện mã dịch vụ
    if (rule.conditionMaDichVuValue) {
        const fieldToCheck = rule.conditionMaDichVu || 'MA_DICH_VU';
        const valStr = extractXmlFieldValue(item, record, fieldToCheck);
        const allowedValues = rule.conditionMaDichVuValue.split(/[;,\n]+/).map(s => s.trim()).filter(Boolean);
        if (allowedValues.length > 0 && (!valStr || !allowedValues.includes(valStr))) {
            return false;
        }
    }

    // 3. Điều kiện loại trừ (VD: excludeConditionField = 'MA_NHOM', excludeConditionValue = '10,11')
    if (rule.excludeConditionField && rule.excludeConditionValue) {
        const valStr = extractXmlFieldValue(item, record, rule.excludeConditionField);
        const excludedValues = rule.excludeConditionValue.split(/[;,\n]+/).map(s => s.trim()).filter(Boolean);
        if (valStr && excludedValues.includes(valStr)) {
            return false;
        }
    }

    return true;
}

export interface MachineAuditOptions {
    trimEnds?: boolean;
    removeMiddle?: boolean;
    applyRules?: boolean;
    mau06Rule?: ValidationRule;
    mau05Rule?: ValidationRule;
    requiredServices?: RequiredServiceItem[];
    traKqSauServiceCodes?: Set<string>;
    traKqSauMode?: TraKqSauExemptionMode;
    skipMissingIfTraKqSau?: boolean;
}

/**
 * Đánh giá chuỗi MA_MAY của 1 dòng XML3 đối chiếu với tập mã máy Mẫu 06:
 * - Ưu tiên 1: Khớp nguyên chuỗi sau khi áp dụng quy tắc khoảng trắng.
 * - Ưu tiên 2: Tách các mã máy độc lập theo chuẩn XX.n.Z (giữ nguyên cụm nhiều serial)
 *   và kiểm tra từng mã với Mẫu 06.
 */
function evaluateXmlMachineCodes(
    rawMaMay: string,
    mau06MaMaySet: Set<string>,
    trimEnds: boolean,
    removeMiddle: boolean
): {
    isEmpty: boolean;
    tokens: string[];
    validTokens: string[];
    invalidTokens: string[];
} {
    const comparedFull = normalizeMachineWhitespace(rawMaMay, trimEnds, removeMiddle);
    if (comparedFull.trim() === '') {
        return { isEmpty: true, tokens: [], validTokens: [], invalidTokens: [] };
    }

    if (mau06MaMaySet.has(comparedFull)) {
        return {
            isEmpty: false,
            tokens: [comparedFull],
            validTokens: [comparedFull],
            invalidTokens: []
        };
    }

    const rawTokens = splitMachineCodes(rawMaMay);
    const normalizedTokens = rawTokens
        .map(t => normalizeMachineWhitespace(t, trimEnds, removeMiddle))
        .filter(t => t.trim() !== '');

    if (normalizedTokens.length === 0) {
        return { isEmpty: true, tokens: [], validTokens: [], invalidTokens: [] };
    }

    const validTokens: string[] = [];
    const invalidTokens: string[] = [];
    for (const token of normalizedTokens) {
        if (mau06MaMaySet.has(token)) {
            validTokens.push(token);
        } else {
            invalidTokens.push(token);
        }
    }

    return {
        isEmpty: false,
        tokens: normalizedTokens,
        validTokens,
        invalidTokens
    };
}

/**
 * Quét toàn bộ hồ sơ XML, đối soát mã máy và sắp xếp kết quả chuẩn theo:
 * MA_LK -> MA_BN -> NGAY_YL -> MA_DICH_VU
 */
export function auditMachineRecords(
    records: HosoRecord[],
    mau06List: MachineCatalogItem[],
    requiredServiceCodes: Set<string>,
    departments: Record<string, string> = {},
    options: MachineAuditOptions = {}
): {
    items: MachineAuditItem[];
    traKqSauItems: MachineAuditItem[];
    summary: MachineAuditSummary;
} {
    const trimEnds = Boolean(options.trimEnds);
    const removeMiddle = Boolean(options.removeMiddle);
    const applyRules = options.applyRules !== undefined ? options.applyRules : true;
    const traKqSauMode: TraKqSauExemptionMode = options.traKqSauMode
        ? options.traKqSauMode
        : options.skipMissingIfTraKqSau === false
          ? 'NONE'
          : 'XML4_BASED';
    const normalizedTraKqSauCodes = new Set<string>(
        Array.from(options.traKqSauServiceCodes || [])
            .map(c => String(c || '').trim().toUpperCase())
            .filter(Boolean)
    );

    // 1. Tạo tập hợp mã máy hợp lệ trong Mẫu 06 theo cấu hình khoảng trắng & ánh xạ hỗ trợ đề xuất
    const mau06MaMaySet = new Set<string>();
    const mau06ByNormalizedCode = new Map<string, MachineCatalogItem>();
    const machineServiceMap = new Map<string, Set<string>>();

    mau06List.forEach(m => {
        if (m.MA_MAY !== undefined && m.MA_MAY !== null) {
            const normalized = normalizeMachineWhitespace(m.MA_MAY, trimEnds, removeMiddle);
            if (normalized !== '') {
                mau06MaMaySet.add(normalized);
                if (!mau06ByNormalizedCode.has(normalized)) {
                    mau06ByNormalizedCode.set(normalized, m);
                }
            }
        }
        if (m.ma_dich_vu_thuc_hien) {
            const codes = String(m.ma_dich_vu_thuc_hien)
                .split(/[;,\n]+/)
                .map(s => s.trim())
                .filter(Boolean);
            if (codes.length > 0) {
                machineServiceMap.set(m.id, new Set(codes));
            }
        }
    });

    // Ánh xạ Mã DV -> Loại máy yêu cầu (từ Mẫu 05)
    const serviceMachineTypeMap = new Map<string, string>();
    (options.requiredServices || []).forEach(svc => {
        if (svc.MA_DICH_VU && svc.yeu_cau_may_moc) {
            serviceMachineTypeMap.set(svc.MA_DICH_VU, svc.yeu_cau_may_moc);
        }
    });

    // Học tự động các máy hợp lệ đã được sử dụng đúng theo (MA_KHOA + MA_DICH_VU) trong chính lô XML
    const learnedDeptServiceMap = new Map<string, MachineCatalogItem[]>();
    for (const record of records) {
        const xml3Group = record.groups?.find(g => g.type === 'XML3');
        if (!xml3Group) continue;

        const xml4Map = buildXml4ServiceMap(record);
        const xml3List = getXmlDataList(xml3Group);
        if (!Array.isArray(xml3List)) continue;

        for (const item of xml3List) {
            const maDichVu = String(item.MA_DICH_VU || '').trim();
            const maKhoa = String(item.MA_KHOA || record.summary?.MA_KHOA || '').trim();
            const rawMaMay = item.MA_MAY !== undefined && item.MA_MAY !== null ? String(item.MA_MAY) : '';
            if (!maKhoa || !maDichVu || !rawMaMay.trim()) continue;

            const evalRes = evaluateXmlMachineCodes(rawMaMay, mau06MaMaySet, trimEnds, removeMiddle);
            for (const validCode of evalRes.validTokens) {
                const matchedMachine = mau06ByNormalizedCode.get(validCode);
                if (matchedMachine && (!matchedMachine.ma_khoa_su_dung || matchedMachine.ma_khoa_su_dung === maKhoa)) {
                    const key = `${maKhoa}|||${maDichVu}`;
                    const arr = learnedDeptServiceMap.get(key) || [];
                    if (!arr.some(x => x.MA_MAY === matchedMachine.MA_MAY)) {
                        arr.push(matchedMachine);
                        learnedDeptServiceMap.set(key, arr);
                    }
                }
            }
        }
    }

    const suggestContext: MachineSuggestContext = {
        machineServiceMap,
        serviceMachineTypeMap,
        learnedDeptServiceMap
    };

    const errorItems: MachineAuditItem[] = [];
    const traKqSauItems: MachineAuditItem[] = [];
    let totalXml3Scanned = 0;
    let totalNotInMau06 = 0;
    let totalMissingRequired = 0;
    let totalSkippedTraKqSau = 0;
    const affectedHosoSet = new Set<string>();

    for (const record of records) {
        const maLk = String(record.id || record.summary?.MA_LK || '').trim();
        const maBn = String(record.summary?.MA_BN || '').trim();
        const hoTen = String(record.summary?.HO_TEN || '').trim();
        const ngayVao = String(record.summary?.NGAY_VAO || '').trim();
        const ngayRa = String(record.summary?.NGAY_RA || '').trim();
        const ngayVaoFormatted = formatXmlDate(ngayVao);
        const ngayRaFormatted = formatXmlDate(ngayRa);
        const ngayRaDateOnly = formatXmlDateOnly(ngayRa) || 'Khong_Xac_Dinh';

        let maLoaiRv = String((record.summary as any)?.MA_LOAI_RV || '').trim();
        if (!maLoaiRv) {
            const xml1Group = record.groups?.find(g => g.type === 'XML1');
            if (xml1Group) {
                const xml1List = getXmlDataList(xml1Group);
                if (Array.isArray(xml1List) && xml1List[0]?.MA_LOAI_RV !== undefined) {
                    maLoaiRv = String(xml1List[0].MA_LOAI_RV || '').trim();
                }
            }
        }
        const tenLoaiRv = MA_LOAI_RV_MAP[maLoaiRv] || '';

        const xml3Group = record.groups?.find(g => g.type === 'XML3');
        if (!xml3Group) continue;

        const xml4Map = buildXml4ServiceMap(record);

        const xml3List = getXmlDataList(xml3Group);
        if (!Array.isArray(xml3List) || xml3List.length === 0) continue;

        for (const item of xml3List) {
            totalXml3Scanned++;

            const maDichVu = String(item.MA_DICH_VU || '').trim();
            const rawTenDv = String(item.TEN_DICH_VU || '').trim();
            const rawTenVt = String(item.TEN_VAT_TU || '').trim();
            const maNhom = String(item.MA_NHOM || '').trim();
            const tenDichVu = rawTenDv || (rawTenVt ? `[VTYT${maNhom ? ` - Nhóm ${maNhom}` : ''}] ${rawTenVt}` : '');
            const ngayYl = extractItemField(item, 'NGAY_YL');
            const ngayThYl = extractItemField(item, 'NGAY_TH_YL');
            const ngayKq = extractItemField(item, 'NGAY_KQ');
            const isTraKqSauService = Boolean(maDichVu && normalizedTraKqSauCodes.has(maDichVu.toUpperCase()));
            const isKqAfterRa = isNgayKqAfterNgayRa(ngayKq, ngayRa);
            // Lấy nguyên chuỗi gốc không tự ý trim khoảng trắng (có như thế nào kiểm tra thế)
            const rawMaMay = item.MA_MAY !== undefined && item.MA_MAY !== null ? String(item.MA_MAY) : '';
            // Đánh giá chuỗi mã máy (ưu tiên khớp nguyên chuỗi, sau đó tách mã độc lập theo chuẩn XX.n.Z)
            const evalResult = evaluateXmlMachineCodes(rawMaMay, mau06MaMaySet, trimEnds, removeMiddle);

            const maKhoaXml3 = String(item.MA_KHOA || '').trim();
            const maKhoa = maKhoaXml3 || String(record.summary?.MA_KHOA || '').trim();
            const tenKhoa = departments[maKhoa] || maKhoa;

            const soLuong = Number(item.SO_LUONG) || 1;
            const donGia = Number(item.DON_GIA) || 0;
            const thanhTien = Number(item.THANH_TIEN) || (soLuong * donGia);

            let errorType: MachineAuditErrorType | null = null;
            let errorLabel = '';
            let moveToTraKqSauTab = false;
            const xml4Info = isTraKqSauService
                ? inspectXml4ServiceResult(xml4Map, maDichVu, ngayKq)
                : { xml4HasRecord: false, xml4HasResult: false, xml4ResultText: '' };

            // Kiểm tra lỗi 1: Có mã máy nhưng có ít nhất 1 mã không thuộc Mẫu 06
            if (!evalResult.isEmpty) {
                const shouldCheckMau06 = applyRules
                    ? matchesRuleConditions(item, record, options.mau06Rule)
                    : true;
                if (shouldCheckMau06 && evalResult.invalidTokens.length > 0) {
                    errorType = 'NOT_IN_MAU06';
                    errorLabel = evalResult.tokens.length > 1
                        ? `Mã máy không thuộc Mẫu 06 (${evalResult.invalidTokens.join('; ')})`
                        : 'Mã máy không thuộc Mẫu 06';
                    totalNotInMau06++;
                }
            } else {
                // Kiểm tra lỗi 2: Không có mã máy nhưng dịch vụ bắt buộc có theo Mẫu 05
                // Đối chiếu XML4 & chế độ traKqSauMode cho các DV có cờ Trả KQ sau
                const shouldCheckMau05 = applyRules
                    ? matchesRuleConditions(item, record, options.mau05Rule)
                    : true;
                if (shouldCheckMau05 && maDichVu && requiredServiceCodes.has(maDichVu)) {
                    if (isTraKqSauService && traKqSauMode === 'XML4_BASED') {
                        if (xml4Info.xml4HasResult) {
                            errorType = 'MISSING_REQUIRED';
                            errorLabel = 'Thiếu mã máy (Trả KQ sau nhưng XML4 đã có KQ)';
                            totalMissingRequired++;
                        } else {
                            moveToTraKqSauTab = true;
                            errorLabel = xml4Info.xml4HasRecord
                                ? 'Chờ cập nhật Trả KQ sau (XML4 rỗng)'
                                : 'Chờ cập nhật Trả KQ sau (Chưa có XML4)';
                            totalSkippedTraKqSau++;
                        }
                    } else if (
                        isTraKqSauService &&
                        (traKqSauMode === 'ALL_TRA_KQ_SAU' ||
                            (traKqSauMode === 'ONLY_AFTER_DISCHARGE' && isKqAfterRa))
                    ) {
                        moveToTraKqSauTab = true;
                        errorLabel = xml4Info.xml4HasResult
                            ? 'Miễn trừ Trả KQ sau (XML4 đã có KQ)'
                            : xml4Info.xml4HasRecord
                              ? 'Chờ cập nhật Trả KQ sau (XML4 rỗng)'
                              : 'Chờ cập nhật Trả KQ sau (Chưa có XML4)';
                        totalSkippedTraKqSau++;
                    } else {
                        errorType = 'MISSING_REQUIRED';
                        errorLabel = isTraKqSauService && xml4Info.xml4HasResult
                            ? 'Thiếu mã máy (Trả KQ sau nhưng XML4 đã có KQ)'
                            : 'Thiếu mã máy bắt buộc (Mẫu 05)';
                        totalMissingRequired++;
                    }
                }
            }

            // Nếu phát hiện vi phạm mã máy hoặc cần theo dõi ở Tab Trả KQ sau
            if (errorType || moveToTraKqSauTab) {
                // Tìm đề xuất Mẫu 06 (ưu tiên khớp serial theo các mã bị lỗi nếu có nhiều mã)
                const suggestion = findSuggestedMachine(
                    rawMaMay,
                    maDichVu,
                    tenDichVu,
                    maKhoa,
                    mau06List,
                    {
                        ...suggestContext,
                        invalidTokens: evalResult.invalidTokens
                    }
                );

                const auditItem: MachineAuditItem = {
                    maLk,
                    maBn,
                    hoTen,
                    ngayVao,
                    ngayVaoFormatted,
                    ngayRa,
                    ngayRaFormatted,
                    ngayRaDateOnly,
                    maLoaiRv,
                    tenLoaiRv,
                    ngayYl,
                    ngayYlFormatted: formatXmlDate(ngayYl),
                    ngayThYl,
                    ngayThYlFormatted: formatXmlDate(ngayThYl),
                    ngayKq,
                    ngayKqFormatted: formatXmlDate(ngayKq),
                    isTraKqSauService,
                    isKqAfterRa,
                    xml4HasRecord: xml4Info.xml4HasRecord,
                    xml4HasResult: xml4Info.xml4HasResult,
                    xml4ResultText: xml4Info.xml4ResultText,
                    maNhom,
                    maDichVu,
                    tenDichVu,
                    maKhoa,
                    maKhoaXml3,
                    tenKhoa,
                    maMayXml: rawMaMay,
                    validMaMayTokens: evalResult.validTokens,
                    invalidMaMayTokens: evalResult.invalidTokens,
                    errorType: errorType || 'MISSING_REQUIRED',
                    errorLabel,
                    suggestedMaMay: suggestion.suggestedMaMay,
                    suggestedTenTb: suggestion.suggestedTenTb,
                    suggestedTenBv: suggestion.suggestedTenBv,
                    suggestedKyHieu: suggestion.suggestedKyHieu,
                    suggestedCandidates: suggestion.suggestedCandidates,
                    suggestedReason: suggestion.suggestedReason,
                    soLuong,
                    donGia,
                    thanhTien
                };

                if (errorType) {
                    affectedHosoSet.add(maLk);
                    errorItems.push(auditItem);
                } else {
                    traKqSauItems.push(auditItem);
                }
            }
        }
    }

    // =========================================================================
    // SẮP XẾP THEO YÊU CẦU: MA_LK -> MA_BN -> NGAY_YL -> MA_DICH_VU
    // =========================================================================
    const sortAuditItems = (arr: MachineAuditItem[]) => {
        arr.sort((a, b) => {
            const cmpLk = a.maLk.localeCompare(b.maLk, undefined, { numeric: true });
            if (cmpLk !== 0) return cmpLk;

            const cmpBn = a.maBn.localeCompare(b.maBn, undefined, { numeric: true });
            if (cmpBn !== 0) return cmpBn;

            const cmpYl = a.ngayYl.localeCompare(b.ngayYl);
            if (cmpYl !== 0) return cmpYl;

            return a.maDichVu.localeCompare(b.maDichVu, undefined, { numeric: true });
        });
        arr.forEach((item, index) => {
            item.stt = index + 1;
        });
    };

    sortAuditItems(errorItems);
    sortAuditItems(traKqSauItems);

    const totalWithSuggestions = errorItems.filter(i => Boolean(i.suggestedMaMay)).length;

    const summary: MachineAuditSummary = {
        totalXml3Scanned,
        totalErrors: errorItems.length,
        totalNotInMau06,
        totalMissingRequired,
        totalSkippedTraKqSau,
        totalWithSuggestions,
        totalHosoAffected: affectedHosoSet.size
    };

    return {
        items: errorItems,
        traKqSauItems,
        summary
    };
}

