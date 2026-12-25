import type { ProcurementRequestDTO } from './types';

function escapeHtml(text: string): string {
    return (text || '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;');
}

export function formatProcurementQty(qty: number | null | undefined): string {
    const val = Number(qty || 0);
    if (val <= 0) return '0';
    return val < 10 ? `0${val}` : String(val);
}

export function formatVietnameseDateLine(locationName: string, isoDate: string): string {
    const d = isoDate ? new Date(isoDate) : new Date();
    const valid = Number.isNaN(d.getTime()) ? new Date() : d;
    const day = String(valid.getDate()).padStart(2, '0');
    const month = String(valid.getMonth() + 1).padStart(2, '0');
    const year = valid.getFullYear();
    return `${locationName || 'Lạng Sơn'}, ngày ${day} tháng ${month} năm ${year}`;
}

export function buildWordDocumentHtml(req: ProcurementRequestDTO): string {
    const rowsHtml = (req.items || [])
        .map((item, idx) => {
            return `
            <tr>
                <td style="border:1px solid #000;padding:6px 5px;text-align:center;vertical-align:top;">${idx + 1}</td>
                <td style="border:1px solid #000;padding:6px 6px;text-align:left;vertical-align:top;">${escapeHtml(item.itemName)}</td>
                <td style="border:1px solid #000;padding:6px 5px;text-align:center;vertical-align:top;">${escapeHtml(item.unit)}</td>
                <td style="border:1px solid #000;padding:6px 5px;text-align:center;vertical-align:top;">${formatProcurementQty(item.requestedQty)}</td>
                <td style="border:1px solid #000;padding:6px 6px;text-align:left;vertical-align:top;">${escapeHtml(item.purpose || '')}</td>
                <td style="border:1px solid #000;padding:6px 6px;text-align:left;vertical-align:top;">${escapeHtml(item.reason || '')}</td>
                <td style="border:1px solid #000;padding:6px 6px;text-align:left;vertical-align:top;">${escapeHtml(item.note || '')}</td>
            </tr>`;
        })
        .join('\n');

    const dateLine = formatVietnameseDateLine(req.locationName, req.reportDate);

    return `<!DOCTYPE html>
<html xmlns:o="urn:schemas-microsoft-com:office:office"
      xmlns:w="urn:schemas-microsoft-com:office:word"
      xmlns="http://www.w3.org/TR/REC-html40">
<head>
<meta charset="utf-8" />
<title>${escapeHtml(req.reportTitle)}</title>
<style>
  @page {
    size: A4 portrait;
    margin: 18mm 15mm 18mm 20mm;
  }
  body {
    font-family: "Times New Roman", Times, serif;
    font-size: 13pt;
    color: #000;
    line-height: 1.35;
  }
  table.data-table {
    width: 100%;
    border-collapse: collapse;
    margin-top: 10px;
    font-size: 12pt;
  }
  table.data-table th {
    border: 1px solid #000;
    padding: 6px 5px;
    text-align: center;
    font-weight: bold;
    vertical-align: middle;
  }
  table.sig-table {
    width: 100%;
    border-collapse: collapse;
    margin-top: 12px;
    font-size: 13pt;
  }
</style>
</head>
<body>
  <div style="text-align:left;margin-bottom:14px;">
    <div style="font-size:12.5pt;">${escapeHtml(req.hospitalName.toUpperCase())}</div>
    <div style="font-size:12.5pt;font-weight:bold;">${escapeHtml(req.ten_khoa.toUpperCase())}</div>
  </div>

  <div style="text-align:center;font-weight:bold;font-size:14pt;margin:10px 0 14px 0;">
    ${escapeHtml(req.reportTitle.toUpperCase())}
  </div>

  <table class="data-table">
    <thead>
      <tr>
        <th style="width:6%;">Stt</th>
        <th style="width:23%;">Tên hàng</th>
        <th style="width:9%;">Đơn vị tính</th>
        <th style="width:9%;">Số lượng</th>
        <th style="width:18%;">Mục đích sử dụng</th>
        <th style="width:21%;">Lý do dự trù</th>
        <th style="width:14%;">Ghi chú</th>
      </tr>
    </thead>
    <tbody>
      ${rowsHtml || '<tr><td colspan="7" style="border:1px solid #000;padding:10px;text-align:center;">Chưa có mặt hàng nào</td></tr>'}
    </tbody>
  </table>

  <table class="sig-table">
    <tr>
      <td style="width:45%;text-align:center;vertical-align:top;"></td>
      <td style="width:55%;text-align:center;font-style:italic;padding-top:8px;">
        ${escapeHtml(dateLine)}
      </td>
    </tr>
    <tr>
      <td style="width:45%;text-align:center;font-weight:bold;padding-top:4px;vertical-align:top;">
        NGƯỜI LẬP BIỂU
      </td>
      <td style="width:55%;text-align:center;font-weight:bold;padding-top:4px;vertical-align:top;">
        PHỤ TRÁCH KHOA
      </td>
    </tr>
    <tr>
      <td style="height:68px;"></td>
      <td style="height:68px;"></td>
    </tr>
    <tr>
      <td style="text-align:center;font-weight:bold;">
        ${escapeHtml((req.preparerName || '').toUpperCase())}
      </td>
      <td style="text-align:center;font-weight:bold;">
        ${escapeHtml((req.deptHeadName || '').toUpperCase())}
      </td>
    </tr>
  </table>
</body>
</html>`;
}

