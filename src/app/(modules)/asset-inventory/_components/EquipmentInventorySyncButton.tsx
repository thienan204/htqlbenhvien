'use client';

import React, { useState } from 'react';
import { Button, Checkbox, Form, Input, InputNumber, Modal, Radio, Select, Space, message } from 'antd';
import { AuditOutlined } from '@ant-design/icons';
import { useRouter } from 'next/navigation';

interface EquipmentInventorySyncButtonProps {
    departments?: Array<{ ma_khoa: string; ten_khoa: string }>;
    defaultMaKhoa?: string | null;
    isAdmin?: boolean;
}

export default function EquipmentInventorySyncButton({
    departments = [],
    defaultMaKhoa,
    isAdmin = false,
}: EquipmentInventorySyncButtonProps) {
    const router = useRouter();
    const [open, setOpen] = useState(false);
    const [loading, setLoading] = useState(false);

    const nextDefaultYear = new Date().getFullYear();
    const [year, setYear] = useState<number>(nextDefaultYear);
    const [scope, setScope] = useState<'ALL' | 'DEPARTMENT'>(isAdmin && !defaultMaKhoa ? 'ALL' : 'DEPARTMENT');
    const [maKhoa, setMaKhoa] = useState<string>(defaultMaKhoa || '');
    const [batchCode, setBatchCode] = useState<'MAIN' | 'AFTER_CLEAN'>('AFTER_CLEAN');
    const [batchName, setBatchName] = useState<string>(`Kiểm kê đối chiếu sau làm sạch năm ${nextDefaultYear}`);
    const [prefillKk, setPrefillKk] = useState<boolean>(true);
    const [overwrite, setOverwrite] = useState<boolean>(false);

    const handleOpen = () => {
        if (defaultMaKhoa) setMaKhoa(defaultMaKhoa);
        setOpen(true);
    };

    const handleGenerate = async () => {
        if (scope === 'DEPARTMENT' && !maKhoa) {
            message.warning('Vui lòng chọn Khoa/Phòng cần tạo kiểm kê');
            return;
        }
        setLoading(true);
        try {
            const res = await fetch('/api/asset-inventory/generate-from-equipment', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    inventory_year: year,
                    scope,
                    ma_khoa: scope === 'DEPARTMENT' ? maKhoa : undefined,
                    source_mode: 'EQUIPMENT',
                    batch_code: batchCode,
                    prefill_kk: prefillKk,
                    overwrite,
                    batch_name: batchName,
                }),
            });
            const data = await res.json();
            if (!res.ok) {
                message.error(data.error || 'Không thể khởi tạo kỳ kiểm kê');
                return;
            }
            message.success(data.message);
            setOpen(false);
            router.push(`/asset-inventory?year=${year}`);
        } catch {
            message.error('Lỗi kết nối khi tạo kỳ kiểm kê');
        } finally {
            setLoading(false);
        }
    };

    return (
        <>
            <Button
                icon={<AuditOutlined />}
                onClick={handleOpen}
                className="border-emerald-600 text-emerald-700 hover:text-emerald-800"
            >
                Tạo kiểm kê năm
            </Button>

            <Modal
                title="Khởi tạo kỳ Kiểm kê Tài sản từ Danh sách Thiết bị"
                open={open}
                onCancel={() => setOpen(false)}
                onOk={handleGenerate}
                confirmLoading={loading}
                okText="Khởi tạo & Mở Module Kiểm kê"
                cancelText="Hủy"
            >
                <Form layout="vertical">
                    <Form.Item label="Năm kiểm kê" required>
                        <InputNumber
                            className="w-full"
                            min={2020}
                            max={2099}
                            value={year}
                            onChange={(v) => {
                                const y = v || nextDefaultYear;
                                setYear(y);
                                setBatchName(`Kiểm kê tài sản năm ${y}`);
                            }}
                        />
                    </Form.Item>

                    <Form.Item label="Loại đợt kiểm kê">
                        <Radio.Group
                            value={batchCode}
                            onChange={(e) => {
                                const code = e.target.value;
                                setBatchCode(code);
                                setBatchName(
                                    code === 'AFTER_CLEAN'
                                        ? `Kiểm kê đối chiếu sau làm sạch năm ${year}`
                                        : `Kiểm kê tài sản năm ${year}`
                                );
                            }}
                        >
                            <Space orientation="vertical">
                                <Radio value="AFTER_CLEAN">
                                    Bản đối chiếu sau làm sạch (AFTER_CLEAN — không ghi đè bản gốc)
                                </Radio>
                                <Radio value="MAIN">Kỳ kiểm kê chính của năm (MAIN)</Radio>
                            </Space>
                        </Radio.Group>
                    </Form.Item>

                    <Form.Item label="Tên đợt kiểm kê">
                        <Input value={batchName} onChange={(e) => setBatchName(e.target.value)} />
                    </Form.Item>

                    <Form.Item label="Phạm vi tạo">
                        <Radio.Group value={scope} onChange={(e) => setScope(e.target.value)}>
                            {isAdmin && <Radio value="ALL">Toàn bệnh viện (tất cả khoa có thiết bị)</Radio>}
                            <Radio value="DEPARTMENT">Theo 1 Khoa / Phòng cụ thể</Radio>
                        </Radio.Group>
                    </Form.Item>

                    {scope === 'DEPARTMENT' && (
                        <Form.Item label="Khoa / Phòng" required>
                            <Select
                                showSearch
                                optionFilterProp="label"
                                disabled={!isAdmin && !!defaultMaKhoa}
                                value={maKhoa || undefined}
                                placeholder="Chọn Khoa / Phòng..."
                                options={departments.map((d) => ({
                                    value: d.ma_khoa,
                                    label: `${d.ten_khoa} (${d.ma_khoa})`,
                                }))}
                                onChange={setMaKhoa}
                            />
                        </Form.Item>
                    )}

                    <div className="flex flex-col gap-2">
                        <Checkbox checked={prefillKk} onChange={(e) => setPrefillKk(e.target.checked)}>
                            Điền sẵn cột &quot;Theo sổ kiểm kê&quot; bằng &quot;Theo sổ kế toán&quot; (khoa chỉ sửa chỗ chênh lệch)
                        </Checkbox>
                        <Checkbox checked={overwrite} onChange={(e) => setOverwrite(e.target.checked)}>
                            Ghi đè nếu khoa đã có biên bản chưa khóa sổ của năm {year}
                        </Checkbox>
                    </div>
                </Form>
            </Modal>
        </>
    );
}

