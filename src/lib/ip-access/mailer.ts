import nodemailer from 'nodemailer';
import prisma from '@/lib/prisma';
import { getIpAccessPolicy } from './policy-service';

export interface SmtpStatus {
    configured: boolean;
    host: string;
    port: number;
    user: string;
    from: string;
    secure: boolean;
}

export function getSmtpStatus(): SmtpStatus {
    const host = process.env.SMTP_HOST || '';
    const port = Number(process.env.SMTP_PORT || '587');
    const user = process.env.SMTP_USER || '';
    const pass = process.env.SMTP_PASS || '';
    const from = process.env.SMTP_FROM || user || 'no-reply@hospital.local';
    const secure = process.env.SMTP_SECURE === 'true' || port === 465;

    return {
        configured: Boolean(host && user && pass),
        host,
        port: Number.isFinite(port) ? port : 587,
        user,
        from,
        secure,
    };
}

function createTransporter() {
    const status = getSmtpStatus();
    if (!status.configured) {
        return null;
    }
    return nodemailer.createTransport({
        host: status.host,
        port: status.port,
        secure: status.secure,
        auth: {
            user: status.user,
            pass: process.env.SMTP_PASS || '',
        },
    });
}

function isValidEmail(email: string): boolean {
    return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim());
}

function escapeHtml(text: string): string {
    return text
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#039;');
}

/**
 * Thu thập danh sách Email người phê duyệt từ Staff.email của các User thuộc Role phê duyệt + fallbackEmails.
 */
export async function getApproverRecipients(): Promise<{
    emails: string[];
    approvers: { username: string; name: string; role: string; email: string }[];
}> {
    const policy = await getIpAccessPolicy();
    const approverRoles = policy.approverRoles.length > 0 ? policy.approverRoles : ['ADMIN', 'CNTT'];

    const users = await prisma.user.findMany({
        where: {
            isActive: true,
            role: { in: approverRoles },
        },
        select: {
            username: true,
            name: true,
            role: true,
            staff: {
                select: {
                    ho_ten: true,
                    email: true,
                },
            },
        },
    });

    const emailSet = new Set<string>();
    const approvers: { username: string; name: string; role: string; email: string }[] = [];

    for (const u of users) {
        const staffEmail = (u.staff?.email || '').trim();
        if (staffEmail && isValidEmail(staffEmail)) {
            emailSet.add(staffEmail.toLowerCase());
            approvers.push({
                username: u.username,
                name: u.name || u.staff?.ho_ten || u.username,
                role: u.role,
                email: staffEmail,
            });
        }
    }

    // Ưu tiên tuyệt đối Staff.email; chỉ dùng Email dự phòng khi chưa có Staff.email nào hợp lệ
    if (emailSet.size === 0) {
        for (const fb of policy.fallbackEmails) {
            if (isValidEmail(fb)) {
                emailSet.add(fb.trim().toLowerCase());
            }
        }

        const envAlertEmail = (process.env.ADMIN_ALERT_EMAIL || '').trim();
        if (envAlertEmail) {
            for (const item of envAlertEmail.split(',').map((s) => s.trim())) {
                if (isValidEmail(item)) {
                    emailSet.add(item.toLowerCase());
                }
            }
        }
    }

    return {
        emails: Array.from(emailSet),
        approvers,
    };
}

