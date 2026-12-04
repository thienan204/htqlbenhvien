import { NextResponse } from 'next/server';
import { PrismaClient } from '@prisma/client';

const prisma = new PrismaClient();

export async function PUT(request: Request) {
    try {
        const { ids, isActive, bat_buoc_co_ma_may, tra_ket_qua_sau } = await request.json();
        
        if (!Array.isArray(ids)) {
            return NextResponse.json({ error: 'Invalid input, ids must be an array' }, { status: 400 });
        }

        const updateData: any = {};
        if (isActive !== undefined) updateData.isActive = Boolean(isActive);
        if (bat_buoc_co_ma_may !== undefined) updateData.bat_buoc_co_ma_may = Boolean(bat_buoc_co_ma_may);

        let updatedCount = 0;
        if (Object.keys(updateData).length > 0) {
            const result = await prisma.mau05Catalog.updateMany({
                where: { id: { in: ids } },
                data: updateData
            });
            updatedCount = result.count;
        }

        if (tra_ket_qua_sau !== undefined && ids.length > 0) {
            const flagVal = Boolean(tra_ket_qua_sau);
            const affected = await prisma.$executeRaw`
                UPDATE "Mau05Catalog"
                SET "tra_ket_qua_sau" = ${flagVal}, "updatedAt" = NOW()
                WHERE id = ANY(${ids})
            `;
            updatedCount = Math.max(updatedCount, Number(affected || 0));
        }

        return NextResponse.json({ success: true, count: updatedCount });
    } catch (error) {
        console.error('Error in bulk update:', error);
        return NextResponse.json({ error: 'Internal Server Error' }, { status: 500 });
    }
}
