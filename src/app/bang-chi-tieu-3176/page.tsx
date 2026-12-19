'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Badge,
  Button,
  Form,
  Input,
  Modal,
  Select,
  Space,
  Tabs,
  Upload,
  message,
} from 'antd';
import {
  BookOutlined,
  ExportOutlined,
  FilterOutlined,
  ImportOutlined,
  SearchOutlined,
  SyncOutlined,
} from '@ant-design/icons';
import * as XLSX from 'xlsx';
import { getBasePath } from '@/utils/config';
import {
  XML_TABLE_ORDER,
  XmlDictionaryItem,
  XmlDictionaryMap,
  buildTemplateWorkbook,
  createEmptyDictionary,
  deriveChangeTag,
  normalizeDictionaryOrder,
  parseAndValidateDictionaryJson,
  parseStandardWorkbook,
} from '@/app/api/xml-dictionary/xml-dictionary.utils';
import XmlDictionaryModal, {
  XmlDictionaryFormValues,
} from './_components/XmlDictionaryModal';
import XmlDictionaryTable, {
  ChangeFilterMode,
} from './_components/XmlDictionaryTable';

const { Option } = Select;

export type { XmlDictionaryItem };

export default function BangChiTieuPage() {
  const [searchText, setSearchText] = useState('');
  const [changeFilter, setChangeFilter] = useState<ChangeFilterMode>('all');
  const [data, setData] = useState<XmlDictionaryMap>(() => createEmptyDictionary());
  const [loading, setLoading] = useState(true);
  const [syncing, setSyncing] = useState(false);
  const [saving, setSaving] = useState(false);

  // Modal state
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingXmlType, setEditingXmlType] = useState<string>('XML1');
  const [editingItem, setEditingItem] = useState<XmlDictionaryItem | null>(null);
  const [form] = Form.useForm<XmlDictionaryFormValues>();

  const apiUrl = `${getBasePath()}/api/xml-dictionary`;

  const fetchData = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch(apiUrl);
      if (!res.ok) {
        throw new Error(`HTTP ${res.status}`);
      }
      const json: XmlDictionaryMap = await res.json();
      setData(normalizeDictionaryOrder(json));
    } catch (error: unknown) {
      console.error('Failed to fetch dictionary:', error);
      message.error('Không thể tải dữ liệu từ điển.');
    } finally {
      setLoading(false);
    }
  }, [apiUrl]);

  useEffect(() => {
    void fetchData();
  }, [fetchData]);

  const persistDictionary = useCallback(
    async (nextData: XmlDictionaryMap): Promise<boolean> => {
      const res = await fetch(apiUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(nextData),
      });
      return res.ok;
    },
    [apiUrl]
  );

  const handleSyncStandard = () => {
    Modal.confirm({
      title: 'Đồng bộ từ file chuẩn QĐ 3556/3176 (mau/quyetdinh3176)?',
      content:
        'Thao tác này sẽ đọc toàn bộ 16 bảng (Check-in và XML1–XML15) từ file chuẩn Bộ Y tế và cập nhật lại từ điển hiện tại.',
      okText: 'Đồng bộ ngay',
      cancelText: 'Hủy',
      onOk: async () => {
        setSyncing(true);
        try {
          const res = await fetch(apiUrl, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ action: 'sync-standard' }),
          });
          const result: {
            success?: boolean;
            message?: string;
            error?: string;
            data?: XmlDictionaryMap;
          } = await res.json();

          if (!res.ok || !result.success || !result.data) {
            message.error(result.error || 'Đồng bộ dữ liệu chuẩn thất bại.');
            return;
          }

          setData(normalizeDictionaryOrder(result.data));
          message.success(result.message || 'Đã đồng bộ dữ liệu chuẩn thành công!');
        } catch (error: unknown) {
          console.error('Sync failed:', error);
          message.error('Lỗi kết nối khi đồng bộ dữ liệu chuẩn.');
        } finally {
          setSyncing(false);
        }
      },
    });
  };

  const handleExportJson = useCallback(() => {
    const normalized = normalizeDictionaryOrder(data);
    const totalItems = Object.values(normalized).reduce(
      (sum, list) => sum + list.length,
      0
    );

    if (totalItems === 0) {
      message.warning('Chưa có dữ liệu chỉ tiêu để export. Vui lòng đồng bộ hoặc nhập dữ liệu trước.');
      return;
    }

    const blob = new Blob([JSON.stringify(normalized, null, 2)], {
      type: 'application/json;charset=utf-8',
    });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = 'xml-dictionary-3176-3556.json';
    document.body.appendChild(anchor);
    anchor.click();
    document.body.removeChild(anchor);
    URL.revokeObjectURL(url);

    message.success(`Đã export toàn bộ ${totalItems} chỉ tiêu ra file JSON!`);
  }, [data]);

  const handleImportJson = useCallback(
    (file: File) => {
      const reader = new FileReader();
      reader.onload = (e) => {
        const rawText = typeof e.target?.result === 'string' ? e.target.result : '';
        const parsed = parseAndValidateDictionaryJson(rawText);

        if (!parsed || parsed.totalItems === 0) {
          message.error(
            'File JSON không đúng định dạng từ điển XML hoặc không có dữ liệu chỉ tiêu.'
          );
          return;
        }

        Modal.confirm({
          title: `Xác nhận Import JSON (${parsed.tableCount} bảng, ${parsed.totalItems} chỉ tiêu)?`,
          content:
            'Toàn bộ dữ liệu từ điển XML trên máy chủ hiện tại sẽ được cập nhật theo file JSON bạn vừa chọn.',
          okText: 'Import ngay',
          cancelText: 'Hủy',
          onOk: async () => {
            setLoading(true);
            try {
              const ok = await persistDictionary(parsed.data);
              if (ok) {
                setData(parsed.data);
                message.success(
                  `Đã import thành công ${parsed.totalItems} chỉ tiêu (${parsed.tableCount} bảng)!`
                );
              } else {
                message.error('Lỗi khi lưu dữ liệu JSON lên máy chủ.');
              }
            } catch (error: unknown) {
              console.error('Import JSON failed:', error);
              message.error('Không thể gửi dữ liệu JSON lên máy chủ.');
            } finally {
              setLoading(false);
            }
          },
        });
      };
      reader.readAsText(file, 'utf-8');
    },
    [persistDictionary]
  );

  const handleAdd = useCallback(
    (xmlType: string) => {
      setEditingXmlType(xmlType);
      setEditingItem(null);
      form.resetFields();
      form.setFieldsValue({
        stt: (data[xmlType]?.length || 0) + 1,
        chiTieu: '',
        kieuDuLieu: 'Chuỗi',
        kichThuocToiDa: '',
        dienGiai130: '',
        dienGiai4750: '',
        dienGiai3176: '',
        suaDoi3556: '',
        dieuChinh: '',
      });
      setIsModalOpen(true);
    },
    [data, form]
  );

  const handleEdit = useCallback(
    (xmlType: string, record: XmlDictionaryItem) => {
      setEditingXmlType(xmlType);
      setEditingItem(record);
      form.setFieldsValue({
        stt: record.stt,
        chiTieu: record.chiTieu,
        kieuDuLieu: record.kieuDuLieu || 'Chuỗi',
        kichThuocToiDa: record.kichThuocToiDa || '',
        dienGiai130: record.dienGiai130 || '',
        dienGiai4750: record.dienGiai4750 || '',
        dienGiai3176: record.dienGiai3176 ?? record.dinhChinh4750 ?? '',
        suaDoi3556: record.suaDoi3556 || '',
        dieuChinh: record.dieuChinh || '',
      });
      setIsModalOpen(true);
    },
    [form]
  );

  const handleSave = async () => {
    try {
      const values = await form.validateFields();
      const normalizedChiTieu = values.chiTieu.trim();
      const currentList = data[editingXmlType] || [];

      if (!editingItem && currentList.some((item) => item.chiTieu === normalizedChiTieu)) {
        message.error(`Trường ${normalizedChiTieu} đã tồn tại trong ${editingXmlType}!`);
        return;
      }

      const itemPayload: XmlDictionaryItem = {
        stt: Number(values.stt),
        chiTieu: normalizedChiTieu,
        kieuDuLieu: values.kieuDuLieu,
        kichThuocToiDa: (values.kichThuocToiDa || '').trim(),
        dienGiai130: (values.dienGiai130 || '').trim(),
        dinhChinh4750: (values.dienGiai3176 || values.dienGiai4750 || '').trim(),
        dienGiai4750: (values.dienGiai4750 || '').trim(),
        dienGiai3176: (values.dienGiai3176 || '').trim(),
        suaDoi3556: (values.suaDoi3556 || '').trim(),
        dieuChinh: deriveChangeTag({
          explicitTag: values.dieuChinh,
          suaDoi3556: values.suaDoi3556,
          dienGiai3176: values.dienGiai3176,
          dienGiai4750: values.dienGiai4750,
        }),
      };

      const nextList = editingItem
        ? currentList.map((item) =>
            item.chiTieu === editingItem.chiTieu ? itemPayload : item
          )
        : [...currentList, itemPayload];

      nextList.sort((a, b) => a.stt - b.stt);
      const nextData: XmlDictionaryMap = { ...data, [editingXmlType]: nextList };

      setSaving(true);
      const ok = await persistDictionary(nextData);
      if (ok) {
        setData(nextData);
        message.success('Đã lưu thành công!');
        setIsModalOpen(false);
      } else {
        message.error('Lỗi khi lưu dữ liệu lên máy chủ.');
      }
    } catch (error: unknown) {
      console.error('Validation or Save Failed:', error);
    } finally {
      setSaving(false);
    }
  };

  const handleDownloadTemplate = useCallback(
    (xmlType: string) => {
      const currentData = data[xmlType] || [];
      const workbook = buildTemplateWorkbook(xmlType, currentData);
      XLSX.writeFile(workbook, `Mau_Nhap_Chi_Tieu_${xmlType}.xlsx`);
    },
    [data]
  );

  const handleImportExcel = useCallback(
    (file: File, xmlType: string) => {
      const reader = new FileReader();
      reader.onload = async (e) => {
        try {
          const dataBuffer = e.target?.result;
          if (!dataBuffer) return;

          const workbook = XLSX.read(dataBuffer, { type: 'array' });
          const parsed = parseStandardWorkbook(workbook, xmlType);

          if (parsed.totalItems === 0) {
            message.error(
              'Không tìm thấy cột "Chỉ tiêu" hoặc dữ liệu hợp lệ trong file Excel.'
            );
            return;
          }

          if (parsed.isMultiSheetStandard) {
            Modal.confirm({
              title: `Phát hiện file chuẩn gồm ${parsed.matchedSheets.length} bảng (${parsed.totalItems} chỉ tiêu)`,
              content:
                'Bạn có muốn thay thế dữ liệu của các bảng khớp trong file Excel này vào từ điển không?',
              okText: 'Cập nhật toàn bộ',
              cancelText: 'Hủy',
              onOk: async () => {
                setLoading(true);
                try {
                  const nextData: XmlDictionaryMap = { ...data };
                  for (const [key, items] of Object.entries(parsed.data)) {
                    if (items) {
                      nextData[key] = items;
                    }
                  }
                  const normalized = normalizeDictionaryOrder(nextData);
                  const ok = await persistDictionary(normalized);
                  if (ok) {
                    setData(normalized);
                    message.success(
                      `Đã cập nhật ${parsed.totalItems} chỉ tiêu cho ${parsed.matchedSheets.length} bảng!`
                    );
                  } else {
                    message.error('Lỗi khi lưu dữ liệu lên máy chủ.');
                  }
                } finally {
                  setLoading(false);
                }
              },
            });
            return;
          }

          // Upsert 1 bảng khi import file mẫu đơn lẻ
          const targetKey = parsed.matchedSheets[0]?.xmlKey || xmlType;
          const importedItems = parsed.data[targetKey] || [];
          const existingItems = data[targetKey] || [];
          const mergedMap = new Map<string, XmlDictionaryItem>();

          for (const item of existingItems) {
            mergedMap.set(item.chiTieu, item);
          }
          for (const item of importedItems) {
            mergedMap.set(item.chiTieu, item);
          }

          const mergedItems = Array.from(mergedMap.values()).sort((a, b) => a.stt - b.stt);
          const nextData: XmlDictionaryMap = { ...data, [targetKey]: mergedItems };

          setLoading(true);
          const ok = await persistDictionary(nextData);
          if (ok) {
            setData(nextData);
            message.success(
              `Đã import ${importedItems.length} chỉ tiêu cho ${targetKey} (giữ nguyên các trường cũ)!`
            );
          } else {
            message.error('Lỗi khi lưu dữ liệu lên máy chủ.');
          }
        } catch (error: unknown) {
          console.error('Error reading Excel:', error);
          message.error('Lỗi đọc file Excel. Vui lòng kiểm tra lại định dạng file.');
        } finally {
          setLoading(false);
        }
      };
      reader.readAsArrayBuffer(file);
    },
    [data, persistDictionary]
  );

  const tabKeys = useMemo(() => {
    const keys = [...XML_TABLE_ORDER];
    for (const key of Object.keys(data)) {
      if (!keys.includes(key)) {
        keys.push(key);
      }
    }
    return keys;
  }, [data]);

  const tabItems = useMemo(
    () =>
      tabKeys.map((xmlType) => {
        const xmlData = data[xmlType] || [];
        const has3556 = xmlData.some((item) => Boolean(item.suaDoi3556?.trim()));

        return {
          key: xmlType,
          label: (
            <span className="inline-flex items-center gap-1.5">
              <span>{xmlType}</span>
              <span className="text-[11px] opacity-75">({xmlData.length})</span>
              {has3556 && <Badge status="warning" />}
            </span>
          ),
          children: (
            <XmlDictionaryTable
              xmlType={xmlType}
              items={xmlData}
              loading={loading}
              searchText={searchText}
              changeFilter={changeFilter}
              onEdit={handleEdit}
              onAdd={handleAdd}
              onDownloadTemplate={handleDownloadTemplate}
              onImportExcel={handleImportExcel}
            />
          ),
        };
      }),
    [
      tabKeys,
      data,
      loading,
      searchText,
      changeFilter,
      handleEdit,
      handleAdd,
      handleDownloadTemplate,
      handleImportExcel,
    ]
  );

  return (
    <div className="min-h-screen bg-slate-100 p-6 flex flex-col">
      <div className="mb-5 flex flex-wrap justify-between items-end gap-4">
        <div>
          <h1 className="text-2xl md:text-3xl font-black text-slate-800 tracking-tight flex items-center gap-3">
            <BookOutlined className="text-blue-600" />
            Từ điển Bảng Chỉ Tiêu XML
          </h1>
          <p className="text-slate-500 font-medium mt-1">
            Tra cứu các trường dữ liệu theo QĐ 130, QĐ 4750, QĐ 3176 và QĐ 3556/QĐ-BYT
          </p>
        </div>

        <Space wrap size="middle">
          <Input
            placeholder="Tìm tên trường, mô tả QĐ 130/4750/3176/3556..."
            prefix={<SearchOutlined className="text-slate-400" />}
            value={searchText}
            onChange={(e) => setSearchText(e.target.value)}
            className="w-80 rounded-full shadow-sm"
            allowClear
            size="large"
          />
          <Select<ChangeFilterMode>
            value={changeFilter}
            onChange={setChangeFilter}
            size="large"
            className="w-56"
            suffixIcon={<FilterOutlined />}
          >
            <Option value="all">Tất cả chỉ tiêu</Option>
            <Option value="3556">Có sửa đổi QĐ 3556</Option>
            <Option value="3176">Có sửa đổi QĐ 3176</Option>
            <Option value="4750">Có sửa đổi QĐ 4750</Option>
            <Option value="null">Các trường để null</Option>
          </Select>
          <Button
            icon={<ExportOutlined />}
            onClick={handleExportJson}
            size="large"
          >
            Export JSON
          </Button>
          <Upload
            accept=".json,application/json"
            showUploadList={false}
            beforeUpload={(file) => {
              handleImportJson(file);
              return false;
            }}
          >
            <Button
              icon={<ImportOutlined />}
              size="large"
              className="bg-emerald-50 text-emerald-700 border-emerald-300 hover:bg-emerald-100"
            >
              Import JSON
            </Button>
          </Upload>
          <Button
            type="primary"
            icon={<SyncOutlined spin={syncing} />}
            loading={syncing}
            onClick={handleSyncStandard}
            size="large"
            className="bg-amber-600 hover:bg-amber-500 border-amber-600"
          >
            Đồng bộ chuẩn QĐ 3556
          </Button>
        </Space>
      </div>

      <div className="flex-1 drop-shadow-sm">
        <Tabs
          type="card"
          defaultActiveKey="XML1"
          items={tabItems}
          className="custom-tabs"
          tabBarStyle={{ marginBottom: 0 }}
        />
      </div>

      <XmlDictionaryModal
        open={isModalOpen}
        xmlType={editingXmlType}
        editingItem={editingItem}
        form={form}
        saving={saving}
        onCancel={() => setIsModalOpen(false)}
        onSave={handleSave}
      />

      <style jsx global>{`
        .custom-tabs .ant-tabs-nav {
          background: #1e293b;
          border-radius: 8px 8px 0 0;
          padding: 8px 8px 0 8px;
        }
        .custom-tabs .ant-tabs-tab {
          border: none !important;
          background: transparent !important;
          color: #94a3b8 !important;
        }
        .custom-tabs .ant-tabs-tab-active {
          background: white !important;
          color: #0f172a !important;
          font-weight: bold;
          border-radius: 6px 6px 0 0 !important;
        }
        .custom-tabs .ant-table-thead > tr > th {
          background-color: #3b82f6 !important;
          color: white !important;
          font-weight: bold;
        }
        .custom-tabs .ant-table-wrapper .ant-table-container {
          border-radius: 8px;
          overflow: hidden;
        }
      `}</style>
    </div>
  );
}
