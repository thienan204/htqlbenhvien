# Hướng Dẫn Sử Dụng & Tài Liệu Kỹ Thuật: Quản Lý Quyết Định Điều Động / Tăng Cường (`/staff/attendance`)

> Tài liệu mô tả nghiệp vụ, cấu trúc cơ sở dữ liệu Prisma, API Routes và hướng dẫn thao tác cho chức năng **Quản lý Quyết định bác sĩ/điều dưỡng đi khám bệnh tại Khoa Khám bệnh hoặc trực tăng cường tại Khoa Cấp cứu (và các khoa/phòng khác)**.

---

## 1. Tổng Quan Nghiệp Vụ & Luồng Dữ Liệu

Chức năng giải quyết bài toán thực tế khi cán bộ thuộc biên chế **Khoa gốc (Khoa A)** nhận Quyết định hàng tháng/hàng quý sang **Khoa tiếp nhận (VD: Khoa Khám bệnh hoặc Khoa Cấp cứu)** thực hiện nhiệm vụ.

### 1.1 Quy tắc kích hoạt theo Ngày & Thời gian
- Mỗi Quyết định có **Ngày quyết định** (`issuedDate`), **Thời gian hiệu lực** (`startDate` → `endDate`), **Khung giờ / Buổi** (`sessionScope`, `startTime`, `endTime`), và tùy chọn lặp theo thứ (`daysOfWeek`).
- Nếu Quyết định lưu ở trạng thái **Nháp** (`DRAFT`) hoặc **chưa nhập đủ Từ ngày – Đến ngày**, danh sách nhân sự **chưa hiển thị** sang bảng chấm công / chấm trực của Khoa tiếp nhận.
- **Chỉ khi QĐ đang hiệu lực (`ACTIVE`), đã nhập đủ khoảng ngày hiệu lực, và thời gian đó giao với tháng đang xem**, nhân sự mới **tự động xuất hiện** ở bảng tương ứng của Khoa tiếp nhận (và tự ẩn khi qua tháng hết hạn QĐ).

### 1.2 Phân loại 3 Loại Quyết định (`assignmentType`)

| Loại nhiệm vụ | Bảng hiển thị ở Khoa tiếp nhận | Quyền chấm & Hạch toán Excel Khoa nhận | Trạng thái tại Khoa gốc (Khoa A) |
| :--- | :--- | :--- | :--- |
| **`DAY_ATTENDANCE`** *(Giờ hành chính - VD: Khám bệnh KKB)* | Mặc định hiện ở **Tab 1. Bảng Chấm Công**, **Tab 4. Thêm giờ**, **Tab 5. Độc hại** *(ẩn khỏi Tab 2. Chấm trực)* | Khoa tiếp nhận chấm công ban ngày & xuất Excel vào nhóm *Cán bộ tăng cường theo Quyết định* | Ban ngày bị khóa chấm trùng (hiện badge mã khoa nhận, 0 công, tự ghi chú QĐ cột AK); **Buổi tối/ngày nghỉ vẫn trực tại Khoa gốc bình thường** |
| **`DUTY_ONLY`** *(Trực tăng cường - VD: Trực Cấp cứu)* | Mặc định hiện ở **Tab 2. Bảng Chấm Trực** & **Tab 3. Sổ Nghỉ bù** *(ẩn khỏi Tab 1. Bảng Chấm Công)* | Khoa tiếp nhận chủ động phân/chấm từng ngày trực thực tế (vào ngày chưa có ca trực khoa khác) và xuất Excel Bảng trực C01b-YT + Lịch trực tuần | Ban ngày chấm công/thêm giờ/độc hại bình thường ở Khoa gốc; ngày nào Khoa nhận đã chấm trực thì Khoa gốc khóa ô trực đó |
| **`FULL_SECONDMENT`** *(Biệt phái toàn phần)* | Hiện ở cả **Bảng Chấm Công** và **Bảng Chấm Trực** | Khoa tiếp nhận quản lý toàn bộ Công, Trực, Độc hại, Thêm giờ | Khóa cả Công và Trực trong khoảng ngày QĐ tại Khoa gốc |

