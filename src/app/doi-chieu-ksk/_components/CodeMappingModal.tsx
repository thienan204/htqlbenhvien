'use client';

import React, { useMemo, useState } from 'react';
import { Modal, Select, Table, Tag, Typography, Button, Space, Alert } from 'antd';
import { ThunderboltOutlined } from '@ant-design/icons';
import type { ColumnsType } from 'antd/es/table';
import type { ContractPackageRow, RawHisRow } from '../_types';
import { getPackageMappingKey, suggestAutoCodeMappings } from '../_utils/reconcileEngine';

const { Text } = Typography;

const currencyFormatter = new Intl.NumberFormat('vi-VN');

interface CodeMappingModalProps {
    open: boolean;
    packageRows: ContractPackageRow[];
    outOfPackageRows: RawHisRow[];
    allHisRows: RawHisRow[];
    codeMappings: Record<string, string[]>;
    onChangeMappings: (next: Record<string, string[]>) => void;
    onClose: () => void;
}

export default function CodeMappingModal({
    open,
    packageRows,
    outOfPackageRows,
    allHisRows,
    codeMappings,
    onChangeMappings,
    onClose,
}: CodeMappingModalProps) {
    const [autoSuggestNote, setAutoSuggestNote] = useState<string | null>(null);

    // Hiển thị tất cả dòng dịch vụ trong Gói (kể cả dòng Gói chưa có MÃ DỊCH VỤ)
    const serviceItems = useMemo(
        () => packageRows.filter((r) => r.kind === 'SERVICE'),
        [packageRows]
    );

    const hisCodeOptions = useMemo(() => {
        const outOfPackageCodes = new Set(
            outOfPackageRows.map((r) => r.maDichVu).filter(Boolean)
        );
        const optionMap = new Map<
            string,
            { value: string; label: string; isOutOfPackage: boolean }
        >();

        const combinedHis = [...outOfPackageRows, ...allHisRows];
        for (const r of combinedHis) {
            if (!r.maDichVu || optionMap.has(r.maDichVu)) continue;
            const isOut = outOfPackageCodes.has(r.maDichVu);
            const priceSuffix =
                r.giaVienPhi > 0 ? ` (${currencyFormatter.format(r.giaVienPhi)}đ)` : '';
            optionMap.set(r.maDichVu, {
                value: r.maDichVu,
                label: isOut
                    ? `★ Chưa khớp: ${r.maDichVu} — ${r.tenDichVu}${priceSuffix}`
                    : `${r.maDichVu} — ${r.tenDichVu}${priceSuffix}`,
                isOutOfPackage: isOut,
            });
        }

        for (const aliasList of Object.values(codeMappings)) {
            for (const alias of aliasList) {
                if (alias && !optionMap.has(alias)) {
                    optionMap.set(alias, {
                        value: alias,
                        label: `${alias} (đã ánh xạ)`,
                        isOutOfPackage: false,
                    });
                }
            }
        }

        return Array.from(optionMap.values())
            .sort((a, b) => {
                if (a.isOutOfPackage !== b.isOutOfPackage) {
                    return a.isOutOfPackage ? -1 : 1;
                }
                return a.label.localeCompare(b.label, 'vi');
            })
            .map(({ value, label }) => ({ value, label }));
    }, [outOfPackageRows, allHisRows, codeMappings]);

    const handleUpdateRow = (mappingKey: string, aliases: string[]) => {
        const next = { ...codeMappings };
        if (aliases.length === 0) {
            delete next[mappingKey];
        } else {
            next[mappingKey] = aliases;
        }
        onChangeMappings(next);
    };

    const handleAutoSuggest = () => {
        const sourceHis = allHisRows.length > 0 ? allHisRows : outOfPackageRows;
        const suggested = suggestAutoCodeMappings(packageRows, sourceHis, codeMappings);
        const addedCount = Object.keys(suggested).filter((k) => !codeMappings[k]?.length).length;
        onChangeMappings(suggested);
        if (addedCount > 0) {
            setAutoSuggestNote(`Đã tự động gợi ý ánh xạ thêm ${addedCount} dịch vụ theo tên gần giống.`);
        } else {
            setAutoSuggestNote(
                'Không tìm thấy thêm dịch vụ mới có tên đủ tương đồng trong dữ liệu HIS hiện tại. Bạn có thể gõ tên dịch vụ vào ô bên phải để chọn thủ công.'
            );
        }
    };

    const missingCodeCount = useMemo(
        () => serviceItems.filter((r) => !r.maDichVu).length,
        [serviceItems]
    );

    const columns: ColumnsType<ContractPackageRow> = [
        {
            title: 'STT',
            dataIndex: 'stt',
            width: 64,
            align: 'center',
        },
        {
            title: 'Dịch vụ trong Gói',
            dataIndex: 'danhMuc',
            render: (text: string, record) => (
                <div>
                    <div className="font-medium text-slate-800">{text}</div>
                    {record.maDichVu ? (
                        <Tag color="geekblue" className="mt-1">
                            {record.maDichVu}
                        </Tag>
                    ) : (
                        <Tag color="orange" className="mt-1">
                            Gói chưa có mã
                        </Tag>
                    )}
                </div>
            ),
        },
        {
            title: 'Mã tương đương trong file HIS (tìm theo mã hoặc tên DV)',
            key: 'mapped',
            width: 410,
            render: (_val, record) => {
                const mappingKey = getPackageMappingKey(record);
                return (
                    <Select
                        mode="tags"
                        showSearch
                        allowClear
                        style={{ width: '100%' }}
                        placeholder="Gõ tên hoặc chọn mã dịch vụ HIS..."
                        value={codeMappings[mappingKey] || []}
                        options={hisCodeOptions}
                        filterOption={(input, option) =>
                            String(option?.label ?? '')
                                .toLowerCase()
                                .includes(input.trim().toLowerCase())
                        }
                        onChange={(vals: string[]) => handleUpdateRow(mappingKey, vals)}
                    />
                );
            },
        },
    ];

    return (
        <Modal
            title="Ánh xạ mã dịch vụ giữa File Gói và File HIS"
            open={open}
            onCancel={() => {
                setAutoSuggestNote(null);
                onClose();
            }}
            width={940}
            footer={[
                <Button
                    key="clear"
                    onClick={() => {
                        setAutoSuggestNote(null);
                        onChangeMappings({});
                    }}
                >
                    Xóa toàn bộ ánh xạ
                </Button>,
                <Button
                    key="done"
                    type="primary"
                    onClick={() => {
                        setAutoSuggestNote(null);
                        onClose();
                    }}
                >
                    Áp dụng & Đóng
                </Button>,
            ]}
        >
            <div className="mb-3 flex flex-wrap items-start justify-between gap-2">
                <Text type="secondary" className="flex-1 min-w-[280px]">
                    Dùng khi kỹ thuật trong Gói có mã khác mã HIS (VD: <Text code>25.0074.1736</Text> ↔{' '}
                    <Text code>25.0073.1</Text>) hoặc khi <strong>Gói chưa có Mã DV</strong>
                    {missingCodeCount > 0 ? ` (hiện có ${missingCodeCount} dịch vụ chưa có mã)` : ''}. Cấu
                    hình được tự động lưu trên trình duyệt.
                </Text>
                <Space>
                    <Button
                        icon={<ThunderboltOutlined />}
                        type="dashed"
                        disabled={serviceItems.length === 0 || (allHisRows.length === 0 && outOfPackageRows.length === 0)}
                        onClick={handleAutoSuggest}
                    >
                        Tự gợi ý khớp theo tên
                    </Button>
                </Space>
            </div>

            {autoSuggestNote ? (
                <Alert
                    type="info"
                    showIcon
                    closable
                    className="mb-3"
                    title={autoSuggestNote}
                    onClose={() => setAutoSuggestNote(null)}
                />
            ) : null}

            <Table<ContractPackageRow>
                rowKey="id"
                size="small"
                columns={columns}
                dataSource={serviceItems}
                pagination={{ pageSize: 8 }}
                scroll={{ y: 380 }}
            />
        </Modal>
    );
}

