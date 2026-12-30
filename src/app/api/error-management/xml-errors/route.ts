import { NextRequest, NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { getCurrentUser } from '@/actions/auth';

function safeParseXmlDate(d: unknown): Date | null {
    if (!d) return null;
    if (d instanceof Date) return isNaN(d.getTime()) ? null : d;
    if (typeof d === 'string') {
        const s = d.trim();
        if (!s) return null;
        if (/^\d{14}$/.test(s)) {
            const parsed = new Date(`${s.slice(0, 4)}-${s.slice(4, 6)}-${s.slice(6, 8)}T${s.slice(8, 10)}:${s.slice(10, 12)}:${s.slice(12, 14)}`);
            return isNaN(parsed.getTime()) ? null : parsed;
        }
        if (/^\d{12}$/.test(s)) {
            const parsed = new Date(`${s.slice(0, 4)}-${s.slice(4, 6)}-${s.slice(6, 8)}T${s.slice(8, 10)}:${s.slice(10, 12)}:00`);
            return isNaN(parsed.getTime()) ? null : parsed;
        }
        if (/^\d{8}$/.test(s)) {
            const parsed = new Date(`${s.slice(0, 4)}-${s.slice(4, 6)}-${s.slice(6, 8)}T00:00:00`);
            return isNaN(parsed.getTime()) ? null : parsed;
        }
        const vnMatch = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})(?:\s+(\d{1,2}):(\d{1,2})(?::(\d{1,2}))?)?$/);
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
    }
    const parsed = new Date(String(d));
    return isNaN(parsed.getTime()) ? null : parsed;
}

async function fetchXml1DatesByMaLk(maLks: string[]) {
    const map = new Map<string, { NGAY_RA: string | null; NGAY_VAO: string | null; NGAY_VAO_NOI_TRU: string | null }>();
    const unique = Array.from(new Set(maLks.map((m) => m.trim()).filter(Boolean)));
    const chunkSize = 2000;
    for (let i = 0; i < unique.length; i += chunkSize) {
        const chunk = unique.slice(i, i + chunkSize);
        const rows = await prisma.xml1.findMany({
            where: { MA_LK: { in: chunk }, isLatest: true },
            select: { MA_LK: true, NGAY_RA: true, NGAY_VAO: true, NGAY_VAO_NOI_TRU: true },
        });
        for (const r of rows) {
            if (r.MA_LK) {
                map.set(r.MA_LK, {
                    NGAY_RA: r.NGAY_RA,
                    NGAY_VAO: r.NGAY_VAO,
                    NGAY_VAO_NOI_TRU: r.NGAY_VAO_NOI_TRU,
                });
            }
        }
    }
    return map;
}

