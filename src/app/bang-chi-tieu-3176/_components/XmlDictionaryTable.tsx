'use client';

import React, { useMemo } from 'react';
import { Button, Space, Table, Tag, Typography, Upload } from 'antd';
import type { ColumnsType } from 'antd/es/table';
import {
  DownloadOutlined,
  EditOutlined,
  PlusOutlined,
  UploadOutlined,
} from '@ant-design/icons';
import {
  XML_TABLE_LABELS,
  XmlDictionaryItem,
} from '@/app/api/xml-dictionary/xml-dictionary.utils';

const { Text, Paragraph } = Typography;

export type ChangeFilterMode = 'all' | '3556' | '3176' | '4750' | 'null';

interface XmlDictionaryTableProps {
  xmlType: string;
  items: XmlDictionaryItem[];
  loading: boolean;
  searchText: string;
  changeFilter: ChangeFilterMode;
  onEdit: (xmlType: string, record: XmlDictionaryItem) => void;
  onAdd: (xmlType: string) => void;
  onDownloadTemplate: (xmlType: string) => void;
  onImportExcel: (file: File, xmlType: string) => void;
}

function renderStatusTag(text: string): React.ReactNode {
  if (!text) return null;
  const lower = text.toLowerCase();
  if (lower.includes('null') || lower.includes('xóa')) {
    return (
      <Tag color="red" className="font-semibold m-0">
        {text}
      </Tag>
    );
  }
  if (lower.includes('mới')) {
    return (
      <Tag color="green" className="font-semibold m-0">
        {text}
      </Tag>
    );
  }
  if (lower.includes('3556') || lower.includes('tăng kích thước')) {
    return (
      <Tag color="gold" className="font-semibold m-0">
        {text}
      </Tag>
    );
  }
  if (lower.includes('3176') || lower.includes('sửa đổi')) {
    return (
      <Tag color="blue" className="font-semibold m-0">
        {text}
      </Tag>
    );
  }
  if (lower.includes('4750')) {
    return (
      <Tag color="cyan" className="font-semibold m-0">
        {text}
      </Tag>
    );
  }
  return <Tag className="m-0">{text}</Tag>;
}

function matchesSearch(item: XmlDictionaryItem, query: string): boolean {
  if (!query) return true;
  const q = query.toLowerCase();
  return (
    item.chiTieu.toLowerCase().includes(q) ||
    (item.dienGiai130 || '').toLowerCase().includes(q) ||
    (item.dienGiai4750 || '').toLowerCase().includes(q) ||
    (item.dienGiai3176 || '').toLowerCase().includes(q) ||
    (item.dinhChinh4750 || '').toLowerCase().includes(q) ||
    (item.suaDoi3556 || '').toLowerCase().includes(q) ||
    (item.dieuChinh || '').toLowerCase().includes(q)
  );
}

function matchesChangeFilter(item: XmlDictionaryItem, mode: ChangeFilterMode): boolean {
  if (mode === 'all') return true;
  if (mode === '3556') return Boolean(item.suaDoi3556 && item.suaDoi3556.trim());
  if (mode === '3176') {
    const text = item.dienGiai3176 || item.dinhChinh4750 || '';
    return Boolean(text.trim());
  }
  if (mode === '4750') return Boolean(item.dienGiai4750 && item.dienGiai4750.trim());
  if (mode === 'null') {
    const combined = `${item.suaDoi3556 || ''} ${item.dieuChinh || ''}`.toLowerCase();
    return combined.includes('null');
  }
  return true;
}

