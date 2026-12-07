import React from 'react';
import { Button, message, Modal } from 'antd';
import dayjs from 'dayjs';
import { getBasePath } from '@/utils/config';

export interface VendorSendLogItem {
    attempt: number;
    sentAt: string;
    sentById?: string;
    sentByName: string;
    vendorId?: string | null;
    vendorName?: string | null;
    channel?: 'ZALO_SHARE' | 'STATUS_UPDATE' | 'LINK_SHARE' | string;
    note?: string | null;
}

export function getVendorSendHistory(ticket: any): VendorSendLogItem[] {
    if (!ticket) return [];
    const raw = ticket.dynamicFields?.vendorSendHistory;
    if (Array.isArray(raw) && raw.length > 0) {
        return raw;
    }
    if (ticket.status === 'WAITING_VENDOR' || ticket.vendorSentAt || ticket.vendorName || ticket.vendorId) {
        return [
            {
                attempt: 1,
                sentAt: ticket.vendorSentAt || ticket.updatedAt || ticket.createdAt,
                sentByName: ticket.assigneeName || 'Kỹ thuật CNTT',
                vendorId: ticket.vendorId || null,
                vendorName: ticket.vendorName || 'Đối tác ngoài',
                channel: 'STATUS_UPDATE',
                note: ticket.it_note || null
            }
        ];
    }
    return [];
}

export function getTicketShareUrl(ticketId: string): string {
    if (typeof window === 'undefined') return '';
    return `${window.location.origin}${getBasePath()}/error-management/it-requests/share/${ticketId}`;
}

export function getVendorTasksShareUrl(
    vendorId: string,
    options?: { status?: string; targetDepartment?: string }
): string {
    if (typeof window === 'undefined') return '';
    const params = new URLSearchParams();
    if (options?.status && options.status !== 'ALL') {
        params.set('status', options.status);
    }
    if (options?.targetDepartment && options.targetDepartment !== 'ALL') {
        params.set('targetDepartment', options.targetDepartment);
    }
    const query = params.toString();
    return `${window.location.origin}${getBasePath()}/error-management/vendor-tasks/share/${vendorId}${query ? `?${query}` : ''}`;
}

export function copyVendorTasksShareLink(
    vendorId: string,
    vendorName?: string,
    options?: { status?: string; targetDepartment?: string }
) {
    if (!vendorId) return;
    const url = getVendorTasksShareUrl(vendorId, options);
    if (typeof navigator !== 'undefined' && navigator.clipboard) {
        navigator.clipboard.writeText(url)
            .then(() => message.success(`Đã sao chép Link danh sách công việc${vendorName ? ` của ${vendorName}` : ''}!`))
            .catch(() => message.error('Không thể sao chép liên kết'));
    }
}

export function copyVendorTasksZaloSummary(
    vendor: { id: string; name: string },
    stats: { waiting: number; overdue: number; resolved: number },
    options?: { status?: string; targetDepartment?: string }
) {
    if (!vendor?.id) return;
    const url = getVendorTasksShareUrl(vendor.id, options);
    const lines = [
        `🏥 [BỆNH VIỆN ĐA KHOA TỈNH LẠNG SƠN]`,
        `📋 DANH SÁCH CÔNG VIỆC KỸ THUẬT GỬI ĐỐI TÁC`,
        `----------------------------------------`,
        `🏢 Đơn vị tiếp nhận: ${vendor.name}`,
        `⏳ Đang chờ xử lý: ${stats.waiting} việc${stats.overdue > 0 ? ` (⚠️ Quá hạn: ${stats.overdue} việc)` : ''}`,
        `✅ Đã hoàn thành: ${stats.resolved} việc`,
        `🔗 Link theo dõi danh sách & lọc trạng thái: ${url}`,
        `----------------------------------------`,
        `Kính đề nghị Quý đơn vị kiểm tra, cập nhật tiến độ xử lý các yêu cầu còn tồn đọng. Trân trọng!`
    ].join('\n');

    if (typeof navigator !== 'undefined' && navigator.clipboard) {
        navigator.clipboard.writeText(lines)
            .then(() => message.success(`Đã sao chép tin nhắn Zalo kèm Link danh sách cho ${vendor.name}!`))
            .catch(() => message.error('Không thể sao chép tin nhắn'));
    }
}

export function copyTicketShareLink(ticketId: string) {
    if (!ticketId) return;
    const url = getTicketShareUrl(ticketId);
    if (typeof navigator !== 'undefined' && navigator.clipboard) {
        navigator.clipboard.writeText(url)
            .then(() => message.success('Đã sao chép liên kết phiếu gửi đối tác!'))
            .catch(() => message.error('Không thể sao chép liên kết'));
    }
}