export async function sendIpApprovalRequestEmail(params: {
    baseUrl: string;
    requestId: string;
    ipAddress: string;
    requesterName: string;
    username?: string | null;
    reason: string;
    userAgent?: string | null;
    rawToken: string;
    tempHours: number;
}): Promise<{ sent: boolean; recipients: string[]; error?: string }> {
    const transporter = createTransporter();
    const { emails } = await getApproverRecipients();

    if (emails.length === 0) {
        return {
            sent: false,
            recipients: [],
            error: 'Chưa có địa chỉ Email nào trong hồ sơ Staff của Role ADMIN/CNTT hoặc Email dự phòng.',
        };
    }

    if (!transporter) {
        return {
            sent: false,
            recipients: emails,
            error: 'Máy chủ chưa cấu hình thông số SMTP (SMTP_HOST, SMTP_USER, SMTP_PASS) trong biến môi trường.',
        };
    }

    const status = getSmtpStatus();
    const cleanBase = params.baseUrl.replace(/\/+$/, '');
    const approveTempUrl = `${cleanBase}/api/ip-access/approve?token=${encodeURIComponent(params.rawToken)}&action=approve_temp`;
    const approvePermUrl = `${cleanBase}/api/ip-access/approve?token=${encodeURIComponent(params.rawToken)}&action=approve_perm`;
    const rejectUrl = `${cleanBase}/api/ip-access/approve?token=${encodeURIComponent(params.rawToken)}&action=reject`;
    const adminPageUrl = `${cleanBase}/admin/ip-access`;

    const html = `
    <div style="font-family: Arial, sans-serif; max-width: 640px; margin: 0 auto; border: 1px solid #e2e8f0; border-radius: 8px; overflow: hidden;">
        <div style="background: #0f172a; color: #ffffff; padding: 16px 24px;">
            <h2 style="margin: 0; font-size: 18px;">Yêu cầu phê duyệt truy cập từ IP lạ</h2>
            <p style="margin: 4px 0 0; font-size: 13px; color: #cbd5e1;">Hệ thống Quản lý Bệnh viện - Bảo mật hạ tầng</p>
        </div>
        <div style="padding: 20px 24px; color: #1e293b; line-height: 1.6;">
            <p>Có một yêu cầu xin phép truy cập hệ thống từ địa chỉ IP ngoài danh sách IP tĩnh được cấp phép:</p>
            <table style="width: 100%; border-collapse: collapse; margin: 12px 0; font-size: 14px;">
                <tr>
                    <td style="padding: 8px; border: 1px solid #e2e8f0; background: #f8fafc; width: 160px;"><strong>Địa chỉ IP</strong></td>
                    <td style="padding: 8px; border: 1px solid #e2e8f0;"><code style="font-size: 15px; color: #b91c1c; font-weight: bold;">${escapeHtml(params.ipAddress)}</code></td>
                </tr>
                <tr>
                    <td style="padding: 8px; border: 1px solid #e2e8f0; background: #f8fafc;"><strong>Người yêu cầu</strong></td>
                    <td style="padding: 8px; border: 1px solid #e2e8f0;">${escapeHtml(params.requesterName)}</td>
                </tr>
                <tr>
                    <td style="padding: 8px; border: 1px solid #e2e8f0; background: #f8fafc;"><strong>Tài khoản</strong></td>
                    <td style="padding: 8px; border: 1px solid #e2e8f0;">${escapeHtml(params.username || 'Không cung cấp')}</td>
                </tr>
                <tr>
                    <td style="padding: 8px; border: 1px solid #e2e8f0; background: #f8fafc;"><strong>Lý do</strong></td>
                    <td style="padding: 8px; border: 1px solid #e2e8f0;">${escapeHtml(params.reason)}</td>
                </tr>
                <tr>
                    <td style="padding: 8px; border: 1px solid #e2e8f0; background: #f8fafc;"><strong>Thiết bị</strong></td>
                    <td style="padding: 8px; border: 1px solid #e2e8f0; font-size: 12px; color: #475569;">${escapeHtml(params.userAgent || 'Không rõ')}</td>
                </tr>
            </table>
            <div style="margin: 24px 0; text-align: center;">
                <a href="${approveTempUrl}" style="display: inline-block; background: #2563eb; color: #ffffff; text-decoration: none; padding: 10px 18px; border-radius: 6px; font-weight: bold; margin: 4px;">
                    Duyệt tạm ${params.tempHours} giờ
                </a>
                <a href="${approvePermUrl}" style="display: inline-block; background: #16a34a; color: #ffffff; text-decoration: none; padding: 10px 18px; border-radius: 6px; font-weight: bold; margin: 4px;">
                    Thêm làm IP tĩnh vĩnh viễn
                </a>
                <a href="${rejectUrl}" style="display: inline-block; background: #dc2626; color: #ffffff; text-decoration: none; padding: 10px 18px; border-radius: 6px; font-weight: bold; margin: 4px;">
                    Từ chối
                </a>
            </div>
            <p style="font-size: 12px; color: #64748b;">
                Liên kết phê duyệt có hiệu lực trong 2 giờ và chỉ sử dụng 1 lần. Bạn cũng có thể quản lý trực tiếp tại
                <a href="${adminPageUrl}">${escapeHtml(adminPageUrl)}</a>.
            </p>
        </div>
    </div>`;

    try {
        await transporter.sendMail({
            from: status.from,
            to: emails.join(', '),
            subject: `[Bảo mật] Yêu cầu duyệt IP lạ ${params.ipAddress} - ${params.requesterName}`,
            html,
        });
        return { sent: true, recipients: emails };
    } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        console.error('[IpAccess] Lỗi gửi Email duyệt IP:', msg);
        return { sent: false, recipients: emails, error: msg };
    }
}

