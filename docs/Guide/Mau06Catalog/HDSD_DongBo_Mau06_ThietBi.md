# Hướng dẫn Đồng bộ Danh mục: Mẫu 06 BHYT (`/mau06-catalog`) ↔ Danh mục Vật tư chuẩn

## 1. Nguyên tắc nghiệp vụ
- **Chỉ đồng bộ Danh mục Vật tư chuẩn (Chưa liên quan đến Kho)**:
  - Từ `/mau06-catalog`, dữ liệu được đồng bộ vào **Danh mục Vật tư - Thiết bị Y tế chuẩn (`AssetInventoryCatalog` với `asset_domain = 'VTYT'`)** và các danh mục dùng chung trên `SystemCategory` (`DANH_MUC_THIET_BI -> DM_VTYT`, `NHOM_THIET_BI`, `HANG_SAN_XUAT`, `NUOC_SAN_XUAT`) — **không tự động tạo Kho (`Warehouse`) hay đẩy vào Kho thiết bị (`Equipment`) của các khoa**.
- **Giữ nguyên văn `MA_MAY` copy từ Cổng BHXH**: Không tự ý ghép hoặc chuẩn hóa đè lên `MA_MAY` (giữ nguyên cả dấu cách, ngoặc vuông `[muon]`, chữ hoa/thường).
- **Quản lý song song 2 tên**:
  - `standard_name` (**Tên chính** ↔ `TEN_TB`): Tên chuẩn theo hồ sơ/BHYT.
  - `ten_bv` (**Tên Bệnh viện / HIS** ↔ `TEN_BV`): Tên khai báo trên HIS để các khoa nhận diện đúng máy khi nhập chỉ định.

---

## 2. Các trường mở rộng trên `AssetInventoryCatalog`
| Trường | Kiểu | Ý nghĩa |
| :--- | :--- | :--- |
| `ten_bv` | `String?` | Tên Bệnh viện / Tên HIS (`TEN_BV`) |
| `ma_may_bhyt` | `String?` | Mã máy BHYT nguyên văn copy từ Cổng BHXH (`MA_MAY`) |
| `serial` | `String?` | Số Serial (gợi ý tách từ `MA_MAY` hoặc sửa tay) |
| `nguon_so_huu` | `String?` | Nguồn sở hữu / hợp đồng (`1`, `2[thue]`, `3[muon]`...) |
| `ky_hieu`, `hang_sx`, `nuoc_sx`, `nam_sx`, `so_luu_hanh` | `String?` / `Int?` | Thông số kỹ thuật & giấy phép lưu hành chuẩn từ Mẫu 06 |
| `mau06_id` | `String?` | ID liên kết 1-1 tới bản ghi `Mau06Catalog` |

---

## 3. Tài liệu API Routes

### `GET /api/mau06-catalog/sync-to-equipment`
Xem trước các máy từ `Mau06Catalog` sẽ thêm mới hoặc cập nhật vào **Danh mục Vật tư chuẩn (`AssetInventoryCatalog`)**.
- **Query Params**: `ids` (tùy chọn), `only_active` (`true`/`false`), `serial_rule` (`LAST_SEGMENT` | `FULL_MA_MAY` | `EMPTY`).

### `POST /api/mau06-catalog/sync-to-equipment`
Thực thi đồng bộ vào `AssetInventoryCatalog` (`asset_domain: 'VTYT'`) và `SystemCategory` (không đụng tới `Warehouse` / `Equipment`).
```json
{
  "only_active": true,
  "serial_rule": "LAST_SEGMENT",
  "update_existing": true,
  "sync_system_category": true
}
```
- **Response `200`**: `{ "message": "Đã đồng bộ vào Danh mục Vật tư chuẩn (không qua Kho): thêm mới ..., cập nhật ... mục.", "createdCount": 10, "updatedCount": 2 }`.

### `GET & POST /api/mau06-catalog/sync-from-equipment`
Xuất ngược các thiết bị mảng `DM_VTYT` từ `Equipment` sang `Mau06Catalog` và cập nhật vị trí khoa sang `MachineLocationHistory`.

---

## 4. Hướng dẫn thao tác nhanh
1. Vào `/mau06-catalog`, tick chọn các máy cần đồng bộ (hoặc chọn *Tất cả máy đang dùng*) → bấm **"Đồng bộ sang Danh mục Vật tư"**.
2. Trên bảng Preview, kiểm tra/sửa *Tên Bệnh viện / HIS*, *Serial*, *Nguồn SH* → bấm **"Đồng bộ vào Danh mục Vật tư"**.
3. Xem toàn bộ danh mục Vật tư chuẩn vừa đồng bộ tại tab **Chuẩn hóa & Gom Danh mục 42 Khoa → Tổng hợp toàn viện theo Danh mục chuẩn** trong `/asset-inventory` (hoặc chọn trong `SystemCategory` → *Nhóm Thiết bị*).
