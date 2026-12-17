'use client';

import React, { useRef, useState } from 'react';
import { Alert, App, Button, Descriptions, Modal, Space, Tag } from 'antd';
import { CloudUploadOutlined, FileTextOutlined, CheckCircleOutlined } from '@ant-design/icons';
import { getBasePath } from '@/utils/config';
import type { AppendixSyncItem, AppendixSyncPayload } from '@/app/api/icd10/sync-appendices/route';

export interface AppendixSyncModalProps {
    isOpen: boolean;
    onClose: () => void;
    onSuccess: () => void;
}

interface ParsedSyncPreview {
    fileName: string;
    exportedAt: string;
    total: number;
    pl1: number;
    pl2: number;
    pl3: number;
    pl4: number;
    items: AppendixSyncItem[];
}

interface ImportSummaryResult {
    receivedItems: number;
    matchedCodes: number;
    notFoundCount: number;
    notFoundCodes: string[];
    pl1: number;
    pl2: number;
    pl3: number;
    pl4: number;
}

export default function AppendixSyncModal({ isOpen, onClose, onSuccess }: AppendixSyncModalProps) {
    const { message } = App.useApp();
    const fileInputRef = useRef<HTMLInputElement | null>(null);
    const [preview, setPreview] = useState<ParsedSyncPreview | null>(null);
    const [submitting, setSubmitting] = useState(false);
    const [resultSummary, setResultSummary] = useState<ImportSummaryResult | null>(null);

    const handleResetAndClose = () => {
        setPreview(null);
        setResultSummary(null);
        if (fileInputRef.current) fileInputRef.current.value = '';
        onClose();
    };

    const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
        const file = e.target.files?.[0];
        if (!file) return;
        setResultSummary(null);
        try {
            const text = await file.text();
            const parsed = JSON.parse(text) as Partial<AppendixSyncPayload>;
            if (!parsed || !Array.isArray(parsed.items) || parsed.items.length === 0) {
                message.error('File JSON không đúng định dạng gói đồng bộ Phụ lục ICD-10.');
                setPreview(null);
                return;
            }
            const items = parsed.items.filter(
                (it): it is AppendixSyncItem => Boolean(it && typeof it.ma_chi_tiet === 'string' && it.ma_chi_tiet.trim())
            );
            if (items.length === 0) {
                message.error('Không tìm thấy mã ICD-10 hợp lệ trong file.');
                setPreview(null);
                return;
            }
            setPreview({
                fileName: file.name,
                exportedAt: parsed.exportedAt || '',
                total: items.length,
                pl1: items.filter(i => i.pl1).length,
                pl2: items.filter(i => i.pl2).length,
                pl3: items.filter(i => i.pl3).length,
                pl4: items.filter(i => i.pl4).length,
                items,
            });
        } catch (err) {
            console.error('Lỗi đọc file JSON đồng bộ:', err);
            message.error('Không thể đọc file JSON. Vui lòng chọn đúng file được Export từ trang ICD-10.');
            setPreview(null);
        }
    };

    const handleConfirmImport = async () => {
        if (!preview) return;
        setSubmitting(true);
        try {
            const res = await fetch(`${getBasePath()}/api/icd10/sync-appendices`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ items: preview.items }),
            });
            const json = (await res.json()) as { success?: boolean; error?: string; summary?: ImportSummaryResult };
            if (!res.ok || !json.success || !json.summary) {
                message.error(json.error || 'Cập nhật Phụ lục ICD-10 thất bại.');
                return;
            }
            setResultSummary(json.summary);
            message.success(`Đã cập nhật thành công ${json.summary.matchedCodes} mã bệnh lên hệ thống!`);
            onSuccess();
        } catch (err) {
            console.error('Lỗi khi import phụ lục ICD-10:', err);
            message.error('Lỗi kết nối khi cập nhật Phụ lục lên DB.');
        } finally {
            setSubmitting(false);
        }
    };

    return (
        <Modal
            title={
                <div className="flex items-center gap-2 text-lg font-bold text-slate-800">
                    <CloudUploadOutlined className="text-blue-600" />
                    <span>Import / Cập nhật Phụ lục 01–04 TT01/2025</span>
                </div>
            }
            open={isOpen}
            onCancel={handleResetAndClose}
            width={680}
            centered
            footer={[
                <Button key="close" onClick={handleResetAndClose} disabled={submitting}>
                    Đóng
                </Button>,
                <Button
                    key="submit"
                    type="primary"
                    icon={<CloudUploadOutlined />}
                    loading={submitting}
                    disabled={!preview || Boolean(resultSummary)}
                    onClick={handleConfirmImport}
                >
                    Xác nhận cập nhật lên DB
                </Button>,
            ]}
        >
            <div className="space-y-4 mt-3">
                <Alert
                    type="info"
                    showIcon
                    title="Phạm vi cập nhật an toàn"
                    description="Thao tác này chỉ cập nhật lại 8 cột của Phụ lục 01–04 TT01/2025 (cờ thuộc phụ lục và cột Tình trạng, điều kiện). Toàn bộ 15.844 mã ICD-10 gốc và 6 cờ kiểm tra XML TT06 được giữ nguyên 100%. Bạn có thể bấm nút Export Phụ lục (JSON) trên chính server trước để sao lưu trạng thái cũ."
                />

                <div className="p-4 bg-slate-50 rounded-xl border border-dashed border-slate-300 flex flex-col items-center gap-2">
                    <input
                        ref={fileInputRef}
                        type="file"
                        accept=".json,application/json"
                        onChange={handleFileChange}
                        className="hidden"
                    />
                    <Button
                        icon={<FileTextOutlined />}
                        onClick={() => fileInputRef.current?.click()}
                        disabled={submitting}
                    >
                        Chọn file JSON đã Export từ Local
                    </Button>
                    <span className="text-xs text-slate-500">
                        {preview ? `Đã chọn: ${preview.fileName}` : 'Định dạng hỗ trợ: ICD10_TT01_PhuLuc_Sync_*.json'}
                    </span>
                </div>

                {preview && (
                    <Descriptions bordered size="small" column={2} title="Thông số gói dữ liệu sẽ cập nhật">
                        <Descriptions.Item label="Tổng mã trong gói" span={2}>
                            <Tag color="blue" className="font-bold">{preview.total.toLocaleString('vi-VN')} mã</Tag>
                            {preview.exportedAt && (
                                <span className="text-xs text-slate-500 ml-2">
                                    Xuất lúc: {new Date(preview.exportedAt).toLocaleString('vi-VN')}
                                </span>
                            )}
                        </Descriptions.Item>
                        <Descriptions.Item label="Phụ lục 01">
                            <Tag color="green">{preview.pl1.toLocaleString('vi-VN')} mã</Tag>
                        </Descriptions.Item>
                        <Descriptions.Item label="Phụ lục 02">
                            <Tag color="cyan">{preview.pl2.toLocaleString('vi-VN')} mã</Tag>
                        </Descriptions.Item>
                        <Descriptions.Item label="Phụ lục 03">
                            <Tag color="purple">{preview.pl3.toLocaleString('vi-VN')} mã</Tag>
                        </Descriptions.Item>
                        <Descriptions.Item label="Phụ lục 04">
                            <Tag color="orange">{preview.pl4.toLocaleString('vi-VN')} mã</Tag>
                        </Descriptions.Item>
                    </Descriptions>
                )}

                {resultSummary && (
                    <Alert
                        type="success"
                        showIcon
                        icon={<CheckCircleOutlined />}
                        title={`Cập nhật hoàn tất (${resultSummary.matchedCodes.toLocaleString('vi-VN')} mã khớp với DB)`}
                        description={
                            <Space orientation="vertical" size={4} className="text-xs w-full">
                                <div>
                                    PL1: <b>{resultSummary.pl1}</b> • PL2: <b>{resultSummary.pl2}</b> • PL3:{' '}
                                    <b>{resultSummary.pl3}</b> • PL4: <b>{resultSummary.pl4}</b>
                                </div>
                                {resultSummary.notFoundCount > 0 && (
                                    <div className="text-amber-700">
                                        Có {resultSummary.notFoundCount} mã trong file không tồn tại trên DB server:{' '}
                                        {resultSummary.notFoundCodes.join(', ')}
                                    </div>
                                )}
                            </Space>
                        }
                    />
                )}
            </div>
        </Modal>
    );
}

