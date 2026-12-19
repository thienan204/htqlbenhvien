import crypto from 'crypto';
import * as jose from 'jose';
import { getCurrentUser, UserPayload } from '@/actions/auth';
import { getIpAccessPolicy } from './policy-service';

const JWT_SECRET = process.env.JWT_SECRET || 'secret-key-change-me-in-prod';

export function hashApprovalToken(rawToken: string): string {
    return crypto.createHash('sha256').update(rawToken).digest('hex');
}

export function generateRandomToken(bytes = 32): string {
    return crypto.randomBytes(bytes).toString('hex');
}

export function maskEmailAddress(email: string): string {
    const [local, domain] = email.split('@');
    if (!local || !domain) return '***';
    const visible = local.length <= 2 ? local[0] : local.slice(0, 2);
    return `${visible}***@${domain}`;
}

export async function signOtpChallengeToken(payload: {
    userId: string;
    otpHash: string;
    ipAddress: string;
}): Promise<string> {
    const secret = new TextEncoder().encode(JWT_SECRET);
    return await new jose.SignJWT({
        purpose: 'ip_bypass_otp',
        userId: payload.userId,
        otpHash: payload.otpHash,
        ipAddress: payload.ipAddress,
    })
        .setProtectedHeader({ alg: 'HS256' })
        .setIssuedAt()
        .setExpirationTime('5m')
        .sign(secret);
}

export async function verifyOtpChallengeToken(token: string): Promise<{
    userId: string;
    otpHash: string;
    ipAddress: string;
} | null> {
    try {
        const secret = new TextEncoder().encode(JWT_SECRET);
        const { payload } = await jose.jwtVerify(token, secret);
        if (payload.purpose !== 'ip_bypass_otp') return null;
        if (typeof payload.userId !== 'string' || typeof payload.otpHash !== 'string' || typeof payload.ipAddress !== 'string') {
            return null;
        }
        return {
            userId: payload.userId,
            otpHash: payload.otpHash,
            ipAddress: payload.ipAddress,
        };
    } catch {
        return null;
    }
}

/**
 * Kiểm tra người dùng hiện tại có thuộc Role được quyền quản trị / phê duyệt IP hay không (mặc định ADMIN, CNTT).
 */
export async function requireIpApproverUser(): Promise<{
    authorized: boolean;
    user: UserPayload | null;
}> {
    const user = await getCurrentUser();
    if (!user) {
        return { authorized: false, user: null };
    }
    const policy = await getIpAccessPolicy();
    const approverRoles = policy.approverRoles.length > 0 ? policy.approverRoles : ['ADMIN', 'CNTT'];
    const userRole = (user.role || '').toUpperCase();

    if (userRole === 'ADMIN' || approverRoles.includes(userRole)) {
        return { authorized: true, user };
    }

    return { authorized: false, user };
}

