import { NextRequest, NextResponse } from 'next/server';
import bcrypt from 'bcryptjs';
import * as jose from 'jose';
import crypto from 'crypto';
import prisma from '@/lib/prisma';
import { generateBlindIndex } from '@/lib/staffCrypto';
import { getIpAccessPolicy } from '@/lib/ip-access/policy-service';
import { resolveClientIpFromHeaders } from '@/lib/ip-access/ip-matcher';
import {
    maskEmailAddress,
    signOtpChallengeToken,
    verifyOtpChallengeToken,
} from '@/lib/ip-access/auth-helper';
import { sendBypassLoginAlertEmail, sendBypassOtpEmail } from '@/lib/ip-access/mailer';

const JWT_SECRET = process.env.JWT_SECRET || 'secret-key-change-me-in-prod';

async function issueAuthResponse(params: {
    user: {
        id: string;
        username: string;
        name: string | null;
        role: string;
        ma_khoa: string | null;
        staffId: string | null;
        staff?: { ho_ten: string; ma_khoa: string } | null;
    };
    userAgent: string;
    clientIp: string;
}) {
    const finalMaKhoa = params.user.staff?.ma_khoa || params.user.ma_khoa;
    const finalName = params.user.name || params.user.staff?.ho_ten || params.user.username;
    const isMobile = /Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini/i.test(params.userAgent);
    const expirationTime = isMobile ? '90d' : '24h';
    const cookieMaxAge = isMobile ? 60 * 60 * 24 * 90 : 60 * 60 * 24;

    const secret = new TextEncoder().encode(JWT_SECRET);
    const token = await new jose.SignJWT({
        id: params.user.id,
        username: params.user.username,
        role: params.user.role,
        ma_khoa: finalMaKhoa,
        staffId: params.user.staffId,
    })
        .setProtectedHeader({ alg: 'HS256' })
        .setIssuedAt()
        .setExpirationTime(expirationTime)
        .sign(secret);

    await prisma.ipBlockLog.create({
        data: {
            ipAddress: params.clientIp,
            path: '/api/ip-access/bypass-login',
            method: 'POST',
            eventType: 'BYPASS_LOGIN',
            username: params.user.username,
            userRole: params.user.role,
            userAgent: params.userAgent.slice(0, 400),
            detail: 'Đăng nhập ngoại lệ thành công từ IP ngoài Whitelist.',
        },
    });

    // Gửi Email cảnh báo bất đồng bộ (không chặn phản hồi người dùng)
    sendBypassLoginAlertEmail({
        ipAddress: params.clientIp,
        username: params.user.username,
        fullName: finalName,
        role: params.user.role,
        userAgent: params.userAgent,
    }).catch(() => {});

    const response = NextResponse.json({
        success: true,
        user: {
            name: finalName,
            role: params.user.role,
            ma_khoa: finalMaKhoa,
        },
    });

    const isHttps = process.env.NEXTAUTH_URL?.startsWith('https') || false;
    response.cookies.set({
        name: 'auth_token',
        value: token,
        httpOnly: true,
        secure: process.env.NODE_ENV === 'production' && isHttps,
        sameSite: 'lax',
        path: '/',
        maxAge: cookieMaxAge,
    });

    return response;
}

