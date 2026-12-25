# Hướng Dẫn Sử Dụng & Tài Liệu Kỹ Thuật: Module Dự Trù Thiết Bị Hàng Năm

> **Đường dẫn giao diện**: `/annual-procurement` (mặc định mở phân hệ **CNTT - Thiết bị Tin học**, hỗ trợ mở rộng **VTYT** và **Hành chính Quản trị** qua tham số `?domain=CNTT|VTYT|HANH_CHINH`).

---

## 1. Tổng quan Kiến trúc & Cô lập Module

Module được thiết kế độc lập hoàn toàn (Zero Regression), sẵn sàng mở rộng đa lĩnh vực (`asset_domain`: `CNTT`, `VTYT`, `HANH_CHINH`, `KHAC`):
- **Giao diện**: `src/app/(modules)/annual-procurement/`
- **API Routes**: `src/app/api/annual-procurement/`
- **Business Logic & Helpers**: `src/lib/annual-procurement/`
- **Cô lập dữ liệu**: Chỉ đọc (Read-Only) gợi ý danh mục từ `AssetInventoryCatalog` và nhân sự/khoa từ `Department`, `Staff`. Toàn bộ quy tắc đồng nhất tên được lưu tại bảng riêng `AnnualProcurementNameMapping`.

---

## 2. Cấu trúc Database (Prisma Models)

| Model | Mục đích | Trường chính & Quan hệ |
| :--- | :--- | :--- |
| `AnnualProcurementCampaign` | Lưu các Đợt dự trù theo năm và lĩnh vực | `asset_domain`, `year`, `code`, `title`, `campaignType` (`MAIN` \| `SUPPLEMENT`), `hospitalName`, `reportTitle`, `deadline`, `status` (`OPEN` \| `CLOSED`). Quan hệ `1-N` với `AnnualProcurementRequest`. |
| `AnnualProcurementRequest` | Phiếu dự trù của từng Khoa/Phòng trong 1 Đợt | `campaignId`, `ma_khoa`, `ten_khoa`, `reportTitle`, `reportDate`, `preparerName`, `deptHeadName`, `status` (`DRAFT` \| `SUBMITTED` \| `RECEIVED` \| `RETURNED` \| `APPROVED`), `sourceType` (`WEB_FORM` \| `PAPER_OCR` \| `FILE_IMPORT`), `signedScanUrl`, `returnReason`. Unique `[campaignId, ma_khoa]`. |
| `AnnualProcurementItem` | Chi tiết các mặt hàng trên phiếu dự trù | `requestId`, `rowOrder`, `catalogId`, `itemName` (tên gốc Khoa nhập), `standardName` (tên chuẩn sau đồng nhất), `unit`, `requestedQty`, `approvedQty`, `purpose`, `reason`, `note`, `reviewNote`. |
| `AnnualProcurementNameMapping` | Quy tắc ánh xạ đồng nhất tên riêng của module | `asset_domain`, `rawName`, `rawNameNorm`, `standardName`, `standardUnit`, `catalogId`. Unique `[asset_domain, rawNameNorm]`. |
| `AnnualProcurementSetting` | Cấu hình công cụ OCR / AI Vision của module | `key` (`OCR_PROVIDER`, `OCR_ENDPOINT_URL`, `OCR_MODEL_NAME`, `OCR_API_KEY`), `value`. |

---

## 3. Tài liệu API Routes

### 3.1. `GET /api/annual-procurement/context?domain=CNTT`
- **Mục đích**: Khởi tạo ngữ cảnh người dùng, danh mục Khoa/Phòng, Nhân sự, Danh mục thiết bị gợi ý theo `asset_domain`, ĐVT và danh sách Đợt dự trù.
- **Response `200`**: Trả về `{ domain, domainMeta, userContext, departments, staff, catalogs, campaigns, mappings }`.
- **Lỗi**: `401` (Chưa đăng nhập), `500` (Lỗi máy chủ).

### 3.2. `GET / POST / PATCH /api/annual-procurement/campaigns`
- **GET**: Lấy danh sách Đợt theo `domain`.
- **POST** (Admin / Phòng phụ trách): Mở đợt dự trù mới.
  ```json
  {
    "asset_domain": "CNTT",
    "year": 2027,
    "title": "Dự trù thiết bị tin học năm 2027 (Đợt chính thức)",
    "campaignType": "MAIN",
    "reportTitle": "DỰ TRÙ THIẾT BỊ TIN HỌC NĂM 2027"
  }
  ```
- **PATCH**: Đóng/Mở lại đợt (`status: "OPEN" | "CLOSED"`), cập nhật hạn nộp/tiêu đề.
- **Lỗi**: `400`, `401`, `403`, `404`, `500`.

### 3.3. `GET / POST /api/annual-procurement/requests`
- **GET**:
  - `?campaignId=...&ma_khoa=...`: Lấy chi tiết phiếu của 1 khoa (kèm `items`).
  - `?campaignId=...&mode=progress`: Lấy tiến độ nộp của toàn bộ Khoa/Phòng (chỉ Admin/Phòng phụ trách).
