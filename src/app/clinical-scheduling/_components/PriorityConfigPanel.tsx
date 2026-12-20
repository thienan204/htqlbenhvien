'use client';
import React, { useState } from 'react';
import { Button, Switch, Tag, Space, Tooltip, Alert } from 'antd';
import { ArrowUpOutlined, ArrowDownOutlined, UndoOutlined, SaveOutlined, DownOutlined, UpOutlined, HolderOutlined } from '@ant-design/icons';
import {
    PriorityRuleItem,
    PRIORITY_META_MAP,
    DEFAULT_PRIORITY_RULES,
} from '../_lib/priorityConfig';

interface PriorityConfigPanelProps {
    rules: PriorityRuleItem[];
    onChange: (nextRules: PriorityRuleItem[]) => void;
    onSave?: () => void;
    onReset?: () => void;
    saving?: boolean;
    deptLabel?: string;
    compact?: boolean;
    collapsible?: boolean;
    defaultCollapsed?: boolean;
}

export default function PriorityConfigPanel({
    rules,
    onChange,
    onSave,
    onReset,
    saving = false,
    deptLabel,
    compact = false,
    collapsible = true,
    defaultCollapsed = false,
}: PriorityConfigPanelProps) {
    const [collapsed, setCollapsed] = useState<boolean>(collapsible ? defaultCollapsed : false);
    const [draggedIndex, setDraggedIndex] = useState<number | null>(null);
    const [dragOverIndex, setDragOverIndex] = useState<number | null>(null);
    const isCollapsed = collapsible && collapsed;
    const enabledCount = rules.filter((r) => r.enabled).length;

    const handleMove = (index: number, direction: -1 | 1) => {
        const targetIndex = index + direction;
        if (targetIndex < 0 || targetIndex >= rules.length) return;
        const next = [...rules];
        const temp = next[index];
        next[index] = next[targetIndex];
        next[targetIndex] = temp;
        onChange(next);
    };

    const handleReorder = (fromIndex: number, toIndex: number) => {
        if (
            fromIndex === toIndex ||
            fromIndex < 0 ||
            toIndex < 0 ||
            fromIndex >= rules.length ||
            toIndex >= rules.length
        ) {
            return;
        }
        const next = [...rules];
        const [moved] = next.splice(fromIndex, 1);
        next.splice(toIndex, 0, moved);
        onChange(next);
    };

    const handleToggle = (index: number, checked: boolean) => {
        const next = rules.map((r, i) => (i === index ? { ...r, enabled: checked } : r));
        onChange(next);
    };

    const handleReset = () => {
        if (onReset) {
            onReset();
        } else {
            onChange(DEFAULT_PRIORITY_RULES.map(r => ({ ...r })));
        }
    };

    let enabledRankCounter = 0;

    return (
        <div
            style={{
                padding: isCollapsed ? '10px 14px' : (compact ? 14 : 16),
                border: '1px solid #bae0ff',
                borderRadius: 8,
                background: '#f0f5ff',
            }}
        >
            <div
                onClick={collapsible ? () => setCollapsed((prev) => !prev) : undefined}
                style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    flexWrap: 'wrap',
                    gap: 8,
                    marginBottom: isCollapsed ? 0 : 10,
                    cursor: collapsible ? 'pointer' : 'default',
                }}
            >
                <div style={{ flex: 1, minWidth: 220 }}>
                    <div style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
                        <strong style={{ color: '#0958d9', fontSize: 14 }}>
                            Thứ tự Ưu tiên Xếp lịch Tầng 2 {deptLabel ? `— ${deptLabel}` : ''}
                        </strong>
                        <Tag color="blue" style={{ margin: 0, fontSize: 11 }}>
                            Đang bật {enabledCount}/{rules.length}
                        </Tag>
                    </div>
                    {!isCollapsed && (
                        <div style={{ fontSize: 12, color: '#595959', marginTop: 2 }}>
                            Kéo thả các dòng (hoặc dùng mũi tên ↑ ↓) từ trên xuống dưới (Ưu tiên #1 cao nhất). Nếu tắt (OFF) hoặc không chọn dữ liệu, thuật toán sẽ bỏ qua quy tắc đó.
                        </div>
                    )}
                </div>
                <Space onClick={(e) => e.stopPropagation()}>
                    {!isCollapsed && (
                        <>
                            <Tooltip title="Khôi phục thứ tự mặc định ban đầu">
                                <Button size="small" icon={<UndoOutlined />} onClick={handleReset}>
                                    Mặc định
                                </Button>
                            </Tooltip>
                            {onSave && (
                                <Button
                                    type="primary"
                                    size="small"
                                    icon={<SaveOutlined />}
                                    loading={saving}
                                    onClick={onSave}
                                >
                                    Lưu cấu hình Khoa
                                </Button>
                            )}
                        </>
                    )}
                    {collapsible && (
                        <Button
                            size="small"
                            type={isCollapsed ? 'primary' : 'default'}
                            ghost={isCollapsed}
                            icon={isCollapsed ? <DownOutlined /> : <UpOutlined />}
                            onClick={() => setCollapsed((prev) => !prev)}
                        >
                            {isCollapsed ? 'Hiện cấu hình' : 'Thu gọn'}
                        </Button>
                    )}
                </Space>
            </div>

            {!isCollapsed && (
                <>
                    <Alert
                        type="info"
                        showIcon
                        style={{ marginBottom: 10, padding: '6px 12px', fontSize: 12 }}
                        title={
                            <span>
                                <strong>Tầng 1 (Cố định luôn xét trước):</strong> Điểm danh đi làm &amp; bật &quot;Thực hiện DVKT&quot;, CCHN/PVHN phù hợp, Kế thừa lịch đã lưu, Giờ làm việc Khoa &amp; Nghỉ trưa, Giờ Y lệnh chỉ định, Không trùng Bệnh nhân &amp; Máy.
                            </span>
                        }
                    />

                    <div
                        style={{ display: 'flex', flexDirection: 'column', gap: 6 }}
                        onDragLeave={(e) => {
                            if (!e.currentTarget.contains(e.relatedTarget as Node)) {
                                setDragOverIndex(null);
                            }
                        }}
                    >
                {rules.map((item, idx) => {
                    const meta = PRIORITY_META_MAP[item.key];
                    if (!meta) return null;
                    const rankNumber = item.enabled ? ++enabledRankCounter : null;
                    const isDragging = draggedIndex === idx;
                    const isDropTarget = dragOverIndex === idx && draggedIndex !== null && draggedIndex !== idx;
                    const dropBefore = isDropTarget && draggedIndex !== null && draggedIndex > idx;
                    const dropAfter = isDropTarget && draggedIndex !== null && draggedIndex < idx;

                    return (
                        <div
                            key={item.key}
                            draggable
                            onDragStart={(e) => {
                                setDraggedIndex(idx);
                                e.dataTransfer.effectAllowed = 'move';
                                e.dataTransfer.setData('text/plain', item.key);
                            }}
                            onDragOver={(e) => {
                                e.preventDefault();
                                e.dataTransfer.dropEffect = 'move';
                                if (dragOverIndex !== idx) {
                                    setDragOverIndex(idx);
                                }
                            }}
                            onDrop={(e) => {
                                e.preventDefault();
                                if (draggedIndex !== null && draggedIndex !== idx) {
                                    handleReorder(draggedIndex, idx);
                                }
                                setDraggedIndex(null);
                                setDragOverIndex(null);
                            }}
                            onDragEnd={() => {
                                setDraggedIndex(null);
                                setDragOverIndex(null);
                            }}
                            style={{
                                display: 'flex',
                                alignItems: 'center',
                                justifyContent: 'space-between',
                                gap: 10,
                                padding: '8px 12px',
                                borderRadius: 6,
                                cursor: isDragging ? 'grabbing' : 'grab',
                                userSelect: 'none',
                                transition: 'background-color 0.15s, border-color 0.15s, opacity 0.15s',
                                background: isDropTarget ? '#e6f4ff' : (item.enabled ? '#ffffff' : '#f5f5f5'),
                                border: isDragging
                                    ? '1px dashed #1677ff'
                                    : (item.enabled ? '1px solid #d6e4ff' : '1px dashed #d9d9d9'),
                                boxShadow: dropBefore
                                    ? 'inset 0 3px 0 #1677ff'
                                    : (dropAfter ? 'inset 0 -3px 0 #1677ff' : undefined),
                                opacity: isDragging ? 0.45 : (item.enabled ? 1 : 0.72),
                            }}
                        >
                            <div style={{ display: 'flex', alignItems: 'center', gap: 10, flex: 1, minWidth: 0 }}>
                                <Tooltip title="Nắm kéo lên / xuống để sắp xếp ưu tiên">
                                    <HolderOutlined style={{ color: '#8c8c8c', fontSize: 15, flexShrink: 0 }} />
                                </Tooltip>
                                <Tag
                                    color={item.enabled ? meta.tagColor : 'default'}
                                    style={{ minWidth: 74, textAlign: 'center', fontWeight: 700, margin: 0 }}
                                >
                                    {item.enabled ? `Ưu tiên #${rankNumber}` : 'Đã tắt'}
                                </Tag>
                                <span onMouseDown={(e) => e.stopPropagation()}>
                                    <Switch
                                        size="small"
                                        checked={item.enabled}
                                        onChange={(checked) => handleToggle(idx, checked)}
                                        checkedChildren="Bật"
                                        unCheckedChildren="Tắt"
                                    />
                                </span>
                                <div style={{ minWidth: 0, flex: 1 }}>
                                    <div style={{ fontWeight: 600, fontSize: 13, color: item.enabled ? '#1f2937' : '#8c8c8c' }}>
                                        {meta.label}
                                    </div>
                                    {!compact && (
                                        <div style={{ fontSize: 12, color: '#6b7280' }}>{meta.description}</div>
                                    )}
                                </div>
                            </div>

                            <Space size={4} onMouseDown={(e) => e.stopPropagation()}>
                                <Tooltip title="Tăng mức ưu tiên (lên trên)">
                                    <Button
                                        size="small"
                                        icon={<ArrowUpOutlined />}
                                        disabled={idx === 0}
                                        onClick={() => handleMove(idx, -1)}
                                    />
                                </Tooltip>
                                <Tooltip title="Giảm mức ưu tiên (xuống dưới)">
                                    <Button
                                        size="small"
                                        icon={<ArrowDownOutlined />}
                                        disabled={idx === rules.length - 1}
                                        onClick={() => handleMove(idx, 1)}
                                    />
                                </Tooltip>
                            </Space>
                        </div>
                    );
                })}
                    </div>
                </>
            )}
        </div>
    );
}