> **Công tắc & Checkbox tùy chọn hiển thị**:
> - Tại khoa tiếp nhận: nếu có nhân sự tăng cường thuộc loại QĐ khác bảng, có công tắc **"Hiện cả tăng cường khác bảng (chỉ xem)"**.
> - Tại khoa gốc: cán bộ đi biệt phái/tăng cường **cả tháng** (0 công phát sinh ở khoa gốc) sẽ **mặc định được ẩn** trên Tab 1, Tab 4, Tab 5 (và Tab 2 nếu biệt phái toàn phần); người dùng tích Checkbox **`Hiện CB đi tăng cường cả tháng`** ngay cạnh dòng *Tổng quân số* để hiện lại khi cần đối soát. (File Excel xuất cuối tháng vẫn giữ dòng kèm ghi chú QĐ theo quy định).

### 1.3 Nghỉ bù (`Nb`) chéo khoa & Máy chấm công vân tay / Check-in
- Khi cán bộ trực đêm ở Khoa A nhưng ban ngày làm hành chính ở KKB (hoặc ban ngày làm ở Khoa A nhưng tối trực ở Cấp cứu), khi chấm nghỉ bù (`Nb` / `Nb/2`) tại khoa quản lý công ban ngày, hệ thống hiển thị cả **quỹ ca trực từ khoa bên kia** để liên kết và trừ quỹ `compensatedDays` tự động.
- Máy chấm công vân tay **ZKTeco** (`/api/staff/attendance/biometric-push`) và nút **Check-in Web** (`/api/staff/attendance/check-in`) tự động kiểm tra QĐ `DAY_ATTENDANCE` / `FULL_SECONDMENT` hiệu lực trong ngày để ghi nhận công `+` về đúng `ma_khoa` của Khoa tiếp nhận.

---

## 2. Hướng Dẫn Thao Tác Cho Người Dùng (User Guide)

### Dành cho Phòng TCCB / Admin / Lãnh đạo Khoa tiếp nhận (VD: KKB, Khoa Cấp cứu)
1. Mở phân hệ **Chấm công & Chấm trực** (`/staff/attendance`), chọn **Tab `6. Danh Sách Quyết Định`** (hoặc bấm nút **`📋 QĐ Tăng Cường`** trên thanh công cụ).
2. Ở tab **`📥 Tăng cường ĐẾN`**, bấm **`+ Lập Quyết Định / Chọn DS Toàn Viện`**.
3. Nhập **Số Quyết định**, **Ngày ký**, **Trích yếu QĐ**, chọn **Khoa tiếp nhận**, **Loại nhiệm vụ** (*Giờ hành chính* cho KKB hoặc *Trực tăng cường* cho Cấp cứu) và **Thời gian hiệu lực (Từ ngày – Đến ngày)**.
4. Chọn danh sách bác sĩ/điều dưỡng bằng một trong 2 cách:
   - **Tích Checkbox từ Bảng Nhân viên Toàn viện**: Lọc theo *Khoa/Phòng công tác*, *Trình độ/Chức danh* hoặc gõ tìm tên/Mã NV, tích chọn các cán bộ ở từng khoa (checkbox tự giữ nguyên khi đổi bộ lọc khoa!) rồi bấm **`Thêm (N) cán bộ đã tích`**, **HOẶC**
   - **Import Excel**: Bấm **`Import nhanh từ Excel danh sách QĐ`** để tải lên file `.xlsx` theo mẫu QĐ (tự đọc cả cột *Phòng khám*, *Khoa phòng công tác*, và cột *Ghi chú / Ghi trú* chứa *"Tháng 1"*, *"Tháng 2, 3"*...).
5. Trong **Bảng danh sách đã chọn (Mục 3)**:
   - Nhập tên **Phòng khám / Vị trí** (VD: `Ngoại TK - LN`, `Ngoại Tiết niệu`).
   - Chọn **Tháng chỉ định**: mặc định là **`✓ Cả đợt QĐ`**; nếu BS chỉ đi một hoặc vài tháng cụ thể (VD: *Tháng 1*, *Tháng 2, 3*), tích chọn đúng các nút **`Tháng 1`**, **`Tháng 2`**, **`Tháng 3`** trên dòng của người đó.
