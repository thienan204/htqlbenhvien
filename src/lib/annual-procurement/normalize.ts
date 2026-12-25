import type { CatalogSuggestionDTO, DepartmentOptionDTO, ProcurementItemDTO } from './types';

export function normalizeItemNameKey(raw: string): string {
    return (raw || '')
        .trim()
        .toLowerCase()
        .replace(/[\t\r\n]+/g, ' ')
        .replace(/\s+/g, ' ');
}

export function stripVietnameseAccents(input: string): string {
    return (input || '')
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .replace(/đ/g, 'd')
        .replace(/Đ/g, 'D')
        .toLowerCase()
        .trim();
}

export function computeNameSimilarity(a: string, b: string): number {
    const cleanA = stripVietnameseAccents(a).replace(/[^a-z0-9\s]/g, ' ').replace(/\s+/g, ' ').trim();
    const cleanB = stripVietnameseAccents(b).replace(/[^a-z0-9\s]/g, ' ').replace(/\s+/g, ' ').trim();
    if (!cleanA || !cleanB) return 0;
    if (cleanA === cleanB) return 1;
    if (cleanA.includes(cleanB) || cleanB.includes(cleanA)) return 0.85;

    const tokensA = new Set(cleanA.split(' ').filter(Boolean));
    const tokensB = new Set(cleanB.split(' ').filter(Boolean));
    if (tokensA.size === 0 || tokensB.size === 0) return 0;

    let intersection = 0;
    tokensA.forEach((t) => {
        if (tokensB.has(t)) intersection += 1;
    });
    const union = new Set([...tokensA, ...tokensB]).size;
    return union > 0 ? intersection / union : 0;
}

export function findBestCatalogSuggestion(
    rawName: string,
    catalogs: CatalogSuggestionDTO[]
): CatalogSuggestionDTO | null {
    const normRaw = normalizeItemNameKey(rawName);
    if (!normRaw) return null;

    // 1. Exact match standard_name or aliases
    for (const cat of catalogs) {
        if (normalizeItemNameKey(cat.standard_name) === normRaw) return cat;
        if (Array.isArray(cat.aliases)) {
            for (const alias of cat.aliases) {
                if (normalizeItemNameKey(alias) === normRaw) return cat;
            }
        }
    }

    // 2. Fuzzy similarity >= 0.72
    let best: CatalogSuggestionDTO | null = null;
    let bestScore = 0;
    for (const cat of catalogs) {
        const score = computeNameSimilarity(rawName, cat.standard_name);
        if (score > bestScore) {
            bestScore = score;
            best = cat;
        }
    }
    return bestScore >= 0.72 ? best : null;
}

