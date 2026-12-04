'use client';

import React, { useState } from 'react';
import {
    Alert,
    Button,
    Col,
    InputNumber,
    Modal,
    Row,
    Select,
    Space,
    Table,
    Tag,
    Typography,
} from 'antd';
import type { ColumnsType } from 'antd/es/table';
import { ReloadOutlined } from '@ant-design/icons';
import type {
    InspectedPreviewRow,
    InspectedWorkbookState,
    MappingSourceKind,
    SourceColumnMapping,
} from '../_types';
import {
    getFieldsForSource,
    getMissingRequiredMappingKeys,
    inspectWorkbookForMapping,
} from '../_utils/excelParser';

const { Text } = Typography;

export interface AppliedMappingConfig {
    sheetName: string;
    headerRowNumber: number;
    dataStartRowNumber: number;
    mapping: SourceColumnMapping;
    labelMapping: Record<string, string>;
}

interface ColumnMappingModalProps {
    open: boolean;
    sourceKind: MappingSourceKind;
    fileName: string;
    buffer: ArrayBuffer;
    initialSheet?: string;
    initialHeaderRow?: number;
    initialDataStartRow?: number;
    initialMapping?: SourceColumnMapping;
    onApply: (config: AppliedMappingConfig) => void;
    onCancel: () => void;
}

const SOURCE_TITLES: Record<MappingSourceKind, string> = {
    PACKAGE: 'Map cột: File Gói Khám Sức Khỏe',
    EXAMINEE: 'Map cột: Danh sách Khám Sức Khỏe',
    HIS: 'Map cột: Dữ liệu thô thực hiện HIS',
};

