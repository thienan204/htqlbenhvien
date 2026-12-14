'use client';

import React from 'react';
import { Popover, Tag } from 'antd';
import { HistoryOutlined, ShareAltOutlined, ShopOutlined } from '@ant-design/icons';
import dayjs from 'dayjs';
import { getVendorSendHistory } from '../utils/shareUtils';

interface VendorSendHistoryBadgeProps {
    ticket: { id: string; dynamicFields?: Record<string, any> | null };
    className?: string;
}

/**
 * Component hiển thị số lần đã gửi sang Công ty Đối tác ngoài kèm Popover xem chi tiết từng lần (Lần 1, Lần 2, Lần 3...)
 */
export const VendorSendHistoryBadge: React.FC<VendorSendHistoryBadgeProps> = ({ ticket, className }) => {
    const history = getVendorSendHistory(ticket);
    if (history.length === 0) return null;

    const totalCount = history.length;

    return (
        <Popover
            trigger="click"
            placement="bottomLeft"
            title={
                <div className="flex items-center gap-1.5 text-xs font-bold text-amber-950">
                    <HistoryOutlined className="text-amber-600" />
                    <span>Lịch sử các lần gửi Đối tác ({totalCount} lần)</span>
                </div>
            }
            content={
                <div className="w-[300px] max-w-[85vw] space-y-2 max-h-[260px] overflow-y-auto py-0.5">
                    {history.map((item, idx) => (
                        <div
                            key={`${item.attempt}-${idx}`}
                            className="p-2 rounded-lg bg-slate-50 border border-slate-200 text-xs space-y-1"
                        >
                            <div className="flex items-center justify-between gap-2">
                                <Tag
                                    color={item.attempt >= 2 ? 'orange' : 'blue'}
                                    className="m-0 font-bold text-[10px]"
                                >
                                    Lần {item.attempt}
                                </Tag>
                                <span className="text-[11px] text-slate-500 font-mono">
                                    {dayjs(item.sentAt).format('DD/MM/YYYY HH:mm')}
                                </span>
                            </div>
                            <div className="text-slate-700 flex items-center gap-1 flex-wrap">
                                {item.channel === 'ZALO_SHARE' ? (
                                    <ShareAltOutlined className="text-blue-600" />
                                ) : (
                                    <ShopOutlined className="text-amber-600" />
                                )}
                                <span className="font-semibold">{item.sentByName}</span>
                                <span className="text-slate-400">•</span>
                                <span className="text-[11px] text-slate-600">
                                    {item.channel === 'ZALO_SHARE' ? 'Copy share Zalo' : 'Chuyển đối tác'}
                                </span>
                            </div>
                            {item.vendorName && (
                                <div className="text-[11px] text-amber-800">
                                    Đơn vị: <strong>{item.vendorName}</strong>
                                </div>
                            )}
                        </div>
                    ))}
                </div>
            }
        >
            <Tag
                color={totalCount >= 2 ? 'volcano' : 'geekblue'}
                className={`m-0 text-[10px] font-bold cursor-pointer inline-flex items-center gap-1 select-none ${className || ''}`}
                title="Bấm để xem chi tiết từng lần gửi công ty đối tác"
            >
                <HistoryOutlined />
                <span>Đã gửi: {totalCount} lần</span>
            </Tag>
        </Popover>
    );
};