function buildLineAcronyms(line: string): string[] {
    const clean = stripVietnameseAccents(line)
        .replace(/[^a-z0-9\s]/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();
    if (!clean) return [];
    const words = clean.split(' ').filter(Boolean);
    const out: string[] = [];
    if (words.length >= 2) {
        out.push(words.map((w) => w[0]).join(''));
    }
    const withoutPrefix = words.filter((w, idx) => !(idx === 0 && /^(khoa|phong|to|ban)$/.test(w)));
    if (withoutPrefix.length >= 2) {
        out.push(withoutPrefix.map((w) => w[0]).join(''));
    }
    return out;
}

export function matchDepartmentFromText(
    text: string,
    departments: DepartmentOptionDTO[]
): DepartmentOptionDTO | null {
    const rawLines = (text || '').split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
    const normText = stripVietnameseAccents(text)
        .replace(/[-–—_/.,]+/g, ' ')
        .replace(/\s+/g, ' ');
    if (!normText) return null;

    const lineAcronyms = new Set<string>();
    for (const l of rawLines) {
        buildLineAcronyms(l).forEach((acr) => lineAcronyms.add(acr));
    }

    let best: DepartmentOptionDTO | null = null;
    let bestScore = 0;

    for (const dept of departments) {
        const candidates = [dept.ten_khoa, dept.ten_khoa_bv || ''].filter(Boolean);
        for (const name of candidates) {
            const normDept = stripVietnameseAccents(name)
                .replace(/[-–—_/.,]+/g, ' ')
                .replace(/\s+/g, ' ')
                .trim();
            if (!normDept) continue;

            if (normText.includes(normDept) && normDept.length + 100 > bestScore) {
                best = dept;
                bestScore = normDept.length + 100;
            }

            const coreDept = normDept.replace(/^(khoa|phong|to|ban)\s+/i, '').trim();
            if (coreDept.length >= 6 && normText.includes(coreDept) && coreDept.length + 50 > bestScore) {
                best = dept;
                bestScore = coreDept.length + 50;
            }

            // Khớp viết tắt (VD: "TCKT" <-> "PHÒNG TÀI CHÍNH KẾ TOÁN", "YHCT" <-> "KHOA Y HỌC CỔ TRUYỀN")
            const compactDept = normDept.replace(/\s+/g, '');
            if (compactDept.length >= 3 && lineAcronyms.has(compactDept) && compactDept.length + 40 > bestScore) {
                best = dept;
                bestScore = compactDept.length + 40;
            }
        }
    }
    return best;
}

const KNOWN_UNITS = new Set([
    'cái',
    'cai',
    'bộ',
    'bo',
    'hộp',
    'hop',
    'chiếc',
    'chiec',
    'cuộn',
    'cuon',
    'mét',
    'met',
    'm',
    'thanh',
    'ổ',
    'o',
    'gói',
    'goi',
    'thùng',
    'thung',
    'cây',
    'cay',
    'tờ',
    'to',
    'quyển',
    'quyen',
    'ram',
    'hệ thống',
]);

/**
 * Bộ tách văn bản thô (từ OCR cục bộ / PDF text / copy paste) thành các dòng dự trù chuẩn 7 cột.
 * Hoạt động theo heuristic cho mẫu: Stt | Tên hàng | ĐVT | Số lượng | Mục đích | Lý do | Ghi chú
 */
export function parseRawTextToProcurementResult(
    rawText: string,
    departments: DepartmentOptionDTO[],
    defaultYear: number
): {
    ten_khoa_detected: string | null;
    matched_ma_khoa: string | null;
    year_detected: number | null;
    reportDate_detected: string | null;
    preparerName_detected: string | null;
    deptHeadName_detected: string | null;
    items: ProcurementItemDTO[];
    warnings: string[];
} {
    // Nối các dòng bị ngắt trong ô bảng Word (dòng sau bắt đầu bằng \t)
    const stitchedText = rawText.replace(/\r?\n(?=\t)/g, ' ');
    const rawLines = stitchedText
        .split(/\r?\n/)
        .map((l) => l.trimEnd())
        .filter((l) => l.trim().length > 0);

    // Giữ nguyên \t khi cần parse cột; đồng thời chuẩn hóa bản gọn khoảng trắng để nhận diện chữ
    const lines = rawLines.map((l) => l.replace(/ {2,}/g, ' ').trim());

    const warnings: string[] = [];

    // 1. Tìm Khoa/Phòng trong 12 dòng đầu
    const headerSlice = lines.slice(0, 12).join('\n');
    const matchedDept = matchDepartmentFromText(headerSlice, departments);
    let tenKhoaDetected = matchedDept?.ten_khoa || null;
    if (!tenKhoaDetected) {
        const khoaLine = lines.slice(0, 8).find((l) => /^(khoa|phòng|phong|tổ|ban)\b/i.test(l));
        if (khoaLine) tenKhoaDetected = khoaLine;
    }

    // 2. Tìm Năm dự trù
    let yearDetected: number | null = null;
    const yearMatch = headerSlice.match(/năm\s*(20\d{2})/i);
    if (yearMatch) {
        yearDetected = Number(yearMatch[1]);
    } else {
        yearDetected = defaultYear;
    }

    // 3. Tìm ngày lập biểu
    let reportDateDetected: string | null = null;
    const fullText = lines.join('\n');
    const dateMatch = fullText.match(/ngày\s*(\d{1,2})\s*tháng\s*(\d{1,2})\s*năm\s*(20\d{2})/i);
    if (dateMatch) {
        const d = dateMatch[1].padStart(2, '0');
        const m = dateMatch[2].padStart(2, '0');
        const y = dateMatch[3];
        reportDateDetected = `${y}-${m}-${d}`;
    }

    // 4. Tìm tên người ký ở cuối văn bản (dùng rawLines để giữ nguyên khoảng trắng phân cách 2 cột chữ ký)
    let preparerNameDetected: string | null = null;
    let deptHeadNameDetected: string | null = null;
    const tailRawLines = rawLines.slice(-8);
    const signerIdx = tailRawLines.findIndex(
        (l) =>
            /nguoi lap|phu trach khoa|truong khoa/i.test(stripVietnameseAccents(l)) ||
            /NGƯỜI LẬP|PHỤ TRÁCH/i.test(l)
    );
    if (signerIdx >= 0) {
        const candidateLine = tailRawLines
            .slice(signerIdx + 1)
            .find((l) => l.trim().split(/\s+/).length >= 3 && !/ngày|tháng|năm/i.test(l));
        if (candidateLine) {
            const parts = candidateLine
                .trim()
                .split(/\s{2,}|\t/)
                .map((s) => s.trim())
                .filter(Boolean);
            if (parts.length >= 2) {
                preparerNameDetected = parts[0];
                deptHeadNameDetected = parts[1];
            } else {
                const words = candidateLine.trim().split(/\s+/);
                if (words.length >= 6) {
                    const mid = Math.floor(words.length / 2);
                    preparerNameDetected = words.slice(0, mid).join(' ');
                    deptHeadNameDetected = words.slice(mid).join(' ');
                } else {
                    preparerNameDetected = candidateLine.trim();
                }
            }
        }
    }

    // 5. Parse các dòng bảng
    const items: ProcurementItemDTO[] = [];
    let currentItem: ProcurementItemDTO | null = null;

    const flushItem = () => {
        if (currentItem && currentItem.itemName.trim()) {
            items.push({
                ...currentItem,
                itemName: currentItem.itemName.replace(/\s+/g, ' ').trim(),
                rowOrder: items.length,
            });
        }
        currentItem = null;
    };

    for (const rawLine of rawLines) {
        const line = rawLine.trim();
        const lowerNoAccent = stripVietnameseAccents(line);
        // Bỏ qua tiêu đề bảng & footer
        if (
            lowerNoAccent.includes('benh vien da khoa') ||
            lowerNoAccent.includes('du tru thiet bi') ||
            (lowerNoAccent.includes('ten hang') && lowerNoAccent.includes('don vi')) ||
            lowerNoAccent.includes('nguoi lap bieu') ||
            lowerNoAccent.includes('phu trach khoa') ||
            lowerNoAccent.includes('truong phong') ||
            lowerNoAccent.includes('lang son, ngay')
        ) {
            continue;
        }

        // Trường hợp phân cách bằng tab (Grid OCR chuẩn 7 cột hoặc Excel/Word copy)
        if (line.includes('\t')) {
            const cols = line.split('\t').map((c) => c.replace(/\s+/g, ' ').trim());
            // Nếu có đúng 6 hoặc 7 cột theo thứ tự cố định: giữ nguyên vị trí cột (kể cả khi ĐVT trống!)
            if (cols.length >= 6) {
                const hasLeadingStt = /^\d{1,3}[.)]?$/.test(cols[0]) || cols[0] === '';
                const offset = hasLeadingStt ? 1 : 0;
                const itemName = cols[offset] || '';
                const unit = cols[offset + 1] || '';
                const qtyRaw = String(cols[offset + 2] || '').replace(/[^\d]/g, '');
                const qtyNum = qtyRaw ? Math.max(1, Number(qtyRaw)) : 1;
                const purpose = cols[offset + 3] || '';
                const reason = cols[offset + 4] || '';
                const note = cols[offset + 5] || '';
                if (itemName) {
                    flushItem();
                    items.push({
                        rowOrder: items.length,
                        itemName,
                        unit: unit || (itemName.toLowerCase().includes('mực') ? 'Hộp' : 'Cái'),
                        requestedQty: qtyNum,
                        purpose,
                        reason,
                        note,
                    });
                    continue;
                }
            }
        }

        // Trường hợp phân cách bằng pipe (|)
        if (line.includes('\t') || line.includes('|')) {
            const cols = line
                .split(/\t|\|/)
                .map((c) => c.replace(/\s+/g, ' ').trim());
            while (cols.length > 0 && cols[0] === '') cols.shift();
            while (cols.length > 0 && cols[cols.length - 1] === '') cols.pop();

            if (cols.length >= 3) {
                const hasLeadingStt = /^\d{1,3}[.)]?$/.test(cols[0]);
                const offset = hasLeadingStt ? 1 : 0;
                const itemName = cols[offset] || '';
                const unit = cols[offset + 1] || 'Cái';
                const qtyNum = Number(String(cols[offset + 2] || '1').replace(/[^\d]/g, '')) || 1;
                const purpose = cols[offset + 3] || 'Làm chuyên môn';
                const reason = cols[offset + 4] || 'Thay thế cái hỏng';
                const note = cols[offset + 5] || '';
                if (itemName) {
                    flushItem();
                    items.push({
                        rowOrder: items.length,
                        itemName,
                        unit,
                        requestedQty: qtyNum,
                        purpose,
                        reason,
                        note,
                    });
                    continue;
                }
            }
        }

        // Heuristic cho text OCR một dòng bắt đầu bằng STT (vd: "1 Máy vi tính để bàn Cái 01 Làm chuyên môn Thay thế cái hỏng")
        const rowMatch = line.match(/^(\d{1,2})[.)]?\s+(.+)$/);
        if (rowMatch) {
            const body = rowMatch[2].trim();
            const tokens = body.split(' ');

            // Tìm vị trí ĐVT + Số lượng trong dòng
            let unitIdx = -1;
            let qtyVal = 1;
            for (let i = 1; i < tokens.length; i++) {
                const tNorm = stripVietnameseAccents(tokens[i]).replace(/[^a-z]/g, '');
                const nextNum = i + 1 < tokens.length ? Number(tokens[i + 1].replace(/[^\d]/g, '')) : NaN;
                if (KNOWN_UNITS.has(tNorm) && !Number.isNaN(nextNum) && nextNum > 0 && nextNum < 10000) {
                    unitIdx = i;
                    qtyVal = nextNum;
                    break;
                }
            }

            flushItem();
            if (unitIdx > 0) {
                const itemName = tokens.slice(0, unitIdx).join(' ');
                const unit = tokens[unitIdx];
                const tail = tokens.slice(unitIdx + 2).join(' ');
                const { purpose, reason } = splitPurposeAndReason(tail);
                currentItem = {
                    rowOrder: items.length,
                    itemName,
                    unit,
                    requestedQty: qtyVal,
                    purpose,
                    reason,
                    note: '',
                };
            } else {
                // Dòng bắt đầu bằng STT nhưng OCR bị rớt ĐVT/SL xuống hoặc không rõ
                currentItem = {
                    rowOrder: items.length,
                    itemName: body,
                    unit: 'Cái',
                    requestedQty: 1,
                    purpose: 'Làm chuyên môn',
                    reason: '',
                    note: '',
                };
            }
        } else if (currentItem && !/^(lang son|ngay\s+\d)/i.test(lowerNoAccent)) {
            // Có thể là dòng bị xuống hàng của Tên hàng hoặc Mục đích từ OCR
            if (line.length <= 60 && !/\d{4}/.test(line)) {
                currentItem.itemName = `${currentItem.itemName} ${line}`.trim();
            }
        }
    }

    flushItem();

    if (items.length === 0) {
        warnings.push('Không tự động tách được dòng bảng rõ ràng từ văn bản OCR. Anh/chị có thể chỉnh sửa/thêm dòng ở bảng bên phải hoặc dùng AI Vision.');
    }
    if (!matchedDept) {
        warnings.push('Chưa nhận diện chắc chắn tên Khoa/Phòng, vui lòng chọn lại Khoa ở bên phải.');
    }

    return {
        ten_khoa_detected: tenKhoaDetected,
        matched_ma_khoa: matchedDept?.ma_khoa || null,
        year_detected: yearDetected,
        reportDate_detected: reportDateDetected,
        preparerName_detected: preparerNameDetected,
        deptHeadName_detected: deptHeadNameDetected,
        items,
        warnings,
    };
}

