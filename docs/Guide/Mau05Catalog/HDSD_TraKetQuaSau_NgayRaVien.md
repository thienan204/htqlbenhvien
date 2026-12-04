# HƯỚNG DẪN QUẢN LÝ DỊCH VỤ ĐƯỢC PHÉP TRẢ KẾT QUẢ SAU NGÀY RA VIỆN (MẪU 05/DM)

---

## 1. MỤC ĐÍCH & NGHIỆP VỤ BỆNH VIỆN

Theo quy định giám định BHYT, phần lớn dịch vụ kỹ thuật (DVKT) trong **XML3** phải có ngày kết quả (`NGAY_KQ`) không lớn hơn ngày ra viện (`XML1.NGAY_RA`). Tuy nhiên, một số dịch vụ chuyên biệt (như vi khuẩn nuôi cấy, giải phẫu bệnh, xét nghiệm gửi tuyến...) được Cổng BHYT cho phép **Trả kết quả sau ngày ra viện**.

Hệ thống cung cấp cơ chế trọn vẹn:
1. Lưu trữ cờ **`tra_ket_qua_sau`** trên danh mục **Mẫu 05/DM** (`Mau05Catalog`).
2. Hỗ trợ nút **"Cập nhật Trả KQ sau"** từ file Excel chuẩn BHYT (chỉ cập nhật duy nhất trường `tra_ket_qua_sau`, **tuyệt đối bảo toàn 100% đơn giá, tên DV, yêu cầu mã máy và các thông tin khác của viện**).
3. Lọc, tra cứu, bật/tắt trực tiếp từng dòng hoặc hàng loạt theo checkbox.
4. Tự động tích hợp loại trừ trong quy tắc kiểm tra **XML3 (`NGAY_KQ > XML1.NGAY_RA`)** để không báo lỗi xuất toán nhầm cho các dịch vụ hợp lệ này.

---

## 2. CƠ SỞ DỮ LIỆU & API ROUTES

### 2.1. Trường dữ liệu mới trong Prisma (`Mau05Catalog`)
* **`tra_ket_qua_sau`** (`Boolean? @default(false)`): Đánh dấu `true` nếu DVKT được phép trả kết quả sau ngày ra viện.

### 2.2. API Cập nhật riêng trường Trả kết quả sau
* **Endpoint**: `POST /api/mau05-catalog/sync-tra-kq-sau`
* **Mục đích**: Nhận danh sách dòng từ file Excel (có cột `Mã` / `MA_DICH_VU` và cột `Trả kết quả sau` chứa `Có` / `Không`), đối chiếu và **chỉ cập nhật duy nhất trường `tra_ket_qua_sau`** cho các dịch vụ đang hiệu lực (`isActive = true`). Không sửa các trường khác và không tự ý thêm mới mã chưa có.
* **Request Body**:
```json
{
  "rows": [
    { "Mã": "01.0303.00", "Tên DVKT": "Siêu âm...", "Trả kết quả sau": "Không" },
    { "Mã": "22.0012.1234", "Tên DVKT": "Nuôi cấy...", "Trả kết quả sau": "Có" }
  ]
}
```
* **Response (`200 OK`)**:
```json
{
  "success": true,
  "totalParsedCodes": 3471,
  "updatedToTrueCount": 120,
  "updatedToFalseCount": 5,
  "unchangedCount": 3340,
  "missingInDbCount": 6,
  "message": "Đã cập nhật thành công trường \"Trả kết quả sau\"..."
}
```

### 2.3. API Lấy Master Data kiểm tra XML
* **Endpoint**: `GET /api/dynamic-master?refs=Mau05_TRA_KQ_SAU`
* **Mục đích**: Trả về tập hợp `MA_DICH_VU` đang `isActive = true` và `tra_ket_qua_sau = true`.

---

## 3. TÍCH HỢP RULE KIỂM TRA XML3

* **Rule ID**: `1767176843600` (`NGAY_KQ lớn hơn NGAY_RA ngày ra viện`)
* **Biểu thức**: `XML3.NGAY_KQ > XML1.NGAY_RA && !EXISTS_IN('Mau05_TRA_KQ_SAU', MA_DICH_VU)`
* **Hành vi**: Khi hồ sơ có `XML3.NGAY_KQ > XML1.NGAY_RA`, hệ thống tự động tra cứu danh mục `Mau05_TRA_KQ_SAU`. Nếu mã dịch vụ nằm trong danh sách được trả kết quả sau, hồ sơ được **loại trừ hợp lệ**, không bị cảnh báo xuất toán.

---

## 4. HƯỚNG DẪN THAO TÁC TRÊN GIAO DIỆN (`/htqlbenhvien/mau05-catalog`)

1. **Cập nhật hàng loạt từ file Excel Cổng BHYT**:
   * Bấm nút **`Cập nhật Trả KQ sau`** màu xanh tím trên thanh công cụ.
   * Chọn file Excel có cột **`Mã`** (hoặc `MA_DICH_VU`) và cột **`Trả kết quả sau`** (`Có` / `Không`).
   * Hệ thống tự động cập nhật duy nhất cờ Trả KQ sau mà không đụng chạm tới đơn giá, quy trình hay dữ liệu khác. Sau khi chạy xong, hộp thoại thống kê chi tiết sẽ hiện ra.
2. **Tra cứu nhanh**:
   * Bấm trực tiếp vào thẻ KPI **"Được trả KQ sau RV"** trên đầu trang, hoặc chọn bộ lọc **`Trả KQ sau: Tất cả`** $\rightarrow$ **`✅ Được trả KQ sau (Có)`**.
3. **Chỉnh sửa thủ công / Hàng loạt**:
   * Gạt công tắc trực tiếp ở cột **`Trả KQ sau (Ngày RV)`** trên từng dòng, hoặc tích chọn nhiều dòng bằng checkbox rồi bấm **`Cho trả KQ sau (N)`** / **`Bỏ trả KQ sau (N)`**.

