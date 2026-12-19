'use client';

import React, { useCallback, useEffect, useState } from 'react';
import {
    Alert,
    Badge,
    Breadcrumb,
    Button,
    Card,
    Col,
    Form,
    Input,
    InputNumber,
    Layout,
    Modal,
    Popconfirm,
    Row,
    Select,
    Space,
    Statistic,
    Switch,
    Table,
    Tabs,
    Tag,
    Typography,
    message,
} from 'antd';
import type { ColumnsType } from 'antd/es/table';
import {
    CheckOutlined,
    CloseOutlined,
    DeleteOutlined,
    LockOutlined,
    MailOutlined,
    PlusOutlined,
    ReloadOutlined,
    SafetyCertificateOutlined,
    SaveOutlined,
    SendOutlined,
    SettingOutlined,
    UnlockOutlined,
    UserOutlined,
} from '@ant-design/icons';

const { Title, Text } = Typography;
const { Content } = Layout;
const { TextArea } = Input;

interface AllowedIpRuleItem {
    id: string;
    ipOrCidr: string;
    label: string;
    ruleType: 'PERMANENT' | 'TEMPORARY';
    expiresAt: string | null;
    isActive: boolean;
    note: string | null;
    createdBy: string | null;
    createdAt: string;
}

interface IpAccessRequestItem {
    id: string;
    ipAddress: string;
    requesterName: string;
    username: string | null;
    reason: string;
    userAgent: string | null;
    status: 'PENDING' | 'APPROVED_TEMP' | 'APPROVED_PERM' | 'REJECTED';
    reviewedBy: string | null;
    reviewedAt: string | null;
    reviewNote: string | null;
    createdAt: string;
}

interface IpUserItem {
    id: string;
    username: string;
    displayName: string;
    role: string;
    ma_khoa: string | null;
    bypassIpRestriction: boolean;
    isBypassByRole: boolean;
    isApproverByRole: boolean;
    staffId: string | null;
    ma_nv: string | null;
    staffEmail: string;
}

interface IpBlockLogItem {
    id: string;
    ipAddress: string;
    path: string;
    method: string;
    eventType: string;
    username: string | null;
    userRole: string | null;
    detail: string | null;
    createdAt: string;
}

interface RoleItem {
    code: string;
    name: string;
}

interface PolicyState {
    enabled: boolean;
    emergencyDisabled: boolean;
    proxyMode: 'NGINX' | 'CLOUDFLARE' | 'CUSTOM_HEADER' | 'DIRECT';
    customHeaderName: string;
    trustedProxies: string[];
    bypassRoles: string[];
    approverRoles: string[];
    requireEmailOtp: boolean;
    allowShareRoutes: boolean;
    tempDurationHours: number;
    fallbackEmails: string[];
    requestAuthMode: 'REQUIRE_ACCOUNT_AND_EMAIL' | 'OPEN_FORM';
}

interface SmtpInfo {
    configured: boolean;
    host: string;
    port: number;
    user: string;
    from: string;
}

interface AddRuleFormValues {
    ipListText: string;
    label: string;
    ruleType: 'PERMANENT' | 'TEMPORARY';
    tempHours?: number;
    note?: string;
}

interface SettingsFormValues {
    IP_ACCESS_RESTRICTION_ENABLED: boolean;
    IP_ACCESS_PROXY_MODE: 'NGINX' | 'CLOUDFLARE' | 'CUSTOM_HEADER' | 'DIRECT';
    IP_ACCESS_CUSTOM_HEADER_NAME: string;
    IP_ACCESS_TRUSTED_PROXIES: string;
    IP_ACCESS_BYPASS_ROLES: string[];
    IP_ACCESS_APPROVER_ROLES: string[];
    IP_ACCESS_ADMIN_REQUIRE_EMAIL_OTP: boolean;
    IP_ACCESS_ALLOW_SHARE_ROUTES: boolean;
    IP_ACCESS_TEMP_DURATION_HOURS: number;
    IP_ACCESS_FALLBACK_EMAILS: string;
    IP_ACCESS_REQUEST_AUTH_MODE: 'REQUIRE_ACCOUNT_AND_EMAIL' | 'OPEN_FORM';
}

function formatDateTime(iso: string | null | undefined): string {
    if (!iso) return '—';
    return new Date(iso).toLocaleString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh' });
}

