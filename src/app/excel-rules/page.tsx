'use client';

import React, { useState, useEffect } from 'react';
import { Card, Button, message, Spin, Modal, Form, Input, Select, Checkbox, Row, Col, Space, Popconfirm, Tag, Switch, Upload, AutoComplete, Tabs, Radio, Alert, Divider } from 'antd';
import { PlusOutlined, DeleteOutlined, EditOutlined, SaveOutlined, UploadOutlined, ThunderboltOutlined } from '@ant-design/icons';
import { useSearchParams } from 'next/navigation';
import ExcelJS from 'exceljs';
import { createDuplicateRule, deleteDuplicateRule, getDuplicateRules, updateDuplicateRule } from '@/actions/duplicate-rules';
import {
    EXCEL_CATALOG_OPTIONS,
    EXCEL_OPERATOR_OPTIONS,
    EXCEL_ROW_RULE_PRESETS,
    ExcelRowCondition,
} from '@/lib/excelRowRuleEngine';
import { getCurrentUser, type UserPayload } from '@/actions/auth';
import { useRouter } from 'next/navigation';

interface DuplicateRule {
    id: string;
    ruleType?: string;
    ruleKind?: string;
    conditionLogic?: string;
    conditions?: ExcelRowCondition[] | null;
    errorMessage?: string | null;
    name: string;
    machineCols: string[];
    serviceCol?: string;
    startCol: string;
    endCol: string;
    ignoreMaMayMinusOne: boolean;
    active?: boolean;
    serviceValues?: string[];
    excludedServiceValues?: string[];
    ignoreIfSameField?: string;
    rateCol?: string;
    ignoredRates?: string[];
    minGapMinutes?: number;
    departmentExclusions?: any[];
    allowedOverlapGroups?: string[][];
}

const COMMON_EXCEL_COL_SUGGESTIONS = [
    'MA_MAY',
    'MA_DICH_VU',
    'TEN_DICH_VU',
    'MA_NHOM',
    'MA_KHOA',
    'MA_LK',
    'MA_BN',
    'NGAY_YL',
    'NGAY_TH_YL',
    'NGAY_KQ',
    'NGAY_VAO',
    'NGAY_RA',
    'TYLE_TT',
    'THANH_TIEN',
];