function splitPurposeAndReason(tail: string): { purpose: string; reason: string } {
    const t = tail.trim();
    if (!t) return { purpose: 'Làm chuyên môn', reason: '' };

    const reasonMarkers = [
        'thay thế',
        'thay the',
        'thay hết',
        'thay het',
        'trang bị',
        'trang bi',
        'bổ sung',
        'bo sung',
        'hỏng',
        'hong',
        'mới',
        'moi',
    ];
    const lower = stripVietnameseAccents(t);
    for (const marker of reasonMarkers) {
        const idx = lower.indexOf(stripVietnameseAccents(marker));
        if (idx > 0) {
            return {
                purpose: t.slice(0, idx).trim() || 'Làm chuyên môn',
                reason: t.slice(idx).trim(),
            };
        }
    }
    return { purpose: t, reason: '' };
}

/**
 * Chuẩn hóa các lỗi nhận diện dấu tiếng Việt phổ biến từ Tesseract OCR trên bảng dự trù
 */
export function cleanOcrCellText(
    raw: string,
    colIndex: number
): string {
    let s = (raw || '').replace(/\s+/g, ' ').trim();
    if (!s) return '';

    // Cột 0: STT -> chỉ giữ số
    if (colIndex === 0) {
        const d = s.replace(/[^\d]/g, '');
        return d || s;
    }

    // Cột 2: Đơn vị tính -> chỉ nhận các ĐVT thực tế, loại ảo giác từ ô trống
    if (colIndex === 2) {
        const noAcc = stripVietnameseAccents(s).replace(/[^a-z]/g, '');
        if (/^(cai|cat|cal|cait|cdi|cau)$/.test(noAcc) || /^c[âăấầẩẫậ]t|c[âăấầẩẫậ]i|c[âă]u$/i.test(s)) return 'Cái';
        if (/^(hop|hbp|hdp)$/.test(noAcc)) return 'Hộp';
        if (/^(bo|b0)$/.test(noAcc)) return 'Bộ';
        if (/^(chiec|chlec)$/.test(noAcc)) return 'Chiếc';
        if (/^(cuon)$/.test(noAcc)) return 'Cuộn';
        if (/^(met)$/.test(noAcc)) return 'Mét';
        if (/^(thanh|o|goi|thung|ram|to|quyen|cay)$/.test(noAcc)) return s;
        return '';
    }

    // Cột 3: Số lượng
    if (colIndex === 3) {
        const digits = s
            .replace(/[OoQD]/g, '0')
            .replace(/[lI|]/g, '1')
            .replace(/[^\d]/g, '');
        return digits || '';
    }

    // Làm sạch ký tự rác đầu dòng (VD: _ " T trước Hộp mực)
    s = s.replace(/^[^a-zA-Z0-9\u00C0-\u1EF9]+/, '').trim();

    // Sửa các cụm từ tiếng Việt hay nhầm dấu của Tesseract ở cột Tên hàng / Mục đích / Lý do
    const replacements: Array<[RegExp, string]> = [
        [/\b[il1]?v[ia]ay\s*[1il]n\b/gi, 'Máy in'],
        [/\bm[aáâàảã][vy]\s*[1il]n\b/gi, 'Máy in'],
        [/\bm[aá]y\s*im\b/gi, 'Máy in'],
        [/\bm[aá]y\s*can\b/gi, 'Máy Scan'],
        [/m[aáâàảã]v\b/gi, 'máy'],
        [/m[aá]n\s*h[iì]nh/gi, 'Màn hình'],
        [/m[aẫ]n\s*h[iì]nh/gi, 'Màn hình'],
        [/đ[eề]\s*b[aà]n/gi, 'để bàn'],
        [/b[aảầ]u?\s*ph[ií]m/gi, 'Bàn phím'],
        [/b[aả]n\s*ph[ií]m/gi, 'Bàn phím'],
        [/^["'_t]*h[oọộ]p\s*m[uự]c/gi, 'Hộp mực'],
        [/h[oộ]n\s*m[uự]c/gi, 'Hộp mực'],
        [/đen\s*tr[ăa]ng/gi, 'đen trắng'],
        [/m[aá]y\s*m[aã]\s*v[aạ]ch/gi, 'Máy in mã vạch'],
        [/l[aà]m\s*chuy[eê]n\s*m[oôồ]n/gi, 'Làm chuyên môn'],
        [/thay\s*th[eểế]\s*c[aá]i\s*(b[oỏó]ng|h[oỏó]ng)/gi, 'Thay thế cái hỏng'],
        [/thay\s*h[eêế]t\s*m[uự]c/gi, 'Thay hết mực'],
        [/\bph[oỏ]ng\b/gi, 'phòng'],
    ];
    for (const [pattern, target] of replacements) {
        s = s.replace(pattern, target);
    }

    return s.trim();
}


