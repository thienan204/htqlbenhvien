import { NextResponse } from 'next/server';
import ExcelJS from 'exceljs';
import prisma from '@/lib/prisma';
import { getCurrentUserFromRequest } from '@/actions/auth';
import { generateBlindIndex } from '@/lib/staffCrypto';
import { canUserManageAssignmentsForDept, getAttendanceUserPermissions } from '../../assignmentHelper';

function normalizeText(val: unknown): string {
    return String(val ?? '')
        .normalize('NFC')
        .replace(/\s+/g, ' ')
        .trim();
}

function normalizeNameKey(val: string): string {
    return normalizeText(val)
        .toLowerCase()
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .replace(/đ/g, 'd');
}

function parseExcelDateCell(raw: unknown): string | null {
    if (!raw) return null;
    if (raw instanceof Date && !isNaN(raw.getTime())) {
        const y = raw.getFullYear();
        const m = String(raw.getMonth() + 1).padStart(2, '0');
        const d = String(raw.getDate()).padStart(2, '0');
        return `${y}-${m}-${d}`;
    }
    const str = normalizeText(raw);
    if (/^\d{4}-\d{2}-\d{2}$/.test(str)) return str;
    const dmy = str.match(/^(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{4})$/);
    if (dmy) {
        return `${dmy[3]}-${dmy[2].padStart(2, '0')}-${dmy[1].padStart(2, '0')}`;
    }
    return null;
}

function parseMonthSpecFromText(
    rawText: string,
    defaultStartDate: string | null,
    defaultEndDate: string | null
): { applicableMonths: string[] | null; cleanedNote: string | null } {
    const trimmed = normalizeText(rawText);
    if (!trimmed) return { applicableMonths: null, cleanedNote: null };

    const norm = normalizeNameKey(trimmed);
    const hasMonthCue =
        norm.includes('thang') ||
        /\bt\s*\d{1,2}/.test(norm) ||
        /^[\d,\s\-+;va&/thangt.]+$/i.test(norm);

    if (!hasMonthCue) {
        return { applicableMonths: null, cleanedNote: trimmed };
    }

    const startYear = defaultStartDate && /^\d{4}/.test(defaultStartDate)
        ? parseInt(defaultStartDate.slice(0, 4), 10)
        : new Date().getFullYear();

    // Map số tháng -> YYYY-MM dựa theo khoảng ngày của QĐ (nếu QĐ vắt qua 2 năm)
    const resolveMonthNumToYearMonth = (mNum: number): string => {
        if (defaultStartDate && defaultEndDate) {
            const [sy, sm] = defaultStartDate.split('-').map(Number);
            const [ey, em] = defaultEndDate.split('-').map(Number);
            let y = sy;
            let m = sm;
            while (y < ey || (y === ey && m <= em)) {
                if (m === mNum) return `${y}-${String(m).padStart(2, '0')}`;
                m++;
                if (m > 12) {
                    m = 1;
                    y++;
                }
            }
        }
        return `${startYear}-${String(mNum).padStart(2, '0')}`;
    };

    const collected = new Set<string>();

    // Dạng explicit MM/YYYY hoặc T1/2026
    const explicitMatches = norm.matchAll(/\b(?:t|thang\s*)?(\d{1,2})\s*[\/\-]\s*(20\d{2})\b/g);
    for (const match of explicitMatches) {
        const mNum = parseInt(match[1], 10);
        const yNum = parseInt(match[2], 10);
        if (mNum >= 1 && mNum <= 12) {
            collected.add(`${yNum}-${String(mNum).padStart(2, '0')}`);
        }
    }

    // Dạng range Tháng 1 - 3 hoặc 1-3
    const withoutExplicit = norm.replace(/\b(?:t|thang\s*)?\d{1,2}\s*[\/\-]\s*20\d{2}\b/g, ' ');
    const rangeMatches = withoutExplicit.matchAll(/\b(?:t|thang\s*)?(\d{1,2})\s*[-–]\s*(?:t|thang\s*)?(\d{1,2})\b/g);
    for (const rm of rangeMatches) {
        const a = parseInt(rm[1], 10);
        const b = parseInt(rm[2], 10);
        if (a >= 1 && a <= 12 && b >= 1 && b <= 12 && a <= b) {
            for (let m = a; m <= b; m++) collected.add(resolveMonthNumToYearMonth(m));
        }
    }

    // Dạng danh sách Tháng 1 | Tháng 2, 3 | T1, T3
    const singleMatches = withoutExplicit.matchAll(/\b(?:t|thang)?\s*(1[0-2]|[1-9])\b/g);
    for (const sm of singleMatches) {
        const mNum = parseInt(sm[1], 10);
        if (mNum >= 1 && mNum <= 12) {
            collected.add(resolveMonthNumToYearMonth(mNum));
        }
    }

    const sorted = Array.from(collected).sort();
    return {
        applicableMonths: sorted.length > 0 ? sorted : null,
        cleanedNote: trimmed,
    };
}

