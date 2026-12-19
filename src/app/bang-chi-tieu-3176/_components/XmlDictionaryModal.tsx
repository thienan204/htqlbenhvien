'use client';

import React from 'react';
import { Form, Input, Modal, Select } from 'antd';
import type { FormInstance } from 'antd';
import type { XmlDictionaryItem } from '@/app/api/xml-dictionary/xml-dictionary.utils';

const { Option } = Select;
const { TextArea } = Input;

export interface XmlDictionaryFormValues {
  stt: number;
  chiTieu: string;
  kieuDuLieu: string;
  kichThuocToiDa: string;
  dienGiai130: string;
  dienGiai4750: string;
  dienGiai3176: string;
  suaDoi3556: string;
  dieuChinh: string;
}

interface XmlDictionaryModalProps {
  open: boolean;
  xmlType: string;
  editingItem: XmlDictionaryItem | null;
  form: FormInstance<XmlDictionaryFormValues>;
  saving: boolean;
  onCancel: () => void;
  onSave: () => void;
}

export default function XmlDictionaryModal({
  open,
  xmlType,
  editingItem,
  form,
  saving,
  onCancel,
  onSave,
}: XmlDictionaryModalProps) {
  return (
    <Modal
      title={
        editingItem
          ? `Chỉnh sửa ${editingItem.chiTieu} (${xmlType})`
          : `Thêm mới chỉ tiêu (${xmlType})`
      }
      open={open}
      onCancel={onCancel}
      onOk={onSave}
      confirmLoading={saving}
      width={860}
      okText="Lưu lại"
      cancelText="Hủy bỏ"
      destroyOnHidden
    >
      <Form form={form} layout="vertical" className="mt-4">
        <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
          <Form.Item
            name="stt"
            label="STT"
            rules={[{ required: true, message: 'Vui lòng nhập STT' }]}
          >
            <Input type="number" min={1} />
          </Form.Item>
          <Form.Item
            name="chiTieu"
            label="Tên Trường (Chỉ tiêu)"
            rules={[{ required: true, message: 'Vui lòng nhập tên chỉ tiêu' }]}
            className="md:col-span-3"
          >
            <Input disabled={!!editingItem} placeholder="VD: MA_LK" />
          </Form.Item>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <Form.Item
            name="kieuDuLieu"
            label="Kiểu dữ liệu"
            rules={[{ required: true, message: 'Vui lòng chọn kiểu dữ liệu' }]}
          >
            <Select>
              <Option value="Chuỗi">Chuỗi</Option>
              <Option value="Số">Số</Option>
              <Option value="Ngày tháng">Ngày tháng</Option>
            </Select>
          </Form.Item>
          <Form.Item name="kichThuocToiDa" label="Kích thước tối đa">
            <Input placeholder="VD: 100 hoặc n" />
          </Form.Item>
        </div>

        <Form.Item name="dienGiai130" label="Diễn giải theo QĐ 130/QĐ-BYT">
          <TextArea rows={3} placeholder="Nhập diễn giải gốc theo QĐ 130..." />
        </Form.Item>

        <Form.Item
          name="dienGiai4750"
          label="Đính chính / Diễn giải theo QĐ 4750/QĐ-BYT"
        >
          <TextArea rows={2} placeholder="Nội dung sửa đổi hoặc diễn giải theo QĐ 4750 (nếu có)..." />
        </Form.Item>

        <Form.Item
          name="dienGiai3176"
          label="Nội dung diễn giải theo QĐ 3176/QĐ-BYT"
        >
          <TextArea rows={2} placeholder="Nội dung sửa đổi theo QĐ 3176 (nếu có)..." />
        </Form.Item>

        <Form.Item
          name="suaDoi3556"
          label="Sửa đổi, bổ sung mới theo QĐ 3556/QĐ-BYT"
        >
          <TextArea rows={3} placeholder="Nội dung sửa đổi, bổ sung mới theo QĐ 3556/QĐ-BYT..." />
        </Form.Item>

        <Form.Item name="dieuChinh" label="Ghi chú / Trạng thái điều chỉnh">
          <Input placeholder="VD: Sửa đổi (QĐ 3556), Để giá trị null (3556)..." />
        </Form.Item>
      </Form>
    </Modal>
  );
}