6. Nhấn **`Lưu Quyết định`**. Nếu hệ thống cảnh báo Khoa gốc đã lỡ bấm *Khởi tạo công cả tháng (`+`)* trước đó trên các ngày thuộc QĐ (chưa khóa sổ), bấm **`Chuyển giao sang Khoa nhận`**.

### Dành cho Lãnh đạo Khoa gốc (nơi có cán bộ đi tăng cường)
1. Khi có QĐ mới liên quan đến cán bộ khoa mình, một thanh cảnh báo màu vàng xuất hiện ngay đầu trang `/staff/attendance`.
2. Bấm **`Xem & Xác nhận QĐ`** (hoặc chọn **Tab `6. Danh Sách Quyết Định`** -> **`📤 Cán bộ ĐI tăng cường`**) để xem chi tiết Số QĐ, thời gian và danh sách cán bộ.
3. Nhấn **`Xác nhận đã biết`** để tắt thông báo nhắc và đối chiếu cuối tháng.

---

## 3. Cấu Trúc Cơ Sở Dữ Liệu (Prisma Schema)

Bổ sung vào `prisma/schema.prisma` theo nguyên tắc *Additive-Only*:

### 3.1 Model `StaffAssignmentDecision`
Lưu thông tin đầu mối của từng Quyết định điều động / tăng cường:
- `id`: Khóa chính (`cuid`).
- `decisionNumber`: Số Quyết định (VD: `128/QĐ-BVĐKLS`).
- `title`: Tên / trích yếu Quyết định.
- `issuedDate`: Ngày ký QĐ (`YYYY-MM-DD`, tùy chọn).
- `assignmentType`: Loại nhiệm vụ (`DAY_ATTENDANCE` | `DUTY_ONLY` | `FULL_SECONDMENT`).
- `sessionScope`: Phạm vi buổi/ca (`FULL_DAY` | `MORNING` | `AFTERNOON` | `DUTY`).
- `targetDeptCode`: Mã khoa tiếp nhận (liên kết `Department.ma_khoa`).
- `startDate`, `endDate`: Khoảng ngày hiệu lực (`YYYY-MM-DD`, tùy chọn — phải có mới kích hoạt hiển thị).
- `startTime`, `endTime`: Khung giờ áp dụng tùy chọn (`HH:mm`).
- `daysOfWeek`: Chuỗi JSON mảng thứ lặp trong tuần tùy chọn (VD: `"[1,3,5]"`).
- `attachmentUrl`, `attachmentName`: Đường dẫn và tên file Quyết định đính kèm.
- `status`: Trạng thái (`DRAFT` | `ACTIVE` | `CANCELLED`).
- **Quan hệ**: `targetDept` -> `Department`, `members` -> `StaffAssignmentMember[]`, và liên kết 1-nhiều với `StaffAttendanceRecord[]`, `StaffDutyRecord[]`, `StaffOvertimeRecord[]`, `StaffHazardRecord[]`.

### 3.2 Model `StaffAssignmentMember`
Lưu chi tiết từng bác sĩ/điều dưỡng thuộc Quyết định:
- `id`: Khóa chính.
- `decisionId`: Khóa ngoại đến `StaffAssignmentDecision` (`onDelete: Cascade`).
- `staffId`: Khóa ngoại đến `Staff` (`onDelete: Cascade`).
- `homeDeptCode`: Mã khoa gốc tại thời điểm tạo QĐ (liên kết `Department.ma_khoa`).
- `applicableMonths`: Chuỗi JSON mảng tháng chỉ định riêng cho từng cán bộ (VD: `["2026-01"]` hoặc `["2026-02","2026-03"]`; để `null` nếu đi cả đợt QĐ).
- `dutyStation`: Tên Phòng khám / Vị trí phân công (VD: `Ngoại TK - LN`).
- `startDate`, `endDate`, `startTime`, `endTime`, `sessionScope`: Khoảng thời gian ghi đè riêng nếu cán bộ đi khác ngày chung của QĐ.
- `homeDeptAckAt`, `homeDeptAckBy`: Thời điểm và người đại diện Khoa gốc bấm xác nhận đã nắm thông tin.
- Ràng buộc duy nhất: `@@unique([decisionId, staffId])`.

