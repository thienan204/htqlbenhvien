'use client';

import React, { useEffect, useMemo, useState } from 'react';
import {
    Alert,
    Button,
    Checkbox,
    Input,
    Modal,
    Radio,
    Spin,
    Table,
    Tag,
    message,
} from 'antd';
import {
    CheckCircleOutlined,
    ReloadOutlined,
    SendOutlined,
    TeamOutlined,
    UserSwitchOutlined,
} from '@ant-design/icons';
import { getBasePath } from '@/utils/config';
import {
    BulkAssigneeCandidate,
    DistributionStrategy,
    ExistingXmlErrorItem,
    PortalXmlErrorInput,
    distributeItemsToAssignees,
} from './distributeHelpers';

interface BulkDistributeXmlModalProps {
    open: boolean;
    onCancel: () => void;
    onSuccess: () => void;
    selectedRecords?: ExistingXmlErrorItem[];
    portalErrors?: PortalXmlErrorInput[];
}

interface BulkCandidatesResponse {
    todayStr: string;
    shiftName: string;
    shiftStartTimeStr?: string;
    isOfficeHours?: boolean;
    isWeekendOrHoliday: boolean;
    candidates: BulkAssigneeCandidate[];
}

type UnifiedDistributeItem =
    | { kind: 'EXISTING'; key: string; record: ExistingXmlErrorItem }
    | { kind: 'PORTAL'; key: string; record: PortalXmlErrorInput };

