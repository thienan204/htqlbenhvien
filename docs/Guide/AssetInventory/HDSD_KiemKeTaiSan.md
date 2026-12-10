# Hướng dẫn Sử dụng & Tài liệu Kỹ thuật: Module Kiểm kê Tài sản (`/asset-inventory`)

## 1. Mục đích & Phạm vi
Module **Kiểm kê Tài sản theo Khoa/Phòng** hoạt động độc lập tại đường dẫn `/asset-inventory` (không ảnh hưởng đến dữ liệu và nghiệp vụ hiện tại của các module khác), cho phép:
- Quản lý **Đoàn kiểm kê** & danh sách **Thành viên** theo từng năm (hỗ trợ chọn từ nhân sự `Staff` và phân công khoa phụ trách).
- Các Khoa/Phòng upload file Excel mẫu (`kiểm kê tài sản 2026.xlsx`) → hiển thị **List Form** tùy chỉnh (thêm, sửa, xóa, gán danh mục) → lưu vào cơ sở dữ liệu theo đúng `ma_khoa` và năm kiểm kê.
- **Chuẩn hóa & Gom nhóm Danh mục 42 Khoa**: Gom nhiều tên viết khác nhau ở các khoa (VD: *"Máy tính HP"*, *"Cây máy vi tính HP"*) về **1 Danh mục chuẩn duy nhất**, trong khi vẫn giữ tên gốc trên biên bản của từng khoa.
- **Khóa sổ kiểm kê theo năm** & **Xuất Excel Biên bản** giữ nguyên đúng định dạng chuẩn bệnh viện.
- **Đồng bộ 2 chiều với Quản lý Thiết bị (`/equipment-management/list`)**:
  - Chốt kiểm kê năm 2026 → Đồng bộ sang `SystemCategory`, `Warehouse` và `Equipment` làm **số lượng tồn đầu năm 2027** của từng khoa (hỗ trợ Cách A: gộp 1 dòng hoặc tách từng mã QR riêng).
  - Từ Quản lý Thiết bị → Bấm **"Tạo kiểm kê năm"** để sinh nhanh biên bản kiểm kê năm mới từ tồn thiết bị đang quản lý.

---

## 2. Cấu trúc Database (Prisma Models mới)

| Model | Mục đích | Quan hệ chính |
| :--- | :--- | :--- |
| `AssetInventoryCatalog` | Danh mục tài sản chuẩn toàn viện (`HANH_CHINH`, `CNTT`, `VTYT`, `KHAC`) và danh sách tên biến thể (`aliases`) | `items -> AssetInventoryItem[]` |
| `AssetInventoryTeam` | Danh mục Đoàn kiểm kê theo năm và mảng `assigned_departments` (`ma_khoa`) | `members -> AssetInventoryTeamMember[]`, `sessions` |
| `AssetInventoryTeamMember` | Thành viên trong Đoàn (xưng hô, họ tên, chức vụ, đại diện, vai trò) | `team`, `staff?` |
| `AssetInventorySession` | Biên bản kiểm kê của 1 Khoa trong 1 Năm, lưu trạng thái `is_locked`, `members` (JSON), `synced_to_equipment_at` | `department (ma_khoa)`, `team?`, `items` |
| `AssetInventoryItem` | Chi tiết 17 cột kiểm kê + `catalog_id`, `equipment_id`, `split_qr_on_sync`, `synced_equipment_ids` | `session`, `catalog?`, `equipment?` |
| `AssetEquipmentStaging` | Bảng Tạm Chuẩn hóa theo mảng chuyên môn (`CNTT`, `VTYT`, `HANH_CHINH`) trước khi lưu vào Kho `Equipment` | `session`, `department`, `catalog?`, `inventory_item?` |

---

## 3. Tài liệu API Routes (`src/app/api/asset-inventory/...`)

