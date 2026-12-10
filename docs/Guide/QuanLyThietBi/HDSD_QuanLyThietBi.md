# Hướng Dẫn Sử Dụng & Kiến Trúc Module Quản Lý Trang Thiết Bị (`/equipment-management`)

Tài liệu này mô tả luồng nghiệp vụ khép kín, cấu trúc Cơ sở dữ liệu (CSDL), danh sách API và hướng dẫn thao tác cho module **Quản lý Trang Thiết bị** sau khi chuẩn hóa lại để vận hành lâu dài, an toàn dữ liệu và không ảnh hưởng các module khác.

---

## 1. Tổng Quan Luồng Nghiệp Vụ Chuẩn

1. **Danh mục Thiết bị chuẩn (`/equipment-management/catalog`)**:
   - Là **nơi duy nhất** khai báo và chuẩn hóa tên thiết bị/vật tư toàn viện cho 3 mảng: **Vật tư - Thiết bị Y tế (`VTYT`)**, **Công nghệ thông tin (`CNTT`)**, **Hành chính / CCDC (`HANH_CHINH`)**.
   - Với mảng `VTYT`: hỗ trợ đồng bộ **chỉ đọc (Read-only)** từ `/mau06-catalog` (giữ nguyên văn `MA_MAY`, `TEN_TB`, `TEN_BV`, `Serial`, `Nguồn SH`, `Số lưu hành`). Không ghi ngược hay chỉnh sửa dữ liệu gốc của `Mau06Catalog`.
2. **Hai nguồn đưa thiết bị hợp lệ vào Kho khoa**:
   - **Nguồn A — Khai báo Tồn đầu từ Kiểm kê (`/asset-inventory`)**: 42 Khoa nộp biên bản kiểm kê năm → chuẩn hóa qua **Bảng Tạm (`AssetEquipmentStaging`)** → Chốt lưu vào Kho khoa (`Equipment`), tự động ghi nhận `TON_DAU` vào Sổ cái biến động (`EquipmentStockLedger`).
   - **Nguồn B — Lập Phiếu Nhập kho (`/equipment-management/import-vouchers/create`)**: Bắt buộc chọn thiết bị từ **Danh mục chuẩn (`AssetInventoryCatalog`)**, chọn loại nhập (`NHAP_MOI`, `KHAI_BAO_TON_DAU`, `NHAP_HOAN_TRA`) và Kho nhận.
3. **Theo dõi Tồn kho & Thiết bị theo Khoa (`/equipment-management/list`)**:
   - **Tab 1 (`Tồn đầu – Nhập – Xuất – Còn lại`)**: Xem số lượng tồn đầu, nhập mới, nhận chuyển kho, xuất/chuyển đi và số còn lại theo Năm, Khoa/Phòng, Kho và Mảng chuyên môn.
   - **Tab 2 (`Chi tiết Thiết bị & Mã QR`)**: Xem từng thiết bị, mã QR, tên HIS (`ten_bv`), mã máy BHYT (`ma_may_bhyt`), xem **Sổ cái biến động & Bảo trì**, thao tác **Chuyển kho nhanh**, **Báo hỏng** hoặc **In tem QR**.
4. **Phiếu Xuất / Chuyển kho (`/equipment-management/export-vouchers`)**:
   - Khi chọn **Kho nguồn**, hệ thống tự động tải danh sách thiết bị đang còn tồn thực tế (`available_only=true`) và kiểm tra số lượng khả dụng khi xuất/chuyển.
   - Hỗ trợ 4 nghiệp vụ: **Chuyển kho nội bộ (`XUAT_CHUYEN_KHO`)**, **Xuất sử dụng tại chỗ (`XUAT_SU_DUNG`)**, **Xuất thanh lý (`XUAT_THANH_LY`)**, **Xuất trả NCC (`XUAT_TRA_NCC`)**.
5. **Báo cáo Nhập – Xuất – Tồn & Chốt sổ cuối năm (`/equipment-management/reports/inventory`)**:
   - Cho phép lọc theo năm, khoảng ngày, khoa, kho, mảng; xuất Excel `.xlsx`.
   - Hỗ trợ **Chốt sổ cuối năm** (`EquipmentPeriodBalance`) để khóa kỳ cũ và kết chuyển số lượng tồn cuối sang **Tồn đầu năm kế tiếp**, giúp tốc độ truy vấn luôn ổn định qua nhiều năm.

---

## 2. Cấu Trúc Database & Cơ Chế Bảo Toàn Dữ Liệu Lâu Dài

