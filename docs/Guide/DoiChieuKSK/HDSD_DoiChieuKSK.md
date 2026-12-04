# Hướng dẫn sử dụng & Kiến trúc Module Đối chiếu Khám Sức Khỏe (`/doi-chieu-ksk`)

## 1. Mục đích sử dụng
Module độc lập dùng để đối chiếu tự động dữ liệu Khám sức khỏe giữa **Gói dịch vụ theo Đơn vị/Cơ quan**, **Danh sách Khám sức khỏe** *(tùy chọn)* và **Dữ liệu thô thực hiện từ HIS** (hỗ trợ nhiều file, map cột linh hoạt khi đẩy file bất kỳ vào).

---

## 2. Các tính năng chính
1. **Quản lý Tên cơ quan & Lưu gói tại `localStorage`**:
   - Nhập `Tên cơ quan / đơn vị` tại Khối 1 và bấm **Lưu gói** để lưu lại danh mục gói + ánh xạ mã của cơ quan đó trên trình duyệt; lần sau chọn lại từ danh sách **Gói đã lưu** để dùng ngay.
2. **Map cột & Khớp đa trường linh hoạt (`ColumnMappingModal`)**:
   - Đẩy bất kỳ file `.xls`/`.xlsx` nào vào, chọn Sheet, chọn dòng tiêu đề trực tiếp trên bảng xem trước và map cột tương ứng (bao gồm `CCCD`, `Mã thẻ BHYT`, `Địa chỉ`, `Số điện thoại`, `Khoa phòng thực hiện`).
   - Tại khung **2. Danh sách Khám sức khỏe**, cho phép chọn tổ hợp nhiều cột để khớp chính xác với HIS (`Họ tên`, `Ngày sinh`, `Giới tính`, `CCCD`, `Mã thẻ BHYT`, `Mã bệnh nhân`, `Mã bệnh án`).
   - **Tách riêng dữ liệu HIS nhiều đơn vị**: Khi đã nạp Danh sách Khám của 1 đơn vị, toàn bộ số liệu quyết toán (Sheet 1, 2, 3, 4) chỉ tính riêng cho các bệnh nhân thuộc DS Khám và Gói KSK đó; phần bệnh nhân thuộc các đơn vị khác trong file HIS được tách riêng sang **Tab 4: Ngoài DS đơn vị** (và tùy chọn xuất **Sheet 5: `Ngoai_DS_Don_Vi`**).
   - **Cảnh báo & Sửa trực tiếp trên Form trước khi xuất Excel**: Hiển thị cảnh báo ngay trên giao diện nếu có người trong DS Khám chưa khớp HIS (kèm gợi ý các ca nghi ngờ lệch ngày sinh/đảo DD↔MM) hoặc có người phát sinh từ 2 Mã BA trở lên (giữ nguyên không tự gộp). Người dùng có thể bấm **Khớp nhanh**, **Gộp Mã BA** hoặc **Sửa thông tin (`Họ tên`, `Ngày sinh`, `Giới tính`, `CCCD`)** trực tiếp trên giao diện để xuất Excel ngay mà không cần sửa file gốc.
   - **Ánh xạ mã dịch vụ kể cả Gói chưa có mã (`CodeMappingModal`)**: Hiển thị toàn bộ dịch vụ trong Gói (bao gồm các dòng chưa có `MÃ DỊCH VỤ`), cho phép gõ tên hoặc chọn mã dịch vụ tương ứng từ toàn bộ file HIS, kèm nút **Tự gợi ý khớp theo tên** để ghép nhanh hàng loạt. Mã ánh xạ được dùng để tính đối chiếu và xuất sang Sheet 1 / Sheet 4.
   - **Cảnh báo dung lượng Excel & Bộ nhớ `localStorage`**: Tự động cảnh báo khi file tải lên `≥ 10 MB`, yêu cầu xác nhận khi file `≥ 40 MB`, cảnh báo hiệu năng khi tổng dung lượng `≥ 20 MB` hoặc dữ liệu HIS `≥ 30.000` dòng, và hiển thị mức sử dụng `localStorage` (`KB/MB / 5 MB`) cùng cảnh báo khi gói lưu `> 500` dòng hoặc vượt ngưỡng `80%`.
