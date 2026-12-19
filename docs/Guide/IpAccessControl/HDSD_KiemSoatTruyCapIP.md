# Hướng Dẫn Sử Dụng & Vận Hành: Kiểm Soát Truy Cập Theo IP Tĩnh & Phê Duyệt Qua Email

## 1. Tổng quan nghiệp vụ
Module **Kiểm soát truy cập theo IP tĩnh** cho phép bệnh viện giới hạn toàn bộ ứng dụng web và API chỉ cho phép truy cập từ các địa chỉ IP tĩnh được cấp phép (ví dụ `123.18.206.22` hoặc dải mạng `192.168.1.0/24`).

- **Mặc định an toàn**: Tính năng mặc định **TẮT (`false`)** thông qua khóa cấu hình `IP_ACCESS_RESTRICTION_ENABLED`. Khi chưa bật, toàn bộ hệ thống hoạt động bình thường như cũ.
- **Ngoại lệ theo Role & Tài khoản**: Các tài khoản thuộc Role `ADMIN`, `CNTT` (cấu hình được trong `IP_ACCESS_BYPASS_ROLES`) hoặc các tài khoản được bật cờ `bypassIpRestriction` có thể đăng nhập từ IP lạ qua cổng riêng (`/blocked-ip`), kèm tùy chọn xác thực OTP Email và gửi Email cảnh báo.
- **Phê duyệt IP lạ qua Email**: Người dùng truy cập từ IP lạ có thể gửi yêu cầu xin cấp quyền; hệ thống ưu tiên lấy địa chỉ từ `Staff.email` của tất cả tài khoản đang hoạt động thuộc nhóm Role `ADMIN` và `CNTT` (chỉ dùng Email dự phòng khi chưa có `Staff.email` nào hợp lệ), cho phép bấm duyệt 1 chạm (**Duyệt tạm 24h**, **Thêm IP tĩnh vĩnh viễn**, hoặc **Từ chối**). Có thể nhập `Staff.email` trực tiếp tại form Hồ sơ Nhân sự (`/staff`) hoặc cập nhật nhanh trong `/admin/ip-access`.
- **Linh hoạt hạ tầng mạng**: Hỗ trợ đổi chế độ đọc IP thật (`NGINX`, `CLOUDFLARE`, `CUSTOM_HEADER`, `DIRECT`) ngay trên giao diện cấu hình mà không cần sửa code.

---

## 2. Cấu trúc Database (Prisma Models)

### Các trường bổ sung (Optional / Safe Additive)
1. **`Staff.email` (`String?`)**: Lưu địa chỉ Email của nhân sự, dùng làm đích gửi Email phê duyệt hoặc mã OTP cho các tài khoản `ADMIN` / `CNTT`.
2. **`User.bypassIpRestriction` (`Boolean @default(false)`)**: Đánh dấu ngoại lệ kiểm tra IP riêng cho từng tài khoản cụ thể ngoài nhóm Role mặc định.

### Các Model mới
1. **`AllowedIpRule`**: Danh sách IP tĩnh hoặc IP tạm thời được phép truy cập.
   - `ipOrCidr`: Địa chỉ IP đơn (VD: `123.18.206.22`) hoặc dải CIDR IPv4 (VD: `192.168.1.0/24`).
   - `label`: Tên gợi nhớ / vị trí đường truyền.
   - `ruleType`: `PERMANENT` (vĩnh viễn) hoặc `TEMPORARY` (tạm thời).
   - `expiresAt`: Thời điểm tự động hết hiệu lực đối với IP tạm thời.
   - `isActive`: Bật/tắt quy tắc.
2. **`IpAccessRequest`**: Yêu cầu xin phê duyệt từ IP lạ.
   - `ipAddress`, `requesterName`, `username`, `reason`, `userAgent`.
   - `approvalTokenHash`: Mã hash SHA-256 của token phê duyệt 1 lần (hết hạn sau 2 giờ).
   - `status`: `PENDING` | `APPROVED_TEMP` | `APPROVED_PERM` | `REJECTED`.
3. **`IpBlockLog`**: Nhật ký các sự kiện an ninh (`APPROVAL_REQUEST`, `APPROVAL_ACTION`, `BYPASS_LOGIN`, `BYPASS_LOGIN_DENIED`, `OTP_SENT`, `BLOCKED`).

---

## 3. Cấu hình Biến Môi Trường (`.env`) & Nginx

### Biến môi trường SMTP gửi Email & Cứu hộ khẩn cấp
```env
# Cấu hình SMTP gửi Email phê duyệt IP
SMTP_HOST=smtp.gmail.com
SMTP_PORT=587
SMTP_SECURE=false
SMTP_USER=your-sender@gmail.com
SMTP_PASS=your-app-password
SMTP_FROM="HTQL Benh Vien <your-sender@gmail.com>"

# Email nhận cảnh báo dự phòng (không bắt buộc nếu đã điền Staff.email hoặc Fallback trên UI)
ADMIN_ALERT_EMAIL=cntt@benhvien.vn

# Tắt khẩn cấp toàn bộ kiểm soát IP từ phía server nếu lỡ cấu hình sai
# IP_ACCESS_EMERGENCY_DISABLE=true

# IP tĩnh dự phòng luôn đi qua (cách nhau bởi dấu phẩy)
# IP_ACCESS_BYPASS_IPS=123.18.206.22
```

