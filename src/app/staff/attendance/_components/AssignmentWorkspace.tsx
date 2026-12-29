'use client';

import React, { useState, useEffect, useCallback, useMemo } from 'react';
import {
    Tabs,
    Table,
    Button,
    Tag,
    Form,
    Input,
    Select,
    DatePicker,
    TimePicker,
    Upload,
    Alert,
    Space,
    Tooltip,
    Popconfirm,
    Checkbox,
    message,
    Empty,
    Badge,
    Card,
    Modal,
    Popover,
} from 'antd';
import {
    PlusOutlined,
    EditOutlined,
    DeleteOutlined,
    UploadOutlined,
    FileExcelOutlined,
    CheckCircleOutlined,
    ExclamationCircleOutlined,
    PaperClipOutlined,
    SwapOutlined,
    UserAddOutlined,
    ReloadOutlined,
    ClockCircleOutlined,
    ArrowLeftOutlined,
    SearchOutlined,
    SaveOutlined,
    CalendarOutlined,
} from '@ant-design/icons';
import dayjs, { Dayjs } from 'dayjs';
import { useAuth } from '@/contexts/AuthContext';
import { useAttendance } from '../AttendanceContext';

const { RangePicker } = DatePicker;

interface StaffOption {
    id: string;
    ma_nv: string;
    ho_ten: string;
    ma_khoa: string;
    ten_khoa: string;
    chuc_vu?: string;
    chuc_danh?: string;
    trinh_do?: string;
}

interface MemberDraft {
    staffId: string;
    ma_nv: string;
    ho_ten: string;
    ma_khoa: string;
    ten_khoa: string;
    chuc_vu?: string;
    chuc_danh?: string;
    trinh_do?: string;
    dutyStation?: string | null;
    applicableMonths?: string[] | null;
    startDate?: string | null;
    endDate?: string | null;
    note?: string | null;
}

const ASSIGNMENT_TYPE_OPTIONS = [
    {
        value: 'DAY_ATTENDANCE',
        label: 'Giờ hành chính tại Khoa nhận (VD: Khám bệnh KKB - tối vẫn trực Khoa gốc)',
        shortLabel: 'Giờ hành chính (Công/Độc hại/Thêm giờ)',
        color: 'blue',
    },
    {
        value: 'DUTY_ONLY',
        label: 'Trực tăng cường tại Khoa nhận (VD: Trực Cấp cứu - ngày vẫn làm Khoa gốc)',
        shortLabel: 'Trực tăng cường',
        color: 'volcano',
    },
    {
        value: 'FULL_SECONDMENT',
        label: 'Biệt phái toàn phần (Cả Công hành chính lẫn Trực tại Khoa nhận)',
        shortLabel: 'Biệt phái toàn phần',
        color: 'purple',
    },
];

const SESSION_SCOPE_OPTIONS = [
    { value: 'FULL_DAY', label: 'Cả ngày hành chính (mặc định)' },
    { value: 'MORNING', label: 'Chỉ buổi Sáng' },
    { value: 'AFTERNOON', label: 'Chỉ buổi Chiều' },
    { value: 'DUTY', label: 'Theo ca trực phân công' },
];

const DAYS_OF_WEEK_OPTIONS = [
    { label: 'T2', value: 1 },
    { label: 'T3', value: 2 },
    { label: 'T4', value: 3 },
    { label: 'T5', value: 4 },
    { label: 'T6', value: 5 },
    { label: 'T7', value: 6 },
    { label: 'CN', value: 0 },
];

function parseClientMonths(raw: unknown): string[] | null {
    if (!raw) return null;
    let arr: unknown[] = [];
    if (Array.isArray(raw)) arr = raw;
    else if (typeof raw === 'string') {
        const t = raw.trim();
        if (!t) return null;
        try {
            const p = JSON.parse(t);
            arr = Array.isArray(p) ? p : t.split(',');
        } catch {
            arr = t.split(',');
        }
    }
    const cleaned = Array.from(new Set(arr.map(v => String(v || '').trim()).filter(v => /^\d{4}-\d{2}$/.test(v)))).sort();
    return cleaned.length > 0 ? cleaned : null;
}

function enumerateMonthOptions(range: [Dayjs, Dayjs] | null | undefined): Array<{ value: string; label: string }> {
    if (!range || !range[0] || !range[1]) return [];
    let cur = range[0].startOf('month');
    const end = range[1].startOf('month');
    const list: Array<{ value: string; label: string }> = [];
    let guard = 0;
    while ((cur.isBefore(end, 'month') || cur.isSame(end, 'month')) && guard < 24) {
        list.push({
            value: cur.format('YYYY-MM'),
            label: `Tháng ${cur.month() + 1}${range[0].year() !== range[1].year() ? `/${cur.year()}` : ''}`,
        });
        cur = cur.add(1, 'month');
        guard++;
    }
    return list;
}

function formatMonthsDisplay(months: string[] | null | undefined): string {
    if (!months || months.length === 0) return 'Cả đợt QĐ';
    const years = new Set(months.map(m => m.slice(0, 4)));
    if (years.size === 1) {
        return `Tháng ${months.map(m => parseInt(m.slice(5, 7), 10)).join(', ')}`;
    }
    return months.map(m => `T${parseInt(m.slice(5, 7), 10)}/${m.slice(0, 4)}`).join(', ');
}

