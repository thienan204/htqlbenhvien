'use client';

import React, { Suspense, useCallback, useEffect, useState } from 'react';
import {
    Alert,
    Badge,
    Button,
    Card,
    Col,
    Empty,
    Row,
    Select,
    Space,
    Spin,
    Tabs,
    Tag,
    Typography,
    message,
} from 'antd';
import {
    ApartmentOutlined,
    BarChartOutlined,
    CalendarOutlined,
    FileTextOutlined,
    PlusOutlined,
    ScanOutlined,
    TeamOutlined,
} from '@ant-design/icons';
import { useSearchParams } from 'next/navigation';
import DepartmentFormTab from './_components/DepartmentFormTab';
import ProgressAndReviewTab from './_components/ProgressAndReviewTab';
import PaperOcrImportTab from './_components/PaperOcrImportTab';
import NameMergeTab from './_components/NameMergeTab';
import SummaryAndCampaignTab from './_components/SummaryAndCampaignTab';
import type {
    CampaignDTO,
    CatalogSuggestionDTO,
    DepartmentOptionDTO,
    ProcurementDomain,
    ProcurementUserContextDTO,
    StaffOptionDTO,
} from '@/lib/annual-procurement/types';

const { Title, Text } = Typography;

interface DomainMetaClient {
    domain: ProcurementDomain;
    label: string;
    shortLabel: string;
    color: string;
    leadDeptCode: string;
    leadDeptName: string;
    defaultHospitalName: string;
    defaultLocationName: string;
    purposeSuggestions: string[];
    reasonSuggestions: string[];
    unitSuggestions: string[];
}

interface ContextResponse {
    domain: ProcurementDomain;
    domainMeta: DomainMetaClient;
    userContext: ProcurementUserContextDTO;
    departments: DepartmentOptionDTO[];
    staff: StaffOptionDTO[];
    catalogs: CatalogSuggestionDTO[];
    campaigns: CampaignDTO[];
}