export interface ZaloShareButtonMeta {
    emoji: string;
    shortText: string;
    modalText: string;
    tooltipText: string;
    compactClassName: string;
    iconOnlyTextClassName: string;
    iconOutlinedClassName: string;
    modalClassName: string;
}

const STEP_EMOJIS = ['1️⃣', '2️⃣', '3️⃣', '4️⃣', '5️⃣', '6️⃣', '7️⃣', '8️⃣', '9️⃣', '🔟'];

function getStepEmoji(step: number): string {
    return STEP_EMOJIS[step - 1] || '#️⃣';
}

export function getZaloShareButtonMeta(attempt: number): ZaloShareButtonMeta {
    const safeAttempt = attempt >= 1 ? attempt : 1;

    if (safeAttempt === 2) {
        return {
            emoji: '🔔',
            shortText: '🔔 Zalo (Lần 2)',
            modalText: '🔔 Sao chép Zalo (Nhắc lần 2)',
            tooltipText: 'Sao chép tin nhắn Zalo gửi nhắc Lần 2 (Đề nghị ưu tiên) & lưu lịch sử',
            compactClassName: 'h-5 px-1.5 text-[11px] !text-orange-700 hover:!text-orange-800 !bg-orange-50 hover:!bg-orange-100 inline-flex items-center gap-0.5 !border !border-orange-300 rounded font-semibold',
            iconOnlyTextClassName: 'h-6 w-6 p-0 !text-orange-600 hover:!text-orange-700 !bg-orange-50 hover:!bg-orange-100 !border !border-orange-300',
            iconOutlinedClassName: '!text-orange-600 !bg-orange-50 !border-orange-300 hover:!bg-orange-100',
            modalClassName: 'text-xs !bg-orange-500 hover:!bg-orange-600 !border-orange-500 !text-white rounded-lg font-semibold',
        };
    }

    if (safeAttempt >= 3) {
        return {
            emoji: '🚨',
            shortText: `🚨 Zalo (Lần ${safeAttempt})`,
            modalText: `🚨 Sao chép Zalo (Khẩn lần ${safeAttempt})`,
            tooltipText: `Sao chép tin nhắn Zalo KHẨN CẤP gửi nhắc Lần ${safeAttempt} & lưu lịch sử`,
            compactClassName: 'h-5 px-1.5 text-[11px] !text-red-700 hover:!text-red-800 !bg-red-50 hover:!bg-red-100 inline-flex items-center gap-0.5 !border !border-red-300 rounded font-bold',
            iconOnlyTextClassName: 'h-6 w-6 p-0 !text-red-600 hover:!text-red-700 !bg-red-50 hover:!bg-red-100 !border !border-red-300',
            iconOutlinedClassName: '!text-red-600 !bg-red-50 !border-red-300 hover:!bg-red-100',
            modalClassName: 'text-xs !bg-red-600 hover:!bg-red-700 !border-red-600 !text-white rounded-lg font-bold',
        };
    }

    return {
        emoji: '📋',
        shortText: 'Zalo (1)',
        modalText: 'Sao chép Zalo (Lần 1)',
        tooltipText: 'Sao chép tin nhắn Zalo gửi Lần 1 & lưu lịch sử',
        compactClassName: 'h-5 px-1.5 text-[11px] !text-blue-600 hover:!text-blue-700 !bg-blue-50 hover:!bg-blue-100 inline-flex items-center gap-0.5 !border !border-blue-200 rounded font-medium',
        iconOnlyTextClassName: 'h-6 w-6 p-0 !text-blue-600 hover:!text-blue-700 hover:!bg-blue-50',
        iconOutlinedClassName: '!text-blue-600 !border-blue-200 hover:!bg-blue-50',
        modalClassName: 'text-xs !bg-blue-600 hover:!bg-blue-500 !border-blue-600 !text-white rounded-lg font-medium',
    };
}

