'use client';

import React from 'react';
import { Alert, Button, Modal, Space, Tag, Typography } from 'antd';
import { ExclamationCircleOutlined } from '@ant-design/icons';

const { Text } = Typography;

export interface LinkedSyncWarningData {
    title: string;
    description: string;
    changedFields?: string[];
    linkedItems?: Array<{ id: string; code?: string | null; label: string; subLabel?: string | null }>;
    onlySourceLabel: string;
    bothLabel: string;
}

interface LinkedSyncWarningModalProps {
    open: boolean;
    loading?: boolean;
    data: LinkedSyncWarningData | null;
    onCancel: () => void;
    onConfirmOnlySource: () => void;
    onConfirmBoth: () => void;
}

export default function LinkedSyncWarningModal({
    open,
    loading = false,
    data,
    onCancel,
    onConfirmOnlySource,
    onConfirmBoth,
}: LinkedSyncWarningModalProps) {
    return (
        <Modal
            open={open}
            title={
                <Space>
                    <ExclamationCircleOutlined className="text-amber-500 text-lg" />
                    <span>{data?.title || 'Cảnh báo đồng bộ dữ liệu liên kết'}</span>
                </Space>
            }
            onCancel={onCancel}
            width={620}
            footer={[
                <Button key="cancel" disabled={loading} onClick={onCancel}>
                    Hủy thao tác
                </Button>,
                <Button key="only_source" disabled={loading} onClick={onConfirmOnlySource}>
                    {data?.onlySourceLabel || 'Chỉ lưu bên này'}
                </Button>,
                <Button
                    key="both"
                    type="primary"
                    loading={loading}
                    onClick={onConfirmBoth}
                    className="bg-amber-600 hover:bg-amber-700 border-none"
                >
                    {data?.bothLabel || 'Đồng bộ cập nhật cả 2 bên'}
                </Button>,
            ]}
        >
            {data && (
                <div className="space-y-3">
                    <Alert type="warning" showIcon title={data.description} />

                    {data.changedFields && data.changedFields.length > 0 && (
                        <div>
                            <Text strong className="text-xs text-slate-600 block mb-1">
                                Các trường sẽ được cập nhật sang bên liên kết:
                            </Text>
                            <div className="flex flex-wrap gap-1">
                                {data.changedFields.map((field) => (
                                    <Tag key={field} color="orange">
                                        {field}
                                    </Tag>
                                ))}
                            </div>
                        </div>
                    )}

                    {data.linkedItems && data.linkedItems.length > 0 && (
                        <div>
                            <Text strong className="text-xs text-slate-600 block mb-1">
                                Các bản ghi liên kết bị ảnh hưởng ({data.linkedItems.length}):
                            </Text>
                            <div className="max-h-40 overflow-y-auto border border-slate-200 rounded p-2 bg-slate-50 space-y-1">
                                {data.linkedItems.map((it) => (
                                    <div key={it.id} className="text-xs flex flex-wrap items-center gap-2">
                                        {it.code && <Tag color="blue">{it.code}</Tag>}
                                        <span className="font-medium text-slate-800">{it.label}</span>
                                        {it.subLabel && <Text type="secondary">({it.subLabel})</Text>}
                                    </div>
                                ))}
                            </div>
                        </div>
                    )}
                </div>
            )}
        </Modal>
    );
}

