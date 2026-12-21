'use client';
import React, { useState, useEffect, useRef, useCallback } from 'react';
import { Card, Table, Select, Button, message, DatePicker, TimePicker, Row, Col, Upload, Spin, Alert, Checkbox, Tag, Tabs, Typography, Modal, Space, Popconfirm, Input, AutoComplete, App, Tooltip, Radio, Badge, Switch } from 'antd';
import { UploadOutlined, DownloadOutlined, PlayCircleOutlined, PrinterOutlined, FilePdfOutlined, FileExcelOutlined, SaveOutlined, DeleteOutlined, TableOutlined, PlusOutlined } from '@ant-design/icons';
import dayjs from 'dayjs';
import * as XLSX from 'xlsx-js-style';
import { useAuth } from '@/contexts/AuthContext';
import jsPDF from 'jspdf';
import html2canvas from 'html2canvas';
import { useReactToPrint } from 'react-to-print';
import { getBasePath } from '@/utils/config';
import ClinicalSchedulingConfigPage from '../config/page';
import ClinicalSchedulingAttendancePage from '../attendance/page';
import PageInstruction from '@/components/shared/PageInstruction';
import Mau05Config from '../components/Mau05Config';
import PriorityConfigPanel from '../_components/PriorityConfigPanel';
import { PriorityKey, PriorityRuleItem, DEFAULT_PRIORITY_RULES, normalizePriorityConfig } from '../_lib/priorityConfig';
import {
    LAST_CONTEXT_KEY,
    LastScheduleContext,
    DeptSchedulePreferences,
    UploadedFileWorkspace,
    DayScheduleSession,
    getDeptPrefsKey,
    getUploadedFileKey,
    getDaySessionKey,
    safeGetStorage,
    safeSetStorage,
    safeRemoveStorage,
} from '../_lib/schedulePersistence';

const { Option } = Select;

const parseJsonResponse = async (res: Response) => {
    const text = await res.text();
    let data: any = null;
    try {
        data = text ? JSON.parse(text) : {};
    } catch {
        const preview = text.trim();
        throw new Error(`Máy chủ trả về dữ liệu không phải JSON (HTTP ${res.status}${preview.startsWith('<') ? ' - Trang HTML' : ''})`);
    }
    if (!res.ok && !(typeof data === 'object' && data !== null && 'success' in data)) {
        throw new Error(data?.message || data?.error || `Lỗi máy chủ (HTTP ${res.status})`);
    }
    return data;
};

const extractDateString = (val: any): string => {
    if (!val) return '';
    if (val instanceof Date) return dayjs(val).format('YYYY-MM-DD');
    if (typeof val === 'number') {
        const d = new Date((val - 25569) * 86400 * 1000);
        return dayjs(d).format('YYYY-MM-DD');
    }
    const str = String(val).trim();
    if (!str) return '';
    const dmyMatch = str.match(/^(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{4})/);
    if (dmyMatch) {
        const day = dmyMatch[1].padStart(2, '0');
        const month = dmyMatch[2].padStart(2, '0');
        const year = dmyMatch[3];
        return `${year}-${month}-${day}`;
    }
    const ymdMatch = str.match(/^(\d{4})[\/\-](\d{1,2})[\/\-](\d{1,2})/);
    if (ymdMatch) {
        const year = ymdMatch[1];
        const month = ymdMatch[2].padStart(2, '0');
        const day = ymdMatch[3].padStart(2, '0');
        return `${year}-${month}-${day}`;
    }
    const parsed = dayjs(str);
    return parsed.isValid() ? parsed.format('YYYY-MM-DD') : '';
};

function SavedPdfReportsTab() {
    const { message } = App.useApp();
    const [data, setData] = useState<any[]>([]);
    const [loading, setLoading] = useState(true);
    const isMountedRef = useRef(true);

    useEffect(() => {
        isMountedRef.current = true;
        return () => {
            isMountedRef.current = false;
        };
    }, []);

    const fetchFiles = async () => {
        setLoading(true);
        try {
            const res = await fetch('/api/pdf-reports');
            if (res.ok) {
                const response = await res.json();
                if (isMountedRef.current && response.success) {
                    setData(response.data);
                }
            }
        } catch (error) {
            console.error('Error fetching files:', error);
        } finally {
            if (isMountedRef.current) setLoading(false);
        }
    };

    useEffect(() => {
        fetchFiles();
    }, []);

    const handleDelete = async (id: string) => {
        try {
            const res = await fetch(`/api/pdf-reports?id=${id}`, { method: 'DELETE' });
            if (res.ok) {
                const result = await res.json();
                if (result.success) {
                    message.success('Đã xóa báo cáo thành công');
                    fetchFiles();
                } else {
                    message.error('Lỗi khi xóa: ' + result.message);
                }
            }
        } catch (error) {
            message.error('Có lỗi xảy ra khi xóa file');
        }
    };

    const columns = [
        {
            title: 'Tên Báo Cáo',
            dataIndex: 'ten_bao_cao',
            key: 'ten_bao_cao',
            render: (text: string, record: any) => {
                const isExcel = record.url && record.url.toLowerCase().endsWith('.xlsx');
                return (
                    <a href={`${getBasePath()}/api/download?url=${encodeURIComponent(record.url)}`} target="_blank" rel="noopener noreferrer" style={{color: '#1890ff', fontWeight: 500}}>
                        {isExcel ? (
                            <FileExcelOutlined style={{color: '#16a34a', marginRight: 8}} />
                        ) : (
                            <FilePdfOutlined style={{color: '#ff4d4f', marginRight: 8}} />
                        )}
                        {text}
                    </a>
                );
            },
        },
        { title: 'Loại', dataIndex: 'loai_bao_cao', key: 'loai_bao_cao', render: (val: string) => val ? <Tag color="blue">{val}</Tag> : '-' },
        { title: 'Khoa / Phòng', dataIndex: 'ma_khoa', key: 'ma_khoa', render: (val: string) => val ? <Tag color="green">{val}</Tag> : '-' },
        { title: 'Người tạo', dataIndex: 'nguoi_tao', key: 'nguoi_tao' },
        { title: 'Ngày lưu', dataIndex: 'createdAt', key: 'createdAt', render: (dateStr: string) => new Date(dateStr).toLocaleString('vi-VN') },
        {
            title: 'Hành động',
            key: 'action',
            align: 'center' as const,
            render: (_: any, record: any) => (
                <Space>
                    <a href={`${getBasePath()}/api/download?url=${encodeURIComponent(record.url)}`} download={record.url.split('/').pop()}>
                        <Button type="primary" icon={<DownloadOutlined />} size="small" style={{ background: '#10b981', borderColor: '#10b981' }}>Tải</Button>
                    </a>
                    <Popconfirm title="Xóa báo cáo này?" onConfirm={() => handleDelete(record.id)} okText="Xóa" cancelText="Hủy" okButtonProps={{ danger: true }}>
                        <Button danger icon={<DeleteOutlined />} size="small">Xóa</Button>
                    </Popconfirm>
                </Space>
            ),
        },
    ];

    return (
        <Card style={{ marginTop: 16 }} title="Danh sách Báo cáo PDF đã lưu trữ" extra={<Button onClick={fetchFiles}>Làm mới</Button>}>
            <Table dataSource={data} columns={columns} rowKey="id" loading={loading} pagination={{ defaultPageSize: 10 }} bordered size="small" />
        </Card>
    );
}

