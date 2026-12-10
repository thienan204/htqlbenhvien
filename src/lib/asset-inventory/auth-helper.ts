import { getCurrentUser, UserPayload } from '@/actions/auth';
import prisma from '@/lib/prisma';

export interface InventoryUserContext {
    user: UserPayload | null;
    isAdmin: boolean;
    ma_khoa: string | null;
    ten_khoa: string | null;
}

export async function getInventoryUserContext(): Promise<InventoryUserContext> {
    const user = await getCurrentUser();
    if (!user) {
        return { user: null, isAdmin: false, ma_khoa: null, ten_khoa: null };
    }

    const perms = Array.isArray(user.permissions) ? user.permissions : [];
    const isAdmin =
        user.role === 'ADMIN' ||
        user.isDirector === true ||
        perms.includes('*') ||
        perms.includes('/asset-inventory:admin');

    let ten_khoa = user.ten_khoa || null;
    if (!ten_khoa && user.ma_khoa) {
        const dept = await prisma.department.findUnique({
            where: { ma_khoa: user.ma_khoa },
            select: { ten_khoa: true },
        });
        ten_khoa = dept?.ten_khoa || null;
    }

    return {
        user,
        isAdmin,
        ma_khoa: user.ma_khoa || null,
        ten_khoa,
    };
}

export function canAccessDepartment(ctx: InventoryUserContext, targetMaKhoa: string): boolean {
    if (!ctx.user) return false;
    if (ctx.isAdmin) return true;
    return !!ctx.ma_khoa && ctx.ma_khoa === targetMaKhoa;
}