export async function POST(req: NextRequest) {
    try {
        const user = await getCurrentUser();
        if (!user) {
            return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
        }

        const body = await req.json();
        const {
            errors,
            dryRun = false,
            allowReopenExplained = false,
            isItOnly = false,
            returnRecords = false,
        } = body;

        if (!Array.isArray(errors)) {
            return NextResponse.json({ error: 'Invalid data format' }, { status: 400 });
        }

        const defaultIsItOnly = Boolean(isItOnly);

        const createData = errors.map((e: any) => {
            return {
                ma_lk: e.ma_lk || null,
                ma_bn: e.ma_bn || null,
                ma_khoa: e.ma_khoa || null,
                ho_ten: e.ho_ten || null,
                ma_the: e.ma_the || null,
                ngay_vao: safeParseXmlDate(e.ngay_vao),
                ngay_ra: safeParseXmlDate(e.ngay_ra),
                ngay_yl: safeParseXmlDate(e.ngay_yl),
                ngay_th_yl: safeParseXmlDate(e.ngay_th_yl),
                ngay_kq: safeParseXmlDate(e.ngay_kq),
                ngay_vao_noi_tru: safeParseXmlDate(e.ngay_vao_noi_tru),
                ma_dv: e.ma_dv || null,
                ten_dv: e.ten_dv || null,
                ma_doituong_kcb: e.ma_doituong_kcb || null,
                don_gia_bh: e.don_gia_bh || null,
                ma_may: e.ma_may || null,
                ma_bac_si: e.ma_bac_si || null,
                ten_bac_si: e.ten_bac_si || null,
                nguoi_th: e.nguoi_th || null,
                ten_nguoi_th: e.ten_nguoi_th || null,
                ten_khoa: e.ten_khoa || null,
                ma_khoa_rv: e.ma_khoa_rv || null,
                ten_khoa_rv: e.ten_khoa_rv || null,
                chi_tiet_loi: e.chi_tiet_loi || null,
                khoang_thoi_gian_trung: e.khoang_thoi_gian_trung || null,
                sourceType: e.sourceType || 'XML',
                isItOnly: e.isItOnly !== undefined ? Boolean(e.isItOnly) : defaultIsItOnly,
                status: 'PENDING',
            };
        });

        // Tự động đối chiếu bảng Xml1 (isLatest) để điền bù NGAY_RA / NGAY_VAO nếu bản ghi gửi lên bị thiếu
        const maLksNeedingDates = createData
            .filter((d) => d.ma_lk && (!d.ngay_ra || !d.ngay_vao || !d.ngay_vao_noi_tru))
            .map((d) => d.ma_lk as string);

        if (maLksNeedingDates.length > 0) {
            const xml1Map = await fetchXml1DatesByMaLk(maLksNeedingDates);
            for (const d of createData) {
                if (!d.ma_lk) continue;
                const xml1 = xml1Map.get(d.ma_lk);
                if (!xml1) continue;
                if (!d.ngay_ra && xml1.NGAY_RA) d.ngay_ra = safeParseXmlDate(xml1.NGAY_RA);
                if (!d.ngay_vao && xml1.NGAY_VAO) d.ngay_vao = safeParseXmlDate(xml1.NGAY_VAO);
                if (!d.ngay_vao_noi_tru && xml1.NGAY_VAO_NOI_TRU) {
                    d.ngay_vao_noi_tru = safeParseXmlDate(xml1.NGAY_VAO_NOI_TRU);
                }
            }
        }

        const maLks = Array.from(
            new Set(createData.map(d => d.ma_lk).filter((m): m is string => Boolean(m)))
        );
        const existingErrors = maLks.length > 0
            ? await prisma.xmlErrorRecord.findMany({
                where: { ma_lk: { in: maLks } },
                select: { ma_lk: true, ma_bn: true, ma_dv: true, chi_tiet_loi: true, status: true }
            })
            : [];

        const pendingSigSet = new Set<string>();
        const allExistingSigSet = new Set<string>();
        for (const e of existingErrors) {
            const sig = `${e.ma_lk}_${e.ma_bn}_${e.ma_dv}_${e.chi_tiet_loi}`;
            allExistingSigSet.add(sig);
            if (!e.status || e.status === 'PENDING') {
                pendingSigSet.add(sig);
            }
        }

        const freshErrors: typeof createData = [];
        const explainedDuplicateErrors: typeof createData = [];
        const pendingDuplicateErrors: typeof createData = [];

        for (const d of createData) {
            const sig = `${d.ma_lk}_${d.ma_bn}_${d.ma_dv}_${d.chi_tiet_loi}`;
            if (pendingSigSet.has(sig)) {
                pendingDuplicateErrors.push(d);
            } else if (allExistingSigSet.has(sig)) {
                explainedDuplicateErrors.push(d);
            } else {
                freshErrors.push(d);
            }
        }

        if (dryRun) {
            return NextResponse.json({
                success: true,
                dryRun: true,
                totalRequested: createData.length,
                newCount: freshErrors.length,
                explainedDuplicateCount: explainedDuplicateErrors.length,
                pendingDuplicateCount: pendingDuplicateErrors.length
            });
        }

        const errorsToInsert = allowReopenExplained
            ? [...freshErrors, ...explainedDuplicateErrors]
            : freshErrors;

        const duplicateCount = createData.length - errorsToInsert.length;
        const reopenedCount = allowReopenExplained ? explainedDuplicateErrors.length : 0;

        if (errorsToInsert.length === 0) {
            return NextResponse.json({
                success: true,
                count: 0,
                duplicateCount,
                pendingDuplicateCount: pendingDuplicateErrors.length,
                explainedDuplicateCount: explainedDuplicateErrors.length,
                reopenedCount: 0,
                message: 'Tất cả các lỗi này đã được lưu trước đó'
            });
        }

        const insertStartedAt = new Date(Date.now() - 2000);
        const result = await prisma.xmlErrorRecord.createMany({
            data: errorsToInsert,
            skipDuplicates: true
        });

        let createdRecords: Array<{
            id: string;
            ma_lk: string | null;
            ma_bn: string | null;
            ho_ten: string | null;
            ma_the: string | null;
            ma_khoa: string | null;
            ten_khoa: string | null;
            chi_tiet_loi: string | null;
            ten_dv: string | null;
            sourceType: string | null;
            status: string | null;
            itRequestId: string | null;
            departmentNote: string | null;
            isItOnly: boolean;
        }> = [];

        if (returnRecords && result.count > 0) {
            const insertedMaLks = Array.from(
                new Set(errorsToInsert.map((d) => d.ma_lk).filter((m): m is string => Boolean(m)))
            );
            const insertedSigs = new Set(
                errorsToInsert.map((d) => `${d.ma_lk}_${d.ma_bn}_${d.ma_dv}_${d.chi_tiet_loi}`)
            );
            const candidates = await prisma.xmlErrorRecord.findMany({
                where: {
                    ...(insertedMaLks.length > 0 ? { ma_lk: { in: insertedMaLks } } : {}),
                    status: 'PENDING',
                    isItOnly: defaultIsItOnly,
                    createdAt: { gte: insertStartedAt },
                },
                orderBy: { createdAt: 'desc' },
                select: {
                    id: true,
                    ma_lk: true,
                    ma_bn: true,
                    ma_dv: true,
                    ho_ten: true,
                    ma_the: true,
                    ma_khoa: true,
                    ten_khoa: true,
                    chi_tiet_loi: true,
                    ten_dv: true,
                    sourceType: true,
                    status: true,
                    itRequestId: true,
                    departmentNote: true,
                    isItOnly: true,
                },
            });

            const seenSigs = new Set<string>();
            createdRecords = candidates
                .filter((row) => {
                    const sig = `${row.ma_lk}_${row.ma_bn}_${row.ma_dv}_${row.chi_tiet_loi}`;
                    if (!insertedSigs.has(sig) || seenSigs.has(sig)) return false;
                    seenSigs.add(sig);
                    return true;
                })
                .map(({ ma_dv: _maDv, ...rest }) => rest);
        }

        return NextResponse.json({
            success: true,
            count: result.count,
            duplicateCount,
            pendingDuplicateCount: pendingDuplicateErrors.length,
            explainedDuplicateCount: explainedDuplicateErrors.length,
            reopenedCount,
            ...(returnRecords ? { createdRecords } : {}),
        });
    } catch (error: any) {
        console.error("Save XML errors failed", error);
        return NextResponse.json({ error: error.message }, { status: 500 });
    }
}