export async function sendBypassLoginAlertEmail(params: {
    ipAddress: string;
    username: string;
    fullName: string;
    role: string;
    userAgent?: string | null;
}): Promise<void> {
    const transporter = createTransporter();
    if (!transporter) return;

    const { emails } = await getApproverRecipients();
    if (emails.length === 0) return;

    const status = getSmtpStatus();
    const nowText = new Date().toLocaleString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh' });

    const html = `
    <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto; border: 1px solid #fed7aa; border-radius: 8px; overflow: hidden;">
        <div style="background: #c2410c; color: #ffffff; padding: 14px 20px;">
            <h3 style="margin: 0;">Cảnh báo đăng nhập ngoại lệ từ IP lạ</h3>
        </div>
        <div style="padding: 18px 20px; color: #1e293b; font-size: 14px; line-height: 1.6;">
            <p>Tài khoản thuộc diện ngoại lệ vừa đăng nhập vào hệ thống từ ngoài danh sách IP tĩnh:</p>
            <ul>
                <li><strong>Tài khoản:</strong> ${escapeHtml(params.username)} (${escapeHtml(params.fullName)})</li>
                <li><strong>Vai trò (Role):</strong> ${escapeHtml(params.role)}</li>
                <li><strong>Địa chỉ IP:</strong> <code>${escapeHtml(params.ipAddress)}</code></li>
                <li><strong>Thời gian:</strong> ${escapeHtml(nowText)}</li>
                <li><strong>Thiết bị:</strong> ${escapeHtml(params.userAgent || 'Không rõ')}</li>
            </ul>
            <p style="font-size: 12px; color: #64748b;">Nếu đây không phải là thao tác hợp lệ, vui lòng kiểm tra lại bảo mật tài khoản ngay lập tức.</p>
        </div>
    </div>`;

    try {
        await transporter.sendMail({
            from: status.from,
            to: emails.join(', '),
            subject: `[Cảnh báo] Tài khoản ${params.username} (${params.role}) đăng nhập từ IP lạ ${params.ipAddress}`,
            html,
        });
    } catch (err) {
        console.error('[IpAccess] Lỗi gửi Email cảnh báo đăng nhập ngoại lệ:', err);
    }
}

export async function sendBypassOtpEmail(params: {
    toEmail: string;
    username: string;
    ipAddress: string;
    otpCode: string;
}): Promise<{ sent: boolean; error?: string }> {
    const transporter = createTransporter();
    if (!transporter) {
        return { sent: false, error: 'Chưa cấu hình SMTP trên máy chủ.' };
    }
    const status = getSmtpStatus();

    const html = `
    <div style="font-family: Arial, sans-serif; max-width: 520px; margin: 0 auto; border: 1px solid #cbd5e1; border-radius: 8px; padding: 20px;">
        <h3 style="margin-top: 0; color: #0f172a;">Mã xác thực đăng nhập từ IP lạ (OTP)</h3>
        <p>Tài khoản <strong>${escapeHtml(params.username)}</strong> đang thực hiện đăng nhập ngoại lệ từ IP <code>${escapeHtml(params.ipAddress)}</code>.</p>
        <div style="background: #f1f5f9; border-radius: 6px; padding: 14px; text-align: center; margin: 16px 0;">
            <span style="font-size: 28px; font-weight: bold; letter-spacing: 6px; color: #1d4ed8;">${escapeHtml(params.otpCode)}</span>
        </div>
        <p style="font-size: 12px; color: #64748b;">Mã OTP có hiệu lực trong 5 phút. Không chia sẻ mã này cho bất kỳ ai.</p>
    </div>`;

    try {
        await transporter.sendMail({
            from: status.from,
            to: params.toEmail,
            subject: `[OTP] Mã xác thực đăng nhập ngoại lệ: ${params.otpCode}`,
            html,
        });
        return { sent: true };
    } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        return { sent: false, error: msg };
    }
}

export async function sendTestIpConfigEmail(toEmail: string): Promise<{ sent: boolean; error?: string }> {
    const transporter = createTransporter();
    if (!transporter) {
        return { sent: false, error: 'Chưa cấu hình SMTP_HOST, SMTP_USER, SMTP_PASS trong tệp .env.' };
    }
    const status = getSmtpStatus();
    try {
        await transporter.sendMail({
            from: status.from,
            to: toEmail,
            subject: '[Test SMTP] Kiểm tra cấu hình gửi Email phê duyệt IP thành công',
            html: `<p>Hệ thống Quản lý Bệnh viện đã gửi thử Email thành công qua máy chủ SMTP <strong>${escapeHtml(status.host)}</strong>.</p>`,
        });
        return { sent: true };
    } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        return { sent: false, error: msg };
    }
}

