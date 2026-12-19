'use client';

import React, { useEffect, useState, Suspense } from 'react';
import {
    Alert,
    Button,
    Card,
    Checkbox,
    Col,
    Form,
    InputNumber,
    Modal,
    Radio,
    Row,
    Select,
    Space,
    Statistic,
    Tabs,
    Typography,
    message,
} from 'antd';
import {
    ApartmentOutlined,
    AuditOutlined,
    BarChartOutlined,
    ClearOutlined,
    DownloadOutlined,
    HistoryOutlined,
    PlusCircleOutlined,
    TeamOutlined,
    UploadOutlined,
} from '@ant-design/icons';
import { useSearchParams } from 'next/navigation';
import UploadAndFormTab, {
    CatalogOption,
    DeptOption,
    StaffOption,
    TeamOption,
} from './_components/UploadAndFormTab';
import SessionsHistoryTab, { SessionSummaryDTO } from './_components/SessionsHistoryTab';
import CatalogMergeTab from './_components/CatalogMergeTab';
import TeamsManagerTab from './_components/TeamsManagerTab';
import DepartmentProgressTab, { DepartmentProgressRow } from './_components/DepartmentProgressTab';
import StagingWorkspaceTab from './_components/StagingWorkspaceTab';
import DomainExcelExportModal from './_components/DomainExcelExportModal';

const { Title, Text } = Typography;