export function copyTicketZaloMessage(
    ticket: any,
    options?: {
        deptName?: string;
        attempt?: number;
        history?: VendorSendLogItem[];
    }
) {
    if (!ticket) return;
    const shareUrl = getTicketShareUrl(ticket.id);
    const dept = options?.deptName || ticket.ten_khoa || ticket.ma_khoa || '';
    const nguoiBao = ticket.dynamicFields?.['Người báo'] || ticket.nguoi_bao || '';
    const sdt = ticket.dynamicFields?.['SĐT'] || ticket.sdt || '';
    const historyList = options?.history || getVendorSendHistory(ticket);
    const attemptNumber = options?.attempt ?? (historyList.length > 0 ? historyList.length : 1);

    const headerLines =
        attemptNumber >= 3
            ? [
                  `🚨════════════════════════════🚨`,
                  `🚨🔥🔥 【KHẨN CẤP - GỬI NHẮC LẦN ${attemptNumber}】 🔥🔥🚨`,
                  `🏥 [BỆNH VIỆN ĐA KHOA TỈNH LẠNG SƠN]`,
                  `❗ Sự cố đã qua ${attemptNumber - 1} lần gửi nhưng vẫn chưa được khắc phục, kính đề nghị Quý đối tác khẩn trương phối hợp xử lý!`,
                  `🚨════════════════════════════🚨`,
              ]
            : attemptNumber === 2
              ? [
                    `════════════════════════════`,
                    `🔶🔴 【GỬI NHẮC LẦN 2 - ĐỀ NGHỊ ƯU TIÊN】 🔴🔶`,
                    `🏥 [BỆNH VIỆN ĐA KHOA TỈNH LẠNG SƠN]`,
                    `⚠️ Sự cố đã gửi lần 1 nhưng chưa xử lý dứt điểm, kính đề nghị Quý đối tác ưu tiên kiểm tra sớm.`,
                    `════════════════════════════`,
                ]
              : [
                    `🏥 [BỆNH VIỆN ĐA KHOA TỈNH LẠNG SƠN]`,
                    `📋 YÊU CẦU HỖ TRỢ KỸ THUẬT GỬI ĐỐI TÁC (LẦN 1)`,
                    `----------------------------------------`,
                ];

    let historyBlock: string | null = null;
    if (attemptNumber >= 2) {
        const previousLogs = historyList.filter(h => h.attempt < attemptNumber);
        const currentLog = historyList.find(h => h.attempt === attemptNumber);
        const currentTimeStr = dayjs(currentLog?.sentAt || undefined).format('DD/MM/YYYY HH:mm');
        const historyItems = [
            ...previousLogs.map(
                h => `   ${getStepEmoji(h.attempt)} Lần ${h.attempt}: ${dayjs(h.sentAt).format('DD/MM/YYYY HH:mm')}${h.sentByName ? ` (${h.sentByName})` : ''}`
            ),
            `   🔴 Lần ${attemptNumber} (Hiện tại): ${currentTimeStr}${currentLog?.sentByName ? ` (${currentLog.sentByName})` : ''}`,
        ];
        historyBlock = [
            `📊 LỊCH SỬ CÁC LẦN GỬI (${attemptNumber} LẦN):`,
            ...historyItems,
        ].join('\n');
    }

    const lines = [
        ...headerLines,
        `🏢 Đơn vị phụ trách: ${ticket.vendorName || 'Đối tác ngoài'}`,
        `📌 Sự cố: ${ticket.ten_loi || 'Hỗ trợ kỹ thuật'}`,
        ticket.ma_ba ? `📄 Mã Bệnh Án: ${ticket.ma_ba}` : null,
        dept ? `🏥 Khoa/Phòng yêu cầu: ${dept}` : null,
        nguoiBao ? `👤 Người báo: ${nguoiBao} ${sdt ? `(SĐT: ${sdt})` : ''}` : null,
        ticket.assigneeName ? `👨‍💻 Kỹ thuật CNTT phụ trách: ${ticket.assigneeName} ${ticket.assigneePhone ? `(SĐT: ${ticket.assigneePhone})` : ''}` : null,
        ticket.it_note ? `⚙️ Yêu cầu kỹ thuật & Kế hoạch: ${ticket.it_note}` : null,
        ticket.vendorExpectedReturnAt ? `⏰ Hạn hoàn thành: ${dayjs(ticket.vendorExpectedReturnAt).format('DD/MM/YYYY')}` : null,
        ticket.vendorTicketCode ? `🎫 Mã ticket hãng: ${ticket.vendorTicketCode}` : null,
        ticket.vendorResponse ? `💬 Ý kiến / Phản hồi từ đối tác: ${ticket.vendorResponse}` : null,
        historyBlock,
        `🔗 Link xem chi tiết & tệp đính kèm: ${shareUrl}`,
        attemptNumber >= 2 ? `════════════════════════════` : `----------------------------------------`
    ].filter(Boolean).join('\n');

    if (typeof navigator !== 'undefined' && navigator.clipboard) {
        navigator.clipboard.writeText(lines)
            .then(() => message.success(`Đã sao chép tin nhắn Zalo (Lần ${attemptNumber}) kèm liên kết!`))
            .catch(() => message.error('Không thể sao chép tin nhắn'));
    }
}

