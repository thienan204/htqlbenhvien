'use client';

import React, { useState, useEffect } from 'react';
import { Modal, Input, message } from 'antd';
import { CheckCircleOutlined } from '@ant-design/icons';
import { getBasePath } from '@/utils/config';

const GUEST_NAME_STORAGE_KEY = 'vendor_share_chat_guest_name';

export interface VendorConfirmDoneTarget {
    id: string;
    ten_loi?: string;
    vendorName?: string | null;
    vendorResponse?: string | null;
}

interface VendorConfirmDoneModalProps {
    open: boolean;
    ticket: VendorConfirmDoneTarget | null;
    onCancel: () => void;
    onSuccess: (updatedData?: {
        vendorStatus: string;
        vendorResponse?: string | null;
        vendorStatusUpdatedAt?: string | null;
        vendorStatusUpdatedBy?: string | null;
    }) => void;
}

export const VendorConfirmDoneModal: React.FC<VendorConfirmDoneModalProps> = ({
    open,
    ticket,
    onCancel,
    onSuccess,
}) => {
    const [responseNote, setResponseNote] = useState('');
    const [actorName, setActorName] = useState('');
    const [submitting, setSubmitting] = useState(false);

    useEffect(() => {
        if (open) {
            setResponseNote(ticket?.vendorResponse || '');
            if (typeof window !== 'undefined') {
                const savedName = localStorage.getItem(GUEST_NAME_STORAGE_KEY);
                if (savedName) setActorName(savedName);
            }
        }
    }, [open, ticket]);

    const handleConfirm = async () => {
        if (!ticket?.id) return;
        const cleanActor = actorName.trim();
        if (cleanActor && typeof window !== 'undefined') {
            localStorage.setItem(GUEST_NAME_STORAGE_KEY, cleanActor);
        }

        setSubmitting(true);
        try {
            const res = await fetch(`${getBasePath()}/api/error-management/it-requests/share/${ticket.id}`, {
                method: 'PATCH',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    vendorStatus: 'VENDOR_DONE',
                    vendorResponse: responseNote.trim(),
                    updatedBy: cleanActor || undefined,
                }),
            });

            const data = await res.json().catch(() => ({}));
            if (res.ok) {
                message.success('Đã xác nhận xử lý xong và thông báo về Bệnh viện!');
                onSuccess({
                    vendorStatus: data.vendorStatus || 'VENDOR_DONE',
                    vendorResponse: data.vendorResponse ?? (responseNote.trim() || null),
                    vendorStatusUpdatedAt: data.vendorStatusUpdatedAt || new Date().toISOString(),
                    vendorStatusUpdatedBy: data.vendorStatusUpdatedBy || cleanActor || ticket.vendorName || 'Đối tác ngoài',
                });
            } else {
                message.error(data.error || 'Không thể cập nhật trạng thái');
            }
        } catch (err) {
            console.error('Lỗi xác nhận đã xử lý xong:', err);
            message.error('Lỗi kết nối đến máy chủ bệnh viện');
        } finally {
            setSubmitting(false);
        }
    };

    return (
        <Modal
            open={open}
            title={
                <span className="flex items-center gap-2 text-emerald-700 font-bold text-sm sm:text-base">
                    <CheckCircleOutlined />
                    Xác nhận Đã xử lý xong gửi Bệnh viện
                </span>
            }
            onCancel={onCancel}
            onOk={handleConfirm}
            okText="Xác nhận Đã xử lý xong"
            cancelText="Hủy"
            confirmLoading={submitting}
            okButtonProps={{
                className: '!bg-emerald-600 hover:!bg-emerald-700 !border-emerald-600',
            }}
            centered
        >
            <div className="space-y-3 pt-1 text-xs sm:text-sm text-slate-700">
                {ticket?.ten_loi && (
                    <div className="p-2.5 rounded-lg bg-slate-50 border border-slate-200 text-xs">
                        <span className="text-slate-500">Sự cố: </span>
                        <strong className="text-slate-800">{ticket.ten_loi}</strong>
                    </div>
                )}

                <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                        Tên kỹ thuật viên / Người xác nhận bên đối tác:
                    </label>
                    <Input
                        value={actorName}
                        onChange={(e) => setActorName(e.target.value)}
                        placeholder={`Ví dụ: Nguyễn Văn A (${ticket?.vendorName || 'Đơn vị đối tác'})`}
                        className="rounded-lg text-xs"
                    />
                </div>

                <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                        Nội dung / Kết quả đã xử lý (Tùy chọn):
                    </label>
                    <Input.TextArea
                        rows={3}
                        value={responseNote}
                        onChange={(e) => setResponseNote(e.target.value)}
                        placeholder="Ví dụ: Đã cập nhật lại cấu hình trên cổng / Đã thay thế linh kiện xong, đề nghị Bệnh viện kiểm tra lại..."
                        className="rounded-lg text-xs"
                    />
                </div>

                <div className="text-[11px] text-slate-500 bg-emerald-50/70 border border-emerald-200 rounded-lg p-2">
                    Sau khi xác nhận, hệ thống sẽ chuyển trạng thái xử lý ngoài sang <strong>✅ Đối tác báo đã xong</strong> và gửi thông báo về phòng CNTT Bệnh viện để kiểm tra nghiệm thu.
                </div>
            </div>
        </Modal>
    );
};