export default function ColumnMappingModal({
    open,
    sourceKind,
    fileName,
    buffer,
    initialSheet,
    initialHeaderRow,
    initialDataStartRow,
    initialMapping,
    onApply,
    onCancel,
}: ColumnMappingModalProps) {
    const [initResult] = useState<{
        inspected: InspectedWorkbookState | null;
        mapping: SourceColumnMapping;
        error: string | null;
    }>(() => {
        try {
            const state = inspectWorkbookForMapping(buffer, fileName, sourceKind, {
                sheetName: initialSheet,
                headerRowNumber: initialHeaderRow,
                dataStartRowNumber: initialDataStartRow,
            });
            return {
                inspected: state,
                mapping: initialMapping ? { ...state.mapping, ...initialMapping } : state.mapping,
                error: null,
            };
        } catch (err) {
            return {
                inspected: null,
                mapping: {},
                error: err instanceof Error ? err.message : 'Không đọc được dữ liệu file.',
            };
        }
    });

    const [inspected, setInspected] = useState<InspectedWorkbookState | null>(initResult.inspected);
    const [mapping, setMapping] = useState<SourceColumnMapping>(initResult.mapping);
    const [errorMsg, setErrorMsg] = useState<string | null>(initResult.error);

    if (!open || !inspected) {
        return null;
    }

    const fields = getFieldsForSource(sourceKind);
    const missingKeys = getMissingRequiredMappingKeys(sourceKind, mapping);

    const reInspect = (opts: {
        sheetName?: string;
        headerRowNumber?: number;
        dataStartRowNumber?: number;
    }) => {
        try {
            const next = inspectWorkbookForMapping(buffer, fileName, sourceKind, opts);
            setInspected(next);
            setMapping(next.mapping);
            setErrorMsg(null);
        } catch (err) {
            setErrorMsg(err instanceof Error ? err.message : 'Lỗi đọc lại sheet.');
        }
    };

    const columnOptions = inspected.columns.map((c) => ({
        value: c.index,
        label: c.sampleValue
            ? `${c.colLetter} — ${c.label} (VD: ${c.sampleValue})`
            : `${c.colLetter} — ${c.label}`,
    }));

    const maxPreviewCols = inspected.previewRows.reduce(
        (max, r) => Math.max(max, r.cells.length),
        0
    );

    const previewColumns: ColumnsType<InspectedPreviewRow> = [
        {
            title: 'Dòng',
            dataIndex: 'rowNumber',
            width: 78,
            fixed: 'left',
            align: 'center',
            render: (num: number) =>
                num === inspected.headerRowNumber ? (
                    <Tag color="blue">Tiêu đề ({num})</Tag>
                ) : num === inspected.dataStartRowNumber ? (
                    <Tag color="green">Dữ liệu ({num})</Tag>
                ) : (
                    <span className="text-xs text-slate-500">{num}</span>
                ),
        },
        ...Array.from({ length: maxPreviewCols }).map((_, cIdx) => ({
            title: String.fromCharCode(65 + cIdx),
            key: `col-${cIdx}`,
            width: 140,
            render: (_val: unknown, row: InspectedPreviewRow) => (
                <span className="text-xs text-slate-700">{row.cells[cIdx] || ''}</span>
            ),
        })),
    ];

    const handleConfirm = () => {
        if (missingKeys.length > 0) {
            const missingLabels = fields
                .filter((f) => missingKeys.includes(f.key))
                .map((f) => f.label);
            setErrorMsg(
                `Vui lòng map đủ các trường bắt buộc: ${missingLabels.join(', ')}${
                    sourceKind === 'HIS'
                        ? ' (và chọn ít nhất 1 trong: Mã BN, Mã BA hoặc Họ tên)'
                        : ''
                }.`
            );
            return;
        }

        const labelMapping: Record<string, string> = {};
        for (const [k, colIdx] of Object.entries(mapping)) {
            if (colIdx !== null && colIdx !== undefined) {
                const colMeta = inspected.columns.find((c) => c.index === colIdx);
                if (colMeta) labelMapping[k] = colMeta.label;
            }
        }

        onApply({
            sheetName: inspected.selectedSheet,
            headerRowNumber: inspected.headerRowNumber,
            dataStartRowNumber: inspected.dataStartRowNumber,
            mapping,
            labelMapping,
        });
    };

    return (
        <Modal
            title={`${SOURCE_TITLES[sourceKind]} — ${fileName}`}
            open={open}
            onCancel={onCancel}
            width={1020}
            footer={[
                <Button key="cancel" onClick={onCancel}>
                    Hủy
                </Button>,
                <Button key="apply" type="primary" onClick={handleConfirm}>
                    Áp dụng cấu hình cột
                </Button>,
            ]}
        >
            <div className="space-y-4">
                {errorMsg ? <Alert type="error" showIcon title={errorMsg} /> : null}

                <div className="flex flex-wrap items-center gap-4 rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs">
                    <Space size={6}>
                        <span className="font-medium">Sheet:</span>
                        <Select
                            size="small"
                            style={{ minWidth: 180 }}
                            value={inspected.selectedSheet}
                            onChange={(sheetName) => reInspect({ sheetName })}
                            options={inspected.sheetNames.map((s) => ({ value: s, label: s }))}
                        />
                    </Space>
                    <Space size={6}>
                        <span className="font-medium">Dòng tiêu đề:</span>
                        <InputNumber
                            size="small"
                            min={1}
                            max={Math.max(1, inspected.totalRows)}
                            value={inspected.headerRowNumber}
                            onChange={(val) => {
                                if (typeof val === 'number' && val >= 1) {
                                    reInspect({
                                        sheetName: inspected.selectedSheet,
                                        headerRowNumber: val,
                                    });
                                }
                            }}
                        />
                    </Space>
                    <Space size={6}>
                        <span className="font-medium">Dòng bắt đầu dữ liệu:</span>
                        <InputNumber
                            size="small"
                            min={inspected.headerRowNumber + 1}
                            max={Math.max(inspected.headerRowNumber + 1, inspected.totalRows)}
                            value={inspected.dataStartRowNumber}
                            onChange={(val) => {
                                if (typeof val === 'number' && val > inspected.headerRowNumber) {
                                    reInspect({
                                        sheetName: inspected.selectedSheet,
                                        headerRowNumber: inspected.headerRowNumber,
                                        dataStartRowNumber: val,
                                    });
                                }
                            }}
                        />
                    </Space>
                    <Button
                        size="small"
                        icon={<ReloadOutlined />}
                        onClick={() => reInspect({ sheetName: inspected.selectedSheet })}
                    >
                        Tự nhận diện lại
                    </Button>
                </div>

                <div>
                    <Text type="secondary" className="mb-1.5 block text-xs">
                        Xem trước 15 dòng đầu (bấm vào một dòng bất kỳ để đặt làm <strong>Dòng tiêu đề</strong>):
                    </Text>
                    <Table<InspectedPreviewRow>
                        rowKey="rowNumber"
                        size="small"
                        columns={previewColumns}
                        dataSource={inspected.previewRows}
                        pagination={false}
                        scroll={{ x: 'max-content', y: 190 }}
                        onRow={(record) => ({
                            onClick: () =>
                                reInspect({
                                    sheetName: inspected.selectedSheet,
                                    headerRowNumber: record.rowNumber,
                                }),
                            style: { cursor: 'pointer' },
                        })}
                        rowClassName={(record) =>
                            record.rowNumber === inspected.headerRowNumber
                                ? 'bg-sky-100/70'
                                : record.rowNumber === inspected.dataStartRowNumber
                                  ? 'bg-emerald-50/70'
                                  : ''
                        }
                    />
                </div>

                <div className="rounded-lg border border-slate-200 p-3">
                    <div className="mb-2 flex items-center justify-between">
                        <span className="font-semibold text-slate-800">
                            Ghép cột trong file vào các trường đối chiếu
                        </span>
                        {missingKeys.length > 0 ? (
                            <Tag color="warning">Còn thiếu {missingKeys.length} trường bắt buộc</Tag>
                        ) : (
                            <Tag color="success">Đã map đủ trường bắt buộc</Tag>
                        )}
                    </div>

                    <Row gutter={[12, 10]}>
                        {fields.map((field) => {
                            const val = mapping[field.key] ?? null;
                            const isMissing = missingKeys.includes(field.key);
                            return (
                                <Col xs={24} md={12} key={field.key}>
                                    <div className="space-y-1">
                                        <div className="flex items-center justify-between text-xs">
                                            <span className="font-medium text-slate-700">
                                                {field.label}
                                                {field.required ? (
                                                    <span className="ml-1 text-red-500">*</span>
                                                ) : null}
                                            </span>
                                            {field.hint ? (
                                                <span className="text-[11px] text-slate-400">
                                                    {field.hint}
                                                </span>
                                            ) : null}
                                        </div>
                                        <Select
                                            allowClear
                                            showSearch
                                            optionFilterProp="label"
                                            size="small"
                                            style={{ width: '100%' }}
                                            status={isMissing ? 'error' : undefined}
                                            placeholder="-- Không dùng / Chọn cột --"
                                            value={val}
                                            options={columnOptions}
                                            onChange={(nextCol) =>
                                                setMapping((prev) => ({
                                                    ...prev,
                                                    [field.key]:
                                                        nextCol === undefined ? null : nextCol,
                                                }))
                                            }
                                        />
                                    </div>
                                </Col>
                            );
                        })}
                    </Row>
                </div>
            </div>
        </Modal>
    );
}
