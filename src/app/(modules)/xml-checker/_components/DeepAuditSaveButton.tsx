'use client';

import React, { useState } from 'react';
import { Alert, Button, Checkbox, Modal, Radio, Space, Statistic, Tag, message } from 'antd';
import {
    DatabaseOutlined,
    ExclamationCircleOutlined,
    SendOutlined,
    TeamOutlined,
} from '@ant-design/icons';
import { getBasePath } from '@/utils/config';
import BulkDistributeXmlModal from '@/components/error-management/_components/BulkDistributeXmlModal';
import type { ExistingXmlErrorItem } from '@/components/error-management/_components/distributeHelpers';
import {
    AUDIT_TYPE_LABELS,
    type XmlErrorAuditType,
    type XmlErrorDbPayload,
    type XmlErrorRoutingTarget,
} from './deepAuditUtils';

interface DryRunPreview {
    totalRequested: number;
    newCount: number;
    explainedDuplicateCount: number;
    pendingDuplicateCount: number;
}

interface XmlErrorConfigResponse {
    defaultRouting?: Partial<Record<XmlErrorAuditType, XmlErrorRoutingTarget>>;
    canConfigureRouting?: boolean;
    canBulkDistribute?: boolean;
}

export interface DeepAuditSaveButtonProps {
    auditType: XmlErrorAuditType;
    selectedCount?: number;
    defaultCount: number;
    buildPayloads: () => XmlErrorDbPayload[];
    disabled?: boolean;
    size?: 'small' | 'middle' | 'large';
    buttonLabel?: string;
    onSaved?: () => void;
}