export default function BulkDistributeXmlModal({
    open,
    onCancel,
    onSuccess,
    selectedRecords = [],
    portalErrors = [],
}: BulkDistributeXmlModalProps) {
    const [loadingCandidates, setLoadingCandidates] = useState(false);
    const [submitting, setSubmitting] = useState(false);
    const [candidates, setCandidates] = useState<BulkAssigneeCandidate[]>([]);
    const [selectedStaffIds, setSelectedStaffIds] = useState<string[]>([]);
    const [shiftName, setShiftName] = useState<string>('');
    const [shiftStartTimeStr, setShiftStartTimeStr] = useState<string>('');
    const [todayStr, setTodayStr] = useState<string>('');
    const [strategy, setStrategy] = useState<DistributionStrategy>('BALANCED');
    const [commonNote, setCommonNote] = useState<string>('');

    const isPortalMode = portalErrors.length > 0;

    const workItems: UnifiedDistributeItem[] = useMemo(() => {
        if (isPortalMode) {
            return portalErrors.map((err, idx) => ({
                kind: 'PORTAL' as const,
                key: `portal_${idx}`,
                record: err,
            }));
        }
        return selectedRecords.map((err) => ({
            kind: 'EXISTING' as const,
            key: err.id,
            record: err,
        }));
    }, [isPortalMode, portalErrors, selectedRecords]);

    const fetchCandidates = async () => {
        setLoadingCandidates(true);
        try {
            const res = await fetch(
                `${getBasePath()}/api/error-management/it-requests/bulk?targetDepartment=CNTT`
            );
            if (!res.ok) {
                const err = await res.json().catch(() => ({}));
                throw new Error(err.error || 'Không tải được danh sách nhân viên');
            }
            const data: BulkCandidatesResponse = await res.json();
            setCandidates(data.candidates || []);
            setShiftName(data.shiftName || '');
            setShiftStartTimeStr(data.shiftStartTimeStr || '');
            setTodayStr(data.todayStr || '');

            const defaultIds = (data.candidates || [])
                .filter((c) => c.defaultChecked)
                .map((c) => c.id);
            setSelectedStaffIds(defaultIds);
        } catch (err: unknown) {
            const msg = err instanceof Error ? err.message : 'Lỗi tải danh sách nhân viên';
            message.error(msg);
        } finally {
            setLoadingCandidates(false);
        }
    };

    useEffect(() => {
        if (open) {
            fetchCandidates();
        } else {
            setCommonNote('');
        }
    }, [open]);

    const selectedCandidates = useMemo(
        () => candidates.filter((c) => selectedStaffIds.includes(c.id)),
        [candidates, selectedStaffIds]
    );

    const previewAssignments = useMemo(
        () => distributeItemsToAssignees(workItems, selectedCandidates, strategy),
        [workItems, selectedCandidates, strategy]
    );

    const assignedCountMap = useMemo(() => {
        const map = new Map<string, number>();
        previewAssignments.forEach((p) => {
            map.set(p.assigneeId, (map.get(p.assigneeId) || 0) + 1);
        });
        return map;
    }, [previewAssignments]);

    const handleToggleCandidate = (staffId: string, checked: boolean) => {
        setSelectedStaffIds((prev) =>
            checked ? (prev.includes(staffId) ? prev : [...prev, staffId]) : prev.filter((id) => id !== staffId)
        );
    };

    const handleConfirm = async () => {
        if (previewAssignments.length === 0) {
            message.warning('Vui lòng chọn ít nhất 1 nhân viên CNTT để chia việc');
            return;
        }

        setSubmitting(true);
        try {
            const payloadAssignments = previewAssignments.map((p) =>
                p.item.kind === 'EXISTING'
                    ? {
                          xmlErrorId: p.item.record.id,
                          assigneeId: p.assigneeId,
                          yeu_cau_khoa: commonNote.trim() || undefined,
                      }
                    : {
                          portalError: p.item.record,
                          assigneeId: p.assigneeId,
                          yeu_cau_khoa: commonNote.trim() || undefined,
                      }
            );

            const res = await fetch(`${getBasePath()}/api/error-management/it-requests/bulk`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    targetDepartment: 'CNTT',
                    assignments: payloadAssignments,
                }),
            });

            const data = await res.json();
            if (!res.ok) {
                throw new Error(data.error || 'Chia việc hàng loạt thất bại');
            }

            const summaryStr = Array.isArray(data.summaryByAssignee)
                ? data.summaryByAssignee
                      .map((s: { assigneeName: string; count: number }) => `${s.assigneeName}: ${s.count}`)
                      .join(' • ')
                : '';

            message.success(
                `Đã tạo & chia ${data.createdCount} yêu cầu (Chờ xử lý)${data.skippedCount > 0 ? `, bỏ qua ${data.skippedCount} hồ sơ đã gửi` : ''}${summaryStr ? ` — ${summaryStr}` : ''}`,
                6
            );
            onSuccess();
        } catch (err: unknown) {
            const msg = err instanceof Error ? err.message : 'Lỗi khi chia việc hàng loạt';
            message.error(msg);
        } finally {
            setSubmitting(false);
        }
    };

    const previewColumns = [
        {
            title: 'STT',
            key: 'idx',
            width: 55,
            render: (_: unknown, __: unknown, idx: number) => idx + 1,
        },
        {
            title: 'Mã LK / BN',
            key: 'codes',
            width: 150,
            render: (_: unknown, row: { item: UnifiedDistributeItem }) => {
                const rec = row.item.record;
                return (
                    <div className="text-xs">
                        <div className="font-semibold text-blue-700">{rec.ma_lk || '-'}</div>
                        {rec.ma_bn && <div className="text-slate-500">BN: {rec.ma_bn}</div>}
                    </div>
                );
            },
        },
        {
            title: 'Thông tin hồ sơ / Chi tiết lỗi',
            key: 'detail',
            render: (_: unknown, row: { item: UnifiedDistributeItem }) => {
                const rec = row.item.record;
                return (
                    <div className="text-xs">
                        {(rec.ho_ten || rec.ten_khoa || rec.ma_khoa) && (
                            <div className="font-medium text-slate-800 mb-0.5">
                                {rec.ho_ten || 'Hồ sơ XML'}{' '}
                                {(rec.ten_khoa || rec.ma_khoa) && (
                                    <Tag color="cyan" className="ml-1 text-[11px]">
                                        {rec.ten_khoa || rec.ma_khoa}
                                    </Tag>
                                )}
                            </div>
                        )}
                        <div className="text-red-700 line-clamp-2">{rec.chi_tiet_loi || '-'}</div>
                    </div>
                );
            },
        },
        {
            title: 'Người được chia (Chờ xử lý)',
            key: 'assigneeName',
            width: 190,
            render: (_: unknown, row: { assigneeName: string }) => (
                <Tag color="blue" className="font-medium m-0">
                    👤 {row.assigneeName}
                </Tag>
            ),
        },
    ];

    return (
        <Modal
            title={
                <div className="flex items-center gap-2">
                    <TeamOutlined className="text-blue-600" />
                    <span>
                        {isPortalMode
                            ? `Lưu & Chia việc ${workItems.length} lỗi XML từ Cổng BHYT`
                            : `Gửi CNTT & Chia việc hàng loạt (${workItems.length} hồ sơ)`}
                    </span>
                </div>
            }
            open={open}
            onCancel={onCancel}
            width={920}
            destroyOnHidden
            footer={[
                <Button key="cancel" onClick={onCancel} disabled={submitting}>
                    Hủy
                </Button>,
                <Button
                    key="submit"
                    type="primary"
                    icon={<SendOutlined />}
                    loading={submitting}
                    disabled={previewAssignments.length === 0 || loadingCandidates}
                    onClick={handleConfirm}
                    className="bg-blue-600 hover:bg-blue-700"
                >
                    Xác nhận chia {workItems.length} việc (Trạng thái: Chờ xử lý)
                </Button>,
            ]}
        >
            <div className="space-y-4">
                <Alert
                    type="info"
                    showIcon
                    title={
                        <span>
                            Hệ thống tự động chấm chọn <b>Kỹ thuật viên & Tổ trưởng đi làm ngày {todayStr || 'hôm nay'}</b>{' '}
                            {shiftName ? `(${shiftName}${shiftStartTimeStr ? ` • tính tồn từ ${shiftStartTimeStr}` : ''})` : ''}, bỏ chọn sẵn Lãnh đạo phòng & người nghỉ phép. Phiếu tạo ra sẽ ở trạng thái <b>Chờ xử lý</b> để nhân viên bấm tiếp nhận.
                        </span>
                    }
                />

                {/* Chọn nhân viên nhận việc */}
                <div className="border border-slate-200 rounded-xl p-3 bg-slate-50/70">
                    <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
                        <div className="font-semibold text-slate-800 flex items-center gap-1.5 text-sm">
                            <UserSwitchOutlined className="text-blue-600" />
                            <span>
                                Danh sách nhân viên CNTT nhận việc ({selectedStaffIds.length}/{candidates.length} người được chọn)
                            </span>
                        </div>
                        <div className="flex flex-wrap items-center gap-1.5">
                            <Button
                                size="small"
                                onClick={() =>
                                    setSelectedStaffIds(
                                        candidates.filter((c) => c.defaultChecked).map((c) => c.id)
                                    )
                                }
                            >
                                Mặc định đi làm hôm nay
                            </Button>
                            <Button
                                size="small"
                                onClick={() =>
                                    setSelectedStaffIds(
                                        candidates
                                            .filter((c) => !c.isSystemAccount && !c.isLeader)
                                            .map((c) => c.id)
                                    )
                                }
                            >
                                Tất cả KTV/Tổ trưởng
                            </Button>
                            <Button size="small" onClick={() => setSelectedStaffIds([])}>
                                Bỏ chọn hết
                            </Button>
                            <Button
                                size="small"
                                icon={<ReloadOutlined />}
                                onClick={fetchCandidates}
                                loading={loadingCandidates}
                            />
                        </div>
                    </div>

                    {loadingCandidates ? (
                        <div className="py-6 flex justify-center">
                            <Spin />
                        </div>
                    ) : (
                        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
                            {candidates.map((c) => {
                                const checked = selectedStaffIds.includes(c.id);
                                const plusCount = assignedCountMap.get(c.id) || 0;
                                return (
                                    <div
                                        key={c.id}
                                        onClick={() => handleToggleCandidate(c.id, !checked)}
                                        className={`cursor-pointer rounded-lg border p-2.5 transition-all select-none ${
                                            checked
                                                ? 'bg-white border-blue-400 ring-1 ring-blue-200 shadow-sm'
                                                : 'bg-slate-100/70 border-slate-200 opacity-75 hover:opacity-100'
                                        }`}
                                    >
                                        <div className="flex items-start justify-between gap-2">
                                            <div className="flex items-start gap-2 min-w-0">
                                                <Checkbox
                                                    checked={checked}
                                                    onClick={(e) => e.stopPropagation()}
                                                    onChange={(e) =>
                                                        handleToggleCandidate(c.id, e.target.checked)
                                                    }
                                                />
                                                <div className="min-w-0">
                                                    <div className="font-semibold text-xs text-slate-800 truncate">
                                                        {c.name}
                                                    </div>
                                                    <div className="flex flex-wrap items-center gap-1 mt-1">
                                                        <Tag
                                                            color={
                                                                c.isLeader
                                                                    ? 'purple'
                                                                    : c.isTeamLeader
                                                                      ? 'geekblue'
                                                                      : c.isSystemAccount
                                                                        ? 'default'
                                                                        : 'blue'
                                                            }
                                                            className="m-0 text-[10px] leading-tight px-1.5"
                                                        >
                                                            {c.roleLabel}
                                                        </Tag>
                                                        <Tag
                                                            color={
                                                                c.isWorkingToday
                                                                    ? 'success'
                                                                    : c.isSystemAccount
                                                                      ? 'default'
                                                                      : 'error'
                                                            }
                                                            className="m-0 text-[10px] leading-tight px-1.5"
                                                        >
                                                            {c.attendanceLabel}
                                                        </Tag>
                                                    </div>
                                                </div>
                                            </div>
                                            <div className="text-right shrink-0">
                                                <div className="text-[11px] text-slate-600">
                                                    Tồn trong ca: <b>{c.activeTicketCount}</b>
                                                </div>
                                                {typeof c.totalActiveTicketCount === 'number' && (
                                                    <div className="text-[10px] text-slate-400">
                                                        Tổng tồn: {c.totalActiveTicketCount}
                                                    </div>
                                                )}
                                                {plusCount > 0 && (
                                                    <div className="text-xs font-bold text-blue-600 mt-0.5">
                                                        +{plusCount} việc
                                                    </div>
                                                )}
                                            </div>
                                        </div>
                                    </div>
                                );
                            })}
                        </div>
                    )}
                </div>

                {/* Chế độ chia & Ghi chú chung */}
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                    <div className="border border-slate-200 rounded-xl p-3 bg-white">
                        <div className="text-xs font-semibold text-slate-700 mb-2">
                            Cách thức chia đều:
                        </div>
                        <Radio.Group
                            value={strategy}
                            onChange={(e) => setStrategy(e.target.value)}
                            className="flex flex-col gap-1.5"
                        >
                            <Radio value="BALANCED" className="text-xs">
                                <b>Cân bằng tải thông minh</b> (ưu tiên người đang ít việc tồn trong ca/ngày hiện tại hơn)
                            </Radio>
                            <Radio value="ROUND_ROBIN" className="text-xs">
                                <b>Chia đều vòng tròn</b> (chia số lượng bằng nhau trong lô này)
                            </Radio>
                        </Radio.Group>
                    </div>
                    <div className="border border-slate-200 rounded-xl p-3 bg-white">
                        <div className="text-xs font-semibold text-slate-700 mb-1.5">
                            Ghi chú / Yêu cầu xử lý chung (tùy chọn):
                        </div>
                        <Input.TextArea
                            rows={2}
                            value={commonNote}
                            onChange={(e) => setCommonNote(e.target.value)}
                            placeholder="Ví dụ: Lỗi hồ sơ XML cần rà soát xử lý trong ngày..."
                            className="text-xs"
                        />
                    </div>
                </div>

                {/* Bảng xem trước phân công */}
                <div>
                    <div className="flex items-center justify-between mb-2">
                        <span className="text-xs font-semibold text-slate-700 flex items-center gap-1.5">
                            <CheckCircleOutlined className="text-emerald-600" />
                            Xem trước phân công ({previewAssignments.length} hồ sơ)
                        </span>
                    </div>
                    <Table
                        size="small"
                        rowKey={(r) => r.item.key}
                        dataSource={previewAssignments}
                        columns={previewColumns}
                        pagination={{ pageSize: 6, showSizeChanger: false, size: 'small' }}
                        locale={{
                            emptyText:
                                'Hãy chọn ít nhất 1 nhân viên CNTT ở trên để xem trước phân công',
                        }}
                    />
                </div>
            </div>
        </Modal>
    );
}

