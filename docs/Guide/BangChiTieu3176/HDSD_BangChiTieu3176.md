# Hướng dẫn sử dụng & Tài liệu kỹ thuật: Từ điển Bảng Chỉ Tiêu XML (QĐ 130 / 4750 / 3176 / 3556)

## 1. Mục đích sử dụng
Module **Từ điển Bảng Chỉ Tiêu XML** (`/htqlbenhvien/bang-chi-tieu-3176`) cung cấp giao diện tra cứu, quản trị và đồng bộ cấu trúc 16 bảng dữ liệu đầu ra BHYT (`Check-in` và `XML1`–`XML15`) theo chuỗi văn bản quy phạm của Bộ Y tế:
- **QĐ 130/QĐ-BYT** (18/01/2023)
- **QĐ 4750/QĐ-BYT** (29/12/2023)
- **QĐ 3176/QĐ-BYT** (29/10/2024)
- **QĐ 1931/QĐ-BYT** (29/06/2026)
- **QĐ 3556/QĐ-BYT** (18/11/2026) – Sửa đổi, bổ sung một số trường dữ liệu tại QĐ 3176/QĐ-BYT và QĐ 130/QĐ-BYT.

---

## 2. Kiến trúc Component & Luồng dữ liệu (Data Flow)

### Các file trong module
| Thành phần | Đường dẫn | Vai trò |
|---|---|---|
| Trang chính | `src/app/bang-chi-tieu-3176/page.tsx` | Quản lý state, tải/lưu dữ liệu qua API, tìm kiếm, lọc trạng thái, đồng bộ chuẩn và điều phối modal/table. |
| Bảng hiển thị | `src/app/bang-chi-tieu-3176/_components/XmlDictionaryTable.tsx` | Hiển thị bảng chỉ tiêu theo từng tab XML, thống kê số lượng, lọc theo quy định, import/export Excel. |
| Modal thêm/sửa | `src/app/bang-chi-tieu-3176/_components/XmlDictionaryModal.tsx` | Form thêm mới hoặc chỉnh sửa chi tiết 1 chỉ tiêu đầy đủ các cột QĐ 130, 4750, 3176, 3556. |
| Parser & Types | `src/app/api/xml-dictionary/xml-dictionary.utils.ts` | Định nghĩa `XmlDictionaryItem`, hàm parse tự động 16 sheet Excel chuẩn, hàm tạo file mẫu Excel. |
| API Route | `src/app/api/xml-dictionary/route.ts` | Đọc/ghi file `data/xml-dictionary.json` và thực hiện đồng bộ từ `mau/quyetdinh3176/`. |

### Luồng xử lý dữ liệu
1. Khi mở trang, `BangChiTieuPage` gọi `GET /htqlbenhvien/api/xml-dictionary` để nạp toàn bộ danh sách bảng (`Check-in`, `XML1`–`XML15`).
2. Khi nhấn **Đồng bộ chuẩn QĐ 3556**, client gọi `POST /htqlbenhvien/api/xml-dictionary` với `{ action: "sync-standard" }`. Server đọc file `mau/quyetdinh3176/261116_Chuan du lieu dau ra (sua 3176)_Final.xlsx`, parse toàn bộ 16 sheet (tự bỏ qua các dòng `Ghi chú:` cuối bảng), chuẩn hóa thứ tự bảng và ghi vào `data/xml-dictionary.json`.
3. Khi thêm/sửa chỉ tiêu hoặc nhập Excel đơn lẻ, client cập nhật danh sách và gửi `POST /htqlbenhvien/api/xml-dictionary` để lưu toàn bộ từ điển mới.
4. Dữ liệu vẫn giữ nguyên trường `chiTieu` và `dinhChinh4750` để đảm bảo tương thích ngược với màn hình cấu hình luật kiểm tra XML (`RuleSettings.tsx`).

---

## 3. Tài liệu API Routes