### Khuyến nghị cấu hình Nginx
Đảm bảo Nginx truyền IP thật và không cho client tự giả mạo `X-Real-IP`:
```nginx
proxy_set_header X-Real-IP $remote_addr;
proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
```

---

## 4. Tài liệu API Routes

### 4.1. `GET /api/ip-access/me`
Lấy IP hiện tại của thiết bị đang kết nối và trạng thái bị chặn/cho phép.
- **Response (`200 OK`)**:
```json
{
  "ip": "123.18.206.22",
  "enabled": true,
  "isAllowedIp": true,
  "requireEmailOtp": false,
  "tempDurationHours": 24,
  "bypassRoles": ["ADMIN", "CNTT"]
}
```

### 4.2. `POST /api/ip-access/request`
Gửi yêu cầu xin phép truy cập từ IP lạ (giới hạn 1 yêu cầu `PENDING` / 15 phút / IP). Mặc định (`IP_ACCESS_REQUEST_AUTH_MODE = REQUIRE_ACCOUNT_AND_EMAIL`) bắt buộc người gửi phải nhập đúng **Tên đăng nhập + Mật khẩu + Email khớp với `Staff.email`** (có giới hạn tối đa 5 lần sai / 15 phút).
- **Request Body**:
```json
{
  "username": "nva_noi",
  "password": "******",
  "email": "nva@benhvien.vn",
  "reason": "Cần xuất báo cáo ngoài giờ"
}
```
- **Response**: `200 OK` (đã xác thực & lưu/gửi Email), `400` (thiếu thông tin, IP đã hợp lệ, hoặc tài khoản chưa có `Staff.email`), `401` (sai tài khoản/mật khẩu/email), `429` (gửi trùng hoặc sai quá 5 lần trong 15 phút), `500`.

### 4.3. `GET /api/ip-access/approve?token=...&action=...`
Xử lý bấm nút phê duyệt trực tiếp từ Email (`action`: `approve_temp` | `approve_perm` | `reject`). Trả về trang HTML thông báo kết quả.

### 4.4. `POST /api/ip-access/bypass-login`
Đăng nhập ngoại lệ dành cho tài khoản thuộc `IP_ACCESS_BYPASS_ROLES` (`ADMIN`, `CNTT`) hoặc có cờ `bypassIpRestriction = true`.
- **Request Body (Bước 1)**: `{ "username": "...", "password": "..." }`
- **Request Body (Bước 2 - nếu bật OTP Email)**: `{ "otpSessionToken": "...", "otpCode": "123456" }`
- **Response**: `200 OK` (set cookie `auth_token`), `401` (sai thông tin/OTP), `403` (tài khoản không thuộc diện ngoại lệ), `429` (khóa tạm 15 phút do sai quá 5 lần).

### 4.5. Nhóm API Quản trị (`/api/admin/ip-access/*` — Yêu cầu Role `ADMIN` hoặc `CNTT`)
- `GET / POST / PATCH / DELETE /api/admin/ip-access/rules`: Quản lý danh sách IP/CIDR (`AllowedIpRule`).
- `GET / POST /api/admin/ip-access/requests`: Xem danh sách và xử lý duyệt/từ chối yêu cầu IP.
- `GET / PATCH /api/admin/ip-access/users`: Tìm tài khoản, bật/tắt `bypassIpRestriction`, cập nhật `Staff.email`.
- `GET / POST /api/admin/ip-access/settings`: Đọc/lưu cấu hình `IP_ACCESS_*` và gửi thử Email SMTP (`{ "action": "test_email", "toEmail": "..." }`).
- `GET /api/admin/ip-access/logs`: Tra cứu nhật ký sự kiện an ninh.

---

## 5. Hướng dẫn sử dụng nhanh (Dành cho Quản trị viên ADMIN / CNTT)

1. **Bước 1 — Chuẩn bị Email & Danh sách IP tĩnh trước khi bật**:
   - Truy cập `/admin/ip-access`.
   - Tại tab **Tài khoản ngoại lệ & Email Staff**, nhập Email vào cột `Staff.email` cho các tài khoản `ADMIN` và `CNTT` cần nhận thư duyệt.
   - Tại tab **Cấu hình hạ tầng & Email SMTP**, bấm **Gửi thử** để đảm bảo cấu hình SMTP trong `.env` hoạt động tốt.
   - Tại tab **Danh sách IP tĩnh được phép**, thêm địa chỉ IP tĩnh của bệnh viện (ví dụ `123.18.206.22`) hoặc bấm **Thêm nhanh IP hiện tại**.
2. **Bước 2 — Kích hoạt chế độ khóa IP**:
   - Bật công tắc **Chế độ khóa IP** ở đầu trang `/admin/ip-access` (hoặc trong `/system-config` mục `IP_ACCESS_RESTRICTION_ENABLED`).
   - Từ thời điểm này, chỉ các IP trong danh sách mới truy cập được bình thường; mọi IP lạ sẽ được chuyển về `/blocked-ip`.
3. **Bước 3 — Xử lý khi có người dùng xin duyệt IP lạ**:
   - Kiểm tra hộp thư Email của `ADMIN`/`CNTT`, bấm **Duyệt tạm 24 giờ**, **Thêm làm IP tĩnh vĩnh viễn**, hoặc **Từ chối**; hoặc duyệt trực tiếp tại tab **Yêu cầu duyệt từ IP lạ** trên `/admin/ip-access`.