export default function XmlDictionaryTable({
  xmlType,
  items,
  loading,
  searchText,
  changeFilter,
  onEdit,
  onAdd,
  onDownloadTemplate,
  onImportExcel,
}: XmlDictionaryTableProps) {
  const stats = useMemo(() => {
    let count3556 = 0;
    let count3176 = 0;
    let countNull = 0;

    for (const item of items) {
      if (item.suaDoi3556 && item.suaDoi3556.trim()) count3556++;
      const text3176 = item.dienGiai3176 || item.dinhChinh4750 || '';
      if (text3176.trim()) count3176++;
      if (`${item.suaDoi3556 || ''} ${item.dieuChinh || ''}`.toLowerCase().includes('null')) {
        countNull++;
      }
    }

    return {
      total: items.length,
      count3556,
      count3176,
      countNull,
    };
  }, [items]);

  const filteredData = useMemo(
    () =>
      items.filter(
        (item) => matchesSearch(item, searchText.trim()) && matchesChangeFilter(item, changeFilter)
      ),
    [items, searchText, changeFilter]
  );

  const columns: ColumnsType<XmlDictionaryItem> = useMemo(
    () => [
      {
        title: 'Sửa',
        key: 'action',
        width: 60,
        align: 'center',
        fixed: 'left',
        render: (_, record) => (
          <Button
            type="text"
            size="small"
            icon={<EditOutlined className="text-blue-600" />}
            onClick={() => onEdit(xmlType, record)}
            title={`Chỉnh sửa ${record.chiTieu}`}
          />
        ),
      },
      {
        title: 'STT',
        dataIndex: 'stt',
        key: 'stt',
        width: 58,
        align: 'center',
        render: (text: number) => <Text strong>{text}</Text>,
      },
      {
        title: 'Chỉ tiêu',
        dataIndex: 'chiTieu',
        key: 'chiTieu',
        width: 170,
        render: (text: string) => (
          <Text
            code
            className="text-blue-700 font-bold text-xs bg-blue-50 border-blue-100"
          >
            {text}
          </Text>
        ),
      },
      {
        title: 'Kiểu',
        dataIndex: 'kieuDuLieu',
        key: 'kieuDuLieu',
        width: 95,
        render: (text: string, record) => (
          <div className="flex flex-col">
            <Text className="text-xs font-medium">{text}</Text>
            {record.kichThuocToiDa && (
              <Text type="secondary" className="text-xs">
                Max: {record.kichThuocToiDa}
              </Text>
            )}
          </div>
        ),
      },
      {
        title: 'QĐ 130 / QĐ 4750',
        key: 'dienGiai130_4750',
        width: 300,
        render: (_, record) => (
          <div className="space-y-1.5">
            {record.dienGiai130 && (
              <Paragraph
                ellipsis={{ rows: 3, expandable: true, symbol: 'Xem thêm' }}
                className="mb-0 text-xs whitespace-pre-line text-slate-700"
              >
                {record.dienGiai130}
              </Paragraph>
            )}
            {record.dienGiai4750 && (
              <div className="bg-cyan-50/70 border border-cyan-200 rounded p-1.5">
                <Text className="text-[11px] font-semibold text-cyan-800 block">
                  QĐ 4750:
                </Text>
                <Paragraph
                  ellipsis={{ rows: 3, expandable: true, symbol: 'Xem thêm' }}
                  className="mb-0 text-xs whitespace-pre-line text-slate-700"
                >
                  {record.dienGiai4750}
                </Paragraph>
              </div>
            )}
          </div>
        ),
      },
      {
        title: 'QĐ 3176',
        key: 'dienGiai3176',
        width: 260,
        render: (_, record) => {
          const content = record.dienGiai3176 || record.dinhChinh4750 || '';
          if (!content) return <Text type="secondary" className="text-xs">—</Text>;
          return (
            <Paragraph
              ellipsis={{ rows: 3, expandable: true, symbol: 'Xem thêm' }}
              className="mb-0 text-xs whitespace-pre-line text-slate-700"
            >
              {content}
            </Paragraph>
          );
        },
      },
      {
        title: 'Sửa đổi mới (QĐ 3556)',
        dataIndex: 'suaDoi3556',
        key: 'suaDoi3556',
        width: 300,
        render: (text: string | undefined) => {
          if (!text) return <Text type="secondary" className="text-xs">—</Text>;
          const isNullField = text.toLowerCase().includes('để giá trị null');
          return (
            <div
              className={`rounded p-1.5 border ${
                isNullField
                  ? 'bg-red-50/80 border-red-200'
                  : 'bg-amber-50/80 border-amber-200'
              }`}
            >
              <Paragraph
                ellipsis={{ rows: 3, expandable: true, symbol: 'Xem thêm' }}
                className="mb-0 text-xs whitespace-pre-line text-slate-800"
              >
                {text}
              </Paragraph>
            </div>
          );
        },
      },
      {
        title: 'Trạng thái',
        dataIndex: 'dieuChinh',
        key: 'dieuChinh',
        width: 145,
        align: 'center',
        render: (text: string) => renderStatusTag(text),
      },
    ],
    [onEdit, xmlType]
  );

  return (
    <div className="bg-white rounded-b-xl border border-t-0 border-slate-200 p-4">
      <div className="mb-4 flex flex-wrap justify-between items-center gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <Text strong className="text-slate-700 mr-2">
            {XML_TABLE_LABELS[xmlType] || xmlType}
          </Text>
          <Tag color="default">Tổng: {stats.total}</Tag>
          {stats.count3556 > 0 && <Tag color="gold">QĐ 3556: {stats.count3556}</Tag>}
          {stats.count3176 > 0 && <Tag color="blue">QĐ 3176: {stats.count3176}</Tag>}
          {stats.countNull > 0 && <Tag color="red">Để null: {stats.countNull}</Tag>}
          {(searchText || changeFilter !== 'all') && (
            <Tag color="purple">Đang hiển thị: {filteredData.length}</Tag>
          )}
        </div>

        <Space wrap>
          <Button
            icon={<DownloadOutlined />}
            onClick={() => onDownloadTemplate(xmlType)}
          >
            Tải File Mẫu
          </Button>
          <Upload
            accept=".xlsx,.xls"
            showUploadList={false}
            beforeUpload={(file) => {
              onImportExcel(file, xmlType);
              return false;
            }}
          >
            <Button
              icon={<UploadOutlined />}
              className="bg-emerald-50 text-emerald-700 border-emerald-200 hover:bg-emerald-100"
            >
              Nhập Excel
            </Button>
          </Upload>
          <Button
            type="primary"
            icon={<PlusOutlined />}
            onClick={() => onAdd(xmlType)}
          >
            Thêm chỉ tiêu {xmlType}
          </Button>
        </Space>
      </div>

      <Table<XmlDictionaryItem>
        columns={columns}
        dataSource={filteredData}
        rowKey="chiTieu"
        pagination={{
          defaultPageSize: 50,
          showSizeChanger: true,
          pageSizeOptions: ['20', '50', '100', '200'],
          showTotal: (total, range) => `${range[0]}-${range[1]} / ${total} chỉ tiêu`,
        }}
        bordered
        size="small"
        loading={loading}
        rowClassName={(_, index) => (index % 2 === 0 ? 'bg-white' : 'bg-slate-50/70')}
        scroll={{ y: 'calc(100vh - 380px)', x: 1320 }}
      />
    </div>
  );
}