export async function GET(req: NextRequest) {
    try {
        const user = await getCurrentUser();
        if (!user) {
            return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
        }

        const searchParams = req.nextUrl.searchParams;
        const sourceType = searchParams.get('sourceType');

        let whereClause: any = {};
        
        // Phân quyền hiển thị theo khoa phòng: Không phải Admin/CNTT thì chỉ thấy lỗi của khoa mình và KHÔNG thấy lỗi dành riêng cho CNTT
        if (user.role !== 'ADMIN' && user.role !== 'CNTT') {
            whereClause.isItOnly = false;
            if (user.ma_khoa) {
                whereClause.ma_khoa = {
                    contains: user.ma_khoa
                };
            } else {
                // Không có mã khoa thì không thấy gì
                whereClause.ma_khoa = 'NONE';
            }
        }

        if (sourceType) {
            whereClause.sourceType = sourceType;
        }

        const errors = await prisma.xmlErrorRecord.findMany({
            where: whereClause,
            orderBy: { createdAt: 'desc' }
        });

        const maLks = errors.map((e) => e.ma_lk).filter((m): m is string => Boolean(m));
        const xml1Map = maLks.length > 0 ? await fetchXml1DatesByMaLk(maLks) : new Map();

        const enriched = errors.map((e) => {
            const xml1 = e.ma_lk ? xml1Map.get(e.ma_lk) : undefined;
            const xml1NgayRa = xml1?.NGAY_RA ? safeParseXmlDate(xml1.NGAY_RA) : null;
            const xml1NgayVao = xml1?.NGAY_VAO ? safeParseXmlDate(xml1.NGAY_VAO) : null;
            const xml1NgayVaoNt = xml1?.NGAY_VAO_NOI_TRU ? safeParseXmlDate(xml1.NGAY_VAO_NOI_TRU) : null;
            return {
                ...e,
                xml1_ngay_ra: xml1NgayRa,
                ngay_ra: xml1NgayRa || e.ngay_ra,
                ngay_vao: e.ngay_vao || xml1NgayVao,
                ngay_vao_noi_tru: e.ngay_vao_noi_tru || xml1NgayVaoNt,
            };
        });

        return NextResponse.json(enriched);
    } catch (error: any) {
        console.error("Fetch XML errors failed", error);
        return NextResponse.json({ error: error.message }, { status: 500 });
    }
}

