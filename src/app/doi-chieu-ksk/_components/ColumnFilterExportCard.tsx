'use client';

import React, { useMemo } from 'react';
import {
    Alert,
    Button,
    Card,
    Checkbox,
    Divider,
    Input,
    Select,
    Space,
    Tag,
    Typography,
} from 'antd';
import {
    DeleteOutlined,
    FileZipOutlined,
    FilterOutlined,
    PlusOutlined,
} from '@ant-design/icons';
import type {
    BatchSplitColumnDef,
    BatchSplitGroupPreview,
    BatchSplitMode,
    ColumnConditionRule,
    ColumnFilterOperator,
    ColumnFilterSource,
    ParsedExamineeDataset,
    ParsedHisDataset,
} from '../_types';
import { getUniqueColumnValues } from '../_utils/columnFilter';

const { Text } = Typography;

interface ColumnFilterExportCardProps {
    enabled: boolean;
    onToggleEnabled: (enabled: boolean) => void;
    hisDataset: ParsedHisDataset | null;
    examineeDataset: ParsedExamineeDataset | null;
    rules: ColumnConditionRule[];
    onChangeRules: (next: ColumnConditionRule[]) => void;
    splitEnabled: boolean;
    onToggleSplitEnabled: (enabled: boolean) => void;
    hasUploadedPackage: boolean;
    useAutoPackageFromHis: boolean;
    onToggleUseAutoPackageFromHis: (val: boolean) => void;
    splitColumns: BatchSplitColumnDef[];
    onChangeSplitColumns: (next: BatchSplitColumnDef[]) => void;
    splitMode: BatchSplitMode;
    onChangeSplitMode: (mode: BatchSplitMode) => void;
    splitKeywordText: string;
    onChangeSplitKeywordText: (val: string) => void;
    includeUnmatchedGroup: boolean;
    onChangeIncludeUnmatchedGroup: (val: boolean) => void;
    batchGroups: BatchSplitGroupPreview[];
    filteredHisRowCount: number;
    filteredExamineeCount: number;
    canExportBatch: boolean;
    exportingBatch: boolean;
    onExportBatchZip: () => void;
}

function encodeColKey(source: ColumnFilterSource, columnName: string): string {
    return `${source}::${columnName}`;
}

function decodeColKey(encoded: string): { source: ColumnFilterSource; columnName: string } {
    const idx = encoded.indexOf('::');
    if (idx === -1) return { source: 'HIS', columnName: encoded };
    const src = encoded.slice(0, idx) as ColumnFilterSource;
    return {
        source: src === 'EXAMINEE' ? 'EXAMINEE' : 'HIS',
        columnName: encoded.slice(idx + 2),
    };
}