### 3.3 Trường liên kết mở rộng (`Optional ?`) trên 4 bảng chấm
- Thêm `assignmentDecisionId String?` trên `StaffAttendanceRecord`, `StaffDutyRecord`, `StaffOvertimeRecord`, `StaffHazardRecord` (quan hệ `onDelete: SetNull` tới `StaffAssignmentDecision`) giúp truy vết chính xác từng ô dữ liệu phát sinh theo QĐ nào.

---

## 4. Tài Liệu API Routes

### 4.1 `GET /api/staff/attendance/assignments`
Lấy danh sách Quyết định tăng cường hoặc danh sách nhân sự toàn viện để chọn lập QĐ.
- **Headers**: Cookie phiên đăng nhập (`getCurrentUserFromRequest`).
- **Query Params**:
  - `mode=staff-options`: Trả về danh sách nhân sự đang công tác toàn viện + danh sách khoa/phòng.
  - Hoặc chế độ danh sách QĐ: `ma_khoa`, `direction` (`ALL` | `INBOUND` | `OUTBOUND`), `status` (`ALL` | `ACTIVE` | `DRAFT` | `CANCELLED`), `monthYear` (`YYYY-MM`).
- **Response `200 OK`**:
```json
{
  "decisions": [
    {
      "id": "cm...",
      "decisionNumber": "128/QĐ-BVĐKLS",
      "title": "Khám bệnh tại KKB Quý II",
      "assignmentType": "DAY_ATTENDANCE",
      "targetDeptCode": "KKB",
      "startDate": "2026-04-01",
      "endDate": "2026-06-30",
      "status": "ACTIVE",
      "members": [
        {
          "id": "cm...",
          "staffId": "st...",
          "homeDeptCode": "NOI_TH",
          "homeDeptAckAt": null
        }
      ]
    }
  ],
  "conflictSummaryById": {
    "cm...": {
      "attendanceConflictsCount": 5,
      "dutyConflictsCount": 0,
      "lockedSkippedCount": 0,
      "sampleDates": ["2026-04-01", "2026-04-02"]
    }
  }
}
```
- **Mã lỗi**: `401` (Chưa đăng nhập), `403` (Không có quyền lãnh đạo khi tra cứu nhân sự toàn viện), `500` (Lỗi máy chủ).

### 4.2 `POST /api/staff/attendance/assignments`
Tạo mới Quyết định kèm danh sách cán bộ.
- **Request Body (`application/json`)**:
```json
{
  "decisionNumber": "128/QĐ-BVĐKLS",
  "title": "Khám bệnh tại Khoa Khám bệnh Quý II/2026",
  "issuedDate": "2026-03-28",
  "targetDeptCode": "KKB",
  "assignmentType": "DAY_ATTENDANCE",
  "sessionScope": "FULL_DAY",
  "startDate": "2026-04-01",
  "endDate": "2026-06-30",
  "startTime": "07:00",
  "endTime": "17:00",
  "status": "ACTIVE",
  "members": [
    { "staffId": "st_1", "dutyStation": "Ngoại TK - LN", "applicableMonths": ["2026-01"], "startDate": null, "endDate": null, "note": null }
  ]
}
```
- **Response `200 OK`**: Trả về `success: true`, `decision` vừa tạo và `conflictSummary` để gợi ý chuyển giao các ô công lỡ chấm trước ở Khoa gốc.
- **Mã lỗi**: `400` (Thiếu thông tin / Trùng ngày với QĐ khác cùng loại / Cán bộ đã thuộc khoa nhận), `401`, `403` (Không phải ADMIN/TCCB hoặc Lãnh đạo khoa nhận), `500`.

### 4.3 `PATCH /api/staff/attendance/assignments/[id]` & `DELETE`
- `PATCH` hỗ trợ 3 thao tác qua body `action`:
  - Không truyền `action`: Cập nhật thông tin QĐ, gia hạn thời gian hoặc thêm/bớt danh sách cán bộ.
  - `action: "RESOLVE_CONFLICTS"`, `mode: "TRANSFER" | "CLEAR_HOME"`: Chuyển giao hoặc xóa các ngày công/trực Khoa gốc đã chấm sẵn trong vùng ngày QĐ (tự động bỏ qua tháng đã khóa sổ hoặc ca trực đã có nghỉ bù).
  - `action: "ACK"`, `homeDeptCode`: Khoa gốc bấm xác nhận đã nắm thông tin điều động.