export default function DeepAuditSaveButton({
    auditType,
    selectedCount = 0,
    defaultCount,
    buildPayloads,
    disabled = false,
    size = 'middle',
    buttonLabel,
    onSaved,
}: DeepAuditSaveButtonProps) {
    const [checking, setChecking] = useState(false);
    const [saving, setSaving] = useState(false);
    const [previewModalOpen, setPreviewModalOpen] = useState(false);
    const [pendingPayloads, setPendingPayloads] = useState<XmlErrorDbPayload[]>([]);
    const [previewStats, setPreviewStats] = useState<DryRunPreview | null>(null);
    const [allowReopenExplained, setAllowReopenExplained] = useState(true);

    const [routingTarget, setRoutingTarget] = useState<XmlErrorRoutingTarget>('DEPT');
    const [saveAsDefaultRouting, setSaveAsDefaultRouting] = useState(false);
    const [canConfigureRouting, setCanConfigureRouting] = useState(false);
    const [canBulkDistribute, setCanBulkDistribute] = useState(false);

    const [distributeModalOpen, setDistributeModalOpen] = useState(false);
    const [recordsToDistribute, setRecordsToDistribute] = useState<ExistingXmlErrorItem[]>([]);

    const effectiveCount = selectedCount > 0 ? selectedCount : defaultCount;
    const isButtonDisabled = disabled || effectiveCount === 0;
    const buttonText =
        selectedCount > 0
            ? `Lưu đã chọn (${selectedCount})`
            : buttonLabel || `Lưu lỗi vào CSDL (${defaultCount})`;

    const executeSave = async (
        payloads: XmlErrorDbPayload[],
        reopenExplained: boolean,
        target: XmlErrorRoutingTarget,
        openDistributeAfterSave: boolean
    ) => {
        setSaving(true);
        try {
            if (saveAsDefaultRouting && canConfigureRouting) {
                await fetch(`${getBasePath()}/api/error-management/xml-errors/config`, {
                    method: 'PUT',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({
                        defaultRouting: { [auditType]: target },
                    }),
                }).catch(() => {});
            }

            const isItOnly = target === 'IT_ONLY';
            const res = await fetch(`${getBasePath()}/api/error-management/xml-errors`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    errors: payloads,
                    allowReopenExplained: reopenExplained,
                    isItOnly,
                    returnRecords: openDistributeAfterSave && isItOnly,
                }),
            });
            const data = await res.json();
            if (!res.ok || !data.success) {
                throw new Error(data.error || 'Không thể lưu lỗi vào CSDL');
            }

            const inserted = Number(data.count || 0);
            const reopened = Number(data.reopenedCount || 0);
            const skippedPending = Number(data.pendingDuplicateCount || 0);
            const scopeNote = isItOnly ? ' (Chỉ CNTT xử lý - Ẩn với Khoa)' : ' (Giao Khoa/Phòng)';

            if (inserted > 0) {
                const details: string[] = [`Đã lưu ${inserted} dòng lỗi vào CSDL${scopeNote}`];
                if (reopened > 0) details.push(`mở lại ${reopened} lỗi đã giải trình`);
                if (skippedPending > 0) details.push(`bỏ qua ${skippedPending} lỗi đang PENDING`);
                message.success(`${details.join(', ')}.`);
            } else {
                message.info(`Không có dòng mới được thêm (đã bỏ qua ${skippedPending} lỗi đang PENDING hoặc trùng lặp).`);
            }

            setPreviewModalOpen(false);
            setPendingPayloads([]);
            setPreviewStats(null);
            onSaved?.();

            if (openDistributeAfterSave && isItOnly) {
                const createdRecords: ExistingXmlErrorItem[] = Array.isArray(data.createdRecords)
                    ? data.createdRecords
                    : [];
                if (createdRecords.length > 0) {
                    setRecordsToDistribute(createdRecords);
                    setDistributeModalOpen(true);
                } else {
                    message.warning('Không có dòng lỗi mới nào vừa được tạo để mở bảng chia việc CNTT.');
                }
            }
        } catch (err) {
            const msg = err instanceof Error ? err.message : 'Lỗi kết nối máy chủ khi lưu vào CSDL';
            message.error(msg);
        } finally {
            setSaving(false);
        }
    };

    const handleClickSave = async () => {
        const payloads = buildPayloads();
        if (payloads.length === 0) {
            message.warning('Không có dòng lỗi/cảnh báo nào phù hợp để lưu vào CSDL.');
            return;
        }

        setChecking(true);
        try {
            const [dryRes, configRes] = await Promise.all([
                fetch(`${getBasePath()}/api/error-management/xml-errors`, {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({
                        errors: payloads,
                        dryRun: true,
                    }),
                }),
                fetch(`${getBasePath()}/api/error-management/xml-errors/config`).catch(() => null),
            ]);

            const data = await dryRes.json();
            if (!dryRes.ok || !data.success) {
                throw new Error(data.error || 'Không thể kiểm tra trùng lặp CSDL');
            }

            let initialTarget: XmlErrorRoutingTarget = 'DEPT';
            let canCfg = false;
            let canDistribute = false;

            if (configRes && configRes.ok) {
                const cfg: XmlErrorConfigResponse = await configRes.json();
                const configuredTarget = cfg.defaultRouting?.[auditType];
                if (configuredTarget === 'IT_ONLY' || configuredTarget === 'DEPT') {
                    initialTarget = configuredTarget;
                }
                canCfg = Boolean(cfg.canConfigureRouting);
                canDistribute = Boolean(cfg.canBulkDistribute);
            }

            const stats: DryRunPreview = {
                totalRequested: Number(data.totalRequested || payloads.length),
                newCount: Number(data.newCount || 0),
                explainedDuplicateCount: Number(data.explainedDuplicateCount || 0),
                pendingDuplicateCount: Number(data.pendingDuplicateCount || 0),
            };

            setPendingPayloads(payloads);
            setPreviewStats(stats);
            setAllowReopenExplained(true);
            setRoutingTarget(initialTarget);
            setSaveAsDefaultRouting(false);
            setCanConfigureRouting(canCfg);
            setCanBulkDistribute(canDistribute);
            setPreviewModalOpen(true);
        } catch (err) {
            const msg = err instanceof Error ? err.message : 'Lỗi khi kiểm tra trùng lặp CSDL';
            message.error(msg);
        } finally {
            setChecking(false);
        }
    };

    const savableTotal =
        (previewStats?.newCount || 0) +
        (allowReopenExplained ? previewStats?.explainedDuplicateCount || 0 : 0);

    return (
        <>
            <Button
                type="primary"
                size={size}
                icon={<DatabaseOutlined />}
                onClick={handleClickSave}
                loading={checking || saving}
                disabled={isButtonDisabled}
                style={isButtonDisabled ? undefined : { backgroundColor: '#2563eb', borderColor: '#2563eb' }}
            >
                {buttonText}
            </Button>

            <Modal
                open={previewModalOpen}
                onCancel={() => !saving && setPreviewModalOpen(false)}
                title={
                    <div className="flex items-center gap-2 text-slate-800 font-bold">
                        <DatabaseOutlined className="text-blue-600 text-lg" />
                        <span>Lưu lỗi vào CSDL — {AUDIT_TYPE_LABELS[auditType]}</span>
                    </div>
                }
                width={640}
                footer={
                    <div className="flex flex-wrap items-center justify-end gap-2">
                        <Button onClick={() => setPreviewModalOpen(false)} disabled={saving}>
                            Hủy
                        </Button>
                        <Button
                            type="primary"
                            loading={saving}
                            disabled={savableTotal === 0}
                            onClick={() => executeSave(pendingPayloads, allowReopenExplained, routingTarget, false)}
                        >
                            Xác nhận lưu ({savableTotal} dòng)
                        </Button>
                        {routingTarget === 'IT_ONLY' && canBulkDistribute && (
                            <Button
                                type="primary"
                                icon={<SendOutlined />}
                                loading={saving}
                                disabled={savableTotal === 0}
                                style={{ backgroundColor: '#7c3aed', borderColor: '#7c3aed' }}
                                onClick={() => executeSave(pendingPayloads, allowReopenExplained, routingTarget, true)}
                            >
                                Lưu &amp; Chia việc CNTT ngay ({savableTotal})
                            </Button>
                        )}
                    </div>
                }
            >
                {previewStats && (
                    <div className="space-y-4 pt-2">
                        {/* 1. Phân luồng xử lý CNTT vs Khoa phòng */}
                        <div className="p-3.5 rounded-xl border border-blue-200 bg-blue-50/50 space-y-2.5">
                            <div className="flex items-center justify-between gap-2">
                                <span className="text-xs font-bold text-slate-800 flex items-center gap-1.5">
                                    <TeamOutlined className="text-blue-600" />
                                    Đối tượng tiếp nhận xử lý:
                                </span>
                                <Tag color={routingTarget === 'IT_ONLY' ? 'purple' : 'blue'} className="m-0">
                                    {routingTarget === 'IT_ONLY' ? 'CNTT xử lý (Ẩn Khoa)' : 'Giao Khoa/Phòng'}
                                </Tag>
                            </div>

                            <Radio.Group
                                value={routingTarget}
                                onChange={(e) => setRoutingTarget(e.target.value as XmlErrorRoutingTarget)}
                                className="w-full"
                            >
                                <Space orientation="vertical" className="w-full">
                                    <Radio value="DEPT">
                                        <span className="text-xs font-semibold text-slate-800">
                                            Giao Khoa/Phòng xem &amp; xử lý
                                        </span>
                                        <span className="block text-[11px] text-slate-500">
                                            Khoa/Phòng thấy danh sách lỗi để tự xử lý, giải trình hoặc gửi yêu cầu sang CNTT.
                                        </span>
                                    </Radio>
                                    <Radio value="IT_ONLY">
                                        <span className="text-xs font-semibold text-purple-800">
                                            Chỉ CNTT xử lý &amp; chia việc (Ẩn khỏi Khoa/Phòng)
                                        </span>
                                        <span className="block text-[11px] text-slate-500">
                                            Khoa/Phòng sẽ không nhìn thấy các dòng lỗi này; chỉ CNTT/Admin thấy để tự xử lý hoặc chia việc nội bộ.
                                        </span>
                                    </Radio>
                                </Space>
                            </Radio.Group>

                            {canConfigureRouting && (
                                <div className="pt-1 border-t border-blue-200/70">
                                    <Checkbox
                                        checked={saveAsDefaultRouting}
                                        onChange={(e) => setSaveAsDefaultRouting(e.target.checked)}
                                    >
                                        <span className="text-[11px] font-medium text-slate-700">
                                            Đặt lựa chọn trên làm mặc định cho <b>{AUDIT_TYPE_LABELS[auditType]}</b>
                                        </span>
                                    </Checkbox>
                                </div>
                            )}
                        </div>

                        {/* 2. Thống kê kiểm tra trùng lặp */}
                        <div className="grid grid-cols-3 gap-3">
                            <div className="p-3 rounded-lg bg-emerald-50 border border-emerald-200 text-center">
                                <Statistic
                                    title={<span className="text-xs font-semibold text-emerald-700">Lỗi mới chưa lưu</span>}
                                    value={previewStats.newCount}
                                    styles={{ content: { color: '#059669', fontSize: 22, fontWeight: 700 } }}
                                />
                            </div>
                            <div className="p-3 rounded-lg bg-amber-50 border border-amber-200 text-center">
                                <Statistic
                                    title={<span className="text-xs font-semibold text-amber-700">Đã giải trình vẫn lỗi</span>}
                                    value={previewStats.explainedDuplicateCount}
                                    styles={{ content: { color: '#d97706', fontSize: 22, fontWeight: 700 } }}
                                />
                            </div>
                            <div className="p-3 rounded-lg bg-slate-100 border border-slate-200 text-center">
                                <Statistic
                                    title={<span className="text-xs font-semibold text-slate-600">Đang PENDING (bỏ qua)</span>}
                                    value={previewStats.pendingDuplicateCount}
                                    styles={{ content: { color: '#475569', fontSize: 22, fontWeight: 700 } }}
                                />
                            </div>
                        </div>

                        {previewStats.explainedDuplicateCount > 0 && (
                            <div className="p-3 rounded-lg bg-amber-50/70 border border-amber-200">
                                <Checkbox
                                    checked={allowReopenExplained}
                                    onChange={(e) => setAllowReopenExplained(e.target.checked)}
                                >
                                    <span className="text-xs font-medium text-slate-800">
                                        Tạo dòng lỗi mới (<b>PENDING</b>) cho{' '}
                                        <b className="text-amber-700">{previewStats.explainedDuplicateCount}</b> hồ sơ
                                        đã được giải trình (<i>EXPLAINED</i>) nhưng hiện vẫn còn vi phạm
                                    </span>
                                </Checkbox>
                            </div>
                        )}

                        {previewStats.pendingDuplicateCount > 0 && (
                            <Alert
                                type="info"
                                showIcon
                                icon={<ExclamationCircleOutlined />}
                                title={
                                    <span className="text-xs">
                                        Hệ thống tự động bỏ qua <b>{previewStats.pendingDuplicateCount}</b> dòng đang ở trạng thái <b>Chờ xử lý (PENDING)</b> trong CSDL để tránh giao trùng.
                                    </span>
                                }
                            />
                        )}
                    </div>
                )}
            </Modal>

            <BulkDistributeXmlModal
                open={distributeModalOpen}
                selectedRecords={recordsToDistribute}
                onCancel={() => {
                    setDistributeModalOpen(false);
                    setRecordsToDistribute([]);
                }}
                onSuccess={() => {
                    setDistributeModalOpen(false);
                    setRecordsToDistribute([]);
                }}
            />
        </>
    );
}
