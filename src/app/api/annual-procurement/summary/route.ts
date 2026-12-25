import { NextResponse } from 'next/server';
import ExcelJS from 'exceljs';
import prisma from '@/lib/prisma';
import { getProcurementUserContext, isDomainAdmin } from '@/lib/annual-procurement/auth-helper';
import { getDomainMetadata } from '@/lib/annual-procurement/domain-config';
import { normalizeItemNameKey } from '@/lib/annual-procurement/normalize';
import type { ProcurementRequestStatus, SummaryByItemDTO } from '@/lib/annual-procurement/types';

export const dynamic = 'force-dynamic';

export async function GET(req: Request) {
    try {
        const ctx = await getProcurementUserContext();
        if (!ctx.authenticated) {
            return NextResponse.json({ error: 'Chưa đăng nhập' }, { status: 401 });
        }

        const { searchParams } = new URL(req.url);
        const campaignId = searchParams.get('campaignId');
        const includeDraft = searchParams.get('includeDraft') === 'true';
        const exportType = searchParams.get('export'); // 'excel' | null

        if (!campaignId) {
            return NextResponse.json({ error: 'Thiếu campaignId' }, { status: 400 });
        }

        const campaign = await prisma.annualProcurementCampaign.findUnique({ where: { id: campaignId } });
        if (!campaign) {
            return NextResponse.json({ error: 'Không tìm thấy đợt dự trù' }, { status: 404 });
        }

        const domain = getDomainMetadata(campaign.asset_domain).domain;
        if (!isDomainAdmin(ctx, domain)) {
            return NextResponse.json({ error: 'Không có quyền xem tổng hợp toàn viện' }, { status: 403 });
        }

        const allowedStatuses: ProcurementRequestStatus[] = includeDraft
            ? ['DRAFT', 'SUBMITTED', 'RECEIVED', 'RETURNED', 'APPROVED']
            : ['SUBMITTED', 'RECEIVED', 'APPROVED'];

        const [requests, mappings] = await Promise.all([
            prisma.annualProcurementRequest.findMany({
                where: { campaignId, status: { in: allowedStatuses } },
                include: { items: { orderBy: { rowOrder: 'asc' } } },
                orderBy: { ten_khoa: 'asc' },
            }),
            prisma.annualProcurementNameMapping.findMany({
                where: { asset_domain: domain },
            }),
        ]);

        const mappingMap = new Map(mappings.map((m) => [m.rawNameNorm, m]));

        const summaryMap = new Map<
            string,
            {
                key: string;
                displayName: string;
                isStandardized: boolean;
                catalogId: string | null;
                unit: string;
                totalRequestedQty: number;
                totalApprovedQty: number;
                deptCodes: Set<string>;
                rawNameCounts: Map<string, { depts: Set<string>; qty: number }>;
                departmentsBreakdown: SummaryByItemDTO['departmentsBreakdown'];
            }
        >();

        for (const reqDoc of requests) {
            for (const it of reqDoc.items) {
                const rawName = it.itemName.trim();
                const normKey = normalizeItemNameKey(rawName);
                const mappedRule = mappingMap.get(normKey);
                const resolvedStandard = it.standardName?.trim() || mappedRule?.standardName?.trim() || null;
                const displayName = resolvedStandard || rawName;
                const isStandardized = !!resolvedStandard;
                const resolvedUnit = (mappedRule?.standardUnit || it.unit || 'Cái').trim();
                const groupKey = `${normalizeItemNameKey(displayName)}__${normalizeItemNameKey(resolvedUnit)}`;

                const cur = summaryMap.get(groupKey) || {
                    key: groupKey,
                    displayName,
                    isStandardized,
                    catalogId: it.catalogId || mappedRule?.catalogId || null,
                    unit: resolvedUnit,
                    totalRequestedQty: 0,
                    totalApprovedQty: 0,
                    deptCodes: new Set<string>(),
                    rawNameCounts: new Map<string, { depts: Set<string>; qty: number }>(),
                    departmentsBreakdown: [] as SummaryByItemDTO['departmentsBreakdown'],
                };

                const approved = it.approvedQty ?? it.requestedQty;
                cur.totalRequestedQty += it.requestedQty;
                cur.totalApprovedQty += approved;
                cur.deptCodes.add(reqDoc.ma_khoa);

                const rawEntry = cur.rawNameCounts.get(rawName) || { depts: new Set<string>(), qty: 0 };
                rawEntry.depts.add(reqDoc.ma_khoa);
                rawEntry.qty += it.requestedQty;
                cur.rawNameCounts.set(rawName, rawEntry);

                cur.departmentsBreakdown.push({
                    ma_khoa: reqDoc.ma_khoa,
                    ten_khoa: reqDoc.ten_khoa,
                    rawName,
                    requestedQty: it.requestedQty,
                    approvedQty: it.approvedQty,
                    purpose: it.purpose,
                    reason: it.reason,
                    status: reqDoc.status as ProcurementRequestStatus,
                });

                summaryMap.set(groupKey, cur);
            }
        }

        const itemsSummary: SummaryByItemDTO[] = Array.from(summaryMap.values())
            .map((g) => ({
                key: g.key,
                displayName: g.displayName,
                isStandardized: g.isStandardized,
                catalogId: g.catalogId,
                unit: g.unit,
                totalRequestedQty: g.totalRequestedQty,
                totalApprovedQty: g.totalApprovedQty,
                departmentCount: g.deptCodes.size,
                rawNames: Array.from(g.rawNameCounts.entries()).map(([rawName, info]) => ({
                    rawName,
                    departmentCount: info.depts.size,
                    qty: info.qty,
                })),
                departmentsBreakdown: g.departmentsBreakdown,
            }))
            .sort((a, b) => b.totalApprovedQty - a.totalApprovedQty || a.displayName.localeCompare(b.displayName));

        if (exportType === 'excel') {
            const workbook = new ExcelJS.Workbook();
            workbook.creator = 'HTQL Bệnh viện Đa khoa tỉnh Lạng Sơn';
            workbook.created = new Date();

            // Sheet 1: Tổng hợp theo Mặt hàng toàn viện
            const wsSummary = workbook.addWorksheet('Tong hop theo mat hang');
            wsSummary.mergeCells('A1:G1');
            wsSummary.getCell('A1').value = campaign.hospitalName.toUpperCase();
            wsSummary.getCell('A1').font = { name: 'Times New Roman', size: 12, bold: true };

            wsSummary.mergeCells('A2:G2');
            wsSummary.getCell('A2').value = `BẢNG TỔNG HỢP ${(campaign.reportTitle || campaign.title).toUpperCase()}`;
            wsSummary.getCell('A2').font = { name: 'Times New Roman', size: 14, bold: true };
            wsSummary.getCell('A2').alignment = { horizontal: 'center' };

            wsSummary.addRow([]);
            const headerRow = wsSummary.addRow([
                'STT',
                'Tên hàng chuẩn hóa',
                'ĐVT',
                'SL Khoa đề xuất',
                'SL Thẩm định duyệt',
                'Số Khoa dự trù',
                'Tên gốc các Khoa đã ghi & Phân bổ',
            ]);
            headerRow.eachCell((cell) => {
                cell.font = { name: 'Times New Roman', size: 11, bold: true };
                cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFE2E8F0' } };
                cell.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true };
                cell.border = {
                    top: { style: 'thin' },
                    left: { style: 'thin' },
                    bottom: { style: 'thin' },
                    right: { style: 'thin' },
                };
            });

            itemsSummary.forEach((row, idx) => {
                const detailStr = row.departmentsBreakdown
                    .map((d) => `${d.ten_khoa}: ${d.approvedQty ?? d.requestedQty} (${d.rawName})`)
                    .join('; ');
                const r = wsSummary.addRow([
                    idx + 1,
                    row.displayName,
                    row.unit,
                    row.totalRequestedQty,
                    row.totalApprovedQty,
                    row.departmentCount,
                    detailStr,
                ]);
                r.eachCell((cell, colNum) => {
                    cell.font = { name: 'Times New Roman', size: 11 };
                    cell.alignment = {
                        horizontal: colNum === 1 || colNum === 3 || colNum === 4 || colNum === 5 || colNum === 6 ? 'center' : 'left',
                        vertical: 'top',
                        wrapText: true,
                    };
                    cell.border = {
                        top: { style: 'thin' },
                        left: { style: 'thin' },
                        bottom: { style: 'thin' },
                        right: { style: 'thin' },
                    };
                });
            });

            wsSummary.columns = [
                { width: 7 },
                { width: 34 },
                { width: 10 },
                { width: 16 },
                { width: 18 },
                { width: 14 },
                { width: 55 },
            ];

            // Sheet 2: Chi tiết theo từng Khoa
            const wsDetail = workbook.addWorksheet('Chi tiet theo Khoa');
            wsDetail.mergeCells('A1:J1');
            wsDetail.getCell('A1').value = `CHI TIẾT DỰ TRÙ THEO TỪNG KHOA / PHÒNG - NĂM ${campaign.year}`;
            wsDetail.getCell('A1').font = { name: 'Times New Roman', size: 13, bold: true };
            wsDetail.getCell('A1').alignment = { horizontal: 'center' };
            wsDetail.addRow([]);

            const detailHeader = wsDetail.addRow([
                'STT',
                'Khoa / Phòng',
                'Tên gốc Khoa ghi',
                'Tên chuẩn thống nhất',
                'ĐVT',
                'SL Đề xuất',
                'SL Duyệt',
                'Mục đích sử dụng',
                'Lý do dự trù',
                'Ghi chú',
            ]);
            detailHeader.eachCell((cell) => {
                cell.font = { name: 'Times New Roman', size: 11, bold: true };
                cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFE2E8F0' } };
                cell.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true };
                cell.border = {
                    top: { style: 'thin' },
                    left: { style: 'thin' },
                    bottom: { style: 'thin' },
                    right: { style: 'thin' },
                };
            });

            let detailStt = 0;
            for (const reqDoc of requests) {
                for (const it of reqDoc.items) {
                    detailStt += 1;
                    const mappedRule = mappingMap.get(normalizeItemNameKey(it.itemName));
                    const stdName = it.standardName || mappedRule?.standardName || it.itemName;
                    const r = wsDetail.addRow([
                        detailStt,
                        reqDoc.ten_khoa,
                        it.itemName,
                        stdName,
                        it.unit,
                        it.requestedQty,
                        it.approvedQty ?? it.requestedQty,
                        it.purpose || '',
                        it.reason || '',
                        it.reviewNote || it.note || '',
                    ]);
                    r.eachCell((cell, colNum) => {
                        cell.font = { name: 'Times New Roman', size: 11 };
                        cell.alignment = {
                            horizontal: colNum === 1 || colNum === 5 || colNum === 6 || colNum === 7 ? 'center' : 'left',
                            vertical: 'top',
                            wrapText: true,
                        };
                        cell.border = {
                            top: { style: 'thin' },
                            left: { style: 'thin' },
                            bottom: { style: 'thin' },
                            right: { style: 'thin' },
                        };
                    });
                }
            }

            wsDetail.columns = [
                { width: 6 },
                { width: 26 },
                { width: 28 },
                { width: 28 },
                { width: 10 },
                { width: 12 },
                { width: 12 },
                { width: 22 },
                { width: 24 },
                { width: 22 },
            ];

            const buffer = await workbook.xlsx.writeBuffer();
            return new NextResponse(buffer, {
                status: 200,
                headers: {
                    'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
                    'Content-Disposition': `attachment; filename="Tong_hop_du_tru_${domain}_${campaign.year}.xlsx"`,
                },
            });
        }

        const totalRequestedAll = itemsSummary.reduce((acc, r) => acc + r.totalRequestedQty, 0);
        const totalApprovedAll = itemsSummary.reduce((acc, r) => acc + r.totalApprovedQty, 0);
        const unstandardizedCount = itemsSummary.filter((r) => !r.isStandardized).length;

        return NextResponse.json({
            campaign,
            stats: {
                submittedDepartmentsCount: requests.length,
                distinctItemsCount: itemsSummary.length,
                totalRequestedAll,
                totalApprovedAll,
                unstandardizedCount,
            },
            itemsSummary,
            departments: requests.map((r) => ({
                ma_khoa: r.ma_khoa,
                ten_khoa: r.ten_khoa,
                status: r.status,
                itemCount: r.items.length,
            })),
        });
    } catch (error) {
        console.error('GET procurement summary error:', error);
        return NextResponse.json({ error: 'Lỗi tổng hợp dự trù toàn viện' }, { status: 500 });
    }
}