export function shareTicketToVendorZalo(
    ticket: any,
    options?: {
        deptName?: string;
        onLogged?: (result?: any) => void;
    }
) {
    if (!ticket?.id) return;
    const currentHistory = getVendorSendHistory(ticket);
    const currentAttempt = currentHistory.length;
    const nextAttempt = currentAttempt + 1;
    const lastSent = currentAttempt > 0 ? currentHistory[currentAttempt - 1] : null;
    const vendorName = ticket.vendorName || 'Đối tác ngoài';
    const issueSummary = ticket.ten_loi || 'Yêu cầu hỗ trợ kỹ thuật';

    const confirmTitle =
        nextAttempt >= 3
            ? `🚨 Xác nhận gửi nhắc KHẨN CẤP (Lần ${nextAttempt})`
            : nextAttempt === 2
              ? `🔔 Xác nhận gửi nhắc đối tác (Lần 2)`
              : `📋 Xác nhận gửi Zalo đối tác (Lần 1)`;

    const okButtonClass =
        nextAttempt >= 3
            ? '!bg-red-600 hover:!bg-red-700 !border-red-600'
            : nextAttempt === 2
              ? '!bg-orange-500 hover:!bg-orange-600 !border-orange-500'
              : '!bg-blue-600 hover:!bg-blue-500 !border-blue-600';

    let modalInstance: { destroy: () => void } | null = null;

    modalInstance = Modal.confirm({
        title: confirmTitle,
        centered: true,
        width: 480,
        okText: `Xác nhận gửi & Tăng Lần ${nextAttempt}`,
        cancelText: 'Hủy',
        okButtonProps: {
            className: okButtonClass,
        },
        content: React.createElement(
            'div',
            { className: 'space-y-2.5 pt-1 text-slate-700 text-[13px]' },
            React.createElement(
                'div',
                { className: 'rounded-lg bg-slate-50 border border-slate-200 p-2.5 space-y-1' },
                React.createElement(
                    'div',
                    null,
                    React.createElement('span', { className: 'font-semibold text-slate-800' }, 'Đơn vị: '),
                    vendorName
                ),
                React.createElement(
                    'div',
                    { className: 'line-clamp-2' },
                    React.createElement('span', { className: 'font-semibold text-slate-800' }, 'Sự cố: '),
                    issueSummary
                ),
                currentAttempt > 0
                    ? React.createElement(
                          'div',
                          { className: 'text-xs text-amber-700 font-medium pt-0.5' },
                          `Lịch sử hiện tại: Đã gửi ${currentAttempt} lần`,
                          lastSent?.sentAt ? ` (gần nhất: ${dayjs(lastSent.sentAt).format('DD/MM HH:mm')})` : ''
                      )
                    : React.createElement(
                          'div',
                          { className: 'text-xs text-blue-600 font-medium pt-0.5' },
                          'Đây là lần gửi Zalo đầu tiên (Lần 1) cho đối tác.'
                      )
            ),
            React.createElement(
                'div',
                { className: 'text-xs text-slate-500 leading-relaxed' },
                `Chỉ bấm "Xác nhận gửi & Tăng Lần ${nextAttempt}" khi bạn thực sự gửi lại cho đối tác. Hệ thống sẽ sao chép tin nhắn và lưu lịch sử Lần ${nextAttempt}.`
            ),
            currentAttempt > 0
                ? React.createElement(
                      'div',
                      { className: 'pt-2 border-t border-slate-100 flex items-center justify-between gap-2' },
                      React.createElement(
                          'span',
                          { className: 'text-xs text-slate-500' },
                          'Chỉ muốn lấy lại nội dung cũ?'
                      ),
                      React.createElement(
                          Button,
                          {
                              size: 'small',
                              type: 'default',
                              className: 'text-xs',
                              onClick: () => {
                                  copyTicketZaloMessage(ticket, {
                                      deptName: options?.deptName,
                                      attempt: currentAttempt,
                                      history: currentHistory,
                                  });
                                  modalInstance?.destroy();
                              },
                          },
                          `Chỉ copy Lần ${currentAttempt} (không nhảy số)`
                      )
                  )
                : null
        ),
        onOk: async () => {
            // 1. Copy ngay vào clipboard trong thao tác xác nhận của người dùng
            copyTicketZaloMessage(ticket, {
                deptName: options?.deptName,
                attempt: nextAttempt,
                history: currentHistory,
            });

            // 2. Ghi nhận lần gửi mới vào hệ thống sau khi người dùng đã xác nhận
            try {
                const res = await fetch(`${getBasePath()}/api/error-management/it-requests`, {
                    method: 'PUT',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({
                        id: ticket.id,
                        action: 'LOG_VENDOR_SEND',
                        channel: 'ZALO_SHARE',
                        vendorId: ticket.vendorId || null,
                        vendorName: ticket.vendorName || null,
                        note: ticket.it_note || null,
                    }),
                });
                if (res.ok) {
                    const updated = await res.json().catch(() => null);
                    options?.onLogged?.(updated);
                } else {
                    message.warning('Đã sao chép tin nhắn nhưng chưa lưu được lịch sử lần gửi lên máy chủ.');
                }
            } catch (err) {
                console.error('Lỗi ghi nhận lịch sử gửi Zalo đối tác:', err);
                message.warning('Đã sao chép tin nhắn nhưng gặp lỗi kết nối khi lưu lịch sử lần gửi.');
            }
        },
    });
}