3. **Phân nhóm tự động `I / II / III` theo `Khoa phòng thực hiện` (`GroupRuleConfigModal`)**:
   - **Phần `I. Khám lâm sàng tổng quát`**: Cố định mặc định 8 mục (STT 1–8) và merge dọc đơn giá (`160.000đ`), số lượng (`1 người = 1 lần`), thành tiền.
   - **Phần `II. Chẩn đoán hình ảnh và thăm dò chức năng`** & **Phần `III. Xét nghiệm`**: Tự động xếp nhóm dựa theo cột `Khoa phòng thực hiện` trong file HIS và bảng từ khóa/ghi đè cấu hình bởi người dùng (lưu `localStorage`).
4. **Xuất Excel 4 Sheet (`Phu_Luc_Quyet_Toan`, `Chi_Tiet_Benh_Nhan`, `Canh_Bao_Phat_Sinh`, `Ra_Soat_Tong_Hop`)**:
   - **Sheet 1 (`Phu_Luc_Quyet_Toan`)**: Đúng mẫu *Phụ lục 1 — DANH MỤC DỊCH VỤ* gồm 9 cột `A→I`, merge dọc mục `I`, công thức `=F*G`, `=SUM(...)` và đọc số tiền bằng chữ.
   - **Sheet 2 (`Chi_Tiet_Benh_Nhan`)**: Tự chọn & sắp xếp cột đầu ra; chia nhiều hàng theo từng dịch vụ thiếu/phát sinh (`Gộp ô BN` hoặc `Lặp tên BN`).
   - **Sheet 3 (`Canh_Bao_Phat_Sinh`)**: Liệt kê các dịch vụ ngoài gói, dòng chưa thực hiện, sai giới tính, chênh lệch DS Khám.
   - **Sheet 4 (`Ra_Soat_Tong_Hop`)**: Bảng ma trận `Bệnh nhân × Dịch vụ` (hiển thị tiền dịch vụ đã làm, **`x` tô vàng** nếu thiếu/chưa thực hiện, **`x` nền trắng** nếu không áp dụng cho giới tính đó), cột `TỔNG CỘNG` (`=SUM(...)`), cột `PHÁT SINH NGOÀI GÓI` & `TIỀN NGOÀI GÓI`, AutoFilter và đóng băng tiêu đề.
   - **Sheet 5 (`HIS_Trong_Don_Vi`)**: Nằm ngay bên cạnh `Ra_Soat_Tong_Hop`, giữ nguyên toàn bộ các cột và dữ liệu thô từ file HIS gốc nhưng chỉ lọc lấy các dòng thuộc danh sách bệnh nhân trong đơn vị, kèm cột **`ĐỐI CHIẾU VỚI RÀ SOÁT / QUYẾT TOÁN`** và tô màu nổi bật các dòng **Chưa thực hiện** (vàng), **Ngoài gói** (hồng nhạt), **Sai giới tính / Lệch giá** (cam nhạt) giúp lọc và đối chiếu nhanh (kèm Tab xem trước `4. Dữ liệu HIS đơn vị` trên giao diện).

---

## 3. Kiến trúc Code (Cô lập hoàn toàn)
Toàn bộ mã nguồn nằm riêng trong `src/app/doi-chieu-ksk/`:
- `page.tsx`, `_types.ts`
- `_utils/`: `excelParser.ts`, `reconcileEngine.ts`, `excelExporter.ts`, `numberToVietnameseText.ts`
- `_components/`: `DoiChieuKskWorkspace.tsx`, `ColumnMappingModal.tsx`, `GroupRuleConfigModal.tsx`, `ColumnSelectorModal.tsx`, `CodeMappingModal.tsx`, `PatientDetailModal.tsx`, `PatientQuickFixModal.tsx`