export async function POST(request: Request) {
    try {
        const user = await getCurrentUserFromRequest(request);
        if (!user) {
            return NextResponse.json({ error: 'Chưa đăng nhập' }, { status: 401 });
        }

        const perms = getAttendanceUserPermissions(user);
        const formData = await request.formData();
        const file = formData.get('file') as File | null;
        const targetDeptCode = String(formData.get('targetDeptCode') || perms.userMaKhoa || '').trim();
        const defaultStartDate = String(formData.get('defaultStartDate') || '').trim() || null;
        const defaultEndDate = String(formData.get('defaultEndDate') || '').trim() || null;

        if (!canUserManageAssignmentsForDept(perms, targetDeptCode)) {
            return NextResponse.json({ error: 'Không có quyền import danh sách tăng cường cho khoa này!' }, { status: 403 });
        }

        if (!file) {
            return NextResponse.json({ error: 'Vui lòng chọn file Excel (.xlsx) danh sách cán bộ theo Quyết định!' }, { status: 400 });
        }

        const arrayBuf = await file.arrayBuffer();
        const workbook = new ExcelJS.Workbook();
        await workbook.xlsx.load(arrayBuf);
        const sheet = workbook.worksheets[0];

        if (!sheet) {
            return NextResponse.json({ error: 'File Excel không có sheet dữ liệu!' }, { status: 400 });
        }

        // Tìm dòng tiêu đề trong 15 dòng đầu
        let headerRowIdx = 1;
        let colMap = {
            maNv: -1,
            cccd: -1,
            hoTen: -1,
            khoa: -1,
            phongKham: -1,
            thang: -1,
            tuNgay: -1,
            denNgay: -1,
            ghiChu: -1,
        };

        for (let r = 1; r <= Math.min(15, sheet.rowCount); r++) {
            const row = sheet.getRow(r);
            const candidate = { maNv: -1, cccd: -1, hoTen: -1, khoa: -1, phongKham: -1, thang: -1, tuNgay: -1, denNgay: -1, ghiChu: -1 };
            row.eachCell((cell, colNumber) => {
                const key = normalizeNameKey(String(cell.value ?? ''));
                if (!key) return;
                if (key.includes('ma nv') || key.includes('manv') || key.includes('ma nhan vien') || key.includes('ma cb')) {
                    candidate.maNv = colNumber;
                } else if (key.includes('cccd') || key.includes('cmnd')) {
                    candidate.cccd = colNumber;
                } else if (key.includes('ho ten') || key.includes('ho va ten') || key.includes('ten can bo')) {
                    candidate.hoTen = colNumber;
                } else if (key.includes('phong kham') || key.includes('vi tri') || key.includes('bo phan')) {
                    candidate.phongKham = colNumber;
                } else if (key.includes('khoa') || key.includes('phong') || key.includes('don vi')) {
                    candidate.khoa = colNumber;
                } else if (key === 'thang' || key.includes('thang ap dung') || key.includes('thoi gian')) {
                    candidate.thang = colNumber;
                } else if (key.includes('tu ngay') || key.includes('bat dau')) {
                    candidate.tuNgay = colNumber;
                } else if (key.includes('den ngay') || key.includes('ket thuc')) {
                    candidate.denNgay = colNumber;
                } else if (key.includes('ghi chu') || key.includes('ghi tru')) {
                    candidate.ghiChu = colNumber;
                }
            });

            if (candidate.maNv > 0 || candidate.hoTen > 0 || candidate.cccd > 0) {
                headerRowIdx = r;
                colMap = candidate;
                break;
            }
        }

        // Fallback cột phổ thông nếu không có dòng header rõ ràng: Cột 1 Mã NV hoặc Họ tên, Cột 2 Họ tên
        if (colMap.maNv < 0 && colMap.hoTen < 0 && colMap.cccd < 0) {
            colMap.maNv = 1;
            colMap.hoTen = 2;
            colMap.khoa = 3;
            headerRowIdx = 0;
        }

        const allStaff = await prisma.staff.findMany({
            include: {
                department: { select: { ma_khoa: true, ten_khoa: true } },
                chuc_vu_ref: { select: { name: true } },
                chuc_danh_ref: { select: { name: true } },
                trinh_do_ref: { select: { name: true } },
                trang_thai_ref: { select: { code: true } },
            },
        });

        const byMaNv = new Map<string, any>();
        const byCccdHash = new Map<string, any>();
        const byName = new Map<string, any[]>();

        for (const st of allStaff) {
            if (st.ma_nv) byMaNv.set(st.ma_nv.trim().toUpperCase(), st);
            if (st.cccd_hash) byCccdHash.set(st.cccd_hash, st);
            const nk = normalizeNameKey(st.ho_ten);
            if (nk) {
                if (!byName.has(nk)) byName.set(nk, []);
                byName.get(nk)!.push(st);
            }
        }

        const matched: any[] = [];
        const unmatched: Array<{ rowNumber: number; rawValue: string; reason: string }> = [];
        const seenStaffIds = new Set<string>();

        for (let r = headerRowIdx + 1; r <= sheet.rowCount; r++) {
            const row = sheet.getRow(r);
            const getCellText = (colIdx: number) => {
                if (colIdx <= 0) return '';
                const c = row.getCell(colIdx);
                const val = c.isMerged && c.master ? c.master.value : c.value;
                return normalizeText(val);
            };
            const rawMaNv = getCellText(colMap.maNv);
            const rawCccd = getCellText(colMap.cccd);
            const rawHoTen = getCellText(colMap.hoTen);
            const rawKhoa = getCellText(colMap.khoa);
            const rawPhongKham = getCellText(colMap.phongKham);
            const rawThangCol = getCellText(colMap.thang);
            const rawTuNgay = colMap.tuNgay > 0 ? parseExcelDateCell(row.getCell(colMap.tuNgay).value) : null;
            const rawDenNgay = colMap.denNgay > 0 ? parseExcelDateCell(row.getCell(colMap.denNgay).value) : null;
            const rawNote = getCellText(colMap.ghiChu);

            if (!rawMaNv && !rawCccd && !rawHoTen) continue;

            let foundStaff: any = null;
            if (rawMaNv) {
                foundStaff = byMaNv.get(rawMaNv.toUpperCase()) || null;
            }
            if (!foundStaff && rawCccd) {
                const hash = generateBlindIndex(rawCccd);
                if (hash) foundStaff = byCccdHash.get(hash) || null;
            }
            if (!foundStaff && rawHoTen) {
                const candidates = byName.get(normalizeNameKey(rawHoTen)) || [];
                if (candidates.length === 1) {
                    foundStaff = candidates[0];
                } else if (candidates.length > 1 && rawKhoa) {
                    const khoaNorm = normalizeNameKey(rawKhoa);
                    foundStaff =
                        candidates.find(
                            c =>
                                normalizeNameKey(c.department?.ten_khoa || '').includes(khoaNorm) ||
                                normalizeNameKey(c.ma_khoa || '') === khoaNorm
                        ) || null;
                }
            }

            if (!foundStaff) {
                unmatched.push({
                    rowNumber: r,
                    rawValue: [rawMaNv, rawHoTen, rawCccd, rawKhoa].filter(Boolean).join(' - '),
                    reason: 'Không tìm thấy cán bộ khớp (hoặc trùng tên nhưng thiếu cột Khoa phân biệt)',
                });
                continue;
            }

            if (targetDeptCode && foundStaff.ma_khoa === targetDeptCode) {
                unmatched.push({
                    rowNumber: r,
                    rawValue: `${foundStaff.ho_ten} (${foundStaff.ma_nv})`,
                    reason: 'Cán bộ đã thuộc biên chế khoa tiếp nhận',
                });
                continue;
            }

            if (seenStaffIds.has(foundStaff.id)) continue;
            seenStaffIds.add(foundStaff.id);

            const parsedFromThang = parseMonthSpecFromText(rawThangCol || rawNote, rawTuNgay || defaultStartDate, rawDenNgay || defaultEndDate);
            const parsedFallbackNote = !rawThangCol ? parsedFromThang : parseMonthSpecFromText(rawNote, rawTuNgay || defaultStartDate, rawDenNgay || defaultEndDate);
            const applicableMonths = parsedFromThang.applicableMonths || parsedFallbackNote.applicableMonths;

            matched.push({
                staffId: foundStaff.id,
                ma_nv: foundStaff.ma_nv,
                ho_ten: foundStaff.ho_ten,
                ma_khoa: foundStaff.ma_khoa,
                ten_khoa: foundStaff.department?.ten_khoa || foundStaff.ma_khoa,
                chuc_vu: foundStaff.chuc_vu_ref?.name || '',
                chuc_danh: foundStaff.chuc_danh_ref?.name || '',
                trinh_do: foundStaff.trinh_do_ref?.name || '',
                dutyStation: rawPhongKham || null,
                applicableMonths: applicableMonths || null,
                startDate: rawTuNgay,
                endDate: rawDenNgay,
                note: rawNote || null,
            });
        }

        return NextResponse.json({
            success: true,
            matched,
            unmatched,
            totalRowsScanned: matched.length + unmatched.length,
        });
    } catch (error: any) {
        console.error('Lỗi import preview danh sách QĐ:', error);
        return NextResponse.json({ error: error.message || 'Lỗi đọc file Excel danh sách cán bộ' }, { status: 500 });
    }
}

