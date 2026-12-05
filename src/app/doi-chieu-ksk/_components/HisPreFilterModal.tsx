'use client';

import React, { useMemo, useState } from 'react';
import {
    Alert,
    Button,
    Input,
    Modal,
    Select,
    Space,
    Tag,
    Typography,
} from 'antd';
import { DeleteOutlined, FilterOutlined, PlusOutlined } from '@ant-design/icons';
import type { ColumnConditionRule, ColumnFilterOperator } from '../_types';
import {
    EMPTY_CELL_SENTINEL,
    type HisPreFilterSnapshot,
    matchesConditionRule,
    normalizeCompareKey,
} from '../_utils/excelParser';

const { Text } = Typography;

interface HisPreFilterModalProps {
    open: boolean;
    fileName: string;
    snapshot: HisPreFilterSnapshot;
    initialRules: ColumnConditionRule[];
    onApply: (rules: ColumnConditionRule[]) => void;
    onLoadAll: () => void;
    onCancel: () => void;
}

function getDefaultColumn(headers: string[]): string {
    return (
        headers.find((h) => h.toLowerCase().includes('địa chỉ')) ||
        headers.find((h) => h.toLowerCase().includes('khoa')) ||
        headers[0] ||
        ''
    );
}

export default function HisPreFilterModal({
    open,
    fileName,
    snapshot,
    initialRules,
    onApply,
    onLoadAll,
    onCancel,
}: HisPreFilterModalProps) {
    const [rules, setRules] = useState<ColumnConditionRule[]>(() => {
        if (initialRules.length > 0) return initialRules;
        const defaultCol = getDefaultColumn(snapshot.headers);
        if (!defaultCol) return [];
        return [
            {
                id: `prefilter-${Date.now()}`,
                source: 'HIS',
                columnName: defaultCol,
                operator: 'CONTAINS_ANY',
                selectedValues: [],
                keywordText: '',
            },
        ];
    });

    const headerIndexMap = useMemo(() => {
        const map = new Map<string, number>();
        snapshot.headers.forEach((h, idx) => {
            map.set(normalizeCompareKey(h), idx);
        });
        return map;
    }, [snapshot.headers]);

    const columnOptions = useMemo(
        () => snapshot.headers.map((h) => ({ value: h, label: h })),
        [snapshot.headers]
    );

    const uniqueValuesByCol = useMemo(() => {
        const cache = new Map<string, { value: string; label: string; count: number }[]>();
        for (const r of rules) {
            if (r.operator !== 'IN_LIST' || !r.columnName || cache.has(r.columnName)) continue;
            const colIdx = headerIndexMap.get(normalizeCompareKey(r.columnName));
            if (colIdx === undefined) continue;

            const counts = new Map<string, { display: string; count: number }>();
            for (const row of snapshot.rowsTextMatrix) {
                const rawVal = row[colIdx] || '';
                const key = rawVal === '' ? EMPTY_CELL_SENTINEL : normalizeCompareKey(rawVal);
                const cur = counts.get(key);
                if (cur) {
                    cur.count += 1;
                } else {
                    counts.set(key, {
                        display: rawVal === '' ? '(Trống)' : rawVal,
                        count: 1,
                    });
                }
            }

            cache.set(
                r.columnName,
                Array.from(counts.entries())
                    .map(([normKey, info]) => ({
                        value: normKey === EMPTY_CELL_SENTINEL ? EMPTY_CELL_SENTINEL : info.display,
                        label: `${info.display} (${info.count})`,
                        count: info.count,
                    }))
                    .sort((a, b) => b.count - a.count || a.label.localeCompare(b.label, 'vi'))
            );
        }
        return cache;
    }, [rules, headerIndexMap, snapshot.rowsTextMatrix]);

    const matchedRowCount = useMemo(() => {
        const resolved = rules
            .filter((r) => Boolean(r.columnName))
            .map((r) => ({
                rule: r,
                colIdx: headerIndexMap.get(normalizeCompareKey(r.columnName)),
            }))
            .filter((x): x is { rule: ColumnConditionRule; colIdx: number } => x.colIdx !== undefined);

        if (resolved.length === 0) return snapshot.totalDataRows;

        let count = 0;
        for (const row of snapshot.rowsTextMatrix) {
            const pass = resolved.every(({ rule, colIdx }) =>
                matchesConditionRule(row[colIdx] || '', rule)
            );
            if (pass) count += 1;
        }
        return count;
    }, [rules, headerIndexMap, snapshot.rowsTextMatrix, snapshot.totalDataRows]);

    const handleAddRule = () => {
        const defaultCol = getDefaultColumn(snapshot.headers);
        setRules((prev) => [
            ...prev,
            {
                id: `prefilter-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
                source: 'HIS',
                columnName: defaultCol,
                operator: 'CONTAINS_ANY',
                selectedValues: [],
                keywordText: '',
            },
        ]);
    };

    const handleUpdateRule = (id: string, patch: Partial<ColumnConditionRule>) => {
        setRules((prev) => prev.map((r) => (r.id === id ? { ...r, ...patch } : r)));
    };

    const handleRemoveRule = (id: string) => {
        setRules((prev) => prev.filter((r) => r.id !== id));
    };

    const handleApplyClick = () => {
        const cleaned = rules.filter((r) => {
            if (!r.columnName) return false;
            if (r.operator === 'IN_LIST') return r.selectedValues.length > 0;
            return r.keywordText.trim().length > 0;
        });
        onApply(cleaned);
    };

    return (
        <Modal
            title={
                <Space>
                    <FilterOutlined className="text-emerald-600" />
                    <span>Lọc dữ liệu ngay khi nạp file HIS: {fileName}</span>
                </Space>
            }
            open={open}
            onCancel={onCancel}
            width={880}
            footer={[
                <Button key="cancel" onClick={onCancel}>
                    Đóng
                </Button>,
                <Button key="all" onClick={onLoadAll}>
                    Nạp toàn bộ ({snapshot.totalDataRows.toLocaleString('vi-VN')} dòng)
                </Button>,
                <Button
                    key="apply"
                    type="primary"
                    disabled={matchedRowCount === 0}
                    onClick={handleApplyClick}
                >
                    Áp dụng lọc &amp; Nạp ({matchedRowCount.toLocaleString('vi-VN')} dòng)
                </Button>,
            ]}
        >
            <div className="space-y-3">
                <Alert
                    type="info"
                    showIcon
                    title={`File gốc có ${snapshot.totalDataRows.toLocaleString('vi-VN')} dòng dữ liệu — Sau lọc giữ lại ${matchedRowCount.toLocaleString('vi-VN')} dòng`}
                    description="Chỉ các dòng thỏa điều kiện mới được nạp vào bộ nhớ để đối chiếu và xuất Excel, giúp giảm nhẹ RAM và xử lý nhanh khi file rất lớn."
                />

                <div className="flex items-center justify-between">
                    <Text strong className="text-xs text-slate-700">
                        Điều kiện lọc khi nạp (kết hợp VÀ giữa các dòng):
                    </Text>
                    <Button
                        size="small"
                        type="dashed"
                        icon={<PlusOutlined />}
                        onClick={handleAddRule}
                    >
                        Thêm điều kiện cột
                    </Button>
                </div>

                {rules.length === 0 ? (
                    <Text type="secondary" className="block text-xs">
                        Chưa có điều kiện lọc nào (sẽ nạp toàn bộ {snapshot.totalDataRows.toLocaleString('vi-VN')} dòng).
                    </Text>
                ) : (
                    <div className="space-y-2 max-h-72 overflow-y-auto pr-1">
                        {rules.map((rule, idx) => (
                            <div
                                key={rule.id}
                                className="flex flex-wrap items-center gap-2 rounded-lg border border-slate-200 bg-slate-50/70 p-2"
                            >
                                <Tag color="blue" className="m-0">
                                    {idx === 0 ? 'Lọc' : 'VÀ'}
                                </Tag>
                                <Select
                                    size="small"
                                    showSearch
                                    style={{ width: 210 }}
                                    placeholder="Chọn cột HIS..."
                                    value={rule.columnName || undefined}
                                    options={columnOptions}
                                    onChange={(colName: string) =>
                                        handleUpdateRule(rule.id, {
                                            columnName: colName,
                                            selectedValues: [],
                                        })
                                    }
                                />
                                <Select<ColumnFilterOperator>
                                    size="small"
                                    style={{ width: 175 }}
                                    value={rule.operator}
                                    onChange={(op) => handleUpdateRule(rule.id, { operator: op })}
                                    options={[
                                        { value: 'CONTAINS_ANY', label: 'Chứa từ khóa' },
                                        { value: 'IN_LIST', label: 'Chọn từ danh sách' },
                                        { value: 'NOT_CONTAINS_ANY', label: 'Không chứa từ khóa' },
                                    ]}
                                />
                                {rule.operator === 'IN_LIST' ? (
                                    <Select
                                        mode="multiple"
                                        size="small"
                                        showSearch
                                        allowClear
                                        maxTagCount="responsive"
                                        className="flex-1 min-w-[230px]"
                                        placeholder="Chọn giá trị..."
                                        value={rule.selectedValues}
                                        options={uniqueValuesByCol.get(rule.columnName) || []}
                                        filterOption={(input, option) =>
                                            String(option?.label ?? '')
                                                .toLowerCase()
                                                .includes(input.trim().toLowerCase())
                                        }
                                        onChange={(vals: string[]) =>
                                            handleUpdateRule(rule.id, { selectedValues: vals })
                                        }
                                    />
                                ) : (
                                    <Input
                                        size="small"
                                        allowClear
                                        className="flex-1 min-w-[230px]"
                                        placeholder="Nhập từ khóa cách nhau bởi dấu phẩy (VD: Đồng Đăng, Gia Cát)"
                                        value={rule.keywordText}
                                        onChange={(e) =>
                                            handleUpdateRule(rule.id, {
                                                keywordText: e.target.value,
                                            })
                                        }
                                    />
                                )}
                                <Button
                                    size="small"
                                    type="text"
                                    danger
                                    icon={<DeleteOutlined />}
                                    onClick={() => handleRemoveRule(rule.id)}
                                />
                            </div>
                        ))}
                    </div>
                )}
            </div>
        </Modal>
    );
}

