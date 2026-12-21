'use client';

import React, { useEffect, useMemo, useState } from 'react';
import { Alert, Button, Form, Input, Modal, Select, Space, message } from 'antd';
import { CheckCircleOutlined, SaveOutlined, SendOutlined } from '@ant-design/icons';
import { getBasePath } from '@/utils/config';
import { showNoStaffWarningModal } from '@/components/common/NoStaffWarningModal';

export interface DeptXmlErrorRecord {
    id: string;
    ma_lk?: string | null;
    ma_bn?: string | null;
    ho_ten?: string | null;
    ma_khoa?: string | null;
    ten_khoa?: string | null;
    chi_tiet_loi?: string | null;
    departmentNote?: string | null;
    status?: string | null;
    ma_may?: string | null;
    ma_dv?: string | null;
    ten_dv?: string | null;
    ngay_yl?: string | null;
    ngay_th_yl?: string | null;
    ngay_kq?: string | null;
}

export interface DeptStaffOption {
    id: string;
    ho_ten: string;
    ma_khoa?: string | null;
    so_dien_thoai?: string | null;
}

interface DeptSelfProcessModalProps {
    open: boolean;
    record: DeptXmlErrorRecord | null;
    sourceType: string;
    staffList: DeptStaffOption[];
    currentUser: { staffId?: string | null; role?: string | null } | null;
    onCancel: () => void;
    onSuccess: () => void;
}

const TAG_REGEX = /\s*\[(Chờ CNTT duyệt BA|Đã gửi Yêu cầu IT)\]\s*/g;