| Bảng CSDL | Vai trò chính | Cơ chế bảo vệ & hiệu năng |
| :--- | :--- | :--- |
| `Warehouse` | Kho chính và Kho riêng từng Khoa/Phòng | Có `@@index([department_id])`, `@@index([warehouse_type, status])`. Chặn xóa nếu còn thiết bị hoặc lịch sử sổ cái. |
| `Equipment` | Thiết bị thực tế đang quản lý trong Kho | Gắn `catalog_id` (`onDelete: Restrict`), `asset_domain`, `source_origin`, `opening_quantity`, Soft Delete (`is_deleted`, `deleted_at`, `deleted_by`), lưu `DataDeleteSnapshot` khi xóa mềm. |
| `InventoryVoucher` & `InventoryVoucherDetail` | Chứng từ Nhập / Xuất / Chuyển kho | Khóa bất biến sau khi `APPROVED` (cấm sửa/xóa). Lưu snapshot thông tin tại thời điểm lập phiếu + `catalog_id`/`equipment_id`. |
| `EquipmentStockLedger` | Sổ cái biến động kho bất biến (`TON_DAU`, `NHAP_MOI`, `CHUYEN_KHO_NHAP`, `CHUYEN_KHO_XUAT`, `XUAT_SU_DUNG`, `THU_HOI`, `THANH_LY`) | Append-only; có index theo `(fiscal_year, warehouse_id, tx_date)` và `(warehouse_id, catalog_id)`. |
| `EquipmentPeriodBalance` | Bảng chốt tồn đầu / tồn cuối từng năm theo Kho | Unique theo `(fiscal_year, warehouse_id, item_key)`. Khi `is_locked = true`, chặn phát sinh giao dịch ngược về kỳ đã khóa. |
| `MaintenanceLog` | Nhật ký báo hỏng & sửa chữa | Gắn `equipment_id` (`onDelete: Cascade`), ghi nhận `reported_by`, `reported_date`, `issue_description`, `status`. |

> [!IMPORTANT]
> **Phân quyền bảo mật API**:
> - Toàn bộ API `/api/equipments*`, `/api/warehouses*`, `/api/inventory-vouchers*`, `/api/reports/*`, `/api/equipment-management/*` bắt buộc có session đăng nhập hợp lệ.
> - Tài khoản Khoa/Phòng thông thường chỉ xem được thiết bị/tồn kho thuộc `ma_khoa` của mình và được phép gửi **Báo hỏng (`REPORT_BROKEN`)**; mọi thao tác lập/duyệt phiếu kho, chuyển kho, sửa hồ sơ, chốt sổ năm chỉ dành cho `ADMIN` / Giám đốc / phòng chức năng (`VT-TBYT`, `CNTT`, `HCQT`).

---

## 3. Tài Liệu API Routes Chính

### 3.1. `GET /api/equipment-management/context`
- **Mục đích**: Trả về ngữ cảnh người dùng (`isAdmin`, `isEquipmentManager`, `ma_khoa`, `ten_khoa`), danh sách khoa, danh sách kho được phép xem và các năm tài chính hiện có.
- **Response `200`**:
```json
{
  "userContext": {
    "isAuthenticated": true,
    "isAdmin": true,
    "isEquipmentManager": true,
    "ma_khoa": "KP038",
    "ten_khoa": "Phòng VT-TBYT",
    "userDisplay": "Quản trị viên"
  },
  "departments": [],
  "warehouses": [],
  "availableYears": [2027, 2026]
}
```
- **Mã lỗi**: `401` (Chưa đăng nhập), `500` (Lỗi máy chủ).

### 3.2. `GET / POST /api/equipments` & `GET / PUT / DELETE /api/equipments/[id]`
- **`GET /api/equipments`**: Hỗ trợ query params `warehouse_id`, `department_id`, `asset_domain`, `status`, `search`, `available_only=true`, `page`, `pageSize`. Tự động khóa `department_id` nếu user không phải quản lý thiết bị.
- **`PUT /api/equipments/[id]`**:
  - Hỗ trợ `{ "action": "REPORT_BROKEN", "issue_description": "..." }` để tạo `MaintenanceLog` và chuyển trạng thái thiết bị sang `BAO_HONG`.
  - Chặn thay đổi trực tiếp `warehouse_id`, `quantity`, `qr_code`, `voucher_id` qua `PUT` (phải đi qua Phiếu kho để đảm bảo khớp Sổ cái).
- **`DELETE /api/equipments/[id]`**:
  - Chặn xóa nếu thiết bị đã có `voucher_id`, `maintenanceLogs`, `assetInventoryItems` hoặc phát sinh xuất kho (`400`). Nếu hợp lệ, tự động lưu bản sao nén vào `DataDeleteSnapshot` và thực hiện Soft Delete (`is_deleted = true`).

