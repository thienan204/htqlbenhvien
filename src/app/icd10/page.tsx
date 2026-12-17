'use client';

import React, { useState, useEffect, useRef } from 'react';
import {
    Card,
    Table,
    Input,
    Checkbox,
    Row,
    Col,
    Tag,
    Tooltip,
    Space,
    Layout,
    Menu,
    Modal,
    Descriptions,
    Button,
    App,
} from 'antd';
import type { ColumnsType } from 'antd/es/table';
import {
    SearchOutlined,
    WarningOutlined,
    InfoCircleOutlined,
    WomanOutlined,
    ManOutlined,
    AlertOutlined,
    StopOutlined,
    BookOutlined,
    DownloadOutlined,
    CloudDownloadOutlined,
    CloudUploadOutlined,
} from '@ant-design/icons';
import { useDebounce } from '@/hooks/useDebounce';
import { useAuth } from '@/contexts/AuthContext';
import { getBasePath } from '@/utils/config';
import * as xlsx from 'xlsx';
import AppendixSyncModal from './_components/AppendixSyncModal';

interface Icd10Chapter {
    ma_chuong: string | null;
    ten_chuong: string | null;
    ma_nhom: string;
}

interface Icd10Record {
    id: string;
    ma_chuong: string | null;
    ten_chuong: string | null;
    ma_nhom: string | null;
    ten_nhom: string | null;
    ma_loai: string | null;
    ten_loai: string | null;
    ma_benh: string | null;
    ten_benh: string | null;
    ma_chi_tiet: string;
    ten_chi_tiet: string | null;
    ghi_chu: string | null;
    isActive: boolean;
    is_not_main_disease: boolean;
    not_recommended_main: boolean;
    requires_more_specific: boolean;
    is_death_cause_only: boolean;
    is_female_only: boolean;
    is_male_only: boolean;
    is_phu_luc_1_tt25: boolean;
    is_phu_luc_2_tt25: boolean;
    is_phu_luc_3_tt25: boolean;
    is_phu_luc_4_tt25: boolean;
    dk_phu_luc_1_tt25: string | null;
    dk_phu_luc_2_tt25: string | null;
    dk_phu_luc_3_tt25: string | null;
    dk_phu_luc_4_tt25: string | null;
    valid_children?: string[];
    fullData?: Record<string, unknown> | null;
}

interface Icd10Filters {
    is_not_main_disease: boolean;
    not_recommended_main: boolean;
    requires_more_specific: boolean;
    is_death_cause_only: boolean;
    is_female_only: boolean;
    is_male_only: boolean;
    is_phu_luc_1_tt25: boolean;
    is_phu_luc_2_tt25: boolean;
    is_phu_luc_3_tt25: boolean;
    is_phu_luc_4_tt25: boolean;
    has_appendix_condition: boolean;
}

interface Icd10ApiResponse {
    data: Icd10Record[];
    pagination: {
        total: number;
        page: number;
        limit: number;
        totalPages: number;
    };
}

interface AppendixMeta {
    flagKey: keyof Pick<
        Icd10Record,
        'is_phu_luc_1_tt25' | 'is_phu_luc_2_tt25' | 'is_phu_luc_3_tt25' | 'is_phu_luc_4_tt25'
    >;
    condKey: keyof Pick<
        Icd10Record,
        'dk_phu_luc_1_tt25' | 'dk_phu_luc_2_tt25' | 'dk_phu_luc_3_tt25' | 'dk_phu_luc_4_tt25'
    >;
    tagLabel: string;
    color: string;
    boxClass: string;
}

const TT01_APPENDIX_LIST: AppendixMeta[] = [
    {
        flagKey: 'is_phu_luc_1_tt25',
        condKey: 'dk_phu_luc_1_tt25',
        tagLabel: 'THUỘC PHỤ LỤC 01-TT01/2025',
        color: 'success',
        boxClass: 'bg-emerald-50/70 border-emerald-200 text-emerald-900',
    },
    {
        flagKey: 'is_phu_luc_2_tt25',
        condKey: 'dk_phu_luc_2_tt25',
        tagLabel: 'THUỘC PHỤ LỤC 02-TT01/2025',
        color: 'cyan',
        boxClass: 'bg-cyan-50/70 border-cyan-200 text-cyan-900',
    },
    {
        flagKey: 'is_phu_luc_3_tt25',
        condKey: 'dk_phu_luc_3_tt25',
        tagLabel: 'THUỘC PHỤ LỤC 03-TT01/2025',
        color: 'purple',
        boxClass: 'bg-purple-50/70 border-purple-200 text-purple-900',
    },
    {
        flagKey: 'is_phu_luc_4_tt25',
        condKey: 'dk_phu_luc_4_tt25',
        tagLabel: 'THUỘC PHỤ LỤC 04-TT01/2025',
        color: 'orange',
        boxClass: 'bg-orange-50/70 border-orange-200 text-orange-900',
    },
];

