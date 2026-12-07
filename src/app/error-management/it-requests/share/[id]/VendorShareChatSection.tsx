'use client';

import React, { useState, useEffect, useRef, useCallback } from 'react';
import { Drawer, Input, Button, Tag, Spin, message, Tooltip, Upload } from 'antd';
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
    open: boolean;
    onClose: () => void;
    ticket: {
        id: string;
        ten_loi?: string;
        ma_ba?: string | null;
        ma_khoa?: string;
        ten_khoa?: string;
        status?: string;
        vendorName?: string | null;
        nguoi_bao?: string | null;
    };
    onCountChange?: (count: number) => void;
}

const GUEST_NAME_STORAGE_KEY = 'vendor_share_chat_guest_name';

export const VendorShareChatSection: React.FC<VendorShareChatSectionProps> = ({
    open,
    onClose,
    ticket,
    onCountChange
}) => {
    const ticketId = ticket?.id;
    const vendorName = ticket?.vendorName;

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

    const scrollToBottom = useCallback(() => {
        messagesEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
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
                onCountChange?.(list.filter(m => !m.isRecalled).length);
            }
        } catch (err) {
            if (!silent) {
                console.error('Lỗi tải tin nhắn trao đổi:', err);
            }
        } finally {
            if (!silent) setLoading(false);
        }
    }, [ticketId, onCountChange]);

    useEffect(() => {
        fetchMessages(false);
        const timer = setInterval(() => {
            fetchMessages(true);
        }, open ? 4000 : 10000);
        return () => clearInterval(timer);
    }, [fetchMessages, open]);

    useEffect(() => {
        if (open) {
            setTimeout(scrollToBottom, 120);
        }
    }, [open, scrollToBottom]);

    useEffect(() => {
        if (open && messages.length > prevCountRef.current) {
            scrollToBottom();
        }
        prevCountRef.current = messages.length;
    }, [messages.length, open, scrollToBottom]);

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
                setMessages(prev => {
                    const next = [...prev, newMsg];
                    onCountChange?.(next.filter(m => !m.isRecalled).length);
                    return next;
                });
                if (!imageUrl || trimmed) {
                    setInputText('');
                }
                setTimeout(scrollToBottom, 80);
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
        <Drawer
            placement="right"
            open={open}
            onClose={onClose}
            size={540}
            styles={{ body: { display: 'flex', flexDirection: 'column', padding: 0 } }}
            title={
                <div className="flex items-center justify-between gap-2 w-full pr-4 py-0.5">
                    <div className="flex items-center gap-3 min-w-0 flex-1">
                        <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-amber-500 to-orange-600 text-white flex items-center justify-center text-lg shrink-0 shadow-sm border border-white">
                            🏢
                        </div>
                        <div className="flex flex-col min-w-0 flex-1">
                            <div className="flex items-center gap-1.5 flex-wrap">
                                <span className="font-bold text-slate-800 text-sm sm:text-base truncate">
                                    {vendorName || 'Trao đổi Đối tác'}
                                </span>
                                {ticket?.ma_ba && (
                                    <span className="font-mono text-[11px] font-bold bg-blue-50 text-blue-700 px-1.5 py-0.5 rounded border border-blue-200 shrink-0">
                                        📄 {ticket.ma_ba}
                                    </span>
                                )}
                            </div>
                            <div className="text-xs text-slate-500 truncate mt-0.5" title={ticket?.ten_loi || ''}>
                                Lỗi: <strong className="text-slate-700">{ticket?.ten_loi || 'Sự cố'}</strong>
                            </div>
                        </div>
                    </div>
                    <Tooltip title="Tải lại tin nhắn mới nhất">
                        <Button
                            size="small"
                            type="text"
                            icon={<ReloadOutlined className={loading ? 'animate-spin text-blue-600' : 'text-slate-500'} />}
                            onClick={() => fetchMessages(false)}
                        />
                    </Tooltip>
                </div>
            }
        >
            {/* Thanh nhận diện người gửi */}
            <div className="px-4 py-2.5 bg-slate-50 border-b border-slate-200 text-xs shrink-0">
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
                            Tên KTV đối tác:
                        </span>
                        <Input
                            size="small"
                            prefix={<UserOutlined className="text-slate-400" />}
                            placeholder={`VD: Anh Tuấn - ${vendorName || 'KTV Đối tác'}`}
                            value={guestName}
                            onChange={(e) => setGuestName(e.target.value)}
                            className="flex-1 rounded-lg"
                        />
                    </div>
                )}
            </div>

            {/* Vùng danh sách tin nhắn chiếm toàn bộ chiều cao giữa */}
            <div className="flex-1 overflow-y-auto p-4 bg-slate-50/70 space-y-3">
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
                                    <div className="bg-amber-50 border border-amber-200 text-amber-900 text-[11px] px-3 py-1.5 rounded-full max-w-[92%] text-center">
                                        {msg.content} • <span className="text-amber-700/80">{dayjs(msg.createdAt).format('HH:mm DD/MM')}</span>
                                    </div>
                                </div>
                            );
                        }

                        const isFromHospital = Boolean(msg.isHospitalStaff);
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
                                    className={`max-w-[85%] rounded-2xl px-3.5 py-2 text-xs sm:text-[13px] shadow-2xs space-y-2 ${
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

            {/* Khung nhập liệu cố định dưới đáy Drawer */}
            <div className="p-3 bg-white border-t border-slate-200 shrink-0">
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
                        placeholder="Nhập nội dung trao đổi hoặc Ctrl + V dán ảnh... (Enter để gửi)"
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
                        className="h-[38px] px-4 rounded-xl bg-amber-600 hover:bg-amber-500 border-amber-600 font-semibold shrink-0"
                    >
                        Gửi
                    </Button>
                </div>
            </div>
        </Drawer>
    );
};
