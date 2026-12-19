import { NextRequest, NextResponse } from 'next/server';
import bcrypt from 'bcryptjs';
import prisma from '@/lib/prisma';
import { generateBlindIndex } from '@/lib/staffCrypto';
import { getIpAccessPolicy } from '@/lib/ip-access/policy-service';
import { matchIpAgainstList, resolveClientIpFromHeaders } from '@/lib/ip-access/ip-matcher';
import { generateRandomToken, hashApprovalToken } from '@/lib/ip-access/auth-helper';
import { sendIpApprovalRequestEmail } from '@/lib/ip-access/mailer';

export async function POST(request: NextRequest) {
    try {
        const body = await request.json();
        const policy = await getIpAccessPolicy();
        const clientIp = resolveClientIpFromHeaders(request.headers, {
            proxyMode: policy.proxyMode,
            customHeaderName: policy.customHeaderName,
            trustedProxies: policy.trustedProxies,
        });

        if (matchIpAgainstList(clientIp, [...policy.allowedIps, ...policy.envBypassIps])) {
            return NextResponse.json(
                { error: 'Địa chỉ IP hiện tại của bạn đã được cấp phép truy cập sẵn.' },
                { status: 400 }
            );
        }

        // Chống spam: Mỗi IP chỉ được gửi 1 yêu cầu PENDING trong vòng 15 phút
        const fifteenMinutesAgo = new Date(Date.now() - 15 * 60 * 1000);
        const existingPending = await prisma.ipAccessRequest.findFirst({
            where: {
                ipAddress: clientIp,
                status: 'PENDING',
                createdAt: { gte: fifteenMinutesAgo },
            },
            orderBy: { createdAt: 'desc' },
        });

        if (existingPending) {
            return NextResponse.json(
                { error: 'IP này vừa gửi yêu cầu xin duyệt trong 15 phút gần đây. Vui lòng chờ ADMIN/CNTT phê duyệt.' },
                { status: 429 }
            );
        }

        let finalRequesterName = typeof body?.requesterName === 'string' ? body.requesterName.trim() : '';
        let finalUsername = typeof body?.username === 'string' ? body.username.trim() : '';
        const reason = typeof body?.reason === 'string' ? body.reason.trim() : '';
        let finalReason = reason;

        if (policy.requestAuthMode === 'REQUIRE_ACCOUNT_AND_EMAIL') {
            const password = typeof body?.password === 'string' ? body.password : '';
            const submittedEmail = typeof body?.email === 'string' ? body.email.trim() : '';

            if (!finalUsername || !password || !submittedEmail || !reason) {
                return NextResponse.json(
                    { error: 'Vui lòng nhập đầy đủ Tên đăng nhập, Mật khẩu, Email nhân sự và Lý do truy cập.' },
                    { status: 400 }
                );
            }

            // Bảo vệ chống dò mật khẩu / email (tối đa 5 lần sai trong 15 phút)
            const recentFails = await prisma.loginAttempt.count({
                where: {
                    OR: [
                        { username: { equals: finalUsername, mode: 'insensitive' } },
                        { ipAddress: clientIp },
                    ],
                    success: false,
                    createdAt: { gte: fifteenMinutesAgo },
                },
            });

            if (recentFails >= 5) {
                return NextResponse.json(
                    { error: 'Bạn đã nhập sai thông tin quá 5 lần. Vui lòng thử lại sau 15 phút.' },
                    { status: 429 }
                );
            }

            const cccdHash = generateBlindIndex(finalUsername);
            const user = await prisma.user.findFirst({
                where: {
                    OR: [
                        { username: { equals: finalUsername, mode: 'insensitive' } },
                        { userHIS: { equals: finalUsername, mode: 'insensitive' } },
                        { staff: { ma_nv: { equals: finalUsername, mode: 'insensitive' } } },
                        ...(cccdHash ? [{ staff: { cccd_hash: cccdHash } }] : []),
                    ],
                },
                include: {
                    staff: {
                        select: {
                            ho_ten: true,
                            email: true,
                        },
                    },
                },
            });

            if (!user) {
                await prisma.loginAttempt.create({
                    data: { username: finalUsername, ipAddress: clientIp, success: false },
                });
                return NextResponse.json(
                    { error: 'Tài khoản hoặc mật khẩu không đúng.' },
                    { status: 401 }
                );
            }

            if (!user.isActive) {
                return NextResponse.json(
                    { error: 'Tài khoản đã bị vô hiệu hóa. Vui lòng liên hệ quản trị viên.' },
                    { status: 403 }
                );
            }

            const isPasswordValid = await bcrypt.compare(password, user.password);
            if (!isPasswordValid) {
                await prisma.loginAttempt.create({
                    data: { username: finalUsername, ipAddress: clientIp, success: false },
                });
                return NextResponse.json(
                    { error: 'Tài khoản hoặc mật khẩu không đúng.' },
                    { status: 401 }
                );
            }

            const staffEmail = (user.staff?.email || '').trim();
            if (!staffEmail) {
                return NextResponse.json(
                    { error: 'Tài khoản chưa có Email trong hồ sơ Nhân sự (Staff). Vui lòng liên hệ ADMIN/CNTT cập nhật Email trước.' },
                    { status: 400 }
                );
            }

            if (submittedEmail.toLowerCase() !== staffEmail.toLowerCase()) {
                await prisma.loginAttempt.create({
                    data: { username: finalUsername, ipAddress: clientIp, success: false },
                });
                return NextResponse.json(
                    { error: 'Email nhập vào không khớp với Email đã lưu trong hồ sơ Nhân sự (Staff).' },
                    { status: 401 }
                );
            }

            // Xác thực cả 3 thông tin thành công -> xóa bộ đếm sai
            await prisma.loginAttempt.deleteMany({
                where: {
                    username: { equals: finalUsername, mode: 'insensitive' },
                    success: false,
                },
            });

            finalRequesterName = user.staff?.ho_ten || user.name || user.username;
            finalUsername = user.username;
            finalReason = `${reason} [Đã xác thực TK + Mật khẩu + Email Staff: ${staffEmail}]`;
        } else {
            if (!finalRequesterName || !reason) {
                return NextResponse.json(
                    { error: 'Vui lòng nhập đầy đủ Họ tên người yêu cầu và Lý do truy cập.' },
                    { status: 400 }
                );
            }
        }

        const rawToken = generateRandomToken(32);
        const tokenHash = hashApprovalToken(rawToken);
        const tokenExpiresAt = new Date(Date.now() + 2 * 60 * 60 * 1000);
        const userAgent = request.headers.get('user-agent') || '';

        const created = await prisma.ipAccessRequest.create({
            data: {
                ipAddress: clientIp,
                requesterName: finalRequesterName.slice(0, 120),
                username: finalUsername ? finalUsername.slice(0, 80) : null,
                reason: finalReason.slice(0, 500),
                userAgent: userAgent.slice(0, 400),
                approvalTokenHash: tokenHash,
                tokenExpiresAt,
                status: 'PENDING',
            },
        });

        const bp = request.nextUrl.basePath || '';
        const origin = (process.env.NEXTAUTH_URL || request.nextUrl.origin).replace(/\/+$/, '');
        const baseUrl = bp && !origin.endsWith(bp) ? `${origin}${bp}` : origin;
        const emailResult = await sendIpApprovalRequestEmail({
            baseUrl,
            requestId: created.id,
            ipAddress: clientIp,
            requesterName: created.requesterName,
            username: created.username,
            reason: created.reason,
            userAgent: created.userAgent,
            rawToken,
            tempHours: policy.tempDurationHours,
        });

        await prisma.ipBlockLog.create({
            data: {
                ipAddress: clientIp,
                path: '/api/ip-access/request',
                method: 'POST',
                eventType: 'APPROVAL_REQUEST',
                username: created.username,
                userAgent: userAgent.slice(0, 400),
                detail: emailResult.sent
                    ? `Đã gửi Email duyệt tới ${emailResult.recipients.length} người nhận.`
                    : `Lưu yêu cầu DB nhưng gửi Email thất bại: ${emailResult.error || 'Unknown'}`,
            },
        });

        return NextResponse.json({
            success: true,
            requestId: created.id,
            ipAddress: clientIp,
            emailSent: emailResult.sent,
            recipientCount: emailResult.recipients.length,
            message: emailResult.sent
                ? 'Đã xác thực thông tin và gửi yêu cầu phê duyệt tới Email của ADMIN/CNTT. Khi được duyệt bạn có thể tải lại trang.'
                : `Đã xác thực thông tin và ghi nhận yêu cầu trên hệ thống quản trị nhưng chưa gửi được Email (${emailResult.error || 'chưa cấu hình SMTP'}). Vui lòng liên hệ CNTT duyệt trực tiếp trên trang quản trị.`,
        });
    } catch (error) {
        console.error('[IpAccess] Lỗi tạo yêu cầu duyệt IP:', error);
        return NextResponse.json({ error: 'Lỗi máy chủ khi gửi yêu cầu duyệt IP.' }, { status: 500 });
    }
}