export async function PUT(req: NextRequest) {
    try {
        const user = await getCurrentUser();
        if (!user) {
            return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
        }

        const body = await req.json();
        const { id, status, departmentNote, adminNote } = body;

        if (!id) {
            return NextResponse.json({ error: 'ID is required' }, { status: 400 });
        }

        const existing = await prisma.xmlErrorRecord.findUnique({ where: { id } });
        if (!existing) return NextResponse.json({ error: 'Not found' }, { status: 404 });

        // Phân quyền update
        if (user.role !== 'ADMIN' && user.role !== 'CNTT') {
            if (!user.ma_khoa || (existing.ma_khoa && !existing.ma_khoa.includes(user.ma_khoa))) {
                return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
            }
        }

        const updateData: any = {};
        if (status !== undefined) updateData.status = status;
        
        if (user.role !== 'ADMIN' && user.role !== 'CNTT' && departmentNote !== undefined) {
            updateData.departmentNote = departmentNote;
        }
        
        if ((user.role === 'ADMIN' || user.role === 'CNTT')) {
            if (adminNote !== undefined) updateData.adminNote = adminNote;
            if (departmentNote !== undefined) updateData.departmentNote = departmentNote;
        }

        const updated = await prisma.xmlErrorRecord.update({
            where: { id },
            data: updateData
        });

        return NextResponse.json(updated);
    } catch (error: any) {
        console.error("Update XML error failed", error);
        return NextResponse.json({ error: error.message }, { status: 500 });
    }
}

export async function DELETE(req: NextRequest) {
    try {
        const user = await getCurrentUser();
        if (!user) {
            return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
        }

        const isAdmin = user.role === 'ADMIN';

        // Support passing ?id=123 or a body with { ids: ['123', '456'] }
        let idsToDelete: string[] = [];
        
        const urlId = req.nextUrl.searchParams.get('id');
        if (urlId) {
            idsToDelete.push(urlId);
        } else {
            const body = await req.json();
            if (body.ids && Array.isArray(body.ids)) {
                idsToDelete = body.ids;
            }
        }

        if (idsToDelete.length === 0) {
            return NextResponse.json({ error: 'No IDs provided for deletion' }, { status: 400 });
        }

        // Lấy thông tin các bản ghi muốn xóa theo lô 1000 ID để an toàn với bảng dữ liệu lớn
        const chunkSize = 1000;
        const targetRecords: Array<{
            id: string;
            ma_khoa: string | null;
            itRequestId: string | null;
            departmentNote: string | null;
        }> = [];
        for (let i = 0; i < idsToDelete.length; i += chunkSize) {
            const chunk = idsToDelete.slice(i, i + chunkSize);
            const rows = await prisma.xmlErrorRecord.findMany({
                where: { id: { in: chunk } },
                select: { id: true, ma_khoa: true, itRequestId: true, departmentNote: true }
            });
            targetRecords.push(...rows);
        }

        if (targetRecords.length === 0) {
            return NextResponse.json({ error: 'Không tìm thấy bản ghi cần xóa' }, { status: 404 });
        }

        // Nếu không phải ADMIN: Chỉ cho phép Khoa phòng xóa phiếu của khoa mình chưa gửi CNTT
        if (!isAdmin) {
            if (!user.ma_khoa) {
                return NextResponse.json({ error: 'Tài khoản không thuộc khoa phòng nào, không có quyền xóa' }, { status: 403 });
            }

            // 1. Kiểm tra mã khoa: Chỉ được xóa phiếu của khoa mình
            const foreignRecords = targetRecords.filter(r => r.ma_khoa !== user.ma_khoa);
            if (foreignRecords.length > 0) {
                return NextResponse.json({ 
                    error: 'Bạn chỉ có quyền xóa các phiếu lỗi thuộc khoa phòng của mình!' 
                }, { status: 403 });
            }

            // 2. Kiểm tra đã gửi CNTT chưa: Nếu đã gửi CNTT thì KHÔNG được xóa
            const sentToITRecords = targetRecords.filter(r => 
                Boolean(r.itRequestId) || Boolean(r.departmentNote?.includes('[Đã gửi Yêu cầu IT]'))
            );
            if (sentToITRecords.length > 0) {
                return NextResponse.json({ 
                    error: 'Không thể xóa các phiếu đã gửi yêu cầu lên phòng CNTT!' 
                }, { status: 400 });
            }
        }

        const targetIds = targetRecords.map(r => r.id);
        let deletedTotal = 0;
        for (let i = 0; i < targetIds.length; i += chunkSize) {
            const chunk = targetIds.slice(i, i + chunkSize);
            const deleted = await prisma.xmlErrorRecord.deleteMany({
                where: { id: { in: chunk } }
            });
            deletedTotal += deleted.count;
        }

        return NextResponse.json({ success: true, count: deletedTotal });
    } catch (error: any) {
        console.error("Delete XML errors failed", error);
        return NextResponse.json({ error: error.message }, { status: 500 });
    }
}