### 3.3. `GET / POST /api/inventory-vouchers` & `GET / PUT / DELETE /api/inventory-vouchers/[id]`
- **`POST /api/inventory-vouchers`**: Tạo phiếu `NHAP_KHO` hoặc `XUAT_KHO`; khi `status = "APPROVED"` sẽ thực thi transaction nguyên tử (`executeVoucherApproval`) kiểm tra kỳ chưa khóa sổ, kiểm tra tồn kho nguồn (`quantity >= qty`), cập nhật `Equipment` và ghi `EquipmentStockLedger`.
- **`PUT /api/inventory-vouchers/[id]`**: Chỉ cho cập nhật hoặc `{ "action": "APPROVE" }` khi phiếu đang ở trạng thái `PENDING`. Phiếu đã `APPROVED` trả về `400`.
- **`DELETE /api/inventory-vouchers/[id]`**: Chỉ cho hủy phiếu `PENDING` (lưu `DataDeleteSnapshot` và đặt `status = "CANCELLED", is_deleted = true`). Phiếu đã `APPROVED` trả về `400`.

### 3.4. `GET /api/reports/inventory`
- **Query params**: `fiscalYear`, `startDate`, `endDate`, `warehouse_id`, `department_id`, `asset_domain`, `search`, `groupByWarehouse` (`true|false`), `includeMeta` (`true|false`), `page`, `pageSize`.
- **Response `200` (khi `includeMeta=true`)**: Trả về `fiscalYear`, `isYearLocked`, `items`, `total`, `summary` (`ton_dau`, `nhap_trong_ky`, `xuat_trong_ky`, `ton_cuoi`, `gia_tri_ton_cuoi`).

### 3.5. `GET / POST /api/equipment-management/period-close`
- **`GET`**: Xem trước số liệu tồn cuối kỳ theo từng kho và lịch sử các năm đã khóa sổ.
- **`POST`**:
  - Body `{ "fiscalYear": 2026, "action": "LOCK_AND_CARRY_FORWARD" }`: Đóng băng tồn cuối năm `2026` (`is_locked = true`) trong `EquipmentPeriodBalance` và tự động kết chuyển các mặt hàng còn tồn (`ton_cuoi > 0`) thành `opening_qty` của năm `2027`.
  - Body `{ "fiscalYear": 2026, "action": "UNLOCK" }`: Chỉ `ADMIN` mới được mở khóa kỳ sổ.

---

## 4. Hướng Dẫn Thao Tác Nhanh Cho Người Dùng

1. **Bước 1 — Chuẩn bị Danh mục & Kho**:
   - Phòng VT-TBYT / CNTT / HCQT rà soát danh mục tại `/equipment-management/catalog` (đối với VTYT dùng nút đồng bộ từ Mẫu 06).
   - Kiểm tra danh sách kho tại `/equipment-management/warehouses` (Kho chính và Kho khoa).
2. **Bước 2 — Đưa thiết bị vào Kho**:
   - Nếu là số dư đầu năm từ kiểm kê: thực hiện qua module `/asset-inventory` → **Bảng Tạm** → **Lưu vào Kho**.
   - Nếu mua sắm mới: vào `/equipment-management/import-vouchers/create`, chọn Kho nhận và chọn thiết bị từ Danh mục chuẩn rồi bấm **Lưu & Duyệt Nhập Kho**.
3. **Bước 3 — Điều chuyển / Xuất kho / Báo hỏng**:
   - Chuyển nhanh 1 thiết bị: mở `/equipment-management/list` → Tab **Chi tiết Thiết bị & Mã QR** → bấm icon **Chuyển kho nhanh** (`SwapOutlined`).
   - Lập phiếu nhiều dòng: vào `/equipment-management/export-vouchers/create`, chọn Kho nguồn, chọn các thiết bị còn tồn và Kho nhận rồi duyệt phiếu.
   - Khoa báo hỏng thiết bị: vào `/equipment-management/list` → Tab **Chi tiết Thiết bị** → bấm icon **Báo hỏng** (`ExclamationCircleOutlined`) và nhập mô tả sự cố.
4. **Bước 4 — Đối chiếu & Chốt sổ cuối năm**:
   - Cuối năm tài chính, vào `/equipment-management/reports/inventory`, kiểm tra số liệu NXT toàn viện hoặc từng kho, xuất Excel lưu trữ, sau đó chuyển sang tab **Chốt sổ cuối năm & Kết chuyển Tồn đầu** để khóa sổ năm cũ và chuyển tồn sang năm mới.