- **POST**: Lưu nháp (`action: "SAVE_DRAFT"`), Khoa gửi chính thức (`action: "SUBMIT"`), hoặc Phòng phụ trách lưu trực tiếp từ bản giấy (`action: "ADMIN_RECEIVE"`).
  - Quy tắc khóa: Nếu phiếu đã ở trạng thái `SUBMITTED`, `RECEIVED`, hoặc `APPROVED`, tài khoản Khoa không thể tự sửa (`403`).

### 3.4. `POST /api/annual-procurement/requests/[id]/review`
- **Mục đích** (Admin / Phòng phụ trách): Tiếp nhận & khóa phiếu (`RECEIVE`), Trả lại Khoa sửa (`RETURN` kèm `returnReason`), Lưu số lượng duyệt từng dòng (`SAVE_REVIEW`), hoặc Chốt duyệt tổng hợp (`APPROVE`).

### 3.5. `GET / POST / DELETE /api/annual-procurement/merge-names`
- **GET**: Thống kê các tên hàng gốc trong Đợt (`?campaignId=...&domain=CNTT`).
- **POST**: Gộp nhiều tên đồng nghĩa (`rawNames: ["Cây máy tính", "Máy tính để bàn"]`) về `standardName` chuẩn, lưu quy tắc vào `AnnualProcurementNameMapping`.
- **DELETE**: Hủy quy tắc gộp tên cho `rawName` / `mappingId`.

### 3.6. `GET /api/annual-procurement/summary?campaignId=...&export=excel`
- **Mục đích**: Tổng hợp số lượng toàn bệnh viện gom theo `standardName || itemName`. Khi truyền `export=excel`, trả về file `.xlsx` gồm 2 sheet: *Tổng hợp theo mặt hàng* và *Chi tiết theo từng Khoa*.

### 3.7. `POST /api/annual-procurement/upload-scan` & `GET /api/annual-procurement/scan-file?name=...`
- Lưu và phục vụ ảnh chụp / PDF bản giấy có chữ ký tươi tại `public/uploads/annual-procurement/`.

### 3.8. `POST /api/annual-procurement/parse-document` & `GET/POST /api/annual-procurement/ocr-settings`
- Đọc trực tiếp file mềm `.docx` (`mammoth` + `cheerio`), `.xlsx` (`exceljs`), `.pdf` (`pdf-parse`), xử lý văn bản OCR cục bộ (`tesseract.js` trên trình duyệt), hoặc gọi AI Vision theo cấu hình nội bộ/tùy chọn (`INTERNAL_OLLAMA_VISION`, `OPENAI_COMPATIBLE`, `GEMINI`).

---

## 4. Hướng dẫn Sử dụng Nhanh (User Guide)

### Dành cho Khoa / Phòng
1. Vào mục **Dự trù Thiết bị Hàng năm**, chọn đúng **Đợt dự trù** đang mở.
2. Tại tab **Phiếu dự trù của Khoa**, kiểm tra tên Khoa, Ngày lập, chọn **Người lập biểu** và **Phụ trách khoa**.
3. Nhập từng dòng thiết bị (gõ để chọn gợi ý từ danh mục hoặc gõ tên mới), chọn ĐVT, Số lượng, Mục đích sử dụng, Lý do dự trù.
4. Bấm **Lưu nháp** → bấm **Xem mẫu A4 / In / Xuất Word** để in ra giấy ký tươi.
5. (Tùy chọn) Đính kèm ảnh/PDF bản đã ký tươi → bấm **Gửi Phòng Công nghệ thông tin** (sau khi gửi, phiếu tự động khóa chỉnh sửa).

### Dành cho Phòng CNTT (hoặc Bộ phận Tổng hợp)
1. **Mở đợt**: Tại tab **Tổng hợp & Quản lý Đợt**, bấm **Mở Đợt dự trù mới** theo năm.
2. **Nếu Khoa đã nộp bản giấy**: Vào tab **Nhập từ Bản giấy (OCR / AI)** → tải ảnh chụp hoặc file `.docx`/`.xlsx`/`.pdf` → kiểm tra đối soát ảnh gốc bên trái & bảng dữ liệu bên phải → bấm **Lưu & Tiếp nhận**.
3. **Thẩm định & Tiếp nhận**: Vào tab **Tiến độ & Tiếp nhận**, xem chi tiết từng khoa, nhập **SL CNTT duyệt**, bấm **Tiếp nhận & Khóa** hoặc **Trả lại Khoa sửa**.
4. **Đồng nhất tên dự trù**: Vào tab **Đồng nhất tên dự trù**, tick chọn các tên gần giống nhau (VD: *Cây máy tính*, *Máy tính để bàn*) → bấm **Gộp về Tên chuẩn**.
5. **Tổng hợp & Xuất Excel**: Vào tab **Tổng hợp & Quản lý Đợt**, kiểm tra số liệu cộng dồn theo tên chuẩn và bấm **Xuất Excel Tổng hợp (.xlsx)**.

