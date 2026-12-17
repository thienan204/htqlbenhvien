/**
 * Regex nhận diện tiền tố bắt đầu của một mã máy độc lập theo quy định:
 * XX.n.Z hoặc XXX.n.Z (trong đó XX/XXX là nhóm chữ cái, n là số nguồn kinh phí,
 * có thể kèm phần chi tiết nguồn trong dấu [...] khi n = 3, tiếp theo là dấu chấm).
 * Ví dụ: "XQ.1.", "NS.1.", "MLT.3[QPTSN].", "DMĐ.3[qbv]."
 */
export const MACHINE_CODE_PREFIX_REGEX = /^\p{L}+\.\d+(?:\[[^\]]*\])?\./u;

/**
 * Tách chuỗi MA_MAY (có thể chứa dấu ';') thành danh sách các mã máy độc lập.
 * - Phân biệt được 2 trường hợp:
 *   1. Nhiều máy độc lập trên cùng dòng XML3 (VD: "XQ.1.0662R80415;XQ.1.13947")
 *      -> Mỗi đoạn sau ';' bắt đầu bằng tiền tố XX.n. sẽ được tách thành mã riêng.
 *   2. Hệ thống máy gồm nhiều serial (VD: "XQ.1.AR220025020; 2502446;03172503008",
 *      "HH.1.CL80010833; CL89110740")
 *      -> Các đoạn sau ';' không có tiền tố XX.n. sẽ được gộp nối lại với mã đứng trước
 *      thành 1 cụm duy nhất, giữ nguyên khoảng trắng gốc bên trong cụm đó.
 */
export function splitMachineCodes(rawText?: string | null): string[] {
    if (rawText === null || rawText === undefined) return [];
    const raw = String(rawText);
    if (raw.trim() === '') return [];

    if (!raw.includes(';')) {
        return [raw];
    }

    const segments = raw.split(';');
    const result: string[] = [];
    let lastNonEmptyIdx = -1;

    for (let i = 0; i < segments.length; i++) {
        const seg = segments[i];
        const segTrimmed = seg.trim();
        if (segTrimmed === '') {
            continue;
        }

        if (result.length === 0) {
            // Giữ nguyên khoảng trắng đầu dòng nếu đoạn không rỗng đầu tiên ở vị trí 0
            result.push(i === 0 ? seg : seg.replace(/^\s+/, ''));
            lastNonEmptyIdx = i;
            continue;
        }

        if (MACHINE_CODE_PREFIX_REGEX.test(segTrimmed)) {
            // Đoạn mới bắt đầu bằng tiền tố XX.n. -> Là một mã máy độc lập mới
            result[result.length - 1] = result[result.length - 1].replace(/\s+$/, '');
            result.push(seg.replace(/^\s+/, ''));
        } else {
            // Đoạn sau không có tiền tố XX.n. -> Là serial phụ của hệ thống máy đứng ngay trước
            result[result.length - 1] = `${result[result.length - 1]};${seg}`;
        }
        lastNonEmptyIdx = i;
    }

    // Nếu cuối chuỗi có dấu ';' thừa kèm khoảng trắng (VD: "XQ.1.123 ; "), bỏ khoảng trắng thừa trước ';'
    if (result.length > 0 && lastNonEmptyIdx < segments.length - 1) {
        result[result.length - 1] = result[result.length - 1].replace(/\s+$/, '');
    }

    return result;
}

