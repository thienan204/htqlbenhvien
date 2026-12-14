'use client';

import React from 'react';
import { Tag, Tooltip } from 'antd';
import dayjs from 'dayjs';
import { getVendorStatusMeta } from '@/lib/vendorStatus';

interface VendorExternalStatusTagProps {
    ticket: any;
    showPending?: boolean;
    compact?: boolean;
}

export const VendorExternalStatusTag: React.FC<VendorExternalStatusTagProps> = ({
    ticket,
    showPending = false,
    compact = false,
}) => {
    const meta = getVendorStatusMeta(ticket);

    if (!meta.isDone && !showPending) {
        return null;
    }

    const tooltipParts = [meta.label];
    if (meta.updatedBy) {
        tooltipParts.push(`Cập nhật bởi: ${meta.updatedBy}`);
    }
    if (meta.updatedAt) {
        tooltipParts.push(`Lúc: ${dayjs(meta.updatedAt).format('DD/MM/YYYY HH:mm')}`);
    }

    return (
        <Tooltip title={tooltipParts.join(' • ')}>
            <Tag
                color={meta.color}
                className={
                    compact
                        ? 'm-0 text-[10px] font-semibold px-1.5 py-0 rounded inline-flex items-center gap-1'
                        : 'm-0 text-[11px] font-semibold px-2 py-0.5 rounded inline-flex items-center gap-1'
                }
            >
                <span>{meta.emoji}</span>
                <span>{compact ? meta.shortLabel : meta.label}</span>
            </Tag>
        </Tooltip>
    );
};