export default function ColumnFilterExportCard({
    enabled,
    onToggleEnabled,
    hisDataset,
    examineeDataset,
    rules,
    onChangeRules,
    splitEnabled,
    onToggleSplitEnabled,
    hasUploadedPackage,
    useAutoPackageFromHis,
    onToggleUseAutoPackageFromHis,
    splitColumns,
    onChangeSplitColumns,
    splitMode,
    onChangeSplitMode,
    splitKeywordText,
    onChangeSplitKeywordText,
    includeUnmatchedGroup,
    onChangeIncludeUnmatchedGroup,
    batchGroups,
    filteredHisRowCount,
    filteredExamineeCount,
    canExportBatch,
    exportingBatch,
    onExportBatchZip,
}: ColumnFilterExportCardProps) {
    const columnOptionGroups = useMemo(() => {
        const groups: {
            label: string;
            options: { value: string; label: string }[];
        }[] = [];

        if (hisDataset && hisDataset.availableColumns.length > 0) {
            groups.push({
                label: 'Cột trong File HIS',
                options: hisDataset.availableColumns.map((c) => ({
                    value: encodeColKey('HIS', c),
                    label: `[HIS] ${c}`,
                })),
            });
        }
        if (examineeDataset && examineeDataset.availableColumns.length > 0) {
            groups.push({
                label: 'Cột trong File DS Khám',
                options: examineeDataset.availableColumns.map((c) => ({
                    value: encodeColKey('EXAMINEE', c),
                    label: `[DS Khám] ${c}`,
                })),
            });
        }
        return groups;
    }, [hisDataset, examineeDataset]);

    const defaultColumnSuggestion = useMemo((): {
        source: ColumnFilterSource;
        columnName: string;
    } => {
        const hisCols = hisDataset?.availableColumns || [];
        const addrHis = hisCols.find((c) => c.toLowerCase().includes('địa chỉ'));
        if (addrHis) return { source: 'HIS', columnName: addrHis };
        const exCols = examineeDataset?.availableColumns || [];
        const workEx = exCols.find(
            (c) =>
                c.toLowerCase().includes('nơi làm việc') ||
                c.toLowerCase().includes('đơn vị') ||
                c.toLowerCase().includes('địa chỉ')
        );
        if (workEx) return { source: 'EXAMINEE', columnName: workEx };
        if (hisCols.length > 0) return { source: 'HIS', columnName: hisCols[0] };
        if (exCols.length > 0) return { source: 'EXAMINEE', columnName: exCols[0] };
        return { source: 'HIS', columnName: '' };
    }, [hisDataset, examineeDataset]);

    const handleAddRule = () => {
        const nextRule: ColumnConditionRule = {
            id: `rule-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
            source: defaultColumnSuggestion.source,
            columnName: defaultColumnSuggestion.columnName,
            operator: 'IN_LIST',
            selectedValues: [],
            keywordText: '',
        };
        onChangeRules([...rules, nextRule]);
    };

    const handleUpdateRule = (id: string, patch: Partial<ColumnConditionRule>) => {
        onChangeRules(rules.map((r) => (r.id === id ? { ...r, ...patch } : r)));
    };

    const handleRemoveRule = (id: string) => {
        onChangeRules(rules.filter((r) => r.id !== id));
    };

    const hasAnyDataset = Boolean(hisDataset || examineeDataset);

    return (
        <Card
            size="small"
            className="border-indigo-200 bg-indigo-50/30 shadow-sm"
            title={
                <div className="flex flex-wrap items-center justify-between gap-2">
                    <Checkbox
                        checked={enabled}
                        disabled={!hasAnyDataset}
                        onChange={(e) => onToggleEnabled(e.target.checked)}
                    >
                        <Space size={6}>
                            <FilterOutlined className="text-indigo-600" />
                            <span className="font-semibold text-slate-800">
                                Lọc &amp; Tách xuất theo cột Excel (VD: Địa chỉ xã, Nơi làm việc, Đợt khám...)
                            </span>
                        </Space>
                    </Checkbox>
                    {enabled && hasAnyDataset ? (
                        <Tag color="geekblue">
                            Đang chọn: {filteredHisRowCount} dòng HIS
                            {examineeDataset ? ` | ${filteredExamineeCount} người DS Khám` : ''}
                        </Tag>
                    ) : null}
                </div>
            }
        >
            {!enabled ? (
                <Text type="secondary" className="text-xs">
                    Tích vào ô trên nếu bạn muốn lọc điều kiện theo 1 hoặc nhiều cột Excel (VD: chỉ lấy bệnh nhân ở{' '}
                    <strong>Xã Đồng Đăng</strong>, <strong>Xã Gia Cát</strong>...) hoặc tự động tách mỗi địa chỉ / đơn
                    vị thành 1 file Excel riêng.
                </Text>
            ) : (
                <div className="space-y-3 text-xs">
                    {/* Phần A: Điều kiện lọc nhiều cột */}
                    <div className="space-y-2">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                            <span className="font-semibold text-slate-700">
                                1. Điều kiện lọc dữ liệu (tùy chọn — kết hợp VÀ giữa nhiều cột):
                            </span>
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
                            <Text type="secondary" className="block">
                                Chưa có điều kiện lọc — đang lấy toàn bộ dữ liệu đã nạp. Bấm{' '}
                                <strong>Thêm điều kiện cột</strong> nếu muốn lọc theo cột cụ thể.
                            </Text>
                        ) : (
                            <div className="space-y-2">
                                {rules.map((rule, idx) => {
                                    const uniqueOptions =
                                        rule.operator === 'IN_LIST' && rule.columnName
                                            ? getUniqueColumnValues(
                                                  rule.source,
                                                  rule.columnName,
                                                  hisDataset,
                                                  examineeDataset
                                              )
                                            : [];

                                    return (
                                        <div
                                            key={rule.id}
                                            className="flex flex-wrap items-center gap-2 rounded-lg border border-indigo-100 bg-white p-2"
                                        >
                                            <Tag color="blue" className="m-0">
                                                {idx === 0 ? 'Lọc' : 'VÀ'}
                                            </Tag>
                                            <Select
                                                size="small"
                                                showSearch
                                                style={{ width: 220 }}
                                                placeholder="Chọn cột Excel..."
                                                value={
                                                    rule.columnName
                                                        ? encodeColKey(rule.source, rule.columnName)
                                                        : undefined
                                                }
                                                options={columnOptionGroups}
                                                onChange={(encoded: string) => {
                                                    const { source, columnName } = decodeColKey(encoded);
                                                    handleUpdateRule(rule.id, {
                                                        source,
                                                        columnName,
                                                        selectedValues: [],
                                                    });
                                                }}
                                            />
                                            <Select<ColumnFilterOperator>
                                                size="small"
                                                style={{ width: 175 }}
                                                value={rule.operator}
                                                onChange={(op) =>
                                                    handleUpdateRule(rule.id, { operator: op })
                                                }
                                                options={[
                                                    { value: 'IN_LIST', label: 'Chọn từ danh sách' },
                                                    { value: 'CONTAINS_ANY', label: 'Chứa từ khóa' },
                                                    {
                                                        value: 'NOT_CONTAINS_ANY',
                                                        label: 'Không chứa từ khóa',
                                                    },
                                                ]}
                                            />
                                            {rule.operator === 'IN_LIST' ? (
                                                <Select
                                                    mode="multiple"
                                                    size="small"
                                                    showSearch
                                                    allowClear
                                                    maxTagCount="responsive"
                                                    className="flex-1 min-w-[240px]"
                                                    placeholder="Chọn 1 hoặc nhiều giá trị (để trống = tất cả)..."
                                                    value={rule.selectedValues}
                                                    options={uniqueOptions}
                                                    filterOption={(input, option) =>
                                                        String(option?.label ?? '')
                                                            .toLowerCase()
                                                            .includes(input.trim().toLowerCase())
                                                    }
                                                    onChange={(vals: string[]) =>
                                                        handleUpdateRule(rule.id, {
                                                            selectedValues: vals,
                                                        })
                                                    }
                                                />
                                            ) : (
                                                <Input
                                                    size="small"
                                                    allowClear
                                                    className="flex-1 min-w-[240px]"
                                                    placeholder="Nhập từ khóa cách nhau bởi dấu phẩy (VD: Xã Đồng Đăng, Xã Gia Cát)"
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
                                    );
                                })}
                            </div>
                        )}
                    </div>

                    <Divider className="!my-2" />

                    {/* Chế độ tổng hợp dịch vụ (không cần File Gói) */}
                    <div className="flex flex-wrap items-center justify-between gap-2 rounded border border-sky-100 bg-sky-50/60 px-2.5 py-1.5">
                        {!hasUploadedPackage ? (
                            <Text type="success" className="text-xs font-medium">
                                Đang tự tổng hợp toàn bộ dịch vụ HIS vào Nhóm II, III (giữ nguyên Phần I 160.000đ) — không cần nạp File Gói khám.
                            </Text>
                        ) : (
                            <Checkbox
                                checked={useAutoPackageFromHis}
                                onChange={(e) => onToggleUseAutoPackageFromHis(e.target.checked)}
                            >
                                <span className="font-medium text-slate-700">
                                    Không dựa vào File Gói — tự lấy tất cả dịch vụ từ HIS đưa vào Nhóm II, III (giữ nguyên Phần I)
                                </span>
                            </Checkbox>
                        )}
                    </div>

                    <Divider className="!my-2" />

                    {/* Phần B: Tách xuất mỗi nhóm thành 1 file Excel riêng */}
                    <div className="space-y-2">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                            <Checkbox
                                checked={splitEnabled}
                                onChange={(e) => onToggleSplitEnabled(e.target.checked)}
                            >
                                <span className="font-semibold text-slate-700">
                                    2. Tự động tách mỗi giá trị / nhóm giống nhau thành 1 file Excel riêng (tải về .zip)
                                </span>
                            </Checkbox>
                        </div>

                        {splitEnabled ? (
                            <div className="rounded-lg border border-indigo-200 bg-white p-3 space-y-2.5">
                                <div className="flex flex-wrap items-center gap-2">
                                    <span className="text-slate-600 shrink-0">Cột dùng tách file:</span>
                                    <Select
                                        mode="multiple"
                                        size="small"
                                        showSearch
                                        allowClear
                                        style={{ minWidth: 260, flex: 1 }}
                                        placeholder="Chọn 1 hoặc nhiều cột (VD: Địa chỉ)..."
                                        value={splitColumns.map((c) => encodeColKey(c.source, c.columnName))}
                                        options={columnOptionGroups}
                                        onChange={(vals: string[]) =>
                                            onChangeSplitColumns(vals.map((v) => decodeColKey(v)))
                                        }
                                    />
                                    <span className="text-slate-600 shrink-0">Cách gom nhóm:</span>
                                    <Select<BatchSplitMode>
                                        size="small"
                                        style={{ width: 230 }}
                                        value={splitMode}
                                        onChange={onChangeSplitMode}
                                        options={[
                                            {
                                                value: 'EXACT_VALUES',
                                                label: 'Mỗi giá trị giống nhau = 1 file',
                                            },
                                            {
                                                value: 'KEYWORD_GROUPS',
                                                label: 'Gom theo danh sách từ khóa',
                                            },
                                        ]}
                                    />
                                </div>

                                {splitMode === 'KEYWORD_GROUPS' ? (
                                    <div className="flex flex-wrap items-center gap-2">
                                        <span className="text-slate-600 shrink-0">Từ khóa tách file:</span>
                                        <Input
                                            size="small"
                                            allowClear
                                            className="flex-1 min-w-[260px]"
                                            placeholder="Nhập các từ khóa phân cách bằng dấu phẩy (VD: Xã Đồng Đăng, Xã Gia Cát)"
                                            value={splitKeywordText}
                                            onChange={(e) => onChangeSplitKeywordText(e.target.value)}
                                        />
                                        <Checkbox
                                            checked={includeUnmatchedGroup}
                                            onChange={(e) =>
                                                onChangeIncludeUnmatchedGroup(e.target.checked)
                                            }
                                        >
                                            Xuất thêm file &ldquo;Nhóm còn lại&rdquo;
                                        </Checkbox>
                                    </div>
                                ) : null}

                                {splitColumns.length === 0 ? (
                                    <Alert
                                        type="info"
                                        showIcon
                                        title="Hãy chọn ít nhất 1 cột dùng tách file (VD: [HIS] Địa chỉ hoặc [DS Khám] Nơi làm việc)."
                                    />
                                ) : batchGroups.length === 0 ? (
                                    <Alert
                                        type="warning"
                                        showIcon
                                        title="Không có nhóm dữ liệu nào khớp với điều kiện tách hiện tại."
                                    />
                                ) : (
                                    <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                                        <div className="flex flex-wrap items-center gap-1.5 flex-1">
                                            <span className="text-slate-600 font-medium">
                                                Sẽ xuất {batchGroups.length} file Excel:
                                            </span>
                                            {batchGroups.slice(0, 12).map((g) => (
                                                <Tag key={g.groupKey} color="purple">
                                                    {g.groupLabel} ({g.hisPatientCount > 0 ? `${g.hisPatientCount} BN` : `${g.examineeCount} DS`} |{' '}
                                                    {g.hisRowCount} dòng)
                                                </Tag>
                                            ))}
                                            {batchGroups.length > 12 ? (
                                                <Tag>...và {batchGroups.length - 12} nhóm nữa</Tag>
                                            ) : null}
                                        </div>
                                        <Button
                                            type="primary"
                                            size="small"
                                            icon={<FileZipOutlined />}
                                            disabled={!canExportBatch || batchGroups.length === 0}
                                            loading={exportingBatch}
                                            onClick={onExportBatchZip}
                                        >
                                            Xuất {batchGroups.length} file Excel (.zip)
                                        </Button>
                                    </div>
                                )}
                            </div>
                        ) : null}
                    </div>
                </div>
            )}
        </Card>
    );
}

