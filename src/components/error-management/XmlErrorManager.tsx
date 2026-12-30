'use client';

import { showNoStaffWarningModal } from '@/components/common/NoStaffWarningModal';

import React, { useState, useEffect, useMemo } from 'react';
import { Table, Button, Tag, Modal, Form, Input, Select, message, Segmented, Card, Space, Statistic, Typography, Tabs, DatePicker, Switch } from 'antd';
const { Text } = Typography;
import { useSearchParams, useRouter } from 'next/navigation';
import { useAuth } from '@/contexts/AuthContext';
import { getBasePath } from '@/utils/config';
import dayjs from 'dayjs';
import ExcelJS from 'exceljs';
import { saveAs } from 'file-saver';
import { CheckSquareOutlined, DeleteOutlined, EditOutlined, FileExcelOutlined, SettingOutlined, TeamOutlined, UploadOutlined } from '@ant-design/icons';
import BulkDistributeXmlModal from './_components/BulkDistributeXmlModal';
import ImportPortalXmlModal from './_components/ImportPortalXmlModal';
import DeptSelfProcessModal, { DeptXmlErrorRecord } from './_components/DeptSelfProcessModal';
import { ExistingXmlErrorItem, PortalXmlErrorInput } from './_components/distributeHelpers';
import {
    AUDIT_TYPE_LABELS,
    type XmlErrorAuditType,
    type XmlErrorDefaultRoutingMap,
    type XmlErrorRoutingTarget,
} from '@/app/(modules)/xml-checker/_components/deepAuditUtils';

const DEFAULT_ROUTING_STATE: XmlErrorDefaultRoutingMap = {
    MACHINE_AUDIT: 'DEPT',
    BED_DAYS_AUDIT: 'DEPT',
    KCB_TYPE_AUDIT: 'DEPT',
    PL5_AUDIT: 'DEPT',
    DETAILED_REPORT: 'DEPT',
};

export interface XmlErrorManagerProps {
    initialSourceType?: string;
    filterXmlErrorIds?: string[];
    filterTicketIds?: string[];
    filterMaLk?: string;
    embeddedMode?: boolean;
}