function AnnualProcurementInner() {
    const searchParams = useSearchParams();
    const initialDomainParam = (searchParams.get('domain') || 'CNTT').toUpperCase() as ProcurementDomain;

    const [domain, setDomain] = useState<ProcurementDomain>(initialDomainParam);
    const [loading, setLoading] = useState(true);
    const [contextData, setContextData] = useState<ContextResponse | null>(null);
    const [selectedCampaignId, setSelectedCampaignId] = useState<string>('');
    const [activeTab, setActiveTab] = useState<string>('dept-form');
    const [refreshSignal, setRefreshSignal] = useState<number>(0);

    const fetchContext = useCallback(async (targetDomain: ProcurementDomain) => {
        setLoading(true);
        try {
            const res = await fetch(`/api/annual-procurement/context?domain=${encodeURIComponent(targetDomain)}`);
            if (!res.ok) {
                const err = await res.json();
                message.error(err.error || 'Không tải được dữ liệu dự trù');
                return;
            }
            const data = (await res.json()) as ContextResponse;
            setContextData(data);

            setSelectedCampaignId((prev) => {
                if (prev && data.campaigns.some((c) => c.id === prev)) return prev;
                const openOne = data.campaigns.find((c) => c.status === 'OPEN');
                return openOne?.id || data.campaigns[0]?.id || '';
            });
        } catch {
            message.error('Lỗi kết nối khi tải module dự trù');
        } finally {
            setLoading(false);
        }
    }, []);

    useEffect(() => {
        fetchContext(domain);
    }, [domain, fetchContext]);

    const handleQuickCreateDefaultCampaign = async () => {
        const nextYear = new Date().getFullYear() + 1;
        const res = await fetch('/api/annual-procurement/campaigns', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                asset_domain: domain,
                year: nextYear,
                campaignType: 'MAIN',
                title: `Dự trù thiết bị tin học năm ${nextYear} (Đợt chính thức)`,
                reportTitle: `DỰ TRÙ THIẾT BỊ TIN HỌC NĂM ${nextYear}`,
            }),
        });
        const data = await res.json();
        if (!res.ok) {
            message.error(data.error || 'Không thể mở đợt dự trù');
            return;
        }
        message.success(`Đã mở đợt dự trù năm ${nextYear}!`);
        await fetchContext(domain);
        setSelectedCampaignId(data.id);
    };

    if (loading && !contextData) {
        return (
            <div className="flex justify-center items-center py-20">
                <Spin size="large" tip="Đang tải dữ liệu Dự trù thiết bị hàng năm..." />
            </div>
        );
    }

    if (!contextData) {
        return (
            <Card className="m-4">
                <Empty description="Không có dữ liệu hoặc bạn chưa đăng nhập" />
            </Card>
        );
    }

    const { domainMeta, userContext, departments, staff, catalogs, campaigns } = contextData;
    const isAdmin = userContext.isGlobalAdmin || userContext.adminDomains.includes(domain);
    const activeCampaign = campaigns.find((c) => c.id === selectedCampaignId) || null;
    const bumpRefresh = () => setRefreshSignal((n) => n + 1);

    const tabItems = [
        {
            key: 'dept-form',
            label: (
                <Space size={6}>
                    <FileTextOutlined />
                    <span>Phiếu dự trù của Khoa</span>
                </Space>
            ),
            children: (
                <DepartmentFormTab
                    campaign={activeCampaign}
                    domainMeta={domainMeta}
                    isAdmin={isAdmin}
                    userMaKhoa={userContext.ma_khoa}
                    userName={userContext.name}
                    departments={departments}
                    staffList={staff}
                    catalogs={catalogs}
                    onSaved={bumpRefresh}
                />
            ),
        },
        ...(isAdmin
            ? [
                  {
                      key: 'progress',
                      label: (
                          <Space size={6}>
                              <TeamOutlined />
                              <span>Tiến độ & Tiếp nhận</span>
                          </Space>
                      ),
                      children: (
                          <ProgressAndReviewTab
                              campaign={activeCampaign}
                              leadDeptName={domainMeta.leadDeptName}
                              refreshSignal={refreshSignal}
                              onReviewed={bumpRefresh}
                          />
                      ),
                  },
                  {
                      key: 'paper-ocr',
                      label: (
                          <Space size={6}>
                              <ScanOutlined />
                              <span>Nhập từ Bản giấy (OCR / AI)</span>
                          </Space>
                      ),
                      children: (
                          <PaperOcrImportTab
                              campaign={activeCampaign}
                              leadDeptName={domainMeta.leadDeptName}
                              departments={departments}
                              catalogs={catalogs}
                              unitSuggestions={domainMeta.unitSuggestions}
                              purposeSuggestions={domainMeta.purposeSuggestions}
                              reasonSuggestions={domainMeta.reasonSuggestions}
                              onImported={() => {
                                  bumpRefresh();
                                  setActiveTab('progress');
                              }}
                          />
                      ),
                  },
                  {
                      key: 'merge-names',
                      label: (
                          <Space size={6}>
                              <ApartmentOutlined />
                              <span>Đồng nhất tên dự trù</span>
                          </Space>
                      ),
                      children: (
                          <NameMergeTab
                              campaign={activeCampaign}
                              catalogs={catalogs}
                              unitSuggestions={domainMeta.unitSuggestions}
                              refreshSignal={refreshSignal}
                              onMerged={bumpRefresh}
                          />
                      ),
                  },
                  {
                      key: 'summary',
                      label: (
                          <Space size={6}>
                              <BarChartOutlined />
                              <span>Tổng hợp & Quản lý Đợt</span>
                          </Space>
                      ),
                      children: (
                          <SummaryAndCampaignTab
                              domain={domain}
                              domainLabel={domainMeta.label}
                              leadDeptName={domainMeta.leadDeptName}
                              campaigns={campaigns}
                              activeCampaign={activeCampaign}
                              refreshSignal={refreshSignal}
                              onSelectCampaign={setSelectedCampaignId}
                              onCampaignsChanged={() => fetchContext(domain)}
                          />
                      ),
                  },
              ]
            : []),
    ];

    return (
        <div className="p-4 max-w-[1440px] mx-auto space-y-4">
            {/* Header module */}
            <Card size="small" className="shadow-xs border-slate-200">
                <Row gutter={[16, 12]} align="middle" justify="space-between">
                    <Col xs={24} lg={12}>
                        <Space direction="vertical" size={2}>
                            <Space wrap>
                                <Title level={4} className="m-0">
                                    {domainMeta.label}
                                </Title>
                                <Tag color={domainMeta.color}>{domainMeta.leadDeptName}</Tag>
                                {isAdmin && <Badge status="success" text="Quyền Quản trị / Tổng hợp" />}
                            </Space>
                            <Text type="secondary" className="text-xs">
                                Tài khoản: <b>{userContext.name}</b>
                                {userContext.ten_khoa ? ` — ${userContext.ten_khoa}` : ''}
                            </Text>
                        </Space>
                    </Col>

                    <Col xs={24} lg={12}>
                        <div className="flex items-center justify-end flex-wrap gap-2">
                            <Select
                                style={{ width: 210 }}
                                value={domain}
                                onChange={(val: ProcurementDomain) => {
                                    setDomain(val);
                                    setSelectedCampaignId('');
                                    setActiveTab('dept-form');
                                }}
                                options={[
                                    { value: 'CNTT', label: 'Thiết bị Tin học (CNTT)' },
                                    { value: 'VTYT', label: 'Vật tư - TBYT (Mở rộng)' },
                                    { value: 'HANH_CHINH', label: 'Hành chính Quản trị (Mở rộng)' },
                                ]}
                            />

                            <Select
                                style={{ width: 320 }}
                                value={selectedCampaignId || undefined}
                                placeholder="Chọn Đợt dự trù..."
                                suffixIcon={<CalendarOutlined />}
                                options={campaigns.map((c) => ({
                                    value: c.id,
                                    label: `[${c.year}] ${c.title} ${c.status === 'CLOSED' ? '(Đã đóng)' : ''}`,
                                }))}
                                onChange={(val) => setSelectedCampaignId(val)}
                            />
                        </div>
                    </Col>
                </Row>

                {campaigns.length === 0 && (
                    <Alert
                        className="mt-3"
                        type="info"
                        showIcon
                        message={`Chưa có đợt dự trù nào cho nhóm ${domainMeta.shortLabel}`}
                        description={
                            isAdmin
                                ? 'Bấm nút bên dưới để mở ngay đợt dự trù đầu tiên cho năm tới.'
                                : `Vui lòng liên hệ ${domainMeta.leadDeptName} để mở đợt dự trù.`
                        }
                        action={
                            isAdmin ? (
                                <Button
                                    type="primary"
                                    size="small"
                                    icon={<PlusOutlined />}
                                    onClick={handleQuickCreateDefaultCampaign}
                                >
                                    Mở đợt Năm {new Date().getFullYear() + 1} ngay
                                </Button>
                            ) : undefined
                        }
                    />
                )}
            </Card>

            {/* Tabs nghiệp vụ — dùng type="card" theo quy chuẩn UI dự án */}
            <Tabs
                type="card"
                activeKey={activeTab}
                onChange={setActiveTab}
                items={tabItems}
            />
        </div>
    );
}

export default function AnnualProcurementPage() {
    return (
        <Suspense
            fallback={
                <div className="flex justify-center items-center py-20">
                    <Spin size="large" />
                </div>
            }
        >
            <AnnualProcurementInner />
        </Suspense>
    );
}

