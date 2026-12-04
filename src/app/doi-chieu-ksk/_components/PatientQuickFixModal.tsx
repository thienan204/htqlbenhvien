'use client';

import React, { useState } from 'react';
import { Button, Divider, Input, Modal, Select, Space, Tag, Typography } from 'antd';
import type {
    GenderType,
    ManualPatientOverride,
    OutsideUnitPatientRow,
    UnmatchedSuggestedHisMatch,
} from '../_types';

const { Text } = Typography;

export interface QuickFixTarget {
    targetKey: string;
    examineeId?: string;
    title: string;
    hoTen: string;
    ngaySinh: string;
    gioiTinh: GenderType;
    cccd: string;
    suggestedMatches?: UnmatchedSuggestedHisMatch[];
    currentLinkedHisKey?: string;
}

interface PatientQuickFixModalProps {
    open: boolean;
    target: QuickFixTarget;
    outsidePatients: OutsideUnitPatientRow[];
    onSaveEdit: (targetKey: string, override: ManualPatientOverride, linkedHisKey?: string | null) => void;
    onCancel: () => void;
}

export default function PatientQuickFixModal({
    open,
    target,
    outsidePatients,
    onSaveEdit,
    onCancel,
}: PatientQuickFixModalProps) {
    const [hoTen, setHoTen] = useState<string>(target.hoTen);
    const [ngaySinh, setNgaySinh] = useState<string>(target.ngaySinh);
    const [gioiTinh, setGioiTinh] = useState<GenderType>(target.gioiTinh);
    const [cccd, setCccd] = useState<string>(target.cccd);
    const [linkedHisKey, setLinkedHisKey] = useState<string | undefined>(target.currentLinkedHisKey);

    const suggestedKeys = new Set((target.suggestedMatches || []).map((s) => s.patientKey));
    const orderedOutside = [
        ...outsidePatients.filter((p) => suggestedKeys.has(p.patientKey)),
        ...outsidePatients.filter((p) => !suggestedKeys.has(p.patientKey)),
    ];

    const hisSelectOptions = orderedOutside.map((p) => {
        const prefix = suggestedKeys.has(p.patientKey) ? '★ Gợi ý: ' : '';
        const genderText = p.gioiTinh === 'NAM' ? 'Nam' : p.gioiTinh === 'NU' ? 'Nữ' : 'Khác';
        return {
            value: p.patientKey,
            label: `${prefix}${p.hoTen} | ${p.ngaySinh || '—'} | ${genderText} | BA: ${p.maBenhAnList.join(', ') || '—'}`,
        };
    });

    const handleSave = () => {
        onSaveEdit(
            target.targetKey,
            {
                hoTen: hoTen.trim(),
                ngaySinh: ngaySinh.trim(),
                gioiTinh,
                cccd: cccd.trim(),
            },
            target.examineeId ? linkedHisKey || null : undefined
        );
    };

    return (
        <Modal
            title={`Sửa thông tin & Khớp dữ liệu: ${target.title}`}
            open={open}
            onCancel={onCancel}
            width={680}
            footer={[
                <Button key="cancel" onClick={onCancel}>
                    Hủy
                </Button>,
                <Button key="save" type="primary" onClick={handleSave}>
                    Lưu chỉnh sửa để xuất Excel
                </Button>,
            ]}
        >
            <div className="space-y-4">
                <Text type="secondary" className="block text-xs">
                    Chỉnh sửa này chỉ áp dụng trực tiếp trên phiên đối chiếu hiện tại để xuất ra file Excel mà không làm thay đổi file gốc.
                </Text>

                {target.examineeId ? (
                    <div className="rounded-lg border border-amber-200 bg-amber-50/70 p-3 space-y-2">
                        <div className="text-xs font-semibold text-amber-900">
                            Ghép trực tiếp người này với bệnh nhân trong HIS (nếu ngày sinh/tên bị lệch):
                        </div>
                        {target.suggestedMatches && target.suggestedMatches.length > 0 ? (
                            <Space wrap>
                                {target.suggestedMatches.map((s) => (
                                    <Tag
                                        key={s.patientKey}
                                        color="gold"
                                        className="cursor-pointer"
                                        onClick={() => setLinkedHisKey(s.patientKey)}
                                    >
                                        Bấm chọn nhanh: {s.maBenhAnList.join(', ')} ({s.ngaySinh}) —{' '}
                                        {s.diffReasons.join(', ')}
                                    </Tag>
                                ))}
                            </Space>
                        ) : null}
                        <Select
                            allowClear
                            showSearch
                            optionFilterProp="label"
                            style={{ width: '100%' }}
                            placeholder="Tìm và chọn bệnh nhân tương ứng trong HIS..."
                            value={linkedHisKey}
                            onChange={(val) => setLinkedHisKey(val)}
                            options={hisSelectOptions}
                        />
                    </div>
                ) : null}

                <Divider className="!my-2" />

                <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                    <div>
                        <label className="mb-1 block text-xs font-medium text-slate-700">
                            Họ và tên
                        </label>
                        <Input value={hoTen} onChange={(e) => setHoTen(e.target.value)} />
                    </div>
                    <div>
                        <label className="mb-1 block text-xs font-medium text-slate-700">
                            Ngày sinh (DD/MM/YYYY)
                        </label>
                        <Input
                            value={ngaySinh}
                            onChange={(e) => setNgaySinh(e.target.value)}
                            placeholder="VD: 12/03/1988"
                        />
                    </div>
                    <div>
                        <label className="mb-1 block text-xs font-medium text-slate-700">
                            Giới tính
                        </label>
                        <Select
                            style={{ width: '100%' }}
                            value={gioiTinh}
                            onChange={setGioiTinh}
                            options={[
                                { value: 'NAM', label: 'Nam' },
                                { value: 'NU', label: 'Nữ' },
                                { value: 'KHAC', label: 'Khác' },
                            ]}
                        />
                    </div>
                    <div>
                        <label className="mb-1 block text-xs font-medium text-slate-700">
                            Căn cước công dân (CCCD)
                        </label>
                        <Input value={cccd} onChange={(e) => setCccd(e.target.value)} />
                    </div>
                </div>
            </div>
        </Modal>
    );
}