export default function IpAccessAdminClient() {
    const [loading, setLoading] = useState(true);
    const [policy, setPolicy] = useState<PolicyState | null>(null);
    const [currentIp, setCurrentIp] = useState('');
    const [smtp, setSmtp] = useState<SmtpInfo | null>(null);
    const [roles, setRoles] = useState<RoleItem[]>([]);
    const [approverEmails, setApproverEmails] = useState<string[]>([]);

    const [rules, setRules] = useState<AllowedIpRuleItem[]>([]);
    const [requests, setRequests] = useState<IpAccessRequestItem[]>([]);
    const [users, setUsers] = useState<IpUserItem[]>([]);
    const [logs, setLogs] = useState<IpBlockLogItem[]>([]);

    const [userSearch, setUserSearch] = useState('');
    const [editingEmails, setEditingEmails] = useState<Record<string, string>>({});
    const [savingUserId, setSavingUserId] = useState<string | null>(null);

    const [addModalOpen, setAddModalOpen] = useState(false);
    const [submittingRule, setSubmittingRule] = useState(false);
    const [togglingEnabled, setTogglingEnabled] = useState(false);
    const [savingSettings, setSavingSettings] = useState(false);
    const [testEmailAddr, setTestEmailAddr] = useState('');
    const [sendingTestMail, setSendingTestMail] = useState(false);

    const [addRuleForm] = Form.useForm<AddRuleFormValues>();
    const [settingsForm] = Form.useForm<SettingsFormValues>();
    const watchRuleType = Form.useWatch('ruleType', addRuleForm);
    const watchProxyMode = Form.useWatch('IP_ACCESS_PROXY_MODE', settingsForm);

    const loadAllData = useCallback(async (searchKeyword = '') => {
        setLoading(true);
        try {
            const [settingsRes, rulesRes, reqRes, usersRes, logsRes] = await Promise.all([
                fetch('/api/admin/ip-access/settings', { cache: 'no-store' }),
                fetch('/api/admin/ip-access/rules', { cache: 'no-store' }),
                fetch('/api/admin/ip-access/requests', { cache: 'no-store' }),
                fetch(`/api/admin/ip-access/users?search=${encodeURIComponent(searchKeyword)}`, { cache: 'no-store' }),
                fetch('/api/admin/ip-access/logs', { cache: 'no-store' }),
            ]);

            if (settingsRes.ok) {
                const sData = await settingsRes.json();
                setPolicy(sData.policy);
                setCurrentIp(sData.currentIp || '');
                setSmtp(sData.smtp || null);
                setRoles(sData.roles || []);
                setApproverEmails(sData.approverRecipients?.emails || []);

                const p: PolicyState = sData.policy;
                settingsForm.setFieldsValue({
                    IP_ACCESS_RESTRICTION_ENABLED: p.enabled,
                    IP_ACCESS_PROXY_MODE: p.proxyMode,
                    IP_ACCESS_CUSTOM_HEADER_NAME: p.customHeaderName,
                    IP_ACCESS_TRUSTED_PROXIES: p.trustedProxies.join(', '),
                    IP_ACCESS_BYPASS_ROLES: p.bypassRoles,
                    IP_ACCESS_APPROVER_ROLES: p.approverRoles,
                    IP_ACCESS_ADMIN_REQUIRE_EMAIL_OTP: p.requireEmailOtp,
                    IP_ACCESS_ALLOW_SHARE_ROUTES: p.allowShareRoutes,
                    IP_ACCESS_TEMP_DURATION_HOURS: p.tempDurationHours,
                    IP_ACCESS_FALLBACK_EMAILS: p.fallbackEmails.join(', '),
                    IP_ACCESS_REQUEST_AUTH_MODE: p.requestAuthMode || 'REQUIRE_ACCOUNT_AND_EMAIL',
                });
            }

            if (rulesRes.ok) {
                const rData = await rulesRes.json();
                setRules(rData.rules || []);
            }

            if (reqRes.ok) {
                const qData = await reqRes.json();
                setRequests(qData.requests || []);
            }

            if (usersRes.ok) {
                const uData = await usersRes.json();
                const userList: IpUserItem[] = uData.users || [];
                setUsers(userList);
                const emailMap: Record<string, string> = {};
                userList.forEach((u) => {
                    emailMap[u.id] = u.staffEmail || '';
                });
                setEditingEmails(emailMap);
            }

            if (logsRes.ok) {
                const lData = await logsRes.json();
                setLogs(lData.logs || []);
            }
        } catch (err) {
            console.error(err);
            message.error('Không thể tải dữ liệu quản trị kiểm soát IP.');
        } finally {
            setLoading(false);
        }
    }, [settingsForm]);

    useEffect(() => {
        loadAllData();
    }, [loadAllData]);

    const handleQuickToggleRestriction = async (checked: boolean) => {
        setTogglingEnabled(true);
        try {
            const res = await fetch('/api/admin/ip-access/settings', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    configs: { IP_ACCESS_RESTRICTION_ENABLED: checked },
                }),
            });
            const data = await res.json();
            if (!res.ok) {
                message.error(data.error || 'Không thể thay đổi trạng thái khóa IP.');
                return;
            }
            message.success(checked ? 'Đã BẬT giới hạn truy cập theo IP tĩnh!' : 'Đã TẮT giới hạn truy cập IP (mở tự do).');
            await loadAllData(userSearch);
        } catch {
            message.error('Lỗi kết nối khi cập nhật công tắc IP.');
        } finally {
            setTogglingEnabled(false);
        }
    };

    const handleAddCurrentIpQuick = async () => {
        if (!currentIp) return;
        try {
            const res = await fetch('/api/admin/ip-access/rules', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    ipOrCidr: currentIp,
                    label: 'IP máy quản trị hiện tại',
                    ruleType: 'PERMANENT',
                }),
            });
            const data = await res.json();
            if (!res.ok) {
                message.warning(data.error || 'Không thể thêm IP hiện tại.');
                return;
            }
            message.success(`Đã thêm IP ${currentIp} vào danh sách cho phép.`);
            await loadAllData(userSearch);
        } catch {
            message.error('Lỗi kết nối.');
        }
    };

    const handleAddRuleSubmit = async (values: AddRuleFormValues) => {
        const lines = values.ipListText
            .split(/[\n,;]+/)
            .map((s) => s.trim())
            .filter(Boolean);

        if (lines.length === 0) {
            message.warning('Vui lòng nhập ít nhất 1 địa chỉ IP hoặc CIDR.');
            return;
        }

        setSubmittingRule(true);
        let successCount = 0;
        const errors: string[] = [];

        try {
            const expiresAt =
                values.ruleType === 'TEMPORARY'
                    ? new Date(Date.now() + (values.tempHours || 24) * 60 * 60 * 1000).toISOString()
                    : null;

            for (const ipItem of lines) {
                const res = await fetch('/api/admin/ip-access/rules', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({
                        ipOrCidr: ipItem,
                        label: values.label,
                        ruleType: values.ruleType,
                        expiresAt,
                        note: values.note,
                    }),
                });
                const data = await res.json();
                if (res.ok) {
                    successCount++;
                } else {
                    errors.push(`${ipItem}: ${data.error || 'Lỗi'}`);
                }
            }

            if (successCount > 0) {
                message.success(`Đã thêm thành công ${successCount} IP vào danh sách.`);
                addRuleForm.resetFields();
                setAddModalOpen(false);
                await loadAllData(userSearch);
            }
            if (errors.length > 0) {
                message.error(errors.join(' | '));
            }
        } finally {
            setSubmittingRule(false);
        }
    };

    const handleToggleRuleActive = async (rule: AllowedIpRuleItem, nextActive: boolean) => {
        try {
            const res = await fetch('/api/admin/ip-access/rules', {
                method: 'PATCH',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ id: rule.id, isActive: nextActive }),
            });
            const data = await res.json();
            if (!res.ok) {
                message.error(data.error || 'Không thể cập nhật trạng thái IP.');
                return;
            }
            message.success('Đã cập nhật trạng thái quy tắc IP.');
            await loadAllData(userSearch);
        } catch {
            message.error('Lỗi kết nối.');
        }
    };

    const handleDeleteRule = async (id: string) => {
        try {
            const res = await fetch(`/api/admin/ip-access/rules?id=${encodeURIComponent(id)}`, {
                method: 'DELETE',
            });
            const data = await res.json();
            if (!res.ok) {
                message.error(data.error || 'Không thể xóa quy tắc IP.');
                return;
            }
            message.success('Đã xóa quy tắc IP.');
            await loadAllData(userSearch);
        } catch {
            message.error('Lỗi kết nối.');
        }
    };

    const handleProcessRequest = async (
        requestId: string,
        action: 'approve_temp' | 'approve_perm' | 'reject'
    ) => {
        try {
            const res = await fetch('/api/admin/ip-access/requests', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ requestId, action }),
            });
            const data = await res.json();
            if (!res.ok) {
                message.error(data.error || 'Không thể xử lý yêu cầu.');
                return;
            }
            message.success('Đã xử lý yêu cầu phê duyệt IP!');
            await loadAllData(userSearch);
        } catch {
            message.error('Lỗi kết nối.');
        }
    };

    const handleUpdateUserBypass = async (userId: string, checked: boolean) => {
        setSavingUserId(userId);
        try {
            const res = await fetch('/api/admin/ip-access/users', {
                method: 'PATCH',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ userId, bypassIpRestriction: checked }),
            });
            const data = await res.json();
            if (!res.ok) {
                message.error(data.error || 'Không thể cập nhật ngoại lệ tài khoản.');
                return;
            }
            message.success('Đã cập nhật quyền ngoại lệ IP cho tài khoản.');
            await loadAllData(userSearch);
        } finally {
            setSavingUserId(null);
        }
    };

    const handleSaveStaffEmail = async (userId: string) => {
        setSavingUserId(userId);
        try {
            const res = await fetch('/api/admin/ip-access/users', {
                method: 'PATCH',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ userId, staffEmail: editingEmails[userId] ?? '' }),
            });
            const data = await res.json();
            if (!res.ok) {
                message.error(data.error || 'Không thể lưu Email nhân sự.');
                return;
            }
            message.success('Đã cập nhật Email nhân sự (Staff.email).');
            await loadAllData(userSearch);
        } finally {
            setSavingUserId(null);
        }
    };

    const handleSaveSettings = async (values: SettingsFormValues) => {
        setSavingSettings(true);
        try {
            const res = await fetch('/api/admin/ip-access/settings', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ configs: values }),
            });
            const data = await res.json();
            if (!res.ok) {
                message.error(data.error || 'Không thể lưu cấu hình.');
                return;
            }
            message.success('Đã lưu cấu hình kiểm soát IP thành công!');
            await loadAllData(userSearch);
        } catch {
            message.error('Lỗi kết nối khi lưu cấu hình.');
        } finally {
            setSavingSettings(false);
        }
    };

    const handleSendTestEmail = async () => {
        if (!testEmailAddr.trim()) {
            message.warning('Vui lòng nhập Email cần gửi thử.');
            return;
        }
        setSendingTestMail(true);
        try {
            const res = await fetch('/api/admin/ip-access/settings', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ action: 'test_email', toEmail: testEmailAddr.trim() }),
            });
            const data = await res.json();
            if (!res.ok) {
                message.error(data.error || 'Gửi Email thử thất bại.');
                return;
            }
            message.success(data.message || 'Đã gửi Email kiểm tra thành công!');
        } finally {
            setSendingTestMail(false);
        }
    };

    const pendingCount = requests.filter((r) => r.status === 'PENDING').length;
    const activeRuleCount = rules.filter((r) => r.isActive && (!r.expiresAt || new Date(r.expiresAt) > new Date())).length;

    const ruleColumns: ColumnsType<AllowedIpRuleItem> = [
        {
            title: 'Địa chỉ IP / CIDR',
            dataIndex: 'ipOrCidr',
            key: 'ipOrCidr',
            render: (val: string) => <Tag color="blue" className="font-mono text-sm">{val}</Tag>,
        },
        {
            title: 'Tên / Mô tả',
            dataIndex: 'label',
            key: 'label',
            render: (val: string, record) => (
                <div>
                    <div className="font-medium text-slate-800">{val}</div>
                    {record.note && <div className="text-xs text-slate-500">{record.note}</div>}
                </div>
            ),
        },
        {
            title: 'Loại cấp phép',
            dataIndex: 'ruleType',
            key: 'ruleType',
            render: (type: string, record) =>
                type === 'PERMANENT' ? (
                    <Tag color="green">IP tĩnh vĩnh viễn</Tag>
                ) : (
                    <div>
                        <Tag color="orange">Tạm thời</Tag>
                        <div className="text-xs text-slate-500 mt-0.5">Hết hạn: {formatDateTime(record.expiresAt)}</div>
                    </div>
                ),
        },
        {
            title: 'Người tạo',
            dataIndex: 'createdBy',
            key: 'createdBy',
            render: (val: string | null) => val || '—',
        },
        {
            title: 'Kích hoạt',
            dataIndex: 'isActive',
            key: 'isActive',
            render: (active: boolean, record) => (
                <Switch checked={active} onChange={(checked) => handleToggleRuleActive(record, checked)} />
            ),
        },
        {
            title: 'Thao tác',
            key: 'actions',
            width: 90,
            render: (_, record) => (
                <Popconfirm
                    title="Xóa địa chỉ IP này khỏi danh sách cho phép?"
                    onConfirm={() => handleDeleteRule(record.id)}
                    okText="Xóa"
                    cancelText="Hủy"
                >
                    <Button danger size="small" icon={<DeleteOutlined />} />
                </Popconfirm>
            ),
        },
    ];

    const requestColumns: ColumnsType<IpAccessRequestItem> = [
        {
            title: 'Thời gian',
            dataIndex: 'createdAt',
            key: 'createdAt',
            width: 155,
            render: (val: string) => <span className="text-xs">{formatDateTime(val)}</span>,
        },
        {
            title: 'Địa chỉ IP',
            dataIndex: 'ipAddress',
            key: 'ipAddress',
            render: (val: string) => <Tag color="geekblue" className="font-mono">{val}</Tag>,
        },
        {
            title: 'Người yêu cầu & Lý do',
            key: 'requester',
            render: (_, record) => (
                <div>
                    <div className="font-medium">
                        {record.requesterName}{' '}
                        {record.username && <Text type="secondary">({record.username})</Text>}
                    </div>
                    <div className="text-xs text-slate-600 mt-0.5">{record.reason}</div>
                </div>
            ),
        },
        {
            title: 'Trạng thái',
            dataIndex: 'status',
            key: 'status',
            render: (status: IpAccessRequestItem['status'], record) => {
                const map = {
                    PENDING: { color: 'gold', label: 'Chờ duyệt' },
                    APPROVED_TEMP: { color: 'blue', label: 'Đã duyệt tạm' },
                    APPROVED_PERM: { color: 'green', label: 'Đã duyệt vĩnh viễn' },
                    REJECTED: { color: 'red', label: 'Đã từ chối' },
                }[status];
                return (
                    <div>
                        <Tag color={map.color}>{map.label}</Tag>
                        {record.reviewedBy && (
                            <div className="text-xs text-slate-500 mt-0.5">Bởi: {record.reviewedBy}</div>
                        )}
                    </div>
                );
            },
        },
        {
            title: 'Phê duyệt',
            key: 'actions',
            width: 280,
            render: (_, record) =>
                record.status === 'PENDING' ? (
                    <Space size="small" wrap>
                        <Button
                            size="small"
                            type="primary"
                            icon={<CheckOutlined />}
                            onClick={() => handleProcessRequest(record.id, 'approve_temp')}
                        >
                            Duyệt tạm {policy?.tempDurationHours || 24}h
                        </Button>
                        <Button
                            size="small"
                            className="!bg-emerald-600 !text-white !border-emerald-600"
                            onClick={() => handleProcessRequest(record.id, 'approve_perm')}
                        >
                            Vĩnh viễn
                        </Button>
                        <Button
                            size="small"
                            danger
                            icon={<CloseOutlined />}
                            onClick={() => handleProcessRequest(record.id, 'reject')}
                        >
                            Từ chối
                        </Button>
                    </Space>
                ) : (
                    <Text type="secondary" className="text-xs">{record.reviewNote || 'Đã xử lý'}</Text>
                ),
        },
    ];

    const userColumns: ColumnsType<IpUserItem> = [
        {
            title: 'Tài khoản',
            key: 'user',
            render: (_, record) => (
                <div>
                    <div className="font-medium">{record.displayName}</div>
                    <div className="text-xs text-slate-500">
                        @{record.username} {record.ma_nv ? `• Mã NV: ${record.ma_nv}` : ''}
                    </div>
                </div>
            ),
        },
        {
            title: 'Vai trò (Role)',
            dataIndex: 'role',
            key: 'role',
            width: 150,
            render: (role: string, record) => (
                <div className="flex flex-col gap-0.5">
                    <Tag color={record.isApproverByRole ? 'purple' : 'default'} className="!w-fit">{role}</Tag>
                    {record.isApproverByRole && <span className="text-[11px] text-purple-600">Nhận mail & duyệt IP</span>}
                </div>
            ),
        },
        {
            title: 'Ngoại lệ kiểm tra IP',
            key: 'bypass',
            width: 210,
            render: (_, record) =>
                record.isBypassByRole ? (
                    <Tag color="green">Tự động ngoại lệ theo Role</Tag>
                ) : (
                    <Space>
                        <Switch
                            checked={record.bypassIpRestriction}
                            loading={savingUserId === record.id}
                            onChange={(checked) => handleUpdateUserBypass(record.id, checked)}
                        />
                        <span className="text-xs text-slate-600">
                            {record.bypassIpRestriction ? 'Được ngoại lệ riêng' : 'Theo IP tĩnh'}
                        </span>
                    </Space>
                ),
        },
        {
            title: 'Email nhân sự (Staff.email)',
            key: 'staffEmail',
            render: (_, record) =>
                record.staffId ? (
                    <Space.Compact className="w-full max-w-sm">
                        <Input
                            size="small"
                            placeholder="Nhập email nhận duyệt..."
                            value={editingEmails[record.id] ?? ''}
                            onChange={(e) =>
                                setEditingEmails((prev) => ({ ...prev, [record.id]: e.target.value }))
                            }
                        />
                        <Button
                            size="small"
                            type="primary"
                            icon={<SaveOutlined />}
                            loading={savingUserId === record.id}
                            onClick={() => handleSaveStaffEmail(record.id)}
                        >
                            Lưu
                        </Button>
                    </Space.Compact>
                ) : (
                    <Text type="secondary" className="text-xs">Chưa liên kết hồ sơ Staff</Text>
                ),
        },
    ];

    const logColumns: ColumnsType<IpBlockLogItem> = [
        {
            title: 'Thời gian',
            dataIndex: 'createdAt',
            key: 'createdAt',
            width: 160,
            render: (val: string) => <span className="text-xs">{formatDateTime(val)}</span>,
        },
        {
            title: 'Sự kiện',
            dataIndex: 'eventType',
            key: 'eventType',
            width: 160,
            render: (ev: string) => {
                const colorMap: Record<string, string> = {
                    BYPASS_LOGIN: 'orange',
                    BYPASS_LOGIN_DENIED: 'red',
                    APPROVAL_REQUEST: 'blue',
                    APPROVAL_ACTION: 'green',
                    OTP_SENT: 'purple',
                    BLOCKED: 'volcano',
                };
                return <Tag color={colorMap[ev] || 'default'}>{ev}</Tag>;
            },
        },
        {
            title: 'IP',
            dataIndex: 'ipAddress',
            key: 'ipAddress',
            render: (val: string) => <Tag className="font-mono">{val}</Tag>,
        },
        {
            title: 'Tài khoản',
            key: 'account',
            render: (_, record) =>
                record.username ? `${record.username} (${record.userRole || ''})` : '—',
        },
        {
            title: 'Chi tiết',
            dataIndex: 'detail',
            key: 'detail',
            render: (val: string | null) => <span className="text-xs text-slate-700">{val || '—'}</span>,
        },
    ];

    const tabItems = [
        {
            key: 'rules',
            label: (
                <span>
                    <SafetyCertificateOutlined className="mr-1.5" />
                    Danh sách IP tĩnh được phép ({activeRuleCount})
                </span>
            ),
            children: (
                <div>
                    <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
                        <Text type="secondary">
                            Chỉ các địa chỉ IP/CIDR đang bật trong bảng này mới truy cập được khi chế độ khóa IP đang BẬT.
                        </Text>
                        <Space wrap>
                            {currentIp && (
                                <Button icon={<PlusOutlined />} onClick={handleAddCurrentIpQuick}>
                                    Thêm nhanh IP hiện tại ({currentIp})
                                </Button>
                            )}
                            <Button
                                type="primary"
                                icon={<PlusOutlined />}
                                onClick={() => {
                                    addRuleForm.setFieldsValue({ ruleType: 'PERMANENT', tempHours: 24 });
                                    setAddModalOpen(true);
                                }}
                            >
                                Thêm IP / Dải CIDR
                            </Button>
                        </Space>
                    </div>
                    <Table
                        rowKey="id"
                        columns={ruleColumns}
                        dataSource={rules}
                        loading={loading}
                        pagination={{ pageSize: 10 }}
                    />
                </div>
            ),
        },
        {
            key: 'requests',
            label: (
                <Badge count={pendingCount} offset={[8, 0]}>
                    <span>
                        <MailOutlined className="mr-1.5" />
                        Yêu cầu duyệt từ IP lạ
                    </span>
                </Badge>
            ),
            children: (
                <Table
                    rowKey="id"
                    columns={requestColumns}
                    dataSource={requests}
                    loading={loading}
                    pagination={{ pageSize: 10 }}
                />
            ),
        },
        {
            key: 'users',
            label: (
                <span>
                    <UserOutlined className="mr-1.5" />
                    Tài khoản ngoại lệ & Email Staff
                </span>
            ),
            children: (
                <div>
                    <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
                        <Alert
                            type="info"
                            showIcon
                            className="flex-1"
                            message="Tài khoản thuộc Role trong danh sách ngoại lệ (ADMIN, CNTT) tự động được vào từ IP lạ. Các tài khoản thuộc Role nhận Email cần có Email trong hồ sơ Staff để nhận thư phê duyệt."
                        />
                        <Input.Search
                            allowClear
                            placeholder="Tìm tên, username, mã NV, email..."
                            className="w-72"
                            value={userSearch}
                            onChange={(e) => setUserSearch(e.target.value)}
                            onSearch={(val) => loadAllData(val)}
                        />
                    </div>
                    <Table
                        rowKey="id"
                        columns={userColumns}
                        dataSource={users}
                        loading={loading}
                        pagination={{ pageSize: 10 }}
                    />
                </div>
            ),
        },
        {
            key: 'settings',
            label: (
                <span>
                    <SettingOutlined className="mr-1.5" />
                    Cấu hình hạ tầng & Email SMTP
                </span>
            ),
            children: (
                <Row gutter={[16, 16]}>
                    <Col xs={24} lg={15}>
                        <Card title="Cấu hình kiểm soát IP & Ngoại lệ" size="small">
                            <Form form={settingsForm} layout="vertical" onFinish={handleSaveSettings}>
                                <Form.Item
                                    name="IP_ACCESS_RESTRICTION_ENABLED"
                                    label="Công tắc bật giới hạn truy cập theo danh sách IP tĩnh"
                                    valuePropName="checked"
                                >
                                    <Switch checkedChildren="ĐANG BẬT" unCheckedChildren="ĐANG TẮT" />
                                </Form.Item>

                                <Row gutter={12}>
                                    <Col xs={24} md={12}>
                                        <Form.Item
                                            name="IP_ACCESS_PROXY_MODE"
                                            label="Hạ tầng mạng / Cách đọc IP thật"
                                        >
                                            <Select
                                                options={[
                                                    { label: 'Nginx (X-Real-IP / X-Forwarded-For)', value: 'NGINX' },
                                                    { label: 'Cloudflare (CF-Connecting-IP)', value: 'CLOUDFLARE' },
                                                    { label: 'Custom Header (IIS / LB)', value: 'CUSTOM_HEADER' },
                                                    { label: 'Trực tiếp (Không qua Proxy)', value: 'DIRECT' },
                                                ]}
                                            />
                                        </Form.Item>
                                    </Col>
                                    <Col xs={24} md={12}>
                                        <Form.Item
                                            name="IP_ACCESS_TEMP_DURATION_HOURS"
                                            label="Thời hạn duyệt tạm thời mặc định (giờ)"
                                        >
                                            <InputNumber min={1} max={720} className="!w-full" />
                                        </Form.Item>
                                    </Col>
                                </Row>

                                {watchProxyMode === 'CUSTOM_HEADER' && (
                                    <Form.Item
                                        name="IP_ACCESS_CUSTOM_HEADER_NAME"
                                        label="Tên Header chứa IP thật"
                                    >
                                        <Input placeholder="x-forwarded-for" />
                                    </Form.Item>
                                )}

                                <Form.Item
                                    name="IP_ACCESS_TRUSTED_PROXIES"
                                    label="Danh sách IP Reverse Proxy tin cậy (cách nhau bởi dấu phẩy)"
                                >
                                    <Input placeholder="127.0.0.1, ::1" />
                                </Form.Item>

                                <Row gutter={12}>
                                    <Col xs={24} md={12}>
                                        <Form.Item
                                            name="IP_ACCESS_BYPASS_ROLES"
                                            label="Các Role được ngoại lệ truy cập từ IP lạ"
                                        >
                                            <Select
                                                mode="multiple"
                                                options={roles.map((r) => ({ label: `${r.code} - ${r.name}`, value: r.code }))}
                                            />
                                        </Form.Item>
                                    </Col>
                                    <Col xs={24} md={12}>
                                        <Form.Item
                                            name="IP_ACCESS_APPROVER_ROLES"
                                            label="Các Role nhận Email & phê duyệt IP lạ"
                                        >
                                            <Select
                                                mode="multiple"
                                                options={roles.map((r) => ({ label: `${r.code} - ${r.name}`, value: r.code }))}
                                            />
                                        </Form.Item>
                                    </Col>
                                </Row>

                                <Form.Item
                                    name="IP_ACCESS_FALLBACK_EMAILS"
                                    label="Email dự phòng nhận yêu cầu duyệt IP (cách nhau bởi dấu phẩy)"
                                >
                                    <Input placeholder="cntt@benhvien.vn, admin@benhvien.vn" />
                                </Form.Item>

                                <Form.Item
                                    name="IP_ACCESS_REQUEST_AUTH_MODE"
                                    label="Chế độ xác thực khi gửi yêu cầu duyệt IP lạ"
                                >
                                    <Select
                                        options={[
                                            { label: 'Bắt buộc Username + Password + Email đúng với Staff.email', value: 'REQUIRE_ACCOUNT_AND_EMAIL' },
                                            { label: 'Form mở (Họ tên + Lý do)', value: 'OPEN_FORM' },
                                        ]}
                                    />
                                </Form.Item>

                                <Row gutter={12}>
                                    <Col xs={24} md={12}>
                                        <Form.Item
                                            name="IP_ACCESS_ADMIN_REQUIRE_EMAIL_OTP"
                                            label="Bắt buộc OTP Email khi ADMIN/CNTT vào từ IP lạ"
                                            valuePropName="checked"
                                        >
                                            <Switch />
                                        </Form.Item>
                                    </Col>
                                    <Col xs={24} md={12}>
                                        <Form.Item
                                            name="IP_ACCESS_ALLOW_SHARE_ROUTES"
                                            label="Giữ mở các đường dẫn chia sẻ công khai (/share)"
                                            valuePropName="checked"
                                        >
                                            <Switch />
                                        </Form.Item>
                                    </Col>
                                </Row>

                                <Button type="primary" htmlType="submit" icon={<SaveOutlined />} loading={savingSettings}>
                                    Lưu cấu hình
                                </Button>
                            </Form>
                        </Card>
                    </Col>

                    <Col xs={24} lg={9}>
                        <Card title="Trạng thái máy chủ gửi Email (SMTP)" size="small" className="mb-4">
                            {smtp?.configured ? (
                                <Alert
                                    type="success"
                                    showIcon
                                    message="Đã cấu hình SMTP"
                                    description={
                                        <div className="text-xs space-y-1 mt-1">
                                            <div>Host: <strong>{smtp.host}:{smtp.port}</strong></div>
                                            <div>Tài khoản: <strong>{smtp.user}</strong></div>
                                            <div>Người gửi: <strong>{smtp.from}</strong></div>
                                        </div>
                                    }
                                />
                            ) : (
                                <Alert
                                    type="warning"
                                    showIcon
                                    message="Chưa cấu hình SMTP trong tệp .env"
                                    description="Cần bổ sung SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASS, SMTP_FROM trong .env trên máy chủ để gửi Email phê duyệt."
                                />
                            )}

                            <div className="mt-4">
                                <Text strong className="block mb-1">
                                    Danh sách Email đang nhận yêu cầu duyệt ({approverEmails.length}):
                                </Text>
                                {approverEmails.length > 0 ? (
                                    <div className="flex flex-wrap gap-1 mb-4">
                                        {approverEmails.map((em) => (
                                            <Tag key={em} color="blue">{em}</Tag>
                                        ))}
                                    </div>
                                ) : (
                                    <Text type="danger" className="block text-xs mb-4">
                                        Chưa có Email nào trong Staff.email của ADMIN/CNTT hoặc Email dự phòng!
                                    </Text>
                                )}

                                <Text strong className="block mb-1">Gửi thử Email kiểm tra SMTP:</Text>
                                <Space.Compact className="w-full">
                                    <Input
                                        placeholder="Nhập email nhận thử..."
                                        value={testEmailAddr}
                                        onChange={(e) => setTestEmailAddr(e.target.value)}
                                    />
                                    <Button
                                        type="primary"
                                        icon={<SendOutlined />}
                                        loading={sendingTestMail}
                                        onClick={handleSendTestEmail}
                                    >
                                        Gửi thử
                                    </Button>
                                </Space.Compact>
                            </div>
                        </Card>
                    </Col>
                </Row>
            ),
        },
        {
            key: 'logs',
            label: `Nhật ký an ninh (${logs.length})`,
            children: (
                <Table
                    rowKey="id"
                    columns={logColumns}
                    dataSource={logs}
                    loading={loading}
                    pagination={{ pageSize: 15 }}
                />
            ),
        },
    ];

    return (
        <Layout className="min-h-screen bg-slate-50">
            <Content className="p-6 max-w-[98%] mx-auto w-full">
                <Breadcrumb
                    className="mb-4"
                    items={[{ title: 'Quản trị' }, { title: 'Kiểm soát truy cập theo IP tĩnh' }]}
                />

                {policy?.emergencyDisabled && (
                    <Alert
                        type="warning"
                        showIcon
                        className="mb-4"
                        message="Chế độ tắt khẩn cấp IP_ACCESS_EMERGENCY_DISABLE=true đang được bật trong biến môi trường .env"
                    />
                )}

                <Card className="mb-5 shadow-sm">
                    <div className="flex flex-wrap items-center justify-between gap-4">
                        <div>
                            <Title level={4} className="!m-0 flex items-center gap-2">
                                {policy?.enabled ? (
                                    <LockOutlined className="text-red-600" />
                                ) : (
                                    <UnlockOutlined className="text-emerald-600" />
                                )}
                                Kiểm soát truy cập theo địa chỉ IP tĩnh & Duyệt qua Email
                            </Title>
                            <Text type="secondary">
                                IP hiện tại của bạn: <Tag className="font-mono">{currentIp || '...'}</Tag> • Hạ tầng đọc IP:{' '}
                                <Tag color="cyan">{policy?.proxyMode || 'NGINX'}</Tag>
                            </Text>
                        </div>

                        <Space size="middle">
                            <div className="flex items-center gap-2 bg-slate-50 border border-slate-200 rounded-lg px-3 py-1.5">
                                <Text strong>Chế độ khóa IP:</Text>
                                <Switch
                                    checked={Boolean(policy?.enabled)}
                                    loading={togglingEnabled}
                                    checkedChildren="ĐANG BẬT"
                                    unCheckedChildren="ĐANG TẮT"
                                    onChange={handleQuickToggleRestriction}
                                />
                            </div>
                            <Button icon={<ReloadOutlined />} onClick={() => loadAllData(userSearch)}>
                                Làm mới
                            </Button>
                        </Space>
                    </div>

                    <Row gutter={[16, 16]} className="mt-4">
                        <Col xs={12} md={6}>
                            <Statistic title="IP hợp lệ đang bật" value={activeRuleCount} />
                        </Col>
                        <Col xs={12} md={6}>
                            <Statistic
                                title="Yêu cầu chờ duyệt"
                                value={pendingCount}
                                styles={pendingCount > 0 ? { content: { color: '#d97706' } } : undefined}
                            />
                        </Col>
                        <Col xs={12} md={6}>
                            <Statistic title="Email nhận phê duyệt" value={approverEmails.length} />
                        </Col>
                        <Col xs={12} md={6}>
                            <Statistic
                                title="Trạng thái SMTP"
                                value={smtp?.configured ? 'Sẵn sàng' : 'Chưa cấu hình'}
                                styles={{ content: { color: smtp?.configured ? '#16a34a' : '#dc2626', fontSize: 18 } }}
                            />
                        </Col>
                    </Row>
                </Card>

                <Card className="shadow-sm">
                    <Tabs type="card" items={tabItems} />
                </Card>

                <Modal
                    title="Thêm địa chỉ IP tĩnh / Dải CIDR được phép truy cập"
                    open={addModalOpen}
                    onCancel={() => setAddModalOpen(false)}
                    footer={null}
                    destroyOnHidden
                >
                    <Form form={addRuleForm} layout="vertical" onFinish={handleAddRuleSubmit}>
                        <Form.Item
                            name="ipListText"
                            label="Địa chỉ IP hoặc CIDR (có thể nhập nhiều dòng)"
                            rules={[{ required: true, message: 'Vui lòng nhập ít nhất 1 IP hoặc CIDR' }]}
                        >
                            <TextArea
                                rows={3}
                                placeholder={'Ví dụ:\n123.18.206.22\n192.168.1.0/24'}
                                className="font-mono"
                            />
                        </Form.Item>
                        <Form.Item
                            name="label"
                            label="Tên gợi nhớ / Địa điểm"
                            rules={[{ required: true, message: 'Vui lòng nhập tên/mô tả' }]}
                        >
                            <Input placeholder="Ví dụ: Đường truyền cáp quang chính Bệnh viện" />
                        </Form.Item>
                        <Row gutter={12}>
                            <Col span={watchRuleType === 'TEMPORARY' ? 12 : 24}>
                                <Form.Item name="ruleType" label="Thời hạn áp dụng" initialValue="PERMANENT">
                                    <Select
                                        options={[
                                            { label: 'IP tĩnh vĩnh viễn', value: 'PERMANENT' },
                                            { label: 'Tạm thời (tự hết hạn)', value: 'TEMPORARY' },
                                        ]}
                                    />
                                </Form.Item>
                            </Col>
                            {watchRuleType === 'TEMPORARY' && (
                                <Col span={12}>
                                    <Form.Item name="tempHours" label="Số giờ hiệu lực" initialValue={24}>
                                        <InputNumber min={1} max={720} className="!w-full" />
                                    </Form.Item>
                                </Col>
                            )}
                        </Row>
                        <Form.Item name="note" label="Ghi chú thêm (không bắt buộc)">
                            <Input placeholder="Ghi chú chi tiết..." />
                        </Form.Item>
                        <div className="flex justify-end gap-2">
                            <Button onClick={() => setAddModalOpen(false)}>Hủy</Button>
                            <Button type="primary" htmlType="submit" loading={submittingRule}>
                                Lưu IP vào danh sách
                            </Button>
                        </div>
                    </Form>
                </Modal>
            </Content>
        </Layout>
    );
}

