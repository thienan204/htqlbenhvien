import prisma from '@/lib/prisma';

export interface SystemConfigDef {
    key: string;
    value: string;
    title: string;
    description: string;
    category: 'SYSTEM' | 'MODULE';
    module: string;
    route: string;
    dataType: 'BOOLEAN' | 'STRING' | 'NUMBER' | 'SELECT' | 'MULTI_SELECT' | 'JSON';
    options?: { label: string; value: string }[];
    defaultValue: string;
    order?: number;
    tooltipOn?: string;
    tooltipOff?: string;
    helpText?: string;
}

// Danh mục các cấu hình được định nghĩa sẵn trong hệ thống
export const PREDEFINED_CONFIGS: SystemConfigDef[] = [
    // --- CẤU HÌNH PHÂN HỆ: CHẤM CÔNG (/staff/attendance) ---
    {
        key: 'ATTENDANCE_ALLOW_CHOOSE_SYMBOL_ON_INIT',
        value: 'false',
        title: 'Cho phép chọn ký hiệu khi Khởi Tạo Công Cả Tháng',
        description: 'Khi BẬT: Bấm khởi tạo công sẽ mở hộp thoại cho chọn dấu + hoặc x. Khi TẮT: Tự động điền ký hiệu mặc định trong 1 click.',
        category: 'MODULE',
        module: 'CHAM_CONG',
        route: '/staff/attendance',
        dataType: 'BOOLEAN',
        defaultValue: 'false',
        order: 1,
        tooltipOff: '⚪ Đang TẮT (Khởi tạo 1-chạm): Bấm nút "Khởi tạo công cả tháng" sẽ tự động điền ký hiệu làm việc mặc định toàn viện (+) ngay lập tức trong 1 click, không hỏi thêm.',
        tooltipOn: '🟢 Đang BẬT (Hỏi chọn ký hiệu): Bấm nút khởi tạo sẽ mở hộp thoại cho phép người quản lý chủ động chọn điền ký hiệu + (chuẩn Bộ Y tế) hoặc x (theo ca) cho toàn khoa phòng.'
    },
    {
        key: 'ATTENDANCE_DEFAULT_INIT_SYMBOL',
        value: '+',
        title: 'Ký hiệu chấm công đi làm mặc định toàn viện',
        description: 'Ký hiệu được dùng khi chấm nhanh hoặc khởi tạo công tự động.',
        category: 'MODULE',
        module: 'CHAM_CONG',
        route: '/staff/attendance',
        dataType: 'SELECT',
        options: [
            { label: 'Ký hiệu + (Chuẩn Bộ Y tế)', value: '+' },
            { label: 'Ký hiệu x (Đi làm)', value: 'x' }
        ],
        defaultValue: '+',
        order: 2,
        helpText: '💡 Ký hiệu chấm công đi làm mặc định toàn viện khi chấm nhanh hoặc khởi tạo tự động. Dấu (+) là chuẩn Bộ Y tế, dấu (x) là đi làm theo ca.'
    },

    // --- CẤU HÌNH PHÂN HỆ: NHÂN SỰ (/staff) ---
    {
        key: 'STAFF_SHOW_RESIGNED_BY_DEFAULT',
        value: 'false',
        title: 'Hiển thị nhân viên đã nghỉ việc trên bảng danh bạ chính',
        description: 'Khi BẬT: Bảng nhân sự hiển thị cả nhân sự đã nghỉ việc (kèm tag đỏ cảnh báo). Khi TẮT: Mặc định chỉ hiện nhân sự đang làm việc.',
        category: 'MODULE',
        module: 'NHAN_SU',
        route: '/staff',
        dataType: 'BOOLEAN',
        defaultValue: 'false',
        order: 10,
        tooltipOff: '⚪ Đang TẮT (Gọn gàng sạch sẽ): Bảng danh bạ nhân sự mặc định chỉ hiển thị các cán bộ nhân viên đang công tác tại bệnh viện, ẩn hoàn toàn nhân sự đã thôi việc.',
        tooltipOn: '🟢 Đang BẬT (Hiển thị đầy đủ): Bảng danh bạ nhân sự hiển thị cả các nhân sự đã thôi việc / chấm dứt hợp đồng (có kèm Tag đỏ cảnh báo "Đã nghỉ việc").'
    },
    {
        key: 'STAFF_PII_ENCRYPTION_ENABLED',
        value: 'true',
        title: 'Bật mã hóa lưu trữ CSDL cho thông tin nhân sự (AES-256-GCM)',
        description: 'Khi BẬT: Các trường thông tin nhạy cảm (CCCD, SĐT, BHXH...) sẽ được mã hóa chuẩn an ninh mạng AES-256 trước khi lưu xuống CSDL.',
        category: 'MODULE',
        module: 'NHAN_SU',
        route: '/staff',
        dataType: 'BOOLEAN',
        defaultValue: 'true',
        order: 11,
        tooltipOff: '⚪ Đang TẮT: Dữ liệu nhân sự lưu ở dạng chữ thường (Plaintext) trong CSDL.',
        tooltipOn: '🟢 Đang BẬT: Dữ liệu nhân sự được mã hóa an toàn bằng AES-256-GCM, bảo vệ toàn diện chống trộm cắp CSDL.'
    },
    {
        key: 'STAFF_PII_MASKING_ENABLED',
        value: 'true',
        title: 'Bật che mặt nạ dữ liệu nhạy cảm trên giao diện danh bạ (Data Masking)',
        description: 'Khi BẬT: Số CCCD, SĐT, Mã BHXH được tự động che mờ ký tự giữa (ví dụ: 020089******). Khi TẮT: Hiển thị đầy đủ số rõ ràng.',
        category: 'MODULE',
        module: 'NHAN_SU',
        route: '/staff',
        dataType: 'BOOLEAN',
        defaultValue: 'true',
        order: 12,
        tooltipOff: '⚪ Đang TẮT: Hiển thị số CCCD và SĐT rõ ràng cho mọi người xem.',
        tooltipOn: '🟢 Đang BẬT: Tự động che mờ số CCCD và SĐT, chỉ người có thẩm quyền mới được xem bản rõ.'
    },
    {
        key: 'STAFF_PII_ALLOW_UNMASK_BUTTON',
        value: 'true',
        title: 'Cho phép hiển thị icon con mắt 👁️ "Xem đầy đủ"',
        description: 'Khi BẬT: Người có thẩm quyền thấy icon con mắt để bấm xem bản rõ CCCD/SĐT. Khi TẮT: Khóa hoàn toàn, không hiển thị nút xem bản rõ.',
        category: 'MODULE',
        module: 'NHAN_SU',
        route: '/staff',
        dataType: 'BOOLEAN',
        defaultValue: 'true',
        order: 13,
        tooltipOff: '⚪ Đang TẮT: Ẩn hoàn toàn nút xem bản rõ, chống nhìn lén tại máy bàn làm việc.',
        tooltipOn: '🟢 Đang BẬT: Hiển thị icon con mắt để người có quyền bấm xem số đầy đủ khi cần tra cứu.'
    },
    {
        key: 'STAFF_PII_ENCRYPTED_FIELDS',
        value: 'cccd,so_dien_thoai,ma_bhxh',
        title: 'Danh sách các trường áp dụng mã hóa tự động',
        description: 'Danh sách các cột trong bảng Staff được áp dụng mã hóa (phân cách bởi dấu phẩy).',
        category: 'MODULE',
        module: 'NHAN_SU',
        route: '/staff',
        dataType: 'STRING',
        defaultValue: 'cccd,so_dien_thoai,ma_bhxh',
        order: 14,
        helpText: '💡 Danh sách các trường dữ liệu đang được áp dụng mã hóa tự động vào CSDL (Mặc định: cccd,so_dien_thoai,ma_bhxh).'
    },

    // --- CẤU HÌNH HỆ THỐNG / QUY TRÌNH TOÀN VIỆN ---
    {
        key: 'SYSTEM_MONTHLY_LOCK_DAY',
        value: '5',
        title: 'Ngày tự động khóa sổ chấm công hàng tháng',
        description: 'Ngày trong tháng kế tiếp mà hệ thống sẽ tự động khóa sổ chấm công toàn viện (Ví dụ: 5 nghĩa là ngày 05 hàng tháng sẽ chốt).',
        category: 'SYSTEM',
        module: 'QUY_TRINH_TOAN_VIEN',
        route: '/staff/attendance',
        dataType: 'NUMBER',
        defaultValue: '5',
        order: 1,
        helpText: '💡 Số ngày trong tháng tiếp theo mà hệ thống tự động khóa sổ chấm công toàn viện (Ví dụ đặt là 5 thì đúng ngày mùng 5 hàng tháng sẽ chốt dữ liệu, không cho sửa công tháng trước).'
    },
    {
        key: 'SYSTEM_MAINTENANCE_MODE',
        value: 'false',
        title: 'Chế độ bảo trì hệ thống toàn viện',
        description: 'Khi BẬT: Chỉ tài khoản Admin mới có thể đăng nhập và thao tác, các tài khoản khác sẽ nhận thông báo hệ thống đang bảo trì.',
        category: 'SYSTEM',
        module: 'BAO_MAT_HA_TANG',
        route: 'ALL',
        dataType: 'BOOLEAN',
        defaultValue: 'false',
        order: 2,
        tooltipOff: '⚪ Đang TẮT (Hoạt động bình thường): Hệ thống mở cửa phục vụ toàn thể cán bộ, y bác sĩ và nhân viên bệnh viện đăng nhập và làm việc bình thường.',
        tooltipOn: '🟢 Đang BẬT (Khóa bảo trì khẩn cấp): Toàn viện tạm ngừng truy cập, chỉ tài khoản Quản trị viên (ADMIN) mới có thể đăng nhập để bảo trì hệ thống và cơ sở dữ liệu.'
    },
    {
        key: 'IP_ACCESS_RESTRICTION_ENABLED',
        value: 'false',
        title: 'Bật giới hạn truy cập website theo danh sách IP tĩnh',
        description: 'Khi TẮT (mặc định): Mọi IP đều truy cập bình thường. Khi BẬT: Chỉ các IP thuộc danh sách Whitelist mới được truy cập; các IP lạ phải xin duyệt qua Email hoặc đăng nhập bằng tài khoản thuộc Role ngoại lệ.',
        category: 'SYSTEM',
        module: 'BAO_MAT_HA_TANG',
        route: '/admin/ip-access',
        dataType: 'BOOLEAN',
        defaultValue: 'false',
        order: 3,
        tooltipOff: '⚪ Đang TẮT (Mặc định): Không giới hạn địa chỉ IP truy cập website và API.',
        tooltipOn: '🟢 Đang BẬT: Chỉ cho phép các IP tĩnh trong danh sách trắng truy cập; IP lạ bị chặn tại /blocked-ip và cần ADMIN/CNTT phê duyệt.'
    },
    {
        key: 'IP_ACCESS_PROXY_MODE',
        value: 'NGINX',
        title: 'Chế độ đọc địa chỉ IP thật theo hạ tầng mạng',
        description: 'Chọn cách xác định IP client tùy theo hạ tầng Reverse Proxy phía trước ứng dụng.',
        category: 'SYSTEM',
        module: 'BAO_MAT_HA_TANG',
        route: '/admin/ip-access',
        dataType: 'SELECT',
        options: [
            { label: 'Nginx (ưu tiên X-Real-IP / X-Forwarded-For)', value: 'NGINX' },
            { label: 'Cloudflare (CF-Connecting-IP)', value: 'CLOUDFLARE' },
            { label: 'Custom Header (IIS / Load Balancer)', value: 'CUSTOM_HEADER' },
            { label: 'Kết nối trực tiếp (Không qua Proxy)', value: 'DIRECT' }
        ],
        defaultValue: 'NGINX',
        order: 4,
        helpText: '💡 Hiện tại chọn NGINX. Khi chuyển sang Cloudflare hoặc hạ tầng khác chỉ cần đổi cấu hình này, không cần sửa code.'
    },
    {
        key: 'IP_ACCESS_CUSTOM_HEADER_NAME',
        value: 'x-forwarded-for',
        title: 'Tên HTTP Header chứa IP thật (khi chọn Custom Header)',
        description: 'Tên header dùng để đọc IP client khi chế độ là CUSTOM_HEADER (mặc định: x-forwarded-for).',
        category: 'SYSTEM',
        module: 'BAO_MAT_HA_TANG',
        route: '/admin/ip-access',
        dataType: 'STRING',
        defaultValue: 'x-forwarded-for',
        order: 5
    },
    {
        key: 'IP_ACCESS_TRUSTED_PROXIES',
        value: '127.0.0.1,::1',
        title: 'Danh sách IP Reverse Proxy tin cậy (Trusted Proxies)',
        description: 'Danh sách IP hoặc CIDR của máy chủ Nginx/Proxy (cách nhau bởi dấu phẩy) để loại trừ khi đọc X-Forwarded-For.',
        category: 'SYSTEM',
        module: 'BAO_MAT_HA_TANG',
        route: '/admin/ip-access',
        dataType: 'STRING',
        defaultValue: '127.0.0.1,::1',
        order: 6
    },
    {
        key: 'IP_ACCESS_BYPASS_ROLES',
        value: 'ADMIN,CNTT',
        title: 'Các vai trò (Role) được ngoại lệ truy cập từ IP lạ',
        description: 'Tài khoản thuộc các Role này (hoặc được tick loại trừ riêng) được phép đăng nhập từ IP ngoài danh sách tĩnh qua cổng ngoại lệ.',
        category: 'SYSTEM',
        module: 'BAO_MAT_HA_TANG',
        route: '/admin/ip-access',
        dataType: 'MULTI_SELECT',
        defaultValue: 'ADMIN,CNTT',
        order: 7
    },
    {
        key: 'IP_ACCESS_APPROVER_ROLES',
        value: 'ADMIN,CNTT',
        title: 'Các vai trò (Role) nhận Email & phê duyệt IP lạ',
        description: 'Hệ thống sẽ gửi Email yêu cầu duyệt IP tới Staff.email của các tài khoản đang hoạt động thuộc nhóm Role này.',
        category: 'SYSTEM',
        module: 'BAO_MAT_HA_TANG',
        route: '/admin/ip-access',
        dataType: 'MULTI_SELECT',
        defaultValue: 'ADMIN,CNTT',
        order: 8
    },
    {
        key: 'IP_ACCESS_ADMIN_REQUIRE_EMAIL_OTP',
        value: 'false',
        title: 'Bắt buộc xác thực OTP qua Email khi ADMIN/CNTT đăng nhập từ IP lạ',
        description: 'Khi BẬT: Tài khoản ngoại lệ phải nhập thêm mã OTP 6 số gửi về Staff.email. Khi TẮT: Đăng nhập thẳng bằng mật khẩu và gửi Email cảnh báo.',
        category: 'SYSTEM',
        module: 'BAO_MAT_HA_TANG',
        route: '/admin/ip-access',
        dataType: 'BOOLEAN',
        defaultValue: 'false',
        order: 9,
        tooltipOff: '⚪ Đang TẮT: Đăng nhập ngoại lệ bằng mật khẩu + gửi Email thông báo cảnh báo.',
        tooltipOn: '🟢 Đang BẬT: Bắt buộc nhập thêm mã OTP 6 số gửi về Email nhân sự.'
    },
    {
        key: 'IP_ACCESS_ALLOW_SHARE_ROUTES',
        value: 'true',
        title: 'Giữ mở các đường dẫn chia sẻ công khai (/share) khi bật khóa IP',
        description: 'Khi BẬT: Các link chia sẻ cho bên ngoài (/error-management/*/share) vẫn truy cập được dù bật giới hạn IP.',
        category: 'SYSTEM',
        module: 'BAO_MAT_HA_TANG',
        route: '/admin/ip-access',
        dataType: 'BOOLEAN',
        defaultValue: 'true',
        order: 10
    },
    {
        key: 'IP_ACCESS_TEMP_DURATION_HOURS',
        value: '24',
        title: 'Thời hạn mặc định khi duyệt tạm thời IP lạ (giờ)',
        description: 'Số giờ hiệu lực khi người duyệt bấm nút "Duyệt tạm thời" trên Email hoặc trang quản trị.',
        category: 'SYSTEM',
        module: 'BAO_MAT_HA_TANG',
        route: '/admin/ip-access',
        dataType: 'NUMBER',
        defaultValue: '24',
        order: 11
    },
    {
        key: 'IP_ACCESS_FALLBACK_EMAILS',
        value: '',
        title: 'Danh sách Email dự phòng nhận yêu cầu duyệt IP',
        description: 'Các địa chỉ Email dự phòng (cách nhau bởi dấu phẩy) luôn nhận thông báo duyệt IP kể cả khi tài khoản ADMIN/CNTT chưa gắn Staff.email.',
        category: 'SYSTEM',
        module: 'BAO_MAT_HA_TANG',
        route: '/admin/ip-access',
        dataType: 'STRING',
        defaultValue: '',
        order: 12
    },
    {
        key: 'IP_ACCESS_REQUEST_AUTH_MODE',
        value: 'REQUIRE_ACCOUNT_AND_EMAIL',
        title: 'Chế độ xác thực khi gửi yêu cầu duyệt IP lạ',
        description: 'Chọn yêu cầu người dùng ở IP lạ phải xác minh đúng Tài khoản + Mật khẩu + Email nhân sự (Staff.email) hay cho phép điền form tự do.',
        category: 'SYSTEM',
        module: 'BAO_MAT_HA_TANG',
        route: '/admin/ip-access',
        dataType: 'SELECT',
        options: [
            { label: 'Bắt buộc Username + Password + Email đúng với Staff.email', value: 'REQUIRE_ACCOUNT_AND_EMAIL' },
            { label: 'Form mở (Họ tên + Lý do)', value: 'OPEN_FORM' }
        ],
        defaultValue: 'REQUIRE_ACCOUNT_AND_EMAIL',
        order: 13
    },

    // --- CẤU HÌNH PHÂN HỆ: QUẢN LÝ SỰ CỐ & YÊU CẦU HỖ TRỢ (/error-management) ---
    {
        key: 'TARGET_DEPT_MAPPING_CNTT',
        value: 'KP046',
        title: 'Mã khoa/phòng phụ trách: Công nghệ thông tin',
        description: 'Mã khoa trong danh mục Bệnh viện ứng với bộ phận tiếp nhận xử lý sự cố CNTT. Mặc định là KP046.',
        category: 'SYSTEM',
        module: 'XU_LY_SU_CO',
        route: '/error-management/it-requests',
        dataType: 'STRING',
        defaultValue: 'KP046',
        order: 20,
        helpText: '💡 Mã khoa trong danh mục bệnh viện ứng với bộ phận tiếp nhận xử lý sự cố CNTT. Mặc định là KP046.'
    },
    {
        key: 'TARGET_DEPT_MAPPING_VTYT',
        value: 'KP038',
        title: 'Mã khoa/phòng phụ trách: Vật tư - Thiết bị Y tế',
        description: 'Mã khoa trong danh mục Bệnh viện ứng với bộ phận tiếp nhận yêu cầu VTYT. Mặc định là KP038.',
        category: 'SYSTEM',
        module: 'XU_LY_SU_CO',
        route: '/error-management/vtyt-requests',
        dataType: 'STRING',
        defaultValue: 'KP038',
        order: 21,
        helpText: '💡 Mã khoa trong danh mục bệnh viện ứng với bộ phận tiếp nhận yêu cầu Vật tư Y tế. Mặc định là KP038.'
    },
    {
        key: 'TARGET_DEPT_MAPPING_HCQT',
        value: 'KP040',
        title: 'Mã khoa/phòng phụ trách: Hành chính Quản trị',
        description: 'Mã khoa trong danh mục Bệnh viện ứng với bộ phận tiếp nhận yêu cầu HCQT. Mặc định là KP040.',
        category: 'SYSTEM',
        module: 'XU_LY_SU_CO',
        route: '/error-management/hcqt-requests',
        dataType: 'STRING',
        defaultValue: 'KP040',
        order: 22,
        helpText: '💡 Mã khoa trong danh mục bệnh viện ứng với bộ phận tiếp nhận yêu cầu Hành chính Quản trị. Mặc định là KP040.'
    },
    {
        key: 'DUTY_ROSTER_INCLUDE_DEPT_LEADERS',
        value: 'false',
        title: 'Tự động bổ sung Lãnh đạo Khoa/Phòng vào danh sách trực & nhận việc',
        description: 'Khi TẮT (Mặc định - Hướng 1): Chỉ lấy đúng các nhân sự được phân quyền Role chuyên trách (ví dụ Role CNTT, VTYT, HCQT) vào lịch trực. Khi BẬT (Hướng 2): Tự động bổ sung thêm Lãnh đạo (Trưởng/Phó phòng) thuộc biên chế phòng ban vào danh sách trực dù tài khoản Lãnh đạo chưa đổi Role sang CNTT/VTYT/HCQT.',
        category: 'MODULE',
        module: 'XU_LY_SU_CO',
        route: '/error-management/duty-roster',
        dataType: 'BOOLEAN',
        defaultValue: 'false',
        order: 25,
        tooltipOff: '⚪ Đang TẮT (Hướng 1 - Chuẩn hóa theo Role): Lọc chuẩn 100% theo Role chuyên trách. Chỉ nhân sự có đúng Role (ví dụ CNTT) mới ở trong lịch trực. Nhân sự khoa phòng có Role khác (như bạn Trang - KHOA_PHONG) dứt khoát không bao giờ xuất hiện.',
        tooltipOn: '🟢 Đang BẬT (Hướng 2 - Tự động bổ sung): Tự động nhận diện và đưa Lãnh đạo Khoa/Phòng (Trưởng/Phó phòng) vào danh sách trực để nhân viên tiện chuyển việc, ngay cả khi tài khoản Lãnh đạo chưa đổi sang Role kỹ thuật.'
    },

    // --- CẤU HÌNH PHÂN HỆ: CHIA LỊCH LÂM SÀNG / PTTT (/clinical-scheduling/schedule) ---
    {
        key: 'CLINICAL_SCHEDULING_REQUIRE_ATTENDANCE',
        value: 'false',
        title: 'Bắt buộc có dữ liệu chấm công mới được chia lịch PTTT/DVKT',
        description: 'Khi BẬT: Khoa bắt buộc phải chấm công/điểm danh ngày đó trước khi chia lịch. Khi TẮT: Nếu chưa chấm công thì hệ thống mặc định nhân sự có CCHN đi làm bình thường.',
        category: 'MODULE',
        module: 'CHIA_LICH_PTTT',
        route: '/clinical-scheduling/schedule',
        dataType: 'BOOLEAN',
        defaultValue: 'false',
        order: 30,
        tooltipOff: '⚪ Đang TẮT (Linh hoạt): Nếu ngày đó chưa chấm công, hệ thống mặc định toàn bộ Bác sĩ, Điều dưỡng có CCHN trong khoa đều đi làm bình thường để khoa có thể chia lịch nhanh. Nhân sự không có CCHN (như Hộ lý) luôn bị loại trừ.',
        tooltipOn: '🟢 Đang BẬT (Kỷ luật nghiêm ngặt): Ngày chọn xếp lịch bắt buộc phải có dữ liệu chấm công/điểm danh. Nếu chưa chấm công, hệ thống sẽ chặn và yêu cầu điểm danh trước khi chia lịch.'
    },

    // --- CẤU HÌNH PHÂN HỆ: DANH MỤC MẪU BHYT (/mau06-catalog) ---
    {
        key: 'MAU06_FILTER_BY_DEPARTMENT',
        value: 'true',
        title: 'Giới hạn danh sách thiết bị Mẫu 06 theo Khoa/Phòng của tài khoản',
        description: 'Khi BẬT: Tài khoản không thuộc danh sách Role xem toàn viện sẽ chỉ thấy các thiết bị thuộc khoa của mình. Khi TẮT: Tất cả tài khoản có quyền vào trang đều xem được danh sách máy toàn viện.',
        category: 'MODULE',
        module: 'DANH_MUC_BHYT',
        route: '/mau06-catalog',
        dataType: 'BOOLEAN',
        defaultValue: 'true',
        order: 35,
        tooltipOff: '⚪ Đang TẮT: Mọi tài khoản có quyền vào trang Mẫu 06 đều xem được toàn bộ thiết bị của tất cả các khoa.',
        tooltipOn: '🟢 Đang BẬT: Chỉ các Role được chọn trong danh sách xem toàn viện mới thấy tất cả máy; các tài khoản khác chỉ thấy máy thuộc khoa của mình.'
    },
    {
        key: 'MAU06_VIEW_ALL_ROLES',
        value: 'ADMIN,CNTT,VTYT',
        title: 'Các vai trò (Role) được xem danh sách thiết bị Mẫu 06 toàn bệnh viện',
        description: 'Chọn các vai trò (Role) được phép xem toàn bộ thiết bị Mẫu 06 của tất cả các khoa phòng mà không bị lọc theo mã khoa của tài khoản.',
        category: 'MODULE',
        module: 'DANH_MUC_BHYT',
        route: '/mau06-catalog',
        dataType: 'MULTI_SELECT',
        defaultValue: 'ADMIN,CNTT,VTYT',
        order: 36,
        helpText: '💡 Chọn một hoặc nhiều Role được phép xem danh sách máy toàn bệnh viện tại /mau06-catalog.'
    },
    {
        key: 'MAU06_EDIT_ROLES',
        value: 'ADMIN,CNTT,VTYT',
        title: 'Các vai trò (Role) được Thêm, Sửa, Import & Đối soát Mẫu 06',
        description: 'Chọn các vai trò (Role) được phép Thêm mới, Sửa, Đổi loại máy, Phân bổ khoa, Import Excel và Đối soát Cổng - HIS tại trang Mẫu 06 (ngoài các Role đã được cấp quyền Sửa tại Quản lý Role).',
        category: 'MODULE',
        module: 'DANH_MUC_BHYT',
        route: '/mau06-catalog',
        dataType: 'MULTI_SELECT',
        defaultValue: 'ADMIN,CNTT,VTYT',
        order: 37,
        helpText: '💡 Các Role không nằm trong danh sách này (và chưa được cấp quyền EDIT ở /roles) chỉ được phép Xem & Export dữ liệu.'
    },
    {
        key: 'MAU06_DELETE_ROLES',
        value: 'ADMIN',
        title: 'Các vai trò (Role) được Xóa thiết bị Mẫu 06',
        description: 'Chọn các vai trò (Role) được phép Xóa từng thiết bị hoặc xóa các dòng đã chọn tại trang Mẫu 06 (ngoài các Role đã được cấp quyền Xóa tại Quản lý Role).',
        category: 'MODULE',
        module: 'DANH_MUC_BHYT',
        route: '/mau06-catalog',
        dataType: 'MULTI_SELECT',
        defaultValue: 'ADMIN',
        order: 38,
        helpText: '💡 Nút Xóa toàn bộ danh mục vẫn luôn chỉ dành riêng cho Quản trị viên (ADMIN).'
    }
];

/**
 * Đọc giá trị cấu hình an toàn từ Database (kèm cơ chế Fallback)
 */
export async function getSystemConfig(key: string, fallbackDefault?: string): Promise<string> {
    try {
        const item = await prisma.systemConfig.findUnique({
            where: { key }
        });
        if (item && item.value !== undefined && item.value !== null) {
            return item.value;
        }
        if (fallbackDefault !== undefined) return fallbackDefault;
        const predefined = PREDEFINED_CONFIGS.find(c => c.key === key);
        return predefined ? predefined.defaultValue : '';
    } catch (e) {
        console.error(`Lỗi đọc cấu hình [${key}]:`, e);
        if (fallbackDefault !== undefined) return fallbackDefault;
        const predefined = PREDEFINED_CONFIGS.find(c => c.key === key);
        return predefined ? predefined.defaultValue : '';
    }
}

/**
 * Kiểm tra cờ tính năng dạng Boolean (Bật/Tắt)
 */
export async function isSystemConfigEnabled(key: string, defaultVal: boolean = false): Promise<boolean> {
    const val = await getSystemConfig(key, defaultVal ? 'true' : 'false');
    return val === 'true' || val === '1';
}

