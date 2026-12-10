'use client';

import React, { useEffect, useState } from 'react';
import { Alert, Checkbox, Form, Modal, Select, message } from 'antd';
import { DownloadOutlined } from '@ant-design/icons';
import { ASSET_DOMAIN_OPTIONS } from '@/lib/asset-inventory/types';
import type { DeptOption } from './UploadAndFormTab';

interface DomainExcelExportModalProps {
    open: boolean;
    defaultYear: number;
    defaultDept: string;
    isAdmin: boolean;
    availableYears: number[];
    departments: DeptOption[];
    onClose: () => void;
}

export default function DomainExcelExportModal({
    open,
    defaultYear,
    defaultDept,
    isAdmin,
    availableYears,
    departments,
    onClose,
}: DomainExcelExportModalProps) {
    const [year, setYear] = useState<number>(defaultYear);
    const [assetDomain, setAssetDomain] = useState<string>('CNTT');
    const [maKhoa, setMaKhoa] = useState<string>(defaultDept || 'ALL');
    const [batchCode, setBatchCode] = useState<string>('MAIN');
    const [useStandardName, setUseStandardName] = useState<boolean>(true);
    const [splitByDept, setSplitByDept] = useState<boolean>(false);
    const [exporting, setExporting] = useState<boolean>(false);

    useEffect(() => {
        if (open) {
            setYear(defaultYear);
            setMaKhoa(isAdmin ? defaultDept || 'ALL' : defaultDept);
        }
    }, [open, defaultYear, defaultDept, isAdmin]);

    const handleExport = async () => {
        setExporting(true);
        try {
            const params = new URLSearchParams({
                year: String(year),
                asset_domain: assetDomain,
                ma_khoa: maKhoa || 'ALL',
                batch_code: batchCode,
                use_standard_name: String(useStandardName),
                split_by_dept: String(splitByDept),
            });

            const res = await fetch(`/api/asset-inventory/export-by-domain?${params.toString()}`);
            if (!res.ok) {
                const err = await res.json().catch(() => ({}));
                message.error(err.error || 'Không xuất được file Excel');
                return;
            }

            const blob = await res.blob();
            const disposition = res.headers.get('Content-Disposition') || '';
            const match = disposition.match(/filename\*=UTF-8''([^;]+)/i);
            const fileName = match ? decodeURIComponent(match[1]) : `KiemKe_${year}_${assetDomain}.xlsx`;

            const url = URL.createObjectURL(blob);
            const a = document.createElement('a');
            a.href = url;
            a.download = fileName;
            document.body.appendChild(a);
            a.click();
            a.remove();
            URL.revokeObjectURL(url);

            message.success(`Đã xuất file "${fileName}" thành công!`);
            onClose();
        } catch {
            message.error('Lỗi kết nối khi xuất Excel');
        } finally {
            setExporting(false);
        }
    };

    return (
        <Modal
            title={
                <span>
                    <DownloadOutlined className="mr-2 text-emerald-600" />
                    Xuất Excel Kiểm kê Tổng hợp theo Mảng Thiết bị
                </span>
            }
            open={open}
            onCancel={onClose}
            onOk={handleExport}
            confirmLoading={exporting}
            okText="Tải file Excel (.xlsx)"
            cancelText="Đóng"
            width={580}
        >
            <Alert
                type="info"
                showIcon
                className="mb-4"
                title="File Excel gồm 3 sheet: Tổng hợp Toàn viện, Thống kê theo Khoa, và Gom theo Tên thiết bị chuẩn."
            />
            <Form layout="vertical">
                <Form.Item label="Năm kiểm kê" required>
                    <Select
                        value={year}
                        onChange={setYear}
                        options={availableYears.map((y) => ({ value: y, label: `Năm ${y}` }))}
                    />
                </Form.Item>
                <Form.Item label="Chọn Mảng thiết bị cần xuất" required>
                    <Select
                        value={assetDomain}
                        onChange={setAssetDomain}
                        options={[
                            ...ASSET_DOMAIN_OPTIONS,
                            { value: 'ALL', label: 'Tất cả các mảng (CNTT + VTYT + Hành chính)' },
                        ]}
                    />
                </Form.Item>
                <Form.Item label="Phạm vi Khoa / Phòng">
                    <Select
                        showSearch
                        optionFilterProp="label"
                        disabled={!isAdmin}
                        value={maKhoa}
                        onChange={setMaKhoa}
                        options={[
                            ...(isAdmin ? [{ value: 'ALL', label: 'Tất cả 42 Khoa / Phòng' }] : []),
                            ...departments.map((d) => ({
                                value: d.ma_khoa,
                                label: `${d.ten_khoa} (${d.ma_khoa})`,
                            })),
                        ]}
                    />
                </Form.Item>
                <Form.Item label="Loại đợt kiểm kê">
                    <Select
                        value={batchCode}
                        onChange={setBatchCode}
                        options={[
                            { value: 'MAIN', label: 'Kỳ kiểm kê chính của năm (MAIN)' },
                            { value: 'AFTER_CLEAN', label: 'Bản đối chiếu sau làm sạch (AFTER_CLEAN)' },
                            { value: 'ALL', label: 'Tất cả đợt kiểm kê' },
                        ]}
                    />
                </Form.Item>
                <div className="flex flex-col gap-2 pt-1">
                    <Checkbox checked={useStandardName} onChange={(e) => setUseStandardName(e.target.checked)}>
                        Ưu tiên xuất theo Tên chuẩn hóa (nếu đã gán Danh mục chuẩn)
                    </Checkbox>
                    <Checkbox checked={splitByDept} onChange={(e) => setSplitByDept(e.target.checked)}>
                        Tách thêm mỗi Khoa / Phòng thành 1 Sheet riêng theo mẫu Biên bản (đã lọc theo mảng chọn)
                    </Checkbox>
                </div>
            </Form>
        </Modal>
    );
}