function AssetInventoryPageInner() {
    const searchParams = useSearchParams();
    const initialYearParam = Number(searchParams.get('year')) || 2026;

    const [activeTab, setActiveTab] = useState<string>('upload');
    const [loadingContext, setLoadingContext] = useState(true);
    const [loadingSessions, setLoadingSessions] = useState(false);

    const [isAdmin, setIsAdmin] = useState<boolean>(false);
    const [userMaKhoa, setUserMaKhoa] = useState<string | null>(null);
    const [userTenKhoa, setUserTenKhoa] = useState<string | null>(null);
    const [departments, setDepartments] = useState<DeptOption[]>([]);
    const [staffList, setStaffList] = useState<StaffOption[]>([]);
    const [availableYears, setAvailableYears] = useState<number[]>([2026, 2027]);

    const [selectedYear, setSelectedYear] = useState<number>(initialYearParam);
    const [selectedDept, setSelectedDept] = useState<string>('ALL');

    const [teams, setTeams] = useState<TeamOption[]>([]);
    const [catalogs, setCatalogs] = useState<CatalogOption[]>([]);
    const [sessions, setSessions] = useState<SessionSummaryDTO[]>([]);
    const [departmentProgress, setDepartmentProgress] = useState<DepartmentProgressRow[]>([]);
    const [focusedSessionId, setFocusedSessionId] = useState<string | null>(null);

    // Modal khởi tạo kỳ kiểm kê từ Thiết bị hoặc Năm trước
    const [generateModalOpen, setGenerateModalOpen] = useState(false);
    const [genLoading, setGenLoading] = useState(false);
    const [genYear, setGenYear] = useState<number>(2027);
    const [genSourceMode, setGenSourceMode] = useState<'EQUIPMENT' | 'PREVIOUS_YEAR'>('EQUIPMENT');
    const [genBatchCode, setGenBatchCode] = useState<'MAIN' | 'AFTER_CLEAN'>('MAIN');
    const [genScope, setGenScope] = useState<'ALL' | 'DEPARTMENT'>('ALL');
    const [genMaKhoa, setGenMaKhoa] = useState<string>('');
    const [genPrefillKk, setGenPrefillKk] = useState<boolean>(true);
    const [genOverwrite, setGenOverwrite] = useState<boolean>(false);
    const [domainExportModalOpen, setDomainExportModalOpen] = useState<boolean>(false);

    const fetchContext = async () => {
        setLoadingContext(true);
        try {
            const res = await fetch('/api/asset-inventory/context');
            if (res.ok) {
                const data = await res.json();
                const ctx = data.userContext || {};
                setIsAdmin(Boolean(ctx.isAdmin));
                setUserMaKhoa(ctx.ma_khoa || null);
                setUserTenKhoa(ctx.ten_khoa || null);
                setDepartments(data.departments || []);
                setStaffList(data.staff || []);
                setAvailableYears(data.availableYears || [2026, 2027]);

                if (!ctx.isAdmin && ctx.ma_khoa) {
                    setSelectedDept(ctx.ma_khoa);
                    setGenScope('DEPARTMENT');
                    setGenMaKhoa(ctx.ma_khoa);
                }
            }
        } catch {
            message.error('Lỗi tải thông tin hệ thống kiểm kê');
        } finally {
            setLoadingContext(false);
        }
    };

    const fetchTeamsAndCatalogs = async () => {
        try {
            const [teamRes, catRes] = await Promise.all([
                fetch('/api/asset-inventory/teams'),
                fetch('/api/asset-inventory/catalogs'),
            ]);
            if (teamRes.ok) setTeams(await teamRes.json());
            if (catRes.ok) setCatalogs(await catRes.json());
        } catch {
            // ignore
        }
    };

    const fetchSessionsAndProgress = async () => {
        setLoadingSessions(true);
        try {
            const params = new URLSearchParams();
            params.set('year', selectedYear === 0 ? 'ALL' : String(selectedYear));
            if (selectedDept && selectedDept !== 'ALL') {
                params.set('ma_khoa', selectedDept);
            }
            if (isAdmin) {
                params.set('include_departments', 'true');
            }
            const res = await fetch(`/api/asset-inventory/sessions?${params.toString()}`);
            if (res.ok) {
                const data = await res.json();
                setSessions(data.sessions || []);
                if (data.departmentProgress) {
                    setDepartmentProgress(data.departmentProgress);
                }
            }
        } catch {
            message.error('Lỗi tải danh sách kiểm kê');
        } finally {
            setLoadingSessions(false);
        }
    };

    useEffect(() => {
        fetchContext();
        fetchTeamsAndCatalogs();
    }, []);

    useEffect(() => {
        if (!loadingContext) {
            fetchSessionsAndProgress();
        }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [selectedYear, selectedDept, loadingContext, isAdmin]);

    const handleRefreshAll = () => {
        fetchTeamsAndCatalogs();
        fetchSessionsAndProgress();
    };

    const handleGenerateInventory = async () => {
        if (genScope === 'DEPARTMENT' && !genMaKhoa) {
            message.warning('Vui lòng chọn Khoa/Phòng');
            return;
        }
        setGenLoading(true);
        try {
            const res = await fetch('/api/asset-inventory/generate-from-equipment', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    inventory_year: genYear,
                    scope: genScope,
                    ma_khoa: genScope === 'DEPARTMENT' ? genMaKhoa : undefined,
                    source_mode: genSourceMode,
                    batch_code: genBatchCode,
                    prefill_kk: genPrefillKk,
                    overwrite: genOverwrite,
                }),
            });
            const data = await res.json();
            if (!res.ok) {
                message.error(data.error || 'Không thể khởi tạo kỳ kiểm kê');
                return;
            }
            message.success(data.message);
            setGenerateModalOpen(false);
            setSelectedYear(genYear);
            if (!availableYears.includes(genYear)) {
                setAvailableYears((prev) => [genYear, ...prev].sort((a, b) => b - a));
            }
            setActiveTab('sessions');
            handleRefreshAll();
        } catch {
            message.error('Lỗi kết nối khi khởi tạo kỳ kiểm kê');
        } finally {
            setGenLoading(false);
        }
    };

    // Tính KPI tổng hợp trên tập biên bản đang xem
    const effectiveYear = selectedYear > 0 ? selectedYear : 2026;
    const totalSummary = sessions.reduce(
        (acc, s) => {
            acc.items += s.summary.item_count;
            acc.totalQty += s.summary.kk_so_luong;
            acc.hcQty += s.summary.domain_counts.HANH_CHINH || 0;
            acc.cnttQty += s.summary.domain_counts.CNTT || 0;
            acc.vtytQty += s.summary.domain_counts.VTYT || 0;
            acc.totalVal += s.summary.kk_nguyen_gia;
            return acc;
        },
        { items: 0, totalQty: 0, hcQty: 0, cnttQty: 0, vtytQty: 0, totalVal: 0 }
    );

    const tabItems = [
        {
            key: 'upload',
            label: (
                <span>
                    <UploadOutlined className="mr-1" />
                    Upload Excel & Nhập liệu Khoa
                </span>
            ),
            children: (
                <UploadAndFormTab
                    selectedYear={effectiveYear}
                    selectedDept={selectedDept}
                    isAdmin={isAdmin}
                    departments={departments}
                    staffList={staffList}
                    teams={teams}
                    catalogs={catalogs}
                    onSavedSuccess={(savedId, savedYear) => {
                        if (savedYear && !availableYears.includes(savedYear)) {
                            setAvailableYears((prev) => [savedYear, ...prev].sort((a, b) => b - a));
                        }
                        if (selectedYear !== 0 && savedYear && savedYear !== selectedYear) {
                            setSelectedYear(savedYear);
                        }
                        handleRefreshAll();
                        setFocusedSessionId(savedId);
                        setActiveTab('sessions');
                    }}
                    onCatalogCreated={fetchTeamsAndCatalogs}
                />
            ),
        },
        {
            key: 'sessions',
            label: (
                <span>
                    <HistoryOutlined className="mr-1" />
                    Lịch sử Kiểm kê & Đồng bộ Thiết bị ({sessions.length})
                </span>
            ),
            children: (
                <SessionsHistoryTab
                    sessions={sessions}
                    loading={loadingSessions}
                    isAdmin={isAdmin}
                    catalogs={catalogs}
                    teams={teams}
                    focusedSessionId={focusedSessionId}
                    onClearFocus={() => setFocusedSessionId(null)}
                    onOpenDomainExport={() => setDomainExportModalOpen(true)}
                    onRefresh={handleRefreshAll}
                />
            ),
        },
        {
            key: 'staging',
            label: (
                <span>
                    <ClearOutlined className="mr-1" />
                    Bảng Tạm Chuẩn hóa & Đối chiếu
                </span>
            ),
            children: (
                <StagingWorkspaceTab
                    selectedYear={effectiveYear}
                    selectedDept={selectedDept}
                    isAdmin={isAdmin}
                    departments={departments}
                    catalogs={catalogs}
                    onCommittedToEquipment={handleRefreshAll}
                    onReloadCatalogs={fetchTeamsAndCatalogs}
                />
            ),
        },
        {
            key: 'catalogs',
            label: (
                <span>
                    <ApartmentOutlined className="mr-1" />
                    Chuẩn hóa & Gom Danh mục 42 Khoa
                </span>
            ),
            children: (
                <CatalogMergeTab
                    selectedYear={effectiveYear}
                    isAdmin={isAdmin}
                    onMerged={handleRefreshAll}
                />
            ),
        },
        {
            key: 'teams',
            label: (
                <span>
                    <TeamOutlined className="mr-1" />
                    Đoàn kiểm kê & Thành viên
                </span>
            ),
            children: (
                <TeamsManagerTab
                    selectedYear={effectiveYear}
                    isAdmin={isAdmin}
                    departments={departments}
                    staffList={staffList}
                    teams={teams}
                    onRefresh={handleRefreshAll}
                />
            ),
        },
        ...(isAdmin
            ? [
                  {
                      key: 'progress',
                      label: (
                          <span>
                              <BarChartOutlined className="mr-1" />
                              Tiến độ & Khóa sổ 42 Khoa
                          </span>
                      ),
                      children: (
                          <DepartmentProgressTab
                              selectedYear={effectiveYear}
                              isAdmin={isAdmin}
                              departmentProgress={departmentProgress}
                              loading={loadingSessions}
                              onInspectSession={(id) => {
                                  setFocusedSessionId(id);
                                  setActiveTab('sessions');
                              }}
                              onRefresh={handleRefreshAll}
                          />
                      ),
                  },
              ]
            : []),
    ];

    return (
        <div className="p-4 md:p-6 bg-slate-50 min-h-screen space-y-4">
            <Card size="small" className="shadow-sm border-slate-200">
                <div className="flex flex-wrap justify-between items-center gap-4">
                    <div>
                        <Space align="center">
                            <AuditOutlined className="text-2xl text-blue-600" />
                            <div>
                                <Title level={4} className="!mb-0 text-slate-800">
                                    Kiểm kê Tài sản & Trang thiết bị theo Khoa/Phòng
                                </Title>
                                <Text type="secondary">
                                    {isAdmin
                                        ? 'Quản lý kiểm kê 42 khoa phòng, gom danh mục chuẩn, khóa sổ theo năm và đồng bộ với Quản lý Thiết bị'
                                        : `Đơn vị đang đăng nhập: ${userTenKhoa || userMaKhoa || 'Khoa/Phòng'}`}
                                </Text>
                            </div>
                        </Space>
                    </div>

                    <Space wrap>
                        <Space>
                            <Text strong>Năm:</Text>
                            <Select
                                value={selectedYear}
                                className="w-36"
                                options={[
                                    { value: 0, label: 'Tất cả các năm' },
                                    ...availableYears.map((y) => ({ value: y, label: `Năm ${y}` })),
                                ]}
                                onChange={setSelectedYear}
                            />
                        </Space>

                        <Space>
                            <Text strong>Khoa/Phòng:</Text>
                            <Select
                                showSearch
                                optionFilterProp="label"
                                disabled={!isAdmin && !!userMaKhoa}
                                value={selectedDept}
                                className="w-64"
                                options={[
                                    ...(isAdmin ? [{ value: 'ALL', label: 'Tất cả 42 Khoa / Phòng' }] : []),
                                    ...departments.map((d) => ({
                                        value: d.ma_khoa,
                                        label: `${d.ten_khoa} (${d.ma_khoa})`,
                                    })),
                                ]}
                                onChange={setSelectedDept}
                            />
                        </Space>

                        <Button
                            icon={<DownloadOutlined />}
                            className="border-emerald-600 text-emerald-700"
                            onClick={() => setDomainExportModalOpen(true)}
                        >
                            Xuất Excel theo Mảng (42 Khoa)
                        </Button>

                        <Button
                            type="primary"
                            ghost
                            icon={<PlusCircleOutlined />}
                            onClick={() => {
                                setGenYear(selectedYear === 2026 ? 2027 : selectedYear);
                                setGenerateModalOpen(true);
                            }}
                        >
                            Khởi tạo kỳ mới (Từ Thiết bị / Năm trước)
                        </Button>
                    </Space>
                </div>
            </Card>

            <Row gutter={[12, 12]}>
                <Col xs={12} sm={8} md={4}>
                    <Card size="small" className="shadow-sm">
                        <Statistic title="Tổng đầu mục" value={totalSummary.items} />
                    </Card>
                </Col>
                <Col xs={12} sm={8} md={4}>
                    <Card size="small" className="shadow-sm">
                        <Statistic
                            title="Tổng SL thực tế"
                            value={totalSummary.totalQty}
                            styles={{ content: { color: '#1677ff', fontWeight: 700 } }}
                        />
                    </Card>
                </Col>
                <Col xs={8} sm={8} md={4}>
                    <Card size="small" className="shadow-sm">
                        <Statistic title="Hành chính / CCDC" value={totalSummary.hcQty} styles={{ content: { color: '#2563eb' } }} />
                    </Card>
                </Col>
                <Col xs={8} sm={8} md={4}>
                    <Card size="small" className="shadow-sm">
                        <Statistic title="Thiết bị CNTT" value={totalSummary.cnttQty} styles={{ content: { color: '#7c3aed' } }} />
                    </Card>
                </Col>
                <Col xs={8} sm={8} md={4}>
                    <Card size="small" className="shadow-sm">
                        <Statistic title="Vật tư - TBYT" value={totalSummary.vtytQty} styles={{ content: { color: '#059669' } }} />
                    </Card>
                </Col>
                <Col xs={24} sm={8} md={4}>
                    <Card size="small" className="shadow-sm">
                        <Statistic
                            title="Tổng Nguyên giá (KK)"
                            value={totalSummary.totalVal}
                            formatter={(val) => Number(val).toLocaleString('vi-VN')}
                        />
                    </Card>
                </Col>
            </Row>

            <Card size="small" className="shadow-sm border-slate-200">
                <Tabs
                    type="card"
                    activeKey={activeTab}
                    onChange={setActiveTab}
                    items={tabItems}
                />
            </Card>

            <Modal
                title="Khởi tạo Kỳ kiểm kê năm mới"
                open={generateModalOpen}
                onCancel={() => setGenerateModalOpen(false)}
                onOk={handleGenerateInventory}
                confirmLoading={genLoading}
                okText="Khởi tạo ngay"
                cancelText="Hủy"
            >
                <Alert
                    type="info"
                    showIcon
                    className="mb-3"
                    title="Tạo nhanh sổ kiểm kê từ tồn đầu năm / danh sách thiết bị đang quản lý"
                />
                <Form layout="vertical">
                    <Form.Item label="Năm kiểm kê mới" required>
                        <InputNumber
                            className="w-full"
                            min={2020}
                            max={2099}
                            value={genYear}
                            onChange={(v) => setGenYear(v || 2027)}
                        />
                    </Form.Item>
                    <Form.Item label="Nguồn dữ liệu đầu vào (đổ vào cột Sổ kế toán)">
                        <Radio.Group value={genSourceMode} onChange={(e) => setGenSourceMode(e.target.value)}>
                            <Space orientation="vertical">
                                <Radio value="EQUIPMENT">
                                    Từ Danh sách Thiết bị hiện tại (/equipment-management/list)
                                </Radio>
                                <Radio value="PREVIOUS_YEAR">
                                    Kế thừa số chốt kiểm kê năm trước ({genYear - 1})
                                </Radio>
                            </Space>
                        </Radio.Group>
                    </Form.Item>
                    <Form.Item label="Loại đợt kiểm kê">
                        <Radio.Group value={genBatchCode} onChange={(e) => setGenBatchCode(e.target.value)}>
                            <Space orientation="vertical">
                                <Radio value="MAIN">Kỳ kiểm kê chính của năm (MAIN)</Radio>
                                <Radio value="AFTER_CLEAN">
                                    Bản đối chiếu sau làm sạch (AFTER_CLEAN — không ghi đè bản gốc)
                                </Radio>
                            </Space>
                        </Radio.Group>
                    </Form.Item>
                    <Form.Item label="Phạm vi">
                        <Radio.Group value={genScope} onChange={(e) => setGenScope(e.target.value)}>
                            {isAdmin && <Radio value="ALL">Toàn viện</Radio>}
                            <Radio value="DEPARTMENT">1 Khoa / Phòng cụ thể</Radio>
                        </Radio.Group>
                    </Form.Item>
                    {genScope === 'DEPARTMENT' && (
                        <Form.Item label="Khoa / Phòng" required>
                            <Select
                                showSearch
                                optionFilterProp="label"
                                disabled={!isAdmin && !!userMaKhoa}
                                value={genMaKhoa || undefined}
                                placeholder="Chọn khoa..."
                                options={departments.map((d) => ({
                                    value: d.ma_khoa,
                                    label: `${d.ten_khoa} (${d.ma_khoa})`,
                                }))}
                                onChange={setGenMaKhoa}
                            />
                        </Form.Item>
                    )}
                    <div className="flex flex-col gap-2">
                        <Checkbox checked={genPrefillKk} onChange={(e) => setGenPrefillKk(e.target.checked)}>
                            Điền sẵn cột Kiểm kê bằng Sổ kế toán
                        </Checkbox>
                        <Checkbox checked={genOverwrite} onChange={(e) => setGenOverwrite(e.target.checked)}>
                            Ghi đè nếu khoa đã có biên bản chưa khóa sổ của năm {genYear}
                        </Checkbox>
                    </div>
                </Form>
            </Modal>

            <DomainExcelExportModal
                open={domainExportModalOpen}
                defaultYear={effectiveYear}
                defaultDept={selectedDept}
                isAdmin={isAdmin}
                availableYears={availableYears}
                departments={departments}
                onClose={() => setDomainExportModalOpen(false)}
            />
        </div>
    );
}

export default function AssetInventoryPage() {
    return (
        <Suspense fallback={<div className="p-6">Đang tải module Kiểm kê Tài sản...</div>}>
            <AssetInventoryPageInner />
        </Suspense>
    );
}