export default function ExcelRulesPage() {
    const [rules, setRules] = useState<DuplicateRule[]>([]);
    const [departments, setDepartments] = useState<any[]>([]);
    const [mau05Services, setMau05Services] = useState<any[]>([]);
    const [loading, setLoading] = useState(false);
    const [currentUser, setCurrentUser] = useState<UserPayload | null>(null);
    const [isModalOpen, setIsModalOpen] = useState(false);
    const [isDeptModalOpen, setIsDeptModalOpen] = useState(false);
    const [editingRule, setEditingRule] = useState<DuplicateRule | null>(null);
    const [sampleHeaders, setSampleHeaders] = useState<string[]>([]);
    const [uploadingSample, setUploadingSample] = useState(false);

    const router = useRouter();
    const [form] = Form.useForm();
    const [deptForm] = Form.useForm();

    const searchParams = useSearchParams();
    const defaultRuleType = searchParams.get('type') || 'EXCEL';

    const fetchRules = async () => {
        setLoading(true);
        try {
            const type = searchParams.get('type') || 'ALL';
            const res = await getDuplicateRules(type);
            if (res && res.success && res.data) {
                setRules(res.data as unknown as DuplicateRule[]);
            } else {
                message.error("Không thể tải danh sách quy tắc.");
            }
        } catch (error) {
            console.error("fetchRules failed:", error);
            message.error("Lỗi kết nối khi tải quy tắc.");
        } finally {
            setLoading(false);
        }
    };

    useEffect(() => {
        fetchRules();
        getCurrentUser().then(user => setCurrentUser(user));
        fetch('/api/departments')
            .then(res => res.json())
            .then(data => setDepartments(Array.isArray(data) ? data : []))
            .catch(console.error);
        fetch('/api/mau05-catalog')
            .then(res => res.json())
            .then(data => setMau05Services(Array.isArray(data) ? data.filter(item => item && item.MA_DICH_VU != null) : []))
            .catch(console.error);
    }, [searchParams]);

    const handleCreateRule = async (values: any) => {
        setLoading(true);
        const isRowCheck = values.ruleKind === 'ROW_CHECK';
        const res = await createDuplicateRule({
            ...values,
            ruleKind: values.ruleKind || 'TIME_OVERLAP',
            conditionLogic: values.conditionLogic || 'AND',
            conditions: isRowCheck ? (values.conditions || []) : null,
            errorMessage: isRowCheck ? (values.errorMessage || '') : null,
            machineCols: isRowCheck ? [] : (values.machineCols || []),
            startCol: isRowCheck ? '' : (values.startCol || ''),
            endCol: isRowCheck ? '' : (values.endCol || ''),
            ignoreMaMayMinusOne: values.ignoreMaMayMinusOne || false,
            active: values.active !== undefined ? values.active : true,
            ignoreIfSameField: values.ignoreIfSameField || '',
            rateCol: values.rateCol || '',
            ignoredRates: values.ignoredRates || [],
            minGapMinutes: values.minGapMinutes ? parseInt(String(values.minGapMinutes), 10) : 0,
            allowedOverlapGroups: values.allowedOverlapGroups || []
        });

        if (res.success) {
            message.success("Đã tạo quy tắc mới.");
            setIsModalOpen(false);
            form.resetFields();
            fetchRules();
        } else {
            message.error("Lỗi khi tạo quy tắc.");
        }
        setLoading(false);
    };

    const handleUpdateRule = async (values: any) => {
        if (!editingRule) return;
        setLoading(true);
        const isRowCheck = values.ruleKind === 'ROW_CHECK';
        const res = await updateDuplicateRule(editingRule.id, {
            ...values,
            ruleKind: values.ruleKind || 'TIME_OVERLAP',
            conditionLogic: values.conditionLogic || 'AND',
            conditions: isRowCheck ? (values.conditions || []) : null,
            errorMessage: isRowCheck ? (values.errorMessage || '') : null,
            machineCols: isRowCheck ? [] : (values.machineCols || []),
            startCol: isRowCheck ? '' : (values.startCol || ''),
            endCol: isRowCheck ? '' : (values.endCol || ''),
            ignoreMaMayMinusOne: values.ignoreMaMayMinusOne || false,
            ignoreIfSameField: values.ignoreIfSameField || '',
            rateCol: values.rateCol || '',
            ignoredRates: values.ignoredRates || [],
            minGapMinutes: values.minGapMinutes ? parseInt(String(values.minGapMinutes), 10) : 0,
            allowedOverlapGroups: values.allowedOverlapGroups || []
        });

        if (res.success) {
            message.success("Đã cập nhật quy tắc.");
            setIsModalOpen(false);
            setEditingRule(null);
            form.resetFields();
            fetchRules();
        } else {
            message.error("Lỗi khi cập nhật quy tắc.");
        }
        setLoading(false);
    };

    const handleDeleteRule = async (id: string) => {
        setLoading(true);
        const res = await deleteDuplicateRule(id);
        if (res.success) {
            message.success("Đã xóa quy tắc.");
            fetchRules();
        } else {
            message.error("Lỗi khi xóa quy tắc.");
        }
        setLoading(false);
    };

    const handleUploadSample = async (file: File) => {
        setUploadingSample(true);
        try {
            const wb = new ExcelJS.Workbook();
            const arrayBuffer = await file.arrayBuffer();
            await wb.xlsx.load(arrayBuffer);
            const ws = wb.worksheets[0];
            if (!ws) {
                message.error("File không có sheet nào!");
                return false;
            }
            
            const firstRow = ws.getRow(1);
            const headers: string[] = [];
            firstRow.eachCell((cell, colNumber) => {
                const val = cell.value?.toString().trim();
                if (val) headers.push(val);
            });
            
            if (headers.length === 0) {
                message.error("Không tìm thấy tên cột ở dòng đầu tiên!");
            } else {
                setSampleHeaders(headers);
                message.success(`Đã đọc được ${headers.length} cột từ file mẫu.`);
            }
        } catch (error) {
            console.error("Lỗi đọc file:", error);
            message.error("Không thể đọc file Excel!");
        } finally {
            setUploadingSample(false);
        }
        return false; // Prevent default upload behavior
    };

    const mergedHeaderSuggestions = Array.from(
        new Set([...(sampleHeaders || []), ...COMMON_EXCEL_COL_SUGGESTIONS])
    );

    const openCreateModal = () => {
        if (currentUser?.role !== 'ADMIN') {
            message.warning("Chỉ Quản trị viên mới được tạo quy tắc.");
            return;
        }
        setEditingRule(null);
        form.resetFields();
        form.setFieldsValue({
            ruleKind: 'TIME_OVERLAP',
            conditionLogic: 'AND',
            conditions: [{ colName: 'MA_MAY', operator: 'IS_EMPTY_OR_MINUS_ONE' }],
            ignoreMaMayMinusOne: false,
            active: true,
            ruleType: defaultRuleType,
            allowedOverlapGroups: []
        });
        setIsModalOpen(true);
    };

    const openEditModal = (rule: DuplicateRule) => {
        if (!currentUser) return;
        if (currentUser.role !== 'ADMIN' && currentUser.role !== 'KHOA') {
            message.warning("Bạn không có quyền cấu hình.");
            return;
        }
        setEditingRule(rule);
        
        if (currentUser.role === 'ADMIN') {
            form.setFieldsValue({
                ...rule,
                ruleKind: rule.ruleKind || 'TIME_OVERLAP',
                conditionLogic: rule.conditionLogic || 'AND',
                conditions: Array.isArray(rule.conditions) && rule.conditions.length > 0
                    ? rule.conditions
                    : [{ colName: 'MA_MAY', operator: 'IS_EMPTY_OR_MINUS_ONE' }],
            });
            setIsModalOpen(true);
        } else {
            const deptConfig = rule.departmentExclusions?.find((d: any) => d.department === currentUser.ma_khoa) || {
                department: currentUser.ma_khoa,
                includedServices: [],
                excludedServices: [],
                allowedOverlapGroups: []
            };
            deptForm.setFieldsValue(deptConfig);
            setIsDeptModalOpen(true);
        }
    };

    const handleDeptUpdateRule = async (values: any) => {
        if (!editingRule || !currentUser) return;
        setLoading(true);
        
        const newDeptExclusions = (editingRule.departmentExclusions || []).filter((d: any) => d.department !== currentUser.ma_khoa);
        newDeptExclusions.push({
            department: currentUser.ma_khoa,
            includedServices: values.includedServices || [],
            excludedServices: values.excludedServices || [],
            allowedOverlapGroups: values.allowedOverlapGroups || []
        });

        const res = await updateDuplicateRule(editingRule.id, {
            ...editingRule,
            conditions: Array.isArray(editingRule.conditions) ? editingRule.conditions : undefined,
            errorMessage: editingRule.errorMessage ?? undefined,
            departmentExclusions: newDeptExclusions
        });

        if (res.success) {
            message.success("Đã cập nhật cấu hình Khoa.");
            setIsDeptModalOpen(false);
            setEditingRule(null);
            fetchRules();
        } else {
            message.error("Lỗi cập nhật cấu hình.");
        }
        setLoading(false);
    };

    return (
        <div className="min-h-screen bg-slate-50 p-6 md:p-12">
            <div className="max-w-[98%] mx-auto space-y-8">
                <div className="flex justify-between items-center">
                    <div>
                        <h1 className="text-3xl font-black text-slate-800 tracking-tight">Cấu hình Quy tắc Excel</h1>
                        <p className="text-slate-500 font-medium">Quản lý các quy tắc kiểm tra trùng lặp cho file Excel</p>
                    </div>
                    {currentUser?.role === 'ADMIN' && (
                        <Button type="primary" icon={<PlusOutlined />} onClick={openCreateModal} className="bg-blue-600 hover:bg-blue-700 shadow-lg shadow-blue-200">
                            Thêm quy tắc mới
                        </Button>
                    )}
                </div>

                <div className="grid grid-cols-1 gap-6">
                    {loading && <div className="text-center py-12"><Spin size="large" /></div>}

                    {!loading && rules.map(rule => (
                        <Card key={rule.id} className="shadow-sm border-slate-200 hover:shadow-md transition-shadow relative overflow-hidden group">
                            <div className="absolute top-0 left-0 w-1 h-full bg-gradient-to-b from-cyan-500 to-blue-500"></div>
                            <div className="flex justify-between items-start">
                                <div className="space-y-2">
                                    <div className="flex items-center gap-2 flex-wrap">
                                        <h3 className="font-bold text-lg text-slate-800">{rule.name}</h3>
                                        <Tag color="blue">{rule.ruleType}</Tag>
                                        <Tag color={rule.ruleKind === 'ROW_CHECK' ? 'purple' : 'cyan'}>
                                            {rule.ruleKind === 'ROW_CHECK' ? 'Kiểm tra dòng / Danh mục' : 'Trùng thời gian'}
                                        </Tag>
                                        {rule.active === false ? <Tag color="default">Đã ẩn</Tag> : <Tag color="green">Hoạt động</Tag>}
                                    </div>
                                    {rule.ruleKind === 'ROW_CHECK' ? (
                                        <div className="text-sm text-slate-500 space-y-1">
                                            <p>
                                                <span className="font-semibold text-slate-700">Kết hợp ({rule.conditionLogic || 'AND'}):</span>{' '}
                                                {Array.isArray(rule.conditions) && rule.conditions.length > 0
                                                    ? rule.conditions.map((c, idx) => {
                                                        const opLabel = EXCEL_OPERATOR_OPTIONS.find(o => o.value === c.operator)?.label || c.operator;
                                                        const target = c.catalogKey || c.compareCol || c.value || (c.values?.join(', ')) || '';
                                                        return (
                                                            <Tag key={idx} color="geekblue" className="mr-1 mb-1">
                                                                {c.colName} [{opLabel}]{target ? ` → ${target}` : ''}
                                                            </Tag>
                                                        );
                                                    })
                                                    : 'Chưa cấu hình điều kiện'}
                                            </p>
                                            {rule.errorMessage && (
                                                <p className="text-rose-600"><span className="font-semibold">Thông báo lỗi:</span> {rule.errorMessage}</p>
                                            )}
                                        </div>
                                    ) : (
                                        <div className="text-sm text-slate-500 space-y-1">
                                            <p><span className="font-semibold text-slate-700">Cột định danh (Gộp nhóm):</span> {rule.machineCols.join(', ')}</p>
                                            <p><span className="font-semibold text-slate-700">Mốc thời gian:</span> {rule.startCol} - {rule.endCol}</p>
                                            {rule.serviceCol && <p><span className="font-semibold text-slate-700">Lọc theo dịch vụ:</span> {rule.serviceCol} {rule.serviceValues?.length ? `(${rule.serviceValues.join(', ')})` : ''}</p>}
                                            {rule.minGapMinutes ? <p><span className="font-semibold text-slate-700">Khoảng cách tối thiểu:</span> {rule.minGapMinutes} phút</p> : null}
                                            {rule.ignoreMaMayMinusOne && <p className="text-orange-600 italic">Caution: Bỏ qua nếu giá trị = -1</p>}
                                        </div>
                                    )}
                                </div>

                                <Space className="opacity-100 sm:opacity-0 group-hover:opacity-100 transition-opacity">
                                    {(currentUser?.role === 'ADMIN' || currentUser?.role === 'KHOA') && (
                                        <Button
                                            icon={<EditOutlined />}
                                            onClick={() => openEditModal(rule)}
                                            title={currentUser?.role === 'ADMIN' ? 'Sửa toàn bộ quy tắc' : 'Cấu hình dịch vụ của Khoa'}
                                        />
                                    )}
                                    {currentUser?.role === 'ADMIN' && (
                                        <Popconfirm title="Bạn có chắc chắn muốn xóa?" onConfirm={() => handleDeleteRule(rule.id)}>
                                            <Button danger icon={<DeleteOutlined />} />
                                        </Popconfirm>
                                    )}
                                </Space>
                            </div>
                        </Card>
                    ))}

                    {!loading && rules.length === 0 && (
                        <div className="text-center py-12 text-slate-400 bg-white rounded-xl border border-dashed border-slate-300">
                            Chưa có quy tắc nào. Hãy thêm mới!
                        </div>
                    )}
                </div>
            </div>

            <Modal
                title={editingRule ? "Chỉnh sửa Quy tắc" : "Tạo Quy tắc Mới"}
                open={isModalOpen}
                onCancel={() => setIsModalOpen(false)}
                footer={null}
                width={1000}
            >
                <Tabs type="card" 
                    defaultActiveKey="1"
                    items={[
                        {
                            key: '1',
                            label: 'Cấu hình',
                            children: (
                                <>
                                    <div className="mb-4 bg-slate-50 p-4 rounded-lg border border-slate-200 flex items-center justify-between">
                    <div>
                        <div className="font-semibold text-slate-700">Gợi ý tên cột (Tuỳ chọn)</div>
                        <div className="text-sm text-slate-500">Tải lên một file Excel mẫu để lấy danh sách tên cột có sẵn.</div>
                    </div>
                    <Upload
                        beforeUpload={handleUploadSample}
                        showUploadList={false}
                        accept=".xlsx, .xls"
                    >
                        <Button loading={uploadingSample} icon={<UploadOutlined />}>Tải File Mẫu</Button>
                    </Upload>
                </div>
                {sampleHeaders.length > 0 && (
                    <div className="mb-4 px-2 text-sm text-green-600 font-medium">
                        ✓ Đã nạp thành công {sampleHeaders.length} cột. Bạn có thể chọn tên cột từ danh sách sổ xuống.
                    </div>
                )}
                
                <Form
                    form={form}
                    layout="vertical"
                    onFinish={editingRule ? handleUpdateRule : handleCreateRule}
                    initialValues={{ ignoreMaMayMinusOne: false, active: true, ruleType: defaultRuleType }}
                >
                    <Form.Item
                        label="Tên Quy tắc"
                        name="name"
                        rules={[{ required: true, message: 'Vui lòng nhập tên quy tắc' }]}
                    >
                        <Input placeholder="Ví dụ: Kiểm tra trùng máy..." />
                    </Form.Item>
                    <Row gutter={16}>
                        <Col span={12}>
                            <Form.Item name="ruleType" label="Phân hệ / URL áp dụng (Rule Type)" help="VD: PTTT (cho /excel-check/pttt), GIUONG, XE-CAP-CUU">
                                <Input placeholder="Ví dụ: PTTT, GIUONG, XE-CAP-CUU" />
                            </Form.Item>
                        </Col>
                        <Col span={12}>
                            <Form.Item name="active" label="Trạng thái hoạt động" valuePropName="checked">
                                <Switch checkedChildren="Đang hoạt động" unCheckedChildren="Đã ẩn" />
                            </Form.Item>
                        </Col>
                    </Row>

                    <Form.Item name="ruleKind" label="Kiểu quy tắc kiểm tra Excel (Độc lập với XML /rules)">
                        <Radio.Group
                            optionType="button"
                            buttonStyle="solid"
                            options={[
                                { label: 'Kiểm tra Trùng thời gian (Khoảng giờ)', value: 'TIME_OVERLAP' },
                                { label: 'Kiểm tra Điều kiện / Danh mục theo dòng (MA_MAY, Mẫu 05/06...)', value: 'ROW_CHECK' },
                            ]}
                        />
                    </Form.Item>

                    <Form.Item noStyle shouldUpdate={(prev, cur) => prev.ruleKind !== cur.ruleKind}>
                        {({ getFieldValue }) => {
                            const currentKind = getFieldValue('ruleKind') || 'TIME_OVERLAP';
                            if (currentKind === 'ROW_CHECK') {
                                return (
                                    <div className="space-y-4 bg-purple-50/40 p-4 rounded-lg border border-purple-200 mb-4">
                                        <Alert
                                            type="info"
                                            showIcon
                                            title="Quy tắc kiểm tra dữ liệu từng dòng trên file Excel (Tách riêng, không ảnh hưởng /rules XML)"
                                            description="Hỗ trợ kết hợp nhiều cột (VD: MA_DICH_VU và MA_MAY). Nếu 1 ô chứa nhiều mã máy ngăn cách bởi ';' hoặc ',', bật tuỳ chọn tách mã để kiểm tra từng mã một."
                                        />

                                        <div className="flex flex-wrap items-center gap-2">
                                            <span className="text-xs font-semibold text-purple-800 flex items-center gap-1">
                                                <ThunderboltOutlined /> Điền nhanh mẫu gợi ý:
                                            </span>
                                            {EXCEL_ROW_RULE_PRESETS.map(preset => (
                                                <Button
                                                    key={preset.key}
                                                    size="small"
                                                    onClick={() => {
                                                        form.setFieldsValue({
                                                            name: preset.name,
                                                            conditionLogic: preset.conditionLogic,
                                                            conditions: preset.conditions,
                                                            errorMessage: preset.errorMessage,
                                                        });
                                                    }}
                                                >
                                                    {preset.title}
                                                </Button>
                                            ))}
                                        </div>

                                        <Form.Item
                                            name="conditionLogic"
                                            label="Cách kết hợp các điều kiện bên dưới để báo lỗi"
                                        >
                                            <Radio.Group
                                                options={[
                                                    { label: 'Thoả TẤT CẢ điều kiện (VÀ / AND)', value: 'AND' },
                                                    { label: 'Thoả ÍT NHẤT 1 điều kiện (HOẶC / OR)', value: 'OR' },
                                                ]}
                                            />
                                        </Form.Item>

                                        <Form.List name="conditions">
                                            {(fields, { add, remove }) => (
                                                <div className="space-y-3">
                                                    {fields.map(({ key, name, ...restField }, idx) => (
                                                        <Card key={key} size="small" className="bg-white border-purple-100">
                                                            <Row gutter={[10, 8]} align="middle">
                                                                <Col xs={24} md={7}>
                                                                    <Form.Item
                                                                        {...restField}
                                                                        name={[name, 'colName']}
                                                                        label={`Điều kiện #${idx + 1} - Cột Excel`}
                                                                        rules={[{ required: true, message: 'Chọn hoặc nhập tên cột' }]}
                                                                        className="mb-1"
                                                                    >
                                                                        <AutoComplete
                                                                            placeholder="VD: MA_MAY hoặc MA_DICH_VU"
                                                                            options={mergedHeaderSuggestions.map(h => ({ value: h, label: h }))}
                                                                            filterOption={(inputValue, option) =>
                                                                                option!.value.toUpperCase().indexOf(inputValue.toUpperCase()) !== -1
                                                                            }
                                                                        />
                                                                    </Form.Item>
                                                                </Col>
                                                                <Col xs={24} md={7}>
                                                                    <Form.Item
                                                                        {...restField}
                                                                        name={[name, 'operator']}
                                                                        label="Điều kiện / Phép kiểm tra"
                                                                        rules={[{ required: true, message: 'Chọn phép kiểm tra' }]}
                                                                        className="mb-1"
                                                                    >
                                                                        <Select
                                                                            options={EXCEL_OPERATOR_OPTIONS.map(o => ({ value: o.value, label: o.label }))}
                                                                        />
                                                                    </Form.Item>
                                                                </Col>
                                                                <Col xs={22} md={9}>
                                                                    <Form.Item noStyle shouldUpdate>
                                                                        {() => {
                                                                            const opVal = form.getFieldValue(['conditions', name, 'operator']);
                                                                            const meta = EXCEL_OPERATOR_OPTIONS.find(o => o.value === opVal);
                                                                            if (!meta) return null;
                                                                            if (meta.needsCatalog) {
                                                                                return (
                                                                                    <div className="space-y-1">
                                                                                        <Form.Item
                                                                                            {...restField}
                                                                                            name={[name, 'catalogKey']}
                                                                                            label="Chọn Danh mục đối chiếu"
                                                                                            rules={[{ required: true, message: 'Chọn danh mục' }]}
                                                                                            className="mb-1"
                                                                                        >
                                                                                            <Select
                                                                                                options={EXCEL_CATALOG_OPTIONS.map(c => ({ value: c.key, label: c.label }))}
                                                                                            />
                                                                                        </Form.Item>
                                                                                        <Form.Item
                                                                                            {...restField}
                                                                                            name={[name, 'splitTokens']}
                                                                                            valuePropName="checked"
                                                                                            initialValue={true}
                                                                                            className="mb-0"
                                                                                        >
                                                                                            <Checkbox className="text-xs">
                                                                                                Tách kiểm tra từng mã nếu có dấu &quot;;&quot; hoặc &quot;,&quot;
                                                                                            </Checkbox>
                                                                                        </Form.Item>
                                                                                    </div>
                                                                                );
                                                                            }
                                                                            if (meta.needsCompareCol) {
                                                                                return (
                                                                                    <Form.Item
                                                                                        {...restField}
                                                                                        name={[name, 'compareCol']}
                                                                                        label="So với Cột Excel"
                                                                                        rules={[{ required: true, message: 'Nhập cột so sánh' }]}
                                                                                        className="mb-1"
                                                                                    >
                                                                                        <AutoComplete
                                                                                            placeholder="VD: NGAY_TH_YL"
                                                                                            options={mergedHeaderSuggestions.map(h => ({ value: h, label: h }))}
                                                                                            filterOption={(inputValue, option) =>
                                                                                                option!.value.toUpperCase().indexOf(inputValue.toUpperCase()) !== -1
                                                                                            }
                                                                                        />
                                                                                    </Form.Item>
                                                                                );
                                                                            }
                                                                            if (meta.needsValuesList) {
                                                                                return (
                                                                                    <Form.Item
                                                                                        {...restField}
                                                                                        name={[name, 'values']}
                                                                                        label="Danh sách giá trị"
                                                                                        rules={[{ required: true, message: 'Nhập ít nhất 1 giá trị' }]}
                                                                                        className="mb-1"
                                                                                    >
                                                                                        <Select mode="tags" placeholder="Nhập giá trị rồi nhấn Enter..." />
                                                                                    </Form.Item>
                                                                                );
                                                                            }
                                                                            if (meta.needsValue) {
                                                                                return (
                                                                                    <Form.Item
                                                                                        {...restField}
                                                                                        name={[name, 'value']}
                                                                                        label="Giá trị đối chiếu"
                                                                                        rules={[{ required: true, message: 'Nhập giá trị' }]}
                                                                                        className="mb-1"
                                                                                    >
                                                                                        <Input placeholder="VD: -1" />
                                                                                    </Form.Item>
                                                                                );
                                                                            }
                                                                            return <div className="text-xs text-slate-400 pt-5">Không cần tham số phụ</div>;
                                                                        }}
                                                                    </Form.Item>
                                                                </Col>
                                                                <Col xs={2} md={1} className="flex justify-end pt-4">
                                                                    <Button type="text" danger icon={<DeleteOutlined />} onClick={() => remove(name)} />
                                                                </Col>
                                                            </Row>
                                                        </Card>
                                                    ))}
                                                    <Button
                                                        type="dashed"
                                                        block
                                                        icon={<PlusOutlined />}
                                                        onClick={() => add({ colName: '', operator: 'IS_EMPTY_OR_MINUS_ONE' })}
                                                    >
                                                        Thêm điều kiện cột Excel
                                                    </Button>
                                                </div>
                                            )}
                                        </Form.List>

                                        <Form.Item
                                            name="errorMessage"
                                            label="Thông báo lỗi hiển thị trên dòng vi phạm (Tuỳ chọn)"
                                            help="Có thể chèn giá trị cột bằng ngoặc nhọn: {MA_MAY}, {MA_DICH_VU}, {TEN_DICH_VU}, {INVALID_TOKENS}"
                                        >
                                            <Input placeholder="VD: Mã máy [{MA_MAY}] của DV {MA_DICH_VU} không thuộc Mẫu 06/TB" />
                                        </Form.Item>
                                    </div>
                                );
                            }

                            return (
                                <>
                    <Row gutter={16}>
                        <Col span={24}>
                            <div className="bg-blue-50 p-3 mb-4 rounded border border-blue-100 text-blue-700 text-sm">
                                Nhập chính xác tên cột trong file Excel (Case-sensitive)
                            </div>
                        </Col>
                        <Col span={24}>
                            <Form.Item
                                label="Cột Định danh (Machine)"
                                name="machineCols"
                                rules={[{ required: true, message: 'Nhập ít nhất 1 cột' }]}
                            >
                                <Select mode="tags" placeholder="Nhập tên cột rồi ấn Enter hoặc chọn từ danh sách..." options={mergedHeaderSuggestions.map(h => ({ value: h, label: h }))} />
                            </Form.Item>
                        </Col>
                        <Col span={12}>
                            <Form.Item label="Cột Bắt đầu (Start Time)" name="startCol" rules={[{ required: true }]}>
                                <AutoComplete
                                    placeholder="VD: NGAY_VAO"
                                    options={mergedHeaderSuggestions.map(h => ({ value: h, label: h }))}
                                    filterOption={(inputValue, option) =>
                                        option!.value.toUpperCase().indexOf(inputValue.toUpperCase()) !== -1
                                    }
                                />
                            </Form.Item>
                        </Col>
                        <Col span={12}>
                            <Form.Item label="Cột Kết thúc (End Time)" name="endCol" rules={[{ required: true }]}>
                                <AutoComplete
                                    placeholder="VD: NGAY_RA"
                                    options={mergedHeaderSuggestions.map(h => ({ value: h, label: h }))}
                                    filterOption={(inputValue, option) =>
                                        option!.value.toUpperCase().indexOf(inputValue.toUpperCase()) !== -1
                                    }
                                />
                            </Form.Item>
                        </Col>
                        <Col span={12}>
                            <Form.Item label="Cột Dịch vụ (Tùy chọn)" name="serviceCol">
                                <AutoComplete
                                    placeholder="VD: MA_DICH_VU"
                                    options={mergedHeaderSuggestions.map(h => ({ value: h, label: h }))}
                                    filterOption={(inputValue, option) =>
                                        option!.value.toUpperCase().indexOf(inputValue.toUpperCase()) !== -1
                                    }
                                />
                            </Form.Item>
                        </Col>
                        <Col span={12}>
                            <Form.Item label="Giá trị Dịch vụ (Bao gồm)" name="serviceValues">
                                <Select 
                                    mode="tags" 
                                    placeholder="Nhập hoặc chọn mã dịch vụ từ danh mục..." 
                                    showSearch
                                    optionFilterProp="label"
                                    options={mau05Services.map(s => ({ value: s.MA_DICH_VU, label: s.MA_DICH_VU + ' - ' + s.TEN_DICH_VU }))}
                                    style={{ width: '100%' }}
                                />
                            </Form.Item>
                        </Col>
                        <Col span={24}>
                            <Form.Item label="Giá trị Dịch vụ (Loại trừ chung)" name="excludedServiceValues">
                                <Select 
                                    mode="tags" 
                                    placeholder="Nhập hoặc chọn mã dịch vụ cần loại trừ..." 
                                    showSearch
                                    optionFilterProp="label"
                                    options={mau05Services.map(s => ({ value: s.MA_DICH_VU, label: s.MA_DICH_VU + ' - ' + s.TEN_DICH_VU }))}
                                    style={{ width: '100%' }}
                                />
                            </Form.Item>
                        </Col>
                        
                        <Col span={24}>
                            <Form.List name="departmentExclusions">
                                {(fields, { add, remove }) => (
                                    <div className="bg-white border rounded p-4 mb-4 shadow-sm">
                                        <div className="font-semibold text-slate-700 mb-2">Loại trừ Dịch vụ riêng biệt theo Khoa/Phòng</div>
                                        <div className="text-xs text-slate-500 mb-4">
                                            Nếu tài khoản đăng nhập thuộc Khoa này, danh sách dịch vụ dưới đây sẽ được gộp chung với danh sách loại trừ chung.
                                        </div>
                                        {fields.length > 0 && (
                                            <Row gutter={8} className="font-semibold text-slate-600 mb-2 px-2 hidden md:flex text-sm">
                                                <Col span={6}>Khoa / Phòng</Col>
                                                <Col span={9}>Dịch vụ được phép (Chỉ kiểm tra các DV này)</Col>
                                                <Col span={8}>Dịch vụ loại trừ (Bỏ qua các DV này)</Col>
                                                <Col span={1}></Col>
                                            </Row>
                                        )}
                                        {fields.map(({ key, name, ...restField }) => (
                                            <Row gutter={8} key={key} className="items-start mb-2 bg-slate-50 p-2 rounded border border-slate-100">
                                                <Col span={6}>
                                                    <Form.Item
                                                        {...restField}
                                                        name={[name, 'department']}
                                                        rules={[{ required: true, message: 'Chọn Khoa' }]}
                                                        className="mb-0"
                                                    >
                                                        <Select
                                                            placeholder="Chọn Khoa/Phòng"
                                                            showSearch
                                                            optionFilterProp="label"
                                                            options={departments.map(d => ({ value: d.ma_khoa, label: d.ten_khoa }))}
                                                        />
                                                    </Form.Item>
                                                </Col>
                                                <Col span={9}>
                                                    <Form.Item
                                                        {...restField}
                                                        name={[name, 'includedServices']}
                                                        className="mb-0"
                                                    >
                                                        <Select 
                                                            mode="tags" 
                                                            placeholder="Mặc định: Tất cả" 
                                                            showSearch
                                                            optionFilterProp="label"
                                                            options={mau05Services.map(s => ({ value: s.MA_DICH_VU, label: s.MA_DICH_VU + ' - ' + s.TEN_DICH_VU }))}
                                                            maxTagCount="responsive"
                                                        />
                                                    </Form.Item>
                                                </Col>
                                                <Col span={8}>
                                                    <Form.Item
                                                        {...restField}
                                                        name={[name, 'excludedServices']}
                                                        className="mb-0"
                                                    >
                                                        <Select 
                                                            mode="tags" 
                                                            placeholder="Không loại trừ" 
                                                            showSearch
                                                            optionFilterProp="label"
                                                            options={mau05Services.map(s => ({ value: s.MA_DICH_VU, label: s.MA_DICH_VU + ' - ' + s.TEN_DICH_VU }))}
                                                            maxTagCount="responsive"
                                                        />
                                                    </Form.Item>
                                                </Col>
                                                <Col span={1} className="flex justify-end items-center mt-1">
                                                    <Button type="text" danger icon={<DeleteOutlined />} onClick={() => remove(name)} />
                                                </Col>
                                            </Row>
                                        ))}
                                        <Button type="dashed" onClick={() => add()} block icon={<PlusOutlined />} className="mt-2 text-blue-600 border-blue-200 bg-blue-50 hover:bg-blue-100">
                                            Thêm Khoa ngoại trừ
                                        </Button>
                                    </div>
                                )}
                            </Form.List>
                        </Col>
                    </Row>

                    <Row gutter={16}>
                        <Col span={24}>
                            <Form.Item name="ignoreMaMayMinusOne" valuePropName="checked">
                                <Checkbox>Bỏ qua nếu giá trị định danh = -1</Checkbox>
                            </Form.Item>
                        </Col>
                        <Col span={12}>
                            <Form.Item label="Giá trị cần bỏ qua nếu trùng (Tuỳ chọn)" name="ignoreIfSameField">
                                <AutoComplete
                                    placeholder="VD: MA_BN (Bỏ qua báo lỗi nếu chung giá trị)"
                                    options={mergedHeaderSuggestions.map(h => ({ value: h, label: h }))}
                                    filterOption={(inputValue, option) =>
                                        option!.value.toUpperCase().indexOf(inputValue.toUpperCase()) !== -1
                                    }
                                />
                            </Form.Item>
                        </Col>
                        <Col span={12}>
                            <Form.Item label="Khoảng cách tối thiểu giữa 2 DV (Phút)" name="minGapMinutes">
                                <Input type="number" min={0} placeholder="VD: 1, 5, 10..." />
                            </Form.Item>
                        </Col>
                        <Col span={12}>
                            <Form.Item 
                                label="Cột Tỷ lệ (Tùy chọn - Dành cho Giường nằm ghép)" 
                                name="rateCol"
                                tooltip="Tên cột chứa tỷ lệ dịch vụ / tỷ lệ thanh toán trong file Excel (VD: TYLE_TT, TYLE_DV, TYLE_TT_BH)"
                            >
                                <AutoComplete
                                    placeholder="VD: TYLE_TT hoặc TYLE_DV"
                                    options={mergedHeaderSuggestions.map(h => ({ value: h, label: h }))}
                                    filterOption={(inputValue, option) =>
                                        option!.value.toUpperCase().indexOf(inputValue.toUpperCase()) !== -1
                                    }
                                />
                            </Form.Item>
                        </Col>
                        <Col span={12}>
                            <Form.Item 
                                label="Tỷ lệ dịch vụ bỏ qua nếu trùng (Nằm ghép)" 
                                name="ignoredRates"
                                tooltip="Nhập các tỷ lệ phần trăm (VD: 50 cho ghép 2, 30 hoặc 33 cho ghép 3) rồi ấn Enter. Chỉ bỏ qua khi tổng tỷ lệ giường của các bệnh nhân khác nhau <= 100%."
                            >
                                <Select
                                    mode="tags"
                                    placeholder="Nhập tỷ lệ (VD: 50, 30, 33...) rồi ấn Enter"
                                    options={[
                                        { value: '50', label: '50% (Ghép 2 người)' },
                                        { value: '30', label: '30% (Ghép 3 người trở lên)' },
                                        { value: '33', label: '33% (Ghép 3 người - 1/3)' }
                                    ]}
                                    style={{ width: '100%' }}
                                />
                            </Form.Item>
                        </Col>
                    </Row>

                    <Form.Item label="Danh sách Nhóm dịch vụ ĐƯỢC PHÉP chồng thời gian chung" className="mt-4 bg-slate-50 p-4 rounded-lg border border-slate-200">
                        <Form.List name="allowedOverlapGroups">
                            {(fields, { add, remove }) => (
                                <>
                                    {fields.map(({ key, name, ...restField }, index) => (
                                        <div key={key} className="flex gap-2 items-start mb-3">
                                            <div className="flex-1">
                                                <Form.Item
                                                    {...restField}
                                                    name={name}
                                                    noStyle
                                                >
                                                    <Select
                                                        mode="tags"
                                                        placeholder="Chọn nhiều mã dịch vụ..."
                                                        showSearch
                                                        optionFilterProp="label"
                                                        options={mau05Services.map(s => ({ value: s.MA_DICH_VU, label: s.MA_DICH_VU + ' - ' + s.TEN_DICH_VU }))}
                                                        style={{ width: '100%' }}
                                                    />
                                                </Form.Item>
                                            </div>
                                            <Button type="text" danger icon={<DeleteOutlined />} onClick={() => remove(name)} />
                                        </div>
                                    ))}
                                    <Button type="dashed" onClick={() => add()} block icon={<PlusOutlined />}>
                                        Thêm Nhóm (Các dịch vụ trong cùng 1 nhóm sẽ được phép trùng nhau)
                                    </Button>
                                </>
                            )}
                        </Form.List>
                    </Form.Item>
                                </>
                            );
                        }}
                    </Form.Item>

                    <div className="flex justify-end gap-2 mt-4">
                        <Button onClick={() => setIsModalOpen(false)}>Hủy</Button>
                        <Button type="primary" htmlType="submit" icon={<SaveOutlined />}>
                            {editingRule ? "Cập nhật" : "Lưu Quy tắc"}
                        </Button>
                    </div>
                </Form>
                                </>
                            )
                        },
                        {
                            key: '2',
                            label: 'Hướng dẫn chi tiết',
                            children: (
                                <div className="p-5 bg-white rounded-lg text-slate-700 leading-relaxed text-[15px]">
                                    <h3 className="text-xl font-bold mb-4 text-blue-600">Hướng dẫn cấu hình Quy tắc Excel</h3>
                                    <ul className="list-disc pl-5 space-y-3">
                                        <li><b className="text-slate-800">Loại quy tắc:</b> Chọn "Quy tắc Excel Thường" hoặc "Quy tắc Phẫu thuật - Thủ thuật" tùy vào loại file cần quét.</li>
                                        <li><b className="text-slate-800">Cột Định danh (Machine):</b> Tên cột dùng để gom nhóm dữ liệu (ví dụ: MA_MAY, TT_CHINH). Hệ thống sẽ tìm tất cả các dòng có chung giá trị định danh này để kiểm tra xem chúng có bị trùng lặp thời gian hay không.</li>
                                        <li><b className="text-slate-800">Cột Bắt đầu & Kết thúc:</b> Nhập <b>chính xác</b> tên cột chứa dữ liệu thời gian trong file Excel của bạn (phân biệt chữ hoa/thường).</li>
                                        <li><b className="text-slate-800">Cột Dịch vụ (Tùy chọn):</b> Nếu nhập tên cột chứa Mã/Tên dịch vụ, bạn có thể thiết lập thêm <i>Giá trị Bao gồm</i> (chỉ quét các dịch vụ này) hoặc <i>Loại trừ chung</i> (không quét các dịch vụ này).</li>
                                        <li><b className="text-slate-800">Loại trừ theo Khoa:</b> Dành riêng cho các tài khoản cấp Khoa. Mỗi khoa có thể tự định nghĩa thêm danh sách các dịch vụ ngoại lệ mà không làm ảnh hưởng đến cấu hình chung của toàn viện.</li>
                                        <li><b className="text-slate-800">Bỏ qua nếu giá trị = -1:</b> Nếu tích chọn, mọi bản ghi có giá trị định danh là <code>-1</code> hoặc rỗng (null) sẽ được bỏ qua, không bị hệ thống báo lỗi trùng lặp.</li>
                                        <li><b className="text-slate-800">Bỏ qua nếu cùng chung giá trị (Tùy chọn):</b> Nếu 2 bản ghi có cùng một giá trị ở cột này (ví dụ cùng MABENHNHAN), hệ thống sẽ bỏ qua và không báo lỗi trùng lặp giữa chúng.</li>
                                    </ul>
                                </div>
                            )
                        }
                    ]}
                />
            </Modal>
            <Modal
                title={`Cấu hình Khoa: ${editingRule?.name || ''}`}
                open={isDeptModalOpen}
                onCancel={() => setIsDeptModalOpen(false)}
                footer={null}
                width={800}
            >
                <div className="mb-4 text-sm text-slate-500 bg-blue-50 p-3 rounded border border-blue-100">
                    <strong>Lưu ý:</strong> Nếu "Dịch vụ được phép" có dữ liệu, quy tắc này sẽ CHỈ áp dụng quét lỗi trên các dịch vụ đó. Nếu bỏ trống, quy tắc sẽ áp dụng cho toàn bộ dịch vụ.
                </div>
                <Form
                    form={deptForm}
                    layout="vertical"
                    onFinish={handleDeptUpdateRule}
                >
                    <Form.Item
                        name="includedServices"
                        label={<span className="font-semibold text-green-700">Dịch vụ được phép (Chỉ kiểm tra trùng các dịch vụ này)</span>}
                    >
                        <Select 
                            mode="tags" 
                            placeholder="Nhập hoặc chọn mã dịch vụ từ danh mục..." 
                            showSearch
                            optionFilterProp="label"
                            options={mau05Services.map(s => ({ value: s.MA_DICH_VU, label: s.MA_DICH_VU + ' - ' + s.TEN_DICH_VU }))}
                            style={{ width: '100%' }}
                        />
                    </Form.Item>
                    
                    <Form.Item
                        name="excludedServices"
                        label={<span className="font-semibold text-red-700">Dịch vụ loại trừ (Bỏ qua kiểm tra trùng)</span>}
                    >
                        <Select 
                            mode="tags" 
                            placeholder="Nhập hoặc chọn mã dịch vụ cần loại trừ..." 
                            showSearch
                            optionFilterProp="label"
                            options={mau05Services.map(s => ({ value: s.MA_DICH_VU, label: s.MA_DICH_VU + ' - ' + s.TEN_DICH_VU }))}
                            style={{ width: '100%' }}
                        />
                    </Form.Item>

                    <Form.Item label="Danh sách Nhóm dịch vụ ĐƯỢC PHÉP chồng thời gian (Áp dụng riêng Khoa)" className="mt-4 bg-slate-50 p-4 rounded-lg border border-slate-200">
                        <Form.List name="allowedOverlapGroups">
                            {(fields, { add, remove }) => (
                                <>
                                    {fields.map(({ key, name, ...restField }, index) => (
                                        <div key={key} className="flex gap-2 items-start mb-3">
                                            <div className="flex-1">
                                                <Form.Item
                                                    {...restField}
                                                    name={name}
                                                    noStyle
                                                >
                                                    <Select
                                                        mode="tags"
                                                        placeholder="Chọn nhiều mã dịch vụ..."
                                                        showSearch
                                                        optionFilterProp="label"
                                                        options={mau05Services.map(s => ({ value: s.MA_DICH_VU, label: s.MA_DICH_VU + ' - ' + s.TEN_DICH_VU }))}
                                                        style={{ width: '100%' }}
                                                    />
                                                </Form.Item>
                                            </div>
                                            <Button type="text" danger icon={<DeleteOutlined />} onClick={() => remove(name)} />
                                        </div>
                                    ))}
                                    <Button type="dashed" onClick={() => add()} block icon={<PlusOutlined />}>
                                        Thêm Nhóm (Các dịch vụ trong cùng 1 nhóm sẽ được phép trùng nhau)
                                    </Button>
                                </>
                            )}
                        </Form.List>
                    </Form.Item>

                    <div className="flex justify-end gap-2 mt-6">
                        <Button onClick={() => setIsDeptModalOpen(false)}>Hủy</Button>
                        <Button type="primary" htmlType="submit" icon={<SaveOutlined />}>
                            Lưu cấu hình
                        </Button>
                    </div>
                </Form>
            </Modal>
        </div>
    );
}