export default function XmlErrorManager({
    initialSourceType: propSourceType,
    filterXmlErrorIds,
    filterTicketIds,
    filterMaLk,
    embeddedMode = false,
}: XmlErrorManagerProps = {}) {
    const { user } = useAuth();
    const isAdmin = user?.role === 'ADMIN' || user?.role === 'CNTT';
    const isStrictAdmin = user?.role === 'ADMIN';
    const canBulkDistribute = isStrictAdmin || Boolean(user?.isITLeader);
    const canDelete = isAdmin || Boolean(user?.ma_khoa);

    const isRecordSentToIT = (record: any) => {
        return Boolean(record.itRequestId) || Boolean(record.departmentNote?.includes('[Đã gửi Yêu cầu IT]'));
    };

    const isRecordPendingReviewBA = (record: any) => {
        return Boolean(record.departmentNote?.includes('[Chờ CNTT duyệt BA]'));
    };

    const canDeleteRecord = (record: any) => {
        if (isAdmin) return true;
        if (user?.ma_khoa && record.ma_khoa === user.ma_khoa) {
            return !isRecordSentToIT(record);
        }
        return false;
    };

    const searchParams = useSearchParams();
    const router = useRouter();
    
    // Đọc URL params để lọc nếu có (khi chạy nhúng trong tab App thì ưu tiên dùng props)
    const initialSourceType = propSourceType || (!embeddedMode ? searchParams.get('sourceType') : null) || 'XML';
    const paramKhoa = !embeddedMode ? searchParams.get('ma_khoa') : null;
    const paramDetail = !embeddedMode ? searchParams.get('detail') : null;
    const paramStatus = !embeddedMode ? searchParams.get('status') : null;
    const paramSearch = filterMaLk || (!embeddedMode ? searchParams.get('search') || searchParams.get('ma_lk') : null) || '';

    const initialXmlIds = useMemo(() => {
        if (filterXmlErrorIds && filterXmlErrorIds.length > 0) return filterXmlErrorIds;
        if (embeddedMode) return [];
        const singleId = searchParams.get('xmlErrorId');
        const multiIds = searchParams.get('xmlErrorIds');
        const combined = [
            ...(singleId ? [singleId] : []),
            ...(multiIds ? multiIds.split(',') : []),
        ]
            .map((s) => s.trim())
            .filter(Boolean);
        return Array.from(new Set(combined));
    }, [filterXmlErrorIds, embeddedMode, searchParams]);

    const initialTicketIds = useMemo(() => {
        if (filterTicketIds && filterTicketIds.length > 0) return filterTicketIds;
        if (embeddedMode) return [];
        const singleId = searchParams.get('ticketId');
        const multiIds = searchParams.get('ticketIds');
        const combined = [
            ...(singleId ? [singleId] : []),
            ...(multiIds ? multiIds.split(',') : []),
        ]
            .map((s) => s.trim())
            .filter(Boolean);
        return Array.from(new Set(combined));
    }, [filterTicketIds, embeddedMode, searchParams]);

    const [errors, setErrors] = useState<any[]>([]);
    const [loading, setLoading] = useState(false);
    const [sourceType, setSourceType] = useState(initialSourceType); // XML or CHUYEN_DE
    const [exactXmlIds, setExactXmlIds] = useState<string[]>(initialXmlIds);
    const [exactTicketIds, setExactTicketIds] = useState<string[]>(initialTicketIds);
    const [departments, setDepartments] = useState<Record<string, string>>({});
    const [staffList, setStaffList] = useState<any[]>([]);
    const [deptFilter, setDeptFilter] = useState<string>(paramKhoa || 'ALL');
    const [chuyenDeFilter, setChuyenDeFilter] = useState<string>('ALL'); // Lọc chuyên đề
    const [statusFilter, setStatusFilter] = useState<string>(paramStatus || 'ALL'); // Lọc trạng thái
    const [ngayRaRange, setNgayRaRange] = useState<[dayjs.Dayjs | null, dayjs.Dayjs | null] | null>(null);
    const [searchText, setSearchText] = useState<string>(paramSearch);

    useEffect(() => {
        setExactXmlIds(initialXmlIds);
    }, [initialXmlIds]);

    useEffect(() => {
        setExactTicketIds(initialTicketIds);
    }, [initialTicketIds]);

    useEffect(() => {
        if (propSourceType) setSourceType(propSourceType);
    }, [propSourceType]);
    const [selectedRowKeys, setSelectedRowKeys] = useState<React.Key[]>([]);
    
    const [isModalVisible, setIsModalVisible] = useState(false);
    const [isClientMounted, setIsClientMounted] = useState(false);
    const [selectedError, setSelectedError] = useState<any>(null);
    const [form] = Form.useForm();

    useEffect(() => {
        setIsClientMounted(true);
    }, []);

    const [isITModalVisible, setIsITModalVisible] = useState(false);
    const [selectedErrorForIT, setSelectedErrorForIT] = useState<any>(null);
    const [itForm] = Form.useForm();

    const [isBulkDistributeOpen, setIsBulkDistributeOpen] = useState(false);
    const [isImportPortalOpen, setIsImportPortalOpen] = useState(false);
    const [portalRowsToDistribute, setPortalRowsToDistribute] = useState<PortalXmlErrorInput[]>([]);
    const [isDeptSelfModalOpen, setIsDeptSelfModalOpen] = useState(false);
    const [selectedErrorForDeptSelf, setSelectedErrorForDeptSelf] = useState<DeptXmlErrorRecord | null>(null);
    const [allowBulkDeleteAll, setAllowBulkDeleteAll] = useState(false);
    const [defaultRouting, setDefaultRouting] = useState<XmlErrorDefaultRoutingMap>(DEFAULT_ROUTING_STATE);
    const [scopeFilter, setScopeFilter] = useState<'ALL' | 'IT_ONLY' | 'DEPT'>('ALL');
    const [isConfigModalOpen, setIsConfigModalOpen] = useState(false);
    const [savingConfig, setSavingConfig] = useState(false);

    useEffect(() => {
        const fetchDepts = async () => {
            try {
                const res = await fetch(`${getBasePath()}/api/departments`);
                if (res.ok) {
                    const data = await res.json();
                    const map: Record<string, string> = {};
                    data.forEach((d: any) => map[d.ma_khoa] = d.ten_khoa);
                    setDepartments(map);
                }
            } catch (e) {
                console.error("Error fetching departments", e);
            }
        };
        const fetchStaff = async () => {
            try {
                const res = await fetch(`${getBasePath()}/api/staff`);
                if (res.ok) {
                    const data = await res.json();
                    setStaffList(data);
                }
            } catch (e) {
                console.error("Error fetching staff", e);
            }
        };
        fetchDepts();
        fetchStaff();
        if (isAdmin) {
            fetch(`${getBasePath()}/api/error-management/xml-errors/config`)
                .then((res) => (res.ok ? res.json() : null))
                .then((data) => {
                    if (data && typeof data.allowBulkDeleteAll === 'boolean') {
                        setAllowBulkDeleteAll(data.allowBulkDeleteAll);
                    }
                    if (data && data.defaultRouting && typeof data.defaultRouting === 'object') {
                        setDefaultRouting((prev) => ({ ...prev, ...data.defaultRouting }));
                    }
                })
                .catch(() => {});
        }
    }, [isAdmin]);

    const fetchErrors = async () => {
        setLoading(true);
        try {
            const res = await fetch(`${getBasePath()}/api/error-management/xml-errors?sourceType=${sourceType}`);
            if (res.ok) {
                let data = await res.json();
                
                // Nhóm màu cho các lỗi chuyên đề
                if (sourceType === 'CHUYEN_DE') {
                    // Trích xuất GroupId và RuleName từ chi_tiet_loi
                    data.forEach((e: any) => {
                        const matchGroup = e.chi_tiet_loi?.match(/\[Nhóm:\s*(.*?)\]/);
                        e._groupId = matchGroup ? matchGroup[1] : 'ungrouped';
                        
                        const ruleMatch = e.chi_tiet_loi?.match(/\[CHUYEN_DE\]\s*(.*?)\s*-/);
                        e._ruleName = ruleMatch ? ruleMatch[1].trim() : '';
                    });

                    // Sắp xếp theo Rule -> Mã máy -> Group ID -> Mã BN -> Ngày vào
                    data.sort((a: any, b: any) => {
                        if (a._ruleName !== b._ruleName) return a._ruleName.localeCompare(b._ruleName);
                        
                        const maMayA = a.ma_may || '';
                        const maMayB = b.ma_may || '';
                        if (maMayA !== maMayB) return maMayA.localeCompare(maMayB);

                        if (a._groupId !== b._groupId) return a._groupId.localeCompare(b._groupId, undefined, { numeric: true });
                        
                        if (a.ma_bn !== b.ma_bn) return (a.ma_bn || '').localeCompare(b.ma_bn || '');

                        return new Date(a.ngay_vao || 0).getTime() - new Date(b.ngay_vao || 0).getTime();
                    });

                    // Đánh dấu màu xen kẽ cho các nhóm
                    let currentColorIndex = 0;
                    const groupColors = [
                        'bg-orange-50/70 chuyende-row', 
                        'bg-teal-50/70 chuyende-row', 
                        'bg-rose-50/70 chuyende-row',
                        'bg-amber-50/70 chuyende-row',
                        'bg-indigo-50/70 chuyende-row'
                    ];
                    const excelColors = ['FFFCE4D6', 'FFE0F2F1', 'FFFDE0DF', 'FFF4E6CE', 'FFE8EAF6'];
                    
                    let currentGroupKey = data.length > 0 ? `${data[0]._ruleName}_${data[0].ma_may}_${data[0]._groupId}` : '';

                    data.forEach((row: any) => {
                        const groupKey = `${row._ruleName}_${row.ma_may}_${row._groupId}`;
                        if (groupKey !== currentGroupKey) {
                            currentGroupKey = groupKey;
                            // Đổi màu nếu khác nhóm (bỏ qua ungrouped để không tốn màu)
                            if (row._groupId !== 'ungrouped') {
                                currentColorIndex = (currentColorIndex + 1) % groupColors.length;
                            }
                        }
                        
                        if (row._groupId !== 'ungrouped') {
                            row.groupColor = groupColors[currentColorIndex];
                            row.excelColor = excelColors[currentColorIndex];
                        } else {
                            row.groupColor = '';
                            row.excelColor = '';
                        }
                    });
                }
                
                setErrors(data);
            } else {
                message.error('Lỗi khi tải dữ liệu');
            }
        } catch (error) {
            message.error('Lỗi kết nối');
        } finally {
            setLoading(false);
        }
    };

    useEffect(() => {
        if (user) {
            fetchErrors();
        }
    // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [user, sourceType]);

    // Extract unique Chuyên đề rules
    const uniqueChuyenDeRules = useMemo(() => {
        if (sourceType !== 'CHUYEN_DE') return [];
        const rules = new Set<string>();
        errors.forEach(e => {
            if (e.chi_tiet_loi) {
                const match = e.chi_tiet_loi.match(/\[.*?\]\s*(.*?)\s*-/);
                if (match) rules.add(match[1].trim());
                else rules.add(e.chi_tiet_loi.substring(0, 50));
            }
        });
        return Array.from(rules).sort();
    }, [errors, sourceType]);

    // Lọc dữ liệu theo ID chính xác, Khoa, Chuyên đề, Tìm kiếm trước khi lọc trạng thái
    const baseErrors = useMemo(() => {
        return errors.filter(e => {
            if (exactXmlIds.length > 0 && !exactXmlIds.includes(e.id)) return false;
            if (exactXmlIds.length === 0 && exactTicketIds.length > 0) {
                if (!e.itRequestId || !exactTicketIds.includes(e.itRequestId)) return false;
            }
            if (deptFilter !== 'ALL' && e.ma_khoa !== deptFilter) return false;
            if (isAdmin && scopeFilter !== 'ALL') {
                if (scopeFilter === 'IT_ONLY' && !e.isItOnly) return false;
                if (scopeFilter === 'DEPT' && e.isItOnly) return false;
            }
            if (paramDetail && !e.chi_tiet_loi?.toLowerCase().includes(paramDetail.toLowerCase())) return false;
            if (chuyenDeFilter !== 'ALL') {
                if (!e.chi_tiet_loi?.includes(chuyenDeFilter)) return false;
            }
            if (ngayRaRange && (ngayRaRange[0] || ngayRaRange[1])) {
                const rawNgayRa = e.xml1_ngay_ra || e.ngay_ra;
                if (!rawNgayRa) return false;
                const d = dayjs(rawNgayRa);
                if (!d.isValid()) return false;
                const start = ngayRaRange[0] ? ngayRaRange[0].startOf('day') : null;
                const end = ngayRaRange[1] ? ngayRaRange[1].endOf('day') : null;
                if (start && d.isBefore(start)) return false;
                if (end && d.isAfter(end)) return false;
            }
            if (searchText.trim()) {
                const q = searchText.trim().toLowerCase();
                const matchName = e.ho_ten?.toLowerCase().includes(q);
                const matchLk = e.ma_lk?.toLowerCase().includes(q);
                const matchBn = e.ma_bn?.toLowerCase().includes(q);
                const matchDv = e.ma_dv?.toLowerCase().includes(q) || e.ten_dv?.toLowerCase().includes(q);
                const matchLoi = e.chi_tiet_loi?.toLowerCase().includes(q);
                const matchBs = e.ten_bac_si?.toLowerCase().includes(q) || e.ma_bac_si?.toLowerCase().includes(q);
                const matchMay = e.ma_may?.toLowerCase().includes(q);
                if (!matchName && !matchLk && !matchBn && !matchDv && !matchLoi && !matchBs && !matchMay) return false;
            }
            return true;
        });
    }, [errors, exactXmlIds, exactTicketIds, isAdmin, scopeFilter, deptFilter, paramDetail, chuyenDeFilter, ngayRaRange, searchText]);

    const filteredErrors = useMemo(() => {
        if (statusFilter === 'SENT_IT') {
            return baseErrors.filter(e => isRecordSentToIT(e));
        }
        if (statusFilter !== 'ALL') {
            return baseErrors.filter(e => e.status === statusFilter);
        }
        return baseErrors;
    }, [baseErrors, statusFilter]);

    const handleUpdate = async (values: any) => {
        if (!selectedError) return;
        try {
            const res = await fetch(`${getBasePath()}/api/error-management/xml-errors`, {
                method: 'PUT',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    id: selectedError.id,
                    ...values
                })
            });

            if (res.ok) {
                message.success('Cập nhật thành công');
                setIsModalVisible(false);
                fetchErrors();
            } else {
                message.error('Cập nhật thất bại');
            }
        } catch (error) {
            message.error('Lỗi kết nối');
        }
    };

    const handleSendITRequest = async (values: any) => {
        if (!selectedErrorForIT) return;
        
        try {
            message.loading({ content: 'Đang gửi yêu cầu...', key: 'sendIT' });
            
            // Tách tên lỗi chuyên đề nếu có
            let tenLoiGoc = selectedErrorForIT.chi_tiet_loi || '';
            let ruleName = '';
            const ruleMatch = tenLoiGoc.match(/\[CHUYEN_DE\]\s*(.*?)\s*-/);
            if (ruleMatch) {
                ruleName = ruleMatch[1].trim();
            }

            const nguoiBaoId = values.nguoi_bao_id;
            let nguoiBaoName = '';
            let sdt = '';
            if (nguoiBaoId) {
                const staff = staffList.find(s => s.id === nguoiBaoId);
                if (staff) {
                    nguoiBaoName = staff.ho_ten;
                    sdt = staff.so_dien_thoai || '';
                }
            }

            const dynamicFields: Record<string, any> = {
                'Người báo': nguoiBaoName,
                'Loại lỗi': sourceType === 'XML' ? 'Lỗi XML' : 'Lỗi Chuyên đề trùng thời gian',
                'Tên chuyên đề': ruleName,
                'Mã máy/Giường': selectedErrorForIT.ma_may || '',
                'Chi tiết vi phạm': tenLoiGoc,
                'Ghi chú': values.yeu_cau_khoa || '',
                'Mã LK': selectedErrorForIT.ma_lk || ''
            };

            if (selectedErrorForIT.ma_bn) {
                dynamicFields['Mã BN'] = selectedErrorForIT.ma_bn;
            }
            if (selectedErrorForIT.ma_dv) dynamicFields['Mã DV'] = selectedErrorForIT.ma_dv;
            if (selectedErrorForIT.ten_dv) dynamicFields['Dịch vụ'] = selectedErrorForIT.ten_dv;
            if (selectedErrorForIT.ngay_yl) dynamicFields['NGAY_YL'] = String(selectedErrorForIT.ngay_yl);
            if (selectedErrorForIT.ngay_th_yl) dynamicFields['NGAY_TH_YL'] = String(selectedErrorForIT.ngay_th_yl);
            if (selectedErrorForIT.ngay_kq) dynamicFields['NGAY_KQ'] = String(selectedErrorForIT.ngay_kq);

            const payload = {
                ma_ba: selectedErrorForIT.ma_lk || '',
                ten_loi: `[Hỗ trợ Lỗi Hồ sơ] Bệnh nhân: ${selectedErrorForIT.ho_ten || 'Không rõ'}`,
                ma_khoa: selectedErrorForIT.ma_khoa || '',
                category: 'SOFTWARE',
                nguoi_bao_id: nguoiBaoId,
                sdt: sdt,
                xmlErrorId: selectedErrorForIT.id,
                dynamicFields
            };

            const res = await fetch(`${getBasePath()}/api/error-management/it-requests`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(payload)
            });

            if (res.ok) {
                const data = await res.json().catch(() => ({}));
                message.success({ content: 'Gửi yêu cầu IT thành công!', key: 'sendIT' });
                setIsITModalVisible(false);
                itForm.resetFields();
                
                // Cập nhật tự động dòng "Đã gửi Yêu cầu IT" vào departmentNote
                const updateRes = await fetch(`${getBasePath()}/api/error-management/xml-errors`, {
                    method: 'PUT',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ 
                        id: selectedErrorForIT.id, 
                        departmentNote: selectedErrorForIT.departmentNote 
                            ? `${selectedErrorForIT.departmentNote}\n[Đã gửi Yêu cầu IT]` 
                            : '[Đã gửi Yêu cầu IT]' 
                    })
                });
                
                if (updateRes.ok) {
                    fetchErrors(); // Tải lại bảng để thấy note mới
                }

                if (data.warningMessage) {
                    showNoStaffWarningModal({
                        warningMessage: data.warningMessage,
                        warningPhone: data.warningPhone,
                        workingStaffList: data.workingStaffList,
                        title: 'Đã gửi yêu cầu IT - Lưu ý tiếp nhận',
                        okText: 'Đã hiểu'
                    });
                }
            } else {
                const err = await res.json();
                message.error({ content: `Lỗi: ${err.error}`, key: 'sendIT' });
            }
        } catch (error) {
            message.error({ content: 'Lỗi kết nối', key: 'sendIT' });
        }
    };

    const handleToggleBulkDeleteConfig = async (checked: boolean) => {
        setSavingConfig(true);
        try {
            const res = await fetch(`${getBasePath()}/api/error-management/xml-errors/config`, {
                method: 'PUT',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ allowBulkDeleteAll: checked }),
            });
            if (!res.ok) {
                const err = await res.json().catch(() => ({}));
                throw new Error(err.error || 'Không thể lưu cấu hình');
            }
            setAllowBulkDeleteAll(checked);
            message.success(
                checked
                    ? 'Đã bật chế độ hiển thị nút Chọn tất cả & Xóa tất cả cho Admin'
                    : 'Đã tắt chế độ Xóa tất cả'
            );
        } catch (err: unknown) {
            message.error(err instanceof Error ? err.message : 'Lỗi cập nhật cấu hình');
        } finally {
            setSavingConfig(false);
        }
    };

    const handleChangeDefaultRouting = async (auditType: XmlErrorAuditType, target: XmlErrorRoutingTarget) => {
        setSavingConfig(true);
        try {
            const res = await fetch(`${getBasePath()}/api/error-management/xml-errors/config`, {
                method: 'PUT',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ defaultRouting: { [auditType]: target } }),
            });
            if (!res.ok) {
                const err = await res.json().catch(() => ({}));
                throw new Error(err.error || 'Không thể lưu cấu hình phân luồng');
            }
            const data = await res.json();
            if (data?.defaultRouting) {
                setDefaultRouting((prev) => ({ ...prev, ...data.defaultRouting }));
            } else {
                setDefaultRouting((prev) => ({ ...prev, [auditType]: target }));
            }
            message.success(`Đã cập nhật mặc định cho "${AUDIT_TYPE_LABELS[auditType]}".`);
        } catch (err: unknown) {
            message.error(err instanceof Error ? err.message : 'Lỗi cập nhật cấu hình');
        } finally {
            setSavingConfig(false);
        }
    };

    const handleDelete = async (ids: string[], customLabel?: string) => {
        if (!user || (!isAdmin && !user.ma_khoa) || ids.length === 0) return;
        const isBulkLarge = ids.length > 50;
        Modal.confirm({
            title: isBulkLarge ? `⚠️ Xác nhận xóa sạch ${ids.length} phiếu lỗi?` : 'Xác nhận xóa phiếu lỗi',
            content: customLabel
                ? customLabel
                : isStrictAdmin
                  ? `Bạn có chắc chắn muốn xóa ${ids.length} hồ sơ lỗi này không? Thao tác này không thể hoàn tác.`
                  : `Bạn có chắc chắn muốn xóa ${ids.length} lỗi này không? (Lưu ý: Chỉ áp dụng cho các lỗi thuộc khoa phòng của bạn và chưa gửi CNTT)`,
            okText: `Xóa ${ids.length} phiếu`,
            cancelText: 'Hủy',
            okButtonProps: { danger: true },
            onOk: async () => {
                try {
                    message.loading({ content: `Đang xóa ${ids.length} phiếu...`, key: 'deleteXmlErrors' });
                    const chunkSize = 2000;
                    let deletedTotal = 0;
                    for (let i = 0; i < ids.length; i += chunkSize) {
                        const chunk = ids.slice(i, i + chunkSize);
                        const res = await fetch(`${getBasePath()}/api/error-management/xml-errors`, {
                            method: 'DELETE',
                            headers: { 'Content-Type': 'application/json' },
                            body: JSON.stringify({ ids: chunk })
                        });
                        const data = await res.json().catch(() => ({}));
                        if (!res.ok) {
                            throw new Error(data.error || 'Xóa thất bại');
                        }
                        deletedTotal += Number(data.count || 0);
                    }
                    message.success({ content: `Đã xóa thành công ${deletedTotal} hồ sơ lỗi`, key: 'deleteXmlErrors' });
                    setSelectedRowKeys([]);
                    fetchErrors();
                } catch (err: unknown) {
                    message.error({
                        content: err instanceof Error ? err.message : 'Lỗi kết nối khi xóa',
                        key: 'deleteXmlErrors',
                    });
                }
            }
        });
    };

    const handleExportExcel = async () => {
        if (errors.length === 0) {
            message.warning("Không có dữ liệu để xuất");
            return;
        }

        const workbook = new ExcelJS.Workbook();
        const worksheet = workbook.addWorksheet('Danh sách Lỗi');
        
        worksheet.columns = [
            { header: 'STT', key: 'stt', width: 5 },
            { header: 'Mã LK', key: 'ma_lk', width: 14 },
            { header: 'Mã BN', key: 'ma_bn', width: 14 },
            { header: 'Mã Khoa', key: 'ma_khoa', width: 10 },
            { header: 'Tên Khoa', key: 'ten_khoa', width: 25 },
            { header: 'Mã Khoa RV', key: 'ma_khoa_rv', width: 12 },
            { header: 'Tên Khoa RV', key: 'ten_khoa_rv', width: 25 },
            { header: 'Họ tên', key: 'ho_ten', width: 25 },
            { header: 'Ngày vào', key: 'ngay_vao', width: 16 },
            { header: 'Ngày ra', key: 'ngay_ra', width: 16 },
            { header: 'Ngày YL', key: 'ngay_yl', width: 16 },
            { header: 'Ngày TH YL', key: 'ngay_th_yl', width: 16 },
            { header: 'Ngày KQ', key: 'ngay_kq', width: 16 },
            { header: 'Mã Bác sĩ', key: 'ma_bac_si', width: 15 },
            { header: 'Tên Bác sĩ', key: 'ten_bac_si', width: 25 },
            { header: 'Mã Người TH', key: 'nguoi_th', width: 15 },
            { header: 'Tên Người TH', key: 'ten_nguoi_th', width: 25 },
            { header: 'Mã máy/Giường', key: 'ma_may', width: 25 },
            { header: 'Ngày Vào NT', key: 'ngay_vao_noi_tru', width: 16 },
            { header: 'Mã DV/Thuốc', key: 'ma_dv', width: 15 },
            { header: 'Tên DV/Thuốc', key: 'ten_dv', width: 40 },
            { header: 'Đơn giá BH', key: 'don_gia_bh', width: 15 },
            { header: 'Chi tiết lỗi', key: 'chi_tiet_loi', width: 60 },
            { header: 'Trạng thái', key: 'status', width: 15 },
            { header: 'Giải trình khoa', key: 'departmentNote', width: 30 },
            { header: 'Ghi chú Admin', key: 'adminNote', width: 30 },
        ];
        
        worksheet.getRow(1).font = { bold: true };

        const safeDateStr = (date: any) => date ? dayjs(date).format('DD/MM/YYYY HH:mm') : '';

        filteredErrors.forEach((row, idx) => {
            const addedRow = worksheet.addRow({
                stt: idx + 1,
                ma_lk: row.ma_lk,
                ma_bn: row.ma_bn,
                ma_khoa: row.ma_khoa,
                ten_khoa: row.ten_khoa || departments[row.ma_khoa] || '',
                ma_khoa_rv: row.ma_khoa_rv || '',
                ten_khoa_rv: row.ten_khoa_rv || departments[row.ma_khoa_rv] || '',
                ho_ten: row.ho_ten,
                ngay_vao: safeDateStr(row.ngay_vao),
                ngay_ra: safeDateStr(row.ngay_ra),
                ngay_yl: safeDateStr(row.ngay_yl),
                ngay_th_yl: safeDateStr(row.ngay_th_yl),
                ngay_kq: safeDateStr(row.ngay_kq),
                ma_bac_si: row.ma_bac_si || '',
                ten_bac_si: row.ten_bac_si || '',
                nguoi_th: row.nguoi_th || '',
                ten_nguoi_th: row.ten_nguoi_th || '',
                ma_may: row.ma_may || '',
                ngay_vao_noi_tru: safeDateStr(row.ngay_vao_noi_tru),
                ma_dv: row.ma_dv,
                ten_dv: row.ten_dv,
                don_gia_bh: row.don_gia_bh,
                chi_tiet_loi: row.chi_tiet_loi,
                status: row.status === 'PENDING' ? 'Chờ xử lý' : 'Đã xử lý',
                departmentNote: row.departmentNote || '',
                adminNote: row.adminNote || '',
            });

            // Nếu có màu nhóm, tô màu cho dòng đó
            if (row.excelColor) {
                addedRow.eachCell({ includeEmpty: true }, (cell) => {
                    cell.fill = {
                        type: 'pattern',
                        pattern: 'solid',
                        fgColor: { argb: row.excelColor }
                    };
                });
            }
        });

        const buffer = await workbook.xlsx.writeBuffer();
        const blob = new Blob([buffer], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
        saveAs(blob, `Danh_sach_loi_${sourceType}_${dayjs().format('YYYYMMDD_HHmm')}.xlsx`);
    };

    const stats = useMemo(() => {
        const total = baseErrors.length;
        const pending = baseErrors.filter(e => e.status === 'PENDING').length;
        const resolved = baseErrors.filter(e => e.status !== 'PENDING').length;
        const sentIT = baseErrors.filter(e => isRecordSentToIT(e)).length;
        return { total, pending, resolved, sentIT };
    }, [baseErrors]);

    const statusOptions = useMemo(() => [
        {
            value: 'PENDING',
            label: (
                <div className="flex items-center gap-1.5 px-1 py-0.5">
                    <span>🔴 Chờ xử lý</span>
                    <span className={`text-xs px-1.5 py-0.2 rounded-full font-semibold ${stats.pending > 0 ? 'bg-orange-100 text-orange-700' : 'bg-slate-200 text-slate-500'}`}>
                        {stats.pending}
                    </span>
                </div>
            )
        },
        {
            value: 'EXPLAINED',
            label: (
                <div className="flex items-center gap-1.5 px-1 py-0.5">
                    <span>✅ Đã xử lý</span>
                    <span className={`text-xs px-1.5 py-0.2 rounded-full font-semibold ${stats.resolved > 0 ? 'bg-emerald-100 text-emerald-700' : 'bg-slate-200 text-slate-500'}`}>
                        {stats.resolved}
                    </span>
                </div>
            )
        },
        {
            value: 'ALL',
            label: (
                <div className="flex items-center gap-1.5 px-1 py-0.5">
                    <span>Tất cả</span>
                    <span className="text-xs px-1.5 py-0.2 rounded-full bg-slate-200 text-slate-700 font-semibold">
                        {stats.total}
                    </span>
                </div>
            )
        },
        {
            value: 'SENT_IT',
            label: (
                <div className="flex items-center gap-1.5 px-1 py-0.5">
                    <span>📩 Đã gửi CNTT</span>
                    <span className={`text-xs px-1.5 py-0.2 rounded-full font-semibold ${stats.sentIT > 0 ? 'bg-blue-100 text-blue-700' : 'bg-slate-200 text-slate-500'}`}>
                        {stats.sentIT}
                    </span>
                </div>
            )
        }
    ], [stats]);


    const chuyenDeColumns = [
        {
            title: 'Mã LK', dataIndex: 'ma_lk', key: 'ma_lk', width: 120,
            render: (text: string, record: any) => (
                <div className="flex flex-col gap-0.5">
                    <span className="font-semibold text-blue-600">{text || '-'}</span>
                    {(record.xml1_ngay_ra || record.ngay_ra) && (
                        <span className="text-[11px] text-slate-500">
                            Ra: {dayjs(record.xml1_ngay_ra || record.ngay_ra).format('DD/MM/YY')}
                        </span>
                    )}
                </div>
            )
        },
        { title: 'Mã BN', dataIndex: 'ma_bn', key: 'ma_bn', width: 100 },
        {
            title: 'Khoa / Khoa RV',
            key: 'khoa_info',
            width: 160,
            render: (_: any, record: any) => (
                <div className="flex flex-col gap-0.5">
                    <span className="font-medium text-slate-800 text-xs" title={`Khoa: ${record.ten_khoa || record.ma_khoa || '-'}`}>
                        {record.ten_khoa || record.ma_khoa || '-'}
                    </span>
                    {(record.ten_khoa_rv || record.ma_khoa_rv) && (
                        <span className="text-[11px] text-emerald-700 bg-emerald-50 px-1 py-0.2 rounded border border-emerald-200 inline-block w-fit" title={`Khoa ra viện: ${record.ten_khoa_rv || record.ma_khoa_rv}`}>
                            RV: {record.ten_khoa_rv || record.ma_khoa_rv}
                        </span>
                    )}
                </div>
            )
        },
        {
            title: 'Tên DV / Thuốc', dataIndex: 'ten_dv', key: 'ten_dv', width: 220, ellipsis: true,
            render: (text: string) => <span className="font-medium">{text || '-'}</span>
        },
        {
            title: 'Bác sĩ / Máy', key: 'bs_may', width: 140,
            render: (_: any, record: any) => (
                <div className="flex flex-col gap-0.5">
                    {record.ten_bac_si && record.ten_bac_si !== 'null' && <div className="text-indigo-700 font-semibold text-xs leading-tight" title="Bác sĩ">{record.ten_bac_si}</div>}
                    {record.ma_may && record.ma_may !== 'null' && <div className="text-purple-700 font-semibold text-xs leading-tight" title="Máy/Giường">Mã: {record.ma_may}</div>}
                    {(!record.ten_bac_si || record.ten_bac_si === 'null') && (!record.ma_may || record.ma_may === 'null') && '-'}
                </div>
            )
        },
        {
            title: 'Ngày Y Lệnh', dataIndex: 'ngay_yl', key: 'ngay_yl', width: 120,
            render: (text: string) => text ? <span className="font-medium text-slate-700">{dayjs(text).format('DD/MM/YY HH:mm')}</span> : '-'
        },
        {
            title: 'Ngày TH YL', dataIndex: 'ngay_th_yl', key: 'ngay_th_yl', width: 120,
            render: (text: string) => text ? <span className="font-medium text-slate-700">{dayjs(text).format('DD/MM/YY HH:mm')}</span> : '-'
        },
        {
            title: 'Ngày KQ', dataIndex: 'ngay_kq', key: 'ngay_kq', width: 120,
            render: (text: string) => text ? <span className="font-medium text-slate-700">{dayjs(text).format('DD/MM/YY HH:mm')}</span> : '-'
        },
        {
            title: 'Khoảng trùng', dataIndex: 'khoang_thoi_gian_trung', key: 'khoang_thoi_gian_trung', width: 170,
            render: (text: string) => text ? <div className="text-red-600 font-bold bg-white/60 p-1.5 border border-red-200 rounded leading-tight">{text}</div> : '-'
        },
        {
            title: 'Chi tiết lỗi', dataIndex: 'chi_tiet_loi', key: 'chi_tiet_loi', width: 200,
            render: (text: string) => <div className="text-red-700 font-medium whitespace-pre-wrap text-xs">{text || '-'}</div>
        },
        {
            title: 'Trao đổi & Xử lý',
            key: 'exchange',
            width: 250,
            render: (_: any, record: any) => (
                <div className="flex flex-col gap-1 py-1">
                    {record.departmentNote ? (
                        <div className="bg-blue-50/80 border border-blue-100 p-2 rounded-lg shadow-sm">
                            <div className="text-[11px] font-bold text-blue-800 mb-1 flex items-center gap-1">✉ Khoa giải trình:</div>
                            <div className="text-[11px] text-slate-700 whitespace-pre-wrap leading-relaxed">{record.departmentNote}</div>
                        </div>
                    ) : (
                        <div className="text-slate-400 text-[11px] italic px-1">Chưa giải trình</div>
                    )}
                    {record.adminNote && (
                        <div className="bg-green-50/80 border border-green-100 p-2 rounded-lg mt-1 shadow-sm">
                            <div className="text-[11px] font-bold text-green-700 mb-1 flex items-center gap-1">✔ CNTT / Admin:</div>
                            <div className="text-[11px] text-slate-700 whitespace-pre-wrap leading-relaxed">{record.adminNote}</div>
                        </div>
                    )}
                </div>
            )
        },
        {
            title: 'Thao tác',
            key: 'action',
            width: 165,
            fixed: 'right' as const,
            render: (_: any, record: any) => renderActionCell(record, true)
        }
    ];

    function renderActionCell(record: any, isCompact = false) {
        const isSent = isRecordSentToIT(record);
        const isPendingBAReview = isRecordPendingReviewBA(record);
        const canDel = canDeleteRecord(record);
        return (
            <div className={`flex flex-col ${isCompact ? 'gap-1.5 py-1' : 'gap-2 py-2'} items-stretch`}>
                <Tag
                    color={record.status === 'PENDING' ? 'warning' : 'success'}
                    className={`w-full text-center m-0 ${isCompact ? 'py-0.5 text-xs' : 'py-1'} font-semibold border-transparent`}
                >
                    {record.status === 'PENDING' ? '⏳ Chờ xử lý' : '✅ Đã xử lý'}
                </Tag>
                {record.status === 'PENDING' && isPendingBAReview ? (
                    <Tag color="purple" className="w-full text-center m-0 py-0.5 font-medium border-transparent text-[11px] bg-purple-50 text-purple-700">
                        🔍 Chờ CNTT duyệt BA
                    </Tag>
                ) : isSent ? (
                    <Tag color="processing" className="w-full text-center m-0 py-0.5 font-medium border-transparent text-[11px] bg-blue-50 text-blue-600">
                        📩 Đã gửi CNTT
                    </Tag>
                ) : null}

                {isAdmin ? (
                    <Button
                        size="small"
                        type={record.status === 'PENDING' ? 'primary' : 'default'}
                        className={record.status === 'PENDING' ? 'bg-blue-600 hover:bg-blue-700 text-xs text-white' : 'bg-white text-xs'}
                        onClick={() => {
                            setSelectedError(record);
                            form.setFieldsValue({
                                status: record.status,
                                departmentNote: record.departmentNote,
                                adminNote: record.adminNote
                            });
                            setIsModalVisible(true);
                        }}
                    >
                        Xử lý
                    </Button>
                ) : (
                    <>
                        <Button
                            size="small"
                            type="default"
                            icon={<EditOutlined />}
                            className="border-emerald-400 text-emerald-700 hover:bg-emerald-50 text-xs font-medium"
                            onClick={() => {
                                setSelectedErrorForDeptSelf(record);
                                setIsDeptSelfModalOpen(true);
                            }}
                        >
                            Khoa tự xử lý
                        </Button>
                        <Button
                            size="small"
                            type={record.status === 'PENDING' && !isSent ? 'primary' : 'default'}
                            className={record.status === 'PENDING' && !isSent ? 'bg-blue-600 hover:bg-blue-700 text-xs text-white' : 'bg-white text-xs'}
                            onClick={() => {
                                setSelectedErrorForIT(record);
                                itForm.resetFields();
                                if (user?.staffId) itForm.setFieldsValue({ nguoi_bao_id: user.staffId });
                                setIsITModalVisible(true);
                            }}
                        >
                            {isSent ? 'Gửi lại CNTT' : 'Gửi CNTT xử lý'}
                        </Button>
                    </>
                )}

                {canDel ? (
                    <Button
                        size="small"
                        danger
                        type="text"
                        className="hover:bg-red-50 text-xs text-red-600"
                        onClick={() => handleDelete([record.id])}
                    >
                        Xóa phiếu
                    </Button>
                ) : (
                    !isAdmin && isSent && (
                        <span className="text-[11px] text-center text-slate-400 italic">
                            🔒 Không thể xóa
                        </span>
                    )
                )}
            </div>
        );
    }

    const columns = [
        {
            title: 'Hồ sơ Bệnh nhân',
            key: 'patient',
            width: 250,
            fixed: 'left' as const,
            render: (_: any, record: any) => (
                <div className="flex flex-col gap-1 py-2">
                    <div className="font-bold text-blue-700 text-base leading-tight">{record.ho_ten || 'Chưa rõ tên'}</div>
                    <div className="text-sm text-slate-600">Mã LK: <span className="font-semibold">{record.ma_lk || '-'}</span></div>
                    <div className="text-sm text-slate-600">Mã BN: {record.ma_bn || '-'}</div>
                    {record.ma_khoa && (
                        <div className="mt-1">
                            <Tag color="cyan" className="m-0 border-transparent bg-cyan-50 text-cyan-700">{record.ten_khoa || departments[record.ma_khoa] || record.ma_khoa}</Tag>
                        </div>
                    )}
                </div>
            )
        },
        {
            title: 'Thông tin Dịch vụ / Thuốc',
            key: 'service',
            width: 250,
            render: (_: any, record: any) => (
                <div className="flex flex-col gap-1 py-2">
                    <div className="font-medium text-slate-800 break-words leading-snug">{record.ten_dv || '-'}</div>
                    {record.ma_dv && <div className="text-xs text-slate-500 font-mono">Mã: {record.ma_dv}</div>}
                    {record.don_gia_bh && <div className="text-xs text-amber-600 font-semibold">Giá BH: {Number(record.don_gia_bh).toLocaleString('vi-VN')} đ</div>}
                    {record.ma_may && (
                        <div className="mt-1">
                            <Tag color="purple" className="m-0 border-transparent bg-purple-50 text-purple-700 whitespace-normal break-words leading-tight">Máy/Giường: {record.ma_may}</Tag>
                        </div>
                    )}
                </div>
            )
        },
        {
            title: 'Thông tin Thời gian',
            key: 'time',
            width: 180,
            render: (_: any, record: any) => {
                const isCheckingYL = record.chi_tiet_loi?.includes('Trùng thời gian') || record.chi_tiet_loi?.includes('Trùng bác sĩ');
                const isCheckingTH = record.chi_tiet_loi?.includes('Trùng mã máy') || record.chi_tiet_loi?.includes('Trùng giường');
                return (
                    <div className="flex flex-col gap-1.5 text-xs py-2">
                        {record.ngay_vao && <div><span className="text-slate-400 font-medium w-14 inline-block">Vào NT:</span> <span className="text-slate-700">{dayjs(record.ngay_vao).format('DD/MM/YY HH:mm')}</span></div>}
                        {record.ngay_ra && <div><span className="text-slate-400 font-medium w-14 inline-block">Ra NT:</span> <span className="text-slate-700">{dayjs(record.ngay_ra).format('DD/MM/YY HH:mm')}</span></div>}
                        {record.ngay_yl && <div className={isCheckingYL ? "text-red-600 font-bold bg-red-50 p-1 -ml-1 rounded" : ""}><span className="text-slate-400 font-medium w-14 inline-block">Y Lệnh:</span> {dayjs(record.ngay_yl).format('DD/MM/YY HH:mm')}</div>}
                        {record.ngay_th_yl && <div className={isCheckingTH ? "text-red-600 font-bold bg-red-50 p-1 -ml-1 rounded" : ""}><span className="text-slate-400 font-medium w-14 inline-block">TH YL:</span> {dayjs(record.ngay_th_yl).format('DD/MM/YY HH:mm')}</div>}
                        {record.ngay_kq && <div className={isCheckingTH ? "text-red-600 font-bold bg-red-50 p-1 -ml-1 rounded" : ""}><span className="text-slate-400 font-medium w-14 inline-block">Ngày KQ:</span> {dayjs(record.ngay_kq).format('DD/MM/YY HH:mm')}</div>}
                    </div>
                );
            }
        },
        {
            title: 'Chi tiết Lỗi',
            key: 'error_detail',
            dataIndex: 'chi_tiet_loi',
            width: 280,
            render: (text: string, record: any) => (
                <div className="flex flex-col gap-2 py-2">
                    {record.isItOnly && (
                        <Tag color="purple" className="w-fit m-0 font-semibold">
                            🔒 Chỉ CNTT xử lý (Ẩn Khoa)
                        </Tag>
                    )}
                    <div className="bg-red-50 border border-red-100 p-2.5 rounded-lg text-red-700 font-medium whitespace-pre-wrap text-sm leading-relaxed shadow-sm">
                        {text || '-'}
                    </div>
                    {record.khoang_thoi_gian_trung && (
                        <Tag color="volcano" className="w-fit m-0 border-transparent font-medium">Trùng: {record.khoang_thoi_gian_trung}</Tag>
                    )}
                </div>
            )
        },
        {
            title: 'Trao đổi & Xử lý',
            key: 'notes',
            width: 280,
            render: (_: any, record: any) => (
                <div className="flex flex-col gap-2 py-2">
                    {record.departmentNote ? (
                        <div className="bg-blue-50/50 border border-blue-100 p-2.5 rounded-lg shadow-sm">
                            <div className="text-xs font-bold text-blue-700 mb-1 flex items-center gap-1">🗣️ Khoa báo:</div>
                            <div className="text-sm text-slate-700 whitespace-pre-wrap leading-relaxed">{record.departmentNote}</div>
                        </div>
                    ) : (
                        <div className="text-slate-400 text-xs italic px-1">Chưa có giải trình từ Khoa</div>
                    )}
                    {record.adminNote && (
                        <div className="bg-green-50/50 border border-green-100 p-2.5 rounded-lg mt-1 shadow-sm">
                            <div className="text-xs font-bold text-green-700 mb-1 flex items-center gap-1">🛠️ CNTT / Admin:</div>
                            <div className="text-sm text-slate-700 whitespace-pre-wrap leading-relaxed">{record.adminNote}</div>
                        </div>
                    )}
                </div>
            )
        },
        {
            title: 'Thao tác',
            key: 'action',
            width: 165,
            fixed: 'right' as const,
            render: (_: any, record: any) => renderActionCell(record, false)
        }
    ];

    return (
        <>
            <style jsx global>{`
                .custom-chuyende-table .ant-table-tbody > tr.chuyende-row:hover > td {
                    background: inherit !important;
                }
                .custom-chuyende-table .ant-table-tbody > tr.chuyende-row:hover td {
                    color: #2563eb !important;
                }
                .custom-chuyende-table .ant-table-tbody > tr.chuyende-row:hover td div,
                .custom-chuyende-table .ant-table-tbody > tr.chuyende-row:hover td span {
                    color: #2563eb !important;
                }
            `}</style>
        <div className={`w-full px-4 sm:px-6 ${embeddedMode ? 'py-2 pb-6' : 'py-4 sm:py-6 min-h-screen pb-12'} space-y-6 bg-slate-50/50`}>
            {/* Banner thông báo khi đang lọc đích danh 1 hoặc nhóm ID lỗi XML */}
            {(exactXmlIds.length > 0 || exactTicketIds.length > 0) && (
                <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 rounded-xl bg-blue-50 border border-blue-200 text-xs text-blue-800">
                    <span>
                        🔍 Đang lọc chính xác <b>{baseErrors.length}</b> hồ sơ lỗi XML theo yêu cầu đã chọn.
                    </span>
                    <Button
                        size="small"
                        type="link"
                        onClick={() => {
                            setExactXmlIds([]);
                            setExactTicketIds([]);
                            setSearchText('');
                        }}
                        className="p-0 h-auto font-semibold text-blue-700"
                    >
                        Xem tất cả hồ sơ lỗi
                    </Button>
                </div>
            )}
            {/* Header & Stats */}
            <div className="flex flex-col xl:flex-row justify-between items-start xl:items-center gap-6">
                <div>
                    <h1 className="text-2xl sm:text-3xl font-bold text-slate-800 mb-2 leading-tight">Danh sách hồ sơ lỗi XML</h1>
                    <p className="text-slate-500 m-0">Quản lý và giải trình các lỗi quét từ hệ thống XML / Chuyên đề</p>
                </div>
                
                <div className="flex gap-4 w-full xl:w-auto overflow-x-auto pb-2 xl:pb-0">
                    <Card className="flex-1 min-w-[140px] shadow-sm border-slate-200 rounded-2xl bg-white" styles={{ body: { padding: '16px 24px' } }}>
                        <Statistic title={<span className="text-slate-500 font-medium">Tổng hồ sơ lỗi</span>} value={stats.total} styles={{ content: { color: '#1e293b', fontWeight: 700 } }} />
                    </Card>
                    <Card className="flex-1 min-w-[140px] shadow-sm border-orange-100 rounded-2xl bg-orange-50/50" styles={{ body: { padding: '16px 24px' } }}>
                        <Statistic title={<span className="text-orange-600 font-medium">Chờ xử lý</span>} value={stats.pending} styles={{ content: { color: '#ea580c', fontWeight: 700 } }} />
                    </Card>
                    <Card className="flex-1 min-w-[140px] shadow-sm border-green-100 rounded-2xl bg-green-50/50" styles={{ body: { padding: '16px 24px' } }}>
                        <Statistic title={<span className="text-green-600 font-medium">Đã khắc phục</span>} value={stats.resolved} styles={{ content: { color: '#16a34a', fontWeight: 700 } }} />
                    </Card>
                    <Card className="flex-1 min-w-[140px] shadow-sm border-blue-100 rounded-2xl bg-blue-50/50" styles={{ body: { padding: '16px 24px' } }}>
                        <Statistic title={<span className="text-blue-600 font-medium">Đã gửi CNTT</span>} value={stats.sentIT} styles={{ content: { color: '#2563eb', fontWeight: 700 } }} />
                    </Card>
                </div>
            </div>

            {/* Unified Table Section: Tabs + Card (Toolbar & Table) */}
            <div className="space-y-0">
                {/* Row 1: Tabs & Top Action Buttons */}
                <div className="flex flex-col sm:flex-row justify-between items-end gap-2 -mb-[1px] relative z-10">
                    <Tabs
                        type="card"
                        activeKey={sourceType}
                        onChange={(val: any) => {
                            setSourceType(val);
                            setChuyenDeFilter('ALL');
                        }}
                        className="font-medium custom-tabs m-0 [&_.ant-tabs-nav]:!mb-0 [&_.ant-tabs-content-holder]:!hidden"
                        items={[
                            { key: 'XML', label: '📄 Lỗi hồ sơ XML' },
                            { key: 'CHUYEN_DE', label: '⏱️ Lỗi Chuyên đề trùng thời gian' }
                        ]}
                    />
                    
                    <div className="flex flex-wrap items-center gap-2 mb-2 sm:mb-1.5 shrink-0">
                        {canBulkDistribute && (
                            <Button
                                type="primary"
                                icon={<UploadOutlined />}
                                onClick={() => setIsImportPortalOpen(true)}
                                className="bg-blue-600 hover:bg-blue-700 rounded-lg font-medium shadow-sm"
                            >
                                Import lỗi từ Cổng (Excel)
                            </Button>
                        )}
                        {isAdmin && (
                            <Button
                                icon={<SettingOutlined />}
                                onClick={() => setIsConfigModalOpen(true)}
                                className={`rounded-lg font-medium ${allowBulkDeleteAll ? 'border-red-300 text-red-600 bg-red-50/70' : ''}`}
                            >
                                Cấu hình
                            </Button>
                        )}
                        <Button  
                            onClick={() => router.push('/error-management/xml-summary')}
                            className="rounded-lg font-medium"
                        >
                            Báo cáo Tổng hợp
                        </Button>
                        <Button 
                            type="primary" 
                            icon={<FileExcelOutlined />} 
                            onClick={handleExportExcel}
                            className="bg-green-600 hover:bg-green-700 rounded-lg font-medium shadow-md shadow-green-200"
                        >
                            Xuất Excel
                        </Button>
                    </div>
                </div>

                {/* Unified Card: Toolbar + Table */}
                <div className="bg-white rounded-b-2xl rounded-tr-2xl shadow-sm border border-slate-200 overflow-hidden">
                    {/* Row 2: Filter & Search Toolbar */}
                    <div className="p-3 sm:p-4 border-b border-slate-100 flex flex-wrap xl:flex-nowrap items-center justify-between gap-2.5 bg-white">
                        <div className="flex flex-wrap items-center gap-2">
                            <Segmented
                                options={statusOptions}
                                value={statusFilter}
                                onChange={(val: any) => setStatusFilter(val)}
                                className="bg-slate-100 p-1 font-medium"
                            />
                            {canBulkDistribute && (() => {
                                const unsentFilteredIds = filteredErrors
                                    .filter((r: any) => !isRecordSentToIT(r) && r.status !== 'EXPLAINED')
                                    .map((r: any) => r.id);
                                const unsentSelectedCount = errors.filter(
                                    (r: any) => selectedRowKeys.includes(r.id) && !isRecordSentToIT(r)
                                ).length;

                                return (
                                    <>
                                        {unsentFilteredIds.length > 0 && selectedRowKeys.length === 0 && (
                                            <Button
                                                size="small"
                                                type="dashed"
                                                icon={<TeamOutlined />}
                                                onClick={() => setSelectedRowKeys(unsentFilteredIds)}
                                                className="font-medium text-blue-600 border-blue-300"
                                            >
                                                Chọn {unsentFilteredIds.length} lỗi chưa gửi CNTT
                                            </Button>
                                        )}
                                        {unsentSelectedCount > 0 && (
                                            <Button
                                                type="primary"
                                                size="small"
                                                icon={<TeamOutlined />}
                                                onClick={() => {
                                                    setPortalRowsToDistribute([]);
                                                    setIsBulkDistributeOpen(true);
                                                }}
                                                className="bg-blue-600 hover:bg-blue-700 font-medium shadow-sm"
                                            >
                                                Gửi & Chia việc CNTT ({unsentSelectedCount})
                                            </Button>
                                        )}
                                    </>
                                );
                            })()}
                            {selectedRowKeys.length > 0 && (
                                <Button
                                    danger
                                    type="primary"
                                    size="small"
                                    icon={<DeleteOutlined />}
                                    onClick={() => handleDelete(selectedRowKeys as string[])}
                                    className="font-medium shadow-sm"
                                >
                                    Xóa {selectedRowKeys.length} phiếu đã chọn
                                </Button>
                            )}
                            {isStrictAdmin && allowBulkDeleteAll && filteredErrors.length > 0 && (
                                <>
                                    <Button
                                        size="small"
                                        icon={<CheckSquareOutlined />}
                                        onClick={() =>
                                            setSelectedRowKeys(
                                                selectedRowKeys.length === filteredErrors.length
                                                    ? []
                                                    : filteredErrors.map((r: any) => r.id)
                                            )
                                        }
                                        className="font-medium border-slate-300 text-slate-700"
                                    >
                                        {selectedRowKeys.length === filteredErrors.length
                                            ? 'Bỏ chọn tất cả'
                                            : `Chọn tất cả (${filteredErrors.length})`}
                                    </Button>
                                    <Button
                                        danger
                                        type="primary"
                                        size="small"
                                        icon={<DeleteOutlined />}
                                        onClick={() =>
                                            handleDelete(
                                                filteredErrors.map((r: any) => r.id),
                                                `Bạn đang yêu cầu XÓA SẠCH toàn bộ ${filteredErrors.length} hồ sơ lỗi theo bộ lọc hiện tại. Thao tác này không thể hoàn tác!`
                                            )
                                        }
                                        className="font-medium shadow-sm bg-red-600 hover:bg-red-700"
                                    >
                                        Xóa tất cả ({filteredErrors.length})
                                    </Button>
                                </>
                            )}
                            {isAdmin && (
                                <Select
                                    value={scopeFilter}
                                    onChange={(val) => setScopeFilter(val)}
                                    style={{ minWidth: 165 }}
                                    options={[
                                        { value: 'ALL', label: 'Tất cả phạm vi' },
                                        { value: 'IT_ONLY', label: 'Chỉ CNTT xử lý (Ẩn Khoa)' },
                                        { value: 'DEPT', label: 'Giao Khoa/Phòng' },
                                    ]}
                                    className="font-medium"
                                />
                            )}
                            {isAdmin && Object.keys(departments).length > 0 && (
                                <Select
                                    value={deptFilter}
                                    onChange={setDeptFilter}
                                    showSearch
                                    placeholder="Lọc theo khoa"
                                    style={{ minWidth: 160, maxWidth: 195 }}
                                    optionFilterProp="label"
                                    options={[
                                        { value: 'ALL', label: 'Tất cả khoa phòng' },
                                        ...Object.entries(departments).map(([code, name]) => ({
                                            value: code,
                                            label: `${code} - ${name}`
                                        }))
                                    ]}
                                    className="font-medium"
                                />
                            )}
                            {sourceType === 'CHUYEN_DE' && (
                                <Select
                                    value={chuyenDeFilter}
                                    onChange={setChuyenDeFilter}
                                    style={{ minWidth: 240, maxWidth: 320 }}
                                    options={[
                                        { value: 'ALL', label: 'Tất cả Lỗi Chuyên đề' },
                                        ...uniqueChuyenDeRules.map(rule => ({ value: rule, label: rule }))
                                    ]}
                                    className="font-medium"
                                />
                            )}
                        </div>

                        <div className="flex flex-col sm:flex-row sm:flex-nowrap items-stretch sm:items-center gap-2 w-full xl:w-auto shrink-0">
                            <DatePicker.RangePicker
                                value={ngayRaRange}
                                onChange={(dates) => setNgayRaRange(dates as [dayjs.Dayjs | null, dayjs.Dayjs | null] | null)}
                                format="DD/MM/YYYY"
                                allowClear
                                placeholder={['Ngày ra từ', 'Ngày ra đến']}
                                className="w-full sm:w-[215px] shrink-0"
                                presets={[
                                    { label: 'Hôm nay', value: [dayjs(), dayjs()] },
                                    { label: '7 ngày qua', value: [dayjs().subtract(6, 'day'), dayjs()] },
                                    { label: 'Tháng này', value: [dayjs().startOf('month'), dayjs().endOf('month')] },
                                    { label: 'Tháng trước', value: [dayjs().subtract(1, 'month').startOf('month'), dayjs().subtract(1, 'month').endOf('month')] },
                                ]}
                            />
                            <Input.Search
                                placeholder="Tìm mã LK, BN, họ tên, mã DV..."
                                value={searchText}
                                onChange={e => setSearchText(e.target.value)}
                                allowClear
                                className="w-full sm:w-[225px] shrink-0"
                            />
                        </div>
                    </div>
                <Table
                    className={sourceType === 'CHUYEN_DE' ? 'custom-chuyende-table' : ''}
                    rowSelection={canDelete ? {
                        selectedRowKeys,
                        onChange: (newSelectedRowKeys) => setSelectedRowKeys(newSelectedRowKeys),
                        selections: [
                            Table.SELECTION_ALL,
                            Table.SELECTION_INVERT,
                            Table.SELECTION_NONE,
                        ],
                        getCheckboxProps: (record: any) => ({
                            disabled: !canDeleteRecord(record),
                            title: !canDeleteRecord(record) ? 'Phiếu đã gửi CNTT hoặc không thuộc khoa của bạn' : undefined
                        })
                    } : undefined}
                    dataSource={filteredErrors}
                    columns={sourceType === 'CHUYEN_DE' ? chuyenDeColumns : columns}
                    rowKey="id"
                    bordered={sourceType === 'CHUYEN_DE'}
                    loading={loading}
                    pagination={{ 
                        defaultPageSize: 12, 
                        pageSizeOptions: ['12', '24', '48', '100', '200', '500', '1000'],
                        showSizeChanger: true, 
                        locale: { items_per_page: '/ Trang' },
                        className: "px-6 py-4 border-t border-slate-100 m-0",
                        showTotal: (total, range) => <span className="text-slate-500 font-medium">Đang hiển thị {range[0]}-{range[1]} / {total} lỗi</span>
                    }}
                    scroll={{ x: 1300 }}
                    rowClassName={(record: any) => record.itResolved ? 'bg-green-50/50' : (record.groupColor || '')}
                />
                </div>
            </div>

            <Modal
                forceRender={isClientMounted}
                title="Xử lý Lỗi"
                open={isModalVisible}
                onCancel={() => setIsModalVisible(false)}
                onOk={() => form.submit()}
                okText="Lưu lại"
                cancelText="Hủy"
            >
                <Form form={form} layout="vertical" onFinish={handleUpdate}>
                    <Form.Item name="status" label="Trạng thái">
                        <Select>
                            <Select.Option value="PENDING">Chờ xử lý</Select.Option>
                            <Select.Option value="EXPLAINED">Đã xử lý</Select.Option>
                        </Select>
                    </Form.Item>
                    
                    <Form.Item name="departmentNote" label="Giải trình của khoa">
                        <Input.TextArea rows={4} placeholder="Nhập lý do hoặc giải trình..." />
                    </Form.Item>

                    {isAdmin && (
                        <Form.Item name="adminNote" label="Ghi chú của CNTT/Admin">
                            <Input.TextArea rows={4} placeholder="Ghi chú nội bộ..." />
                        </Form.Item>
                    )}
                </Form>
            </Modal>

            <Modal
                forceRender={isClientMounted}
                title="Gửi Yêu cầu IT"
                open={isITModalVisible}
                onCancel={() => setIsITModalVisible(false)}
                onOk={() => itForm.submit()}
                okText="Gửi yêu cầu"
                cancelText="Hủy"
            >
                {selectedErrorForIT && (
                    <div className="mb-4 p-3 bg-slate-50 rounded-lg border border-slate-200 text-sm">
                        <p className="mb-1"><b>Bệnh nhân:</b> {selectedErrorForIT.ho_ten} (Mã LK: {selectedErrorForIT.ma_lk})</p>
                        <p className="mb-0 text-red-600"><b>Lỗi:</b> {selectedErrorForIT.chi_tiet_loi}</p>
                    </div>
                )}
                <Form form={itForm} layout="vertical" onFinish={handleSendITRequest}>
                    <Form.Item 
                        name="nguoi_bao_id" 
                        label="Người gửi yêu cầu (Nhân viên khoa)"
                        rules={[{ required: true, message: 'Vui lòng chọn tên người gửi' }]}
                    >
                        <Select 
                            showSearch
                            placeholder="Chọn tên nhân viên..."
                            optionFilterProp="children"
                            disabled={!!user?.staffId && !isAdmin && user?.role !== 'KHOA'}
                        >
                            {staffList.filter(s => s.ma_khoa === selectedErrorForIT?.ma_khoa || s.id === user?.staffId).map(staff => (
                                <Select.Option key={staff.id} value={staff.id}>
                                    {staff.ho_ten} {staff.so_dien_thoai ? `(${staff.so_dien_thoai})` : ''}
                                </Select.Option>
                            ))}
                        </Select>
                    </Form.Item>
                    
                    <Form.Item 
                        name="yeu_cau_khoa" 
                        label="Yêu cầu xử lý chi tiết"
                        rules={[{ required: true, message: 'Vui lòng nhập yêu cầu của bạn để IT dễ xử lý' }]}
                    >
                        <Input.TextArea rows={4} placeholder="Ví dụ: Nhờ IT hỗ trợ sửa lại giờ y lệnh của ca này trên phần mềm..." />
                    </Form.Item>
                </Form>
            </Modal>

            <ImportPortalXmlModal
                open={isImportPortalOpen}
                onCancel={() => setIsImportPortalOpen(false)}
                onSavedOnly={() => {
                    setIsImportPortalOpen(false);
                    fetchErrors();
                }}
                onProceedToDistribute={(rows) => {
                    setIsImportPortalOpen(false);
                    setPortalRowsToDistribute(rows);
                    setIsBulkDistributeOpen(true);
                }}
                departments={departments}
            />

            <BulkDistributeXmlModal
                open={isBulkDistributeOpen}
                onCancel={() => {
                    setIsBulkDistributeOpen(false);
                    setPortalRowsToDistribute([]);
                }}
                onSuccess={() => {
                    setIsBulkDistributeOpen(false);
                    setPortalRowsToDistribute([]);
                    setSelectedRowKeys([]);
                    fetchErrors();
                }}
                selectedRecords={
                    portalRowsToDistribute.length === 0
                        ? (errors.filter(
                              (r: ExistingXmlErrorItem) =>
                                  selectedRowKeys.includes(r.id) && !isRecordSentToIT(r)
                          ) as ExistingXmlErrorItem[])
                        : []
                }
                portalErrors={portalRowsToDistribute}
            />

            <DeptSelfProcessModal
                open={isDeptSelfModalOpen}
                record={selectedErrorForDeptSelf}
                sourceType={sourceType}
                staffList={staffList}
                currentUser={user}
                onCancel={() => {
                    setIsDeptSelfModalOpen(false);
                    setSelectedErrorForDeptSelf(null);
                }}
                onSuccess={() => {
                    setIsDeptSelfModalOpen(false);
                    setSelectedErrorForDeptSelf(null);
                    fetchErrors();
                }}
            />

            {isAdmin && (
                <Modal
                    title={
                        <div className="flex items-center gap-2">
                            <SettingOutlined className="text-slate-600" />
                            <span>Cấu hình Danh sách hồ sơ lỗi XML</span>
                        </div>
                    }
                    open={isConfigModalOpen}
                    onCancel={() => setIsConfigModalOpen(false)}
                    width={680}
                    footer={[
                        <Button key="close" type="primary" onClick={() => setIsConfigModalOpen(false)}>
                            Đóng
                        </Button>
                    ]}
                >
                    <div className="space-y-4">
                        <div className="p-4 rounded-xl border border-blue-200 bg-blue-50/40 space-y-3">
                            <div>
                                <div className="font-semibold text-slate-800 text-sm">
                                    Phân luồng mặc định khi Lưu lỗi vào CSDL (Khoa/Phòng vs CNTT)
                                </div>
                                <div className="text-xs text-slate-500 mt-0.5">
                                    Chọn đối tượng xử lý mặc định cho từng công cụ kiểm tra. Khi chọn <b>Chỉ CNTT xử lý</b>, các dòng lỗi lưu mới sẽ ẩn khỏi danh sách của Khoa/Phòng.
                                </div>
                            </div>
                            <div className="space-y-2">
                                {(Object.keys(AUDIT_TYPE_LABELS) as XmlErrorAuditType[]).map((auditKey) => (
                                    <div
                                        key={auditKey}
                                        className="flex flex-wrap items-center justify-between gap-2 bg-white px-3 py-2 rounded-lg border border-slate-200"
                                    >
                                        <span className="text-xs font-medium text-slate-700">
                                            {AUDIT_TYPE_LABELS[auditKey]}
                                        </span>
                                        <Select
                                            size="small"
                                            value={defaultRouting[auditKey]}
                                            disabled={savingConfig}
                                            style={{ width: 220 }}
                                            onChange={(val) =>
                                                handleChangeDefaultRouting(auditKey, val as XmlErrorRoutingTarget)
                                            }
                                            options={[
                                                { value: 'DEPT', label: 'Giao Khoa/Phòng xử lý' },
                                                { value: 'IT_ONLY', label: 'Chỉ CNTT xử lý (Ẩn Khoa)' },
                                            ]}
                                        />
                                    </div>
                                ))}
                            </div>
                        </div>

                        {isStrictAdmin && (
                            <div className="p-4 rounded-xl border border-slate-200 bg-slate-50 flex items-center justify-between gap-4">
                                <div className="space-y-1">
                                    <div className="font-semibold text-slate-800 text-sm">
                                        Bật chế độ &quot;Chọn tất cả &amp; Xóa tất cả&quot; cho Admin
                                    </div>
                                    <div className="text-xs text-slate-500">
                                        Khi bật, thanh công cụ sẽ hiển thị thêm nút <b>Chọn tất cả</b> mọi trang và nút <b>Xóa tất cả</b> theo bộ lọc hiện tại để dọn dẹp dữ liệu nhanh. Nên tắt lại sau khi sử dụng xong để tránh bấm nhầm.
                                    </div>
                                </div>
                                <Switch
                                    checked={allowBulkDeleteAll}
                                    loading={savingConfig}
                                    onChange={handleToggleBulkDeleteConfig}
                                />
                            </div>
                        )}
                    </div>
                </Modal>
            )}
        </div>
        </>
    );
}
