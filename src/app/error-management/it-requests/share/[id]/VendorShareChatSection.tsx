'use client';

import React, { useState, useEffect, useRef, useCallback } from 'react';
import { Card, Input, Button, Tag, Spin, message, Tooltip, Upload } from 'antd';
import {
    MessageOutlined,
    SendOutlined,
    PaperClipOutlined,
    ReloadOutlined,
    UserOutlined,
    ShopOutlined,
    LaptopOutlined
} from '@ant-design/icons';
import dayjs from 'dayjs';
import { TicketImage } from '@/components/shared/TicketImage';
import { getBasePath } from '@/utils/config';
import { renderTextWithLinks } from '@/components/common/LinkifiedText';

interface ShareChatMessage {
    id: string;
    senderId: string;
    senderName?: string | null;
    senderRole?: string;
    senderDepartment?: string;
    isHospitalStaff?: boolean;
    content?: string | null;
    imageUrl?: string | null;
    isSystem?: boolean;
    isRecalled?: boolean;
    vendorName?: string | null;
    createdAt: string;
}

interface ShareCurrentUser {
    id: string;
    name: string;
    role: string;
}

interface VendorShareChatSectionProps {
    ticketId: string;
    vendorName?: string | null;
}

const GUEST_NAME_STORAGE_KEY = 'vendor_share_chat_guest_name';

