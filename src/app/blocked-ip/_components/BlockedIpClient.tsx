'use client';

import React, { useEffect, useState, useCallback } from 'react';
import Link from 'next/link';
import {
    Alert,
    Button,
    Card,
    Form,
    Input,
    Result,
    Space,
    Spin,
    Tabs,
    Tag,
    Typography,
    message,
} from 'antd';
import {
    CheckCircleOutlined,
    CopyOutlined,
    KeyOutlined,
    LockOutlined,
    MailOutlined,
    ReloadOutlined,
    SafetyCertificateOutlined,
    SendOutlined,
    UserOutlined,
} from '@ant-design/icons';

const { Title, Text, Paragraph } = Typography;
const { TextArea } = Input;

interface MeIpStatus {
    ip: string;
    enabled: boolean;
    isAllowedIp: boolean;
    requireEmailOtp: boolean;
    tempDurationHours: number;
    bypassRoles: string[];
    requestAuthMode?: 'REQUIRE_ACCOUNT_AND_EMAIL' | 'OPEN_FORM';
}

interface ApprovalRequestFormValues {
    requesterName?: string;
    username?: string;
    password?: string;
    email?: string;
    reason: string;
}

interface BypassLoginFormValues {
    username: string;
    password: string;
}

export default function BlockedIpClient() {
    const [status, setStatus] = useState<MeIpStatus | null>(null);
    const [loading, setLoading] = useState(true);
    const [submittingReq, setSubmittingReq] = useState(false);
    const [requestDoneMsg, setRequestDoneMsg] = useState<string | null>(null);

    const [loggingIn, setLoggingIn] = useState(false);
    const [otpStep, setOtpStep] = useState<{ otpSessionToken: string; maskedEmail: string } | null>(null);
    const [otpCode, setOtpCode] = useState('');

    const [requestForm] = Form.useForm<ApprovalRequestFormValues>();
    const [loginForm] = Form.useForm<BypassLoginFormValues>();

    const fetchStatus = useCallback(async () => {
        setLoading(true);
        try {
            const res = await fetch('/api/ip-access/me', { cache: 'no-store' });
            if (!res.ok) throw new Error('Không thể kiểm tra trạng thái IP');
            const data: MeIpStatus = await res.json();
            setStatus(data);
        } catch (err) {
            console.error(err);
            message.error('Không thể tải thông tin địa chỉ IP hiện tại.');
        } finally {
            setLoading(false);
        }
    }, []);

    useEffect(() => {
        fetchStatus();
    }, [fetchStatus]);

    const handleCopyIp = async () => {
        if (!status?.ip) return;
        try {
            await navigator.clipboard.writeText(status.ip);
            message.success(`Đã sao chép IP: ${status.ip}`);
        } catch {
            message.info(`IP hiện tại của bạn: ${status.ip}`);
        }
    };

    const handleSubmitRequest = async (values: ApprovalRequestFormValues) => {
        setSubmittingReq(true);
        setRequestDoneMsg(null);
        try {
            const res = await fetch('/api/ip-access/request', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(values),
            });
            const data = await res.json();
            if (!res.ok) {
                message.error(data.error || 'Không thể gửi yêu cầu phê duyệt.');
                return;
            }
            setRequestDoneMsg(data.message || 'Đã gửi yêu cầu phê duyệt thành công.');
            message.success('Đã gửi yêu cầu xin phê duyệt IP!');
            requestForm.resetFields();
        } catch {
            message.error('Lỗi kết nối khi gửi yêu cầu.');
        } finally {
            setSubmittingReq(false);
        }
    };

    const getBasePathPrefix = () => {
        if (typeof window === 'undefined') return '';
        return window.location.pathname.replace(/\/blocked-ip.*$/, '');
    };

    const handleBypassLogin = async (values: BypassLoginFormValues) => {
        setLoggingIn(true);
        try {
            const res = await fetch('/api/ip-access/bypass-login', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(values),
            });
            const data = await res.json();
            if (!res.ok) {
                message.error(data.error || 'Đăng nhập ngoại lệ thất bại.');
                return;
            }

            if (data.requireOtp && data.otpSessionToken) {
                setOtpStep({
                    otpSessionToken: data.otpSessionToken,
                    maskedEmail: data.maskedEmail || 'Email của bạn',
                });
                message.info(`Đã gửi mã OTP 6 số tới ${data.maskedEmail}`);
                return;
            }

            message.success('Đăng nhập ngoại lệ thành công!');
            window.location.href = `${getBasePathPrefix()}/`;
        } catch {
            message.error('Lỗi kết nối máy chủ.');
        } finally {
            setLoggingIn(false);
        }
    };

    const handleVerifyOtp = async () => {
        if (!otpStep || !otpCode.trim()) {
            message.warning('Vui lòng nhập mã OTP 6 số.');
            return;
        }
        setLoggingIn(true);
        try {
            const res = await fetch('/api/ip-access/bypass-login', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    otpSessionToken: otpStep.otpSessionToken,
                    otpCode: otpCode.trim(),
                }),
            });
            const data = await res.json();
            if (!res.ok) {
                message.error(data.error || 'Mã OTP không chính xác.');
                return;
            }
            message.success('Xác thực OTP thành công!');
            window.location.href = `${getBasePathPrefix()}/`;
        } catch {
            message.error('Lỗi kết nối khi xác thực OTP.');
        } finally {
            setLoggingIn(false);
        }
    };

    if (loading) {
        return (
            <div className="min-h-screen flex items-center justify-center bg-slate-100">
                <Spin size="large" />
            </div>
        );
    }

    if (status && (!status.enabled || status.isAllowedIp)) {
        return (
            <div className="min-h-screen flex items-center justify-center bg-slate-100 p-4">
                <Card className="max-w-lg w-full shadow-md">
                    <Result
                        status="success"
                        icon={<CheckCircleOutlined className="text-emerald-600" />}
                        title="Địa chỉ IP của bạn được phép truy cập"
                        subTitle={
                            <span>
                                IP hiện tại: <Tag color="green">{status.ip}</Tag>
                                {!status.enabled ? ' (Chế độ khóa IP đang TẮT)' : ' (Nằm trong danh sách IP hợp lệ)'}
                            </span>
                        }
                        extra={[
                            <Link key="home" href="/">
                                <Button type="primary">Vào trang chủ</Button>
                            </Link>,
                            <Link key="login" href="/login">
                                <Button>Đăng nhập</Button>
                            </Link>,
                        ]}
                    />
                </Card>
            </div>
        );
    }

    const isRequireAccountAuth = status?.requestAuthMode !== 'OPEN_FORM';

    const tabItems = [
        {
            key: 'request',
            label: (
                <span>
                    <MailOutlined className="mr-1.5" />
                    Xin phê duyệt qua Email
                </span>
            ),
            children: (
                <div className="pt-2">
                    {requestDoneMsg && (
                        <Alert
                            type="success"
                            showIcon
                            className="mb-4"
                            message="Đã gửi yêu cầu phê duyệt"
                            description={requestDoneMsg}
                        />
                    )}
                    {isRequireAccountAuth && (
                        <Alert
                            type="info"
                            showIcon
                            className="mb-4"
                            message="Xác minh tài khoản nội bộ để xin mở IP"
                            description="Nhập đúng Tên đăng nhập, Mật khẩu và Email đã đăng ký trong hồ sơ Nhân sự (Staff) để gửi yêu cầu tới ADMIN / CNTT."
                        />
                    )}
                    <Form
                        form={requestForm}
                        layout="vertical"
                        onFinish={handleSubmitRequest}
                        requiredMark="optional"
                    >
                        {isRequireAccountAuth ? (
                            <>
                                <Form.Item
                                    name="username"
                                    label="Tên đăng nhập / Mã nhân viên"
                                    rules={[{ required: true, message: 'Vui lòng nhập tên đăng nhập' }]}
                                >
                                    <Input prefix={<UserOutlined />} placeholder="Nhập tên đăng nhập nội bộ" size="large" />
                                </Form.Item>
                                <Form.Item
                                    name="password"
                                    label="Mật khẩu"
                                    rules={[{ required: true, message: 'Vui lòng nhập mật khẩu' }]}
                                >
                                    <Input.Password prefix={<LockOutlined />} placeholder="Nhập mật khẩu tài khoản" size="large" />
                                </Form.Item>
                                <Form.Item
                                    name="email"
                                    label="Email nhân sự (khớp với hồ sơ Staff)"
                                    rules={[
                                        { required: true, message: 'Vui lòng nhập Email nhân sự' },
                                        { type: 'email', message: 'Định dạng Email không hợp lệ' },
                                    ]}
                                >
                                    <Input prefix={<MailOutlined />} placeholder="email@benhvien.vn" size="large" />
                                </Form.Item>
                            </>
                        ) : (
                            <>
                                <Form.Item
                                    name="requesterName"
                                    label="Họ và tên người yêu cầu"
                                    rules={[{ required: true, message: 'Vui lòng nhập họ tên' }]}
                                >
                                    <Input placeholder="Ví dụ: Nguyễn Văn A - Khoa Khám bệnh" size="large" />
                                </Form.Item>
                                <Form.Item name="username" label="Tên đăng nhập (nếu có)">
                                    <Input placeholder="Ví dụ: nva_khoakb" size="large" />
                                </Form.Item>
                            </>
                        )}
                        <Form.Item
                            name="reason"
                            label="Lý do cần truy cập từ địa chỉ IP này"
                            rules={[{ required: true, message: 'Vui lòng nêu rõ lý do truy cập' }]}
                        >
                            <TextArea
                                rows={3}
                                placeholder="Ví dụ: Xử lý báo cáo ngoài giờ tại nhà / Dùng mạng dự phòng..."
                            />
                        </Form.Item>
                        <Button
                            type="primary"
                            htmlType="submit"
                            icon={<SendOutlined />}
                            loading={submittingReq}
                            size="large"
                            block
                        >
                            Gửi Email xin ADMIN / CNTT phê duyệt
                        </Button>
                    </Form>
                </div>
            ),
        },
        {
            key: 'bypass',
            label: (
                <span>
                    <KeyOutlined className="mr-1.5" />
                    Đăng nhập ngoại lệ (ADMIN / CNTT)
                </span>
            ),
            children: (
                <div className="pt-2">
                    <Alert
                        type="info"
                        showIcon
                        className="mb-4"
                        message={`Dành riêng cho tài khoản thuộc Role: ${(status?.bypassRoles || ['ADMIN', 'CNTT']).join(', ')} hoặc tài khoản được loại trừ`}
                        description="Tài khoản thường không thuộc diện ngoại lệ sẽ không thể đăng nhập qua cổng này."
                    />

                    {!otpStep ? (
                        <Form form={loginForm} layout="vertical" onFinish={handleBypassLogin}>
                            <Form.Item
                                name="username"
                                label="Tên đăng nhập / Mã nhân viên"
                                rules={[{ required: true, message: 'Vui lòng nhập tài khoản' }]}
                            >
                                <Input prefix={<UserOutlined />} placeholder="Nhập tài khoản ngoại lệ" size="large" />
                            </Form.Item>
                            <Form.Item
                                name="password"
                                label="Mật khẩu"
                                rules={[{ required: true, message: 'Vui lòng nhập mật khẩu' }]}
                            >
                                <Input.Password prefix={<LockOutlined />} placeholder="Nhập mật khẩu" size="large" />
                            </Form.Item>
                            <Button
                                type="primary"
                                htmlType="submit"
                                loading={loggingIn}
                                size="large"
                                block
                            >
                                Đăng nhập ngoại lệ
                            </Button>
                        </Form>
                    ) : (
                        <div className="space-y-4">
                            <Alert
                                type="warning"
                                showIcon
                                message={`Nhập mã OTP đã gửi về ${otpStep.maskedEmail}`}
                                description="Mã xác thực có hiệu lực trong 5 phút."
                            />
                            <Input
                                size="large"
                                maxLength={6}
                                value={otpCode}
                                onChange={(e) => setOtpCode(e.target.value)}
                                placeholder="Nhập mã OTP 6 chữ số"
                                className="text-center tracking-widest font-mono text-lg"
                            />
                            <Space className="w-full justify-between">
                                <Button
                                    onClick={() => {
                                        setOtpStep(null);
                                        setOtpCode('');
                                    }}
                                >
                                    Quay lại
                                </Button>
                                <Button type="primary" loading={loggingIn} onClick={handleVerifyOtp}>
                                    Xác nhận OTP & Vào hệ thống
                                </Button>
                            </Space>
                        </div>
                    )}
                </div>
            ),
        },
    ];

    return (
        <div className="min-h-screen bg-slate-100 flex items-center justify-center p-4">
            <Card className="max-w-xl w-full shadow-lg border-slate-200">
                <div className="text-center mb-5">
                    <div className="inline-flex items-center justify-center w-14 h-14 rounded-full bg-red-50 text-red-600 mb-3">
                        <SafetyCertificateOutlined className="text-3xl" />
                    </div>
                    <Title level={3} className="!mb-1 text-slate-800">
                        Truy cập bị giới hạn theo địa chỉ IP tĩnh
                    </Title>
                    <Paragraph className="!mb-3 text-slate-600">
                        Hệ thống hiện chỉ cho phép kết nối từ địa chỉ IP tĩnh được bệnh viện cấp phép.
                    </Paragraph>
                    <div className="inline-flex flex-wrap items-center justify-center gap-2 bg-slate-50 border border-slate-200 rounded-lg px-4 py-2">
                        <Text type="secondary">IP hiện tại của bạn:</Text>
                        <Tag color="red" className="text-sm font-mono font-semibold !m-0 px-2.5 py-0.5">
                            {status?.ip || 'Không xác định'}
                        </Tag>
                        <Button size="small" icon={<CopyOutlined />} onClick={handleCopyIp}>
                            Sao chép
                        </Button>
                        <Button size="small" icon={<ReloadOutlined />} onClick={fetchStatus}>
                            Kiểm tra lại
                        </Button>
                    </div>
                </div>

                <Tabs type="card" items={tabItems} />
            </Card>
        </div>
    );
}