### `GET /htqlbenhvien/api/xml-dictionary`
- **Mô tả**: Lấy toàn bộ từ điển chỉ tiêu XML (`Check-in`, `XML1`–`XML15`).
- **Response `200 OK`**:
```json
{
  "Check-in": [
    {
      "stt": 1,
      "chiTieu": "MA_LK",
      "kieuDuLieu": "Chuỗi",
      "kichThuocToiDa": "100",
      "dienGiai130": "Là mã đợt điều trị duy nhất...",
      "dinhChinh4750": "",
      "dienGiai4750": "",
      "dienGiai3176": "",
      "suaDoi3556": "",
      "dieuChinh": ""
    }
  ],
  "XML1": []
}
```
- **Response `500`**: `{ "error": "..." }` khi có lỗi đọc file hệ thống.

### `POST /htqlbenhvien/api/xml-dictionary`
- **Headers**: `Content-Type: application/json`
- **Chế độ 1 – Đồng bộ từ file chuẩn QĐ 3556/3176**:
  - **Request Body**:
    ```json
    { "action": "sync-standard" }
    ```
  - **Response `200 OK`**:
    ```json
    {
      "success": true,
      "message": "Đã đồng bộ 476 chỉ tiêu từ 16 bảng chuẩn.",
      "data": { "...": [] },
      "matchedSheets": [{ "sheetName": "Bang Check-in", "xmlKey": "Check-in", "count": 26 }],
      "totalItems": 476
    }
    ```
- **Chế độ 2 – Lưu dữ liệu từ điển cập nhật**:
  - **Request Body**: Object `Record<string, XmlDictionaryItem[]>`.
  - **Response `200 OK`**: `{ "success": true, "message": "Đã lưu thành công." }`
  - **Response `400 Bad Request`**: `{ "error": "Dữ liệu gửi lên không đúng định dạng từ điển XML." }`
  - **Response `500 Internal Server Error`**: `{ "error": "..." }`

---

## 4. Hướng dẫn thao tác người dùng (User Guide)

1. **Đồng bộ bộ chỉ tiêu chuẩn QĐ 3556/3176**:
   - Mở trang `/htqlbenhvien/bang-chi-tieu-3176`.
   - Bấm nút **Đồng bộ chuẩn QĐ 3556** ở góc trên bên phải và xác nhận **Đồng bộ ngay** để nạp đầy đủ 16 bảng từ file chuẩn của Bộ Y tế.
2. **Tra cứu và lọc các trường thay đổi**:
   - Chọn tab bảng tương ứng (`Check-in`, `XML1`–`XML15`). Tab có chấm vàng biểu thị bảng có thay đổi mới theo QĐ 3556.
   - Nhập từ khóa vào ô tìm kiếm để tìm theo tên trường hoặc nội dung diễn giải ở cả 4 quyết định.
   - Dùng bộ lọc bên cạnh để lọc nhanh: **Có sửa đổi QĐ 3556**, **Có sửa đổi QĐ 3176**, **Có sửa đổi QĐ 4750**, hoặc **Các trường để null**.
3. **Chỉnh sửa hoặc nhập/xuất Excel**:
   - Bấm biểu tượng cây bút ở cột **Sửa** để cập nhật chi tiết một chỉ tiêu, hoặc bấm **Thêm chỉ tiêu** để bổ sung trường mới.
   - Bấm **Tải File Mẫu** để xuất Excel bảng đang xem, hoặc bấm **Nhập Excel** để nạp file mẫu đơn lẻ (upsert theo `Chỉ tiêu`) hoặc file chuẩn nhiều sheet.
4. **Đồng bộ nhanh giữa Local và Server bằng JSON**:
   - Tại máy local: bấm **Export JSON** ở thanh công cụ phía trên để tải về file `xml-dictionary-3176-3556.json` chứa toàn bộ 16 bảng.
   - Tại server: bấm **Import JSON**, chọn file vừa tải và xác nhận **Import ngay** để nạp toàn bộ dữ liệu lên server. *(Lưu ý: cần đảm bảo server có quyền ghi thư mục `/app/data` nếu chạy trong Docker).*

