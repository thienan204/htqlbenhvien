import { getXmlDataList, HosoRecord } from '@/lib/xml';

export type ConditionEvalStatus =
    | 'UNCONDITIONAL'
    | 'AUTO_MET'
    | 'AUTO_FAILED'
    | 'NEEDS_CLINICAL_CHECK';

export interface ConditionEvaluationResult {
    status: ConditionEvalStatus;
    rawCondition: string;
    isImmediateBenefit: boolean;
    autoCheckedItems: string[];
    clinicalChecksNeeded: string[];
    summaryNote: string;
}

export interface EvaluateAppendixConditionParams {
    appendix: 'PL1' | 'PL2';
    icdCode: string;
    conditionText?: string | null;
    record: HosoRecord;
    ngaySinh?: string;
    ngayVaoStr?: string;
    gioiTinh?: string;
    maBenhChinh?: string;
    maBenhKtList?: string[];
}

function parseDateToParts(raw?: string | null): { year: number; month: number; day: number } | null {
    if (!raw) return null;
    const clean = String(raw).trim();
    const digits = clean.match(/^(\d{4})(\d{2})(\d{2})/);
    if (digits) {
        return {
            year: Number(digits[1]),
            month: Number(digits[2]),
            day: Number(digits[3]),
        };
    }
    const vn = clean.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})/);
    if (vn) {
        return {
            year: Number(vn[3]),
            month: Number(vn[2]),
            day: Number(vn[1]),
        };
    }
    return null;
}

function calculateAgeYearsAtVisit(ngaySinh?: string, ngayVaoStr?: string): number | null {
    const birth = parseDateToParts(ngaySinh);
    const visit = parseDateToParts(ngayVaoStr);
    if (!birth || !visit) return null;
    let age = visit.year - birth.year;
    if (visit.month < birth.month || (visit.month === birth.month && visit.day < birth.day)) {
        age--;
    }
    return age;
}

function extractXml3Facts(record: HosoRecord): {
    surgeryCount: number;
    hasDialysisService: boolean;
    sampleSurgeryNames: string[];
} {
    const xml3Group = record.groups?.find(g => g.type === 'XML3');
    const items = getXmlDataList(xml3Group);
    if (!Array.isArray(items) || items.length === 0) {
        return { surgeryCount: 0, hasDialysisService: false, sampleSurgeryNames: [] };
    }

    let surgeryCount = 0;
    let hasDialysisService = false;
    const sampleSurgeryNames: string[] = [];

    for (const raw of items) {
        if (!raw || typeof raw !== 'object') continue;
        const item = raw as Record<string, unknown>;
        const maNhom = String(item.MA_NHOM ?? '').trim();
        const maPttt = String(item.MA_PTTT ?? '').trim();
        const tenDv = String(item.TEN_DICH_VU ?? item.TEN_VAT_TU ?? '').trim();
        const tenLower = tenDv.toLowerCase();

        // Nhóm 8 trong XML3 là Phẫu thuật, thủ thuật (PTTT)
        if (maNhom === '8' || (maPttt !== '' && maPttt !== '0' && maPttt !== '-')) {
            surgeryCount++;
            if (tenDv && sampleSurgeryNames.length < 2) {
                sampleSurgeryNames.push(tenDv);
            }
        }

        // Kiểm tra dịch vụ lọc máu / thận nhân tạo (thường ở nhóm 18 hoặc theo tên DV)
        if (
            tenLower.includes('lọc máu') ||
            tenLower.includes('thận nhân tạo') ||
            tenLower.includes('lọc huyết tương') ||
            tenLower.includes('hemodialysis')
        ) {
            hasDialysisService = true;
        }
    }

    return { surgeryCount, hasDialysisService, sampleSurgeryNames };
}

function normalizeConditionText(raw?: string | null): string {
    return String(raw || '')
        .normalize('NFC')
        .replace(/\r\n/g, '\n')
        .trim();
}

function splitConditionClauses(cond: string): string[] {
    return cond
        .split('\n')
        .map(l => l.replace(/^-\s*/, '').trim())
        .filter(Boolean);
}

/**
 * Đánh giá "Tình trạng, điều kiện" của một mã bệnh thuộc Phụ lục I hoặc II (TT 01/2025/TT-BYT)
 * dựa trên dữ liệu có sẵn trong XML1 & XML3 và trả về các hạng mục cần đối chiếu lâm sàng.
 */