export const AssignmentWorkspace: React.FC<{ initialTab?: 'INBOUND' | 'OUTBOUND' }> = ({
    initialTab = 'INBOUND',
}) => {
    const { user } = useAuth();
    const { selectedDept, selectedDate, matrixData, fetchData: refreshMatrixData } = useAttendance();
    const selectedDeptName = matrixData?.ten_khoa || selectedDept;
    const monthYear = selectedDate.format('YYYY-MM');

    const [viewMode, setViewMode] = useState<'LIST' | 'FORM'>('LIST');
    const [activeTab, setActiveTab] = useState<'INBOUND' | 'OUTBOUND'>(initialTab);
    const [loading, setLoading] = useState(false);
    const [decisions, setDecisions] = useState<any[]>([]);
    const [conflictSummaryById, setConflictSummaryById] = useState<Record<string, any>>({});

    // Bộ lọc danh sách QĐ
    const [listSearch, setListSearch] = useState('');
    const [listStatusFilter, setListStatusFilter] = useState<string>('ALL');

    // Form Tạo / Sửa QĐ
    const [editingDecision, setEditingDecision] = useState<any | null>(null);
    const [submitting, setSubmitting] = useState(false);
    const [form] = Form.useForm();

    // Bảng chọn nhân viên toàn viện (checked rồi thêm)
    const [staffOptions, setStaffOptions] = useState<StaffOption[]>([]);
    const [departments, setDepartments] = useState<Array<{ ma_khoa: string; ten_khoa: string }>>([]);
    const [pickerSearch, setPickerSearch] = useState('');
    const [pickerDeptFilter, setPickerDeptFilter] = useState<string>('ALL');
    const [pickerTitleFilter, setPickerTitleFilter] = useState<string>('ALL');
    const [checkedStaffIds, setCheckedStaffIds] = useState<string[]>([]);

    // Danh sách thành viên đã chọn trong QĐ
    const [memberDrafts, setMemberDrafts] = useState<MemberDraft[]>([]);
    const [attachmentInfo, setAttachmentInfo] = useState<{ url: string; name: string } | null>(null);
    const [uploadingFile, setUploadingFile] = useState(false);
    const [importingExcel, setImportingExcel] = useState(false);
    const [importUnmatched, setImportUnmatched] = useState<Array<{ rowNumber: number; rawValue: string; reason: string }>>([]);

    const getBasePath = () => {
        if (typeof window !== 'undefined') {
            const parts = window.location.pathname.split('/staff');
            return parts.length > 1 ? parts[0] : '';
        }
        return '';
    };

    const isSuperAdminOrTCCB = useMemo(() => {
        if (!user) return false;
        const maKhoa = (user.ma_khoa || '').toUpperCase();
        return user.role === 'ADMIN' || user.role === 'TCCB' || ['TCCB', 'TC_CB', 'P02'].includes(maKhoa);
    }, [user]);

    const isLeader = useMemo(() => {
        if (!user) return false;
        if (isSuperAdminOrTCCB) return true;
        if (user.userLevel === 'LEVEL_1_BGD' || user.userLevel === 'LEVEL_2_LEADER') return true;
        if (user.isDeptLeader || user.isManager) return true;
        const cv = (user.chuc_vu || user.chuc_vu_code || '').toLowerCase();
        return cv.includes('trưởng') || cv.includes('phó') || cv.includes('phụ trách') || cv.includes('tổ trưởng');
    }, [user, isSuperAdminOrTCCB]);

    const canManageDept = isLeader && (isSuperAdminOrTCCB || user?.ma_khoa === selectedDept);

    useEffect(() => {
        setActiveTab(initialTab);
    }, [initialTab]);

    const fetchDecisions = useCallback(async () => {
        if (!selectedDept) return;
        setLoading(true);
        try {
            const basePath = getBasePath();
            const res = await fetch(`${basePath}/api/staff/attendance/assignments?ma_khoa=${selectedDept}&direction=ALL`);
            const data = await res.json();
            if (!res.ok) throw new Error(data.error || 'Lỗi tải danh sách Quyết định');
            setDecisions(data.decisions || []);
            setConflictSummaryById(data.conflictSummaryById || {});
        } catch (err: any) {
            message.error(err.message || 'Không thể tải danh sách Quyết định');
        } finally {
            setLoading(false);
        }
    }, [selectedDept]);

    const fetchStaffOptions = useCallback(async () => {
        if (!isLeader || staffOptions.length > 0) return;
        try {
            const basePath = getBasePath();
            const res = await fetch(`${basePath}/api/staff/attendance/assignments?mode=staff-options`);
            if (!res.ok) return;
            const data = await res.json();
            setStaffOptions(data.staffOptions || []);
            setDepartments(data.departments || []);
        } catch (err) {
            console.error('Lỗi tải danh sách cán bộ:', err);
        }
    }, [isLeader, staffOptions.length]);

    useEffect(() => {
        fetchDecisions();
        fetchStaffOptions();
    }, [fetchDecisions, fetchStaffOptions]);

    const filterDecisionRows = useCallback(
        (list: any[]) => {
            const kw = listSearch.trim().toLowerCase();
            return list.filter(d => {
                if (listStatusFilter !== 'ALL' && d.status !== listStatusFilter) return false;
                if (!kw) return true;
                const matchHeader =
                    (d.decisionNumber || '').toLowerCase().includes(kw) ||
                    (d.title || '').toLowerCase().includes(kw) ||
                    (d.targetDept?.ten_khoa || '').toLowerCase().includes(kw);
                if (matchHeader) return true;
                return (d.members || []).some(
                    (m: any) =>
                        (m.staff?.ho_ten || '').toLowerCase().includes(kw) ||
                        (m.staff?.ma_nv || '').toLowerCase().includes(kw) ||
                        (m.dutyStation || '').toLowerCase().includes(kw)
                );
            });
        },
        [listSearch, listStatusFilter]
    );

    const inboundDecisions = useMemo(
        () => filterDecisionRows(decisions.filter(d => d.targetDeptCode === selectedDept)),
        [decisions, selectedDept, filterDecisionRows]
    );

    const outboundDecisions = useMemo(
        () =>
            filterDecisionRows(
                decisions.filter(d => d.targetDeptCode !== selectedDept && d.members?.some((m: any) => m.homeDeptCode === selectedDept))
            ),
        [decisions, selectedDept, filterDecisionRows]
    );

    const pendingOutboundAckCount = useMemo(
        () =>
            decisions.filter(
                d =>
                    d.targetDeptCode !== selectedDept &&
                    d.status === 'ACTIVE' &&
                    d.members?.some((m: any) => m.homeDeptCode === selectedDept && !m.homeDeptAckAt)
            ).length,
        [decisions, selectedDept]
    );

    const watchedTargetDept = Form.useWatch('targetDeptCode', form) || selectedDept;
    const watchedType = Form.useWatch('assignmentType', form) || 'DAY_ATTENDANCE';
    const watchedDateRange = Form.useWatch('dateRange', form) as [Dayjs, Dayjs] | null | undefined;

    const decisionMonthOptions = useMemo(() => enumerateMonthOptions(watchedDateRange), [watchedDateRange]);

    const memberDraftIdSet = useMemo(() => new Set(memberDrafts.map(m => m.staffId)), [memberDrafts]);

    const titleFilterOptions = useMemo(() => {
        const set = new Set<string>();
        for (const s of staffOptions) {
            const label = s.trinh_do || s.chuc_danh || '';
            if (label) set.add(label);
        }
        return Array.from(set).sort();
    }, [staffOptions]);

    // Danh sách nhân viên toàn viện hiển thị trong bảng Checkbox
    const hospitalPickerRows = useMemo(() => {
        const kw = pickerSearch.trim().toLowerCase();
        return staffOptions.filter(s => {
            if (s.ma_khoa === watchedTargetDept) return false;
            if (pickerDeptFilter !== 'ALL' && s.ma_khoa !== pickerDeptFilter) return false;
            if (pickerTitleFilter !== 'ALL' && (s.trinh_do || s.chuc_danh || '') !== pickerTitleFilter) return false;
            if (!kw) return true;
            return (
                (s.ho_ten || '').toLowerCase().includes(kw) ||
                (s.ma_nv || '').toLowerCase().includes(kw) ||
                (s.ten_khoa || '').toLowerCase().includes(kw) ||
                (s.chuc_danh || '').toLowerCase().includes(kw) ||
                (s.trinh_do || '').toLowerCase().includes(kw)
            );
        });
    }, [staffOptions, watchedTargetDept, pickerDeptFilter, pickerTitleFilter, pickerSearch]);

    const openCreateForm = () => {
        setEditingDecision(null);
        setMemberDrafts([]);
        setCheckedStaffIds([]);
        setPickerSearch('');
        setPickerDeptFilter('ALL');
        setPickerTitleFilter('ALL');
        setAttachmentInfo(null);
        setImportUnmatched([]);

        const monthStart = dayjs(`${monthYear}-01`);
        const monthEnd = monthStart.endOf('month');

        form.setFieldsValue({
            decisionNumber: '',
            title: '',
            issuedDate: dayjs(),
            targetDeptCode: selectedDept,
            assignmentType: 'DAY_ATTENDANCE',
            sessionScope: 'FULL_DAY',
            dateRange: [monthStart, monthEnd],
            timeRange: [dayjs('07:00', 'HH:mm'), dayjs('17:00', 'HH:mm')],
            daysOfWeek: [],
            status: 'ACTIVE',
            note: '',
        });
        setViewMode('FORM');
    };

    const openEditForm = (dec: any) => {
        setEditingDecision(dec);
        setCheckedStaffIds([]);
        setPickerSearch('');
        setPickerDeptFilter('ALL');
        setPickerTitleFilter('ALL');
        setImportUnmatched([]);
        setAttachmentInfo(
            dec.attachmentUrl ? { url: dec.attachmentUrl, name: dec.attachmentName || 'File QĐ đính kèm' } : null
        );

        let parsedDays: number[] = [];
        if (dec.daysOfWeek) {
            try {
                const raw = JSON.parse(dec.daysOfWeek);
                if (Array.isArray(raw)) parsedDays = raw;
            } catch {}
        }

        const drafts: MemberDraft[] = (dec.members || []).map((m: any) => ({
            staffId: m.staffId,
            ma_nv: m.staff?.ma_nv || '',
            ho_ten: m.staff?.ho_ten || '',
            ma_khoa: m.homeDeptCode,
            ten_khoa: m.homeDept?.ten_khoa || m.homeDeptCode,
            chuc_vu: m.staff?.chuc_vu_ref?.name || '',
            chuc_danh: m.staff?.chuc_danh_ref?.name || '',
            trinh_do: m.staff?.trinh_do_ref?.name || '',
            dutyStation: m.dutyStation || null,
            applicableMonths: parseClientMonths(m.applicableMonths),
            startDate: m.startDate || null,
            endDate: m.endDate || null,
            note: m.note || null,
        }));
        setMemberDrafts(drafts);

        form.setFieldsValue({
            decisionNumber: dec.decisionNumber,
            title: dec.title,
            issuedDate: dec.issuedDate ? dayjs(dec.issuedDate) : null,
            targetDeptCode: dec.targetDeptCode,
            assignmentType: dec.assignmentType,
            sessionScope: dec.sessionScope || 'FULL_DAY',
            dateRange: dec.startDate && dec.endDate ? [dayjs(dec.startDate), dayjs(dec.endDate)] : null,
            timeRange:
                dec.startTime && dec.endTime
                    ? [dayjs(dec.startTime, 'HH:mm'), dayjs(dec.endTime, 'HH:mm')]
                    : null,
            daysOfWeek: parsedDays,
            status: dec.status,
            note: dec.note || '',
        });
        setViewMode('FORM');
    };

    const addStaffIdsToDrafts = (ids: string[]) => {
        if (ids.length === 0) return;
        const map = new Map(staffOptions.map(s => [s.id, s]));
        const newDrafts: MemberDraft[] = [];
        for (const id of ids) {
            const st = map.get(id);
            if (!st || memberDraftIdSet.has(id)) continue;
            newDrafts.push({
                staffId: st.id,
                ma_nv: st.ma_nv,
                ho_ten: st.ho_ten,
                ma_khoa: st.ma_khoa,
                ten_khoa: st.ten_khoa,
                chuc_vu: st.chuc_vu,
                chuc_danh: st.chuc_danh,
                trinh_do: st.trinh_do,
                dutyStation: null,
                applicableMonths: null,
                startDate: null,
                endDate: null,
                note: null,
            });
        }
        if (newDrafts.length > 0) {
            setMemberDrafts(prev => [...prev, ...newDrafts]);
            message.success(`Đã thêm ${newDrafts.length} cán bộ vào danh sách Quyết định!`);
        }
        setCheckedStaffIds(prev => prev.filter(id => !ids.includes(id)));
    };

    const handleUploadDecisionFile = async (file: File) => {
        setUploadingFile(true);
        try {
            const fd = new FormData();
            fd.append('file', file);
            const basePath = getBasePath();
            const res = await fetch(`${basePath}/api/staff/attendance/assignments/upload`, {
                method: 'POST',
                body: fd,
            });
            const data = await res.json();
            if (!res.ok) throw new Error(data.error || 'Tải tệp thất bại');
            setAttachmentInfo({ url: data.url, name: data.name });
            message.success(`Đã đính kèm tệp ${data.name}`);
        } catch (err: any) {
            message.error(err.message || 'Lỗi tải tệp đính kèm');
        } finally {
            setUploadingFile(false);
        }
        return false;
    };

    const handleImportExcelMembers = async (file: File) => {
        setImportingExcel(true);
        setImportUnmatched([]);
        try {
            const fd = new FormData();
            fd.append('file', file);
            fd.append('targetDeptCode', watchedTargetDept);
            if (watchedDateRange?.[0]) fd.append('defaultStartDate', watchedDateRange[0].format('YYYY-MM-DD'));
            if (watchedDateRange?.[1]) fd.append('defaultEndDate', watchedDateRange[1].format('YYYY-MM-DD'));

            const basePath = getBasePath();
            const res = await fetch(`${basePath}/api/staff/attendance/assignments/import-preview`, {
                method: 'POST',
                body: fd,
            });
            const data = await res.json();
            if (!res.ok) throw new Error(data.error || 'Import Excel thất bại');

            const matched: any[] = data.matched || [];
            setImportUnmatched(data.unmatched || []);
            setMemberDrafts(prev => {
                const existing = new Set(prev.map(p => p.staffId));
                const additions = matched
                    .filter(m => !existing.has(m.staffId))
                    .map(m => ({
                        staffId: m.staffId,
                        ma_nv: m.ma_nv,
                        ho_ten: m.ho_ten,
                        ma_khoa: m.ma_khoa,
                        ten_khoa: m.ten_khoa,
                        chuc_vu: m.chuc_vu || '',
                        chuc_danh: m.chuc_danh || '',
                        trinh_do: m.trinh_do || '',
                        dutyStation: m.dutyStation || null,
                        applicableMonths: parseClientMonths(m.applicableMonths),
                        startDate: m.startDate || null,
                        endDate: m.endDate || null,
                        note: m.note || null,
                    }));
                return [...prev, ...additions];
            });

            message.success(`Đã nhận diện ${matched.length} cán bộ từ file Excel!`);
        } catch (err: any) {
            message.error(err.message || 'Lỗi đọc file Excel');
        } finally {
            setImportingExcel(false);
        }
        return false;
    };

    const handleResolveConflicts = async (decisionId: string, mode: 'TRANSFER' | 'CLEAR_HOME') => {
        try {
            const basePath = getBasePath();
            const res = await fetch(`${basePath}/api/staff/attendance/assignments/${decisionId}`, {
                method: 'PATCH',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ action: 'RESOLVE_CONFLICTS', mode }),
            });
            const data = await res.json();
            if (!res.ok) throw new Error(data.error || 'Xử lý chuyển giao thất bại');
            message.success(data.message);
            await fetchDecisions();
            refreshMatrixData();
        } catch (err: any) {
            message.error(err.message || 'Lỗi khi xử lý chuyển giao');
        }
    };

    const handleSaveDecision = async () => {
        try {
            const values = await form.validateFields();
            if (memberDrafts.length === 0) {
                message.warning('Vui lòng chọn ít nhất 1 cán bộ vào danh sách Quyết định!');
                return;
            }

            const dateRange: [Dayjs, Dayjs] | null = values.dateRange || null;
            const timeRange: [Dayjs, Dayjs] | null = values.timeRange || null;

            const payload = {
                decisionNumber: values.decisionNumber,
                title: values.title,
                issuedDate: values.issuedDate ? values.issuedDate.format('YYYY-MM-DD') : null,
                targetDeptCode: values.targetDeptCode,
                assignmentType: values.assignmentType,
                sessionScope: values.sessionScope || (values.assignmentType === 'DUTY_ONLY' ? 'DUTY' : 'FULL_DAY'),
                startDate: dateRange?.[0] ? dateRange[0].format('YYYY-MM-DD') : null,
                endDate: dateRange?.[1] ? dateRange[1].format('YYYY-MM-DD') : null,
                startTime: timeRange?.[0] ? timeRange[0].format('HH:mm') : null,
                endTime: timeRange?.[1] ? timeRange[1].format('HH:mm') : null,
                daysOfWeek: values.daysOfWeek && values.daysOfWeek.length > 0 ? values.daysOfWeek : null,
                attachmentUrl: attachmentInfo?.url || null,
                attachmentName: attachmentInfo?.name || null,
                status: values.status,
                note: values.note || null,
                members: memberDrafts.map(m => ({
                    staffId: m.staffId,
                    dutyStation: m.dutyStation || null,
                    applicableMonths: m.applicableMonths && m.applicableMonths.length > 0 ? m.applicableMonths : null,
                    startDate: m.startDate || null,
                    endDate: m.endDate || null,
                    note: m.note || null,
                })),
            };

            setSubmitting(true);
            const basePath = getBasePath();
            const url = editingDecision
                ? `${basePath}/api/staff/attendance/assignments/${editingDecision.id}`
                : `${basePath}/api/staff/attendance/assignments`;
            const method = editingDecision ? 'PATCH' : 'POST';

            const res = await fetch(url, {
                method,
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(payload),
            });
            const data = await res.json();
            if (!res.ok) throw new Error(data.error || 'Lưu Quyết định thất bại');

            message.success(data.message || 'Đã lưu Quyết định thành công');
            setViewMode('LIST');
            await fetchDecisions();
            refreshMatrixData();

            const cs = data.conflictSummary;
            const totalConf = (cs?.attendanceConflictsCount || 0) + (cs?.dutyConflictsCount || 0);
            if (totalConf > 0 && data.decision?.id) {
                Modal.confirm({
                    title: '⚠️ Phát hiện ngày công/trực đã lỡ chấm trước ở Khoa gốc!',
                    content: (
                        <div className="text-xs space-y-2 py-1 text-slate-700">
                            <p>
                                Trong các tháng hiệu lực của QĐ này, hệ thống phát hiện{' '}
                                <b>{cs.attendanceConflictsCount} ngày công</b> và{' '}
                                <b>{cs.dutyConflictsCount} ca trực</b> đã chấm trước tại Khoa gốc (VD: {cs.sampleDates?.join(', ')}).
                            </p>
                            <p className="text-blue-700 font-medium">
                                Bạn có muốn tự động chuyển giao các ngày này sang cho <b>{selectedDeptName}</b> quản lý ngay không?
                            </p>
                        </div>
                    ),
                    okText: 'Chuyển giao sang Khoa nhận',
                    cancelText: 'Để tôi kiểm tra sau',
                    onOk: () => handleResolveConflicts(data.decision.id, 'TRANSFER'),
                });
            }
        } catch (err: any) {
            if (err?.errorFields) return;
            message.error(err.message || 'Lỗi khi lưu Quyết định');
        } finally {
            setSubmitting(false);
        }
    };

    const handleDeleteDecision = async (id: string) => {
        try {
            const basePath = getBasePath();
            const res = await fetch(`${basePath}/api/staff/attendance/assignments/${id}`, { method: 'DELETE' });
            const data = await res.json();
            if (!res.ok) throw new Error(data.error || 'Xóa/Hủy QĐ thất bại');
            message.success(data.message);
            await fetchDecisions();
            refreshMatrixData();
        } catch (err: any) {
            message.error(err.message || 'Lỗi thao tác');
        }
    };

    const handleAckOutbound = async (decisionId: string) => {
        try {
            const basePath = getBasePath();
            const res = await fetch(`${basePath}/api/staff/attendance/assignments/${decisionId}`, {
                method: 'PATCH',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ action: 'ACK', homeDeptCode: selectedDept }),
            });
            const data = await res.json();
            if (!res.ok) throw new Error(data.error || 'Xác nhận thất bại');
            message.success(data.message);
            await fetchDecisions();
            refreshMatrixData();
        } catch (err: any) {
            message.error(err.message || 'Lỗi xác nhận');
        }
    };

    const toggleMemberMonth = (staffId: string, monthStr: string) => {
        const allMonthValues = decisionMonthOptions.map(o => o.value);
        setMemberDrafts(prev =>
            prev.map(item => {
                if (item.staffId !== staffId) return item;
                const current = item.applicableMonths;
                let next: string[] | null;

                if (!current || current.length === 0) {
                    // Đang là "Cả đợt" -> click 1 tháng để CHỈ ĐỊNH duy nhất tháng đó
                    next = [monthStr];
                } else if (current.includes(monthStr)) {
                    const filtered = current.filter(m => m !== monthStr);
                    next = filtered.length > 0 ? filtered : null;
                } else {
                    const merged = [...current, monthStr].sort();
                    next = allMonthValues.length > 0 && merged.length === allMonthValues.length ? null : merged;
                }

                return { ...item, applicableMonths: next };
            })
        );
    };

    const basePath = getBasePath();

    const renderStatusTag = (dec: any) => {
        if (dec.status === 'CANCELLED') return <Tag color="default">Đã hủy</Tag>;
        if (dec.status === 'DRAFT' || !dec.startDate || !dec.endDate) {
            return (
                <Tooltip title="Quyết định đang Nháp hoặc chưa nhập Từ ngày - Đến ngày nên nhân sự CHƯA xuất hiện trên bảng chấm công/trực">
                    <Tag color="gold" icon={<ClockCircleOutlined />}>Nháp (Chưa nhập thời gian)</Tag>
                </Tooltip>
            );
        }
        return <Tag color="success" icon={<CheckCircleOutlined />}>Đang hiệu lực</Tag>;
    };

    const decisionColumns = (isOutboundView: boolean): any[] => [
        {
            title: 'Quyết định',
            key: 'decision',
            width: 240,
            render: (_: any, rec: any) => (
                <div className="space-y-1">
                    <div className="flex items-center gap-1.5 flex-wrap">
                        <span className="font-bold text-slate-800">{rec.decisionNumber}</span>
                        {renderStatusTag(rec)}
                    </div>
                    <div className="text-xs text-slate-700 font-medium">{rec.title}</div>
                    {rec.issuedDate && (
                        <div className="text-[11px] text-slate-400">
                            Ngày ký: {dayjs(rec.issuedDate).format('DD/MM/YYYY')}
                        </div>
                    )}
                    {rec.attachmentUrl && (
                        <a
                            href={`${basePath}${rec.attachmentUrl}`}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 text-[11px] text-blue-600 hover:underline font-medium"
                        >
                            <PaperClipOutlined /> {rec.attachmentName || 'Xem file QĐ'}
                        </a>
                    )}
                </div>
            ),
        },
        {
            title: 'Loại nhiệm vụ & Thời gian',
            key: 'scope',
            width: 230,
            render: (_: any, rec: any) => {
                const typeOpt = ASSIGNMENT_TYPE_OPTIONS.find(t => t.value === rec.assignmentType);
                return (
                    <div className="space-y-1 text-xs">
                        <Tag color={typeOpt?.color || 'default'} className="m-0 font-semibold">
                            {typeOpt?.shortLabel || rec.assignmentType}
                        </Tag>
                        {isOutboundView && (
                            <div className="text-slate-700">
                                Đến khoa: <b className="text-blue-700">{rec.targetDept?.ten_khoa || rec.targetDeptCode}</b>
                            </div>
                        )}
                        {rec.startDate && rec.endDate ? (
                            <div className="font-semibold text-emerald-700">
                                📅 {dayjs(rec.startDate).format('DD/MM/YYYY')} → {dayjs(rec.endDate).format('DD/MM/YYYY')}
                            </div>
                        ) : (
                            <div className="text-amber-600 italic">Chưa thiết lập khoảng ngày</div>
                        )}
                        {(rec.startTime || rec.endTime) && (
                            <div className="text-[11px] text-slate-500">
                                ⏰ {rec.startTime || '--:--'} - {rec.endTime || '--:--'}
                            </div>
                        )}
                    </div>
                );
            },
        },
        {
            title: 'Danh sách BS / ĐD (Phòng khám & Tháng chỉ định)',
            key: 'members',
            render: (_: any, rec: any) => {
                const list = isOutboundView
                    ? (rec.members || []).filter((m: any) => m.homeDeptCode === selectedDept)
                    : rec.members || [];
                return (
                    <div className="space-y-1.5">
                        <div className="text-[11px] text-slate-500 font-medium">
                            Tổng: <b>{list.length}</b> cán bộ
                        </div>
                        <div className="flex flex-wrap gap-1.5">
                            {list.map((m: any) => {
                                const months = parseClientMonths(m.applicableMonths);
                                const monthText = months ? formatMonthsDisplay(months) : null;
                                const customRange =
                                    m.startDate && m.endDate
                                        ? `${dayjs(m.startDate).format('DD/MM')}-${dayjs(m.endDate).format('DD/MM')}`
                                        : null;
                                return (
                                    <Tag key={m.id} className="m-0 text-[11px] bg-slate-50 border-slate-300 py-0.5">
                                        <b>{m.staff?.ho_ten}</b>
                                        {!isOutboundView && (
                                            <span className="text-slate-500 ml-1">({m.homeDept?.ten_khoa || m.homeDeptCode})</span>
                                        )}
                                        {m.dutyStation && (
                                            <span className="text-indigo-700 font-semibold ml-1">· {m.dutyStation}</span>
                                        )}
                                        {monthText && (
                                            <span className="text-blue-700 font-bold ml-1">[{monthText}]</span>
                                        )}
                                        {customRange && (
                                            <span className="text-emerald-700 font-medium ml-1">({customRange})</span>
                                        )}
                                        {m.homeDeptAckAt ? (
                                            <span className="text-emerald-600 ml-1" title={`Khoa gốc xác nhận bởi ${m.homeDeptAckBy}`}>✓</span>
                                        ) : (
                                            <span className="text-amber-600 ml-1" title="Khoa gốc chưa bấm xác nhận nắm thông tin">•</span>
                                        )}
                                    </Tag>
                                );
                            })}
                        </div>
                    </div>
                );
            },
        },
        {
            title: 'Thao tác',
            key: 'actions',
            width: 190,
            align: 'center' as const,
            render: (_: any, rec: any) => {
                const cs = conflictSummaryById[rec.id];
                const conflictTotal = (cs?.attendanceConflictsCount || 0) + (cs?.dutyConflictsCount || 0);
                const unackedCount = isOutboundView
                    ? (rec.members || []).filter((m: any) => m.homeDeptCode === selectedDept && !m.homeDeptAckAt).length
                    : 0;

                return (
                    <Space orientation="vertical" size={4} className="w-full">
                        {isOutboundView && unackedCount > 0 && isLeader && (
                            <Button
                                type="primary"
                                size="small"
                                icon={<CheckCircleOutlined />}
                                onClick={() => handleAckOutbound(rec.id)}
                                className="w-full bg-emerald-600 hover:bg-emerald-500 text-xs"
                            >
                                Xác nhận đã biết
                            </Button>
                        )}
                        {isOutboundView && unackedCount === 0 && (
                            <Tag color="green" className="m-0 text-[11px]">✓ Khoa đã nắm thông tin</Tag>
                        )}

                        {!isOutboundView && canManageDept && (
                            <>
                                {conflictTotal > 0 && (
                                    <Popconfirm
                                        title={`Chuyển giao ${conflictTotal} ngày công/trực?`}
                                        description={`Có ${cs.attendanceConflictsCount} công & ${cs.dutyConflictsCount} trực khoa gốc đã chấm trước. Chuyển giao sang ${selectedDeptName}?`}
                                        onConfirm={() => handleResolveConflicts(rec.id, 'TRANSFER')}
                                        okText="Chuyển giao ngay"
                                        cancelText="Hủy"
                                    >
                                        <Button
                                            size="small"
                                            type="primary"
                                            danger
                                            icon={<ExclamationCircleOutlined />}
                                            className="w-full text-xs"
                                        >
                                            Chuyển giao {conflictTotal} ô trùng
                                        </Button>
                                    </Popconfirm>
                                )}
                                <div className="flex items-center justify-center gap-1.5">
                                    <Button
                                        size="small"
                                        icon={<EditOutlined />}
                                        onClick={() => openEditForm(rec)}
                                        className="text-xs"
                                    >
                                        Sửa / Gia hạn
                                    </Button>
                                    <Popconfirm
                                        title="Xóa / Hủy Quyết định này?"
                                        description="Nếu đã có dữ liệu chấm công/trực gắn với QĐ, hệ thống sẽ chuyển sang ĐÃ HỦY để bảo toàn lịch sử."
                                        onConfirm={() => handleDeleteDecision(rec.id)}
                                        okText="Đồng ý"
                                        cancelText="Đóng"
                                    >
                                        <Button size="small" danger icon={<DeleteOutlined />} />
                                    </Popconfirm>
                                </div>
                            </>
                        )}
                    </Space>
                );
            },
        },
    ];

    // =========================================================================
    // MÀN HÌNH 2: TẠO / CHỈNH SỬA QUYẾT ĐỊNH TOÀN TRANG (FULL WORKSPACE)
    // =========================================================================
    if (viewMode === 'FORM') {
        return (
            <div className="space-y-4">
                {/* Thanh thao tác đầu trang */}
                <div className="bg-blue-50/70 border border-blue-200 rounded-lg px-4 py-2.5 flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-3">
                        <Button icon={<ArrowLeftOutlined />} onClick={() => setViewMode('LIST')}>
                            Quay lại Danh sách
                        </Button>
                        <div>
                            <div className="font-bold text-slate-800 text-sm">
                                {editingDecision
                                    ? `Cập nhật Quyết định: ${editingDecision.decisionNumber}`
                                    : 'Lập Quyết Định Điều Động / Tăng Cường Mới'}
                            </div>
                            <div className="text-[11px] text-slate-500">
                                Chọn khung thời gian QĐ, tích chọn danh sách nhân viên toàn viện (hoặc Import Excel) và chỉ định tháng cho từng bác sĩ/điều dưỡng.
                            </div>
                        </div>
                    </div>
                    <Button
                        type="primary"
                        icon={<SaveOutlined />}
                        loading={submitting}
                        onClick={handleSaveDecision}
                        className="bg-blue-600 hover:bg-blue-500 font-semibold"
                    >
                        {editingDecision ? 'Lưu thay đổi Quyết định' : `Lưu Quyết định (${memberDrafts.length} người)`}
                    </Button>
                </div>

                {/* PHẦN A: THÔNG TIN CHUNG CỦA QUYẾT ĐỊNH */}
                <Card
                    size="small"
                    title={<span className="font-bold text-slate-800 text-sm">1. Thông tin chung & Thời gian Quyết định</span>}
                    className="border-slate-200"
                >
                    <Form form={form} layout="vertical" size="middle">
                        <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
                            <Form.Item
                                label="Số Quyết định"
                                name="decisionNumber"
                                rules={[{ required: true, message: 'Vui lòng nhập Số QĐ' }]}
                            >
                                <Input placeholder="VD: 128/QĐ-BVĐKLS" />
                            </Form.Item>
                            <Form.Item label="Ngày ký Quyết định" name="issuedDate">
                                <DatePicker className="w-full" format="DD/MM/YYYY" placeholder="Chọn ngày ký" />
                            </Form.Item>
                            <Form.Item
                                label="Khoa / Phòng tiếp nhận"
                                name="targetDeptCode"
                                rules={[{ required: true, message: 'Chọn khoa tiếp nhận' }]}
                            >
                                <Select
                                    disabled={!isSuperAdminOrTCCB}
                                    showSearch
                                    optionFilterProp="label"
                                    options={departments.map(d => ({ value: d.ma_khoa, label: `${d.ten_khoa} (${d.ma_khoa})` }))}
                                />
                            </Form.Item>
                            <Form.Item label="Trạng thái kích hoạt" name="status">
                                <Select
                                    options={[
                                        { value: 'ACTIVE', label: '🟢 Hiệu lực ngay (khi đủ ngày)' },
                                        { value: 'DRAFT', label: '🟡 Lưu Nháp (chưa hiển thị)' },
                                        ...(editingDecision ? [{ value: 'CANCELLED', label: '⛔ Đã hủy QĐ' }] : []),
                                    ]}
                                />
                            </Form.Item>
                        </div>

                        <div className="grid grid-cols-1 md:grid-cols-12 gap-3">
                            <Form.Item
                                label="Tên / Trích yếu Quyết định"
                                name="title"
                                className="md:col-span-6"
                                rules={[{ required: true, message: 'Vui lòng nhập trích yếu QĐ' }]}
                            >
                                <Input placeholder="VD: V/v phân công BS/ĐD thực hiện nghĩa vụ khám bệnh tại Khoa Khám bệnh Quý I" />
                            </Form.Item>
                            <Form.Item
                                label="Loại nhiệm vụ (Phạm vi bảng chấm)"
                                name="assignmentType"
                                className="md:col-span-4"
                                rules={[{ required: true }]}
                            >
                                <Select options={ASSIGNMENT_TYPE_OPTIONS.map(o => ({ value: o.value, label: o.label }))} />
                            </Form.Item>
                            <Form.Item label="Buổi / Hình thức ca" name="sessionScope" className="md:col-span-2">
                                <Select options={SESSION_SCOPE_OPTIONS} />
                            </Form.Item>
                        </div>

                        <div className="grid grid-cols-1 md:grid-cols-12 gap-3 items-start bg-slate-50 p-3 rounded-lg border border-slate-200">
                            <Form.Item
                                label="Thời gian hiệu lực QĐ (Từ ngày – Đến ngày)"
                                name="dateRange"
                                className="mb-0 md:col-span-4"
                                extra={
                                    <span className="text-[11px] text-amber-700">
                                        * Nhập đủ ngày (VD: cả Quý 1) để tự sinh các tháng chỉ định bên dưới.
                                    </span>
                                }
                            >
                                <RangePicker className="w-full" format="DD/MM/YYYY" placeholder={['Từ ngày', 'Đến ngày']} />
                            </Form.Item>
                            <Form.Item label="Khung giờ (tùy chọn)" name="timeRange" className="mb-0 md:col-span-2">
                                <TimePicker.RangePicker className="w-full" format="HH:mm" placeholder={['Vào', 'Ra']} />
                            </Form.Item>
                            <Form.Item label="Thứ lặp (bỏ trống = mọi ngày)" name="daysOfWeek" className="mb-0 md:col-span-3">
                                <Checkbox.Group options={DAYS_OF_WEEK_OPTIONS} />
                            </Form.Item>
                            <div className="md:col-span-3 space-y-2">
                                <div>
                                    <label className="block text-xs font-medium text-slate-700 mb-1">File QĐ đính kèm</label>
                                    <div className="flex items-center gap-1.5 flex-wrap">
                                        <Upload beforeUpload={handleUploadDecisionFile} showUploadList={false} accept=".pdf,.jpg,.jpeg,.png,.doc,.docx">
                                            <Button icon={<UploadOutlined />} loading={uploadingFile} size="small">
                                                Tải file QĐ
                                            </Button>
                                        </Upload>
                                        {attachmentInfo && (
                                            <Tag closable onClose={() => setAttachmentInfo(null)} color="blue" className="m-0 text-xs">
                                                📎 {attachmentInfo.name}
                                            </Tag>
                                        )}
                                    </div>
                                </div>
                                <Form.Item name="note" className="mb-0">
                                    <Input size="small" placeholder="Ghi chú chung QĐ..." />
                                </Form.Item>
                            </div>
                        </div>
                    </Form>
                </Card>

                {/* PHẦN B: DANH SÁCH NHÂN VIÊN TOÀN VIỆN (TICK CHECKBOX ĐỂ THÊM) + IMPORT EXCEL */}
                <Card
                    size="small"
                    className="border-blue-200"
                    title={
                        <div className="flex flex-wrap items-center justify-between gap-2">
                            <span className="font-bold text-slate-800 text-sm flex items-center gap-1.5">
                                <UserAddOutlined className="text-blue-600" />
                                2. Chọn Nhân viên Toàn viện (Tích checkbox để thêm vào QĐ)
                            </span>
                            <Space size="small" wrap>
                                <Upload beforeUpload={handleImportExcelMembers} showUploadList={false} accept=".xlsx,.xls">
                                    <Button
                                        size="small"
                                        icon={<FileExcelOutlined className="text-emerald-600" />}
                                        loading={importingExcel}
                                        className="border-emerald-300 text-emerald-700 hover:bg-emerald-50 font-semibold"
                                    >
                                        Import nhanh từ Excel danh sách QĐ
                                    </Button>
                                </Upload>
                                <Button
                                    type="primary"
                                    size="small"
                                    icon={<PlusOutlined />}
                                    disabled={checkedStaffIds.length === 0}
                                    onClick={() => addStaffIdsToDrafts(checkedStaffIds)}
                                    className="bg-blue-600 font-semibold"
                                >
                                    Thêm ({checkedStaffIds.length}) cán bộ đã tích
                                </Button>
                            </Space>
                        </div>
                    }
                >
                    <div className="space-y-2.5">
                        {importUnmatched.length > 0 && (
                            <Alert
                                type="warning"
                                showIcon
                                closable
                                onClose={() => setImportUnmatched([])}
                                title={`Có ${importUnmatched.length} dòng trong file Excel không khớp được:`}
                                description={
                                    <ul className="text-[11px] list-disc pl-4 max-h-24 overflow-y-auto m-0">
                                        {importUnmatched.map((u, i) => (
                                            <li key={i}>
                                                Dòng {u.rowNumber} ({u.rawValue}): {u.reason}
                                            </li>
                                        ))}
                                    </ul>
                                }
                            />
                        )}

                        <div className="grid grid-cols-1 md:grid-cols-12 gap-2">
                            <div className="md:col-span-5">
                                <Input
                                    value={pickerSearch}
                                    onChange={e => setPickerSearch(e.target.value)}
                                    allowClear
                                    prefix={<SearchOutlined className="text-slate-400" />}
                                    placeholder="Tìm theo Họ tên, Mã NV, Khoa, Trình độ..."
                                />
                            </div>
                            <div className="md:col-span-4">
                                <Select
                                    value={pickerDeptFilter}
                                    onChange={setPickerDeptFilter}
                                    showSearch
                                    optionFilterProp="label"
                                    className="w-full"
                                    options={[
                                        { value: 'ALL', label: '-- Tất cả Khoa / Phòng công tác --' },
                                        ...departments
                                            .filter(d => d.ma_khoa !== watchedTargetDept)
                                            .map(d => ({ value: d.ma_khoa, label: `${d.ten_khoa} (${d.ma_khoa})` })),
                                    ]}
                                />
                            </div>
                            <div className="md:col-span-3">
                                <Select
                                    value={pickerTitleFilter}
                                    onChange={setPickerTitleFilter}
                                    showSearch
                                    optionFilterProp="label"
                                    className="w-full"
                                    options={[
                                        { value: 'ALL', label: '-- Tất cả Trình độ / Chức danh --' },
                                        ...titleFilterOptions.map(t => ({ value: t, label: t })),
                                    ]}
                                />
                            </div>
                        </div>

                        <Table
                            dataSource={hospitalPickerRows}
                            rowKey="id"
                            size="small"
                            bordered
                            pagination={{ pageSize: 8, showSizeChanger: true, pageSizeOptions: ['8', '15', '30', '50'], showTotal: total => `Tổng ${total} cán bộ phù hợp` }}
                            rowSelection={{
                                type: 'checkbox',
                                preserveSelectedRowKeys: true,
                                selectedRowKeys: checkedStaffIds,
                                onChange: keys => setCheckedStaffIds(keys.map(String)),
                                getCheckboxProps: (rec: StaffOption) => ({
                                    disabled: memberDraftIdSet.has(rec.id),
                                }),
                            }}
                            columns={[
                                { title: 'Mã NV', dataIndex: 'ma_nv', width: 95, className: 'font-mono text-xs' },
                                {
                                    title: 'Họ và Tên',
                                    dataIndex: 'ho_ten',
                                    render: (val: string, r: StaffOption) => (
                                        <span className="font-semibold text-slate-800 text-xs">{val}</span>
                                    ),
                                },
                                {
                                    title: 'Trình độ / Chức danh',
                                    key: 'title',
                                    width: 210,
                                    render: (_: any, r: StaffOption) => (
                                        <span className="text-xs text-slate-600">
                                            {[r.trinh_do, r.chuc_danh, r.chuc_vu].filter(Boolean).join(' · ') || '-'}
                                        </span>
                                    ),
                                },
                                {
                                    title: 'Khoa / Phòng công tác',
                                    dataIndex: 'ten_khoa',
                                    width: 220,
                                    render: (val: string) => <Tag color="default" className="m-0 text-xs">{val}</Tag>,
                                },
                                {
                                    title: 'Trạng thái',
                                    width: 115,
                                    align: 'center' as const,
                                    render: (_: any, r: StaffOption) =>
                                        memberDraftIdSet.has(r.id) ? (
                                            <Tag color="green" className="m-0 text-[11px]">✓ Đã trong QĐ</Tag>
                                        ) : (
                                            <Button
                                                size="small"
                                                type="link"
                                                onClick={() => addStaffIdsToDrafts([r.id])}
                                                className="text-xs p-0 font-semibold"
                                            >
                                                + Thêm nhanh
                                            </Button>
                                        ),
                                },
                            ]}
                        />
                    </div>
                </Card>

                {/* PHẦN C: DANH SÁCH ĐÃ CHỌN & CHỈ ĐỊNH PHÒNG KHÁM + THÁNG TỪNG NGƯỜI */}
                <Card
                    size="small"
                    className="border-emerald-200"
                    title={
                        <div className="flex flex-wrap items-center justify-between gap-2">
                            <span className="font-bold text-slate-800 text-sm">
                                3. Danh sách BS / Điều dưỡng trong Quyết định ({memberDrafts.length} người) — Chỉ định Phòng khám & Tháng áp dụng
                            </span>
                            {memberDrafts.length > 0 && (
                                <Button
                                    size="small"
                                    onClick={() =>
                                        setMemberDrafts(prev => prev.map(m => ({ ...m, applicableMonths: null })))
                                    }
                                >
                                    Đặt lại tất cả: Cả đợt QĐ
                                </Button>
                            )}
                        </div>
                    }
                >
                    <Table
                        dataSource={memberDrafts}
                        rowKey="staffId"
                        size="small"
                        bordered
                        pagination={false}
                        locale={{
                            emptyText: (
                                <Empty
                                    image={Empty.PRESENTED_IMAGE_SIMPLE}
                                    description="Chưa có cán bộ nào. Vui lòng tích chọn từ Bảng Toàn viện ở trên hoặc Import từ Excel QĐ."
                                />
                            ),
                        }}
                        columns={[
                            {
                                title: 'STT',
                                width: 48,
                                align: 'center' as const,
                                render: (_: any, __: any, idx: number) => idx + 1,
                            },
                            {
                                title: 'Phòng khám / Vị trí',
                                width: 185,
                                render: (_: any, r: MemberDraft) => (
                                    <Input
                                        size="small"
                                        placeholder="VD: Ngoại TK - LN"
                                        value={r.dutyStation || ''}
                                        onChange={e =>
                                            setMemberDrafts(prev =>
                                                prev.map(item =>
                                                    item.staffId === r.staffId
                                                        ? { ...item, dutyStation: e.target.value || null }
                                                        : item
                                                )
                                            )
                                        }
                                    />
                                ),
                            },
                            {
                                title: 'Họ và Tên / Trình độ / Khoa gốc',
                                key: 'staff',
                                width: 250,
                                render: (_: any, r: MemberDraft) => (
                                    <div>
                                        <div className="font-semibold text-xs text-slate-800">{r.ho_ten}</div>
                                        <div className="text-[11px] text-slate-500">
                                            {r.ma_nv}
                                            {r.trinh_do || r.chuc_danh ? ` · ${r.trinh_do || r.chuc_danh}` : ''} ·{' '}
                                            <b className="text-slate-700">{r.ten_khoa}</b>
                                        </div>
                                    </div>
                                ),
                            },
                            {
                                title: (
                                    <div>
                                        <span>Tháng chỉ định trong Quyết định</span>
                                        <span className="block text-[10px] font-normal text-slate-400">
                                            (Không tích tháng lẻ = đi cả đợt QĐ như người khác)
                                        </span>
                                    </div>
                                ),
                                key: 'months',
                                render: (_: any, r: MemberDraft) => {
                                    const isWholePeriod = !r.applicableMonths || r.applicableMonths.length === 0;
                                    const allOptions = [...decisionMonthOptions];
                                    if (r.applicableMonths) {
                                        for (const ym of r.applicableMonths) {
                                            if (!allOptions.some(o => o.value === ym)) {
                                                allOptions.push({
                                                    value: ym,
                                                    label: `Tháng ${parseInt(ym.slice(5, 7), 10)}/${ym.slice(0, 4)}`,
                                                });
                                            }
                                        }
                                        allOptions.sort((a, b) => a.value.localeCompare(b.value));
                                    }

                                    return (
                                        <div className="flex flex-wrap items-center gap-1.5">
                                            <Tag
                                                color={isWholePeriod ? 'green' : 'default'}
                                                onClick={() =>
                                                    setMemberDrafts(prev =>
                                                        prev.map(item =>
                                                            item.staffId === r.staffId
                                                                ? { ...item, applicableMonths: null }
                                                                : item
                                                        )
                                                    )
                                                }
                                                className="cursor-pointer m-0 text-xs select-none font-semibold"
                                            >
                                                {isWholePeriod ? '✓ Cả đợt QĐ' : 'Cả đợt QĐ'}
                                            </Tag>

                                            {allOptions.map(opt => {
                                                const active = Boolean(r.applicableMonths?.includes(opt.value));
                                                return (
                                                    <Checkbox
                                                        key={opt.value}
                                                        checked={active}
                                                        onChange={() => toggleMemberMonth(r.staffId, opt.value)}
                                                        className={`text-xs px-1.5 py-0.5 rounded border ${
                                                            active
                                                                ? 'border-blue-400 bg-blue-50 font-bold text-blue-700'
                                                                : 'border-slate-200 text-slate-600'
                                                        }`}
                                                    >
                                                        {opt.label}
                                                    </Checkbox>
                                                );
                                            })}
                                        </div>
                                    );
                                },
                            },
                            {
                                title: 'Ngày lẻ / Ghi chú',
                                width: 150,
                                align: 'center' as const,
                                render: (_: any, r: MemberDraft) => {
                                    const hasCustomDates = Boolean(r.startDate && r.endDate);
                                    return (
                                        <Popover
                                            trigger="click"
                                            title="Cắt ngày lẻ & Ghi chú riêng"
                                            content={
                                                <div className="w-64 space-y-2">
                                                    <div>
                                                        <label className="text-xs font-medium text-slate-600 block mb-1">
                                                            Khoảng ngày riêng (tùy chọn):
                                                        </label>
                                                        <RangePicker
                                                            size="small"
                                                            className="w-full"
                                                            format="DD/MM/YYYY"
                                                            value={
                                                                r.startDate && r.endDate
                                                                    ? [dayjs(r.startDate), dayjs(r.endDate)]
                                                                    : null
                                                            }
                                                            onChange={vals =>
                                                                setMemberDrafts(prev =>
                                                                    prev.map(item =>
                                                                        item.staffId === r.staffId
                                                                            ? {
                                                                                  ...item,
                                                                                  startDate: vals?.[0]
                                                                                      ? vals[0].format('YYYY-MM-DD')
                                                                                      : null,
                                                                                  endDate: vals?.[1]
                                                                                      ? vals[1].format('YYYY-MM-DD')
                                                                                      : null,
                                                                              }
                                                                            : item
                                                                    )
                                                                )
                                                            }
                                                        />
                                                    </div>
                                                    <div>
                                                        <label className="text-xs font-medium text-slate-600 block mb-1">
                                                            Ghi chú riêng:
                                                        </label>
                                                        <Input
                                                            size="small"
                                                            placeholder="Ghi chú..."
                                                            value={r.note || ''}
                                                            onChange={e =>
                                                                setMemberDrafts(prev =>
                                                                    prev.map(item =>
                                                                        item.staffId === r.staffId
                                                                            ? { ...item, note: e.target.value || null }
                                                                            : item
                                                                    )
                                                                )
                                                            }
                                                        />
                                                    </div>
                                                </div>
                                            }
                                        >
                                            <Button size="small" icon={<CalendarOutlined />} className="text-xs">
                                                {hasCustomDates
                                                    ? `${dayjs(r.startDate).format('DD/MM')}-${dayjs(r.endDate).format('DD/MM')}`
                                                    : 'Ngày lẻ / Ghi chú'}
                                            </Button>
                                        </Popover>
                                    );
                                },
                            },
                            {
                                title: '',
                                width: 46,
                                align: 'center' as const,
                                render: (_: any, r: MemberDraft) => (
                                    <Button
                                        size="small"
                                        danger
                                        type="text"
                                        icon={<DeleteOutlined />}
                                        onClick={() =>
                                            setMemberDrafts(prev => prev.filter(item => item.staffId !== r.staffId))
                                        }
                                    />
                                ),
                            },
                        ]}
                    />
                </Card>
            </div>
        );
    }

    // =========================================================================
    // MÀN HÌNH 1: TAB DANH SÁCH QUYẾT ĐỊNH
    // =========================================================================
    return (
        <div className="space-y-3">
            <Alert
                type="info"
                showIcon
                title="Quy tắc hiển thị theo Thời gian & Tháng chỉ định trong Quyết định"
                description={
                    <div className="text-xs text-slate-600 space-y-0.5">
                        <div>
                            • Nhân sự chỉ xuất hiện trên <b>Bảng Chấm Công</b> (QĐ Giờ hành chính) hoặc <b>Bảng Chấm Trực</b> (QĐ Trực tăng cường) của <b>{selectedDeptName}</b> khi QĐ đang <b>Hiệu lực</b>, có khoảng thời gian và khớp với <b>Tháng đang xem</b> (hỗ trợ chỉ định riêng từng người như <i>Tháng 1</i>, <i>Tháng 2, 3</i>...).
                        </div>
                    </div>
                }
            />

            <div className="flex flex-wrap items-center justify-between gap-2 bg-slate-50 border border-slate-200 rounded-lg p-2.5">
                <div className="flex flex-wrap items-center gap-2">
                    <Input
                        value={listSearch}
                        onChange={e => setListSearch(e.target.value)}
                        allowClear
                        prefix={<SearchOutlined className="text-slate-400" />}
                        placeholder="Tìm Số QĐ, trích yếu, tên BS/ĐD, phòng khám..."
                        className="w-72"
                    />
                    <Select
                        value={listStatusFilter}
                        onChange={setListStatusFilter}
                        className="w-44"
                        options={[
                            { value: 'ALL', label: 'Tất cả trạng thái' },
                            { value: 'ACTIVE', label: '🟢 Đang hiệu lực' },
                            { value: 'DRAFT', label: '🟡 Nháp' },
                            { value: 'CANCELLED', label: '⛔ Đã hủy' },
                        ]}
                    />
                    <Button icon={<ReloadOutlined />} onClick={fetchDecisions} loading={loading}>
                        Tải lại
                    </Button>
                </div>

                {canManageDept && (
                    <Button
                        type="primary"
                        icon={<PlusOutlined />}
                        onClick={openCreateForm}
                        className="bg-blue-600 hover:bg-blue-500 font-semibold"
                    >
                        + Lập Quyết Định / Chọn DS Toàn Viện
                    </Button>
                )}
            </div>

            <Tabs
                type="card"
                activeKey={activeTab}
                onChange={key => setActiveTab(key as 'INBOUND' | 'OUTBOUND')}
                items={[
                    {
                        key: 'INBOUND',
                        label: (
                            <span className="font-semibold">
                                📥 Tăng cường ĐẾN {selectedDeptName} ({inboundDecisions.length})
                            </span>
                        ),
                        children: (
                            <Table
                                columns={decisionColumns(false)}
                                dataSource={inboundDecisions}
                                rowKey="id"
                                loading={loading}
                                size="small"
                                bordered
                                pagination={{ pageSize: 10, hideOnSinglePage: true }}
                                locale={{
                                    emptyText: (
                                        <Empty
                                            description={`Chưa có Quyết định tăng cường nào đến ${selectedDeptName}`}
                                            image={Empty.PRESENTED_IMAGE_SIMPLE}
                                        />
                                    ),
                                }}
                            />
                        ),
                    },
                    {
                        key: 'OUTBOUND',
                        label: (
                            <span className="font-semibold flex items-center gap-1.5">
                                📤 Cán bộ {selectedDeptName} ĐI tăng cường ({outboundDecisions.length})
                                {pendingOutboundAckCount > 0 && <Badge count={pendingOutboundAckCount} size="small" />}
                            </span>
                        ),
                        children: (
                            <Table
                                columns={decisionColumns(true)}
                                dataSource={outboundDecisions}
                                rowKey="id"
                                loading={loading}
                                size="small"
                                bordered
                                pagination={{ pageSize: 10, hideOnSinglePage: true }}
                                locale={{
                                    emptyText: (
                                        <Empty
                                            description={`Hiện không có cán bộ nào của ${selectedDeptName} đang đi tăng cường theo Quyết định`}
                                            image={Empty.PRESENTED_IMAGE_SIMPLE}
                                        />
                                    ),
                                }}
                            />
                        ),
                    },
                ]}
            />
        </div>
    );
};

