'use client';

import React, { useRef } from 'react';
import { Button, Modal, Space } from 'antd';
import { FileWordOutlined, PrinterOutlined } from '@ant-design/icons';
import { useReactToPrint } from 'react-to-print';
import { saveAs } from 'file-saver';
import {
    buildWordDocumentHtml,
    formatProcurementQty,
    formatVietnameseDateLine,
} from '@/lib/annual-procurement/word-export';
import type { ProcurementRequestDTO } from '@/lib/annual-procurement/types';

interface PrintableFormModalProps {
    open: boolean;
    onClose: () => void;
    requestData: ProcurementRequestDTO | null;
}

export default function PrintableFormModal({ open, onClose, requestData }: PrintableFormModalProps) {
    const printRef = useRef<HTMLDivElement>(null);

    const handlePrint = useReactToPrint({
        contentRef: printRef,
        documentTitle: requestData
            ? `${requestData.reportTitle} - ${requestData.ten_khoa}`
            : 'Du_tru_thiet_bi',
        pageStyle: `
            @page {
                size: A4 portrait;
                margin: 16mm 14mm 16mm 18mm;
            }
            @media print {
                body {
                    -webkit-print-color-adjust: exact;
                    print-color-adjust: exact;
                }
            }
        `,
    });

    const handleExportWord = () => {
        if (!requestData) return;
        const html = buildWordDocumentHtml(requestData);
        const blob = new Blob(['\ufeff', html], {
            type: 'application/msword;charset=utf-8',
        });
        const safeDept = (requestData.ten_khoa || requestData.ma_khoa)
            .replace(/[^a-zA-Z0-9\u00C0-\u1EF9\s_-]/g, '')
            .trim()
            .replace(/\s+/g, '_');
        saveAs(blob, `Du_tru_${safeDept}.doc`);
    };

    if (!requestData) return null;

    const dateLine = formatVietnameseDateLine(requestData.locationName, requestData.reportDate);

    return (
        <Modal
            open={open}
            onCancel={onClose}
            width={920}
            title="Xem trước & In / Xuất biểu mẫu dự trù"
            footer={
                <Space>
                    <Button onClick={onClose}>Đóng</Button>
                    <Button icon={<FileWordOutlined />} onClick={handleExportWord}>
                        Tải file Word (.doc)
                    </Button>
                    <Button type="primary" icon={<PrinterOutlined />} onClick={() => handlePrint()}>
                        In / Lưu PDF (A4)
                    </Button>
                </Space>
            }
        >
            <div className="max-h-[75vh] overflow-y-auto bg-slate-100 p-4 rounded-lg border border-slate-200">
                <div
                    ref={printRef}
                    className="bg-white mx-auto shadow-sm p-8 text-black"
                    style={{
                        width: '210mm',
                        minHeight: '270mm',
                        fontFamily: '"Times New Roman", Times, serif',
                        fontSize: '13pt',
                        lineHeight: 1.35,
                    }}
                >
                    {/* Header Bệnh viện & Khoa */}
                    <div className="mb-4 text-left">
                        <div className="uppercase" style={{ fontSize: '12.5pt' }}>
                            {requestData.hospitalName}
                        </div>
                        <div className="uppercase font-bold" style={{ fontSize: '12.5pt' }}>
                            {requestData.ten_khoa}
                        </div>
                    </div>

                    {/* Tiêu đề chính */}
                    <div
                        className="text-center font-bold uppercase my-4"
                        style={{ fontSize: '14pt' }}
                    >
                        {requestData.reportTitle}
                    </div>

                    {/* Bảng 7 cột chuẩn theo mẫu */}
                    <table
                        className="w-full border-collapse mt-3"
                        style={{ fontSize: '12pt' }}
                    >
                        <thead>
                            <tr>
                                <th className="border border-black px-1.5 py-2 text-center font-bold w-[6%]">
                                    Stt
                                </th>
                                <th className="border border-black px-2 py-2 text-center font-bold w-[23%]">
                                    Tên hàng
                                </th>
                                <th className="border border-black px-1.5 py-2 text-center font-bold w-[9%]">
                                    Đơn vị tính
                                </th>
                                <th className="border border-black px-1.5 py-2 text-center font-bold w-[9%]">
                                    Số lượng
                                </th>
                                <th className="border border-black px-2 py-2 text-center font-bold w-[18%]">
                                    Mục đích sử dụng
                                </th>
                                <th className="border border-black px-2 py-2 text-center font-bold w-[21%]">
                                    Lý do dự trù
                                </th>
                                <th className="border border-black px-2 py-2 text-center font-bold w-[14%]">
                                    Ghi chú
                                </th>
                            </tr>
                        </thead>
                        <tbody>
                            {requestData.items.length === 0 ? (
                                <tr>
                                    <td colSpan={7} className="border border-black px-2 py-4 text-center italic">
                                        Chưa có mặt hàng dự trù nào
                                    </td>
                                </tr>
                            ) : (
                                requestData.items.map((item, idx) => (
                                    <tr key={item.id || `${idx}-${item.itemName}`}>
                                        <td className="border border-black px-1.5 py-2 text-center align-top">
                                            {idx + 1}
                                        </td>
                                        <td className="border border-black px-2 py-2 text-left align-top">
                                            {item.itemName}
                                        </td>
                                        <td className="border border-black px-1.5 py-2 text-center align-top">
                                            {item.unit}
                                        </td>
                                        <td className="border border-black px-1.5 py-2 text-center align-top">
                                            {formatProcurementQty(item.requestedQty)}
                                        </td>
                                        <td className="border border-black px-2 py-2 text-left align-top">
                                            {item.purpose || ''}
                                        </td>
                                        <td className="border border-black px-2 py-2 text-left align-top">
                                            {item.reason || ''}
                                        </td>
                                        <td className="border border-black px-2 py-2 text-left align-top">
                                            {item.note || ''}
                                        </td>
                                    </tr>
                                ))
                            )}
                        </tbody>
                    </table>

                    {/* Chữ ký cuối biểu */}
                    <table className="w-full border-collapse mt-4" style={{ fontSize: '13pt' }}>
                        <tbody>
                            <tr>
                                <td className="w-[45%]" />
                                <td className="w-[55%] text-center italic pt-2">{dateLine}</td>
                            </tr>
                            <tr>
                                <td className="w-[45%] text-center font-bold pt-1 align-top">
                                    NGƯỜI LẬP BIỂU
                                </td>
                                <td className="w-[55%] text-center font-bold pt-1 align-top">
                                    PHỤ TRÁCH KHOA
                                </td>
                            </tr>
                            <tr>
                                <td style={{ height: '72px' }} />
                                <td style={{ height: '72px' }} />
                            </tr>
                            <tr>
                                <td className="text-center font-bold uppercase">
                                    {requestData.preparerName || ''}
                                </td>
                                <td className="text-center font-bold uppercase">
                                    {requestData.deptHeadName || ''}
                                </td>
                            </tr>
                        </tbody>
                    </table>
                </div>
            </div>
        </Modal>
    );
}