function getThreeCharGroupDisplay(record: Icd10Record): { code: string; name: string } {
    const full = record.fullData && typeof record.fullData === 'object' ? record.fullData : null;
    const rawCode = full && typeof full['MÃ NHÓM BỆNH 3 KÝ TỰ'] === 'string'
        ? full['MÃ NHÓM BỆNH 3 KÝ TỰ']
        : (record.ma_benh || '');
    const rawName = full && typeof full['TÊN NHÓM BỆNH 3 KÝ TỰ'] === 'string'
        ? full['TÊN NHÓM BỆNH 3 KÝ TỰ']
        : (record.ten_benh || '');
    return { code: rawCode, name: rawName };
}

function renderAppendixTags(record: Icd10Record, compact: boolean) {
    return TT01_APPENDIX_LIST.map(meta => {
        if (!record[meta.flagKey]) return null;
        const cond = record[meta.condKey];
        return (
            <div key={meta.flagKey} className="w-full flex flex-col gap-1">
                <Tag
                    icon={<InfoCircleOutlined />}
                    color={meta.color}
                    className={
                        compact
                            ? 'w-full truncate text-xs whitespace-normal h-auto py-1 font-semibold'
                            : 'whitespace-normal h-auto py-1 font-semibold w-max'
                    }
                >
                    {meta.tagLabel}
                    {cond ? ' (Có ĐK)' : ''}
                </Tag>
                {cond && (
                    <div
                        className={`text-[11px] leading-snug p-1.5 rounded border whitespace-pre-wrap ${meta.boxClass}`}
                    >
                        <span className="font-semibold">Tình trạng, điều kiện: </span>
                        <span>{cond}</span>
                    </div>
                )}
            </div>
        );
    });
}

function buildIcd10QueryParams(
    targetPage: number,
    targetLimit: number,
    searchVal: string,
    selectedChapter: string | null,
    filters: Icd10Filters,
    excludeFullData = false
): URLSearchParams {
    const params = new URLSearchParams();
    params.append('page', targetPage.toString());
    params.append('limit', targetLimit.toString());
    if (searchVal) params.append('search', searchVal);
    if (selectedChapter) params.append('chapter', selectedChapter);
    if (excludeFullData) params.append('excludeFullData', 'true');

    (Object.entries(filters) as Array<[keyof Icd10Filters, boolean]>).forEach(([key, val]) => {
        if (val) params.append(key, 'true');
    });
    return params;
}

