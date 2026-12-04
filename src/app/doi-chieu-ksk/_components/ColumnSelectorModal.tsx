'use client';

import React from 'react';
import { Modal, Checkbox, Input, Button, Space, Tag, Typography } from 'antd';
import { ArrowUpOutlined, ArrowDownOutlined, UndoOutlined } from '@ant-design/icons';
import type { ExportColumnOption } from '../_types';

const { Text } = Typography;

interface ColumnSelectorModalProps {
    open: boolean;
    columns: ExportColumnOption[];
    onChange: (nextColumns: ExportColumnOption[]) => void;
    onReset: () => void;
    onClose: () => void;
}

export default function ColumnSelectorModal({
    open,
    columns,
    onChange,
    onReset,
    onClose,
}: ColumnSelectorModalProps) {
    const toggleColumn = (key: string, checked: boolean) => {
        onChange(
            columns.map((col) => (col.key === key ? { ...col, enabled: checked } : col))
        );
    };

    const renameColumn = (key: string, label: string) => {
        onChange(
            columns.map((col) => (col.key === key ? { ...col, label } : col))
        );
    };

    const moveColumn = (index: number, direction: -1 | 1) => {
        const targetIndex = index + direction;
        if (targetIndex < 0 || targetIndex >= columns.length) return;
        const copy = [...columns];
        const [item] = copy.splice(index, 1);
        copy.splice(targetIndex, 0, item);
        onChange(copy);
    };

    const selectAll = (enabled: boolean) => {
        onChange(columns.map((col) => ({ ...col, enabled })));
    };

    const enabledCount = columns.filter((c) => c.enabled).length;

    return (
        <Modal
            title="Tùy chọn & Sắp xếp cột đầu ra (Sheet Chi tiết Bệnh nhân)"
            open={open}
            onCancel={onClose}
            width={760}
            footer={[
                <Button key="reset" icon={<UndoOutlined />} onClick={onReset}>
                    Khôi phục mặc định
                </Button>,
                <Button key="close" type="primary" onClick={onClose}>
                    Xong ({enabledCount} cột đang chọn)
                </Button>,
            ]}
        >
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                <Text type="secondary">
                    Tick chọn các cột muốn xuất ra Sheet 2, sửa tên cột hoặc đổi thứ tự hiển thị.
                </Text>
                <Space>
                    <Button size="small" onClick={() => selectAll(true)}>
                        Chọn tất cả
                    </Button>
                    <Button size="small" onClick={() => selectAll(false)}>
                        Bỏ chọn tất cả
                    </Button>
                </Space>
            </div>

            <div className="max-h-[420px] overflow-y-auto rounded border border-slate-200 divide-y divide-slate-100">
                {columns.map((col, idx) => (
                    <div
                        key={col.key}
                        className="flex items-center gap-3 px-3 py-2 hover:bg-slate-50"
                    >
                        <Checkbox
                            checked={col.enabled}
                            onChange={(e) => toggleColumn(col.key, e.target.checked)}
                        />
                        <Tag
                            color={
                                col.source === 'SYSTEM'
                                    ? 'blue'
                                    : col.source === 'EXAMINEE'
                                      ? 'purple'
                                      : 'default'
                            }
                        >
                            {col.source === 'SYSTEM'
                                ? 'Đối chiếu'
                                : col.source === 'EXAMINEE'
                                  ? 'DS Khám'
                                  : 'File HIS'}
                        </Tag>
                        <Input
                            size="small"
                            value={col.label}
                            onChange={(e) => renameColumn(col.key, e.target.value)}
                            className="flex-1"
                            placeholder="Tên cột đầu ra"
                        />
                        <Space size={4}>
                            <Button
                                size="small"
                                icon={<ArrowUpOutlined />}
                                disabled={idx === 0}
                                onClick={() => moveColumn(idx, -1)}
                                title="Đưa lên"
                            />
                            <Button
                                size="small"
                                icon={<ArrowDownOutlined />}
                                disabled={idx === columns.length - 1}
                                onClick={() => moveColumn(idx, 1)}
                                title="Đưa xuống"
                            />
                        </Space>
                    </div>
                ))}
            </div>
        </Modal>
    );
}

