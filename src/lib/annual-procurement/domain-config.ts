import type { ProcurementDomain, ProcurementRequestStatus } from './types';

export interface DomainMetadata {
    domain: ProcurementDomain;
    label: string;
    shortLabel: string;
    color: string;
    leadDeptCode: string;
    leadDeptName: string;
    adminRoles: string[];
    isPrimaryActive: boolean;
    defaultHospitalName: string;
    defaultLocationName: string;
    buildDefaultReportTitle: (year: number) => string;
    purposeSuggestions: string[];
    reasonSuggestions: string[];
    unitSuggestions: string[];
}

export const PROCUREMENT_DOMAIN_CONFIG: Record<ProcurementDomain, DomainMetadata> = {
    CNTT: {
        domain: 'CNTT',
        label: 'Dự trù Thiết bị Tin học (CNTT)',
        shortLabel: 'Thiết bị Tin học',
        color: 'purple',
        leadDeptCode: 'KP046',
        leadDeptName: 'Phòng Công nghệ thông tin',
        adminRoles: ['ADMIN', 'CNTT'],
        isPrimaryActive: true,
        defaultHospitalName: 'BỆNH VIỆN ĐA KHOA TỈNH LẠNG SƠN',
        defaultLocationName: 'Lạng Sơn',
        buildDefaultReportTitle: (year: number) => `DỰ TRÙ THIẾT BỊ TIN HỌC NĂM ${year}`,
        purposeSuggestions: [
            'Làm chuyên môn',
            'Phục vụ công tác quản lý, hành chính',
            'Phục vụ khám chữa bệnh ngoại trú',
            'Phục vụ công tác thanh toán BHYT',
            'Đảm bảo hạ tầng mạng & an toàn thông tin',
        ],
        reasonSuggestions: [
            'Thay thế cái hỏng',
            'Thay hết mực',
            'Thay thế thiết bị đã cũ, cấu hình yếu',
            'Trang bị mới bổ sung do tăng khối lượng công việc',
            'Trang bị cho vị trí làm việc mới',
            'Dự phòng thay thế vật tư tiêu hao',
        ],
        unitSuggestions: ['Cái', 'Bộ', 'Hộp', 'Chiếc', 'Cuộn', 'Mét', 'Thanh', 'Ổ'],
    },
    VTYT: {
        domain: 'VTYT',
        label: 'Dự trù Vật tư - Thiết bị Y tế',
        shortLabel: 'Vật tư - TBYT',
        color: 'green',
        leadDeptCode: 'KP038',
        leadDeptName: 'Phòng Vật tư - Thiết bị Y tế',
        adminRoles: ['ADMIN', 'VTYT'],
        isPrimaryActive: false,
        defaultHospitalName: 'BỆNH VIỆN ĐA KHOA TỈNH LẠNG SƠN',
        defaultLocationName: 'Lạng Sơn',
        buildDefaultReportTitle: (year: number) => `DỰ TRÙ VẬT TƯ, THIẾT BỊ Y TẾ NĂM ${year}`,
        purposeSuggestions: [
            'Làm chuyên môn',
            'Phục vụ cấp cứu, điều trị nội trú',
            'Phục vụ phẫu thuật, thủ thuật',
            'Phục vụ xét nghiệm, chẩn đoán hình ảnh',
        ],
        reasonSuggestions: [
            'Thay thế thiết bị hỏng, hết khấu hao',
            'Bổ sung vật tư tiêu hao định kỳ',
            'Trang bị mới đáp ứng nhu cầu chuyên môn',
        ],
        unitSuggestions: ['Cái', 'Bộ', 'Hộp', 'Gói', 'Chiếc', 'Hệ thống'],
    },
    HANH_CHINH: {
        domain: 'HANH_CHINH',
        label: 'Dự trù Thiết bị Hành chính / CCDC',
        shortLabel: 'Hành chính Quản trị',
        color: 'blue',
        leadDeptCode: 'KP040',
        leadDeptName: 'Phòng Hành chính Quản trị',
        adminRoles: ['ADMIN', 'HCQT'],
        isPrimaryActive: false,
        defaultHospitalName: 'BỆNH VIỆN ĐA KHOA TỈNH LẠNG SƠN',
        defaultLocationName: 'Lạng Sơn',
        buildDefaultReportTitle: (year: number) => `DỰ TRÙ THIẾT BỊ, VẬT TƯ HÀNH CHÍNH NĂM ${year}`,
        purposeSuggestions: [
            'Làm chuyên môn',
            'Phục vụ sinh hoạt bệnh nhân và nhân viên',
            'Phục vụ công tác văn phòng, lưu trữ',
        ],
        reasonSuggestions: [
            'Thay thế cái hỏng, xuống cấp',
            'Trang bị bổ sung cho buồng bệnh / phòng làm việc',
        ],
        unitSuggestions: ['Cái', 'Bộ', 'Chiếc', 'Mét', 'Hộp', 'Thùng'],
    },
    KHAC: {
        domain: 'KHAC',
        label: 'Dự trù Thiết bị Khác',
        shortLabel: 'Khác',
        color: 'default',
        leadDeptCode: 'KP046',
        leadDeptName: 'Bộ phận Tổng hợp',
        adminRoles: ['ADMIN'],
        isPrimaryActive: false,
        defaultHospitalName: 'BỆNH VIỆN ĐA KHOA TỈNH LẠNG SƠN',
        defaultLocationName: 'Lạng Sơn',
        buildDefaultReportTitle: (year: number) => `DỰ TRÙ THIẾT BỊ NĂM ${year}`,
        purposeSuggestions: ['Làm chuyên môn'],
        reasonSuggestions: ['Thay thế cái hỏng', 'Trang bị mới'],
        unitSuggestions: ['Cái', 'Bộ', 'Hộp', 'Chiếc'],
    },
};

export const REQUEST_STATUS_META: Record<
    ProcurementRequestStatus | 'NOT_STARTED',
    { label: string; color: string; description: string }
> = {
    NOT_STARTED: {
        label: 'Chưa lập phiếu',
        color: 'default',
        description: 'Khoa chưa tạo phiếu dự trù cho đợt này',
    },
    DRAFT: {
        label: 'Đang soạn (Nháp)',
        color: 'processing',
        description: 'Khoa đang nhập liệu, có thể chỉnh sửa và in ký',
    },
    SUBMITTED: {
        label: 'Đã gửi chờ tiếp nhận',
        color: 'gold',
        description: 'Khoa đã gửi lên hệ thống, tạm khóa chỉnh sửa chờ Phòng phụ trách tiếp nhận',
    },
    RETURNED: {
        label: 'Trả lại sửa',
        color: 'red',
        description: 'Phòng phụ trách trả lại để Khoa điều chỉnh và gửi lại',
    },
    RECEIVED: {
        label: 'Đã tiếp nhận (Khóa)',
        color: 'green',
        description: 'Phòng phụ trách đã tiếp nhận và khóa phiếu, Khoa không thể tự sửa',
    },
    APPROVED: {
        label: 'Đã thẩm định duyệt',
        color: 'purple',
        description: 'Đã chốt số lượng thẩm định và đưa vào bảng tổng hợp toàn viện',
    },
};

export function getDomainMetadata(domain?: string | null): DomainMetadata {
    if (domain && domain in PROCUREMENT_DOMAIN_CONFIG) {
        return PROCUREMENT_DOMAIN_CONFIG[domain as ProcurementDomain];
    }
    return PROCUREMENT_DOMAIN_CONFIG.CNTT;
}