| Endpoint | Method | Chức năng chính | Mã trả về |
| :--- | :--- | :--- | :--- |
| `/api/asset-inventory/staging` | `GET` | Lấy danh sách Bảng Tạm lọc theo năm, khoa, mảng (`CNTT`/`VTYT`/`HANH_CHINH`), trạng thái (`PENDING`/`CLEANED`/`COMMITTED`) | `200`, `500` |
| `/api/asset-inventory/staging/pull` | `POST` | Đưa dữ liệu từ biên bản kiểm kê (1 khoa hoặc toàn viện) vào Bảng Tạm | `200`, `401`, `403`, `404` |
| `/api/asset-inventory/staging/[id]` | `PUT` / `DELETE` | Cập nhật dòng tạm, tách thành nhiều dòng theo số lượng (`action: "SPLIT_ROWS"`), hoặc xóa dòng tạm | `200`, `400`, `401`, `404` |
| `/api/asset-inventory/staging/bulk-clean` | `POST` | Chuẩn hóa tên/danh mục hàng loạt nhiều dòng trong Bảng Tạm và đánh dấu `CLEANED` | `200`, `400`, `401` |
| `/api/asset-inventory/staging/commit` | `POST` | Lưu chính thức các dòng đã làm sạch từ Bảng Tạm vào Kho khoa (`Warehouse` + `Equipment`) | `200`, `400`, `401` |
| `/api/asset-inventory/staging/cleanup-equipment` | `POST` | Thu hồi các thiết bị đồng bộ mã `KKxx_*` chưa phát sinh phiếu/bảo trì khỏi Kho chính thức về lại trạng thái `CLEANED` | `200`, `401`, `403` |
| `/api/asset-inventory/compare` | `GET` | Đối chiếu số lượng giữa Bản kiểm kê 2026 gốc (`MAIN`), Bảng Tạm, Kho khoa (`Equipment`) và Bản sau làm sạch (`AFTER_CLEAN`) | `200`, `500` |
| `/api/asset-inventory/context` | `GET` | Lấy thông tin user (`isAdmin`, `ma_khoa`), danh sách khoa, nhân sự, các năm kiểm kê | `200`, `500` |
| `/api/asset-inventory/parse` | `POST` | Upload `FormData (file)` `.xlsx`, parse thông tin đoàn, thành viên, tài sản và tự khớp khoa + danh mục chuẩn | `200`, `400` |
| `/api/asset-inventory/sessions` | `GET` | Lấy danh sách biên bản theo `year`, `ma_khoa` và `include_departments=true` (tiến độ 42 khoa) | `200`, `500` |
| `/api/asset-inventory/sessions` | `POST` | Lưu biên bản & danh sách tài sản từ List Form (`overwrite=true` để ghi đè nếu chưa khóa sổ) | `201`, `400`, `401`, `403`, `409` |
| `/api/asset-inventory/sessions/[id]` | `GET` / `PUT` / `DELETE` | Xem chi tiết; cập nhật hoặc khóa/mở khóa (`action: "LOCK" \| "UNLOCK"`); xóa biên bản chưa khóa | `200`, `401`, `403`, `404` |
| `/api/asset-inventory/sessions/lock-year` | `POST` | Khóa sổ / mở khóa hàng loạt cả năm (`{ inventory_year, action }`) — chỉ Admin | `200`, `400`, `403` |
| `/api/asset-inventory/sessions/[id]/export` | `GET` | Tải file `.xlsx` đúng mẫu Biên bản kiểm kê (`?use_standard_name=true\|false`) | `200`, `404`, `500` |
| `/api/asset-inventory/sessions/[id]/sync-to-equipment` | `POST` | Đồng bộ danh mục & thiết bị sang `SystemCategory`, `Warehouse`, `Equipment` (`{ item_ids, split_map }`) | `200`, `400`, `401`, `403`, `404` |
| `/api/asset-inventory/generate-from-equipment` | `POST` | Tạo phiên kiểm kê năm mới từ `Equipment` hoặc kế thừa từ năm trước (`{ inventory_year, scope, source_mode }`) | `200`, `400`, `401`, `403`, `404` |
| `/api/asset-inventory/items` & `/items/[id]` | `GET` / `POST` / `PUT` / `DELETE` | Quản lý từng dòng tài sản kiểm kê (tự tính cột Chênh lệch, chặn sửa nếu biên bản đã khóa) | `200`, `201`, `400`, `403`, `404` |
| `/api/asset-inventory/teams` & `/teams/[id]` | `GET` / `POST` / `PUT` / `DELETE` | Quản lý Đoàn kiểm kê, thành viên và phân công khoa phụ trách | `200`, `201`, `400`, `401`, `404` |
| `/api/asset-inventory/catalogs` & `/catalogs/merge` | `GET` / `POST` / `PUT` / `DELETE` | Quản lý Danh mục chuẩn và gộp nhiều tên biến thể ở 42 khoa về 1 danh mục duy nhất | `200`, `201`, `400`, `401`, `404` |