export function evaluateTt01AppendixCondition(
    params: EvaluateAppendixConditionParams
): ConditionEvaluationResult {
    const rawCondition = normalizeConditionText(params.conditionText);
    if (!rawCondition) {
        return {
            status: 'UNCONDITIONAL',
            rawCondition: '',
            isImmediateBenefit: false,
            autoCheckedItems: [],
            clinicalChecksNeeded: [],
            summaryNote: 'Không kèm điều kiện bổ sung',
        };
    }

    const lower = rawCondition.toLowerCase();
    const isImmediateBenefit =
        lower.includes('được hưởng quyền lợi ngay trong lượt khám bệnh, chữa bệnh có kết quả chẩn đoán xác định mắc bệnh');

    const lines = splitConditionClauses(rawCondition);
    // Tách bỏ các dòng mở đầu chỉ mang tính liệt kê ("Có đủ 02 điều kiện sau đây:", "Một trong các điều kiện sau đây:", ...)
    const substantiveLines = lines.filter(l => {
        const ll = l.toLowerCase();
        return (
            !ll.startsWith('có đủ 02 điều kiện') &&
            !ll.startsWith('một trong các điều kiện') &&
            !ll.startsWith('người dưới 18 tuổi thuộc một trong') &&
            !ll.startsWith('đối với các mã:')
        );
    });

    const isPureImmediateSentence =
        isImmediateBenefit &&
        substantiveLines.length === 1 &&
        !lower.includes('mà có chỉ định phẫu thuật');

    if (isPureImmediateSentence) {
        return {
            status: 'AUTO_MET',
            rawCondition,
            isImmediateBenefit: true,
            autoCheckedItems: ['Được hưởng quyền lợi ngay trong lượt KCB có kết quả chẩn đoán xác định mắc bệnh'],
            clinicalChecksNeeded: [],
            summaryNote: 'Được hưởng ngay trong lượt KCB có kết quả chẩn đoán xác định mắc bệnh.',
        };
    }

    const autoCheckedItems: string[] = [];
    const clinicalChecksNeeded: string[] = [];
    const xml3Facts = extractXml3Facts(params.record);
    const cleanIcd = params.icdCode.trim().toUpperCase().replace(/[†*]/g, '');
    const allVisitIcds = [
        cleanIcd,
        ...(params.maBenhKtList || []).map(c => c.trim().toUpperCase().replace(/[†*]/g, '')),
    ].filter(Boolean);

    // 1. Kiểm tra điều kiện tuổi < 18 (bắt buộc kiểu AND ở PL1 C00-C97, E70-E72, Q20-Q28)
    const requiresUnder18 = lower.includes('người dưới 18 tuổi');
    let under18Failed = false;
    let under18Passed = false;
    if (requiresUnder18) {
        const ageYears = calculateAgeYearsAtVisit(params.ngaySinh, params.ngayVaoStr);
        if (ageYears === null) {
            clinicalChecksNeeded.push('Xác minh tuổi người bệnh dưới 18 tuổi (XML thiếu NGAY_SINH hoặc NGAY_VAO)');
        } else if (ageYears < 18) {
            under18Passed = true;
            autoCheckedItems.push(`Tuổi tại NGAY_VAO = ${ageYears} tuổi (< 18 tuổi: Đạt)`);
        } else {
            under18Failed = true;
            autoCheckedItems.push(`Tuổi tại NGAY_VAO = ${ageYears} tuổi (Không đạt điều kiện dưới 18 tuổi)`);
        }
    }

    // Nếu điều kiện tuổi < 18 bắt buộc bị trượt -> AUTO_FAILED
    if (under18Failed) {
        return {
            status: 'AUTO_FAILED',
            rawCondition,
            isImmediateBenefit,
            autoCheckedItems,
            clinicalChecksNeeded: [],
            summaryNote: autoCheckedItems.join('; '),
        };
    }

    // 2. Trường hợp PL1 E70-E72: chỉ yêu cầu duy nhất "Người dưới 18 tuổi."
    if (requiresUnder18 && substantiveLines.length === 1 && under18Passed) {
        return {
            status: 'AUTO_MET',
            rawCondition,
            isImmediateBenefit,
            autoCheckedItems,
            clinicalChecksNeeded: [],
            summaryNote: autoCheckedItems.join('; '),
        };
    }

    // 3. Kiểm tra Đái tháo đường có thai (O24 - PL2)
    if (lower.includes('đái tháo đường có thai')) {
        const gt = String(params.gioiTinh ?? '').trim();
        if (gt === '1') {
            autoCheckedItems.push('GIOI_TINH = 1 (Nam) không phù hợp điều kiện đái tháo đường có thai');
            return {
                status: 'AUTO_FAILED',
                rawCondition,
                isImmediateBenefit,
                autoCheckedItems,
                clinicalChecksNeeded: [],
                summaryNote: autoCheckedItems.join('; '),
            };
        }
        autoCheckedItems.push(`Mã bệnh ${cleanIcd} (Đái tháo đường thai kỳ): Phù hợp`);
        return {
            status: 'AUTO_MET',
            rawCondition,
            isImmediateBenefit,
            autoCheckedItems,
            clinicalChecksNeeded: [],
            summaryNote: autoCheckedItems.join('; '),
        };
    }

    // 4. Kiểm tra nhánh điều kiện Phẫu thuật / Can thiệp (PL2 I00-I99, Q69, Q70; PL1 Q20-Q28, Q65)
    const mentionsSurgery =
        lower.includes('phẫu thuật') || lower.includes('can thiệp') || lower.includes('thay khớp');
    const isI00ToI99OrLogic =
        params.appendix === 'PL2' &&
        lower.includes('có chỉ định phẫu thuật hoặc can thiệp hoặc giai đoạn nặng hoặc có từ 02 biến chứng');

    if (isI00ToI99OrLogic) {
        if (xml3Facts.surgeryCount > 0) {
            autoCheckedItems.push(
                `XML3 có ${xml3Facts.surgeryCount} dịch vụ PTTT Nhóm 8 (${xml3Facts.sampleSurgeryNames.join(', ') || 'Đạt nhánh phẫu thuật/can thiệp'})`
            );
            return {
                status: 'AUTO_MET',
                rawCondition,
                isImmediateBenefit,
                autoCheckedItems,
                clinicalChecksNeeded: [],
                summaryNote: autoCheckedItems.join('; '),
            };
        }
        autoCheckedItems.push('XML3 chưa ghi nhận dịch vụ PTTT Nhóm 8');
        clinicalChecksNeeded.push(
            'Kiểm tra bệnh án có: chỉ định phẫu thuật/can thiệp, hoặc giai đoạn nặng, hoặc có từ 02 biến chứng trở lên'
        );
        return {
            status: 'NEEDS_CLINICAL_CHECK',
            rawCondition,
            isImmediateBenefit,
            autoCheckedItems,
            clinicalChecksNeeded,
            summaryNote: `${autoCheckedItems[0]} — ${clinicalChecksNeeded[0]}`,
        };
    }

    // 5. Kiểm tra nhánh lọc máu (G70.0 PL1)
    if (lower.includes('lọc máu')) {
        const hasDialysisIcd = allVisitIcds.some(c => c.startsWith('Z49.1'));
        if (xml3Facts.hasDialysisService || hasDialysisIcd) {
            autoCheckedItems.push('XML ghi nhận lọc máu/thận nhân tạo (Đạt nhánh phải lọc máu)');
            return {
                status: 'AUTO_MET',
                rawCondition,
                isImmediateBenefit,
                autoCheckedItems,
                clinicalChecksNeeded: [],
                summaryNote: autoCheckedItems.join('; '),
            };
        }
        autoCheckedItems.push('XML3 chưa ghi nhận dịch vụ lọc máu');
        clinicalChecksNeeded.push('Kiểm tra bệnh án có tình trạng phải lọc máu hoặc suy hô hấp');
        return {
            status: 'NEEDS_CLINICAL_CHECK',
            rawCondition,
            isImmediateBenefit,
            autoCheckedItems,
            clinicalChecksNeeded,
            summaryNote: `${autoCheckedItems[0]} — ${clinicalChecksNeeded[0]}`,
        };
    }

    // 6. Các điều kiện phẫu thuật đặc thù khác (Q20-Q28 PL1, Q65 PL1, Q69/Q70 PL2)
    if (mentionsSurgery) {
        if (xml3Facts.surgeryCount > 0) {
            autoCheckedItems.push(
                `XML3 có ${xml3Facts.surgeryCount} dịch vụ PTTT Nhóm 8 (${xml3Facts.sampleSurgeryNames.join(', ') || 'PTTT'})`
            );
        } else {
            autoCheckedItems.push('XML3 chưa ghi nhận dịch vụ PTTT Nhóm 8');
        }
    }

    // 7. Tổng hợp các dòng điều kiện lâm sàng còn lại (bỏ dòng "hưởng ngay" thuần túy vì chỉ là mở rộng thời điểm hưởng)
    for (const line of substantiveLines) {
        const ll = line.toLowerCase();
        if (ll === 'người dưới 18 tuổi.') continue;
        if (
            ll.includes('được hưởng quyền lợi ngay trong lượt khám bệnh, chữa bệnh có kết quả chẩn đoán xác định mắc bệnh') &&
            !ll.includes('mà có chỉ định phẫu thuật')
        ) {
            continue;
        }
        clinicalChecksNeeded.push(line);
    }

    if (clinicalChecksNeeded.length === 0 && autoCheckedItems.length > 0) {
        return {
            status: 'AUTO_MET',
            rawCondition,
            isImmediateBenefit,
            autoCheckedItems,
            clinicalChecksNeeded: [],
            summaryNote: autoCheckedItems.join('; '),
        };
    }

    const parts: string[] = [];
    if (autoCheckedItems.length > 0) parts.push(autoCheckedItems.join('; '));
    if (clinicalChecksNeeded.length > 0) parts.push(`Cần đối chiếu: ${clinicalChecksNeeded.join(' | ')}`);

    return {
        status: 'NEEDS_CLINICAL_CHECK',
        rawCondition,
        isImmediateBenefit,
        autoCheckedItems,
        clinicalChecksNeeded,
        summaryNote: parts.join(' — ') || rawCondition,
    };
}

