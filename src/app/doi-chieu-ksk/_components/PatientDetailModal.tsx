'use client';

import React from 'react';
import { Modal, Descriptions, Tag, Table, Tabs, Empty } from 'antd';
import type { ColumnsType } from 'antd/es/table';
import type { MissingServiceInfo, PatientReconcileRow, RawHisRow } from '../_types';

interface PatientDetailModalProps {
    patient: PatientReconcileRow | null;
    onClose: () => void;
}

const currencyFormatter = new Intl.NumberFormat('vi-VN');

export default function PatientDetailModal({ patient, onClose }: PatientDetailModalProps) {
    if (!patient) return null;

    const missingColumns: ColumnsType<MissingServiceInfo> = [
        { title: 'Mã dịch vụ', dataIndex: 'maDichVu', width: 150 },
        { title: 'Tên dịch vụ theo Gói', dataIndex: 'danhMuc' },
        {
            title: 'Nguyên nhân',
            dataIndex: 'reason',
            width: 170,
            render: (reason: MissingServiceInfo['reason']) =>
                reason === 'CHUA_THUC_HIEN' ? (
                    <Tag color="orange">Đã chỉ định - Chưa thực hiện</Tag>
                ) : (
                    <Tag color="red">Chưa chỉ định trong HIS</Tag>
                ),
        },
    ];

    const hisColumns: ColumnsType<RawHisRow> = [
        { title: 'Mã BA', dataIndex: 'maBenhAn', width: 120 },
        { title: 'Mã DV', dataIndex: 'maDichVu', width: 130 },
        { title: 'Tên dịch vụ HIS', dataIndex: 'tenDichVu' },
        { title: 'SL', dataIndex: 'soLuong', width: 60, align: 'right' },
        {
            title: 'Đơn giá VP',
            dataIndex: 'giaVienPhi',
            width: 110,
            align: 'right',
            render: (val: number) => currencyFormatter.format(val),
        },
        {
            title: 'Thực hiện',
            dataIndex: 'thucHien',
            width: 130,
            render: (val: string, r) => (
                <Tag color={r.isDone ? 'green' : 'orange'}>{val || 'N/A'}</Tag>
            ),
        },
        {
            title: 'Thanh toán',
            dataIndex: 'thanhToan',
            width: 130,
            render: (val: string, r) => (
                <Tag color={r.isPaid ? 'purple' : 'default'}>{val || 'N/A'}</Tag>
            ),
        },
    ];

    const genderLabel =
        patient.gioiTinh === 'NAM' ? 'Nam' : patient.gioiTinh === 'NU' ? 'Nữ' : 'Khác';

    const examineeBadge =
        patient.examineeStatus === 'TRONG_DS_DA_KHAM' ? (
            <Tag color="green">Trong DS - Có HIS</Tag>
        ) : patient.examineeStatus === 'TRONG_DS_CHUA_CO_HIS' ? (
            <Tag color="orange">Trong DS - Chưa có CLS HIS</Tag>
        ) : patient.examineeStatus === 'NGOAI_DS_KHAM' ? (
            <Tag color="red">Ngoài DS Khám</Tag>
        ) : (
            <Tag>Chưa nạp DS Khám</Tag>
        );

    return (
        <Modal
            title={`Chi tiết đối chiếu: ${patient.hoTen} (${patient.maBenhNhan || patient.patientKey})`}
            open={Boolean(patient)}
            onCancel={onClose}
            footer={null}
            width={980}
        >
            <Descriptions bordered size="small" column={3} className="mb-4">
                <Descriptions.Item label="Mã bệnh nhân">{patient.maBenhNhan || '—'}</Descriptions.Item>
                <Descriptions.Item label="Mã bệnh án">
                    {patient.maBenhAnList.length > 0 ? (
                        patient.maBenhAnList.map((ba) => (
                            <Tag key={ba} color="blue">
                                {ba}
                            </Tag>
                        ))
                    ) : (
                        '—'
                    )}
                </Descriptions.Item>
                <Descriptions.Item label="Giới tính">
                    {genderLabel}
                    {patient.examineeGenderMismatch ? (
                        <Tag color="red" className="ml-2">
                            Lệch DS Khám
                        </Tag>
                    ) : null}
                </Descriptions.Item>
                <Descriptions.Item label="Ngày sinh">{patient.ngaySinh || '—'}</Descriptions.Item>
                <Descriptions.Item label="Đối chiếu DS Khám">{examineeBadge}</Descriptions.Item>
                <Descriptions.Item label="Dịch vụ trong gói">
                    {patient.donePackageServiceCount}/{patient.expectedServiceCount} đã làm
                </Descriptions.Item>
                <Descriptions.Item label="Tổng tiền trong gói" span={3}>
                    <span className="font-semibold text-emerald-700">
                        {currencyFormatter.format(patient.totalPackageAmount)} đ
                    </span>
                </Descriptions.Item>
            </Descriptions>

            <Tabs
                type="card"
                items={[
                    {
                        key: 'missing',
                        label: `Dịch vụ thiếu (${patient.missingServices.length})`,
                        children:
                            patient.missingServices.length > 0 ? (
                                <Table<MissingServiceInfo>
                                    rowKey="maDichVu"
                                    size="small"
                                    columns={missingColumns}
                                    dataSource={patient.missingServices}
                                    pagination={false}
                                />
                            ) : (
                                <Empty description="Bệnh nhân đã làm đủ các dịch vụ có mã trong gói" />
                            ),
                    },
                    {
                        key: 'out',
                        label: `Ngoài gói / Sai giới tính (${patient.outOfPackageServices.length + patient.wrongGenderServices.length})`,
                        children:
                            patient.outOfPackageServices.length + patient.wrongGenderServices.length > 0 ? (
                                <Table<RawHisRow>
                                    rowKey="id"
                                    size="small"
                                    columns={hisColumns}
                                    dataSource={[...patient.outOfPackageServices, ...patient.wrongGenderServices]}
                                    pagination={false}
                                />
                            ) : (
                                <Empty description="Không có dịch vụ phát sinh ngoài gói hoặc sai giới tính" />
                            ),
                    },
                    {
                        key: 'all',
                        label: `Toàn bộ dữ liệu HIS (${patient.hisRows.length})`,
                        children: (
                            <Table<RawHisRow>
                                rowKey="id"
                                size="small"
                                columns={hisColumns}
                                dataSource={patient.hisRows}
                                pagination={{ pageSize: 8 }}
                                scroll={{ x: 760 }}
                            />
                        ),
                    },
                ]}
            />
        </Modal>
    );
}