- `DELETE`: Xóa bản ghi nếu là Nháp hoặc chưa phát sinh bản ghi chấm công; tự động chuyển trạng thái `CANCELLED` để bảo toàn lịch sử nếu đã có dữ liệu chấm công/trực liên kết.

### 4.4 `POST /api/staff/attendance/assignments/import-preview` & `upload`
- `import-preview` (`multipart/form-data`, trường `file`, `targetDeptCode`): Nhận diện file Excel `.xlsx`/`.xls` danh sách QĐ (khớp theo `Mã NV`, `CCCD` blind-index, hoặc `Họ tên` + `Khoa`), trả về `{ matched, unmatched }`.
- `upload` (`multipart/form-data`, trường `file`): Lưu file scan QĐ (`.pdf`, ảnh, Word/Excel ≤ 15MB) vào `/uploads/attendance-decisions/` và trả về `{ url, name }`.

---

## 5. Tài Liệu Component & Luồng Giao Diện

- [assignments/page.tsx](file:///d:/1.ProjectBVDKLS/htqlbenhvien/src/app/staff/attendance/assignments/page.tsx) & [AssignmentWorkspace.tsx](file:///d:/1.ProjectBVDKLS/htqlbenhvien/src/app/staff/attendance/_components/AssignmentWorkspace.tsx): Giao diện **Tab `6. Danh Sách Quyết Định`** toàn trang gồm danh sách Tăng cường ĐẾN / Cán bộ ĐI (`Tabs type="card"`), bảng chọn nhân viên toàn viện tích Checkbox giữ nguyên lựa chọn khi lọc khoa (`preserveSelectedRowKeys`), bảng cấu hình Phòng khám + Tháng áp dụng cho từng người và Import Excel QĐ.
- [AssignmentStaffTag.tsx](file:///d:/1.ProjectBVDKLS/htqlbenhvien/src/app/staff/attendance/_components/AssignmentStaffTag.tsx): Thành phần dùng chung hiển thị Tag nguồn khoa tăng cường / nơi đi và thanh công tắc lọc `AssignmentTabFilterBar` + hàm lọc `computeAssignmentTabFilter` áp dụng thống nhất cho cả 5 tab ma trận ([page.tsx](file:///d:/1.ProjectBVDKLS/htqlbenhvien/src/app/staff/attendance/page.tsx), [duty/page.tsx](file:///d:/1.ProjectBVDKLS/htqlbenhvien/src/app/staff/attendance/duty/page.tsx), [compensatory/page.tsx](file:///d:/1.ProjectBVDKLS/htqlbenhvien/src/app/staff/attendance/compensatory/page.tsx), [overtime/page.tsx](file:///d:/1.ProjectBVDKLS/htqlbenhvien/src/app/staff/attendance/overtime/page.tsx), [hazard/page.tsx](file:///d:/1.ProjectBVDKLS/htqlbenhvien/src/app/staff/attendance/hazard/page.tsx)).
- [AttendanceContext.tsx](file:///d:/1.ProjectBVDKLS/htqlbenhvien/src/app/staff/attendance/AttendanceContext.tsx) & [layout.tsx](file:///d:/1.ProjectBVDKLS/htqlbenhvien/src/app/staff/attendance/layout.tsx): Tải metadata QĐ theo khoa/tháng, hiển thị nút `📋 QĐ Tăng Cường` (kèm badge số lượng) và banner cảnh báo xác nhận cho Khoa gốc.
- [attendanceExcelBuilder.ts](file:///d:/1.ProjectBVDKLS/htqlbenhvien/src/app/api/staff/attendance/export-excel/attendanceExcelBuilder.ts): Phân tách dữ liệu theo `record.ma_khoa`, hiển thị nhóm *"CÁN BỘ TĂNG CƯỜNG THEO QUYẾT ĐỊNH"* tại khoa tiếp nhận và ghi chú QĐ ở cột Ghi chú khoa gốc trên cả 5 mẫu Excel & đồng bộ Google Drive.

