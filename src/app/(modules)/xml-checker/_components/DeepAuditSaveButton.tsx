'use client';

import React, { useState } from 'react';
import { Alert, Button, Checkbox, Modal, Statistic, message } from 'antd';
import { DatabaseOutlined, ExclamationCircleOutlined } from '@ant-design/icons';
import { getBasePath } from '@/utils/config';
import type { XmlErrorDbPayload } from './deepAuditUtils';

interface DryRunPreview {
    totalRequested: number;
    newCount: number;
    explainedDuplicateCount: number;
    pendingDuplicateCount: number;
}

export interface DeepAuditSaveButtonProps {
    selectedCount: number;
    defaultCount: number;
    buildPayloads: () => XmlErrorDbPayload[];
    disabled?: boolean;
    size?: 'small' | 'middle' | 'large';
    onSaved?: () => void;
}

export default function DeepAuditSaveButton({
    selectedCount,
    defaultCount,
    buildPayloads,
    disabled = false,
    size = 'middle',
    onSaved,
}: DeepAuditSaveButtonProps) {
    const [checking, setChecking] = useState(false);
    const [saving, setSaving] = useState(false);
    const [previewModalOpen, setPreviewModalOpen] = useState(false);
    const [pendingPayloads, setPendingPayloads] = useState<XmlErrorDbPayload[]>([]);
    const [previewStats, setPreviewStats] = useState<DryRunPreview | null>(null);
    const [allowReopenExplained, setAllowReopenExplained] = useState(true);

    const effectiveCount = selectedCount > 0 ? selectedCount : defaultCount;
    const isButtonDisabled = disabled || effectiveCount === 0;
    const buttonText =
        selectedCount > 0
            ? `Lưu đã chọn (${selectedCount})`
            : `Lưu lỗi vào CSDL (${defaultCount})`;

    const executeSave = async (payloads: XmlErrorDbPayload[], reopenExplained: boolean) => {
        setSaving(true);
        try {
            const res = await fetch(`${getBasePath()}/api/error-management/xml-errors`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    errors: payloads,
                    allowReopenExplained: reopenExplained,
                }),
            });
            const data = await res.json();
            if (!res.ok || !data.success) {
                throw new Error(data.error || 'Không thể lưu lỗi vào CSDL');
            }

            const inserted = Number(data.count || 0);
            const reopened = Number(data.reopenedCount || 0);
            const skippedPending = Number(data.pendingDuplicateCount || 0);

            if (inserted > 0) {
                const details: string[] = [`Đã lưu ${inserted} dòng lỗi vào CSDL`];
                if (reopened > 0) details.push(`trong đó mở lại ${reopened} lỗi đã giải trình`);
                if (skippedPending > 0) details.push(`bỏ qua ${skippedPending} lỗi đang PENDING`);
                message.success(`${details.join(', ')}.`);
            } else {
                message.info(`Không có dòng mới được thêm (đã bỏ qua ${skippedPending} lỗi đang PENDING hoặc trùng lặp).`);
            }

            setPreviewModalOpen(false);
            setPendingPayloads([]);
            setPreviewStats(null);
            onSaved?.();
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
            const res = await fetch(`${getBasePath()}/api/error-management/xml-errors`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    errors: payloads,
                    dryRun: true,
                }),
            });
            const data = await res.json();
            if (!res.ok || !data.success) {
                throw new Error(data.error || 'Không thể kiểm tra trùng lặp CSDL');
            }

            const stats: DryRunPreview = {
                totalRequested: Number(data.totalRequested || payloads.length),
                newCount: Number(data.newCount || 0),
                explainedDuplicateCount: Number(data.explainedDuplicateCount || 0),
                pendingDuplicateCount: Number(data.pendingDuplicateCount || 0),
            };

            if (stats.explainedDuplicateCount === 0 && stats.pendingDuplicateCount === 0) {
                await executeSave(payloads, false);
                return;
            }

            setPendingPayloads(payloads);
            setPreviewStats(stats);
            setAllowReopenExplained(true);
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
                    <div className="flex items-center gap-2 text-amber-700 font-bold">
                        <ExclamationCircleOutlined className="text-amber-500 text-lg" />
                        <span>Xác nhận Lưu lỗi vào CSDL (Kiểm tra trùng lặp)</span>
                    </div>
                }
                okText={`Xác nhận lưu (${savableTotal} dòng)`}
                cancelText="Hủy"
                okButtonProps={{
                    loading: saving,
                    disabled: savableTotal === 0,
                }}
                onOk={() => executeSave(pendingPayloads, allowReopenExplained)}
                width={560}
            >
                {previewStats && (
                    <div className="space-y-4 pt-2">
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
                                title={
                                    <span className="text-xs">
                                        Hệ thống tự động bỏ qua <b>{previewStats.pendingDuplicateCount}</b> dòng đang ở trạng thái <b>Chờ xử lý (PENDING)</b> trong CSDL để tránh giao trùng cho khoa/phòng.
                                    </span>
                                }
                            />
                        )}
                    </div>
                )}
            </Modal>
        </>
    );
}

