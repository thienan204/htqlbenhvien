import { NextResponse } from 'next/server';
import { getCurrentUser, getCurrentUserFromRequest, type UserPayload } from '@/actions/auth';
import prisma from '@/lib/prisma';

export interface EquipmentAuthContext {
    user: UserPayload | null;
    isAuthenticated: boolean;
    isAdmin: boolean;
    isEquipmentManager: boolean;
    ma_khoa: string | null;
    ten_khoa: string | null;
    userDisplay: string;
}

const MANAGER_DEPT_KEYWORDS = [
    'VT-TBYT',
    'VATTU',
    'THIET BI Y TE',
    'CNTT',
    'CONG NGHE THONG TIN',
    'HCQT',
    'HANH CHINH QUAN TRI',
];

function normalizeUpper(val?: string | null): string {
    if (!val) return '';
    return val
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .replace(/đ/g, 'd')
        .replace(/Đ/g, 'D')
        .toUpperCase()
        .trim();
}

function hasEquipmentAdminPermission(user: UserPayload): boolean {
    if (user.role === 'ADMIN' || user.isDirector === true) return true;

    const perms = user.permissions;
    if (Array.isArray(perms)) {
        if (perms.includes('*')) return true;
        if (
            perms.includes('/equipment-management:admin') ||
            perms.includes('/equipment-management/warehouses') ||
            perms.includes('/equipment-management/import-vouchers') ||
            perms.includes('/equipment-management/export-vouchers')
        ) {
            return true;
        }
    } else if (perms && typeof perms === 'object') {
        const rec = perms as Record<string, { EDIT?: boolean; DELETE?: boolean } | undefined>;
        if (rec['/equipment-management']?.EDIT || rec['/equipment-management']?.DELETE) {
            return true;
        }
    }

    return false;
}

export async function getEquipmentAuthContext(req?: Request): Promise<EquipmentAuthContext> {
    const user = req ? await getCurrentUserFromRequest(req) : await getCurrentUser();
    if (!user) {
        return {
            user: null,
            isAuthenticated: false,
            isAdmin: false,
            isEquipmentManager: false,
            ma_khoa: null,
            ten_khoa: null,
            userDisplay: 'Anonymous',
        };
    }

    const isGuest = user.role?.trim() === 'GUEST';
    const isAdmin = user.role === 'ADMIN' || user.isDirector === true;

    let tenKhoa = user.ten_khoa || null;
    if (!tenKhoa && user.ma_khoa) {
        const dept = await prisma.department.findUnique({
            where: { ma_khoa: user.ma_khoa },
            select: { ten_khoa: true },
        });
        tenKhoa = dept?.ten_khoa || null;
    }

    const deptSignal = `${normalizeUpper(user.ma_khoa)} ${normalizeUpper(tenKhoa)}`;
    const belongsToManagerDept =
        Boolean(deptSignal.trim()) &&
        MANAGER_DEPT_KEYWORDS.some((kw) => deptSignal.includes(kw));

    const isEquipmentManager =
        !isGuest && (isAdmin || hasEquipmentAdminPermission(user) || belongsToManagerDept);

    return {
        user,
        isAuthenticated: true,
        isAdmin,
        isEquipmentManager,
        ma_khoa: user.ma_khoa || null,
        ten_khoa: tenKhoa,
        userDisplay: user.name || user.username,
    };
}

export function requireAuthResponse(ctx: EquipmentAuthContext): NextResponse | null {
    if (!ctx.isAuthenticated || !ctx.user) {
        return NextResponse.json(
            { error: 'Vui lòng đăng nhập để sử dụng chức năng Quản lý thiết bị.' },
            { status: 401 }
        );
    }
    return null;
}

export function requireManagerResponse(ctx: EquipmentAuthContext): NextResponse | null {
    const authErr = requireAuthResponse(ctx);
    if (authErr) return authErr;

    if (!ctx.isEquipmentManager) {
        return NextResponse.json(
            {
                error: 'Chỉ Admin hoặc cán bộ phòng quản lý thiết bị (VT-TBYT, CNTT, HCQT) mới có quyền thực hiện thao tác này.',
            },
            { status: 403 }
        );
    }
    return null;
}

export function canReadDepartmentWarehouse(
    ctx: EquipmentAuthContext,
    targetMaKhoa?: string | null
): boolean {
    if (!ctx.isAuthenticated || !ctx.user) return false;
    if (ctx.isEquipmentManager) return true;
    return Boolean(ctx.ma_khoa && targetMaKhoa && ctx.ma_khoa === targetMaKhoa);
}