export const VendorShareChatSection: React.FC<VendorShareChatSectionProps> = ({
    ticketId,
    vendorName
}) => {
    const [messages, setMessages] = useState<ShareChatMessage[]>([]);
    const [currentUser, setCurrentUser] = useState<ShareCurrentUser | null>(null);
    const [loading, setLoading] = useState(true);
    const [sending, setSending] = useState(false);
    const [uploadingImage, setUploadingImage] = useState(false);
    const [inputText, setInputText] = useState('');
    const [guestName, setGuestName] = useState<string>('');

    const messagesEndRef = useRef<HTMLDivElement>(null);
    const prevCountRef = useRef<number>(0);

    useEffect(() => {
        if (typeof window !== 'undefined') {
            const saved = localStorage.getItem(GUEST_NAME_STORAGE_KEY);
            if (saved) {
                setGuestName(saved);
            }
        }
    }, []);

    const fetchMessages = useCallback(async (silent = false) => {
        if (!ticketId) return;
        if (!silent) setLoading(true);
        try {
            const res = await fetch(`${getBasePath()}/api/error-management/it-requests/share/${ticketId}/messages?_t=${Date.now()}`);
            if (res.ok) {
                const data = await res.json();
                const list: ShareChatMessage[] = Array.isArray(data.messages) ? data.messages : [];
                setMessages(list);
                setCurrentUser(data.currentUser || null);
            }
        } catch (err) {
            if (!silent) {
                console.error('Lỗi tải tin nhắn trao đổi:', err);
            }
        } finally {
            if (!silent) setLoading(false);
        }
    }, [ticketId]);

    useEffect(() => {
        fetchMessages(false);
        const timer = setInterval(() => {
            fetchMessages(true);
        }, 5000);
        return () => clearInterval(timer);
    }, [fetchMessages]);

    useEffect(() => {
        if (messages.length > prevCountRef.current) {
            messagesEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
        }
        prevCountRef.current = messages.length;
    }, [messages.length]);

    const sendChatMessage = async (contentText: string, imageUrl?: string | null) => {
        const trimmed = contentText.trim();
        if (!trimmed && !imageUrl) return;

        setSending(true);
        try {
            if (!currentUser && guestName.trim() && typeof window !== 'undefined') {
                localStorage.setItem(GUEST_NAME_STORAGE_KEY, guestName.trim());
            }

            const res = await fetch(`${getBasePath()}/api/error-management/it-requests/share/${ticketId}/messages`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    content: trimmed,
                    imageUrl: imageUrl || null,
                    senderName: guestName.trim() || undefined
                })
            });

            if (res.ok) {
                const newMsg: ShareChatMessage = await res.json();
                setMessages(prev => [...prev, newMsg]);
                if (!imageUrl || trimmed) {
                    setInputText('');
                }
            } else {
                const err = await res.json().catch(() => ({}));
                message.error(err.error || 'Không thể gửi tin nhắn');
            }
        } catch (err) {
            message.error('Lỗi kết nối khi gửi tin nhắn');
        } finally {
            setSending(false);
        }
    };

    const uploadAndSendFile = async (file: File) => {
        setUploadingImage(true);
        try {
            const formData = new FormData();
            formData.append('file', file);
            const res = await fetch(`${getBasePath()}/api/upload`, {
                method: 'POST',
                body: formData
            });
            const data = await res.json();
            if (res.ok && data.url) {
                await sendChatMessage('', data.url);
                message.success('Đã gửi tệp đính kèm!');
            } else {
                message.error(data.error || 'Tải tệp thất bại');
            }
        } catch (err) {
            message.error('Lỗi tải tệp lên máy chủ');
        } finally {
            setUploadingImage(false);
        }
    };

    const handlePaste = async (e: React.ClipboardEvent<HTMLTextAreaElement>) => {
        const items = e.clipboardData?.items;
        if (!items) return;
        for (let i = 0; i < items.length; i++) {
            const item = items[i];
            if (item.type.startsWith('image/')) {
                const file = item.getAsFile();
                if (file) {
                    e.preventDefault();
                    await uploadAndSendFile(file);
                    return;
                }
            }
        }
    };

    const isHospitalUser = Boolean(
        currentUser && ['ADMIN', 'CNTT', 'VTYT', 'HCQT'].includes(currentUser.role)
    );

    return (
        <Card
            className="rounded-2xl border-blue-200/90 shadow-xs overflow-hidden"
            title={
                <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2 text-blue-950 font-bold text-sm">
                        <MessageOutlined className="text-blue-600 text-base" />
                        <span>Trao Đổi Trực Tiếp (CNTT Bệnh viện ↔ {vendorName || 'Đối tác ngoài'})</span>
                        <Tag color="blue" className="m-0 text-[11px] font-semibold">
                            {messages.filter(m => !m.isRecalled).length} tin nhắn
                        </Tag>
                    </div>
                    <Tooltip title="Tải lại tin nhắn mới nhất">
                        <Button
                            size="small"
                            type="text"
                            icon={<ReloadOutlined className={loading ? 'animate-spin text-blue-600' : 'text-slate-500'} />}
                            onClick={() => fetchMessages(false)}
                        >
                            Làm mới
                        </Button>
                    </Tooltip>
                </div>
            }
        >
            <div className="space-y-3">
                {/* Thanh nhận diện người gửi */}
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 p-2.5 rounded-xl bg-slate-50 border border-slate-200/80 text-xs">
                    {isHospitalUser ? (
                        <div className="flex items-center gap-2 text-blue-900">
                            <LaptopOutlined className="text-blue-600" />
                            <span>
                                Đang trao đổi với tư cách: <strong>{currentUser?.name}</strong> (Cán bộ Bệnh viện)
                            </span>
                        </div>
                    ) : (
                        <div className="flex flex-col sm:flex-row sm:items-center gap-2 w-full">
                            <span className="font-semibold text-amber-900 flex items-center gap-1.5 shrink-0">
                                <ShopOutlined className="text-amber-600" />
                                Tên kỹ thuật viên đối tác:
                            </span>
                            <Input
                                size="small"
                                prefix={<UserOutlined className="text-slate-400" />}
                                placeholder={`VD: Anh Tuấn - ${vendorName || 'KTV Đối tác'} (tùy chọn)`}
                                value={guestName}
                                onChange={(e) => setGuestName(e.target.value)}
                                className="sm:max-w-[300px] rounded-lg"
                            />
                        </div>
                    )}
                </div>

                {/* Vùng hiển thị danh sách tin nhắn */}
                <div className="h-[320px] overflow-y-auto p-3 rounded-xl bg-slate-50/70 border border-slate-200/80 space-y-3">
                    {loading && messages.length === 0 ? (
                        <div className="h-full flex flex-col items-center justify-center text-slate-400 text-xs gap-2">
                            <Spin size="small" />
                            <span>Đang tải nội dung trao đổi...</span>
                        </div>
                    ) : messages.length === 0 ? (
                        <div className="h-full flex flex-col items-center justify-center text-slate-400 text-xs text-center px-4 space-y-1.5">
                            <MessageOutlined className="text-3xl text-slate-300" />
                            <div className="font-medium text-slate-500">Chưa có tin nhắn trao đổi nào</div>
                            <div>Đối tác và CNTT Bệnh viện có thể nhắn tin, báo giá hoặc dán ảnh lỗi trực tiếp tại đây.</div>
                        </div>
                    ) : (
                        messages.map((msg) => {
                            if (msg.isRecalled) {
                                return (
                                    <div key={msg.id} className="text-center text-[11px] text-slate-400 italic py-1">
                                        {msg.senderName || 'Người gửi'} đã thu hồi một tin nhắn
                                    </div>
                                );
                            }

                            if (msg.isSystem) {
                                return (
                                    <div key={msg.id} className="flex justify-center">
                                        <div className="bg-amber-50 border border-amber-200 text-amber-900 text-[11px] px-3 py-1.5 rounded-full max-w-[90%] text-center">
                                            {msg.content} • <span className="text-amber-700/80">{dayjs(msg.createdAt).format('HH:mm DD/MM')}</span>
                                        </div>
                                    </div>
                                );
                            }

                            const isFromHospital = Boolean(msg.isHospitalStaff);
                            // Nếu user hiện tại đang đăng nhập là Bệnh viện -> tin của Bệnh viện căn phải; ngược lại tin của Đối tác căn phải
                            const alignRight = isHospitalUser ? isFromHospital : !isFromHospital;

                            return (
                                <div key={msg.id} className={`flex flex-col ${alignRight ? 'items-end' : 'items-start'}`}>
                                    <div className={`flex items-center gap-1.5 mb-1 text-[11px] ${alignRight ? 'flex-row-reverse' : ''}`}>
                                        <span className="font-semibold text-slate-700">
                                            {msg.senderName || (isFromHospital ? 'Phòng CNTT' : 'Đối tác')}
                                        </span>
                                        <Tag
                                            color={isFromHospital ? 'blue' : 'orange'}
                                            className="m-0 text-[10px] px-1.5 py-0 leading-4"
                                        >
                                            {msg.senderDepartment || (isFromHospital ? 'Phòng CNTT' : 'Đối tác ngoài')}
                                        </Tag>
                                        <span className="text-slate-400 text-[10px]">
                                            {dayjs(msg.createdAt).format('HH:mm DD/MM')}
                                        </span>
                                    </div>

                                    <div
                                        className={`max-w-[85%] sm:max-w-[75%] rounded-2xl px-3.5 py-2 text-xs sm:text-[13px] shadow-2xs space-y-2 ${
                                            isFromHospital
                                                ? 'bg-blue-600 text-white rounded-tr-sm'
                                                : 'bg-white border border-amber-200 text-slate-800 rounded-tl-sm'
                                        }`}
                                    >
                                        {msg.content && (
                                            <div className="whitespace-pre-wrap break-words [overflow-wrap:anywhere] leading-relaxed">
                                                {renderTextWithLinks(
                                                    msg.content,
                                                    isFromHospital
                                                        ? 'text-blue-100 underline font-medium hover:text-white inline-flex items-center gap-0.5 break-all'
                                                        : undefined
                                                )}
                                            </div>
                                        )}
                                        {msg.imageUrl && (
                                            <div className="pt-0.5">
                                                <TicketImage url={msg.imageUrl} />
                                            </div>
                                        )}
                                    </div>
                                </div>
                            );
                        })
                    )}
                    <div ref={messagesEndRef} />
                </div>

                {/* Khung soạn & gửi tin nhắn + dán ảnh */}
                <div className="flex flex-col gap-2">
                    <div className="flex items-end gap-2">
                        <Upload
                            showUploadList={false}
                            beforeUpload={(file) => {
                                uploadAndSendFile(file);
                                return false;
                            }}
                        >
                            <Tooltip title="Đính kèm ảnh hoặc tài liệu">
                                <Button
                                    icon={<PaperClipOutlined />}
                                    loading={uploadingImage}
                                    className="h-[38px] rounded-xl border-slate-300 text-slate-600 hover:text-blue-600 shrink-0"
                                />
                            </Tooltip>
                        </Upload>

                        <Input.TextArea
                            value={inputText}
                            onChange={(e) => setInputText(e.target.value)}
                            onPaste={handlePaste}
                            onKeyDown={(e) => {
                                if (e.key === 'Enter' && !e.shiftKey) {
                                    e.preventDefault();
                                    sendChatMessage(inputText);
                                }
                            }}
                            placeholder="Nhập nội dung trao đổi hoặc bấm Ctrl + V để dán ảnh gửi ngay (Enter để gửi, Shift+Enter xuống dòng)..."
                            autoSize={{ minRows: 1, maxRows: 4 }}
                            className="rounded-xl text-xs sm:text-sm py-2"
                            disabled={sending}
                        />

                        <Button
                            type="primary"
                            icon={<SendOutlined />}
                            loading={sending}
                            disabled={!inputText.trim()}
                            onClick={() => sendChatMessage(inputText)}
                            className="h-[38px] px-4 rounded-xl bg-blue-600 hover:bg-blue-500 font-semibold shrink-0"
                        >
                            Gửi
                        </Button>
                    </div>
                </div>
            </div>
        </Card>
    );
};
