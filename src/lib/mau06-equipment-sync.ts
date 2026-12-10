export type SerialExtractRule = 'LAST_SEGMENT' | 'FULL_MA_MAY' | 'EMPTY';

export interface ParsedMaMaySuggestion {
    prefix: string;
    nguon_so_huu: string;
    serial: string;
}

/**
 * Gợi ý tách thông tin từ MA_MAY (VD: CT.1.551276, ĐH.3[muon].G103A23J3114400).
 * Lưu ý: KHÔNG dùng kết quả này để ghi đè hay thay thế MA_MAY gốc (MA_MAY luôn giữ nguyên văn).
 */
export function parseMaMaySuggestion(
    maMay?: string | null,
    rule: SerialExtractRule = 'LAST_SEGMENT'
): ParsedMaMaySuggestion {
    const raw = maMay ?? '';
    if (!raw.trim()) {
        return { prefix: '', nguon_so_huu: '', serial: '' };
    }

    const parts = raw.split('.');
    const prefix = parts.length >= 2 ? parts[0].trim() : '';
    const nguon_so_huu = parts.length >= 3 ? parts[1].trim() : '';

    let serial = '';
    if (rule === 'FULL_MA_MAY') {
        serial = raw;
    } else if (rule === 'LAST_SEGMENT') {
        if (parts.length >= 3) {
            serial = parts.slice(2).join('.').trim();
        } else if (parts.length === 2) {
            serial = parts[1].trim();
        } else {
            serial = raw.trim();
        }
    }

    return { prefix, nguon_so_huu, serial };
}

