'use client';

import React, { useState } from 'react';
import {
    Button,
    Card,
    Col,
    DatePicker,
    Divider,
    Form,
    Input,
    InputNumber,
    Modal,
    Popconfirm,
    Row,
    Select,
    Space,
    Table,
    Tag,
    Typography,
    message,
} from 'antd';
import dayjs from 'dayjs';
import { DeleteOutlined, EditOutlined, PlusOutlined, UserAddOutlined } from '@ant-design/icons';
import { TeamMemberDTO } from '@/lib/asset-inventory/types';
import type { DeptOption, StaffOption, TeamOption } from './UploadAndFormTab';

const { Text } = Typography;

interface TeamsManagerTabProps {
    selectedYear: number;
    isAdmin: boolean;
    departments: DeptOption[];
    staffList: StaffOption[];
    teams: TeamOption[];
    onRefresh: () => void;
}

export default function TeamsManagerTab({
    selectedYear,
    isAdmin,
    departments,
    staffList,
    teams,
    onRefresh,
}: TeamsManagerTabProps) {
    const [modalOpen, setModalOpen] = useState(false);
    const [saving, setSaving] = useState(false);
    const [editingTeam, setEditingTeam] = useState<TeamOption | null>(null);

    const [year, setYear] = useState<number>(selectedYear);
    const [teamName, setTeamName] = useState<string>('');
    const [decisionNumber, setDecisionNumber] = useState<string>('');
    const [decisionDate, setDecisionDate] = useState<dayjs.Dayjs | null>(null);
    const [assignedDepts, setAssignedDepts] = useState<string[]>([]);
    const [members, setMembers] = useState<TeamMemberDTO[]>([]);

    const deptNameMap = new Map(departments.map((d) => [d.ma_khoa, d.ten_khoa]));

    const openCreateModal = () => {
        setEditingTeam(null);
        setYear(selectedYear);
        setTeamName(`Đoàn ${teams.filter((t) => t.inventory_year === selectedYear).length + 1}`);
        setDecisionNumber('');
        setDecisionDate(null);
        setAssignedDepts([]);
        setMembers([
            {
                title_prefix: 'Ông',
                full_name: '',
                position: 'Phó Giám Đốc BV',
                department_name: 'Ban Giám đốc',
                role_in_team: 'Trưởng Đoàn',
            },
            {
                title_prefix: 'Bà',
                full_name: '',
                position: 'Kế toán viên',
                department_name: 'Phòng TCKT',
                role_in_team: 'Thư ký',
            },
        ]);
        setModalOpen(true);
    };

    const openEditModal = (team: TeamOption) => {
        setEditingTeam(team);
        setYear(team.inventory_year);
        setTeamName(team.team_name);
        setDecisionNumber(team.decision_number || '');
        setDecisionDate(team.decision_date ? dayjs(team.decision_date) : null);
        setAssignedDepts(team.assigned_departments || []);
        setMembers(
            (team.members || []).map((m) => ({
                staff_id: m.staff_id || null,
                title_prefix: m.title_prefix || 'Ông',
                full_name: m.full_name || '',
                position: m.position || '',
                department_name: m.department_name || '',
                role_in_team: m.role_in_team || 'Ủy viên',
            }))
        );
        setModalOpen(true);
    };

    const handleSave = async () => {
        if (!teamName.trim()) {
            message.warning('Vui lòng nhập tên Đoàn kiểm kê');
            return;
        }
        setSaving(true);
        try {
            const url = editingTeam
                ? `/api/asset-inventory/teams/${editingTeam.id}`
                : '/api/asset-inventory/teams';
            const method = editingTeam ? 'PUT' : 'POST';

            const res = await fetch(url, {
                method,
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    inventory_year: year,
                    team_name: teamName.trim(),
                    decision_number: decisionNumber.trim() || null,
                    decision_date: decisionDate ? decisionDate.toISOString() : null,
                    assigned_departments: assignedDepts,
                    members,
                }),
            });
            const data = await res.json();
            if (!res.ok) {
                message.error(data.error || 'Lỗi khi lưu đoàn kiểm kê');
                return;
            }
            message.success(editingTeam ? 'Đã cập nhật Đoàn kiểm kê' : 'Đã tạo Đoàn kiểm kê mới');
            setModalOpen(false);
            onRefresh();
        } catch {
            message.error('Lỗi kết nối khi lưu đoàn kiểm kê');
        } finally {
            setSaving(false);
        }
    };

    const handleDelete = async (id: string) => {
        try {
            const res = await fetch(`/api/asset-inventory/teams/${id}`, { method: 'DELETE' });
            if (res.ok) {
                message.success('Đã xóa Đoàn kiểm kê');
                onRefresh();
            } else {
                const err = await res.json();
                message.error(err.error || 'Không thể xóa đoàn');
            }
        } catch {
            message.error('Lỗi kết nối');
        }
    };

    return (
        <Card
            size="small"
            title={`Danh sách Đoàn kiểm kê năm ${selectedYear}`}
            extra={
                isAdmin && (
                    <Button type="primary" icon={<PlusOutlined />} onClick={openCreateModal} className="bg-blue-600">
                        Tạo Đoàn kiểm kê
                    </Button>
                )
            }
        >
            <Table
                size="small"
                bordered
                rowKey="id"
                dataSource={teams.filter((t) => t.inventory_year === selectedYear)}
                pagination={false}
                expandable={{
                    expandedRowRender: (record) => (
                        <Table
                            size="small"
                            pagination={false}
                            rowKey="_rowKey"
                            dataSource={(record.members || []).map((m, i) => ({
                                ...m,
                                _rowKey: m.id || `${record.id}_m_${i}`,
                            }))}
                            columns={[
                                { title: 'STT', width: 60, align: 'center', render: (_, __, i) => i + 1 },
                                { title: 'Xưng hô', dataIndex: 'title_prefix', width: 90 },
                                { title: 'Họ và tên', dataIndex: 'full_name', render: (v) => v || <Text type="secondary">(Chưa điền)</Text> },
                                { title: 'Chức vụ', dataIndex: 'position' },
                                { title: 'Đại diện đơn vị', dataIndex: 'department_name' },
                                {
                                    title: 'Vai trò',
                                    dataIndex: 'role_in_team',
                                    render: (v) => (
                                        <Tag color={v?.includes('Trưởng') ? 'red' : v?.includes('Thư ký') ? 'blue' : 'default'}>
                                            {v}
                                        </Tag>
                                    ),
                                },
                            ]}
                        />
                    ),
                }}
                columns={[
                    { title: 'Tên Đoàn', dataIndex: 'team_name', width: 130, render: (v) => <strong>{v}</strong> },
                    { title: 'Năm', dataIndex: 'inventory_year', width: 75, align: 'center' },
                    {
                        title: 'Số quyết định',
                        width: 170,
                        render: (_, rec) =>
                            rec.decision_number ? (
                                <div>
                                    <Tag color="purple">{rec.decision_number}</Tag>
                                    {rec.decision_date && (
                                        <div className="text-xs text-slate-500">
                                            Ngày {dayjs(rec.decision_date).format('DD/MM/YYYY')}
                                        </div>
                                    )}
                                </div>
                            ) : (
                                <Text type="secondary">-</Text>
                            ),
                    },
                    {
                        title: 'Số thành viên',
                        width: 120,
                        align: 'center',
                        render: (_, rec) => <Tag color="blue">{rec.members?.length || 0} thành viên</Tag>,
                    },
                    {
                        title: 'Khoa / Phòng phụ trách',
                        render: (_, rec) =>
                            rec.assigned_departments?.length > 0 ? (
                                <Space wrap size={[4, 4]}>
                                    {rec.assigned_departments.map((mk) => (
                                        <Tag key={mk} color="geekblue">
                                            {deptNameMap.get(mk) || mk}
                                        </Tag>
                                    ))}
                                </Space>
                            ) : (
                                <Text type="secondary">Chưa gán khoa phụ trách</Text>
                            ),
                    },
                    ...(isAdmin
                        ? [
                              {
                                  title: 'Thao tác',
                                  width: 140,
                                  align: 'center' as const,
                                  render: (_: unknown, rec: TeamOption) => (
                                      <Space>
                                          <Button
                                              type="text"
                                              className="text-blue-600"
                                              icon={<EditOutlined />}
                                              onClick={() => openEditModal(rec)}
                                          >
                                              Sửa
                                          </Button>
                                          <Popconfirm title="Xóa đoàn kiểm kê này?" onConfirm={() => handleDelete(rec.id)}>
                                              <Button type="text" danger icon={<DeleteOutlined />} />
                                          </Popconfirm>
                                      </Space>
                                  ),
                              },
                          ]
                        : []),
                ]}
            />

            <Modal
                title={editingTeam ? `Cập nhật ${editingTeam.team_name}` : 'Tạo Đoàn kiểm kê mới'}
                open={modalOpen}
                width={980}
                onCancel={() => setModalOpen(false)}
                onOk={handleSave}
                confirmLoading={saving}
                okText="Lưu Đoàn kiểm kê"
                cancelText="Hủy"
            >
                <Form layout="vertical">
                    <Row gutter={12}>
                        <Col xs={12} md={4}>
                            <Form.Item label="Năm kiểm kê" required>
                                <InputNumber
                                    className="w-full"
                                    disabled={!!editingTeam}
                                    value={year}
                                    onChange={(v) => setYear(v || selectedYear)}
                                />
                            </Form.Item>
                        </Col>
                        <Col xs={12} md={6}>
                            <Form.Item label="Tên Đoàn kiểm kê" required>
                                <Input value={teamName} onChange={(e) => setTeamName(e.target.value)} placeholder="VD: Đoàn 2" />
                            </Form.Item>
                        </Col>
                        <Col xs={12} md={7}>
                            <Form.Item label="Số quyết định">
                                <Input
                                    value={decisionNumber}
                                    onChange={(e) => setDecisionNumber(e.target.value)}
                                    placeholder="VD: 1234/QĐ-BV"
                                />
                            </Form.Item>
                        </Col>
                        <Col xs={12} md={7}>
                            <Form.Item label="Ngày quyết định">
                                <DatePicker
                                    className="w-full"
                                    format="DD/MM/YYYY"
                                    placeholder="Chọn ngày..."
                                    value={decisionDate}
                                    onChange={setDecisionDate}
                                />
                            </Form.Item>
                        </Col>
                        <Col span={24}>
                            <Form.Item label="Phân công phụ trách các Khoa/Phòng">
                                <Select
                                    mode="multiple"
                                    showSearch
                                    optionFilterProp="label"
                                    placeholder="Chọn các khoa/phòng đoàn này kiểm kê"
                                    value={assignedDepts}
                                    options={departments.map((d) => ({
                                        value: d.ma_khoa,
                                        label: `${d.ten_khoa} (${d.ma_khoa})`,
                                    }))}
                                    onChange={setAssignedDepts}
                                />
                            </Form.Item>
                        </Col>
                    </Row>
                </Form>

                <Divider className="my-2">
                    <Space>
                        <span>Thành viên trong Đoàn</span>
                        <Button
                            size="small"
                            icon={<UserAddOutlined />}
                            onClick={() =>
                                setMembers((prev) => [
                                    ...prev,
                                    {
                                        title_prefix: 'Ông',
                                        full_name: '',
                                        position: '',
                                        department_name: '',
                                        role_in_team: 'Ủy viên',
                                    },
                                ])
                            }
                        >
                            Thêm thành viên
                        </Button>
                    </Space>
                </Divider>

                <Table
                    size="small"
                    pagination={false}
                    rowKey="_rowKey"
                    dataSource={members.map((m, i) => ({ ...m, _rowKey: `tm_${i}` }))}
                    columns={[
                        {
                            title: 'Chọn từ Nhân sự',
                            width: 210,
                            render: (_, rec, idx) => (
                                <Select
                                    size="small"
                                    showSearch
                                    allowClear
                                    optionFilterProp="label"
                                    placeholder="Chọn nhân viên..."
                                    value={rec.staff_id || undefined}
                                    className="w-full"
                                    options={staffList.map((s) => ({
                                        value: s.id,
                                        label: `${s.ho_ten} (${s.ten_khoa})`,
                                    }))}
                                    onChange={(val) => {
                                        const st = staffList.find((s) => s.id === val);
                                        setMembers((prev) =>
                                            prev.map((m, i) =>
                                                i === idx
                                                    ? {
                                                          ...m,
                                                          staff_id: val || null,
                                                          full_name: st ? st.ho_ten : m.full_name,
                                                          position: st?.chuc_vu || m.position,
                                                          department_name: st?.ten_khoa || m.department_name,
                                                      }
                                                    : m
                                            )
                                        );
                                    }}
                                />
                            ),
                        },
                        {
                            title: 'Ông/Bà',
                            width: 85,
                            render: (_, rec, idx) => (
                                <Select
                                    size="small"
                                    value={rec.title_prefix}
                                    className="w-full"
                                    options={[
                                        { value: 'Ông', label: 'Ông' },
                                        { value: 'Bà', label: 'Bà' },
                                    ]}
                                    onChange={(val) =>
                                        setMembers((prev) => prev.map((m, i) => (i === idx ? { ...m, title_prefix: val } : m)))
                                    }
                                />
                            ),
                        },
                        {
                            title: 'Họ tên',
                            width: 170,
                            render: (_, rec, idx) => (
                                <Input
                                    size="small"
                                    value={rec.full_name}
                                    onChange={(e) =>
                                        setMembers((prev) =>
                                            prev.map((m, i) => (i === idx ? { ...m, full_name: e.target.value } : m))
                                        )
                                    }
                                />
                            ),
                        },
                        {
                            title: 'Chức vụ',
                            width: 150,
                            render: (_, rec, idx) => (
                                <Input
                                    size="small"
                                    value={rec.position || ''}
                                    onChange={(e) =>
                                        setMembers((prev) =>
                                            prev.map((m, i) => (i === idx ? { ...m, position: e.target.value } : m))
                                        )
                                    }
                                />
                            ),
                        },
                        {
                            title: 'Đại diện đơn vị',
                            width: 160,
                            render: (_, rec, idx) => (
                                <Input
                                    size="small"
                                    value={rec.department_name || ''}
                                    onChange={(e) =>
                                        setMembers((prev) =>
                                            prev.map((m, i) => (i === idx ? { ...m, department_name: e.target.value } : m))
                                        )
                                    }
                                />
                            ),
                        },
                        {
                            title: 'Vai trò',
                            width: 120,
                            render: (_, rec, idx) => (
                                <Select
                                    size="small"
                                    value={rec.role_in_team}
                                    className="w-full"
                                    options={[
                                        { value: 'Trưởng Đoàn', label: 'Trưởng Đoàn' },
                                        { value: 'Thư ký', label: 'Thư ký' },
                                        { value: 'Ủy viên', label: 'Ủy viên' },
                                    ]}
                                    onChange={(val) =>
                                        setMembers((prev) => prev.map((m, i) => (i === idx ? { ...m, role_in_team: val } : m)))
                                    }
                                />
                            ),
                        },
                        {
                            title: '',
                            width: 45,
                            render: (_, __, idx) => (
                                <Button
                                    type="text"
                                    danger
                                    size="small"
                                    icon={<DeleteOutlined />}
                                    onClick={() => setMembers((prev) => prev.filter((_, i) => i !== idx))}
                                />
                            ),
                        },
                    ]}
                />
            </Modal>
        </Card>
    );
}