export default function DeptSelfProcessModal({
    open,
    record,
    sourceType,
    staffList,
    currentUser,
    onCancel,
    onSuccess,
}: DeptSelfProcessModalProps) {
    const [form] = Form.useForm();
    const [submittingMode, setSubmittingMode] = useState<'SAVE' | 'REVIEW' | null>(null);
    const [isClientMounted, setIsClientMounted] = useState(false);

    useEffect(() => {
        setIsClientMounted(true);
    }, []);

    const eligibleStaff = useMemo(() => {
        if (!record) return [];
        return staffList.filter(
            (s) => s.ma_khoa === record.ma_khoa || s.id === currentUser?.staffId
        );
    }, [staffList, record, currentUser?.staffId]);

    useEffect(() => {
        if (open && record) {
            const cleanedNote = (record.departmentNote || '').replace(TAG_REGEX, '\n').trim();
            form.setFieldsValue({
                nguoi_bao_id: currentUser?.staffId || undefined,
                departmentNote: cleanedNote,
            });
        }
    }, [open, record, currentUser?.staffId, form]);

    const buildNoteWithExistingTags = (cleanNote: string, extraTag?: string): string => {
        const preservedTags: string[] = [];
        if (record?.departmentNote?.includes('[Chờ CNTT duyệt BA]')) {
            preservedTags.push('[Chờ CNTT duyệt BA]');
        }
        if (record?.departmentNote?.includes('[Đã gửi Yêu cầu IT]')) {
            preservedTags.push('[Đã gửi Yêu cầu IT]');
        }
        if (extraTag && !preservedTags.includes(extraTag)) {
            preservedTags.push(extraTag);
        }
        if (extraTag === '[Chờ CNTT duyệt BA]' && !preservedTags.includes('[Đã gửi Yêu cầu IT]')) {
            preservedTags.push('[Đã gửi Yêu cầu IT]');
        }
        const tagLine = preservedTags.join(' ');
        if (!cleanNote) return tagLine;
        return tagLine ? `${cleanNote}\n${tagLine}` : cleanNote;
    };

    const handleSaveOnly = async () => {
        if (!record) return;
        try {
            const values = await form.validateFields(['departmentNote']);
            const noteText = (values.departmentNote || '').trim();
            setSubmittingMode('SAVE');
            const res = await fetch(`${getBasePath()}/api/error-management/xml-errors`, {
                method: 'PUT',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    id: record.id,
                    departmentNote: buildNoteWithExistingTags(noteText),
                }),
            });
            if (!res.ok) {
                const err = await res.json().catch(() => ({}));
                throw new Error(err.error || 'Không thể lưu nội dung giải trình');
            }
            message.success('Đã lưu ghi chú xử lý của khoa');
            onSuccess();
        } catch (err: unknown) {
            if (err && typeof err === 'object' && 'errorFields' in err) return;
            message.error(err instanceof Error ? err.message : 'Lỗi khi lưu xử lý');
        } finally {
            setSubmittingMode(null);
        }
    };

    const handleSendForBAReview = async () => {
        if (!record) return;
        try {
            const values = await form.validateFields();
            const noteText = (values.departmentNote || '').trim();
            const nguoiBaoId = values.nguoi_bao_id;

            setSubmittingMode('REVIEW');
            message.loading({ content: 'Đang gửi yêu cầu duyệt lại BA lên CNTT...', key: 'deptReviewBA' });

            const staff = staffList.find((s) => s.id === nguoiBaoId);
            const nguoiBaoName = staff?.ho_ten || '';
            const sdt = staff?.so_dien_thoai || '';

            const tenLoiGoc = record.chi_tiet_loi || '';
            const ruleMatch = tenLoiGoc.match(/\[CHUYEN_DE\]\s*(.*?)\s*-/);
            const ruleName = ruleMatch ? ruleMatch[1].trim() : '';

            const dynamicFields: Record<string, string> = {
                'Loại yêu cầu': 'Khoa tự xử lý — Yêu cầu CNTT duyệt lại BA',
                'Người báo': nguoiBaoName,
                'Loại lỗi': sourceType === 'XML' ? 'Lỗi XML' : 'Lỗi Chuyên đề trùng thời gian',
                'Chi tiết vi phạm': tenLoiGoc,
                'Kết quả khoa đã xử lý': noteText || 'Khoa đã tự xử lý, đề nghị CNTT duyệt lại BA',
                'Mã LK': record.ma_lk || '',
            };
            if (record.ma_bn) dynamicFields['Mã BN'] = record.ma_bn;
            if (record.ma_may) dynamicFields['Mã máy/Giường'] = record.ma_may;
            if (record.ma_dv) dynamicFields['Mã DV'] = record.ma_dv;
            if (record.ten_dv) dynamicFields['Dịch vụ'] = record.ten_dv;
            if (record.ngay_yl) dynamicFields['NGAY_YL'] = String(record.ngay_yl);
            if (record.ngay_th_yl) dynamicFields['NGAY_TH_YL'] = String(record.ngay_th_yl);
            if (record.ngay_kq) dynamicFields['NGAY_KQ'] = String(record.ngay_kq);
            if (ruleName) dynamicFields['Tên chuyên đề'] = ruleName;

            const payload = {
                ma_ba: record.ma_lk || record.ma_bn || '',
                ten_loi: `[Khoa tự xử lý - Duyệt lại BA] Bệnh nhân: ${record.ho_ten || 'Không rõ'}`,
                ma_khoa: record.ma_khoa || '',
                category: 'SOFTWARE',
                nguoi_bao_id: nguoiBaoId,
                sdt,
                xmlErrorId: record.id,
                dynamicFields,
            };

            const res = await fetch(`${getBasePath()}/api/error-management/it-requests`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(payload),
            });

            const data = await res.json().catch(() => ({}));
            if (!res.ok) {
                throw new Error(data.error || 'Gửi yêu cầu duyệt lại BA thất bại');
            }

            const updatedNote = buildNoteWithExistingTags(noteText, '[Chờ CNTT duyệt BA]');
            await fetch(`${getBasePath()}/api/error-management/xml-errors`, {
                method: 'PUT',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    id: record.id,
                    status: 'PENDING',
                    departmentNote: updatedNote,
                }),
            });

            message.success({
                content: 'Đã gửi yêu cầu CNTT duyệt lại BA thành công!',
                key: 'deptReviewBA',
            });

            if (data.warningMessage) {
                showNoStaffWarningModal({
                    warningMessage: data.warningMessage,
                    warningPhone: data.warningPhone,
                    workingStaffList: data.workingStaffList,
                    title: 'Đã gửi yêu cầu duyệt lại BA - Lưu ý tiếp nhận',
                    okText: 'Đã hiểu',
                });
            }

            onSuccess();
        } catch (err: unknown) {
            if (err && typeof err === 'object' && 'errorFields' in err) return;
            message.error({
                content: err instanceof Error ? err.message : 'Lỗi kết nối',
                key: 'deptReviewBA',
            });
        } finally {
            setSubmittingMode(null);
        }
    };

    return (
        <Modal
            forceRender={isClientMounted}
            title={
                <div className="flex items-center gap-2">
                    <CheckCircleOutlined className="text-emerald-600" />
                    <span>Khoa phòng tự xử lý & Gửi CNTT duyệt lại BA</span>
                </div>
            }
            open={open}
            onCancel={onCancel}
            width={640}
            footer={
                <div className="flex flex-wrap justify-end gap-2">
                    <Button onClick={onCancel} disabled={submittingMode !== null}>
                        Hủy
                    </Button>
                    <Button
                        icon={<SaveOutlined />}
                        loading={submittingMode === 'SAVE'}
                        disabled={submittingMode === 'REVIEW'}
                        onClick={handleSaveOnly}
                    >
                        Lưu giải trình (Chưa gửi duyệt)
                    </Button>
                    <Button
                        type="primary"
                        icon={<SendOutlined />}
                        loading={submittingMode === 'REVIEW'}
                        disabled={submittingMode === 'SAVE'}
                        onClick={handleSendForBAReview}
                        className="bg-emerald-600 hover:bg-emerald-700"
                    >
                        Xong — Gửi CNTT duyệt lại BA
                    </Button>
                </div>
            }
        >
            <div className="space-y-3">
                <Alert
                    type="info"
                    showIcon
                    title="Sau khi khoa tự sửa xong dữ liệu trên HIS, hãy mô tả ngắn gọn nội dung đã sửa và bấm 'Xong — Gửi CNTT duyệt lại BA'. Khi CNTT duyệt xong, hồ sơ sẽ tự chuyển sang Đã xử lý."
                />

                {record && (
                    <div className="p-3 bg-slate-50 rounded-lg border border-slate-200 text-xs space-y-1">
                        <div>
                            <b>Bệnh nhân:</b> {record.ho_ten || 'Không rõ'}{' '}
                            {record.ma_lk && <span>(Mã LK: <b>{record.ma_lk}</b>)</span>}
                            {record.ma_bn && <span> — Mã BN: {record.ma_bn}</span>}
                        </div>
                        <div className="text-red-600">
                            <b>Chi tiết lỗi:</b> {record.chi_tiet_loi || '-'}
                        </div>
                    </div>
                )}

                <Form form={form} layout="vertical">
                    <Form.Item
                        name="nguoi_bao_id"
                        label="Nhân viên khoa thực hiện / báo duyệt"
                        rules={[{ required: true, message: 'Vui lòng chọn nhân viên khoa' }]}
                    >
                        <Select
                            showSearch
                            placeholder="Chọn tên nhân viên..."
                            optionFilterProp="label"
                            disabled={Boolean(currentUser?.staffId) && currentUser?.role !== 'KHOA'}
                            options={eligibleStaff.map((s) => ({
                                value: s.id,
                                label: `${s.ho_ten}${s.so_dien_thoai ? ` (${s.so_dien_thoai})` : ''}`,
                            }))}
                        />
                    </Form.Item>

                    <Form.Item
                        name="departmentNote"
                        label="Nội dung khoa đã tự xử lý / giải trình (tùy chọn)"
                    >
                        <Input.TextArea
                            rows={4}
                            placeholder="Ví dụ: Khoa đã chỉnh lại giờ thực hiện y lệnh / ngày kết quả trên HIS, nhờ CNTT kiểm tra và duyệt lại BA..."
                        />
                    </Form.Item>
                </Form>
            </div>
        </Modal>
    );
}