export async function POST(request: NextRequest) {
    try {
        const body = await request.json();
        const policy = await getIpAccessPolicy();
        const userAgent = request.headers.get('user-agent') || '';
        const clientIp = resolveClientIpFromHeaders(request.headers, {
            proxyMode: policy.proxyMode,
            customHeaderName: policy.customHeaderName,
            trustedProxies: policy.trustedProxies,
        });

        // Bước 2: Xác thực OTP Email (nếu requireEmailOtp = true)
        if (typeof body?.otpSessionToken === 'string' && typeof body?.otpCode === 'string') {
            const challenge = await verifyOtpChallengeToken(body.otpSessionToken);
            if (!challenge || challenge.ipAddress !== clientIp) {
                return NextResponse.json(
                    { error: 'Phiên OTP đã hết hạn hoặc không khớp địa chỉ IP. Vui lòng đăng nhập lại.' },
                    { status: 401 }
                );
            }

            const submittedHash = crypto.createHash('sha256').update(body.otpCode.trim()).digest('hex');
            if (submittedHash !== challenge.otpHash) {
                return NextResponse.json({ error: 'Mã OTP không chính xác.' }, { status: 401 });
            }

            const user = await prisma.user.findUnique({
                where: { id: challenge.userId },
                include: { staff: { select: { ho_ten: true, ma_khoa: true, email: true } } },
            });

            if (!user || !user.isActive) {
                return NextResponse.json({ error: 'Tài khoản không khả dụng.' }, { status: 403 });
            }

            return await issueAuthResponse({ user, userAgent, clientIp });
        }

        // Bước 1: Xác thực username + password
        const username = typeof body?.username === 'string' ? body.username.trim() : '';
        const password = typeof body?.password === 'string' ? body.password : '';

        if (!username || !password) {
            return NextResponse.json({ error: 'Vui lòng nhập đầy đủ tài khoản và mật khẩu.' }, { status: 400 });
        }

        const windowStart = new Date(Date.now() - 15 * 60 * 1000);
        const recentFails = await prisma.loginAttempt.count({
            where: {
                username: { equals: username, mode: 'insensitive' },
                success: false,
                createdAt: { gte: windowStart },
            },
        });

        if (recentFails >= 5) {
            return NextResponse.json(
                { error: 'Tài khoản tạm thời bị khóa 15 phút do nhập sai mật khẩu quá 5 lần.' },
                { status: 429 }
            );
        }

        const cccdHash = generateBlindIndex(username);
        const user = await prisma.user.findFirst({
            where: {
                OR: [
                    { username: { equals: username, mode: 'insensitive' } },
                    { userHIS: { equals: username, mode: 'insensitive' } },
                    { staff: { ma_nv: { equals: username, mode: 'insensitive' } } },
                    ...(cccdHash ? [{ staff: { cccd_hash: cccdHash } }] : []),
                ],
            },
            include: {
                staff: {
                    select: {
                        ho_ten: true,
                        ma_khoa: true,
                        email: true,
                    },
                },
            },
        });

        if (!user) {
            await prisma.loginAttempt.create({ data: { username, ipAddress: clientIp, success: false } });
            return NextResponse.json({ error: 'Tài khoản hoặc mật khẩu không đúng.' }, { status: 401 });
        }

        if (!user.isActive) {
            return NextResponse.json({ error: 'Tài khoản đã bị vô hiệu hóa.' }, { status: 403 });
        }

        const isValid = await bcrypt.compare(password, user.password);
        if (!isValid) {
            await prisma.loginAttempt.create({ data: { username, ipAddress: clientIp, success: false } });
            return NextResponse.json({ error: 'Tài khoản hoặc mật khẩu không đúng.' }, { status: 401 });
        }

        const userRoleUpper = (user.role || '').toUpperCase();
        const isBypassAllowed =
            userRoleUpper === 'ADMIN' ||
            policy.bypassRoles.includes(userRoleUpper) ||
            user.bypassIpRestriction;

        if (!isBypassAllowed) {
            await prisma.ipBlockLog.create({
                data: {
                    ipAddress: clientIp,
                    path: '/api/ip-access/bypass-login',
                    method: 'POST',
                    eventType: 'BYPASS_LOGIN_DENIED',
                    username: user.username,
                    userRole: user.role,
                    userAgent: userAgent.slice(0, 400),
                    detail: 'Tài khoản không thuộc Role ADMIN/CNTT hoặc danh sách loại trừ.',
                },
            });

            return NextResponse.json(
                {
                    error: `Tài khoản (Role: ${user.role}) không nằm trong diện ngoại lệ truy cập từ IP lạ. Vui lòng gửi yêu cầu duyệt IP ở tab bên cạnh.`,
                },
                { status: 403 }
            );
        }

        await prisma.loginAttempt.deleteMany({
            where: {
                username: { equals: username, mode: 'insensitive' },
                success: false,
            },
        });

        // Nếu cấu hình yêu cầu OTP qua Email
        if (policy.requireEmailOtp) {
            const targetEmail = (user.staff?.email || '').trim();
            if (!targetEmail) {
                return NextResponse.json(
                    { error: 'Hệ thống đang bật xác thực OTP Email nhưng hồ sơ Staff của tài khoản này chưa có Email.' },
                    { status: 400 }
                );
            }

            const otpCode = String(crypto.randomInt(100000, 999999));
            const otpHash = crypto.createHash('sha256').update(otpCode).digest('hex');

            const sendRes = await sendBypassOtpEmail({
                toEmail: targetEmail,
                username: user.username,
                ipAddress: clientIp,
                otpCode,
            });

            if (!sendRes.sent) {
                return NextResponse.json(
                    { error: `Không thể gửi mã OTP tới Email: ${sendRes.error || 'Lỗi SMTP'}` },
                    { status: 500 }
                );
            }

            const otpSessionToken = await signOtpChallengeToken({
                userId: user.id,
                otpHash,
                ipAddress: clientIp,
            });

            await prisma.ipBlockLog.create({
                data: {
                    ipAddress: clientIp,
                    path: '/api/ip-access/bypass-login',
                    method: 'POST',
                    eventType: 'OTP_SENT',
                    username: user.username,
                    userRole: user.role,
                    detail: `Đã gửi mã OTP tới ${maskEmailAddress(targetEmail)}`,
                },
            });

            return NextResponse.json({
                requireOtp: true,
                otpSessionToken,
                maskedEmail: maskEmailAddress(targetEmail),
            });
        }

        return await issueAuthResponse({ user, userAgent, clientIp });
    } catch (error) {
        console.error('[IpAccess] Lỗi đăng nhập ngoại lệ:', error);
        return NextResponse.json({ error: 'Lỗi máy chủ khi đăng nhập ngoại lệ.' }, { status: 500 });
    }
}