export default function Icd10Page() {
    const { message } = App.useApp();
    const { user } = useAuth();
    const isAdmin = user?.role === 'ADMIN';
    const [data, setData] = useState<Icd10Record[]>([]);
    const [loading, setLoading] = useState(false);
    const [exporting, setExporting] = useState(false);
    const [exportingJson, setExportingJson] = useState(false);
    const [isSyncModalOpen, setIsSyncModalOpen] = useState(false);
    const [reloadKey, setReloadKey] = useState(0);
    const [total, setTotal] = useState(0);
    const [page, setPage] = useState(1);

    const [chapters, setChapters] = useState<Icd10Chapter[]>([]);
    const [selectedChapter, setSelectedChapter] = useState<string | null>(null);

    const [selectedRecord, setSelectedRecord] = useState<Icd10Record | null>(null);
    const [isModalOpen, setIsModalOpen] = useState(false);

    // Filters
    const [searchText, setSearchText] = useState('');
    const debouncedSearch = useDebounce(searchText, 500);
    const prevDebouncedSearchRef = useRef(debouncedSearch);

    const [filters, setFilters] = useState<Icd10Filters>({
        is_not_main_disease: false,
        not_recommended_main: false,
        requires_more_specific: false,
        is_death_cause_only: false,
        is_female_only: false,
        is_male_only: false,
        is_phu_luc_1_tt25: false,
        is_phu_luc_2_tt25: false,
        is_phu_luc_3_tt25: false,
        is_phu_luc_4_tt25: false,
        has_appendix_condition: false,
    });

    useEffect(() => {
        const controller = new AbortController();
        const fetchChapters = async () => {
            try {
                const res = await fetch(`${getBasePath()}/api/icd10/chapters`, {
                    signal: controller.signal,
                });
                if (!res.ok) {
                    message.error('Không tải được danh sách chương ICD-10');
                    return;
                }
                const result = (await res.json()) as { data?: Icd10Chapter[] };
                setChapters(Array.isArray(result.data) ? result.data : []);
            } catch (error: unknown) {
                if (error instanceof DOMException && error.name === 'AbortError') return;
                console.error('Lỗi khi tải danh sách chương', error);
                message.error('Lỗi kết nối khi tải danh sách chương');
            }
        };
        fetchChapters();
        return () => controller.abort();
    }, [message]);

    useEffect(() => {
        // Nếu từ khóa debounced vừa thay đổi và đang ở trang > 1, reset về trang 1 trước rồi mới fetch
        if (prevDebouncedSearchRef.current !== debouncedSearch) {
            prevDebouncedSearchRef.current = debouncedSearch;
            if (page !== 1) {
                setPage(1);
                return;
            }
        }

        const controller = new AbortController();
        const loadData = async () => {
            setLoading(true);
            try {
                const params = buildIcd10QueryParams(page, 50, debouncedSearch, selectedChapter, filters);
                const res = await fetch(`${getBasePath()}/api/icd10?${params.toString()}`, {
                    signal: controller.signal,
                });
                if (!res.ok) {
                    message.error('Không tải được dữ liệu danh mục ICD-10');
                    return;
                }
                const result = (await res.json()) as Icd10ApiResponse;
                setData(result.data || []);
                setTotal(result.pagination?.total || 0);
            } catch (error: unknown) {
                if (error instanceof DOMException && error.name === 'AbortError') return;
                console.error('Lỗi khi tải ICD-10', error);
                message.error('Lỗi kết nối khi tải dữ liệu ICD-10');
            } finally {
                if (!controller.signal.aborted) {
                    setLoading(false);
                }
            }
        };

        loadData();
        return () => controller.abort();
    }, [page, debouncedSearch, filters, selectedChapter, reloadKey, message]);

    const handleExportAppendixJson = async () => {
        setExportingJson(true);
        try {
            const res = await fetch(`${getBasePath()}/api/icd10/sync-appendices`);
            const json = await res.json();
            if (!res.ok) {
                message.error(json?.error || 'Không thể xuất gói Phụ lục ICD-10');
                return;
            }
            const blob = new Blob([JSON.stringify(json, null, 2)], { type: 'application/json;charset=utf-8' });
            const url = URL.createObjectURL(blob);
            const link = document.createElement('a');
            const now = new Date();
            const stamp = `${now.getFullYear()}${String(now.getMonth() + 1).padStart(2, '0')}${String(now.getDate()).padStart(2, '0')}_${String(now.getHours()).padStart(2, '0')}${String(now.getMinutes()).padStart(2, '0')}`;
            link.href = url;
            link.download = `ICD10_TT01_PhuLuc_Sync_${stamp}.json`;
            document.body.appendChild(link);
            link.click();
            document.body.removeChild(link);
            URL.revokeObjectURL(url);
            message.success(`Đã xuất gói đồng bộ gồm ${json?.summary?.total || 0} mã Phụ lục TT01/2025!`);
        } catch (error) {
            console.error('Lỗi khi xuất JSON Phụ lục:', error);
            message.error('Lỗi kết nối khi xuất gói Phụ lục');
        } finally {
            setExportingJson(false);
        }
    };

    const handleExportExcel = async () => {
        setExporting(true);
        try {
            const activeSearch = searchText.trim() || debouncedSearch;
            const params = buildIcd10QueryParams(1, 50000, activeSearch, selectedChapter, filters, true);

            const res = await fetch(`${getBasePath()}/api/icd10?${params.toString()}`);
            if (!res.ok) {
                message.error('Không thể tải dữ liệu xuất Excel');
                return;
            }
            const result = (await res.json()) as Icd10ApiResponse;
            if (!result.data || result.data.length === 0) {
                message.warning('Không có dữ liệu để xuất!');
                return;
            }
            const dataToExport = result.data.map(item => ({
                'Mã Chương': item.ma_chuong || '',
                'Tên Chương': item.ten_chuong || '',
                'Mã Nhóm': item.ma_nhom || '',
                'Tên Nhóm': item.ten_nhom || '',
                'Mã Loại': item.ma_loai || '',
                'Tên Loại': item.ten_loai || '',
                'Mã Bệnh': item.ma_benh || '',
                'Tên Bệnh': item.ten_benh || '',
                'Mã Chi Tiết': item.ma_chi_tiet,
                'Tên Chi Tiết': item.ten_chi_tiet || '',
                'Ghi chú': item.ghi_chu || '',
                'Trạng thái': item.isActive ? 'Đang hiệu lực' : 'Hết hiệu lực',
                'Không được dùng làm bệnh chính': item.is_not_main_disease ? 'x' : '',
                'Không khuyến khích làm bệnh chính': item.not_recommended_main ? 'x' : '',
                'Mã không được sử dụng vì có mã cụ thể hơn': item.requires_more_specific ? 'x' : '',
                'Chỉ có ở Nữ giới': item.is_female_only ? 'x' : '',
                'Chỉ có ở Nam giới': item.is_male_only ? 'x' : '',
                'Chỉ cho nguyên nhân tử vong': item.is_death_cause_only ? 'x' : '',
                'Thuộc Phụ lục 01-TT01/2025': item.is_phu_luc_1_tt25 ? 'x' : '',
                'Điều kiện PL01-TT01/2025': item.dk_phu_luc_1_tt25 || '',
                'Thuộc Phụ lục 02-TT01/2025': item.is_phu_luc_2_tt25 ? 'x' : '',
                'Điều kiện PL02-TT01/2025': item.dk_phu_luc_2_tt25 || '',
                'Thuộc Phụ lục 03-TT01/2025': item.is_phu_luc_3_tt25 ? 'x' : '',
                'Điều kiện PL03-TT01/2025': item.dk_phu_luc_3_tt25 || '',
                'Thuộc Phụ lục 04-TT01/2025': item.is_phu_luc_4_tt25 ? 'x' : '',
                'Điều kiện PL04-TT01/2025': item.dk_phu_luc_4_tt25 || '',
            }));

            const worksheet = xlsx.utils.json_to_sheet(dataToExport);
            const workbook = xlsx.utils.book_new();
            xlsx.utils.book_append_sheet(workbook, worksheet, 'ICD10');
            xlsx.writeFile(workbook, `ICD10_Export_${new Date().getTime()}.xlsx`);
        } catch (error) {
            console.error('Lỗi khi xuất Excel', error);
            message.error('Lỗi khi xuất Excel');
        } finally {
            setExporting(false);
        }
    };

    const handleFilterChange = (key: keyof Icd10Filters, checked: boolean) => {
        setFilters(prev => ({ ...prev, [key]: checked }));
        setPage(1);
    };

    const columns: ColumnsType<Icd10Record> = [
        {
            title: 'Mã Bệnh',
            dataIndex: 'ma_chi_tiet',
            key: 'ma_chi_tiet',
            width: 110,
            render: (text: string) => <span className="font-bold text-blue-600">{text}</span>,
        },
        {
            title: 'Tên Bệnh',
            dataIndex: 'ten_chi_tiet',
            key: 'ten_chi_tiet',
            render: (text: string | null) => text || '—',
        },
        {
            title: 'Chương / Nhóm',
            key: 'group',
            width: 200,
            render: (_, record) => (
                <div className="text-xs text-slate-500">
                    <div className="font-semibold">{record.ma_chuong || '—'}</div>
                    <div className="truncate w-full" title={record.ten_nhom || ''}>
                        {record.ten_nhom || '—'}
                    </div>
                </div>
            ),
        },
        {
            title: 'Quy tắc Check XML & Phụ lục TT01/2025',
            key: 'rules',
            width: 340,
            render: (_, record) => (
                <Space orientation="vertical" size={4} className="w-full">
                    {record.is_not_main_disease && (
                        <Tag icon={<StopOutlined />} color="red" className="w-full truncate text-xs whitespace-normal h-auto py-1">
                            KHÔNG ĐƯỢC DÙNG LÀ BỆNH CHÍNH
                        </Tag>
                    )}
                    {record.not_recommended_main && (
                        <Tag icon={<WarningOutlined />} color="orange" className="w-full truncate text-xs whitespace-normal h-auto py-1">
                            KHÔNG KHUYẾN KHÍCH DÙNG LÀ BỆNH CHÍNH
                        </Tag>
                    )}
                    {record.requires_more_specific && (
                        <div className="w-full flex flex-col gap-1">
                            <Tag icon={<AlertOutlined />} color="magenta" className="w-full truncate text-xs whitespace-normal h-auto py-1">
                                MÃ KHÔNG ĐƯỢC SỬ DỤNG VÌ CÓ MÃ 4 HOẶC 5 KÝ TỰ CỤ THỂ HƠN
                            </Tag>
                            {record.valid_children && record.valid_children.length > 0 && (
                                <div className="text-[11px] text-slate-500 bg-slate-50 p-1.5 rounded border border-slate-100">
                                    <span className="font-semibold text-slate-700">Mã chi tiết hợp lệ: </span>
                                    <span className="text-blue-600 font-medium">{record.valid_children.join(', ')}</span>
                                </div>
                            )}
                        </div>
                    )}
                    {record.is_death_cause_only && (
                        <Tag icon={<InfoCircleOutlined />} color="purple" className="w-full truncate text-xs whitespace-normal h-auto py-1">
                            CHỈ DÙNG CHO NGUYÊN NHÂN TỬ VONG
                        </Tag>
                    )}
                    {record.is_female_only && (
                        <Tag icon={<WomanOutlined />} color="pink" className="w-full truncate text-xs whitespace-normal h-auto py-1">
                            CHỈ CÓ / CHỦ YẾU Ở NỮ GIỚI
                        </Tag>
                    )}
                    {record.is_male_only && (
                        <Tag icon={<ManOutlined />} color="blue" className="w-full truncate text-xs whitespace-normal h-auto py-1">
                            CHỈ CÓ / CHỦ YẾU Ở NAM GIỚI
                        </Tag>
                    )}
                    {renderAppendixTags(record, true)}
                </Space>
            ),
        },
    ];

    const { Sider, Content } = Layout;

    const modalHasNoWarning = selectedRecord
        ? !selectedRecord.is_not_main_disease &&
          !selectedRecord.not_recommended_main &&
          !selectedRecord.requires_more_specific &&
          !selectedRecord.is_death_cause_only &&
          !selectedRecord.is_female_only &&
          !selectedRecord.is_male_only &&
          !selectedRecord.is_phu_luc_1_tt25 &&
          !selectedRecord.is_phu_luc_2_tt25 &&
          !selectedRecord.is_phu_luc_3_tt25 &&
          !selectedRecord.is_phu_luc_4_tt25
        : false;

    const threeCharGroup = selectedRecord ? getThreeCharGroupDisplay(selectedRecord) : { code: '', name: '' };

    return (
        <Layout className="min-h-screen bg-slate-50">
            <Sider
                width={320}
                breakpoint="lg"
                collapsedWidth={0}
                theme="light"
                className="border-r border-slate-200 overflow-y-auto"
                style={{ height: '100vh', position: 'sticky', top: 0 }}
            >
                <div className="p-4 font-bold text-lg text-slate-800 border-b border-slate-100 flex items-center gap-2">
                    <BookOutlined className="text-blue-600" />
                    Chương Bệnh (ICD-10)
                </div>
                <Menu
                    mode="inline"
                    selectedKeys={selectedChapter ? [selectedChapter] : ['all']}
                    onClick={e => {
                        setSelectedChapter(e.key === 'all' ? null : e.key);
                        setPage(1);
                    }}
                    items={[
                        { key: 'all', label: 'Tất cả các chương' },
                        ...chapters
                            .filter((c): c is Icd10Chapter & { ma_chuong: string } => Boolean(c.ma_chuong))
                            .map(c => ({
                                key: c.ma_chuong,
                                label: (
                                    <div className="flex flex-col py-1">
                                        <span className="font-semibold text-xs text-blue-600">
                                            Chương {c.ma_chuong} {c.ma_nhom ? `(${c.ma_nhom})` : ''}
                                        </span>
                                        <span className="text-xs whitespace-normal leading-tight">{c.ten_chuong}</span>
                                    </div>
                                ),
                            })),
                    ]}
                />
            </Sider>
            <Content className="p-6 space-y-6">
                <div className="flex justify-between items-center bg-white p-6 rounded-2xl shadow-sm border border-slate-100">
                    <div className="flex items-center gap-4">
                        <div className="w-12 h-12 bg-blue-50 text-blue-600 rounded-xl flex items-center justify-center text-2xl">
                            <SearchOutlined />
                        </div>
                        <div>
                            <h1 className="text-2xl font-bold text-slate-800 mb-1">Tra cứu Danh mục ICD-10</h1>
                            <p className="text-slate-500 m-0">
                                Danh mục mã bệnh TT06/2026/TT-BYT & Đối chiếu Phụ lục 01–04 TT01/2025/TT-BYT (kèm Tình trạng, điều kiện)
                            </p>
                        </div>
                    </div>
                </div>

                <Card className="shadow-sm rounded-2xl overflow-hidden border-slate-100">
                    <div className="mb-6 space-y-4">
                        <Input
                            size="large"
                            placeholder="Tìm kiếm theo mã bệnh (VD: A00, E11.4) hoặc tên bệnh (VD: bệnh tả)..."
                            prefix={<SearchOutlined className="text-slate-400" />}
                            value={searchText}
                            onChange={e => setSearchText(e.target.value)}
                            className="max-w-[98%] rounded-lg"
                            allowClear
                        />

                        <div className="bg-slate-50 p-4 rounded-xl border border-slate-200">
                            <div className="flex justify-between items-center mb-3 flex-wrap gap-2">
                                <div className="text-sm font-semibold text-slate-700 flex items-center gap-2">
                                    <AlertOutlined className="text-orange-500" />
                                    Bộ lọc bắt lỗi XML (TT06) & Phụ lục TT01/2025/TT-BYT
                                </div>
                                <Space wrap size="small">
                                    {isAdmin && (
                                        <>
                                            <Tooltip title="Xuất toàn bộ 4 Phụ lục 01–04 kèm cột Tình trạng, điều kiện ra file JSON để đưa lên Server">
                                                <Button
                                                    icon={<CloudDownloadOutlined />}
                                                    loading={exportingJson}
                                                    onClick={handleExportAppendixJson}
                                                    size="small"
                                                >
                                                    Export Phụ lục (JSON)
                                                </Button>
                                            </Tooltip>
                                            <Tooltip title="Nạp file JSON đã Export từ Local để cập nhật 8 cột Phụ lục TT01/2025 lên DB hiện tại">
                                                <Button
                                                    type="primary"
                                                    icon={<CloudUploadOutlined />}
                                                    onClick={() => setIsSyncModalOpen(true)}
                                                    size="small"
                                                >
                                                    Import cập nhật Phụ lục
                                                </Button>
                                            </Tooltip>
                                        </>
                                    )}
                                    <Button
                                        type="primary"
                                        icon={<DownloadOutlined />}
                                        loading={exporting}
                                        onClick={handleExportExcel}
                                        className="bg-green-600 hover:bg-green-700 border-none shadow-sm"
                                        size="small"
                                    >
                                        Xuất Excel theo bộ lọc
                                    </Button>
                                </Space>
                            </div>
                            <Row gutter={[16, 12]}>
                                <Col xs={24} md={8}>
                                    <Checkbox
                                        checked={filters.is_not_main_disease}
                                        onChange={e => handleFilterChange('is_not_main_disease', e.target.checked)}
                                    >
                                        <span className="text-red-600">Không được dùng làm bệnh chính</span>
                                    </Checkbox>
                                </Col>
                                <Col xs={24} md={8}>
                                    <Checkbox
                                        checked={filters.not_recommended_main}
                                        onChange={e => handleFilterChange('not_recommended_main', e.target.checked)}
                                    >
                                        <span className="text-orange-500">Không khuyến khích làm bệnh chính</span>
                                    </Checkbox>
                                </Col>
                                <Col xs={24} md={8}>
                                    <Checkbox
                                        checked={filters.requires_more_specific}
                                        onChange={e => handleFilterChange('requires_more_specific', e.target.checked)}
                                    >
                                        <span className="text-fuchsia-600">Mã không được sử dụng vì có mã 4 hoặc 5 ký tự cụ thể hơn</span>
                                    </Checkbox>
                                </Col>
                                <Col xs={24} md={8}>
                                    <Checkbox
                                        checked={filters.is_female_only}
                                        onChange={e => handleFilterChange('is_female_only', e.target.checked)}
                                    >
                                        <span className="text-pink-600">Chỉ có ở Nữ giới</span>
                                    </Checkbox>
                                </Col>
                                <Col xs={24} md={8}>
                                    <Checkbox
                                        checked={filters.is_male_only}
                                        onChange={e => handleFilterChange('is_male_only', e.target.checked)}
                                    >
                                        <span className="text-blue-600">Chỉ có ở Nam giới</span>
                                    </Checkbox>
                                </Col>
                                <Col xs={24} md={8}>
                                    <Checkbox
                                        checked={filters.is_death_cause_only}
                                        onChange={e => handleFilterChange('is_death_cause_only', e.target.checked)}
                                    >
                                        <span className="text-purple-600">Chỉ cho nguyên nhân tử vong</span>
                                    </Checkbox>
                                </Col>
                                <Col xs={24} md={8}>
                                    <Tooltip title="DANH MỤC MỘT SỐ BỆNH ĐƯỢC KHÁM BỆNH, CHỮA BỆNH TẠI CƠ SỞ KHÁM BỆNH, CHỮA BỆNH CẤP CHUYÊN SÂU" placement="top">
                                        <Checkbox
                                            checked={filters.is_phu_luc_1_tt25}
                                            onChange={e => handleFilterChange('is_phu_luc_1_tt25', e.target.checked)}
                                        >
                                            <span className="text-emerald-600 font-semibold">Thuộc Phụ lục 01-TT01/2025</span>
                                        </Checkbox>
                                    </Tooltip>
                                </Col>
                                <Col xs={24} md={8}>
                                    <Tooltip title="DANH MỤC MỘT SỐ BỆNH ĐƯỢC KHÁM BỆNH, CHỮA BỆNH TẠI CƠ SỞ KHÁM BỆNH, CHỮA BỆNH CẤP CƠ BẢN" placement="top">
                                        <Checkbox
                                            checked={filters.is_phu_luc_2_tt25}
                                            onChange={e => handleFilterChange('is_phu_luc_2_tt25', e.target.checked)}
                                        >
                                            <span className="text-cyan-600 font-semibold">Thuộc Phụ lục 02-TT01/2025</span>
                                        </Checkbox>
                                    </Tooltip>
                                </Col>
                                <Col xs={24} md={8}>
                                    <Tooltip title="DANH MỤC MỘT SỐ BỆNH ĐƯỢC SỬ DỤNG PHIẾU CHUYỂN CƠ SỞ KHÁM BỆNH, CHỮA BỆNH CÓ GIÁ TRỊ SỬ DỤNG MỘT NĂM" placement="top">
                                        <Checkbox
                                            checked={filters.is_phu_luc_3_tt25}
                                            onChange={e => handleFilterChange('is_phu_luc_3_tt25', e.target.checked)}
                                        >
                                            <span className="text-purple-600 font-semibold">Thuộc Phụ lục 03-TT01/2025</span>
                                        </Checkbox>
                                    </Tooltip>
                                </Col>
                                <Col xs={24} md={8}>
                                    <Tooltip title="DANH MỤC MỘT SỐ BỆNH ĐƯỢC CHUYỂN CƠ SỞ KHÁM BỆNH, CHỮA BỆNH BẢO HIỂM Y TẾ CẤP BAN ĐẦU ĐỂ QUẢN LÝ" placement="top">
                                        <Checkbox
                                            checked={filters.is_phu_luc_4_tt25}
                                            onChange={e => handleFilterChange('is_phu_luc_4_tt25', e.target.checked)}
                                        >
                                            <span className="text-orange-600 font-semibold">Thuộc Phụ lục 04-TT01/2025</span>
                                        </Checkbox>
                                    </Tooltip>
                                </Col>
                                <Col xs={24} md={8}>
                                    <Tooltip title="Lọc các mã bệnh có quy định thêm ở cột Tình trạng, điều kiện trong các Phụ lục TT01/2025" placement="top">
                                        <Checkbox
                                            checked={filters.has_appendix_condition}
                                            onChange={e => handleFilterChange('has_appendix_condition', e.target.checked)}
                                        >
                                            <span className="text-amber-700 font-semibold">Có Tình trạng, điều kiện (TT01/2025)</span>
                                        </Checkbox>
                                    </Tooltip>
                                </Col>
                            </Row>
                        </div>
                    </div>

                    <Table<Icd10Record>
                        dataSource={data}
                        columns={columns}
                        rowKey="id"
                        loading={loading}
                        pagination={{
                            current: page,
                            pageSize: 50,
                            total: total,
                            showSizeChanger: false,
                            showTotal: t => `Tìm thấy ${t} mã bệnh`,
                            onChange: p => setPage(p),
                        }}
                        onRow={record => ({
                            onClick: () => {
                                setSelectedRecord(record);
                                setIsModalOpen(true);
                            },
                        })}
                        rowClassName="hover:bg-blue-50/50 cursor-pointer"
                        size="middle"
                    />

                    <Modal
                        title={<div className="text-xl font-bold text-slate-800">Chi tiết Mã bệnh: {selectedRecord?.ma_chi_tiet}</div>}
                        open={isModalOpen}
                        onCancel={() => setIsModalOpen(false)}
                        footer={null}
                        width={850}
                        centered
                    >
                        {selectedRecord && (
                            <>
                                <Descriptions bordered column={1} size="small" className="mt-4">
                                    <Descriptions.Item label={<span className="font-semibold text-slate-600">Mã bệnh (Chi tiết)</span>}>
                                        <span className="font-bold text-blue-600">{selectedRecord.ma_chi_tiet}</span>
                                    </Descriptions.Item>
                                    <Descriptions.Item label={<span className="font-semibold text-slate-600">Tên bệnh</span>}>
                                        {selectedRecord.ten_chi_tiet || '—'}
                                    </Descriptions.Item>
                                    <Descriptions.Item label={<span className="font-semibold text-slate-600">Chương</span>}>
                                        Chương {selectedRecord.ma_chuong || '—'}: {selectedRecord.ten_chuong || '—'}
                                    </Descriptions.Item>
                                    <Descriptions.Item label={<span className="font-semibold text-slate-600">Nhóm bệnh</span>}>
                                        {selectedRecord.ma_nhom || '—'}: {selectedRecord.ten_nhom || '—'}
                                    </Descriptions.Item>
                                    {selectedRecord.ma_loai && (
                                        <Descriptions.Item label={<span className="font-semibold text-slate-600">Loại bệnh</span>}>
                                            {selectedRecord.ma_loai}: {selectedRecord.ten_loai || '—'}
                                        </Descriptions.Item>
                                    )}
                                    <Descriptions.Item label={<span className="font-semibold text-slate-600">Mã nhóm 3 ký tự</span>}>
                                        {threeCharGroup.code || '—'}: {threeCharGroup.name || '—'}
                                    </Descriptions.Item>
                                    {selectedRecord.ghi_chu && (
                                        <Descriptions.Item label={<span className="font-semibold text-slate-600">Hướng dẫn mã hóa (WHO 2019)</span>}>
                                            <span className="text-slate-600 italic whitespace-pre-wrap">{selectedRecord.ghi_chu}</span>
                                        </Descriptions.Item>
                                    )}
                                    <Descriptions.Item label={<span className="font-semibold text-slate-600">Cảnh báo XML & Phụ lục TT01/2025</span>}>
                                        <Space orientation="vertical" size={6} className="w-full">
                                            {selectedRecord.is_not_main_disease && (
                                                <Tag icon={<StopOutlined />} color="red" className="whitespace-normal h-auto py-1">
                                                    KHÔNG ĐƯỢC DÙNG LÀ BỆNH CHÍNH
                                                </Tag>
                                            )}
                                            {selectedRecord.not_recommended_main && (
                                                <Tag icon={<WarningOutlined />} color="orange" className="whitespace-normal h-auto py-1">
                                                    KHÔNG KHUYẾN KHÍCH DÙNG LÀ BỆNH CHÍNH
                                                </Tag>
                                            )}
                                            {selectedRecord.requires_more_specific && (
                                                <div className="w-full flex flex-col gap-1">
                                                    <Tag icon={<AlertOutlined />} color="magenta" className="whitespace-normal h-auto py-1 w-max">
                                                        MÃ KHÔNG ĐƯỢC SỬ DỤNG VÌ CÓ MÃ 4 HOẶC 5 KÝ TỰ CỤ THỂ HƠN
                                                    </Tag>
                                                    {selectedRecord.valid_children && selectedRecord.valid_children.length > 0 && (
                                                        <div className="text-xs text-slate-500 bg-slate-50 p-2 rounded border border-slate-100 mt-1">
                                                            <span className="font-semibold text-slate-700">Các mã chi tiết hợp lệ có thể sử dụng thay thế: </span>
                                                            <span className="text-blue-600 font-semibold">{selectedRecord.valid_children.join(', ')}</span>
                                                        </div>
                                                    )}
                                                </div>
                                            )}
                                            {selectedRecord.is_death_cause_only && (
                                                <Tag icon={<InfoCircleOutlined />} color="purple" className="whitespace-normal h-auto py-1">
                                                    CHỈ DÙNG CHO NGUYÊN NHÂN TỬ VONG
                                                </Tag>
                                            )}
                                            {selectedRecord.is_female_only && (
                                                <Tag icon={<WomanOutlined />} color="pink" className="whitespace-normal h-auto py-1">
                                                    CHỈ CÓ / CHỦ YẾU Ở NỮ GIỚI
                                                </Tag>
                                            )}
                                            {selectedRecord.is_male_only && (
                                                <Tag icon={<ManOutlined />} color="blue" className="whitespace-normal h-auto py-1">
                                                    CHỈ CÓ / CHỦ YẾU Ở NAM GIỚI
                                                </Tag>
                                            )}
                                            {renderAppendixTags(selectedRecord, false)}
                                            {modalHasNoWarning && (
                                                <span className="text-slate-400 italic">Không có cảnh báo đặc biệt</span>
                                            )}
                                        </Space>
                                    </Descriptions.Item>
                                </Descriptions>

                                {selectedRecord.fullData && Object.keys(selectedRecord.fullData).length > 0 && (
                                    <div className="mt-6">
                                        <div className="text-sm font-bold text-slate-800 bg-slate-100 p-2 rounded-t-lg border border-b-0 border-slate-200">
                                            Thông tin gốc từ Excel (Đầy đủ các cột)
                                        </div>
                                        <div className="max-h-[400px] overflow-y-auto border border-slate-200 rounded-b-lg">
                                            <Descriptions bordered column={1} size="small" className="w-full">
                                                {Object.entries(selectedRecord.fullData).map(([key, value]) => (
                                                    <Descriptions.Item key={key} label={<span className="font-semibold text-slate-600 text-xs">{key}</span>}>
                                                        <span className="text-sm whitespace-pre-wrap">{String(value)}</span>
                                                    </Descriptions.Item>
                                                ))}
                                            </Descriptions>
                                        </div>
                                    </div>
                                )}
                            </>
                        )}
                    </Modal>

                    <AppendixSyncModal
                        isOpen={isSyncModalOpen}
                        onClose={() => setIsSyncModalOpen(false)}
                        onSuccess={() => setReloadKey(k => k + 1)}
                    />
                </Card>
            </Content>
        </Layout>
    );
}
