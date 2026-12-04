'use client';

import React from 'react';
import { Button, Modal, Select, Space, Table, Tag, Typography } from 'antd';
import type { ColumnsType } from 'antd/es/table';
import { UndoOutlined } from '@ant-design/icons';
import type { DepartmentGroupConfig } from '../_types';
import { classifyDepartmentCategory, DEFAULT_DEPT_GROUP_CONFIG } from '../_utils/reconcileEngine';

const { Text } = Typography;

interface GroupRuleConfigModalProps {
    open: boolean;
    availableDepts: string[];
    config: DepartmentGroupConfig;
    onChange: (next: DepartmentGroupConfig) => void;
    onReset: () => void;
    onClose: () => void;
}

interface DeptRow {
    deptName: string;
    resolvedGroup: 'CDHA_TDCN' | 'XET_NGHIEM';
    isOverridden: boolean;
}

export default function GroupRuleConfigModal({
    open,
    availableDepts,
    config,
    onChange,
    onReset,
    onClose,
}: GroupRuleConfigModalProps) {
    const allDepts = Array.from(
        new Set([...availableDepts, ...Object.keys(config.departmentOverrides)])
    ).sort();

    const rows: DeptRow[] = allDepts.map((dept) => ({
        deptName: dept,
        resolvedGroup: classifyDepartmentCategory(dept, '', undefined, config),
        isOverridden: Boolean(config.departmentOverrides[dept]),
    }));

    const handleDeptOverride = (deptName: string, group: 'CDHA_TDCN' | 'XET_NGHIEM') => {
        onChange({
            ...config,
            departmentOverrides: {
                ...config.departmentOverrides,
                [deptName]: group,
            },
        });
    };

    const columns: ColumnsType<DeptRow> = [
        {
            title: 'Khoa phòng thực hiện (từ file HIS)',
            dataIndex: 'deptName',
            render: (name: string, r) => (
                <div>
                    <span className="font-medium text-slate-800">{name}</span>
                    {r.isOverridden ? (
                        <Tag color="blue" className="ml-2">
                            Đã chỉnh tay
                        </Tag>
                    ) : null}
                </div>
            ),
        },
        {
            title: 'Xếp vào Nhóm trên File Tổng',
            dataIndex: 'resolvedGroup',
            width: 310,
            render: (val: 'CDHA_TDCN' | 'XET_NGHIEM', record) => (
                <Select
                    size="small"
                    style={{ width: '100%' }}
                    value={val}
                    onChange={(nextVal: 'CDHA_TDCN' | 'XET_NGHIEM') =>
                        handleDeptOverride(record.deptName, nextVal)
                    }
                    options={[
                        {
                            value: 'CDHA_TDCN',
                            label: 'II. Chẩn đoán hình ảnh và thăm dò chức năng',
                        },
                        {
                            value: 'XET_NGHIEM',
                            label: 'III. Xét nghiệm',
                        },
                    ]}
                />
            ),
        },
    ];

    return (
        <Modal
            title="Cấu hình phân nhóm dịch vụ (II. CĐHA-TDCN / III. Xét nghiệm)"
            open={open}
            onCancel={onClose}
            width={880}
            footer={[
                <Button key="reset" icon={<UndoOutlined />} onClick={onReset}>
                    Khôi phục mặc định
                </Button>,
                <Button key="done" type="primary" onClick={onClose}>
                    Áp dụng & Đóng
                </Button>,
            ]}
        >
            <div className="space-y-4">
                <Text type="secondary" className="block text-xs">
                    Phần <strong>I. Khám lâm sàng tổng quát</strong> được cố định mặc định (8 mục). Các dịch vụ còn lại sẽ dựa vào cột{' '}
                    <strong>Khoa phòng thực hiện</strong> trong file HIS để xếp vào Nhóm II hoặc Nhóm III theo quy tắc dưới đây (lưu trên trình duyệt).
                </Text>

                <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                    <div className="rounded-lg border border-slate-200 p-3 space-y-1.5">
                        <div className="text-xs font-semibold text-sky-900">
                            Từ khóa tự nhận diện Nhóm II (CĐHA &amp; TDCN)
                        </div>
                        <Select
                            mode="tags"
                            size="small"
                            style={{ width: '100%' }}
                            value={config.cdhaKeywords}
                            onChange={(vals: string[]) =>
                                onChange({ ...config, cdhaKeywords: vals })
                            }
                            placeholder="Nhập từ khóa..."
                        />
                    </div>

                    <div className="rounded-lg border border-slate-200 p-3 space-y-1.5">
                        <div className="text-xs font-semibold text-emerald-900">
                            Từ khóa tự nhận diện Nhóm III (Xét nghiệm)
                        </div>
                        <Select
                            mode="tags"
                            size="small"
                            style={{ width: '100%' }}
                            value={config.xetNghiemKeywords}
                            onChange={(vals: string[]) =>
                                onChange({ ...config, xetNghiemKeywords: vals })
                            }
                            placeholder="Nhập từ khóa..."
                        />
                    </div>
                </div>

                <div>
                    <Space className="mb-2">
                        <span className="text-xs font-semibold text-slate-700">
                            Danh sách Khoa phòng thực hiện phát hiện được ({rows.length}):
                        </span>
                    </Space>
                    <Table<DeptRow>
                        rowKey="deptName"
                        size="small"
                        columns={columns}
                        dataSource={rows}
                        pagination={{ pageSize: 8 }}
                        locale={{
                            emptyText:
                                'Nạp file HIS có map cột "Khoa phòng thực hiện" để xem và chỉnh trực tiếp từng khoa.',
                        }}
                    />
                </div>
            </div>
        </Modal>
    );
}

export { DEFAULT_DEPT_GROUP_CONFIG };

