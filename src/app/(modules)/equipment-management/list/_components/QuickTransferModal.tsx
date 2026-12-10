'use client';

import React, { useEffect, useState } from 'react';
import { Alert, Form, Input, InputNumber, Modal, Select, message } from 'antd';
import { SwapOutlined } from '@ant-design/icons';

export interface TransferEquipmentTarget {
    id: string;
    ma_vttb: string;
    ten_vttb: string;
    catalog_id?: string | null;
    asset_domain?: string | null;
    quantity: number;
    quanly_serial: boolean;
    warehouse_id: string;
    warehouse?: {
        id: string;
        name: string;
        department?: { ten_khoa: string } | null;
    } | null;
}

export interface WarehouseOption {
    id: string;
    code: string;
    name: string;
    department_id: string;
    warehouse_type: string;
    department?: { ma_khoa: string; ten_khoa: string } | null;
}

interface QuickTransferModalProps {
    open: boolean;
    equipment: TransferEquipmentTarget | null;
    warehouses: WarehouseOption[];
    onClose: () => void;
    onSuccess: () => void;
}

export default function QuickTransferModal({
    open,
    equipment,
    warehouses,
    onClose,
    onSuccess,
}: QuickTransferModalProps) {
    const [form] = Form.useForm();
    const [submitting, setSubmitting] = useState(false);

    useEffect(() => {
        if (open && equipment) {
            form.setFieldsValue({
                to_warehouse_id: undefined,
                quantity: equipment.quanly_serial ? 1 : equipment.quantity,
                deliverer_name: '',
                notes: '',
            });
        }
    }, [open, equipment, form]);

    const handleSubmit = async () => {
        if (!equipment) return;
        try {
            const values = await form.validateFields();
            setSubmitting(true);
            const now = new Date();
            const res = await fetch('/api/inventory-vouchers', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    voucher_code: `CK-${Date.now().toString(36).toUpperCase()}`,
                    type: 'XUAT_KHO',
                    sub_type: 'XUAT_CHUYEN_KHO',
                    fiscal_year: now.getFullYear(),
                    from_warehouse_id: equipment.warehouse_id,
                    to_warehouse_id: values.to_warehouse_id,
                    document_date: now.toISOString(),
                    deliverer_name: values.deliverer_name || null,
                    notes: values.notes || `Chuyển kho nhanh thiết bị ${equipment.ma_vttb}`,
                    status: 'APPROVED',
                    details: [
                        {
                            equipment_id: equipment.id,
                            catalog_id: equipment.catalog_id || null,
                            asset_domain: equipment.asset_domain || null,
                            ten_vttb: equipment.ten_vttb,
                            quantity: Number(values.quantity) || 1,
                        },
                    ],
                }),
            });

            const data = await res.json();
            if (!res.ok) {
                message.error(data.error || 'Lỗi khi chuyển kho');
                return;
            }
            message.success(`Đã chuyển kho thiết bị "${equipment.ten_vttb}" và ghi Sổ cái!`);
            onSuccess();
        } catch {
            // validation error handled by form
        } finally {
            setSubmitting(false);
        }
    };

    const destOptions = warehouses
        .filter((w) => w.id !== equipment?.warehouse_id)
        .map((w) => ({
            value: w.id,
            label: `${w.name} (${w.department?.ten_khoa || w.department_id})`,
        }));

    return (
        <Modal
            title={
                <span>
                    <SwapOutlined className="mr-2 text-blue-600" />
                    Chuyển kho nhanh thiết bị
                </span>
            }
            open={open}
            onCancel={onClose}
            onOk={handleSubmit}
            confirmLoading={submitting}
            okText="Xác nhận Chuyển kho"
            cancelText="Hủy"
            destroyOnHidden
        >
            {equipment && (
                <div className="space-y-4">
                    <Alert
                        type="info"
                        showIcon
                        title={`${equipment.ten_vttb} (${equipment.ma_vttb})`}
                        description={`Kho nguồn: ${equipment.warehouse?.name || '-'} — Tồn khả dụng: ${equipment.quantity}`}
                    />
                    <Form form={form} layout="vertical">
                        <Form.Item
                            name="to_warehouse_id"
                            label="Kho nhận (Khoa / Phòng đích)"
                            rules={[{ required: true, message: 'Vui lòng chọn kho nhận' }]}
                        >
                            <Select
                                showSearch
                                optionFilterProp="label"
                                placeholder="Chọn kho nhận..."
                                options={destOptions}
                            />
                        </Form.Item>
                        <Form.Item
                            name="quantity"
                            label="Số lượng chuyển"
                            rules={[{ required: true, message: 'Nhập số lượng' }]}
                        >
                            <InputNumber
                                min={1}
                                max={equipment.quantity}
                                disabled={equipment.quanly_serial}
                                className="w-full"
                            />
                        </Form.Item>
                        <Form.Item name="deliverer_name" label="Người bàn giao / tiếp nhận">
                            <Input placeholder="Nhập tên cán bộ giao nhận..." />
                        </Form.Item>
                        <Form.Item name="notes" label="Ghi chú điều chuyển">
                            <Input.TextArea rows={2} placeholder="Lý do điều chuyển..." />
                        </Form.Item>
                    </Form>
                </div>
            )}
        </Modal>
    );
}