export default function ClinicalSchedulingPage() {
    const { message } = App.useApp();
    const { user } = useAuth();
    const [departments, setDepartments] = useState<any[]>([]);
    const [selectedDate, setSelectedDate] = useState<string>(() => dayjs().format('YYYY-MM-DD'));
    const [selectedDept, setSelectedDept] = useState<string | undefined>(undefined);
    const reportRef = useRef<HTMLDivElement>(null);
    const patientRef = useRef<HTMLDivElement>(null);
    const [savingReport, setSavingReport] = useState(false);
    
    const [uploadedData, setUploadedData] = useState<any[]>([]);
    const [uniqueServices, setUniqueServices] = useState<string[]>([]);
    const [uniqueServiceCodes, setUniqueServiceCodes] = useState<string[]>([]);
    const [selectedServices, setSelectedServices] = useState<string[]>([]);
    
    const [scheduledData, setScheduledData] = useState<any[]>([]);
    const [savedSchedules, setSavedSchedules] = useState<any[]>([]);
    const [loadingSaved, setLoadingSaved] = useState(false);
    const [failedData, setFailedData] = useState<any[]>([]);
    
    const [loading, setLoading] = useState(false);
    const [generatingOptimized, setGeneratingOptimized] = useState(false);
    const [heuristic, setHeuristic] = useState('LPT');
    const [useSavedSchedule, setUseSavedSchedule] = useState(false);
    const [deptHours, setDeptHours] = useState<{ [key: string]: any }>({});
    const [deptPriorities, setDeptPriorities] = useState<{ [key: string]: PriorityRuleItem[] }>({});
    const [enableAdvancedPriority, setEnableAdvancedPriority] = useState<boolean>(false);
    const [savingPriority, setSavingPriority] = useState<boolean>(false);
    const [runComparison, setRunComparison] = useState<{
        prev?: { modeLabel: string; algoLabel: string; successCount: number; failedCount: number; timestamp: string };
        curr?: { modeLabel: string; algoLabel: string; successCount: number; failedCount: number; timestamp: string };
    }>({});
    const [staffList, setStaffList] = useState<any[]>([]);
    const [enableStaffMapping, setEnableStaffMapping] = useState(false);
    const [serviceMappingMode, setServiceMappingMode] = useState<'FLEXIBLE' | 'STRICT'>('FLEXIBLE');
    const [isStrictServiceStaffMapping, setIsStrictServiceStaffMapping] = useState<boolean>(false);
    const [serviceStaffMappings, setServiceStaffMappings] = useState<{ [key: string]: string[] }>({});
    const [doctorTimeRanges, setDoctorTimeRanges] = useState<{ id: string; staffId: string; startTime: string; endTime: string; note?: string }[]>([]);

    const [morningPatients, setMorningPatients] = useState<string[]>([]);
    const [afternoonPatients, setAfternoonPatients] = useState<string[]>([]);
    const [patientTimeConstraints, setPatientTimeConstraints] = useState<{
        ma_ba: string;
        startTime?: string;
        endTime: string;
        note?: string;
    }[]>([]);
    
    const [morningStaffs, setMorningStaffs] = useState<string[]>([]);
    const [afternoonStaffs, setAfternoonStaffs] = useState<string[]>([]);
    const [staffShiftMode, setStaffShiftMode] = useState<'STRICT' | 'FLEXIBLE'>('STRICT');
    const [morningServices, setMorningServices] = useState<string[]>([]);
    const [afternoonServices, setAfternoonServices] = useState<string[]>([]);
    const [dateSourceColumn, setDateSourceColumn] = useState<string>('');
    const [activeMainTab, setActiveMainTab] = useState<string>('1');
    const [requireAttendanceConfig, setRequireAttendanceConfig] = useState<boolean>(false);
    const [hasConfirmedAttendance, setHasConfirmedAttendance] = useState<boolean>(false);
    const [attendanceStats, setAttendanceStats] = useState<{ working: number; off: number }>({ working: 0, off: 0 });
    const [hasRestoredContext, setHasRestoredContext] = useState<boolean>(false);
    const [hydratedDeptKey, setHydratedDeptKey] = useState<string | null>(null);
    const [hydratedDayKey, setHydratedDayKey] = useState<string | null>(null);

    // States for Excel column mapping
    const [mappingModalVisible, setMappingModalVisible] = useState(false);
    const [excelHeaders, setExcelHeaders] = useState<string[]>([]);
    const [templates, setTemplates] = useState<any[]>([]);
    const [selectedTemplateId, setSelectedTemplateId] = useState<string | null>(null);
    const [activeInnerTab, setActiveInnerTab] = useState('basic');
    const [unconfiguredCount, setUnconfiguredCount] = useState(0);
    const [rawExcelData, setRawExcelData] = useState<any[]>([]);

    // Khôi phục tùy chọn ca dịch vụ, cấu hình khoa và file đã nạp theo Khoa/Phòng từ localStorage
    useEffect(() => {
        if (!selectedDept) {
            setHydratedDeptKey(null);
            return;
        }
        try {
            const saved = localStorage.getItem(`clinical_scheduling_service_shifts_${selectedDept}`);
            if (saved) {
                const parsed = JSON.parse(saved);
                if (Array.isArray(parsed.morningServices)) setMorningServices(parsed.morningServices);
                if (Array.isArray(parsed.afternoonServices)) setAfternoonServices(parsed.afternoonServices);
            } else {
                setMorningServices([]);
                setAfternoonServices([]);
            }

            const savedMode = localStorage.getItem(`clinical_scheduling_mapping_mode_${selectedDept}`);
            if (savedMode === 'STRICT' || savedMode === 'FLEXIBLE') {
                setServiceMappingMode(savedMode);
                setIsStrictServiceStaffMapping(savedMode === 'STRICT');
            } else {
                const savedStrict = localStorage.getItem(`clinical_scheduling_strict_mapping_${selectedDept}`);
                if (savedStrict !== null) {
                    const isStr = JSON.parse(savedStrict);
                    const mode = isStr ? 'STRICT' : 'FLEXIBLE';
                    setServiceMappingMode(mode);
                    setIsStrictServiceStaffMapping(isStr);
                } else {
                    setServiceMappingMode('FLEXIBLE'); // Mặc định là Chế độ Linh hoạt - Tự động san sẻ ca
                    setIsStrictServiceStaffMapping(false);
                }
            }

            const savedDoctorHours = localStorage.getItem(`clinical_scheduling_doctor_hours_${selectedDept}`);
            if (savedDoctorHours) {
                const parsedHours = JSON.parse(savedDoctorHours);
                if (Array.isArray(parsedHours)) setDoctorTimeRanges(parsedHours);
            } else {
                setDoctorTimeRanges([]);
            }

            // Khôi phục các tùy chọn mở rộng theo Khoa (chống mất khi F5)
            const deptPrefs = safeGetStorage<DeptSchedulePreferences>(getDeptPrefsKey(selectedDept));
            setEnableAdvancedPriority(typeof deptPrefs?.enableAdvancedPriority === 'boolean' ? deptPrefs.enableAdvancedPriority : false);
            setHeuristic(deptPrefs?.heuristic || 'LPT');
            setUseSavedSchedule(typeof deptPrefs?.useSavedSchedule === 'boolean' ? deptPrefs.useSavedSchedule : false);
            setEnableStaffMapping(typeof deptPrefs?.enableStaffMapping === 'boolean' ? deptPrefs.enableStaffMapping : false);
            setServiceStaffMappings(
                deptPrefs?.serviceStaffMappings && typeof deptPrefs.serviceStaffMappings === 'object'
                    ? deptPrefs.serviceStaffMappings
                    : {}
            );
            setMorningStaffs(Array.isArray(deptPrefs?.morningStaffs) ? deptPrefs.morningStaffs : []);
            setAfternoonStaffs(Array.isArray(deptPrefs?.afternoonStaffs) ? deptPrefs.afternoonStaffs : []);
            setStaffShiftMode(deptPrefs?.staffShiftMode === 'FLEXIBLE' ? 'FLEXIBLE' : 'STRICT');
            setDateSourceColumn(typeof deptPrefs?.dateSourceColumn === 'string' ? deptPrefs.dateSourceColumn : '');
            setSelectedTemplateId(deptPrefs?.selectedTemplateId !== undefined ? deptPrefs.selectedTemplateId : null);
            setActiveInnerTab(deptPrefs?.activeInnerTab || 'basic');
            if (Array.isArray(deptPrefs?.deptPriorityDraft) && deptPrefs.deptPriorityDraft.length > 0) {
                const draft = normalizePriorityConfig(deptPrefs.deptPriorityDraft);
                setDeptPriorities(prev => ({ ...prev, [selectedDept]: draft }));
            }

            // Khôi phục dữ liệu Excel đã tải lên của Khoa (nếu có)
            const uploadedWs = safeGetStorage<UploadedFileWorkspace>(getUploadedFileKey(selectedDept));
            if (uploadedWs && Array.isArray(uploadedWs.uploadedData) && uploadedWs.uploadedData.length > 0) {
                setUploadedData(uploadedWs.uploadedData);
                setExcelHeaders(Array.isArray(uploadedWs.excelHeaders) ? uploadedWs.excelHeaders : []);
                setUniqueServices(Array.isArray(uploadedWs.uniqueServices) ? uploadedWs.uniqueServices : []);
                setUniqueServiceCodes(Array.isArray(uploadedWs.uniqueServiceCodes) ? uploadedWs.uniqueServiceCodes : []);
                setSelectedServices(Array.isArray(uploadedWs.selectedServices) ? uploadedWs.selectedServices : []);
            } else {
                setUploadedData([]);
                setExcelHeaders([]);
                setUniqueServices([]);
                setUniqueServiceCodes([]);
                setSelectedServices([]);
            }
        } catch (e) {
            console.error('Error loading service shifts / doctor hours from localStorage', e);
        }
        setHydratedDeptKey(selectedDept);
    }, [selectedDept]);

    // Tự động lưu cấu hình tùy chọn theo Khoa mỗi khi người dùng thay đổi
    useEffect(() => {
        if (!selectedDept || hydratedDeptKey !== selectedDept) return;
        const existing = safeGetStorage<DeptSchedulePreferences>(getDeptPrefsKey(selectedDept));
        safeSetStorage(getDeptPrefsKey(selectedDept), {
            ...existing,
            enableAdvancedPriority,
            heuristic,
            useSavedSchedule,
            enableStaffMapping,
            serviceStaffMappings,
            morningStaffs,
            afternoonStaffs,
            staffShiftMode,
            dateSourceColumn,
            selectedTemplateId,
            activeInnerTab,
        });
    }, [
        hydratedDeptKey,
        selectedDept,
        enableAdvancedPriority,
        heuristic,
        useSavedSchedule,
        enableStaffMapping,
        serviceStaffMappings,
        morningStaffs,
        afternoonStaffs,
        staffShiftMode,
        dateSourceColumn,
        selectedTemplateId,
        activeInnerTab,
    ]);

    // Tự động lưu dữ liệu Excel đã tải lên & danh sách dịch vụ được tích chọn theo Khoa
    useEffect(() => {
        if (!selectedDept || hydratedDeptKey !== selectedDept) return;
        if (uploadedData.length > 0) {
            safeSetStorage(getUploadedFileKey(selectedDept), {
                uploadedData,
                excelHeaders,
                uniqueServices,
                uniqueServiceCodes,
                selectedServices,
                updatedAt: Date.now(),
            });
        } else {
            safeRemoveStorage(getUploadedFileKey(selectedDept));
        }
    }, [hydratedDeptKey, selectedDept, uploadedData, excelHeaders, uniqueServices, uniqueServiceCodes, selectedServices]);

    // Khôi phục phiên làm việc theo Khoa + Ngày (BN ưu tiên, giờ hẹn, kết quả vừa xếp)
    useEffect(() => {
        if (!selectedDept || !selectedDate) {
            setHydratedDayKey(null);
            return;
        }
        const dayKey = `${selectedDept}__${selectedDate}`;
        const dayWs = safeGetStorage<DayScheduleSession>(getDaySessionKey(selectedDept, selectedDate));
        if (dayWs) {
            setMorningPatients(Array.isArray(dayWs.morningPatients) ? dayWs.morningPatients : []);
            setAfternoonPatients(Array.isArray(dayWs.afternoonPatients) ? dayWs.afternoonPatients : []);
            setPatientTimeConstraints(Array.isArray(dayWs.patientTimeConstraints) ? dayWs.patientTimeConstraints : []);
            setScheduledData(Array.isArray(dayWs.scheduledData) ? dayWs.scheduledData : []);
            setFailedData(Array.isArray(dayWs.failedData) ? dayWs.failedData : []);
            setRunComparison(dayWs.runComparison && typeof dayWs.runComparison === 'object' ? dayWs.runComparison : {});
        } else {
            setMorningPatients([]);
            setAfternoonPatients([]);
            setPatientTimeConstraints([]);
            setScheduledData([]);
            setFailedData([]);
            setRunComparison({});
        }
        setHydratedDayKey(dayKey);
    }, [selectedDept, selectedDate]);

    // Tự động lưu phiên làm việc theo Khoa + Ngày
    useEffect(() => {
        if (!selectedDept || !selectedDate) return;
        const dayKey = `${selectedDept}__${selectedDate}`;
        if (hydratedDayKey !== dayKey) return;
        safeSetStorage(getDaySessionKey(selectedDept, selectedDate), {
            morningPatients,
            afternoonPatients,
            patientTimeConstraints,
            scheduledData,
            failedData,
            runComparison,
            updatedAt: Date.now(),
        });
    }, [
        hydratedDayKey,
        selectedDept,
        selectedDate,
        morningPatients,
        afternoonPatients,
        patientTimeConstraints,
        scheduledData,
        failedData,
        runComparison,
    ]);

    // Ghi nhớ ngày và Khoa vừa chọn để F5 không bị quay về mặc định
    useEffect(() => {
        if (!hasRestoredContext) return;
        safeSetStorage(LAST_CONTEXT_KEY, { selectedDate, selectedDept });
    }, [hasRestoredContext, selectedDate, selectedDept]);

    const handleAddDoctorTimeRange = () => {
        const newId = `doc_range_${Date.now()}`;
        const updated = [
            ...doctorTimeRanges,
            {
                id: newId,
                staffId: '',
                startTime: '08:00',
                endTime: '11:00',
                note: ''
            }
        ];
        setDoctorTimeRanges(updated);
        if (selectedDept) {
            try {
                localStorage.setItem(`clinical_scheduling_doctor_hours_${selectedDept}`, JSON.stringify(updated));
            } catch (e) {}
        }
    };

    const handleUpdateDoctorTimeRange = (index: number, field: string, value: any) => {
        const updated = [...doctorTimeRanges];
        if (updated[index]) {
            updated[index] = { ...updated[index], [field]: value };
            setDoctorTimeRanges(updated);
            if (selectedDept) {
                try {
                    localStorage.setItem(`clinical_scheduling_doctor_hours_${selectedDept}`, JSON.stringify(updated));
                } catch (e) {}
            }
        }
    };

    const handleDeleteDoctorTimeRange = (index: number) => {
        const updated = doctorTimeRanges.filter((_, i) => i !== index);
        setDoctorTimeRanges(updated);
        if (selectedDept) {
            try {
                localStorage.setItem(`clinical_scheduling_doctor_hours_${selectedDept}`, JSON.stringify(updated));
            } catch (e) {}
        }
    };

    // Danh sách nhân sự lọc ưu tiên Bác sĩ để hiển thị trong Dropdown
    const doctorStaffOptions = React.useMemo(() => {
        const activeStaff = staffList.filter(s => s.is_thuc_hien_dvkt !== false);
        const isDoc = (s: any) => {
            const cd = (s.chuc_danh || '').toLowerCase();
            const td = (s.trinh_do || '').toLowerCase();
            return cd.includes('bác sĩ') || cd.includes('bac_si') || cd.includes('bac si') || cd.includes('bs') ||
                   td.includes('bác sĩ') || td.includes('bac_si') || td.includes('bác sỹ') || td.includes('thạc sĩ') || td.includes('tiến sĩ') ||
                   cd.includes('cki') || cd.includes('ckii') || cd.includes('bacs') || td.includes('bacs');
        };

        const docs = activeStaff.filter(isDoc);
        const nonDocs = activeStaff.filter(s => !isDoc(s));

        return [
            ...docs.map(s => ({
                label: `BS. ${s.ho_ten} (${s.chuc_danh || s.trinh_do || 'Bác sĩ'})`,
                value: s.id
            })),
            ...nonDocs.map(s => ({
                label: `${s.ho_ten} (${s.chuc_danh || s.trinh_do || 'Nhân sự'})`,
                value: s.id
            }))
        ];
    }, [staffList]);

    const handleUpdateMorningServices = (vals: string[]) => {
        setMorningServices(vals);
        if (selectedDept) {
            try {
                localStorage.setItem(`clinical_scheduling_service_shifts_${selectedDept}`, JSON.stringify({
                    morningServices: vals,
                    afternoonServices
                }));
            } catch (e) {}
        }
    };

    const handleUpdateAfternoonServices = (vals: string[]) => {
        setAfternoonServices(vals);
        if (selectedDept) {
            try {
                localStorage.setItem(`clinical_scheduling_service_shifts_${selectedDept}`, JSON.stringify({
                    morningServices,
                    afternoonServices: vals
                }));
            } catch (e) {}
        }
    };

    // Lấy chuỗi ngày từ dòng dữ liệu dựa vào cột ngày đã chọn hoặc fallback
    const getItemDate = (item: any): string => {
        let raw = '';
        if (dateSourceColumn && item._originalRow && item._originalRow[dateSourceColumn] !== undefined && item._originalRow[dateSourceColumn] !== '') {
            raw = item._originalRow[dateSourceColumn];
        }
        if (!raw) {
            raw = item.ngay_du_kien || item.thoi_gian_chi_dinh;
        }
        return extractDateString(raw);
    };

    // Thống kê các ngày có trong file Excel dựa vào cột ngày đã chọn
    const availableDatesInFile = React.useMemo(() => {
        if (!uploadedData.length) return [];
        const map: Record<string, number> = {};
        uploadedData.forEach(item => {
            const d = getItemDate(item);
            if (d) {
                map[d] = (map[d] || 0) + 1;
            }
        });
        return Object.entries(map).map(([date, count]) => ({ date, count })).sort((a, b) => a.date.localeCompare(b.date));
    }, [uploadedData, dateSourceColumn]);

    // Lọc dữ liệu của ngày thực hiện đang chọn ở ô số 1
    const currentDayData = React.useMemo(() => {
        if (!uploadedData.length) return [];
        if (!selectedDate) return uploadedData;
        
        return uploadedData.filter(item => {
            const d = getItemDate(item);
            if (d) {
                return d === selectedDate;
            }
            return true;
        });
    }, [uploadedData, selectedDate, dateSourceColumn]);

    // Tự động cập nhật danh sách dịch vụ khi ngày thực hiện hoặc dữ liệu thay đổi
    useEffect(() => {
        if (currentDayData.length > 0) {
            const services = Array.from(new Set(currentDayData.map(d => d.ten_dich_vu).filter(Boolean)));
            const serviceCodes = Array.from(new Set(currentDayData.map(d => d.ma_dich_vu).filter(Boolean)));
            setUniqueServices(services as string[]);
            setUniqueServiceCodes(serviceCodes as string[]);
            setSelectedServices(services as string[]);
        } else if (uploadedData.length > 0) {
            setUniqueServices([]);
            setUniqueServiceCodes([]);
            setSelectedServices([]);
        }
    }, [currentDayData, uploadedData.length]);

    const uniquePatients = React.useMemo(() => {
        const map = new Map();
        currentDayData.forEach(item => {
            if (item.ma_ba) {
                map.set(item.ma_ba, item.ten_bn);
            }
        });
        return Array.from(map.entries()).map(([ma_ba, ten_bn]) => ({
            label: `${ma_ba} - ${ten_bn}`,
            value: ma_ba
        }));
    }, [currentDayData]);

    const staffStats = React.useMemo(() => {
        if (!scheduledData.length) return [];
        const stats: Record<string, { patientSet: Set<string>, serviceCount: number, name: string }> = {};
        scheduledData.forEach(item => {
            const key = item.ma_nv || item.nguoi_thuc_hien;
            if (!stats[key]) stats[key] = { patientSet: new Set(), serviceCount: 0, name: item.nguoi_thuc_hien };
            stats[key].serviceCount++;
            stats[key].patientSet.add(item.ma_ba || item.TENBENHNHAN);
        });
        return Object.entries(stats).map(([key, data]) => [
            key,
            { name: data.name, patientCount: data.patientSet.size, serviceCount: data.serviceCount }
        ] as [string, any]).sort((a, b) => b[1].patientCount - a[1].patientCount);
    }, [scheduledData]);

    
    const availableSlotsData = React.useMemo(() => {
        if (!scheduledData.length || !staffList.length) return [];
        
        const timeToMinutes = (timeStr: string) => {
            if (!timeStr) return 0;
            const [h, m] = timeStr.split(':').map(Number);
            return h * 60 + m;
        };

        const formatMinutes = (minutes: number) => {
            const h = Math.floor(minutes / 60);
            const m = minutes % 60;
            return `${h.toString().padStart(2, '0')}:${m.toString().padStart(2, '0')}`;
        };

        const currentDeptHours = (selectedDept && deptHours[selectedDept]) || { morningStart: '07:30', morningEnd: '11:30', afternoonStart: '13:30', afternoonEnd: '17:30' };

        const mStart = timeToMinutes(currentDeptHours.morningStart);
        const mEnd = timeToMinutes(currentDeptHours.morningEnd);
        const aStart = timeToMinutes(currentDeptHours.afternoonStart);
        const aEnd = timeToMinutes(currentDeptHours.afternoonEnd);
        
        const staffIntervals: Record<string, [number, number][]> = {};
        scheduledData.forEach((item: any) => {
            const staffId = item.ma_nv || item.nguoi_thuc_hien;
            if (!staffIntervals[staffId]) staffIntervals[staffId] = [];
            const startMin = timeToMinutes(item.bat_dau);
            const endMin = timeToMinutes(item.ket_thuc);
            if (startMin < endMin) {
                staffIntervals[staffId].push([startMin, endMin]);
            }
        });

        const mergeIntervals = (intervals: [number, number][]) => {
            if (!intervals.length) return [];
            intervals.sort((a, b) => a[0] - b[0]);
            const merged = [[...intervals[0]]];
            for (let i = 1; i < intervals.length; i++) {
                const last = merged[merged.length - 1];
                const curr = intervals[i];
                if (curr[0] <= last[1]) {
                    last[1] = Math.max(last[1], curr[1]);
                } else {
                    merged.push([...curr]);
                }
            }
            return merged;
        };

        const findFreeSlots = (intervals: [number, number][], shiftStart: number, shiftEnd: number) => {
            const freeSlots = [];
            let current = shiftStart;
            for (const [start, end] of intervals) {
                if (start > current) {
                    freeSlots.push({ start: current, end: start });
                }
                current = Math.max(current, end);
            }
            if (current < shiftEnd) {
                freeSlots.push({ start: current, end: shiftEnd });
            }
            return freeSlots.filter(s => (s.end - s.start) >= 10); // Filter out gaps < 10 mins
        };

        const uniqueStaffs = Array.from(new Set(scheduledData.map((item: any) => item.nguoi_thuc_hien).filter(Boolean)));
        
        const result: any[] = [];
        let keyIndex = 0;

        uniqueStaffs.forEach((staffName: any) => {
            const staffInfo = staffList.find(s => s.ho_ten === staffName || s.ma_nv === staffName);
            
            let isMorning = true;
            let isAfternoon = true;
            if (staffInfo) {
                if (morningStaffs.length > 0 && !morningStaffs.includes(staffInfo.id)) isMorning = false;
                if (afternoonStaffs.length > 0 && !afternoonStaffs.includes(staffInfo.id)) isAfternoon = false;
            }

            const intervals = staffIntervals[staffInfo?.ma_nv || staffName] || [];
            const merged = mergeIntervals(intervals);
            
            const morningIntervals = merged.map(i => [Math.max(i[0], mStart), Math.min(i[1], mEnd)]).filter(i => i[0] < i[1]) as [number, number][];
            const afternoonIntervals = merged.map(i => [Math.max(i[0], aStart), Math.min(i[1], aEnd)]).filter(i => i[0] < i[1]) as [number, number][];

            const docRanges = staffInfo ? doctorTimeRanges.filter(r => r.staffId === staffInfo.id && r.startTime && r.endTime) : [];
            if (docRanges.length > 0) {
                docRanges.forEach(range => {
                    const rStart = timeToMinutes(range.startTime);
                    const rEnd = timeToMinutes(range.endTime);
                    const subRanges: { s: number; e: number; label: string }[] = [];
                    if (rStart < mEnd && rEnd > aStart) {
                        if (rStart < mEnd) subRanges.push({ s: rStart, e: Math.min(rEnd, mEnd), label: `Theo giờ - Sáng (${range.startTime}-${formatMinutes(Math.min(rEnd, mEnd))})` });
                        if (rEnd > aStart) subRanges.push({ s: Math.max(rStart, aStart), e: rEnd, label: `Theo giờ - Chiều (${formatMinutes(Math.max(rStart, aStart))}-${range.endTime})` });
                    } else {
                        subRanges.push({ s: rStart, e: rEnd, label: `Theo giờ (${range.startTime}-${range.endTime})` });
                    }
                    subRanges.forEach(sr => {
                        const rangeIntervals = merged.map(i => [Math.max(i[0], sr.s), Math.min(i[1], sr.e)]).filter(i => i[0] < i[1]) as [number, number][];
                        const rFree = findFreeSlots(rangeIntervals, sr.s, sr.e);
                        rFree.forEach(slot => {
                            result.push({
                                key: `slot_${keyIndex++}`,
                                nguoi_thuc_hien: staffName,
                                ca: sr.label,
                                thoi_gian: `${formatMinutes(slot.start)} - ${formatMinutes(slot.end)}`,
                                do_dai: slot.end - slot.start,
                                _startMin: slot.start
                            });
                        });
                    });
                });
            } else {
                if (isMorning) {
                    const mFree = findFreeSlots(morningIntervals, mStart, mEnd);
                    mFree.forEach(slot => {
                        result.push({
                            key: `slot_${keyIndex++}`,
                            nguoi_thuc_hien: staffName,
                            ca: 'Sáng',
                            thoi_gian: `${formatMinutes(slot.start)} - ${formatMinutes(slot.end)}`,
                            do_dai: slot.end - slot.start,
                            _startMin: slot.start
                        });
                    });
                }
                if (isAfternoon) {
                    const aFree = findFreeSlots(afternoonIntervals, aStart, aEnd);
                    aFree.forEach(slot => {
                        result.push({
                            key: `slot_${keyIndex++}`,
                            nguoi_thuc_hien: staffName,
                            ca: 'Chiều',
                            thoi_gian: `${formatMinutes(slot.start)} - ${formatMinutes(slot.end)}`,
                            do_dai: slot.end - slot.start,
                            _startMin: slot.start
                        });
                    });
                }
            }
        });

        result.sort((a, b) => {
            if (b.do_dai !== a.do_dai) return b.do_dai - a.do_dai;
            return a._startMin - b._startMin;
        });

        return result;
    }, [scheduledData, staffList, selectedDept, deptHours, morningStaffs, afternoonStaffs, doctorTimeRanges]);

    const handleExportAvailableSlots = () => {
        if (!availableSlotsData.length) return message.warning("Không có dữ liệu thời gian rảnh");
        const exportData = availableSlotsData.map((s, i) => ({
            'STT': i + 1,
            'Người thực hiện': s.nguoi_thuc_hien,
            'Ca': s.ca,
            'Thời gian rảnh': s.thoi_gian,
            'Độ dài (phút)': s.do_dai
        }));
        const ws = XLSX.utils.json_to_sheet(exportData);
        ws['!cols'] = [{wch:5}, {wch:30}, {wch:15}, {wch:20}, {wch:15}];
        const wb = XLSX.utils.book_new();
        XLSX.utils.book_append_sheet(wb, ws, "Lịch rảnh");
        XLSX.writeFile(wb, `Bang_Thoi_Gian_Ranh_${dayjs().format('DDMMYYYY')}.xlsx`);
    };

    const groupedScheduledData = React.useMemo(() => {
        if (!scheduledData.length) return [];
        
        const getShift = (timeStr: string) => {
            if (!timeStr) return 'Không xác định';
            const hour = parseInt(timeStr.split(':')[0]);
            return hour < 12 ? 'Buổi Sáng' : 'Buổi Chiều';
        };

        const shiftGroups: Record<string, Record<string, any[]>> = {
            'Buổi Sáng': {},
            'Buổi Chiều': {}
        };
        
        scheduledData.forEach(item => {
            const shift = getShift(item.bat_dau);
            if (!shiftGroups[shift]) shiftGroups[shift] = {};
            
            const staffKey = item.ma_nv ? `${item.nguoi_thuc_hien} (${item.ma_nv})` : item.nguoi_thuc_hien;
            if (!shiftGroups[shift][staffKey]) shiftGroups[shift][staffKey] = [];
            shiftGroups[shift][staffKey].push(item);
        });

        const result: any[] = [];
        let shiftIdx = 0;
        for (const shift of ['Buổi Sáng', 'Buổi Chiều']) {
            const staffs = shiftGroups[shift];
            const staffKeys = Object.keys(staffs).sort();
            
            if (staffKeys.length === 0) continue;
            
            let totalItems = 0;
            const shiftChildren = staffKeys.map((staff, sIdx) => {
                const items = staffs[staff];
                totalItems += items.length;
                return {
                    key: `staff_group_${shiftIdx}_${sIdx}`,
                    nguoi_thuc_hien: `${staff} (${items.length} ca)`,
                    ma_ba: '',
                    ten_bn: '',
                    ten_dich_vu: '',
                    bat_dau: '',
                    ket_thuc: '',
                    thoi_gian_chi_dinh: '',
                    children: items.map((child, cIdx) => ({
                        ...child,
                        key: `staff_child_${shiftIdx}_${sIdx}_${cIdx}`,
                        nguoi_thuc_hien: ''
                    }))
                };
            });
            
            result.push({
                key: `shift_staff_group_${shiftIdx}`,
                nguoi_thuc_hien: `--- ${shift.toUpperCase()} (${totalItems} ca) ---`,
                _isShiftHeader: true,
                children: shiftChildren
            });
            shiftIdx++;
        }
        
        return result;
    }, [scheduledData]);

    const handleConfigStatus = useCallback((count: number) => {
        setUnconfiguredCount(count);
    }, []);
    const [outputMapping, setOutputMapping] = useState<{
        [key: string]: string | undefined;
        out_ma_ba?: string;
        out_ten_bn?: string;
        out_thoi_gian_chi_dinh?: string;
        out_ten_dich_vu?: string;
        out_nguoi_thuc_hien?: string;
        out_ma_nv?: string;
        out_cchn?: string;
        out_ma_may?: string;
        out_ten_may?: string;
        out_bat_dau?: string;
        out_ket_thuc?: string;
    }>({});
    const [columnMapping, setColumnMapping] = useState<{
        ma_ba: string;
        ten_bn: string;
        ma_dich_vu: string;
        ten_dich_vu: string;
        thoi_gian_chi_dinh: string;
        ngay_du_kien?: string;
        ten_khoa?: string;
        ma_khoa?: string;
        phong_thuc_hien?: string;
    }>({
        ma_ba: '',
        ten_bn: '',
        ma_dich_vu: '',
        ten_dich_vu: '',
        thoi_gian_chi_dinh: '',
        ngay_du_kien: ''
    });

    const [externalLink, setExternalLink] = useState('');
    const [activeExternalLink, setActiveExternalLink] = useState('');

    const handleAccessLink = () => {
        setActiveExternalLink(externalLink);
        localStorage.setItem('clinical_schedule_external_link', externalLink);
    };

    const groupedByPatientData = React.useMemo(() => {
        if (!scheduledData.length) return [];
        
        const getShift = (timeStr: string) => {
            if (!timeStr) return 'Không xác định';
            const hour = parseInt(timeStr.split(':')[0]);
            return hour < 12 ? 'Buổi Sáng' : 'Buổi Chiều';
        };

        const shiftGroups: Record<string, Record<string, any[]>> = {
            'Buổi Sáng': {},
            'Buổi Chiều': {}
        };
        
        scheduledData.forEach(item => {
            const shift = getShift(item.bat_dau);
            if (!shiftGroups[shift]) shiftGroups[shift] = {};
            
            const patientKey = `${item.ma_ba} - ${item.ten_bn}`;
            if (!shiftGroups[shift][patientKey]) shiftGroups[shift][patientKey] = [];
            shiftGroups[shift][patientKey].push(item);
        });

        const result: any[] = [];
        let shiftIdx = 0;
        for (const shift of ['Buổi Sáng', 'Buổi Chiều']) {
            const patients = shiftGroups[shift];
            const patientKeys = Object.keys(patients).sort();
            
            if (patientKeys.length === 0) continue;
            
            let totalItems = 0;
            const shiftChildren = patientKeys.map((patient, pIdx) => {
                const items = patients[patient];
                totalItems += items.length;
                return {
                    key: `patient_group_${shiftIdx}_${pIdx}`,
                    ten_bn: `${patient} (${items.length} dịch vụ)`,
                    nguoi_thuc_hien: '',
                    ma_ba: '',
                    ten_dich_vu: '',
                    bat_dau: '',
                    ket_thuc: '',
                    thoi_gian_chi_dinh: '',
                    children: items.map((child, cIdx) => ({
                        ...child,
                        key: `patient_child_${shiftIdx}_${pIdx}_${cIdx}`,
                        ten_bn: '',
                        ma_ba: ''
                    }))
                };
            });
            
            result.push({
                key: `shift_group_${shiftIdx}`,
                ten_bn: `--- ${shift.toUpperCase()} (${totalItems} dịch vụ) ---`,
                _isShiftHeader: true,
                children: shiftChildren
            });
            shiftIdx++;
        }
        
        return result;
    }, [scheduledData]);

    const groupedByServiceData = React.useMemo(() => {
        if (!scheduledData.length) return [];
        
        const getShift = (timeStr: string) => {
            if (!timeStr) return 'Không xác định';
            const hour = parseInt(timeStr.split(':')[0]);
            return hour < 12 ? 'Buổi Sáng' : 'Buổi Chiều';
        };

        const shiftGroups: Record<string, Record<string, any[]>> = {
            'Buổi Sáng': {},
            'Buổi Chiều': {}
        };
        
        scheduledData.forEach(item => {
            const shift = getShift(item.bat_dau);
            if (!shiftGroups[shift]) shiftGroups[shift] = {};
            
            const serviceKey = item.ten_dich_vu || item.TENDICHVU || 'Dịch vụ khác';
            if (!shiftGroups[shift][serviceKey]) shiftGroups[shift][serviceKey] = [];
            shiftGroups[shift][serviceKey].push(item);
        });

        const result: any[] = [];
        let shiftIdx = 0;
        for (const shift of ['Buổi Sáng', 'Buổi Chiều']) {
            const services = shiftGroups[shift];
            const serviceKeys = Object.keys(services).sort();
            
            if (serviceKeys.length === 0) continue;
            
            let totalItems = 0;
            const shiftChildren = serviceKeys.map((service, sIdx) => {
                const items = services[service];
                totalItems += items.length;
                return {
                    key: `service_group_${shiftIdx}_${sIdx}`,
                    ten_dich_vu: `${service} (${items.length} ca)`,
                    ten_bn: '',
                    nguoi_thuc_hien: '',
                    ma_ba: '',
                    bat_dau: '',
                    ket_thuc: '',
                    thoi_gian_chi_dinh: '',
                    children: items.map((child, cIdx) => ({
                        ...child,
                        key: `service_child_${shiftIdx}_${sIdx}_${cIdx}`,
                        ten_dich_vu: ''
                    }))
                };
            });
            
            result.push({
                key: `shift_service_group_${shiftIdx}`,
                ten_dich_vu: `--- ${shift.toUpperCase()} (${totalItems} ca) ---`,
                _isShiftHeader: true,
                children: shiftChildren
            });
            shiftIdx++;
        }
        
        return result;
    }, [scheduledData]);


    const reportData = React.useMemo(() => {
        if (!scheduledData.length) return { dataSource: [], columns: [] };
        
        const serviceNames = Array.from(new Set(scheduledData.map(item => item.ten_dich_vu))).sort();
        
        const groups: Record<string, any> = {};
        scheduledData.forEach(item => {
            const patientKey = item.ma_ba; 
            if (!groups[patientKey]) {
                groups[patientKey] = {
                    key: patientKey,
                    ma_ba: item.ma_ba,
                    ten_bn: item.ten_bn,
                };
            }
            if (!groups[patientKey][item.ten_dich_vu]) {
                groups[patientKey][item.ten_dich_vu] = 0;
            }
            groups[patientKey][item.ten_dich_vu]++;
        });

        let index = 1;
        const dataSource = Object.values(groups).map((row: any) => {
            const newRow: any = { ...row, stt: index++ };
            serviceNames.forEach(srv => {
                if (newRow[srv]) {
                    newRow[srv] = "X";
                } else {
                    newRow[srv] = "";
                }
            });
            return newRow;
        });

        const columns = [
            { title: 'stt', dataIndex: 'stt', key: 'stt', width: 60, align: 'center' as const },
            { title: outputMapping.out_ten_bn || columnMapping.ten_bn || 'họ và tên BN', dataIndex: 'ten_bn', key: 'ten_bn', width: 200 },
            {
                title: 'Dịch vụ kỹ thuật',
                children: serviceNames.map(srv => ({
                    title: srv,
                    dataIndex: srv,
                    key: srv,
                    align: 'center' as const,
                    width: 150
                }))
            }
        ];

        return { dataSource, columns };
    }, [scheduledData, columnMapping]);

    useEffect(() => {
        let isMounted = true;
        const savedContext = safeGetStorage<LastScheduleContext>(LAST_CONTEXT_KEY);
        if (savedContext?.selectedDate && /^\d{4}-\d{2}-\d{2}$/.test(savedContext.selectedDate) && dayjs(savedContext.selectedDate).isValid()) {
            setSelectedDate(savedContext.selectedDate);
        }
        if (savedContext?.selectedDept) {
            setSelectedDept(savedContext.selectedDept);
        }
        setHasRestoredContext(true);

        const savedMapping = localStorage.getItem('clinical_schedule_column_mapping');
        if (savedMapping) {
            try {
                setColumnMapping(JSON.parse(savedMapping));
            } catch (e) {}
        }
        
        const savedLink = localStorage.getItem('clinical_schedule_external_link');
        if (savedLink) {
            setExternalLink(savedLink);
            setActiveExternalLink(savedLink);
        }
        
        // Fetch config to get deptHours & deptPriorities
        fetch('/api/clinical-scheduling/config')
            .then(parseJsonResponse)
            .then(data => {
                if (isMounted && data.success) {
                    if (data.deptHours) setDeptHours(data.deptHours);
                    if (data.deptPriorities) {
                        setDeptPriorities(prev => {
                            const merged = { ...data.deptPriorities };
                            Object.keys(prev).forEach(deptCode => {
                                const prefs = safeGetStorage<DeptSchedulePreferences>(getDeptPrefsKey(deptCode));
                                if (Array.isArray(prefs?.deptPriorityDraft) && prefs.deptPriorityDraft.length > 0) {
                                    merged[deptCode] = normalizePriorityConfig(prefs.deptPriorityDraft);
                                }
                            });
                            return merged;
                        });
                    }
                }
            })
            .catch(console.error);

        // Fetch templates for auto-recognition
        fetchTemplatesAndMapping();

        return () => {
            isMounted = false;
        };
    }, []);

    const fetchTemplatesAndMapping = () => {
        fetch('/api/clinical-scheduling/excel-templates')
            .then(parseJsonResponse)
            .then(data => {
                if (data.success) {
                    setTemplates(data.data);
                    if (selectedTemplateId) {
                        const matched = data.data.find((t: any) => t.id === selectedTemplateId);
                        if (matched) {
                            const outMap: any = {};
                            matched.mappings.forEach((m: any) => {
                                if (m.system_field.startsWith('out_') || m.system_field.startsWith('enable_')) {
                                    outMap[m.system_field] = m.excel_column;
                                }
                            });
                            setOutputMapping(prev => ({ ...prev, ...outMap }));
                        }
                    }
                }
            })
            .catch(console.error);
    };

    const fetchAttendanceStatus = useCallback(() => {
        if (selectedDate && selectedDept) {
            fetch(`/api/clinical-scheduling/attendance?date=${selectedDate}&maKhoa=${selectedDept}`)
                .then(parseJsonResponse)
                .then(data => {
                    if (data.success && data.staffList) {
                        setStaffList(data.staffList);
                        setRequireAttendanceConfig(!!data.requireAttendance);
                        setHasConfirmedAttendance(!!data.hasConfirmedAttendance);
                        setAttendanceStats({
                            working: data.workingStaffCount !== undefined ? data.workingStaffCount : data.staffList.filter((s: any) => s.is_thuc_hien_dvkt !== false).length,
                            off: data.offStaffCount !== undefined ? data.offStaffCount : data.staffList.filter((s: any) => s.is_thuc_hien_dvkt === false).length
                        });
                    }
                })
                .catch(console.error);
        }
    }, [selectedDate, selectedDept]);

    useEffect(() => {
        let isMounted = true;
        if (selectedDate && selectedDept) {
            fetchAttendanceStatus();

            // Fetch saved schedules
            setLoadingSaved(true);
            fetch(`/api/clinical-scheduling/get-schedule?date=${selectedDate}&maKhoa=${selectedDept}`)
                .then(parseJsonResponse)
                .then(data => {
                    if (isMounted && data.success) setSavedSchedules(data.schedules || []);
                })
                .catch(console.error)
                .finally(() => {
                    if (isMounted) setLoadingSaved(false);
                });
        }
        return () => {
            isMounted = false;
        };
    }, [selectedDate, selectedDept, fetchAttendanceStatus]);

    useEffect(() => {
        let isMounted = true;
        if (user === undefined) return;
        
        // Fetch departments for the dropdown
        fetch('/api/clinical-scheduling/attendance?date=' + selectedDate)
            .then(parseJsonResponse)
            .then(data => {
                if (isMounted && data.success && data.departments) {
                    let depts = data.departments;
                    if (user?.role !== 'ADMIN' && user?.ma_khoa) {
                        depts = depts.filter((d: any) => d.ma_khoa === user.ma_khoa);
                    }
                    setDepartments(depts);
                    
                    // Tự động chọn khoa nếu chỉ có 1 khoa (hoặc user ko phải admin)
                    if (depts.length === 1 && (!selectedDept || !depts.some((d: any) => d.ma_khoa === selectedDept))) {
                        setSelectedDept(depts[0].ma_khoa);
                    }
                }
            })
            .catch(err => console.error(err));

        return () => {
            isMounted = false;
        };
    }, [selectedDate, user, selectedDept]);

    const handleFileUpload = (file: File) => {
        const reader = new FileReader();
        reader.onload = (e) => {
            try {
                const data = new Uint8Array(e.target?.result as ArrayBuffer);
                const workbook = XLSX.read(data, { type: 'array' });
                const firstSheetName = workbook.SheetNames[0];
                const worksheet = workbook.Sheets[firstSheetName];
                const json = XLSX.utils.sheet_to_json(worksheet, { defval: "" });
                
                if (json.length === 0) {
                    return message.error('File Excel không có dữ liệu.');
                }

                // Lấy danh sách cột từ dòng đầu tiên
                const headers = Object.keys(json[0] as object);
                setExcelHeaders(headers);
                setRawExcelData(json);

                // Tự động nhận diện Template
                let matchedTemplate = null;
                
                if (selectedTemplateId) {
                    matchedTemplate = templates.find(t => t.id === selectedTemplateId);
                } else {
                    for (const tmpl of templates) {
                        let isMatch = true;
                        const tmplMappings = tmpl.mappings || [];
                        if (tmplMappings.length === 0) continue;
                        
                        const headerLower = headers.map(h => h.toLowerCase().trim());
                        
                        for (const m of tmplMappings) {
                            if (m.excel_column && !headerLower.includes(m.excel_column.toLowerCase().trim())) {
                                isMatch = false;
                                break;
                            }
                        }
                        if (isMatch) {
                            matchedTemplate = tmpl;
                            break;
                        }
                    }
                }

                if (matchedTemplate) {
                    const autoMap: any = { ...columnMapping };
                    const outMap: any = {};
                    matchedTemplate.mappings.forEach((m: any) => {
                        if (m.system_field.startsWith('out_') || m.system_field.startsWith('enable_')) {
                            outMap[m.system_field] = m.excel_column;
                        } else {
                            // Nếu user chọn cứng Template, cứ nhét tên cột vào.
                            // Nếu tự nhận diện thì tìm chính xác chữ hoa chữ thường.
                            const originalHeader = headers.find(h => h.toLowerCase().trim() === m.excel_column.toLowerCase().trim());
                            autoMap[m.system_field] = originalHeader || m.excel_column;
                        }
                    });
                    
                    setColumnMapping(autoMap);
                    setOutputMapping(outMap);
                    
                    const primaryDateSetting = matchedTemplate.mappings?.find((m: any) => m.system_field === 'primary_date_field')?.excel_column;
                    const customDateSetting = matchedTemplate.mappings?.find((m: any) => m.system_field === 'custom_date_col')?.excel_column;
                    let chosenDateCol = '';
                    if (primaryDateSetting === 'thoi_gian_chi_dinh') {
                        chosenDateCol = autoMap.thoi_gian_chi_dinh;
                    } else if (primaryDateSetting === 'custom' && customDateSetting) {
                        chosenDateCol = customDateSetting;
                    } else if (primaryDateSetting === 'ngay_du_kien') {
                        chosenDateCol = autoMap.ngay_du_kien;
                    }
                    if (!chosenDateCol) {
                        chosenDateCol = customDateSetting || autoMap.ngay_du_kien || autoMap.thoi_gian_chi_dinh || '';
                    }
                    if (chosenDateCol) {
                        setDateSourceColumn(chosenDateCol);
                    }

                    if (processMappedData(autoMap, json)) {
                        message.success(selectedTemplateId ? `Đã áp dụng mẫu: ${matchedTemplate.name}` : `Đã tự động nhận diện mẫu: ${matchedTemplate.name}`);
                    }
                    return;
                }

                // Thử đoán mapping tự động (Fallback)
                const autoMap = { ...columnMapping };
                headers.forEach(h => {
                    const upper = h.toUpperCase();
                    if (upper.includes('MÃ HS') || upper.includes('MÃ HỒ SƠ') || upper.includes('MAHOSO')) autoMap.ma_ba = h;
                    if (upper.includes('TÊN BN') || upper.includes('TÊN BỆNH NHÂN') || upper.includes('TENBENHNHAN')) autoMap.ten_bn = h;
                    if (upper.includes('THỜI GIAN') || upper.includes('NGÀY Y LỆNH') || upper.includes('THOIGIAN') || upper.includes('NGAYCHIDINH')) autoMap.thoi_gian_chi_dinh = h;
                    if (upper.includes('DỰ KIẾN') || upper.includes('DUKIEN') || upper.includes('NGAYDUKIEN')) autoMap.ngay_du_kien = h;
                    if (upper.includes('MÃ DỊCH VỤ') || upper.includes('MÃ DV') || upper === 'MADICHVU') autoMap.ma_dich_vu = h;
                    if (upper.includes('TÊN DỊCH VỤ') || upper.includes('TÊN DV') || upper === 'TENDICHVU') autoMap.ten_dich_vu = h;
                    if (upper.includes('TÊN KHOA') || upper === 'TENKHOA') autoMap.ten_khoa = h;
                    if (upper.includes('MÃ KHOA') || upper === 'MAKHOA') autoMap.ma_khoa = h;
                    if (upper.includes('PHÒNG THỰC HIỆN') || upper === 'PHONGTHUCHIEN') autoMap.phong_thuc_hien = h;
                });
                
                const foundDateHeader = autoMap.ngay_du_kien || autoMap.thoi_gian_chi_dinh || '';
                if (foundDateHeader) {
                    setDateSourceColumn(foundDateHeader);
                }

                setColumnMapping(autoMap);
                setMappingModalVisible(true);
            } catch (error) {
                message.error('Lỗi khi đọc file Excel. Vui lòng kiểm tra định dạng.');
            }
        };
        reader.readAsArrayBuffer(file);
        return false;
    };

    const processMappedData = (mapping: any, rawData: any[]) => {
        if (!mapping.ma_dich_vu) {
            message.error('Bắt buộc phải chọn cột Mã Dịch Vụ!');
            return false;
        }

        if (!dateSourceColumn) {
            const defaultDateCol = mapping.ngay_du_kien || mapping.thoi_gian_chi_dinh || '';
            if (defaultDateCol) setDateSourceColumn(defaultDateCol);
        }

        localStorage.setItem('clinical_schedule_column_mapping', JSON.stringify(mapping));

        const mappedData = rawData.map(row => ({
            ma_ba: row[mapping.ma_ba] || '',
            ten_bn: row[mapping.ten_bn] || '',
            thoi_gian_chi_dinh: row[mapping.thoi_gian_chi_dinh] || '',
            ngay_du_kien: row[mapping.ngay_du_kien] || '',
            ma_dich_vu: row[mapping.ma_dich_vu] || '',
            ten_dich_vu: row[mapping.ten_dich_vu] || '',
            ten_khoa: row[mapping.ten_khoa] || '',
            ma_khoa: row[mapping.ma_khoa] || '',
            phong_thuc_hien: row[mapping.phong_thuc_hien] || '',
            ma_may: row[mapping.ma_may] || '',
            ten_may: row[mapping.ten_may] || '',
            _originalRow: row
        }));

        setUploadedData(mappedData);
        
        const services = Array.from(new Set(mappedData.map(d => d.ten_dich_vu).filter(Boolean)));
        const serviceCodes = Array.from(new Set(mappedData.map(d => d.ma_dich_vu).filter(Boolean)));
        setUniqueServices(services as string[]);
        setUniqueServiceCodes(serviceCodes as string[]);
        setSelectedServices(services as string[]);
        
        setMappingModalVisible(false);
        return true;
    };

    const handleConfirmMapping = () => {
        if (processMappedData(columnMapping, rawExcelData)) {
            message.success('Đã map dữ liệu thành công!');
        }
    };





    const currentDeptPriorityRules = React.useMemo(() => {
        if (!selectedDept) return DEFAULT_PRIORITY_RULES.map(r => ({ ...r }));
        return normalizePriorityConfig(deptPriorities[selectedDept]);
    }, [selectedDept, deptPriorities]);

    const renderPriorityBadge = (key: PriorityKey) => {
        if (!enableAdvancedPriority) return null;
        const idx = currentDeptPriorityRules.findIndex(r => r.key === key);
        const item = currentDeptPriorityRules[idx];
        if (!item || !item.enabled) {
            return <Tag color="default" style={{ marginLeft: 8 }}>Đang tắt theo cấu hình Khoa (Sẽ bỏ qua)</Tag>;
        }
        const rank = currentDeptPriorityRules.slice(0, idx + 1).filter(r => r.enabled).length;
        return <Tag color="blue" style={{ marginLeft: 8, fontWeight: 700 }}>Ưu tiên #{rank}</Tag>;
    };

    const handleSaveDeptPriorities = async () => {
        if (!selectedDept) return;
        setSavingPriority(true);
        try {
            const res = await fetch('/api/clinical-scheduling/config', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    singleDeptPriority: {
                        maKhoa: selectedDept,
                        priorities: currentDeptPriorityRules
                    }
                })
            });
            const data = await parseJsonResponse(res);
            if (data.success) {
                const existing = safeGetStorage<DeptSchedulePreferences>(getDeptPrefsKey(selectedDept));
                if (existing && existing.deptPriorityDraft) {
                    safeSetStorage(getDeptPrefsKey(selectedDept), { ...existing, deptPriorityDraft: null });
                }
                message.success('Đã lưu thứ tự ưu tiên cho Khoa này!');
            } else {
                message.error('Lỗi lưu cấu hình ưu tiên: ' + data.message);
            }
        } catch (err) {
            message.error(err instanceof Error ? err.message : 'Lỗi kết nối máy chủ khi lưu ưu tiên');
        } finally {
            setSavingPriority(false);
        }
    };

    const handleSaveSchedule = async (schedule: any) => {
        try {
            const res = await fetch('/api/clinical-scheduling/save-schedule', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ date: selectedDate, maKhoa: selectedDept, schedules: schedule })
            });
            const data = await parseJsonResponse(res);
            if (data.success) {
                message.success('Đã lưu lịch thành công vào hệ thống!');
                setSavedSchedules(schedule);
            } else {
                message.error('Lỗi khi lưu: ' + data.message);
            }
        } catch (e) {
            message.error(e instanceof Error ? e.message : 'Lỗi khi lưu lịch');
        }
    };

    const handleGenerateSchedule = async () => {
        if (!selectedDate || !selectedDept) {
            message.error("Vui lòng chọn ngày và Khoa/Phòng");
            return;
        }

        if (requireAttendanceConfig && !hasConfirmedAttendance) {
            message.error(`Khoa chưa hoàn thành điểm danh ngày ${dayjs(selectedDate).format('DD/MM/YYYY')}. Vui lòng chuyển sang tab "Người thực hiện" để xác nhận điểm danh trước khi chia lịch!`);
            setActiveMainTab('4');
            return;
        }

        const filteredData = currentDayData.filter(d => selectedServices.includes(d.ten_dich_vu));
        
        if (filteredData.length === 0) {
            message.warning("Không có dịch vụ nào để xếp lịch");
            return;
        }

        const patientShifts: Record<string, string> = {};
        morningPatients.forEach(ma_ba => { patientShifts[ma_ba] = 'MORNING'; });
        afternoonPatients.forEach(ma_ba => { patientShifts[ma_ba] = 'AFTERNOON'; });

        const serviceShifts: Record<string, string> = {};
        morningServices.forEach(s => { serviceShifts[s] = 'MORNING'; });
        afternoonServices.forEach(s => { serviceShifts[s] = 'AFTERNOON'; });

        const validConstraints = patientTimeConstraints.filter(c => c.ma_ba && c.endTime);

        const staffShifts: Record<string, string> = {};
        morningStaffs.forEach(staffId => { staffShifts[staffId] = 'MORNING'; });
        afternoonStaffs.forEach(staffId => { staffShifts[staffId] = 'AFTERNOON'; });

        setLoading(true);
        try {
            const res = await fetch('/api/clinical-scheduling/generate', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    date: selectedDate,
                    maKhoa: selectedDept,
                    services: filteredData,
                    patientShifts,
                    serviceShifts,
                    morningServices,
                    afternoonServices,
                    patientTimeConstraints: validConstraints,
                    staffShifts,
                    staffShiftMode,
                    savedSchedules: useSavedSchedule ? savedSchedules : [],
                    serviceStaffMappings: enableStaffMapping ? serviceStaffMappings : {},
                    serviceMappingMode: enableStaffMapping ? serviceMappingMode : 'FLEXIBLE',
                    isStrictServiceStaffMapping: enableStaffMapping ? (serviceMappingMode === 'STRICT') : false,
                    doctorTimeRanges: doctorTimeRanges.filter(r => r.staffId && r.startTime && r.endTime),
                    enableAdvancedPriority,
                    priorityConfig: enableAdvancedPriority ? currentDeptPriorityRules : undefined
                })
            });
            
            const data = await parseJsonResponse(res);
            if (data.success) {
                setScheduledData(data.scheduled);
                setFailedData(data.failed.map((item: any, i: number) => ({ ...item, key: `failed_${i}` })));
                setRunComparison(prev => ({
                    prev: prev.curr,
                    curr: {
                        modeLabel: enableAdvancedPriority ? 'Chế độ Mới (Ưu tiên Khoa & Truy vết)' : 'Chế độ Cũ (Đang chạy)',
                        algoLabel: 'Thuật toán 1',
                        successCount: data.scheduled.length,
                        failedCount: data.failed.length,
                        timestamp: dayjs().format('HH:mm:ss')
                    }
                }));
                message.success(`Đã xếp lịch thành công ${data.scheduled.length} dịch vụ!`);
            } else {
                message.error("Lỗi: " + data.message);
            }
        } catch (error) {
            console.error(error);
            message.error(error instanceof Error ? error.message : "Có lỗi xảy ra khi gọi API");
        } finally {
            setLoading(false);
        }
    };

    const handleGenerateScheduleOptimized = async () => {
        if (!selectedDate || !selectedDept) {
            message.error("Vui lòng chọn ngày và Khoa/Phòng");
            return;
        }

        if (requireAttendanceConfig && !hasConfirmedAttendance) {
            message.error(`Khoa chưa hoàn thành điểm danh ngày ${dayjs(selectedDate).format('DD/MM/YYYY')}. Vui lòng chuyển sang tab "Người thực hiện" để xác nhận điểm danh trước khi chia lịch!`);
            setActiveMainTab('4');
            return;
        }

        const filteredData = currentDayData.filter(d => selectedServices.includes(d.ten_dich_vu));
        
        if (filteredData.length === 0) {
            message.warning("Không có dịch vụ nào để xếp lịch");
            return;
        }

        const patientShifts: Record<string, string> = {};
        morningPatients.forEach(ma_ba => { patientShifts[ma_ba] = 'MORNING'; });
        afternoonPatients.forEach(ma_ba => { patientShifts[ma_ba] = 'AFTERNOON'; });

        const serviceShifts: Record<string, string> = {};
        morningServices.forEach(s => { serviceShifts[s] = 'MORNING'; });
        afternoonServices.forEach(s => { serviceShifts[s] = 'AFTERNOON'; });

        const validConstraints = patientTimeConstraints.filter(c => c.ma_ba && c.endTime);

        const staffShifts: Record<string, string> = {};
        morningStaffs.forEach(staffId => { staffShifts[staffId] = 'MORNING'; });
        afternoonStaffs.forEach(staffId => { staffShifts[staffId] = 'AFTERNOON'; });

        setGeneratingOptimized(true);
        try {
            const res = await fetch('/api/clinical-scheduling/generate-optimized', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    date: selectedDate,
                    maKhoa: selectedDept,
                    services: filteredData,
                    patientShifts,
                    serviceShifts,
                    morningServices,
                    afternoonServices,
                    patientTimeConstraints: validConstraints,
                    staffShifts,
                    staffShiftMode,
                    savedSchedules: useSavedSchedule ? savedSchedules : [],
                    serviceStaffMappings: enableStaffMapping ? serviceStaffMappings : {},
                    serviceMappingMode: enableStaffMapping ? serviceMappingMode : 'FLEXIBLE',
                    isStrictServiceStaffMapping: enableStaffMapping ? (serviceMappingMode === 'STRICT') : false,
                    doctorTimeRanges: doctorTimeRanges.filter(r => r.staffId && r.startTime && r.endTime),
                    heuristic,
                    enableAdvancedPriority,
                    priorityConfig: enableAdvancedPriority ? currentDeptPriorityRules : undefined
                })
            });
            
            const data = await parseJsonResponse(res);
            if (data.success) {
                setScheduledData(data.scheduled);
                setFailedData(data.failed.map((item: any, i: number) => ({ ...item, key: `failed_${i}` })));
                setRunComparison(prev => ({
                    prev: prev.curr,
                    curr: {
                        modeLabel: enableAdvancedPriority ? 'Chế độ Mới (Ưu tiên Khoa & Truy vết)' : 'Chế độ Cũ (Đang chạy)',
                        algoLabel: `Thuật toán 2 (${heuristic})`,
                        successCount: data.scheduled.length,
                        failedCount: data.failed.length,
                        timestamp: dayjs().format('HH:mm:ss')
                    }
                }));
                message.success(`Đã xếp lịch TỐI ƯU thành công ${data.scheduled.length} dịch vụ!`);
            } else {
                message.error("Lỗi: " + data.message);
            }
        } catch (error) {
            console.error(error);
            message.error(error instanceof Error ? error.message : "Có lỗi xảy ra khi gọi API");
        } finally {
            setGeneratingOptimized(false);
        }
    };

    const generatePDFBlob = async (elementId: string): Promise<Blob | null> => {
        const element = document.getElementById(elementId);
        if (!element) return null;
        try {
            const { toJpeg } = await import('html-to-image');
            const dataUrl = await toJpeg(element, { quality: 0.95, backgroundColor: '#ffffff' });
            const pdf = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });
            const pdfWidth = pdf.internal.pageSize.getWidth();
            const img = new Image();
            img.src = dataUrl;
            await new Promise((resolve) => { img.onload = resolve; });
            const pdfHeight = (img.height * pdfWidth) / img.width;
            pdf.addImage(dataUrl, 'JPEG', 0, 0, pdfWidth, pdfHeight);
            return pdf.output('blob');
        } catch (e) {
            console.error('Lỗi khi tạo PDF:', e);
            message.error('Lỗi render hình ảnh, vui lòng thử lại.');
            return null;
        }
    };

    const pageStyleForPrint = `
        @page { margin: 10mm; }
        body { padding: 0; font-size: 11px; background: #fff !important; color: #000 !important; }
        .ant-table { width: 100% !important; }
        table { width: 100% !important; border-collapse: collapse; table-layout: fixed !important; }
        .ant-table-wrapper .ant-table-cell, .ant-table th, .ant-table td { padding: 2px 4px !important; word-wrap: break-word; font-size: 11px !important; color: #000 !important; }
        .ant-table-thead > tr > th { font-weight: bold; background-color: #fafafa !important; color: #000 !important; text-align: center !important; }
        .ant-table-row-expand-icon { display: none !important; }
        .ant-table-wrapper, .ant-table-container, .ant-table-body, .ant-table-content, .ant-spin-nested-loading, .ant-spin-container { display: block !important; overflow: visible !important; height: auto !important; max-height: none !important; position: static !important; }
        .ant-table-tbody { display: table-row-group !important; }
        tr { display: table-row !important; page-break-inside: avoid; }
        .print-header { display: block !important; margin-bottom: 20px; text-align: center; }
        .print-truncate { display: -webkit-box !important; -webkit-line-clamp: 1 !important; -webkit-box-orient: vertical !important; overflow: hidden !important; white-space: normal !important; word-break: break-word !important; }
        * { -webkit-print-color-adjust: exact !important; print-color-adjust: exact !important; }
    `;

    const handlePrintPatient = useReactToPrint({
        contentRef: patientRef,
        documentTitle: 'Danh Sách Bệnh Nhân',
        pageStyle: pageStyleForPrint,
    });

    const handlePrintReport = useReactToPrint({
        contentRef: reportRef,
        documentTitle: 'Tổng Hợp Y Lệnh Thủ Thuật',
        pageStyle: pageStyleForPrint,
    });

    const handlePrint = (elementId: string) => {
        if (elementId === 'print-patient') {
            handlePrintPatient();
        } else if (elementId === 'print-report') {
            handlePrintReport();
        }
    };

    const handleExportPDF = async (elementId: string, title: string) => {
        const blob = await generatePDFBlob(elementId);
        if (blob) {
            const url = URL.createObjectURL(blob);
            const a = document.createElement('a');
            a.href = url;
            a.download = `${title}_${dayjs(selectedDate || new Date()).format('YYYYMMDD')}.pdf`;
            a.click();
            URL.revokeObjectURL(url);
        }
    };

    const handleSaveReport = async (elementId: string, title: string) => {
        if (!selectedDept) {
            return message.warning('Vui lòng chọn Khoa/Phòng');
        }
        setSavingReport(true);
        const blob = await generatePDFBlob(elementId);
        if (blob) {
            const formData = new FormData();
            formData.append('file', blob, `${title}.pdf`);
            formData.append('ten_bao_cao', `${title} - Ngày ${dayjs(selectedDate || new Date()).format('DD/MM/YYYY')}`);
            formData.append('loai_bao_cao', title);
            formData.append('ma_khoa', selectedDept);
            formData.append('nguoi_tao', (user as any)?.ho_ten || 'Unknown');

            try {
                const res = await fetch('/api/clinical-scheduling/save-report', {
                    method: 'POST',
                    body: formData
                });
                const data = await parseJsonResponse(res);
                if (data.success) {
                    message.success('Đã lưu báo cáo lên máy chủ');
                } else {
                    message.error('Lỗi: ' + data.message);
                }
            } catch (e) {
                message.error(e instanceof Error ? e.message : 'Lỗi kết nối máy chủ');
            }
        }
        setSavingReport(false);
    };

    const generateExcelWorkbook = (dataSource: any[], columns: any[], title: string) => {
        if (!dataSource || dataSource.length === 0) return null;
        
        const deptName = departments.find((d: any) => d.ma_khoa === selectedDept)?.ten_khoa || '';
        const dateStr = dayjs(selectedDate || new Date()).format('DD/MM/YYYY');
        const headerTitle = `CHIA THỜI GIAN THỰC HIỆN DVKT NGÀY ${dateStr} CỦA KHOA ${deptName}`.toUpperCase();

        const generateSheet = (data: any[], subTitle: string = '') => {
            const exportData: any[] = [];
            
            const processRow = (row: any) => {
                const newRow: any = {};
                columns.forEach((col: any) => {
                    if (col.children) {
                        col.children.forEach((c: any) => {
                            newRow[c.title] = row[c.dataIndex] || '';
                        });
                    } else {
                        let dataKey = col.dataIndex || col.key;
                        if (dataKey) {
                            let val = row[dataKey] !== undefined && row[dataKey] !== null ? row[dataKey] : '';
                            if (col.key === 'may_thuc_hien' && row.ten_may) {
                                val = `${row.ten_may} (${row.ma_may})`;
                            }
                            newRow[col.title] = val;
                        }
                    }
                });
                exportData.push(newRow);
                
                if (row.children && row.children.length > 0) {
                    row.children.forEach((child: any) => processRow(child));
                }
            };

            data.forEach(row => processRow(row));

            const ws = XLSX.utils.json_to_sheet(exportData, { origin: 'A4' } as any);
            ws['!pageSetup'] = { paperSize: 9, orientation: 'landscape', fitToWidth: 1, fitToHeight: 0 };
            
            const finalHeader = subTitle ? `${headerTitle} - ${subTitle}` : headerTitle;
            XLSX.utils.sheet_add_aoa(ws, [
                ['SỞ Y TẾ TỈNH LẠNG SƠN'],
                ['BỆNH VIỆN ĐA KHOA TỈNH LẠNG SƠN'],
                [finalHeader]
            ], { origin: 'A1' });

            if(!ws['!merges']) ws['!merges'] = [];
            ws['!merges'].push(
                { s: { r: 0, c: 0 }, e: { r: 0, c: 5 } },
                { s: { r: 1, c: 0 }, e: { r: 1, c: 5 } },
                { s: { r: 2, c: 0 }, e: { r: 2, c: 10 } }
            );

            const range = XLSX.utils.decode_range(ws['!ref'] || 'A1:A1');
            
            for (let R = 0; R <= 2; R++) {
                const cell = ws[XLSX.utils.encode_cell({ r: R, c: 0 })];
                if (cell) {
                    cell.s = { font: { bold: true, sz: R === 2 ? 14 : 11 }, alignment: { horizontal: 'center', vertical: 'center' } };
                }
            }

            for (let C = range.s.c; C <= range.e.c; C++) {
                const cell = ws[XLSX.utils.encode_cell({ r: 3, c: C })];
                if (cell && typeof cell === 'object') {
                    cell.s = { font: { bold: true }, alignment: { horizontal: 'center', vertical: 'center' } };
                }
            }
            
            ws['!pageSetup'] = { orientation: 'landscape', paperSize: 9 };
            
            if (exportData.length > 0) {
                const colWidths: Record<string, number> = {};
                Object.keys(exportData[0]).forEach(key => { colWidths[key] = key.length; });
                exportData.forEach(row => {
                    Object.keys(row).forEach(key => {
                        const val = row[key] ? String(row[key]) : '';
                        if (val.length > colWidths[key]) colWidths[key] = val.length;
                    });
                });
                const wscols = Object.keys(exportData[0]).map(key => ({
                    wch: Math.min(Math.max(colWidths[key] + 3, 10), 100)
                }));
                ws['!cols'] = wscols;
            }
            return ws;
        };

        const wb = XLSX.utils.book_new();
        
        // 1. Tạo sheet Tổng hợp
        const wsReport = generateSheet(dataSource);
        XLSX.utils.book_append_sheet(wb, wsReport, 'Tổng hợp');

        // 2. Tạo sheet cho từng nhân viên nếu là DanhSachBenhNhan
        if (title === 'DanhSachBenhNhan') {
            const uniqueStaffs = Array.from(new Set(scheduledData.map(item => item.nguoi_thuc_hien).filter(Boolean)));
            
            const filterByStaff = (dataToFilter: any[], staffName: string) => {
                return dataToFilter.map(group => {
                    if (!group.children) return group;
                    const filteredGroup = { ...group };
                    filteredGroup.children = group.children.map((patient: any) => {
                        if (!patient.children) return patient;
                        const filteredPatient = { ...patient };
                        filteredPatient.children = patient.children.filter((service: any) => service.nguoi_thuc_hien === staffName);
                        return filteredPatient;
                    }).filter((patient: any) => patient.children && patient.children.length > 0);
                    return filteredGroup;
                }).filter(group => group.children && group.children.length > 0);
            };

            uniqueStaffs.forEach(staff => {
                const staffData = filterByStaff(dataSource, staff as string);
                if (staffData.length > 0) {
                    const wsStaff = generateSheet(staffData, `BS. ${staff}`);
                    const safeSheetName = String(staff).replace(/[/\\?%*:|"<>]/g, '').substring(0, 31);
                    XLSX.utils.book_append_sheet(wb, wsStaff, safeSheetName);
                }
            });
        }

        const safeDeptName = deptName.replace(/[/\\?%*:|"<>]/g, '-');
        const dateFileStr = dayjs(selectedDate || new Date()).format('DD-MM-YYYY');
        let fileName = `${title}_${dayjs(selectedDate || new Date()).format('YYYYMMDD')}.xlsx`;
        if (title === 'DanhSachBenhNhan') {
            fileName = `Chia_thoi_gian_thuc_hien_dvkt_ngay_${dateFileStr}_cua_khoa_${safeDeptName}.xlsx`;
        } else if (title === 'DanhSachTheoBacSi') {
            fileName = `Danh_sach_chia_thoi_gian_theo_bac_si_${safeDeptName}_ngay_${dateFileStr}.xlsx`;
        }

        return { wb, fileName };
    };

    const handleExportExcelTab = (dataSource: any[], columns: any[], title: string) => {
        const result = generateExcelWorkbook(dataSource, columns, title);
        if (result) {
            XLSX.writeFile(result.wb, result.fileName);
        }
    };

    const generateExcelWorkbookFormat2 = (dataSource: any[], title: string) => {
        if (!dataSource || dataSource.length === 0) return null;
        
        const deptName = departments.find((d: any) => d.ma_khoa === selectedDept)?.ten_khoa || '';
        const dateStr = dayjs(selectedDate || new Date()).format('DD/MM/YYYY');
        const headerTitle = `CHIA THỜI GIAN THỰC HIỆN DVKT NGÀY ${dateStr} CỦA KHOA ${deptName}`.toUpperCase();
        const isPatientView = title === 'DanhSachBenhNhan';
        const isServiceView = title === 'DanhSachTheoDichVu';

        const generateSheetFormat2 = (data: any[], subTitle: string = '') => {
            const exportData: any[][] = [];
            
            let headerCol2 = 'Người thực hiện / Tên bệnh nhân';
            if (isPatientView) headerCol2 = 'Tên Bệnh nhân / Người thực hiện';
            if (isServiceView) headerCol2 = 'Người thực hiện - Tên bệnh nhân';
            
            exportData.push(['STT', headerCol2, 'Tên dịch vụ', 'Mã máy', 'Bắt đầu', 'Kết thúc']);

            const merges: any[] = [];
            let currentRow = 4;
            let stt = 1;

            data.forEach((buoi) => {
                let buoiText = '';
                if (isPatientView) buoiText = buoi.ten_bn;
                else if (isServiceView) buoiText = buoi.ten_dich_vu;
                else buoiText = buoi.nguoi_thuc_hien;

                if (buoiText) {
                    exportData.push([buoiText, '', '', '', '', '']);
                    merges.push({ s: { r: currentRow, c: 0 }, e: { r: currentRow, c: 5 } });
                    currentRow++;
                }

                if (buoi.children) {
                    buoi.children.forEach((group2: any) => {
                        let group2Text = '';
                        if (isPatientView) group2Text = group2.ten_bn;
                        else if (isServiceView) group2Text = group2.ten_dich_vu;
                        else group2Text = group2.nguoi_thuc_hien;
                        
                        exportData.push([stt.toString(), group2Text, '', '', '', '']);
                        merges.push({ s: { r: currentRow, c: 1 }, e: { r: currentRow, c: 5 } });
                        stt++;
                        currentRow++;

                        if (group2.children) {
                            group2.children.forEach((dichvu: any) => {
                                const may = dichvu.ten_may ? `${dichvu.ten_may} (${dichvu.ma_may})` : '';
                                
                                let colBText = '';
                                if (isPatientView) colBText = dichvu.nguoi_thuc_hien || '';
                                else if (isServiceView) colBText = (dichvu.nguoi_thuc_hien ? `${dichvu.nguoi_thuc_hien} - ` : '') + (dichvu.ten_bn || dichvu.TENBENHNHAN || '');
                                else colBText = dichvu.ten_bn || dichvu.TENBENHNHAN || '';

                                exportData.push([
                                    '', 
                                    colBText, 
                                    dichvu.ten_dich_vu || dichvu.TENDICHVU || dichvu._originalRow?.TENDICHVU || '', 
                                    may, 
                                    dichvu.bat_dau || dichvu._formatted_start || '', 
                                    dichvu.ket_thuc || dichvu._formatted_end || ''
                                ]);
                                currentRow++;
                            });
                        }
                    });
                }
            });

            exportData.unshift([], [], []);
            const ws = XLSX.utils.aoa_to_sheet(exportData);
            
            const finalHeader = subTitle ? `${headerTitle} - ${subTitle}` : headerTitle;
            XLSX.utils.sheet_add_aoa(ws, [
                ['SỞ Y TẾ TỈNH LẠNG SƠN'],
                ['BỆNH VIỆN ĐA KHOA TỈNH LẠNG SƠN'],
                [finalHeader]
            ], { origin: 'A1' });

            if(!ws['!merges']) ws['!merges'] = [];
            ws['!merges']!.push(
                { s: { r: 0, c: 0 }, e: { r: 0, c: 5 } },
                { s: { r: 1, c: 0 }, e: { r: 1, c: 5 } },
                { s: { r: 2, c: 0 }, e: { r: 2, c: 5 } }
            );
            
            merges.forEach(m => ws['!merges']!.push(m));

            for (let R = 0; R <= 2; R++) {
                const cell = ws[XLSX.utils.encode_cell({ r: R, c: 0 })];
                if (cell) {
                    cell.s = { font: { bold: true, sz: R === 2 ? 14 : 11 }, alignment: { horizontal: 'center', vertical: 'center' } };
                }
            }

            for (let C = 0; C <= 5; C++) {
                const cell = ws[XLSX.utils.encode_cell({ r: 3, c: C })];
                if (cell) {
                    cell.s = { font: { bold: true }, alignment: { horizontal: 'center', vertical: 'center' } };
                }
            }

            for (let R = 4; R < currentRow; R++) {
                const cellA = ws[XLSX.utils.encode_cell({ r: R, c: 0 })];
                const cellB = ws[XLSX.utils.encode_cell({ r: R, c: 1 })];
                if (cellA && cellA.v && String(cellA.v).includes('BUỔI')) {
                    cellA.s = { font: { bold: true } };
                }
                if (cellA && cellA.v && !isNaN(Number(cellA.v)) && cellB && cellB.v) {
                    cellA.s = { font: { bold: true }, alignment: { horizontal: 'center' } };
                    cellB.s = { font: { bold: true } };
                }
            }

            ws['!pageSetup'] = { orientation: 'landscape', paperSize: 9, fitToWidth: 1, fitToHeight: 0 };
            ws['!cols'] = [
                { wch: 5 }, { wch: 30 }, { wch: 40 }, { wch: 20 }, { wch: 10 }, { wch: 10 }
            ];
            
            return ws;
        };

        const wb = XLSX.utils.book_new();
        
        // 1. Tạo sheet Tổng hợp
        const wsReport = generateSheetFormat2(dataSource);
        XLSX.utils.book_append_sheet(wb, wsReport, 'Tổng hợp');

        // 2. Tạo sheet cho từng nhân viên
        if (title === 'DanhSachBenhNhan' || title === 'DanhSachTheoDichVu') {
            const uniqueStaffs = Array.from(new Set(scheduledData.map(item => item.nguoi_thuc_hien).filter(Boolean)));
            
            const filterByStaff = (dataToFilter: any[], staffName: string) => {
                return dataToFilter.map(group => {
                    if (!group.children) return group;
                    const filteredGroup = { ...group };
                    filteredGroup.children = group.children.map((patient: any) => {
                        if (!patient.children) return patient;
                        const filteredPatient = { ...patient };
                        filteredPatient.children = patient.children.filter((service: any) => service.nguoi_thuc_hien === staffName);
                        return filteredPatient;
                    }).filter((patient: any) => patient.children && patient.children.length > 0);
                    return filteredGroup;
                }).filter(group => group.children && group.children.length > 0);
            };

            uniqueStaffs.forEach(staff => {
                const staffData = filterByStaff(dataSource, staff as string);
                if (staffData.length > 0) {
                    const wsStaff = generateSheetFormat2(staffData, `BS. ${staff}`);
                    const safeSheetName = String(staff).replace(/[/\\?%*:|"<>]/g, '').substring(0, 31);
                    XLSX.utils.book_append_sheet(wb, wsStaff, safeSheetName);
                }
            });
        }

        const safeDeptName = deptName.replace(/[/\\?%*:|"<>]/g, '-');
        const dateFileStr = dayjs(selectedDate || new Date()).format('DD-MM-YYYY');
        let fileName = `${title}_Mau2_${dayjs(selectedDate || new Date()).format('YYYYMMDD')}.xlsx`;
        if (title === 'DanhSachBenhNhan') {
            fileName = `Chia_thoi_gian_thuc_hien_dvkt_Mau2_ngay_${dateFileStr}_cua_khoa_${safeDeptName}.xlsx`;
        } else if (title === 'DanhSachTheoBacSi') {
            fileName = `Danh_sach_chia_thoi_gian_theo_bac_si_Mau2_${safeDeptName}_ngay_${dateFileStr}.xlsx`;
        } else if (title === 'DanhSachTheoDichVu') {
            fileName = `Danh_sach_chia_thoi_gian_theo_dich_vu_Mau2_${safeDeptName}_ngay_${dateFileStr}.xlsx`;
        }

        return { wb, fileName };
    };

    const handleExportExcelTabFormat2 = (dataSource: any[], title: string) => {
        const result = generateExcelWorkbookFormat2(dataSource, title);
        if (result) {
            XLSX.writeFile(result.wb, result.fileName);
        }
    };

    const handleSaveExcelToServer = async (dataSource: any[], columns: any[], title: string) => {
        if (!selectedDept) {
            return message.warning('Vui lòng chọn Khoa/Phòng');
        }
        setSavingReport(true);
        try {
            const result = generateExcelWorkbook(dataSource, columns, title);
            if (!result) {
                setSavingReport(false);
                return;
            }
            
            const excelBuffer = XLSX.write(result.wb, { bookType: 'xlsx', type: 'array' });
            const blob = new Blob([excelBuffer], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
            
            const formData = new FormData();
            formData.append('file', blob, result.fileName);
            formData.append('ten_bao_cao', `${title} - Ngày ${dayjs(selectedDate || new Date()).format('DD/MM/YYYY')}`);
            formData.append('loai_bao_cao', title);
            formData.append('ma_khoa', selectedDept);
            formData.append('nguoi_tao', (user as any)?.ho_ten || 'Unknown');

            const res = await fetch('/api/clinical-scheduling/save-report', {
                method: 'POST',
                body: formData
            });
            const data = await parseJsonResponse(res);
            if (data.success) {
                message.success('Đã lưu file Excel lên máy chủ thành công!');
            } else {
                message.error('Lỗi: ' + data.message);
            }
        } catch (e) {
            message.error(e instanceof Error ? e.message : 'Lỗi kết nối máy chủ');
        }
        setSavingReport(false);
    };

    const handleExportExcel = () => {
        if (scheduledData.length === 0) return;
        const exportJson = scheduledData.map(item => {
            const row = { ...item._originalRow };
            
            // Hàm tiện ích xử lý các cột gốc (ẩn/đổi tên)
            const processOriginalColumn = (enableKey: string, newNameKey: string, originalColName: string | undefined) => {
                if (!originalColName || !row.hasOwnProperty(originalColName)) return;
                
                if (outputMapping[enableKey] === 'false') {
                    delete row[originalColName];
                } else if (outputMapping[newNameKey]) {
                    const newName = outputMapping[newNameKey];
                    if (newName !== originalColName) {
                        row[newName] = row[originalColName];
                        delete row[originalColName];
                    }
                }
            };

            processOriginalColumn('enable_out_ma_ba', 'out_ma_ba', columnMapping.ma_ba);
            processOriginalColumn('enable_out_ten_bn', 'out_ten_bn', columnMapping.ten_bn);
            processOriginalColumn('enable_out_thoi_gian_chi_dinh', 'out_thoi_gian_chi_dinh', columnMapping.thoi_gian_chi_dinh);
            processOriginalColumn('enable_out_ma_dich_vu', 'out_ma_dich_vu', columnMapping.ma_dich_vu);
            processOriginalColumn('enable_out_ten_dich_vu', 'out_ten_dich_vu', columnMapping.ten_dich_vu);

            if (outputMapping.enable_out_thoi_gian_chi_dinh !== 'false') {
                 const colName = outputMapping.out_thoi_gian_chi_dinh || columnMapping.thoi_gian_chi_dinh || 'Thời gian chỉ định';
                 row[colName] = item.thoi_gian_chi_dinh;
            }

            if (outputMapping.enable_out_nguoi_thuc_hien !== 'false') {
                row[outputMapping.out_nguoi_thuc_hien || 'Người thực hiện (Bác sĩ/Điều dưỡng)'] = item.nguoi_thuc_hien;
            }
            if (outputMapping.out_ma_nv) {
                row[outputMapping.out_ma_nv] = item.ma_nv;
            }
            if (outputMapping.out_cchn) {
                row[outputMapping.out_cchn] = item.cchn;
            }
            if (outputMapping.enable_out_ten_may !== 'false' || outputMapping.enable_out_ma_may !== 'false') {
                row[outputMapping.out_ten_may || outputMapping.out_ma_may || 'Máy thực hiện'] = item.ten_may ? `${item.ten_may} (${item.ma_may})` : '';
            }

            if (outputMapping.enable_out_bat_dau !== 'false') {
                row[outputMapping.out_bat_dau || 'Bắt đầu'] = item.bat_dau;
            }
            
            if (outputMapping.enable_out_ket_thuc !== 'false') {
                row[outputMapping.out_ket_thuc || 'Kết thúc'] = item.ket_thuc;
            }

            row['Ngày Y lệnh'] = item.ngay_yl || item.thoi_gian_chi_dinh || item._originalRow?.NGAY_YL || item._originalRow?.NGAY_YLENH || '';
            row['Căn cứ xếp lịch'] = item.ly_do_chia || '';

            return row;
        });
        const ws = XLSX.utils.json_to_sheet(exportJson);
        ws['!pageSetup'] = { paperSize: 9, orientation: 'landscape', fitToWidth: 1, fitToHeight: 0 };
        
        if (exportJson.length > 0) {
            // Tự động tính toán độ rộng cột
            const colWidths: Record<string, number> = {};
            Object.keys(exportJson[0]).forEach(key => { colWidths[key] = key.length; });
            exportJson.forEach(row => {
                Object.keys(row).forEach(key => {
                    const val = row[key] ? String(row[key]) : '';
                    if (val.length > colWidths[key]) colWidths[key] = val.length;
                });
            });
            const wscols = Object.keys(exportJson[0]).map(key => ({
                wch: Math.min(Math.max(colWidths[key] + 3, 10), 60) // Giới hạn width max 60 để không bị quá dài
            }));
            ws['!cols'] = wscols;
            
            // Thiết lập Wrap Text và căn giữa cho tất cả các ô
            const range = XLSX.utils.decode_range(ws['!ref'] || 'A1:A1');
            for (let R = range.s.r; R <= range.e.r; R++) {
                for (let C = range.s.c; C <= range.e.c; C++) {
                    const cell = ws[XLSX.utils.encode_cell({ r: R, c: C })];
                    if (cell && typeof cell === 'object') {
                        // Giữ nguyên style in đậm cho dòng header (R=0)
                        if (R === 0) {
                            cell.s = { font: { bold: true }, alignment: { wrapText: true, vertical: 'center', horizontal: 'center' } };
                        } else {
                            cell.s = { alignment: { wrapText: true, vertical: 'center' } };
                        }
                    }
                }
            }
        }
        
        const wb = XLSX.utils.book_new();
        XLSX.utils.book_append_sheet(wb, ws, 'KetQuaXepLich');
        XLSX.writeFile(wb, `KetQuaXepLich_${dayjs(selectedDate || new Date()).format('YYYYMMDD')}.xlsx`);
    };

    const handleExportFailedOriginal = () => {
        try {
            if (!failedData || failedData.length === 0) {
                return message.warning('Không có dữ liệu lỗi để xuất.');
            }
            const exportJson = failedData.map(item => ({
                ...(item._originalRow || {}),
                'Ngày Y lệnh': item.ngay_yl || item.thoi_gian_chi_dinh || item._originalRow?.NGAY_YL || item._originalRow?.NGAY_YLENH || '',
                'Ưu tiên / Ràng buộc chặn': item.failedPriority || '',
                'Lý do lỗi / Căn cứ không chia': item.error || ''
            }));
            
            let headers = [...(excelHeaders || [])];
            if (headers.length === 0 && exportJson.length > 0) {
                headers = Object.keys(exportJson[0]).filter(k => k !== 'Lý do lỗi / Căn cứ không chia' && k !== 'Ngày Y lệnh' && k !== 'Ưu tiên / Ràng buộc chặn');
            }
            
            const sheetHeaders = [...headers, 'Ngày Y lệnh', 'Ưu tiên / Ràng buộc chặn', 'Lý do lỗi / Căn cứ không chia'];
            const ws = XLSX.utils.json_to_sheet(exportJson, { header: sheetHeaders });
            ws['!pageSetup'] = { paperSize: 9, orientation: 'landscape', fitToWidth: 1, fitToHeight: 0 };
            const wb = XLSX.utils.book_new();
            XLSX.utils.book_append_sheet(wb, ws, 'DichVuLoi');
            
            const fileName = `DanhSachLoi_FileGoc_${dayjs(selectedDate || new Date()).format('YYYYMMDD')}.xlsx`;
            
            const wbout = XLSX.write(wb, { bookType: 'xlsx', type: 'array' });
            const blob = new Blob([wbout], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
            const url = URL.createObjectURL(blob);
            const a = document.createElement('a');
            a.href = url;
            a.download = fileName;
            document.body.appendChild(a);
            a.click();
            setTimeout(() => {
                document.body.removeChild(a);
                URL.revokeObjectURL(url);
            }, 100);
            
            message.success(`Đã tải xuống file: ${fileName}`);
        } catch (error: any) {
            console.error("Lỗi khi xuất file Excel gốc:", error);
            message.error(`Lỗi khi xuất file: ${error.message}`);
        }
    };

    const isColumnEnabled = (key: string) => {
        if (key === 'may_thuc_hien') {
            return outputMapping['enable_out_ma_may'] !== 'false' || outputMapping['enable_out_ten_may'] !== 'false';
        }
        return outputMapping[`enable_out_${key}`] !== 'false';
    };

    const renderLyDoChia = (t: string) => {
        if (!t) return null;
        let color = 'default';
        let icon = '📋';
        if (t.includes('Chỉ định đích danh')) {
            color = 'blue';
            icon = '🎯';
        } else if (t.includes('San sẻ ca')) {
            color = 'orange';
            icon = '🤝';
        } else if (t.includes('Tự động')) {
            color = 'green';
            icon = '⚡';
        } else if (t.includes('đã lưu') || t.includes('Kế thừa')) {
            color = 'purple';
            icon = '💾';
        }
        return (
            <div style={{ fontSize: '0.85em', lineHeight: 1.4 }} title={t}>
                <Tag color={color} style={{ marginRight: 4, marginBottom: 2 }}>{icon}</Tag>
                <span>{t}</span>
            </div>
        );
    };

    const resultColumns = [
        { title: outputMapping.out_nguoi_thuc_hien || 'Người thực hiện', dataIndex: 'nguoi_thuc_hien', key: 'nguoi_thuc_hien', width: '12%', render: (t: string, r: any) => t ? <div className="print-truncate"><strong style={{color: r._isShiftHeader ? '#d9363e' : (r.children ? '#237804' : '#16a34a')}}>{t}</strong></div> : null },
        { title: outputMapping.out_ma_ba || columnMapping.ma_ba || 'Mã BA', dataIndex: 'ma_ba', key: 'ma_ba', width: '7%' },
        { title: outputMapping.out_ten_bn || columnMapping.ten_bn || 'Tên Bệnh nhân', dataIndex: 'ten_bn', key: 'ten_bn', width: '14%' },
        { title: 'Ngày Y lệnh', dataIndex: 'ngay_yl', key: 'ngay_yl', width: '9%', render: (t: string, r: any) => {
            const val = t || r.thoi_gian_chi_dinh || r._originalRow?.NGAY_YL || r._originalRow?.NGAY_YLENH || '';
            return val ? <span style={{ whiteSpace: 'nowrap', fontSize: '0.85em', color: '#595959' }}>{val}</span> : null;
        } },
        { title: outputMapping.out_thoi_gian_chi_dinh || columnMapping.thoi_gian_chi_dinh || 'TG Chỉ định', dataIndex: 'thoi_gian_chi_dinh', key: 'thoi_gian_chi_dinh', width: '8%', render: (t: string) => <span style={{ whiteSpace: 'nowrap', fontSize: '0.85em' }}>{t}</span> },
        { title: outputMapping.out_ma_dich_vu || columnMapping.ma_dich_vu || 'Mã Dịch vụ', dataIndex: 'ma_dich_vu', key: 'ma_dich_vu', width: '8%' },
        { title: outputMapping.out_ten_dich_vu || columnMapping.ten_dich_vu || 'Tên Dịch vụ', dataIndex: 'ten_dich_vu', key: 'ten_dich_vu', width: '16%', render: (t: string) => t ? <div className="print-truncate">{t}</div> : null },
        { title: outputMapping.out_ten_may || outputMapping.out_ma_may || 'Máy', key: 'may_thuc_hien', width: '7%', render: (_: any, r: any) => r.ten_may ? <div className="print-truncate"><span>{r.ten_may} <span className="text-gray-500">({r.ma_may})</span></span></div> : null },
        { title: outputMapping.out_bat_dau || 'Bắt đầu', dataIndex: 'bat_dau', key: 'bat_dau', width: '4%', render: (t: string) => t ? <Tag color="blue">{t}</Tag> : null },
        { title: outputMapping.out_ket_thuc || 'Kết thúc', dataIndex: 'ket_thuc', key: 'ket_thuc', width: '4%', render: (t: string) => t ? <Tag color="cyan">{t}</Tag> : null },
        { title: 'Căn cứ xếp lịch', dataIndex: 'ly_do_chia', key: 'ly_do_chia', width: '11%', render: (t: string) => renderLyDoChia(t) },
    ].filter(col => isColumnEnabled(col.key as string));

    const serviceColumns = [
        { title: outputMapping.out_ten_dich_vu || columnMapping.ten_dich_vu || 'Tên Dịch vụ', dataIndex: 'ten_dich_vu', key: 'ten_dich_vu', width: '18%', render: (t: string, r: any) => t ? <strong style={{color: r._isShiftHeader ? '#d9363e' : (r.children ? '#fa8c16' : '#000')}}>{t}</strong> : null },
        { title: outputMapping.out_nguoi_thuc_hien || 'Người thực hiện', dataIndex: 'nguoi_thuc_hien', key: 'nguoi_thuc_hien', width: '12%', render: (t: string) => t ? <div className="print-truncate"><strong style={{color: '#16a34a'}}>{t}</strong></div> : null },
        { title: outputMapping.out_ten_bn || columnMapping.ten_bn || 'Tên Bệnh nhân', dataIndex: 'ten_bn', key: 'ten_bn', width: '14%', render: (t: string, r: any) => t || r._originalRow?.TENBENHNHAN || '' },
        { title: 'Ngày Y lệnh', dataIndex: 'ngay_yl', key: 'ngay_yl', width: '9%', render: (t: string, r: any) => {
            const val = t || r.thoi_gian_chi_dinh || r._originalRow?.NGAY_YL || r._originalRow?.NGAY_YLENH || '';
            return val ? <span style={{ whiteSpace: 'nowrap', fontSize: '0.85em', color: '#595959' }}>{val}</span> : null;
        } },
        { title: outputMapping.out_thoi_gian_chi_dinh || columnMapping.thoi_gian_chi_dinh || 'TG Chỉ định', dataIndex: 'thoi_gian_chi_dinh', key: 'thoi_gian_chi_dinh', width: '8%', render: (t: string) => <span style={{ whiteSpace: 'nowrap', fontSize: '0.85em' }}>{t}</span> },
        { title: outputMapping.out_ma_dich_vu || columnMapping.ma_dich_vu || 'Mã Dịch vụ', dataIndex: 'ma_dich_vu', key: 'ma_dich_vu', width: '8%' },
        { title: outputMapping.out_ten_may || outputMapping.out_ma_may || 'Máy', key: 'may_thuc_hien', width: '8%', render: (_: any, r: any) => r.ten_may ? <div className="print-truncate"><span>{r.ten_may} <span className="text-gray-500">({r.ma_may})</span></span></div> : null },
        { title: outputMapping.out_bat_dau || 'Bắt đầu', dataIndex: 'bat_dau', key: 'bat_dau', width: '5%', align: 'center' as const, render: (t: string) => t ? <Tag color="blue">{t}</Tag> : null },
        { title: outputMapping.out_ket_thuc || 'Kết thúc', dataIndex: 'ket_thuc', key: 'ket_thuc', width: '5%', align: 'center' as const, render: (t: string) => t ? <Tag color="cyan">{t}</Tag> : null },
        { title: 'Căn cứ xếp lịch', dataIndex: 'ly_do_chia', key: 'ly_do_chia', width: '13%', render: (t: string) => renderLyDoChia(t) },
    ].filter(col => isColumnEnabled(col.key as string));

    const patientColumns = [
        { title: outputMapping.out_ten_bn || columnMapping.ten_bn || 'Tên Bệnh nhân', dataIndex: 'ten_bn', key: 'ten_bn', width: '18%', render: (t: string, r: any) => t ? <strong style={{color: r._isShiftHeader ? '#d9363e' : (r.children ? '#0958d9' : '#000')}}>{t}</strong> : null },
        { title: outputMapping.out_nguoi_thuc_hien || 'Người thực hiện', dataIndex: 'nguoi_thuc_hien', key: 'nguoi_thuc_hien', width: '12%', render: (t: string) => t ? <div className="print-truncate"><strong style={{color: '#16a34a'}}>{t}</strong></div> : null },
        { title: 'Ngày Y lệnh', dataIndex: 'ngay_yl', key: 'ngay_yl', width: '9%', render: (t: string, r: any) => {
            const val = t || r.thoi_gian_chi_dinh || r._originalRow?.NGAY_YL || r._originalRow?.NGAY_YLENH || '';
            return val ? <span style={{ whiteSpace: 'nowrap', fontSize: '0.85em', color: '#595959' }}>{val}</span> : null;
        } },
        { title: outputMapping.out_thoi_gian_chi_dinh || columnMapping.thoi_gian_chi_dinh || 'TG Chỉ định', dataIndex: 'thoi_gian_chi_dinh', key: 'thoi_gian_chi_dinh', width: '8%', render: (t: string) => <span style={{ whiteSpace: 'nowrap', fontSize: '0.85em' }}>{t}</span> },
        { title: outputMapping.out_ma_dich_vu || columnMapping.ma_dich_vu || 'Mã Dịch vụ', dataIndex: 'ma_dich_vu', key: 'ma_dich_vu', width: '8%' },
        { title: outputMapping.out_ten_dich_vu || columnMapping.ten_dich_vu || 'Tên Dịch vụ', dataIndex: 'ten_dich_vu', key: 'ten_dich_vu', width: '17%', render: (t: string) => t ? <div className="print-truncate">{t}</div> : null },
        { title: outputMapping.out_ten_may || outputMapping.out_ma_may || 'Máy', key: 'may_thuc_hien', width: '8%', render: (_: any, r: any) => r.ten_may ? <div className="print-truncate"><span>{r.ten_may} <span className="text-gray-500">({r.ma_may})</span></span></div> : null },
        { title: outputMapping.out_bat_dau || 'Bắt đầu', dataIndex: 'bat_dau', key: 'bat_dau', width: '4%', align: 'center' as const, render: (t: string) => t ? <Tag color="blue">{t}</Tag> : null },
        { title: outputMapping.out_ket_thuc || 'Kết thúc', dataIndex: 'ket_thuc', key: 'ket_thuc', width: '4%', align: 'center' as const, render: (t: string) => t ? <Tag color="cyan">{t}</Tag> : null },
        { title: 'Căn cứ xếp lịch', dataIndex: 'ly_do_chia', key: 'ly_do_chia', width: '12%', render: (t: string) => renderLyDoChia(t) },
    ].filter(col => isColumnEnabled(col.key as string));

    const getFailedPriorityColor = (p?: string) => {
        if (!p) return 'default';
        if (p.includes('Xung đột')) return 'magenta';
        if (p.includes('Giờ hẹn')) return 'volcano';
        if (p.includes('Gán cứng')) return 'blue';
        if (p.includes('Khung giờ')) return 'cyan';
        if (p.includes('Ca Dịch vụ')) return 'purple';
        if (p.includes('Ca Bệnh nhân')) return 'orange';
        if (p.includes('Ca Nhân viên')) return 'geekblue';
        if (p.includes('CCHN')) return 'red';
        if (p.includes('Kín máy')) return 'gold';
        return 'default';
    };

    const failedColumns = [
        { title: 'STT', key: 'stt', width: 55, align: 'center' as const, render: (_: any, __: any, index: number) => index + 1 },
        { title: 'Mã BA', dataIndex: 'ma_ba', key: 'ma_ba', width: 105 },
        { title: 'Tên BN', dataIndex: 'ten_bn', key: 'ten_bn', width: 165, render: (t: string) => <strong>{t}</strong> },
        { title: 'Ngày Y lệnh', dataIndex: 'ngay_yl', key: 'ngay_yl', width: 135, render: (t: string, r: any) => {
            const val = t || r.thoi_gian_chi_dinh || r._originalRow?.NGAY_YL || r._originalRow?.NGAY_YLENH || '';
            return val ? <span style={{ whiteSpace: 'nowrap', fontSize: '0.9em', color: '#595959' }}>{val}</span> : '-';
        } },
        { title: 'Mã Dịch vụ', dataIndex: 'ma_dich_vu', key: 'ma_dich_vu', width: 105 },
        { title: 'Tên Dịch vụ', dataIndex: 'ten_dich_vu', key: 'ten_dich_vu', width: 200, render: (t: string) => t ? <div className="print-truncate">{t}</div> : null },
        ...(failedData.some(item => !!item.failedPriority) ? [{
            title: 'Ưu tiên / Ràng buộc chặn',
            dataIndex: 'failedPriority',
            key: 'failedPriority',
            width: 155,
            render: (p: string) => p ? <Tag color={getFailedPriorityColor(p)} style={{ fontWeight: 600 }}>{p}</Tag> : '-'
        }] : []),
        { 
            title: 'Căn cứ / Lý do không thể xếp lịch', 
            dataIndex: 'error', 
            key: 'error', 
            render: (t: string) => (
                <div style={{ color: '#cf1322', background: '#fff1f0', border: '1px solid #ffa39e', padding: '6px 10px', borderRadius: 4, fontSize: '0.9em', lineHeight: 1.5 }}>
                    ⚠️ {t}
                </div>
            ) 
        },
    ];

    const currentDeptHours = (selectedDept && deptHours[selectedDept]) || { morningStart: '07:30', morningEnd: '11:30', afternoonStart: '13:30', afternoonEnd: '17:30' };

    return (
        <div style={{ padding: 24, width: '100%', maxWidth: 1800, margin: '0 auto' }}>
            <h1 style={{ fontSize: 24, marginBottom: 24, fontWeight: 'bold' }}>Hệ thống tự động chia thời gian thực hiện DVKT</h1>
            <Tabs type="card" activeKey={activeMainTab} onChange={(key) => { setActiveMainTab(key); if (key === '1') { fetchTemplatesAndMapping(); fetchAttendanceStatus(); } }} items={[
                {
                    key: '1',
                    label: <strong style={{fontSize: 16}}>Công cụ xếp thời gian</strong>,
                    children: (
                        <div style={{ marginTop: 16 }}>
            <Card style={{ marginBottom: 24 }}>
                <Row gutter={24} align="middle">
                    <Col span={6}>
                        <div style={{ marginBottom: 8 }}><strong>1. Chọn ngày thực hiện:</strong></div>
                        <DatePicker 
                            id="date-picker-schedule"
                            value={selectedDate ? dayjs(selectedDate) : null}
                            onChange={(date) => { if (date) setSelectedDate(date.format('YYYY-MM-DD')) }}
                            format="DD/MM/YYYY"
                            style={{ width: '100%' }}
                            allowClear={false}
                        />
                    </Col>
                    <Col span={8}>
                        <div style={{ marginBottom: 8 }}><strong>2. Chọn Khoa/Phòng (Lấy danh sách điểm danh):</strong></div>
                        <Select
                            id="select-dept-schedule"
                            value={selectedDept}
                            onChange={(val) => setSelectedDept(val)}
                            placeholder="--- Vui lòng chọn Khoa/Phòng ---"
                            style={{ width: '100%' }}
                            showSearch
                            optionFilterProp="children"
                            virtual={false}
                        >
                            {departments.map(dept => (
                                <Option key={dept.ma_khoa} value={dept.ma_khoa}>
                                    [{dept.ma_khoa}] {dept.ten_khoa}
                                </Option>
                            ))}
                        </Select>
                    </Col>
                    <Col span={10}>
                        <div style={{ marginBottom: 8 }}><strong>3. Chọn Mẫu & Upload Excel:</strong></div>
                        <div style={{ display: 'flex', gap: '8px' }}>
                            <Select
                                allowClear
                                placeholder="Tự động nhận diện mẫu..."
                                style={{ flex: 1 }}
                                value={selectedTemplateId}
                                onChange={(val) => setSelectedTemplateId(val)}
                                options={templates.map(t => ({ label: t.name, value: t.id }))}
                            />
                            <Upload beforeUpload={handleFileUpload} showUploadList={false} accept=".xlsx, .xls">
                                <Button icon={<UploadOutlined />} type="primary">
                                    Tải File Lên
                                </Button>
                            </Upload>
                            {(uploadedData.length > 0 || scheduledData.length > 0) && (
                                <Popconfirm
                                    title="Xóa dữ liệu tạm của ngày này?"
                                    description="Xóa file Excel đã tải lên, danh sách BN ưu tiên và kết quả vừa xếp (giữ nguyên cấu hình Khoa)."
                                    okText="Xóa tạm"
                                    cancelText="Hủy"
                                    onConfirm={() => {
                                        setUploadedData([]);
                                        setExcelHeaders([]);
                                        setUniqueServices([]);
                                        setUniqueServiceCodes([]);
                                        setSelectedServices([]);
                                        setMorningPatients([]);
                                        setAfternoonPatients([]);
                                        setPatientTimeConstraints([]);
                                        setScheduledData([]);
                                        setFailedData([]);
                                        setRunComparison({});
                                        if (selectedDept) {
                                            safeRemoveStorage(getUploadedFileKey(selectedDept));
                                            if (selectedDate) {
                                                safeRemoveStorage(getDaySessionKey(selectedDept, selectedDate));
                                            }
                                        }
                                        message.success('Đã xóa dữ liệu tạm của phiên làm việc!');
                                    }}
                                >
                                    <Tooltip title="Xóa file Excel & kết quả tạm của ngày này để làm lại từ đầu">
                                        <Button icon={<DeleteOutlined />} danger />
                                    </Tooltip>
                                </Popconfirm>
                            )}
                        </div>
                    </Col>
                </Row>
                
                {uploadedData.length > 0 && (
                    <Tabs
                        type="card"
                        style={{ marginTop: 24 }}
                        activeKey={activeInnerTab}
                        onChange={(key) => setActiveInnerTab(key)}
                        items={[
                            {
                                key: 'basic',
                                label: 'Cơ bản',
                                children: (
                                    <>
                                        <div style={{ padding: 16, border: '1px solid #d9d9d9', borderRadius: 8, background: '#fff' }}>
                                            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
                                                <h3 style={{ margin: 0, color: '#1890ff' }}>Lọc Dịch vụ cần xếp lịch:</h3>
                                                <Space>
                                                    <Button size="small" onClick={() => setSelectedServices(uniqueServices)}>Chọn tất cả</Button>
                                                    <Button size="small" onClick={() => setSelectedServices([])}>Bỏ chọn tất cả</Button>
                                                </Space>
                                            </div>
                                            <Checkbox.Group 
                                                options={uniqueServices} 
                                                value={selectedServices} 
                                                onChange={(checkedValues) => setSelectedServices(checkedValues as string[])}
                                            />
                                        </div>

                                        <div style={{ marginTop: 24, textAlign: 'center', background: '#f6ffed', padding: 16, border: '1px solid #b7eb8f', borderRadius: 8 }}>
                                            <h3 style={{ margin: 0, color: '#389e0d', marginBottom: 8 }}>
                                                ✅ Đã tải file: {uploadedData.length} chỉ định dịch vụ
                                            </h3>

                                            {/* Bộ chọn Cột ngày căn cứ xếp lịch linh hoạt */}
                                            <div style={{ display: 'inline-flex', alignItems: 'center', flexWrap: 'wrap', gap: 8, background: '#ffffff', padding: '6px 14px', borderRadius: 8, border: '1px solid #91caff', marginBottom: 12, boxShadow: '0 1px 2px rgba(0,0,0,0.05)' }}>
                                                <span style={{ fontWeight: 600, color: '#0958d9', fontSize: 13 }}>
                                                    📅 Cột ngày căn cứ để xếp lịch:
                                                </span>
                                                <Select
                                                    value={dateSourceColumn || undefined}
                                                    onChange={(val) => {
                                                        setDateSourceColumn(val);
                                                        message.info(`Đã đổi cột ngày xếp lịch sang: "${val}"`);
                                                    }}
                                                    style={{ minWidth: 260, textAlign: 'left' }}
                                                    placeholder="Chọn cột ngày trong file Excel..."
                                                    options={excelHeaders.map(h => ({ label: h, value: h }))}
                                                    showSearch
                                                />
                                            </div>
                                            
                                            <div style={{ fontSize: 14, color: '#1f2937', marginBottom: 10 }}>
                                                📅 Ngày đang chọn (<strong>{dayjs(selectedDate).format('DD/MM/YYYY')}</strong>): có <strong style={{ color: currentDayData.length > 0 ? '#16a34a' : '#d9363e', fontSize: 16 }}>{currentDayData.length}</strong> ca chờ xếp lịch.
                                            </div>

                                            {availableDatesInFile.length > 1 && (
                                                <div style={{ marginTop: 8, marginBottom: 14, padding: '8px 12px', background: '#ffffff', borderRadius: 6, border: '1px dashed #b7eb8f', display: 'inline-flex', alignItems: 'center', flexWrap: 'wrap', gap: 6, justifyContent: 'center' }}>
                                                    <span style={{ fontSize: 13, color: '#4b5563', fontWeight: 600 }}>Cột "{dateSourceColumn || 'ngày'}" có {availableDatesInFile.length} ngày (bấm để đổi nhanh):</span>
                                                    {availableDatesInFile.map(({ date, count }) => {
                                                        const isSelected = date === selectedDate;
                                                        return (
                                                            <Tag.CheckableTag
                                                                key={date}
                                                                checked={isSelected}
                                                                onChange={() => setSelectedDate(date)}
                                                                style={{
                                                                    padding: '2px 8px',
                                                                    fontSize: 13,
                                                                    borderRadius: 4,
                                                                    border: isSelected ? '1px solid #1677ff' : '1px solid #d9d9d9',
                                                                    background: isSelected ? '#e6f4ff' : '#fafafa',
                                                                    color: isSelected ? '#0958d9' : '#333',
                                                                    fontWeight: isSelected ? 'bold' : 'normal',
                                                                    cursor: 'pointer'
                                                                }}
                                                            >
                                                                {dayjs(date).format('DD/MM/YYYY')} ({count} ca)
                                                            </Tag.CheckableTag>
                                                        );
                                                    })}
                                                </div>
                                            )}

                                            {currentDayData.length === 0 && (
                                                <Alert 
                                                    title={`Không có dịch vụ nào trong ngày ${dayjs(selectedDate).format('DD/MM/YYYY')} theo cột "${dateSourceColumn || 'ngày'}"!`}
                                                    description="Vui lòng bấm chọn một trong các ngày có dữ liệu ở phía trên, hoặc đổi 'Cột ngày căn cứ để xếp lịch' ở ô phía trên sang cột khác (ví dụ: NGAYCHIDINH, NGAY_Y_LENH, NGAYDUKIEN...)."
                                                    type="warning"
                                                    showIcon
                                                    style={{ marginBottom: 16, textAlign: 'left' }}
                                                />
                                            )}
                                            
                                            {unconfiguredCount > 0 && currentDayData.length > 0 && (
                                                <Alert 
                                                    title={`Phát hiện ${unconfiguredCount} loại dịch vụ trong danh sách chưa được cấu hình (Chưa có thời gian thực hiện)!`}
                                                    description={
                                                        <div>
                                                            Thuật toán xếp lịch sẽ bị lỗi với các dịch vụ này. Vui lòng sang tab <strong>Cấu hình DVKT</strong> để bổ sung thời gian ngay.
                                                            <div style={{ marginTop: 8 }}>
                                                                <Button danger size="small" onClick={() => setActiveInnerTab('mau05')}>Cấu hình ngay</Button>
                                                            </div>
                                                        </div>
                                                    }
                                                    type="error"
                                                    showIcon
                                                    style={{ marginBottom: 16, textAlign: 'left' }}
                                                />
                                            )}

                                            {requireAttendanceConfig && !hasConfirmedAttendance && (
                                                <Alert 
                                                    type="error"
                                                    showIcon
                                                    style={{ marginBottom: 16, textAlign: 'left', borderRadius: 8, border: '1px solid #ffccc7' }}
                                                    title={
                                                        <span style={{ fontWeight: 700, fontSize: 14, color: '#cf1322' }}>
                                                            ⚠️ Bắt buộc hoàn thành điểm danh trước khi chia lịch
                                                        </span>
                                                    }
                                                    description={
                                                        <div style={{ marginTop: 4 }}>
                                                            <span>
                                                                Hệ thống đang bật cấu hình bắt buộc chấm công. Khoa <strong>{departments.find(d => d.ma_khoa === selectedDept)?.ten_khoa || selectedDept}</strong> chưa thực hiện xác nhận điểm danh cho ngày <strong>{dayjs(selectedDate).format('DD/MM/YYYY')}</strong>.
                                                            </span>
                                                            <div style={{ marginTop: 8 }}>
                                                                <Button 
                                                                    type="primary" 
                                                                    danger 
                                                                    size="middle"
                                                                    onClick={() => setActiveMainTab('4')}
                                                                >
                                                                    👉 Chuyển sang tab "Người thực hiện" để điểm danh ngay
                                                                </Button>
                                                            </div>
                                                        </div>
                                                    }
                                                />
                                            )}

                                            {requireAttendanceConfig && hasConfirmedAttendance && (
                                                <Alert 
                                                    type="success"
                                                    showIcon
                                                    style={{ marginBottom: 16, textAlign: 'left', borderRadius: 8 }}
                                                    title={
                                                        <span>
                                                            ✓ <strong>Đã hoàn thành điểm danh ngày {dayjs(selectedDate).format('DD/MM/YYYY')}:</strong> Có <strong>{attendanceStats.working}</strong> nhân sự đủ điều kiện làm DVKT (đã loại trừ <strong>{attendanceStats.off}</strong> nhân sự nghỉ/không làm DVKT).
                                                        </span>
                                                    }
                                                />
                                            )}

                                            <p style={{ color: '#595959', marginBottom: 12 }}>Hệ thống đã sẵn sàng tính toán lịch cho <strong>{selectedServices.length}</strong> loại dịch vụ đã chọn.</p>

                                            <div
                                                style={{
                                                    display: 'inline-flex',
                                                    alignItems: 'center',
                                                    flexWrap: 'wrap',
                                                    gap: 10,
                                                    padding: '8px 14px',
                                                    marginBottom: 14,
                                                    borderRadius: 8,
                                                    border: enableAdvancedPriority ? '1px solid #16a34a' : '1px solid #d9d9d9',
                                                    background: enableAdvancedPriority ? '#f6ffed' : '#ffffff',
                                                }}
                                            >
                                                <Switch
                                                    checked={enableAdvancedPriority}
                                                    onChange={(checked) => setEnableAdvancedPriority(checked)}
                                                    checkedChildren="MỚI"
                                                    unCheckedChildren="CŨ"
                                                />
                                                <span style={{ fontWeight: 600, color: enableAdvancedPriority ? '#15803d' : '#262626', fontSize: 13 }}>
                                                    {enableAdvancedPriority
                                                        ? 'Đang bật Chế độ Mới (Sắp xếp Thứ tự Ưu tiên theo Khoa & Truy vết lỗi chi tiết — Dùng để so sánh)'
                                                        : 'Đang chạy Chế độ Chuẩn (Cũ) trên Server — Bật công tắc để chạy thử & so sánh Chế độ Mới'}
                                                </span>
                                                {enableAdvancedPriority && (
                                                    <Button size="small" type="link" onClick={() => setActiveInnerTab('advanced')} style={{ padding: 0 }}>
                                                        (Xem/Sắp xếp thứ tự ưu tiên)
                                                    </Button>
                                                )}
                                            </div>

                                            <Space style={{ marginTop: 8, display: 'flex', justifyContent: 'center', flexWrap: 'wrap' }}>
                                                <Tooltip title="Nếu check, hệ thống sẽ đối chiếu với lịch đã lưu trong Cơ sở dữ liệu để tránh xếp đè vào các khung giờ bác sĩ đã có lịch (Phù hợp để xếp lịch nối tiếp Sáng - Chiều). Nếu bỏ check, hệ thống sẽ tính toán lại từ đầu như một ngày trống.">
                                                    <Checkbox 
                                                        checked={useSavedSchedule} 
                                                        onChange={(e) => setUseSavedSchedule(e.target.checked)}
                                                        style={{ marginRight: 8, fontWeight: 'bold', color: '#1890ff' }}
                                                    >
                                                        Kế thừa lịch đã lưu
                                                    </Checkbox>
                                                </Tooltip>
                                                <Tooltip title={
                                                    requireAttendanceConfig && !hasConfirmedAttendance
                                                        ? "⚠️ Khoa chưa hoàn thành điểm danh ngày này. Vui lòng chuyển sang tab 'Người thực hiện' để xác nhận trước khi chia lịch."
                                                        : "Thuật toán CŨ: Bốc từng bệnh nhân và xếp lịch liền mạch cho họ từ sáng tới chiều. Ưu tiên: Bệnh nhân không phải chờ đợi. Nhược điểm: Bác sĩ có thể bị thủng lỗ rỗng."
                                                }>
                                                    <Button 
                                                        type="primary" 
                                                        size="large" 
                                                        icon={<PlayCircleOutlined />} 
                                                        onClick={handleGenerateSchedule}
                                                        loading={loading}
                                                        disabled={generatingOptimized || currentDayData.length === 0 || (requireAttendanceConfig && !hasConfirmedAttendance)}
                                                    >
                                                        Xếp lịch thời gian thực hiện 1
                                                    </Button>
                                                </Tooltip>
                                                
                                                <Tooltip title={
                                                    requireAttendanceConfig && !hasConfirmedAttendance
                                                        ? "⚠️ Khoa chưa hoàn thành điểm danh ngày này. Vui lòng chuyển sang tab 'Người thực hiện' để xác nhận trước khi chia lịch."
                                                        : "Thuật toán MỚI: Bốc từng Bác sĩ và lấp đầy lịch làm việc của họ. Ưu tiên: Tối đa hóa công suất Bác sĩ. Nhược điểm: Bệnh nhân có thể phải ngồi chờ giữa 2 dịch vụ."
                                                }>
                                                    <Button 
                                                        type="primary" 
                                                        size="large" 
                                                        icon={<PlayCircleOutlined />} 
                                                        style={{ background: '#722ed1', borderColor: '#722ed1' }}
                                                        onClick={handleGenerateScheduleOptimized}
                                                        loading={generatingOptimized}
                                                        disabled={loading || currentDayData.length === 0 || (requireAttendanceConfig && !hasConfirmedAttendance)}
                                                    >
                                                        Xếp lịch thời gian thực hiện 2
                                                    </Button>
                                                </Tooltip>

                                                <Select
                                                    value={heuristic}
                                                    onChange={setHeuristic}
                                                    style={{ width: 250 }}
                                                    size="large"
                                                >
                                                    <Option value="LPT">
                                                        <div title="Nhét dịch vụ tốn nhiều thời gian vào trước để tối ưu lấp đầy lịch bác sĩ. Cuối ngày dễ dàng lấp chỗ trống bằng các ca ngắn. (Khuyên dùng)">
                                                            Ưu tiên Ca dài trước (LPT)
                                                        </div>
                                                    </Option>
                                                    <Option value="SPT">
                                                        <div title="Giải phóng số lượng lớn bệnh nhân vào đầu ngày bằng cách làm các ca ngắn trước. Nguy cơ có thể hở lịch cuối ngày.">
                                                            Ưu tiên Ca ngắn trước (SPT)
                                                        </div>
                                                    </Option>
                                                    <Option value="FCFS">
                                                        <div title="Không quan tâm dài ngắn, bệnh nhân nào đứng trên cùng trong file Excel sẽ được gọi vào làm trước.">
                                                            Theo File Excel (FCFS)
                                                        </div>
                                                    </Option>
                                                </Select>
                                            </Space>
                                        </div>
                                    </>
                                )
                            },
                            {
                                key: 'advanced',
                                label: 'Tùy chọn nâng cao',
                                children: (
                                    <>
                                        <div style={{ marginBottom: 24 }}>
                                            <div
                                                style={{
                                                    display: 'flex',
                                                    alignItems: 'center',
                                                    justifyContent: 'space-between',
                                                    flexWrap: 'wrap',
                                                    gap: 12,
                                                    padding: '10px 16px',
                                                    marginBottom: 12,
                                                    borderRadius: 8,
                                                    background: enableAdvancedPriority ? '#f6ffed' : '#fafafa',
                                                    border: enableAdvancedPriority ? '1px solid #b7eb8f' : '1px solid #d9d9d9',
                                                }}
                                            >
                                                <div>
                                                    <strong style={{ color: enableAdvancedPriority ? '#15803d' : '#262626' }}>
                                                        Chế độ Tùy chỉnh Thứ tự Ưu tiên & Truy vết lỗi Mới:
                                                    </strong>
                                                    <span style={{ marginLeft: 8, fontSize: 12, color: '#595959' }}>
                                                        {enableAdvancedPriority
                                                            ? 'Đang BẬT — Thuật toán chạy theo thứ tự ưu tiên bên dưới.'
                                                            : 'Đang TẮT — Đang giữ nguyên 100% logic cũ trên server (bật để áp dụng thứ tự bên dưới và so sánh).'}
                                                    </span>
                                                </div>
                                                <Switch
                                                    checked={enableAdvancedPriority}
                                                    onChange={(checked) => setEnableAdvancedPriority(checked)}
                                                    checkedChildren="Bật Mới"
                                                    unCheckedChildren="Chạy Cũ"
                                                />
                                            </div>

                                            <PriorityConfigPanel
                                                rules={currentDeptPriorityRules}
                                                deptLabel={departments.find((d: any) => d.ma_khoa === selectedDept)?.ten_khoa || selectedDept}
                                                saving={savingPriority}
                                                compact
                                                collapsible
                                                defaultCollapsed
                                                onChange={(nextRules) => {
                                                    if (!selectedDept) return;
                                                    setDeptPriorities(prev => ({ ...prev, [selectedDept]: nextRules }));
                                                    const existing = safeGetStorage<DeptSchedulePreferences>(getDeptPrefsKey(selectedDept));
                                                    safeSetStorage(getDeptPrefsKey(selectedDept), { ...existing, deptPriorityDraft: nextRules });
                                                }}
                                                onReset={() => {
                                                    if (!selectedDept) return;
                                                    setDeptPriorities(prev => ({
                                                        ...prev,
                                                        [selectedDept]: DEFAULT_PRIORITY_RULES.map(r => ({ ...r }))
                                                    }));
                                                    const existing = safeGetStorage<DeptSchedulePreferences>(getDeptPrefsKey(selectedDept));
                                                    safeSetStorage(getDeptPrefsKey(selectedDept), { ...existing, deptPriorityDraft: null });
                                                }}
                                                onSave={selectedDept ? handleSaveDeptPriorities : undefined}
                                            />
                                        </div>

                                        <div style={{ padding: 16, border: '1px solid #d9d9d9', borderRadius: 8, background: '#fff', marginBottom: 24 }}>
                                            <h3 style={{ margin: 0, color: '#fa8c16', marginBottom: 16 }}>
                                                Tùy chọn Bệnh nhân ưu tiên xếp lịch theo buổi:
                                                {renderPriorityBadge('PATIENT_SHIFT')}
                                            </h3>
                                            <Row gutter={24}>
                                                <Col span={12}>
                                                    <div style={{ marginBottom: 8 }}><strong>Ưu tiên buổi Sáng ({currentDeptHours.morningStart} - {currentDeptHours.morningEnd}):</strong></div>
                                                    <Select
                                                        mode="multiple"
                                                        allowClear
                                                        style={{ width: '100%' }}
                                                        placeholder="Chọn bệnh nhân (Để trống = Tự động xếp)"
                                                        value={morningPatients}
                                                        onChange={(vals) => setMorningPatients(vals)}
                                                        options={uniquePatients.filter(p => !afternoonPatients.includes(p.value))}
                                                        filterOption={(input, option) => (option?.label ?? '').toString().toLowerCase().includes(input.toLowerCase())}
                                                    />
                                                </Col>
                                                <Col span={12}>
                                                    <div style={{ marginBottom: 8 }}><strong>Ưu tiên buổi Chiều ({currentDeptHours.afternoonStart} - {currentDeptHours.afternoonEnd}):</strong></div>
                                                    <Select
                                                        mode="multiple"
                                                        allowClear
                                                        style={{ width: '100%' }}
                                                        placeholder="Chọn bệnh nhân (Để trống = Tự động xếp)"
                                                        value={afternoonPatients}
                                                        onChange={(vals) => setAfternoonPatients(vals)}
                                                        options={uniquePatients.filter(p => !morningPatients.includes(p.value))}
                                                        filterOption={(input, option) => (option?.label ?? '').toString().toLowerCase().includes(input.toLowerCase())}
                                                    />
                                                </Col>
                                            </Row>

                                            <div style={{ marginTop: 20, paddingTop: 16, borderTop: '1px dashed #ffd591' }}>
                                                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
                                                    <div>
                                                        <strong style={{ color: '#d46b08', fontSize: 14 }}>
                                                            ⏱️ Khung giờ hẹn / Giờ xong trước cho Bệnh nhân (VD: Ra viện, Chuyển khoa):
                                                            {renderPriorityBadge('PATIENT_TIME_CONSTRAINT')}
                                                        </strong>
                                                        <div style={{ fontSize: 12, color: '#8c8c8c' }}>
                                                            Bệnh nhân cấu hình tại đây sẽ được ưu tiên cao nhất để xếp vào các khung giờ sớm nhất, đảm bảo xong trước giờ yêu cầu.
                                                        </div>
                                                    </div>
                                                    <Button 
                                                        type="dashed" 
                                                        size="small" 
                                                        icon={<PlusOutlined />} 
                                                        style={{ color: '#d46b08', borderColor: '#ffd591' }}
                                                        onClick={() => {
                                                            setPatientTimeConstraints(prev => [
                                                                ...prev, 
                                                                { 
                                                                    ma_ba: '', 
                                                                    startTime: currentDeptHours.morningStart || '07:30', 
                                                                    endTime: '10:00', 
                                                                    note: 'Ra viện lúc 10h' 
                                                                }
                                                            ]);
                                                        }}
                                                    >
                                                        Thêm Bệnh nhân hẹn giờ
                                                    </Button>
                                                </div>

                                                {patientTimeConstraints.length === 0 ? (
                                                    <div style={{ fontSize: 13, color: '#bfbfbf', fontStyle: 'italic', padding: '6px 0' }}>
                                                        Chưa có bệnh nhân nào được cấu hình giờ hẹn riêng. Bấm "Thêm Bệnh nhân hẹn giờ" nếu có ca cần ra viện sớm hoặc làm xong trước giờ cụ thể.
                                                    </div>
                                                ) : (
                                                    <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                                                        {patientTimeConstraints.map((item, idx) => (
                                                            <Row key={idx} gutter={12} align="middle" style={{ background: '#fffbe6', padding: '10px 14px', borderRadius: 6, border: '1px solid #ffe58f' }}>
                                                                <Col span={8}>
                                                                    <div style={{ fontSize: 12, color: '#595959', marginBottom: 4 }}>Bệnh nhân: <span style={{ color: 'red' }}>*</span></div>
                                                                    <Select
                                                                        showSearch
                                                                        placeholder="Chọn Bệnh nhân..."
                                                                        style={{ width: '100%' }}
                                                                        value={item.ma_ba || undefined}
                                                                        onChange={(val) => {
                                                                            const next = [...patientTimeConstraints];
                                                                            next[idx].ma_ba = val;
                                                                            setPatientTimeConstraints(next);
                                                                        }}
                                                                        options={uniquePatients}
                                                                        filterOption={(input, option) => (option?.label ?? '').toString().toLowerCase().includes(input.toLowerCase())}
                                                                    />
                                                                </Col>
                                                                <Col span={4}>
                                                                    <div style={{ fontSize: 12, color: '#595959', marginBottom: 4 }}>Bắt đầu từ:</div>
                                                                    <TimePicker 
                                                                        format="HH:mm" 
                                                                        minuteStep={5}
                                                                        value={item.startTime ? dayjs(item.startTime, 'HH:mm') : null}
                                                                        onChange={(time, timeStr) => {
                                                                            const next = [...patientTimeConstraints];
                                                                            next[idx].startTime = typeof timeStr === 'string' ? timeStr : (time ? time.format('HH:mm') : '');
                                                                            setPatientTimeConstraints(next);
                                                                        }}
                                                                        style={{ width: '100%' }}
                                                                        placeholder="HH:mm"
                                                                    />
                                                                </Col>
                                                                <Col span={4}>
                                                                    <div style={{ fontSize: 12, color: '#d46b08', marginBottom: 4, fontWeight: 'bold' }}>Xong trước giờ: <span style={{ color: 'red' }}>*</span></div>
                                                                    <TimePicker 
                                                                        format="HH:mm" 
                                                                        minuteStep={5}
                                                                        value={item.endTime ? dayjs(item.endTime, 'HH:mm') : null}
                                                                        onChange={(time, timeStr) => {
                                                                            const next = [...patientTimeConstraints];
                                                                            next[idx].endTime = typeof timeStr === 'string' ? timeStr : (time ? time.format('HH:mm') : '');
                                                                            setPatientTimeConstraints(next);
                                                                        }}
                                                                        style={{ width: '100%' }}
                                                                        placeholder="HH:mm"
                                                                    />
                                                                </Col>
                                                                <Col span={6}>
                                                                    <div style={{ fontSize: 12, color: '#595959', marginBottom: 4 }}>Lý do / Ghi chú:</div>
                                                                    <Input
                                                                        placeholder="VD: Ra viện lúc 10h"
                                                                        value={item.note}
                                                                        onChange={(e) => {
                                                                            const next = [...patientTimeConstraints];
                                                                            next[idx].note = e.target.value;
                                                                            setPatientTimeConstraints(next);
                                                                        }}
                                                                    />
                                                                </Col>
                                                                <Col span={2} style={{ textAlign: 'center', paddingTop: 18 }}>
                                                                    <Button 
                                                                        type="text" 
                                                                        danger 
                                                                        icon={<DeleteOutlined />} 
                                                                        onClick={() => {
                                                                            setPatientTimeConstraints(patientTimeConstraints.filter((_, i) => i !== idx));
                                                                        }} 
                                                                    />
                                                                </Col>
                                                            </Row>
                                                        ))}
                                                    </div>
                                                )}
                                            </div>

                                            <div style={{ marginTop: 12, fontSize: 12, color: '#8c8c8c' }}>
                                                * Lưu ý: Các bệnh nhân không được chọn sẽ được thuật toán tự động xếp vào bất kỳ thời gian rảnh nào trong ngày. Nếu buổi đã chọn kín lịch, sẽ báo lỗi thiếu thời gian.
                                            </div>
                                        </div>

                                        <div style={{ padding: 16, border: '1px solid #d9d9d9', borderRadius: 8, background: '#fff', marginBottom: 24 }}>
                                            <h3 style={{ margin: 0, color: '#722ed1', marginBottom: 16 }}>
                                                Tùy chọn Dịch vụ kỹ thuật ưu tiên xếp lịch theo buổi:
                                                {renderPriorityBadge('SERVICE_SHIFT')}
                                            </h3>
                                            <Row gutter={24}>
                                                <Col span={12}>
                                                    <div style={{ marginBottom: 8 }}><strong>Dịch vụ ưu tiên buổi Sáng ({currentDeptHours.morningStart} - {currentDeptHours.morningEnd}):</strong></div>
                                                    <Select
                                                        mode="multiple"
                                                        allowClear
                                                        showSearch
                                                        style={{ width: '100%' }}
                                                        placeholder="Chọn dịch vụ chỉ làm buổi Sáng (Để trống = Tự động xếp cả ngày)"
                                                        value={morningServices}
                                                        onChange={handleUpdateMorningServices}
                                                        options={Array.from(new Set([...uniqueServices, ...selectedServices]))
                                                            .filter(s => !afternoonServices.includes(s))
                                                            .map(s => ({ label: s, value: s }))}
                                                        filterOption={(input, option) => (option?.label ?? '').toString().toLowerCase().includes(input.toLowerCase())}
                                                    />
                                                </Col>
                                                <Col span={12}>
                                                    <div style={{ marginBottom: 8 }}><strong>Dịch vụ ưu tiên buổi Chiều ({currentDeptHours.afternoonStart} - {currentDeptHours.afternoonEnd}):</strong></div>
                                                    <Select
                                                        mode="multiple"
                                                        allowClear
                                                        showSearch
                                                        style={{ width: '100%' }}
                                                        placeholder="Chọn dịch vụ chỉ làm buổi Chiều (Để trống = Tự động xếp cả ngày)"
                                                        value={afternoonServices}
                                                        onChange={handleUpdateAfternoonServices}
                                                        options={Array.from(new Set([...uniqueServices, ...selectedServices]))
                                                            .filter(s => !morningServices.includes(s))
                                                            .map(s => ({ label: s, value: s }))}
                                                        filterOption={(input, option) => (option?.label ?? '').toString().toLowerCase().includes(input.toLowerCase())}
                                                    />
                                                </Col>
                                            </Row>
                                            <div style={{ marginTop: 12, fontSize: 12, color: '#8c8c8c' }}>
                                                * Lưu ý: Các dịch vụ được chọn tại đây sẽ chỉ được thuật toán xếp vào đúng buổi tương ứng (Sáng hoặc Chiều). Cấu hình này được tự động lưu theo từng Khoa/Phòng.
                                            </div>
                                        </div>

                                        <div style={{ padding: 16, border: '1px solid #d9d9d9', borderRadius: 8, background: '#fff', marginBottom: 24 }}>
                                            <h3 style={{ margin: 0, color: '#13c2c2', marginBottom: 16 }}>
                                                Tùy chọn Người thực hiện theo buổi:
                                                {renderPriorityBadge('STAFF_SHIFT')}
                                            </h3>
                                            <Row gutter={24}>
                                                <Col span={12}>
                                                    <div style={{ marginBottom: 8 }}><strong>Người thực hiện buổi Sáng ({currentDeptHours.morningStart} - {currentDeptHours.morningEnd}):</strong></div>
                                                    <Select
                                                        mode="multiple"
                                                        allowClear
                                                        showSearch
                                                        style={{ width: '100%' }}
                                                        placeholder="Chọn người thực hiện (Để trống = Cả 2 buổi)"
                                                        value={morningStaffs}
                                                        onChange={(vals) => setMorningStaffs(vals)}
                                                        options={staffList.filter(s => s.is_thuc_hien_dvkt !== false && !afternoonStaffs.includes(s.id)).map(s => ({ label: s.ho_ten, value: s.id }))}
                                                        filterOption={(input, option) => (option?.label ?? '').toString().toLowerCase().includes(input.toLowerCase())}
                                                    />
                                                </Col>
                                                <Col span={12}>
                                                    <div style={{ marginBottom: 8 }}><strong>Người thực hiện buổi Chiều ({currentDeptHours.afternoonStart} - {currentDeptHours.afternoonEnd}):</strong></div>
                                                    <Select
                                                        mode="multiple"
                                                        allowClear
                                                        showSearch
                                                        style={{ width: '100%' }}
                                                        placeholder="Chọn người thực hiện (Để trống = Cả 2 buổi)"
                                                        value={afternoonStaffs}
                                                        onChange={(vals) => setAfternoonStaffs(vals)}
                                                        options={staffList.filter(s => s.is_thuc_hien_dvkt !== false && !morningStaffs.includes(s.id)).map(s => ({ label: s.ho_ten, value: s.id }))}
                                                        filterOption={(input, option) => (option?.label ?? '').toString().toLowerCase().includes(input.toLowerCase())}
                                                    />
                                                </Col>
                                            </Row>

                                            <div style={{ marginTop: 14, paddingTop: 12, borderTop: '1px dashed #e8e8e8', display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: 12 }}>
                                                <span style={{ fontWeight: 600, fontSize: 13, color: '#262626' }}>Cơ chế phân bổ buổi:</span>
                                                <Radio.Group 
                                                    value={staffShiftMode} 
                                                    onChange={e => setStaffShiftMode(e.target.value)}
                                                    size="middle"
                                                >
                                                    <Radio value="STRICT">
                                                        <span style={{ fontSize: 13 }}><strong>Cố định ca:</strong> Chỉ xếp lịch đúng buổi đã chọn (buổi kia không làm)</span>
                                                    </Radio>
                                                    <Radio value="FLEXIBLE">
                                                        <span style={{ fontSize: 13 }}><strong>Ưu tiên ca:</strong> Ưu tiên xếp buổi đã chọn trước, nếu hết ca/còn việc thì xếp tiếp buổi còn lại</span>
                                                    </Radio>
                                                </Radio.Group>
                                            </div>
                                            <div style={{ marginTop: 8, fontSize: 12, color: '#8c8c8c' }}>
                                                * Mẹo: Để trống cả 2 ô = Tất cả nhân sự có CCHN trong khoa tự động được phân bổ làm việc cả ngày (Sáng và Chiều).
                                            </div>
                                        </div>

                                        <div style={{ padding: 16, border: '1px solid #d9d9d9', borderRadius: 8, background: '#fff', marginBottom: 24 }}>
                                            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 16, flexWrap: 'wrap', gap: 8 }}>
                                                <div>
                                                    <h3 style={{ margin: 0, color: '#08979c', display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                                                        <span>⏰ Tùy chọn Bác sĩ làm việc theo giờ (Giờ bắt đầu - Giờ kết thúc):</span>
                                                        {renderPriorityBadge('DOCTOR_TIME_RANGE')}
                                                    </h3>
                                                    <div style={{ fontSize: 12, color: '#8c8c8c', marginTop: 4 }}>
                                                        * Chọn Bác sĩ và chỉ định khung giờ làm việc cụ thể trong ngày (ngoài khung giờ này Bác sĩ sẽ không bị xếp lịch DVKT).
                                                    </div>
                                                </div>
                                                <Button
                                                    type="dashed"
                                                    icon={<PlusOutlined />}
                                                    onClick={handleAddDoctorTimeRange}
                                                    style={{ color: '#08979c', borderColor: '#08979c', fontWeight: 500 }}
                                                >
                                                    Thêm khung giờ cho Bác sĩ
                                                </Button>
                                            </div>

                                            {doctorTimeRanges.length === 0 ? (
                                                <div style={{ padding: '16px 0', textAlign: 'center', color: '#8c8c8c', border: '1px dashed #e8e8e8', borderRadius: 6, background: '#fafafa', fontSize: 13 }}>
                                                    Chưa cấu hình giờ riêng cho Bác sĩ nào. Mặc định tất cả Bác sĩ làm việc theo ca/buổi hoặc cả ngày như bình thường.
                                                </div>
                                            ) : (
                                                <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                                                    {doctorTimeRanges.map((range, idx) => (
                                                        <Row gutter={12} align="middle" key={range.id || idx}>
                                                            <Col span={8}>
                                                                <Select
                                                                    showSearch
                                                                    allowClear
                                                                    placeholder="--- Chọn Bác sĩ ---"
                                                                    style={{ width: '100%' }}
                                                                    value={range.staffId || undefined}
                                                                    onChange={val => handleUpdateDoctorTimeRange(idx, 'staffId', val)}
                                                                    options={doctorStaffOptions}
                                                                    filterOption={(input, option) => (option?.label ?? '').toString().toLowerCase().includes(input.toLowerCase())}
                                                                />
                                                            </Col>
                                                            <Col span={4}>
                                                                <TimePicker
                                                                    format="HH:mm"
                                                                    minuteStep={5}
                                                                    placeholder="Bắt đầu (VD: 08:00)"
                                                                    style={{ width: '100%' }}
                                                                    value={range.startTime ? dayjs(range.startTime, 'HH:mm') : null}
                                                                    onChange={(_, timeStr) => handleUpdateDoctorTimeRange(idx, 'startTime', timeStr)}
                                                                />
                                                            </Col>
                                                            <Col span={1} style={{ textAlign: 'center' }}>
                                                                <span style={{ color: '#8c8c8c' }}>đến</span>
                                                            </Col>
                                                            <Col span={4}>
                                                                <TimePicker
                                                                    format="HH:mm"
                                                                    minuteStep={5}
                                                                    placeholder="Kết thúc (VD: 11:00)"
                                                                    style={{ width: '100%' }}
                                                                    value={range.endTime ? dayjs(range.endTime, 'HH:mm') : null}
                                                                    onChange={(_, timeStr) => handleUpdateDoctorTimeRange(idx, 'endTime', timeStr)}
                                                                />
                                                            </Col>
                                                            <Col span={6}>
                                                                <Input
                                                                    placeholder="Ghi chú (VD: Giao ban đến 8h, Khám PK chiều...)"
                                                                    value={range.note || ''}
                                                                    onChange={e => handleUpdateDoctorTimeRange(idx, 'note', e.target.value)}
                                                                />
                                                            </Col>
                                                            <Col span={1} style={{ textAlign: 'center' }}>
                                                                <Button
                                                                    type="text"
                                                                    danger
                                                                    icon={<DeleteOutlined />}
                                                                    onClick={() => handleDeleteDoctorTimeRange(idx)}
                                                                    title="Xóa khung giờ này"
                                                                />
                                                            </Col>
                                                        </Row>
                                                    ))}
                                                </div>
                                            )}
                                        </div>

                                        <div style={{ padding: 16, border: '1px solid #d9d9d9', borderRadius: 8, background: '#fff' }}>
                                            <div style={{ marginBottom: 12, display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
                                                <Checkbox 
                                                    checked={enableStaffMapping} 
                                                    onChange={e => setEnableStaffMapping(e.target.checked)}
                                                >
                                                    <strong style={{ color: '#0958d9', fontSize: 14 }}>Bật tuỳ chọn: Gán Dịch vụ cho đích danh người thực hiện</strong>
                                                </Checkbox>
                                                {renderPriorityBadge('SERVICE_STAFF_MAPPING')}
                                            </div>

                                            {enableStaffMapping && (
                                                <div style={{ marginBottom: 16, padding: '12px 16px', background: '#fafafa', borderRadius: 8, border: '1px solid #e8e8e8' }}>
                                                    <div style={{ marginBottom: 8, fontWeight: 600, color: '#262626' }}>Cơ chế phân bổ ca khi gán dịch vụ:</div>
                                                    <Radio.Group 
                                                        value={serviceMappingMode} 
                                                        onChange={e => {
                                                            const mode = e.target.value;
                                                            setServiceMappingMode(mode);
                                                            setIsStrictServiceStaffMapping(mode === 'STRICT');
                                                            if (selectedDept) {
                                                                try {
                                                                    localStorage.setItem(`clinical_scheduling_mapping_mode_${selectedDept}`, mode);
                                                                    localStorage.setItem(`clinical_scheduling_strict_mapping_${selectedDept}`, JSON.stringify(mode === 'STRICT'));
                                                                } catch (err) {}
                                                            }
                                                        }}
                                                    >
                                                        <Space orientation="vertical" size="middle">
                                                            <Radio value="FLEXIBLE">
                                                                <div>
                                                                    <strong style={{ color: '#16a34a' }}>Chế độ Linh hoạt - Tự động san sẻ ca (Khuyên dùng):</strong>
                                                                    <div style={{ color: '#595959', fontSize: 12, marginTop: 2 }}>
                                                                        Ưu tiên phân bổ dịch vụ cho nhân sự được gán đích danh trước. Khi nhân sự đó hết giờ làm việc hoặc đã kín lịch, hệ thống sẽ tự động san sẻ ca cho các nhân sự khác trong khoa có CCHN phù hợp để đảm bảo chia hết 100% dịch vụ.
                                                                    </div>
                                                                </div>
                                                            </Radio>
                                                            <Radio value="STRICT">
                                                                <div>
                                                                    <strong style={{ color: '#d4380d' }}>Chế độ Cố định cứng - Tuyệt đối không san sẻ:</strong>
                                                                    <div style={{ color: '#595959', fontSize: 12, marginTop: 2 }}>
                                                                        Chỉ duy nhất nhân sự được gán mới làm dịch vụ này (họ cũng không làm các dịch vụ khác). Hết giờ thì dừng báo tồn ca (dịch vụ không thể xếp lịch), thừa thời gian không gán sang dịch vụ khác.
                                                                    </div>
                                                                </div>
                                                            </Radio>
                                                        </Space>
                                                    </Radio.Group>
                                                </div>
                                            )}
                                            
                                            {enableStaffMapping && (
                                                <div style={{ marginTop: 16 }}>
                                                    <Row gutter={[16, 16]}>
                                                        {selectedServices.map(serviceName => (
                                                            <Col span={12} key={serviceName}>
                                                                <div style={{ display: 'flex', alignItems: 'center' }}>
                                                                    <div style={{ flex: 1, paddingRight: 8, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }} title={serviceName}>
                                                                        - {serviceName}
                                                                    </div>
                                                                    <div style={{ width: 250 }}>
                                                                        <Select
                                                                            allowClear
                                                                            showSearch
                                                                            mode="multiple"
                                                                            placeholder="Chọn người thực hiện"
                                                                            style={{ width: '100%' }}
                                                                            value={serviceStaffMappings[serviceName] || []}
                                                                            onChange={(val) => setServiceStaffMappings(prev => ({ ...prev, [serviceName]: val }))}
                                                                            options={staffList.filter(s => s.is_thuc_hien_dvkt !== false).map(s => ({ label: s.ho_ten, value: s.id }))}
                                                                            filterOption={(input, option) => (option?.label ?? '').toString().toLowerCase().includes(input.toLowerCase())}
                                                                        />
                                                                    </div>
                                                                </div>
                                                            </Col>
                                                        ))}
                                                    </Row>
                                                    <div style={{ marginTop: 12, fontSize: 12, color: '#8c8c8c' }}>
                                                        * Lưu ý: Nếu không chọn ai, hệ thống sẽ tự động xếp lịch dựa trên chứng chỉ hành nghề và thời gian rảnh như bình thường.
                                                    </div>
                                                </div>
                                            )}
                                        </div>
                                    </>
                                )
                            },
                            {
                                key: 'mau05',
                                label: <strong>Cấu hình DVKT</strong>,
                                children: (
                                    <div style={{ padding: 16, border: '1px solid #d9d9d9', borderRadius: 8, background: '#fff' }}>
                                        <Mau05Config 
                                            externalFilterCodes={uniqueServiceCodes} 
                                            onConfigStatus={handleConfigStatus}
                                        />
                                    </div>
                                )
                            }
                        ]}
                    />
                )}
            </Card>

            {(scheduledData.length > 0 || failedData.length > 0) && (
                <Card 
                    title={
                        <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
                            <span style={{color: '#16a34a'}}>Kết quả Xếp lịch ({scheduledData.length} dịch vụ thành công, {failedData.length} lỗi)</span>
                            {runComparison.curr && (
                                <Tag color={runComparison.curr.modeLabel.includes('Mới') ? 'green' : 'default'}>
                                    {runComparison.curr.modeLabel} — {runComparison.curr.algoLabel} ({runComparison.curr.timestamp})
                                </Tag>
                            )}
                        </div>
                    }
                    extra={<Button type="primary" icon={<DownloadOutlined />} onClick={handleExportExcel}>Tải File Excel Hoàn Chỉnh</Button>}
                    style={{ marginBottom: 24, border: '1px solid #16a34a' }}
                >
                    {runComparison.prev && runComparison.curr && (
                        <Alert
                            type="info"
                            showIcon
                            style={{ marginBottom: 16 }}
                            title={
                                <span>
                                    <strong>Đối chiếu với lần chạy trước:</strong>{' '}
                                    [{runComparison.prev.modeLabel} - {runComparison.prev.algoLabel} lúc {runComparison.prev.timestamp}]:{' '}
                                    <strong style={{ color: '#16a34a' }}>{runComparison.prev.successCount} thành công</strong> /{' '}
                                    <strong style={{ color: '#cf1322' }}>{runComparison.prev.failedCount} lỗi</strong>
                                    {'  →  '}
                                    [{runComparison.curr.modeLabel} - {runComparison.curr.algoLabel} lúc {runComparison.curr.timestamp}]:{' '}
                                    <strong style={{ color: '#16a34a' }}>{runComparison.curr.successCount} thành công</strong> /{' '}
                                    <strong style={{ color: '#cf1322' }}>{runComparison.curr.failedCount} lỗi</strong>
                                </span>
                            }
                        />
                    )}
                    <Tabs type="card" 
                        defaultActiveKey="2"
                        items={[
                            {
                                key: '2',
                                label: 'Người thực hiện',
                                children: (
                                    <>
                                        <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 16 }}>
                                            <Space>
                                                <Button icon={<FileExcelOutlined />} onClick={() => handleExportExcelTab(groupedScheduledData, resultColumns, 'DanhSachTheoBacSi')}>Tải Excel</Button>
                                                <Button icon={<FileExcelOutlined />} style={{ color: '#eb2f96', borderColor: '#eb2f96' }} onClick={() => handleExportExcelTabFormat2(groupedScheduledData, 'DanhSachTheoBacSi')}>Tải Excel (Mẫu 2)</Button>
                                                <Button type="primary" icon={<SaveOutlined />} loading={savingReport} onClick={() => handleSaveExcelToServer(groupedScheduledData, resultColumns, 'DanhSachTheoBacSi')}>Lưu Excel</Button>
                                            </Space>
                                            <Space>
                                                <Button type="primary" style={{ background: '#52c41a', borderColor: '#52c41a' }} icon={<SaveOutlined />} loading={loading} onClick={() => handleSaveSchedule(scheduledData)}>Lưu vào CSDL</Button>
                                                <Button type="default" icon={<TableOutlined />} onClick={() => window.open(`/htqlbenhvien/clinical-scheduling/saved-schedules?date=${selectedDate}&maKhoa=${selectedDept}`, '_blank')}>Xem Lịch Đã Lưu (Tab mới)</Button>
                                            </Space>
                                        </div>
                                        <div id="print-doctor" style={{ background: '#fff', padding: '20px' }}>
                                            <div className="print-header" style={{ display: 'none', marginBottom: 20 }}>
                                                <h2 style={{ textAlign: 'center' }}>SỞ Y TẾ TỈNH LẠNG SƠN<br/>BỆNH VIỆN ĐA KHOA TỈNH LẠNG SƠN</h2>
                                                <h1 style={{ textAlign: 'center', marginTop: 20 }}>DANH SÁCH CHIA THỜI GIAN THEO BÁC SĨ NGÀY {dayjs(selectedDate).format('DD/MM/YYYY')} CỦA KHOA {departments.find((d: any) => d.ma_khoa === selectedDept)?.ten_khoa?.toUpperCase()}</h1>
                                            </div>
                                            <Table 
                                                dataSource={groupedScheduledData} 
                                                columns={resultColumns} 
                                                rowKey="key"
                                                pagination={{ pageSize: 50 }}
                                                defaultExpandAllRows
                                                size="small"
                                                bordered
                                            />
                                        </div>
                                        <div style={{ marginTop: 12, color: '#595959', fontStyle: 'italic' }}>
                                            File Excel xuất ra sẽ giữ nguyên toàn bộ các cột gốc của hệ thống (bao gồm MAHOSOBENHAN, SOPHIEU, v.v.) và <strong>tự động thêm các cột Bắt đầu, Kết thúc, Người thực hiện vào cuối.</strong>
                                        </div>
                                    </>
                                )
                            },
                            {
                                key: '1',
                                label: 'Tên Bệnh nhân',
                                children: (
                                    <>
                                        <Space style={{ marginBottom: 16 }}>

                                            <Button icon={<FileExcelOutlined />} onClick={() => handleExportExcelTab(groupedByPatientData, patientColumns, 'DanhSachBenhNhan')}>Tải Excel</Button>
                                            <Button icon={<FileExcelOutlined />} style={{ color: '#eb2f96', borderColor: '#eb2f96' }} onClick={() => handleExportExcelTabFormat2(groupedByPatientData, 'DanhSachBenhNhan')}>Tải Excel (Mẫu 2)</Button>
                                            <Button type="primary" icon={<SaveOutlined />} loading={savingReport} onClick={() => handleSaveExcelToServer(groupedByPatientData, patientColumns, 'DanhSachBenhNhan')}>Lưu Excel</Button>
                                        </Space>
                                        <div id="print-patient" ref={patientRef} style={{ background: '#fff', padding: '20px' }}>
                                            <div className="print-header" style={{ display: 'none', marginBottom: 20 }}>
                                                <h2 style={{ textAlign: 'center' }}>SỞ Y TẾ TỈNH LẠNG SƠN<br/>BỆNH VIỆN ĐA KHOA TỈNH LẠNG SƠN</h2>
                                                <h1 style={{ textAlign: 'center', marginTop: 20 }}>CHIA THỜI GIAN THỰC HIỆN DVKT NGÀY {dayjs(selectedDate).format('DD/MM/YYYY')} CỦA KHOA {departments.find((d: any) => d.ma_khoa === selectedDept)?.ten_khoa?.toUpperCase()}</h1>
                                            </div>
                                            <Table 
                                                dataSource={groupedByPatientData} 
                                                columns={patientColumns} 
                                                rowKey="key"
                                                pagination={{ pageSize: 50 }}
                                                defaultExpandAllRows
                                                size="small"
                                                bordered
                                            />
                                        </div>
                                        <div style={{ marginTop: 12, color: '#595959', fontStyle: 'italic' }}>
                                            File Excel xuất ra sẽ giữ nguyên toàn bộ các cột gốc của hệ thống (bao gồm MAHOSOBENHAN, SOPHIEU, v.v.) và <strong>tự động thêm các cột Bắt đầu, Kết thúc, Người thực hiện vào cuối.</strong>
                                        </div>
                                    </>
                                )
                            },
                            {
                                key: 'service',
                                label: 'Tên DVKT',
                                children: (
                                    <>
                                        <Space style={{ marginBottom: 16 }}>
                                            <Button icon={<FileExcelOutlined />} onClick={() => handleExportExcelTab(groupedByServiceData, serviceColumns, 'DanhSachTheoDichVu')}>Tải Excel</Button>
                                            <Button icon={<FileExcelOutlined />} style={{ color: '#eb2f96', borderColor: '#eb2f96' }} onClick={() => handleExportExcelTabFormat2(groupedByServiceData, 'DanhSachTheoDichVu')}>Tải Excel (Mẫu 2)</Button>
                                            <Button type="primary" icon={<SaveOutlined />} loading={savingReport} onClick={() => handleSaveExcelToServer(groupedByServiceData, serviceColumns, 'DanhSachTheoDichVu')}>Lưu Excel</Button>
                                        </Space>
                                        <div id="print-service" style={{ background: '#fff', padding: '20px' }}>
                                            <div className="print-header" style={{ display: 'none', marginBottom: 20 }}>
                                                <h2 style={{ textAlign: 'center' }}>SỞ Y TẾ TỈNH LẠNG SƠN<br/>BỆNH VIỆN ĐA KHOA TỈNH LẠNG SƠN</h2>
                                                <h1 style={{ textAlign: 'center', marginTop: 20 }}>CHIA THỜI GIAN THỰC HIỆN DVKT NGÀY {dayjs(selectedDate).format('DD/MM/YYYY')} CỦA KHOA {departments.find((d: any) => d.ma_khoa === selectedDept)?.ten_khoa?.toUpperCase()}</h1>
                                            </div>
                                            <Table 
                                                dataSource={groupedByServiceData} 
                                                columns={serviceColumns} 
                                                rowKey="key"
                                                pagination={{ pageSize: 50 }}
                                                defaultExpandAllRows
                                                size="small"
                                                bordered
                                            />
                                        </div>
                                        <div style={{ marginTop: 12, color: '#595959', fontStyle: 'italic' }}>
                                            File Excel xuất ra sẽ giữ nguyên toàn bộ các cột gốc của hệ thống (bao gồm MAHOSOBENHAN, SOPHIEU, v.v.) và <strong>tự động thêm các cột Bắt đầu, Kết thúc, Người thực hiện vào cuối.</strong>
                                        </div>
                                    </>
                                )
                            },
                                                        {
                                key: 'available-slots',
                                label: <span style={{ color: '#eb2f96', fontWeight: 'bold' }}>Bảng thời gian rảnh</span>,
                                children: (
                                    <>
                                        <Space style={{ marginBottom: 16 }}>
                                            <Button icon={<FileExcelOutlined />} type="primary" onClick={handleExportAvailableSlots} style={{ background: '#eb2f96', borderColor: '#eb2f96' }}>Tải Excel (Lịch Rảnh)</Button>
                                        </Space>
                                        <div style={{ background: '#fff', padding: '20px' }}>
                                            <div style={{ marginBottom: 12, color: '#595959', fontStyle: 'italic' }}>
                                                * Bảng này tự động phân tích và liệt kê các khoảng thời gian trống của Bác sĩ sau khi đã xếp lịch xong. Quầy tiếp đón có thể nhìn vào đây để nhận bệnh nhân mới (Walk-in) và gán ngay cho Bác sĩ. Các khoảng trống nhỏ hơn 10 phút đã được tự động ẩn đi.
                                            </div>
                                            <Table 
                                                dataSource={availableSlotsData} 
                                                columns={[
                                                    { title: 'Người thực hiện', dataIndex: 'nguoi_thuc_hien', key: 'nguoi_thuc_hien', render: (text: string) => <strong style={{color: '#1677ff'}}>{text}</strong> },
                                                    { title: 'Ca làm việc', dataIndex: 'ca', key: 'ca', render: (text: string) => <Tag color={text === 'Sáng' ? 'orange' : 'blue'}>{text}</Tag> },
                                                    { title: 'Khoảng thời gian trống', dataIndex: 'thoi_gian', key: 'thoi_gian', render: (text: string) => <strong style={{fontSize: 16}}>{text}</strong> },
                                                    { title: 'Độ dài', dataIndex: 'do_dai', key: 'do_dai', render: (val: number) => <span style={{color: '#eb2f96', fontWeight: 'bold'}}>{val} phút</span> }
                                                ]} 
                                                rowKey="key"
                                                pagination={{ pageSize: 50 }}
                                                size="middle"
                                                bordered
                                            />
                                        </div>
                                    </>
                                )
                            },
                            {
                                key: '3',
                                label: 'Thống kê theo Người thực hiện',
                                children: (
                                    <Row gutter={[16, 16]} style={{ marginTop: 8 }}>
                                        {staffStats.map(([key, data]) => (
                                            <Col span={6} key={key}>
                                                <Card size="small" style={{ textAlign: 'center', background: '#f6ffed', borderColor: '#b7eb8f' }}>
                                                    <div style={{ fontSize: 15, fontWeight: 'bold', color: '#237804' }}>{data.name} <span style={{fontSize: 12, color: '#8c8c8c'}}>({key})</span></div>
                                                    <div style={{ fontSize: 24, marginTop: 8, color: '#135200' }}>
                                                        {data.patientCount} <span style={{fontSize: 13, color: '#595959', fontWeight: 'normal'}}>bệnh nhân</span>
                                                        <span style={{ fontSize: 18, margin: '0 8px', color: '#8c8c8c' }}>-</span>
                                                        {data.serviceCount} <span style={{fontSize: 13, color: '#595959', fontWeight: 'normal'}}>DVKT</span>
                                                    </div>
                                                </Card>
                                            </Col>
                                        ))}
                                    </Row>
                                )
                            },
                            {
                                key: '4',
                                label: 'Tổng hợp y lệnh',
                                children: (
                                    <div style={{ marginTop: 16 }}>
                                        <Space style={{ marginBottom: 16 }}>

                                            <Button icon={<FileExcelOutlined />} onClick={() => handleExportExcelTab(reportData.dataSource, reportData.columns as any, 'TongHopYLenh')}>Tải Excel</Button>
                                            <Button type="primary" icon={<SaveOutlined />} loading={savingReport} onClick={() => handleSaveReport('print-report', 'Tổng Hợp Y Lệnh Thủ Thuật')}>Lưu Báo Cáo</Button>
                                        </Space>
                                        <div id="print-report" ref={reportRef} style={{ background: '#fff', padding: '20px' }}>
                                            <div className="print-header" style={{ display: 'none', marginBottom: 20 }}>
                                                <h2 style={{ textAlign: 'center' }}>SỞ Y TẾ TỈNH LẠNG SƠN<br/>BỆNH VIỆN ĐA KHOA TỈNH LẠNG SƠN</h2>
                                                <h1 style={{ textAlign: 'center', marginTop: 20 }}>TỔNG HỢP Y LỆNH THỦ THUẬT - Ngày {dayjs(selectedDate).format('DD/MM/YYYY')}</h1>
                                            </div>
                                            <Table 
                                                dataSource={reportData.dataSource} 
                                                columns={reportData.columns as any} 
                                                rowKey="key"
                                                pagination={{ pageSize: 50 }}
                                                size="small"
                                                bordered
                                                scroll={{ x: 'max-content' }}
                                            />
                                        </div>
                                    </div>
                                )
                            },
                            ...(failedData.length > 0 ? [{
                                key: '5',
                                label: <span style={{ color: 'red' }}>Dịch vụ không thể xếp lịch ({failedData.length})</span>,
                                children: (
                                    <div style={{ marginTop: 16 }}>
                                        <div style={{ display: 'flex', justifyContent: 'flex-start', marginBottom: 16 }}>
                                            <Button type="primary" icon={<FileExcelOutlined />} onClick={handleExportFailedOriginal} danger>
                                                Xuất Excel File Gốc
                                            </Button>
                                        </div>
                                        <Alert 
                                            title="Lưu ý" 
                                            description="Những dịch vụ này bị loại vì không tìm thấy nhân sự phù hợp (sai trình độ, hoặc khoa đã hết sạch giờ trống trong ngày)." 
                                            type="warning" 
                                            showIcon 
                                            style={{ marginBottom: 16 }}
                                        />
                                        <Table 
                                            dataSource={failedData} 
                                            columns={failedColumns} 
                                            rowKey="key"
                                            pagination={{ pageSize: 10 }}
                                            size="small"
                                            bordered
                                        />
                                    </div>
                                )
                            }] : [])
                        ]}
                    />
                </Card>
            )}
                        </div>
                    )
                },
                {
                    key: '3',
                    label: <strong style={{fontSize: 16, color: '#16a34a'}}>Lịch sử lưu báo cáo</strong>,
                    children: activeMainTab === '3' ? <SavedPdfReportsTab /> : null
                },
                {
                    key: '4',
                    label: (
                        <span style={{ fontSize: 16, fontWeight: 'bold' }}>
                            Người thực hiện
                            {requireAttendanceConfig && !hasConfirmedAttendance && (
                                <Badge status="error" style={{ marginLeft: 6 }} />
                            )}
                            {hasConfirmedAttendance && (
                                <Badge status="success" style={{ marginLeft: 6 }} />
                            )}
                        </span>
                    ),
                    children: activeMainTab === '4' ? (
                        <ClinicalSchedulingAttendancePage 
                            initialDate={selectedDate}
                            initialDept={selectedDept}
                            onAttendanceUpdated={() => {
                                fetchAttendanceStatus();
                            }}
                        />
                    ) : null
                },
                {
                    key: '5',
                    label: <strong style={{fontSize: 16}}>Cấu hình</strong>,
                    children: activeMainTab === '5' ? <ClinicalSchedulingConfigPage /> : null
                },
                {
                    key: '2',
                    label: <strong style={{fontSize: 16}}>Hướng dẫn & Nguyên tắc</strong>,
                    children: (
                        <Card style={{ marginTop: 16 }}>
                            <Typography.Title level={3} style={{ color: '#1890ff', marginTop: 0 }}>Nguyên tắc Xếp lịch Tự động</Typography.Title>
                            
                            <Typography.Paragraph style={{ fontSize: 15 }}>
                                Hệ thống tự động phân bổ lịch dựa trên các nguyên tắc và ràng buộc sau:
                            </Typography.Paragraph>

                            <ul>
                                <li style={{ marginBottom: 12, fontSize: 15 }}>
                                    <strong>1. Khung giờ làm việc:</strong> Thuật toán chỉ xếp lịch vào trong các khoảng thời gian làm việc (Sáng/Chiều) đã được thiết lập sẵn trong phần <i>Cấu hình</i>. Các khoảng nghỉ trưa hoặc ngoài giờ sẽ bị bỏ qua.
                                </li>
                                <li style={{ marginBottom: 12, fontSize: 15 }}>
                                    <strong>2. Khoảng cách nghỉ (Buffer Time):</strong> Giữa 2 ca thực hiện dịch vụ của cùng 1 nhân viên, hệ thống sẽ tự động chèn thêm một khoảng thời gian nghỉ để nhân viên dọn dẹp, chuẩn bị dụng cụ. Thời gian nghỉ được ưu tiên lấy theo cấu hình của từng <i>Dịch vụ</i> {'->'} <i>Khoa</i> {'->'} <i>Cấu hình chung hệ thống</i>.
                                </li>
                                <li style={{ marginBottom: 12, fontSize: 15 }}>
                                    <strong>3. Nhân sự Khả dụng & Chuyên môn:</strong> Thuật toán tự động quét những nhân viên <strong>có đi làm và có bật "Thực hiện DVKT"</strong> tại phần Điểm danh. Sau đó, nó <strong>chỉ phân công</strong> công việc cho những người có Trình độ/Chức danh phù hợp với yêu cầu của Dịch vụ (Ví dụ: Bác sĩ, Điều dưỡng, Kỹ thuật viên...).
                                </li>
                                <li style={{ marginBottom: 12, fontSize: 15 }}>
                                    <strong>4. Tối ưu Thời gian chờ:</strong> Nhân viên nào đang có khung giờ trống sớm nhất sẽ được ưu tiên phân công trước nhằm phân tải đều công việc và giảm thiểu thời gian chờ đợi.
                                </li>
                                <li style={{ marginBottom: 12, fontSize: 15 }}>
                                    <strong>5. Dịch vụ làm song song:</strong> Một số dịch vụ đặc thù (VD: Điện châm, truyền dịch...) có thể được cấu hình cho phép "Làm song song". Với các dịch vụ này, bác sĩ chỉ bị chiếm dụng một khoảng thời gian ngắn lúc đầu (bằng đúng khoảng nghỉ Buffer Time hoặc tối thiểu 5 phút) để thao tác, sau đó có thể đi làm dịch vụ khác ngay trong khi bệnh nhân cũ vẫn đang nằm chờ đủ thời gian của dịch vụ.
                                </li>
                                <li style={{ marginBottom: 12, fontSize: 15 }}>
                                    <strong>6. Tránh trùng lặp Bệnh nhân:</strong> Hệ thống có kiểm tra chéo (Cross-check) lịch của Bệnh nhân. Một Bệnh nhân sẽ không bị xếp 2 dịch vụ trùng vào cùng 1 khung giờ. Thuật toán sẽ quét đến khi tìm được 1 khung giờ mà <strong>CẢ Bệnh nhân và Nhân viên</strong> đều rảnh.
                                </li>
                                <li style={{ marginBottom: 12, fontSize: 15 }}>
                                    <strong>7. Danh sách Thất bại (Ngoại lệ):</strong> Dịch vụ sẽ không thể xếp lịch nếu: Khoa không có nhân sự đáp ứng đủ yêu cầu chuyên môn trong ngày, hoặc lịch của Khoa/Bệnh nhân trong ngày hôm đó đã kín hoàn toàn không còn chỗ trống.
                                </li>
                            </ul>
                            
                            <Alert 
                                title="Ghi chú thêm" 
                                description="Bạn có thể chủ động thay đổi thời gian chuẩn của từng loại Dịch vụ và yêu cầu bằng cấp trong thẻ [Cấu hình]. Mọi thay đổi sẽ có tác dụng ngay ở lần chạy thuật toán kế tiếp." 
                                type="info" 
                                showIcon 
                                style={{ marginTop: 24 }}
                            />
                        </Card>
                    )
                },
                {
                    key: 'INSTRUCTION',
                    label: <strong style={{fontSize: 16}}>Hướng dẫn sử dụng</strong>,
                    children: activeMainTab === 'INSTRUCTION' ? (
                        <div style={{ marginTop: 16 }}>
                            <PageInstruction pageId="clinical-scheduling-schedule" />
                        </div>
                    ) : null
                }
            ]} />

            <Modal
                title={<span style={{color: '#1890ff', fontSize: 18}}>Cấu hình Cột Dữ liệu Excel</span>}
                open={mappingModalVisible}
                onOk={handleConfirmMapping}
                onCancel={() => setMappingModalVisible(false)}
                okText="Xác nhận Cấu hình"
                cancelText="Hủy bỏ"
                maskClosable={false}
                width={600}
            >
                <Alert title="Hướng dẫn" description="Hệ thống đã phát hiện các cột trong file Excel của bạn. Vui lòng nối đúng cột tương ứng (Hệ thống đã cố gắng tự động nhận diện các cột quen thuộc):" type="info" showIcon style={{ marginBottom: 20 }} />
                
                <div style={{ marginBottom: 16, padding: '12px 16px', background: '#f6ffed', border: '1px solid #b7eb8f', borderRadius: 8 }}>
                    <div style={{ marginBottom: 4, color: '#389e0d' }}><strong>Hoặc chọn áp dụng nhanh một Mẫu Excel đã lưu:</strong></div>
                    <Select
                        style={{ width: '100%' }}
                        allowClear
                        placeholder="--- Chọn Mẫu Excel ---"
                        options={templates.map(t => ({ label: t.name, value: t.id }))}
                        onChange={(val) => {
                            if (val) {
                                const tmpl = templates.find(t => t.id === val);
                                if (tmpl) {
                                    const autoMap: any = { ...columnMapping };
                                    tmpl.mappings.forEach((m: any) => {
                                        autoMap[m.system_field] = m.excel_column;
                                    });
                                    setColumnMapping(autoMap);
                                }
                            }
                        }}
                    />
                </div>
                
                <Row gutter={16}>
                    <Col span={12} style={{ marginBottom: 16 }}>
                        <div style={{ marginBottom: 4 }}><strong>Mã Bệnh Án / Hồ Sơ:</strong></div>
                        <Select
                            style={{ width: '100%' }}
                            value={columnMapping.ma_ba || undefined}
                            onChange={v => setColumnMapping({...columnMapping, ma_ba: v})}
                            options={excelHeaders.map(h => ({ label: h, value: h }))}
                            showSearch
                            allowClear
                            placeholder="Chọn cột Mã BA"
                        />
                    </Col>
                    <Col span={12} style={{ marginBottom: 16 }}>
                        <div style={{ marginBottom: 4 }}><strong>Tên Bệnh Nhân:</strong></div>
                        <Select
                            style={{ width: '100%' }}
                            value={columnMapping.ten_bn || undefined}
                            onChange={v => setColumnMapping({...columnMapping, ten_bn: v})}
                            options={excelHeaders.map(h => ({ label: h, value: h }))}
                            showSearch
                            allowClear
                            placeholder="Chọn cột Tên BN"
                        />
                    </Col>
                </Row>
                <Row gutter={16}>
                    <Col span={12} style={{ marginBottom: 16 }}>
                        <div style={{ marginBottom: 4 }}><strong>Thời gian chỉ định (Nếu có):</strong></div>
                        <Select
                            style={{ width: '100%' }}
                            value={columnMapping.thoi_gian_chi_dinh || undefined}
                            onChange={v => setColumnMapping({...columnMapping, thoi_gian_chi_dinh: v})}
                            options={excelHeaders.map(h => ({ label: h, value: h }))}
                            showSearch
                            allowClear
                            placeholder="Chọn cột Thời gian chỉ định"
                        />
                    </Col>
                    <Col span={12} style={{ marginBottom: 16 }}>
                        <div style={{ marginBottom: 4 }}><strong>Ngày dự kiến thực hiện (Nếu có):</strong></div>
                        <Select
                            style={{ width: '100%' }}
                            value={columnMapping.ngay_du_kien || undefined}
                            onChange={v => setColumnMapping({...columnMapping, ngay_du_kien: v})}
                            options={excelHeaders.map(h => ({ label: h, value: h }))}
                            showSearch
                            allowClear
                            placeholder="Chọn cột Ngày dự kiến"
                        />
                    </Col>
                </Row>
                <Row gutter={16}>
                    <Col span={24} style={{ marginBottom: 16 }}>
                        <div style={{ padding: '10px 14px', background: '#e6f4ff', borderRadius: 8, border: '1px solid #91caff' }}>
                            <div style={{ marginBottom: 6, fontWeight: 600, color: '#0958d9' }}>
                                📅 Cột ngày căn cứ để xếp lịch:
                            </div>
                            <Select
                                style={{ width: '100%' }}
                                value={dateSourceColumn || undefined}
                                onChange={v => setDateSourceColumn(v)}
                                options={excelHeaders.map(h => ({ label: h, value: h }))}
                                showSearch
                                allowClear
                                placeholder="Chọn cột ngày trong file Excel dùng để lọc và xếp lịch..."
                            />
                            <div style={{ fontSize: 12, color: '#595959', marginTop: 4 }}>
                                Bất kể tên cột trong file là gì (ví dụ: NGAYCHIDINH, NGAY_Y_LENH, NGAYDUKIEN...), hệ thống sẽ lấy ngày theo cột này để chia thời gian thực hiện.
                            </div>
                        </div>
                    </Col>
                </Row>
                <Row gutter={16}>
                    <Col span={12} style={{ marginBottom: 16 }}>
                        <div style={{ marginBottom: 4 }}><strong>Mã Dịch Vụ:</strong> <span style={{color: 'red'}}>*</span></div>
                        <Select
                            style={{ width: '100%' }}
                            value={columnMapping.ma_dich_vu || undefined}
                            onChange={v => setColumnMapping({...columnMapping, ma_dich_vu: v})}
                            options={excelHeaders.map(h => ({ label: h, value: h }))}
                            showSearch
                            placeholder="Bắt buộc chọn"
                        />
                    </Col>
                    <Col span={12} style={{ marginBottom: 16 }}>
                        <div style={{ marginBottom: 4 }}><strong>Tên Dịch Vụ:</strong> <span style={{color: 'red'}}>*</span></div>
                        <Select
                            style={{ width: '100%' }}
                            value={columnMapping.ten_dich_vu || undefined}
                            onChange={v => setColumnMapping({...columnMapping, ten_dich_vu: v})}
                            options={excelHeaders.map(h => ({ label: h, value: h }))}
                            showSearch
                            placeholder="Bắt buộc chọn"
                        />
                    </Col>
                </Row>
            </Modal>

        </div>
    );
}