### Ví dụ Payload `POST /api/asset-inventory/sessions/[id]/sync-to-equipment`
```json
{
  "item_ids": ["cm123item1", "cm123item2"],
  "split_map": {
    "cm123item1": false,
    "cm123item2": true
  }
}
```
- **Response `200`**:
```json
{
  "message": "Đồng bộ thành công vào Kho Phòng Quản lý chất lượng: tạo mới 5 thiết bị, cập nhật 0 thiết bị.",
  "warehouseName": "Kho Phòng Quản lý chất lượng",
  "createdCount": 5,
  "updatedCount": 0,
  "totalSyncedItems": 2
}
```

---

## 4. Hướng dẫn thao tác nhanh cho Người dùng (User Guide)

### Dành cho Ban Kiểm kê / Quản trị viên
1. **Bước 1 — Cập nhật Đoàn kiểm kê**: Vào tab **Đoàn kiểm kê & Thành viên** → bấm **Tạo Đoàn kiểm kê**, chọn năm (VD: `2026`), thêm thành viên (chọn nhanh từ nhân sự hoặc nhập tay) và chọn các Khoa/Phòng mà đoàn phụ trách.
2. **Bước 2 — Theo dõi 42 Khoa nộp biên bản**: Vào tab **Tiến độ & Khóa sổ 42 Khoa** để xem khoa nào đã nộp/chưa nộp.
3. **Bước 3 — Gom & Chuẩn hóa danh mục**: Vào tab **Chuẩn hóa & Gom Danh mục 42 Khoa** → tick chọn các tên giống nhau (VD: *"Cây máy ví tính"*, *"Máy tính HP"*) → bấm **Gộp vào 1 Danh mục** để quy về một tên chuẩn duy nhất.
4. **Bước 4 — Khóa sổ & Đồng bộ**: Khóa sổ toàn bộ năm `2026` khi hoàn tất và đồng bộ sang **Quản lý Thiết bị** làm tồn đầu năm `2027`.

### Dành cho từng Khoa / Phòng
1. Truy cập `/asset-inventory` → hệ thống tự động chọn đúng Khoa/Phòng của tài khoản.
2. Tại tab **Upload Excel & Nhập liệu Khoa**: kéo thả file `.xlsx` kiểm kê năm `2026` → kiểm tra/sửa/xóa các dòng trên List Form, chọn/bổ sung thành viên đoàn → bấm **Lưu Biên bản vào DB**.
3. Tại tab **Lịch sử Kiểm kê & Đồng bộ Thiết bị**: xem lại danh sách các năm, bấm **Xuất Excel Biên bản** để tải lại file chuẩn mẫu để in ký, hoặc bấm **Đồng bộ sang Thiết bị** (chọn chế độ gộp dòng hay tách từng máy in QR).
4. Truy cập `/equipment-management/list`: khoa sẽ thấy ngay danh sách và cột **Số lượng** thiết bị của riêng khoa mình.

