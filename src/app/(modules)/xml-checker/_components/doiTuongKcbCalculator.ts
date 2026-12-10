import { HosoRecord, getXmlDataList } from '@/lib/xml';
import {
    MA_LOAI_KCB_MAP,
    formatXmlDateDisplay,
} from './bedDaysCalculator';
import { auditNhanThuocTheoHenForRecord } from './bhytRateCalculator';

export type HospitalLevelProfile =
    | 'CO_BAN_50_70'
    | 'CO_BAN_DUOI_50'
    | 'CO_BAN_TINH_TW_CU'
    | 'CO_BAN_HUYEN_CU'
    | 'CHUYEN_SAU_TINH_CU'
    | 'CHUYEN_SAU_TW_CU'
    | 'CAP_BAN_DAU'
    | 'ALL';

export interface HospitalProfileMeta {
    value: HospitalLevelProfile;
    label: string;
    shortLabel: string;
    description: string;
}

export const HOSPITAL_PROFILE_OPTIONS: HospitalProfileMeta[] = [
    {
        value: 'CO_BAN_50_70',
        label: 'Cấp cơ bản đạt 50 – 70 điểm (Mặc định BV)',
        shortLabel: 'Cấp cơ bản 50–70đ',
        description: 'Tự đến ngoại trú dùng 1.13 (0%/50%, trừ PL II); bệnh PL II dùng 1.16 (100%); tự đến nội trú dùng 1.15 (100%).',
    },
    {
        value: 'CO_BAN_DUOI_50',
        label: 'Cấp cơ bản < 50 điểm hoặc tạm xếp cấp cơ bản',
        shortLabel: 'Cấp cơ bản < 50đ',
        description: 'Tự đến ngoại trú dùng 1.12 (100%); nội trú dùng 1.15 (100%); bệnh PL II dùng 1.16 (100%).',
    },
    {
        value: 'CO_BAN_TINH_TW_CU',
        label: 'Cấp cơ bản (trước 01/01/2025 là tuyến tỉnh / TW)',
        shortLabel: 'Cơ bản (Tỉnh/TW cũ)',
        description: 'Tự đến ngoại trú dùng 1.14 (0%/50%, trừ PL II); nội trú dùng 1.15 (100%); bệnh PL II dùng 1.16 (100%).',
    },
    {
        value: 'CO_BAN_HUYEN_CU',
        label: 'Cấp cơ bản (trước 01/01/2025 là tuyến huyện)',
        shortLabel: 'Cơ bản (Huyện cũ)',
        description: 'Cho phép mã 3.3 (100%), nội trú 1.15, bệnh PL II 1.16.',
    },
    {
        value: 'CHUYEN_SAU_TINH_CU',
        label: 'Cấp chuyên sâu (trước 01/01/2025 là tuyến tỉnh)',
        shortLabel: 'Chuyên sâu (Tỉnh cũ)',
        description: 'Tự đến ngoại trú dùng 1.18 (0%/50%, trừ PL I); bệnh PL I dùng 1.17 (100%); DTTS/hộ nghèo ĐBKK nội trú dùng 3.6.',
    },
    {
        value: 'CHUYEN_SAU_TW_CU',
        label: 'Cấp chuyên sâu (trước 01/01/2025 là tuyến TW)',
        shortLabel: 'Chuyên sâu (TW cũ)',
        description: 'Tự đến dùng 3.1 (40% nội trú, 0% ngoại trú); bệnh PL I dùng 1.17 (100%); vùng ĐBKK nội trú dùng 3.6.',
    },
    {
        value: 'CAP_BAN_DAU',
        label: 'Cơ sở KCB Cấp ban đầu',
        shortLabel: 'Cấp ban đầu',
        description: 'Tự đến dùng 1.2 hoặc 1.11 (100%), đúng ĐKKCB dùng 1.1.',
    },
    {
        value: 'ALL',
        label: 'Tất cả cấp KCB (Không kiểm tra riêng theo hạng BV)',
        shortLabel: 'Tất cả cấp KCB',
        description: 'Chỉ kiểm tra logic Ngoại/Nội trú, Giấy chuyển tuyến 1.3/1.5, PL I/II, ĐKKCB 1.1, sơ sinh 1.7 và tỷ lệ hưởng.',
    },
];

export type Pl5KcbScopeType = 'ANY' | 'NGOAI_TRU' | 'NOI_TRU';

export interface Pl5DoiTuongMeta {
    stt: number;
    code: string;
    shortName: string;
    description: string;
    legalBasis: string;
    benefitDesc: string;
    scopeType: Pl5KcbScopeType;
}

export const PL5_DOITUONG_CATALOG: Pl5DoiTuongMeta[] = [
    {
        stt: 1,
        code: '1.1',
        shortName: 'Đúng nơi ĐKKCB ban đầu',
        description: 'Đến KCB đúng cơ sở KCB nơi đăng ký KCB BHYT ban đầu',
        legalBasis: 'Điều 22 Luật BHYT',
        benefitDesc: '100% chi phí KCB theo phạm vi quyền lợi, mức hưởng',
        scopeType: 'ANY',
    },
    {
        stt: 2,
        code: '1.2',
        shortName: 'Tự đến cấp ban đầu (TYT/PKĐK/YHGĐ)',
        description: 'Tự đến KCB tại trạm y tế, cơ sở KCB y học gia đình, trạm y tế quân-dân y, TTYT huyện hình thức phòng khám, cơ sở cấp ban đầu quân đội/công an',
        legalBasis: 'Điểm c khoản 1 Điều 22 Luật BHYT; Điều 3 TT 01/2025/TT-BYT',
        benefitDesc: '100% chi phí KCB theo phạm vi quyền lợi, mức hưởng (không phụ thuộc mức hưởng của thẻ BHYT)',
        scopeType: 'ANY',
    },
    {
        stt: 3,
        code: '1.3',
        shortName: 'Có phiếu chuyển cơ sở KCB',
        description: 'Đến KCB có phiếu chuyển cơ sở KCB (bao gồm phiếu chuyển có giá trị 1 năm)',
        legalBasis: 'Điều 9, Điều 10 TT 01/2025/TT-BYT',
        benefitDesc: '100% chi phí KCB theo phạm vi quyền lợi, mức hưởng',
        scopeType: 'ANY',
    },
    {
        stt: 4,
        code: '1.4',
        shortName: 'Thay đổi nơi lưu trú / cư trú',
        description: 'Trường hợp KCB khi thay đổi nơi lưu trú, nơi cư trú theo quy định tại Điều 4 TT 01/2025/TT-BYT',
        legalBasis: 'Khoản 3 Điều 22 Luật BHYT; Điều 4 TT 01/2025/TT-BYT',
        benefitDesc: '100% chi phí KCB theo phạm vi quyền lợi, mức hưởng',
        scopeType: 'ANY',
    },
    {
        stt: 5,
        code: '1.5',
        shortName: 'Theo phiếu hẹn khám lại',
        description: 'Đến KCB theo phiếu hẹn khám lại theo quy định tại Điều 11 Thông tư số 01/2025/TT-BYT',
        legalBasis: 'Điều 11 TT 01/2025/TT-BYT',
        benefitDesc: '100% chi phí KCB theo phạm vi quyền lợi, mức hưởng',
        scopeType: 'ANY',
    },
    {
        stt: 6,
        code: '1.6',
        shortName: 'Hiến bộ phận cơ thể',
        description: 'Người đã hiến bộ phận cơ thể của mình phải điều trị ngay sau khi hiến bộ phận cơ thể',
        legalBasis: 'Khoản 4 Điều 15 NĐ 146/2018/NĐ-CP (sửa đổi bởi NĐ 02/2025/NĐ-CP)',
        benefitDesc: '100% chi phí KCB theo phạm vi quyền lợi, mức hưởng',
        scopeType: 'ANY',
    },
    {
        stt: 7,
        code: '1.7',
        shortName: 'Trẻ sơ sinh sau sinh',
        description: 'Trẻ sơ sinh phải điều trị ngay sau khi sinh ra',
        legalBasis: 'Khoản 2 Điều 15 NĐ 146/2018/NĐ-CP (sửa đổi bởi NĐ 02/2025/NĐ-CP)',
        benefitDesc: '100% chi phí KCB theo phạm vi quyền lợi, mức hưởng',
        scopeType: 'ANY',
    },
    {
        stt: 8,
        code: '1.11',
        shortName: 'Tự đến cấp ban đầu còn lại',
        description: 'Tự đến KCB tại cơ sở KCB cấp ban đầu còn lại không thuộc mã 1.2 (trừ đúng nơi ĐKKCB ban đầu)',
        legalBasis: 'Điểm c khoản 4 Điều 22 Luật BHYT',
        benefitDesc: '100% chi phí KCB theo phạm vi quyền lợi, mức hưởng',
        scopeType: 'ANY',
    },
    {
        stt: 9,
        code: '1.12',
        shortName: 'Tự đến ngoại trú cơ bản < 50đ',
        description: 'Tự đến KCB ngoại trú tại cơ sở cấp cơ bản < 50 điểm hoặc tạm xếp cấp cơ bản (trừ tuyến tỉnh/TW cũ)',
        legalBasis: 'Điểm a khoản 5 Điều 14 NĐ 146/2018 (sửa đổi NĐ 02/2025, NĐ 74/2025)',
        benefitDesc: '100% chi phí KCB theo phạm vi quyền lợi, mức hưởng',
        scopeType: 'NGOAI_TRU',
    },
    {
        stt: 10,
        code: '1.13',
        shortName: 'Tự đến ngoại trú cơ bản 50–70đ (trừ PL II)',
        description: 'Tự đến KCB ngoại trú tại cơ sở cấp cơ bản đạt 50–70 điểm (trừ các bệnh thuộc Phụ lục II TT 01/2025/TT-BYT)',
        legalBasis: 'Điểm b khoản 5 Điều 14 NĐ 146/2018 (sửa đổi NĐ 02/2025)',
        benefitDesc: '01/01/2025–30/06/2026: 0%; Từ 01/07/2026: 50%',
        scopeType: 'NGOAI_TRU',
    },
    {
        stt: 11,
        code: '1.14',
        shortName: 'Tự đến ngoại trú cơ bản tỉnh/TW cũ (trừ PL II)',
        description: 'Tự đến KCB ngoại trú tại cơ sở cấp cơ bản trước 01/01/2025 là tuyến tỉnh/TW (trừ bệnh Phụ lục II TT 01/2025)',
        legalBasis: 'Điểm c khoản 5 Điều 14 NĐ 146/2018 (sửa đổi NĐ 02/2025)',
        benefitDesc: '01/01/2025–30/06/2026: 0%; Từ 01/07/2026: 50%',
        scopeType: 'NGOAI_TRU',
    },
    {
        stt: 12,
        code: '1.15',
        shortName: 'Tự đến nội trú cơ bản',
        description: 'Tự đến KCB nội trú tại cơ sở KCB cấp cơ bản',
        legalBasis: 'Điểm d khoản 4 Điều 22 Luật BHYT',
        benefitDesc: '100% chi phí KCB theo phạm vi quyền lợi, mức hưởng',
        scopeType: 'NOI_TRU',
    },
    {
        stt: 13,
        code: '1.16',
        shortName: 'Tự đến cơ bản bệnh Phụ lục II TT01',
        description: 'Tự đến KCB tại cơ sở KCB cấp cơ bản đối với các bệnh thuộc Phụ lục II ban hành kèm theo TT 01/2025/TT-BYT',
        legalBasis: 'Điểm a khoản 4 Điều 22 Luật BHYT; Điều 5 TT 01/2025/TT-BYT',
        benefitDesc: '100% chi phí KCB theo phạm vi quyền lợi, mức hưởng',
        scopeType: 'ANY',
    },
    {
        stt: 14,
        code: '1.17',
        shortName: 'Tự đến chuyên sâu bệnh Phụ lục I TT01',
        description: 'Tự đến KCB tại cơ sở KCB cấp chuyên sâu đối với các bệnh thuộc Phụ lục I ban hành kèm theo TT 01/2025/TT-BYT',
        legalBasis: 'Điểm a khoản 4 Điều 22 Luật BHYT; Điều 5 TT 01/2025/TT-BYT',
        benefitDesc: '100% chi phí KCB theo phạm vi quyền lợi, mức hưởng',
        scopeType: 'ANY',
    },
    {
        stt: 15,
        code: '1.18',
        shortName: 'Tự đến ngoại trú chuyên sâu tỉnh cũ (trừ PL I)',
        description: 'Tự đến KCB ngoại trú tại cơ sở cấp chuyên sâu trước 01/01/2025 là tuyến tỉnh (trừ bệnh Phụ lục I TT 01/2025)',
        legalBasis: 'Điểm h khoản 4 Điều 22 Luật BHYT; Điểm d khoản 5 Điều 14 NĐ 146/2018 (sửa đổi NĐ 02/2025)',
        benefitDesc: '01/01/2025–30/06/2026: 0%; Từ 01/07/2026: 50%',
        scopeType: 'NGOAI_TRU',
    },
    {
        stt: 16,
        code: '2',
        shortName: 'Cấp cứu',
        description: 'Người bệnh đến KCB trong tình trạng cấp cứu',
        legalBasis: 'Khoản 5 Điều 22 Luật BHYT',
        benefitDesc: '100% chi phí KCB theo phạm vi quyền lợi, mức hưởng',
        scopeType: 'ANY',
    },
    {
        stt: 17,
        code: '3.1',
        shortName: 'Tự đến chuyên sâu TW cũ (trừ 1.17)',
        description: 'Tự đến KCB tại cơ sở cấp chuyên sâu trước 01/01/2025 là tuyến trung ương (trừ bệnh Phụ lục I mã 1.17)',
        legalBasis: 'Điểm a khoản 3 Điều 22 Luật BHYT',
        benefitDesc: '40% chi phí KCB nội trú; 0% chi phí KCB ngoại trú',
        scopeType: 'ANY',
    },
    {
        stt: 18,
        code: '3.3',
        shortName: 'Tự đến cơ bản/CS tuyến huyện cũ',
        description: 'Tự đến KCB tại cơ sở cấp cơ bản, chuyên sâu mà trước 01/01/2025 là tuyến huyện',
        legalBasis: 'Điểm đ khoản 4 Điều 22 Luật BHYT',
        benefitDesc: '100% chi phí KCB theo phạm vi quyền lợi, mức hưởng',
        scopeType: 'ANY',
    },
    {
        stt: 19,
        code: '3.6',
        shortName: 'DTTS/Hộ nghèo vùng ĐBKK nội trú CS',
        description: 'Người DTTS và hộ nghèo ở vùng KTXH khó khăn/ĐBKK, xã đảo/huyện đảo KCB nội trú tại cơ sở cấp chuyên sâu',
        legalBasis: 'Điểm b khoản 4 Điều 22 Luật BHYT',
        benefitDesc: '100% chi phí KCB theo phạm vi quyền lợi, mức hưởng',
        scopeType: 'NOI_TRU',
    },
    {
        stt: 20,
        code: '7',
        shortName: 'Lĩnh thuốc theo giấy hẹn (bất khả kháng)',
        description: 'Lĩnh thuốc theo giấy hẹn trong trường hợp dịch bệnh hoặc bất khả kháng hoặc do bất kỳ nguyên nhân nào',
        legalBasis: 'Khoản 1 Điều 15 TT 37/2024/TT-BYT',
        benefitDesc: '100% chi phí KCB theo phạm vi quyền lợi, mức hưởng',
        scopeType: 'ANY',
    },
    {
        stt: 21,
        code: '7.1',
        shortName: 'Người bệnh đến CS KCB lĩnh thuốc',
        description: 'Người bệnh đến cơ sở khám bệnh, chữa bệnh lĩnh thuốc',
        legalBasis: 'Khoản 1 Điều 15 TT 37/2024/TT-BYT',
        benefitDesc: '100% chi phí KCB theo phạm vi quyền lợi, mức hưởng',
        scopeType: 'ANY',
    },
    {
        stt: 22,
        code: '7.2',
        shortName: 'Người được ủy quyền lĩnh thuốc',
        description: 'Người bệnh uỷ quyền cho người khác đến cơ sở khám bệnh, chữa bệnh lĩnh thuốc',
        legalBasis: 'Khoản 1 Điều 15 TT 37/2024/TT-BYT',
        benefitDesc: '100% chi phí KCB theo phạm vi quyền lợi, mức hưởng',
        scopeType: 'ANY',
    },
    {
        stt: 23,
        code: '7.3',
        shortName: 'Chuyển thuốc cho CS KCB khác',
        description: 'Cơ sở khám bệnh, chữa bệnh chuyển thuốc cho cơ sở khám bệnh, chữa bệnh khác',
        legalBasis: 'Khoản 1 Điều 15 TT 37/2024/TT-BYT',
        benefitDesc: '100% chi phí KCB theo phạm vi quyền lợi, mức hưởng',
        scopeType: 'ANY',
    },
    {
        stt: 24,
        code: '7.4',
        shortName: 'CS KCB chuyển thuốc đến NB',
        description: 'Cơ sở khám bệnh, chữa bệnh chuyển thuốc đến cho người bệnh',
        legalBasis: 'Khoản 1 Điều 15 TT 37/2024/TT-BYT',
        benefitDesc: '100% chi phí KCB theo phạm vi quyền lợi, mức hưởng',
        scopeType: 'ANY',
    },
    {
        stt: 25,
        code: '8',
        shortName: 'Thu hồi đề nghị thanh toán',
        description: 'Thu hồi đề nghị thanh toán',
        legalBasis: 'Phụ lục 5 QĐ-BYT 2025',
        benefitDesc: 'Theo hồ sơ thu hồi',
        scopeType: 'ANY',
    },
    {
        stt: 26,
        code: '9',
        shortName: 'Người bệnh không KCB BHYT',
        description: 'Người bệnh không KCB BHYT',
        legalBasis: 'Phụ lục 5 QĐ-BYT 2025',
        benefitDesc: '0%',
        scopeType: 'ANY',
    },
];

export const PL5_DOITUONG_MAP: Record<string, Pl5DoiTuongMeta> = Object.fromEntries(
    PL5_DOITUONG_CATALOG.map(item => [item.code, item])
);

const HOSPITAL_ALLOWED_CODES: Record<Exclude<HospitalLevelProfile, 'ALL'>, Set<string>> = {
    CO_BAN_50_70: new Set(['1.1', '1.3', '1.4', '1.5', '1.6', '1.7', '1.13', '1.15', '1.16', '2', '7', '7.1', '7.2', '7.3', '7.4', '8', '9']),
    CO_BAN_DUOI_50: new Set(['1.1', '1.3', '1.4', '1.5', '1.6', '1.7', '1.12', '1.15', '1.16', '2', '7', '7.1', '7.2', '7.3', '7.4', '8', '9']),
    CO_BAN_TINH_TW_CU: new Set(['1.1', '1.3', '1.4', '1.5', '1.6', '1.7', '1.14', '1.15', '1.16', '2', '7', '7.1', '7.2', '7.3', '7.4', '8', '9']),
    CO_BAN_HUYEN_CU: new Set(['1.1', '1.3', '1.4', '1.5', '1.6', '1.7', '1.13', '1.15', '1.16', '2', '3.3', '7', '7.1', '7.2', '7.3', '7.4', '8', '9']),
    CHUYEN_SAU_TINH_CU: new Set(['1.1', '1.3', '1.4', '1.5', '1.6', '1.7', '1.17', '1.18', '2', '3.6', '7', '7.1', '7.2', '7.3', '7.4', '8', '9']),
    CHUYEN_SAU_TW_CU: new Set(['1.1', '1.3', '1.4', '1.5', '1.6', '1.7', '1.17', '2', '3.1', '3.6', '7', '7.1', '7.2', '7.3', '7.4', '8', '9']),
    CAP_BAN_DAU: new Set(['1.1', '1.2', '1.3', '1.4', '1.5', '1.6', '1.7', '1.11', '2', '7', '7.1', '7.2', '7.3', '7.4', '8', '9']),
};

export type DoiTuongKcbErrorType =
    | 'MISSING_OR_INVALID_CODE'
    | 'WRONG_HOSPITAL_LEVEL'
    | 'MISSING_GIAY_CHUYEN_TUYEN_13'
    | 'MISSING_GIAY_HEN_15'
    | 'INPATIENT_WITH_OUTPATIENT_CODE'
    | 'OUTPATIENT_WITH_INPATIENT_CODE'
    | 'HAS_PL2_MUST_USE_116'
    | '116_NOT_IN_PL2'
    | '116_INPATIENT_PRIORITY_115'
    | 'HAS_PL1_MUST_USE_117'
    | '117_NOT_IN_PL1'
    | '11_MISMATCH_DKBD'
    | 'SHOULD_BE_11_PRIORITY'
    | '17_NOT_NEWBORN'
    | '07_DRUG_ONLY_MISMATCH'
    | 'WRONG_BENEFIT_RATE';

export interface DoiTuongKcbErrorMeta {
    type: DoiTuongKcbErrorType;
    shortLabel: string;
    label: string;
    tagColor: string;
    ruleRef: string;
}

export const DOITUONG_KCB_ERROR_META: Record<DoiTuongKcbErrorType, DoiTuongKcbErrorMeta> = {
    MISSING_OR_INVALID_CODE: {
        type: 'MISSING_OR_INVALID_CODE',
        shortLabel: 'Trống / Mã lạ ngoài PL5',
        label: 'MA_DOITUONG_KCB trống hoặc không nằm trong 26 mã Phụ lục 5',
        tagColor: 'red',
        ruleRef: 'Phụ lục 5 QĐ-BYT 2025',
    },
    WRONG_HOSPITAL_LEVEL: {
        type: 'WRONG_HOSPITAL_LEVEL',
        shortLabel: 'Sai cấp / hạng BV',
        label: 'Mã đối tượng không thuộc Cấp / Phân hạng hiện tại của Bệnh viện',
        tagColor: 'volcano',
        ruleRef: 'Phụ lục 5 QĐ-BYT 2025 (Cấp KCB)',
    },
    MISSING_GIAY_CHUYEN_TUYEN_13: {
        type: 'MISSING_GIAY_CHUYEN_TUYEN_13',
        shortLabel: '1.3 Thiếu giấy chuyển tuyến',
        label: 'Đối tượng 1.3 nhưng XML1 trống GIAY_CHUYEN_TUYEN (thiếu số giấy chuyển tuyến)',
        tagColor: 'magenta',
        ruleRef: 'STT 3 PL5 (Điều 9, 10 TT 01/2025)',
    },
    MISSING_GIAY_HEN_15: {
        type: 'MISSING_GIAY_HEN_15',
        shortLabel: '1.5 Thiếu giấy hẹn',
        label: 'Đối tượng 1.5 nhưng XML1 trống GIAY_CHUYEN_TUYEN (thiếu số giấy hẹn khám lại)',
        tagColor: 'magenta',
        ruleRef: 'STT 5 PL5 (Điều 11 TT 01/2025)',
    },
    INPATIENT_WITH_OUTPATIENT_CODE: {
        type: 'INPATIENT_WITH_OUTPATIENT_CODE',
        shortLabel: 'Nội trú dùng mã ngoại trú',
        label: 'Hồ sơ Nội trú (03, 04, 09) nhưng gắn mã chỉ dành cho Ngoại trú (1.12, 1.13, 1.14, 1.18)',
        tagColor: 'red',
        ruleRef: 'STT 9, 10, 11, 15 PL5',
    },
    OUTPATIENT_WITH_INPATIENT_CODE: {
        type: 'OUTPATIENT_WITH_INPATIENT_CODE',
        shortLabel: 'Ngoại trú dùng mã nội trú',
        label: 'Hồ sơ Ngoại trú (01, 02, 05, 08) nhưng gắn mã chỉ dành cho Nội trú (1.15, 3.6)',
        tagColor: 'orange',
        ruleRef: 'STT 12, 19 PL5',
    },
    HAS_PL2_MUST_USE_116: {
        type: 'HAS_PL2_MUST_USE_116',
        shortLabel: '1.13/1.14 có bệnh PL II → 1.16',
        label: 'Mã 1.13/1.14 (trừ PL II) nhưng bệnh thuộc Phụ lục II TT 01/2025 — phải dùng 1.16 (100%)',
        tagColor: 'gold',
        ruleRef: 'STT 10, 11, 13 PL5 & PL II TT 01/2025',
    },
    '116_NOT_IN_PL2': {
        type: '116_NOT_IN_PL2',
        shortLabel: '1.16 không thuộc PL II',
        label: 'Mã 1.16 nhưng bệnh trên XML1 KHÔNG thuộc Phụ lục II TT 01/2025',
        tagColor: 'red',
        ruleRef: 'STT 13 PL5 (Điều 5 TT 01/2025)',
    },
    '116_INPATIENT_PRIORITY_115': {
        type: '116_INPATIENT_PRIORITY_115',
        shortLabel: 'Nội trú 1.16 → ưu tiên 1.15',
        label: 'Nội trú cơ bản có bệnh PL II: STT 12 (1.15) đứng trước STT 13 (1.16) theo thứ tự ưu tiên PL5',
        tagColor: 'blue',
        ruleRef: 'Ghi chú ưu tiên Trang 4 PL5 (STT 12 > 13)',
    },
    HAS_PL1_MUST_USE_117: {
        type: 'HAS_PL1_MUST_USE_117',
        shortLabel: '1.18/3.1 có bệnh PL I → 1.17',
        label: 'Mã 1.18/3.1 (trừ PL I) nhưng bệnh thuộc Phụ lục I TT 01/2025 — phải dùng 1.17 (100%)',
        tagColor: 'gold',
        ruleRef: 'STT 14, 15, 17 PL5 & PL I TT 01/2025',
    },
    '117_NOT_IN_PL1': {
        type: '117_NOT_IN_PL1',
        shortLabel: '1.17 không thuộc PL I',
        label: 'Mã 1.17 nhưng bệnh trên XML1 KHÔNG thuộc Phụ lục I TT 01/2025',
        tagColor: 'red',
        ruleRef: 'STT 14 PL5 (Điều 5 TT 01/2025)',
    },
    '11_MISMATCH_DKBD': {
        type: '11_MISMATCH_DKBD',
        shortLabel: '1.1 sai nơi ĐKKCB',
        label: 'Mã 1.1 nhưng MA_DKBD trên XML1 khác với MA_CSKCB của bệnh viện',
        tagColor: 'red',
        ruleRef: 'STT 1 PL5 (Đúng nơi ĐKKCB BHYT ban đầu)',
    },
    SHOULD_BE_11_PRIORITY: {
        type: 'SHOULD_BE_11_PRIORITY',
        shortLabel: 'Đúng ĐKKCB → ưu tiên 1.1',
        label: 'MA_DKBD == MA_CSKCB (đúng tuyến ban đầu) nhưng gắn mã tự đến — vi phạm ưu tiên từ trên xuống',
        tagColor: 'orange',
        ruleRef: 'STT 1 & Ghi chú ưu tiên Trang 4 PL5',
    },
    '17_NOT_NEWBORN': {
        type: '17_NOT_NEWBORN',
        shortLabel: '1.7 quá tuổi sơ sinh',
        label: 'Mã 1.7 (Trẻ sơ sinh) nhưng tuổi tại thời điểm vào viện > 28 ngày',
        tagColor: 'purple',
        ruleRef: 'STT 7 PL5 (Khoản 2 Điều 15 NĐ 146/2018)',
    },
    '07_DRUG_ONLY_MISMATCH': {
        type: '07_DRUG_ONLY_MISMATCH',
        shortLabel: '7.x sai loại KCB / có DVKT',
        label: 'Mã 7 / 7.1–7.4 nhưng MA_LOAI_KCB khác 07 hoặc phát sinh chi phí ngoài thuốc',
        tagColor: 'cyan',
        ruleRef: 'STT 20–24 PL5 (Khoản 1 Điều 15 TT 37/2024)',
    },
    WRONG_BENEFIT_RATE: {
        type: 'WRONG_BENEFIT_RATE',
        shortLabel: 'Sai tỷ lệ hưởng BHYT',
        label: 'Tỷ lệ thanh toán / số tiền BHTT trên XML không khớp mức hưởng quy định của mã đối tượng',
        tagColor: 'volcano',
        ruleRef: 'Cột MUC_HUONG PL5 (Mốc 01/07/2026)',
    },
};

export interface DoiTuongKcbAuditOptions {
    hospitalProfile: HospitalLevelProfile;
    allowCode33ForBasic: boolean;
    checkHospitalLevel: boolean;
    checkGiayChuyenTuyen13: boolean;
    checkGiayHen15: boolean;
    checkInOutpatientScope: boolean;
    checkPl2Diseases: boolean;
    checkPl1Diseases: boolean;
    includeMaBenhKtForPl2: boolean;
    includeMaBenhYhctForPl2: boolean;
    warn116Priority115ForInpatient: boolean;
    checkDkbd11: boolean;
    checkNewborn17: boolean;
    newbornMaxDays: number;
    checkDrugDelivery07: boolean;
    checkBenefitRate: boolean;
}

export const DEFAULT_DOITUONG_KCB_AUDIT_OPTIONS: DoiTuongKcbAuditOptions = {
    hospitalProfile: 'CO_BAN_50_70',
    allowCode33ForBasic: false,
    checkHospitalLevel: true,
    checkGiayChuyenTuyen13: true,
    checkGiayHen15: true,
    checkInOutpatientScope: true,
    checkPl2Diseases: true,
    checkPl1Diseases: true,
    includeMaBenhKtForPl2: false,
    includeMaBenhYhctForPl2: false,
    warn116Priority115ForInpatient: false,
    checkDkbd11: true,
    checkNewborn17: true,
    newbornMaxDays: 28,
    checkDrugDelivery07: true,
    checkBenefitRate: true,
};

export const DOITUONG_AUDIT_OPTIONS_STORAGE_KEY = 'xml_checker_doituong_kcb_pl5_options_v1';

export function loadDoiTuongAuditOptionsFromStorage(): DoiTuongKcbAuditOptions {
    if (typeof window === 'undefined') {
        return { ...DEFAULT_DOITUONG_KCB_AUDIT_OPTIONS };
    }
    try {
        const raw = window.localStorage.getItem(DOITUONG_AUDIT_OPTIONS_STORAGE_KEY);
        if (!raw) return { ...DEFAULT_DOITUONG_KCB_AUDIT_OPTIONS };
        const parsed = JSON.parse(raw);
        if (!parsed || typeof parsed !== 'object') {
            return { ...DEFAULT_DOITUONG_KCB_AUDIT_OPTIONS };
        }
        return {
            ...DEFAULT_DOITUONG_KCB_AUDIT_OPTIONS,
            ...parsed,
            newbornMaxDays: Number(parsed.newbornMaxDays) > 0 ? Number(parsed.newbornMaxDays) : 28,
        };
    } catch {
        return { ...DEFAULT_DOITUONG_KCB_AUDIT_OPTIONS };
    }
}

export function saveDoiTuongAuditOptionsToStorage(options: DoiTuongKcbAuditOptions): void {
    if (typeof window === 'undefined') return;
    try {
        window.localStorage.setItem(DOITUONG_AUDIT_OPTIONS_STORAGE_KEY, JSON.stringify(options));
    } catch {
        // Ignore storage errors
    }
}

export type IcdCatalogSource = Record<string, string> | Set<string> | undefined | null;

export interface MatchedCatalogDisease {
    code: string;
    name: string;
    source: 'MA_BENH_CHINH' | 'MA_BENH_KT' | 'MA_BENH_YHCT';
}

export interface DoiTuongKcbViolationDetail {
    type: DoiTuongKcbErrorType;
    shortLabel: string;
    suggestedCode: string;
    message: string;
    ruleRef: string;
}

export interface DoiTuongKcbRecordAudit {
    maLk: string;
    maBn: string;
    hoTen: string;
    ngaySinh: string;
    maKhoa: string;
    tenKhoa: string;
    maCskcb: string;
    maDkbd: string;
    maLoaiKcb: string;
    tenLoaiKcb: string;
    maDoiTuongKcb: string;
    tenDoiTuongKcb: string;
    giayChuyenTuyen: string;
    maNoiDi: string;
    ngayVaoStr: string;
    ngayRaStr: string;
    ngayVaoDisplay: string;
    ngayRaDisplay: string;
    maBenhChinh: string;
    maBenhKtList: string[];
    maBenhYhctList: string[];
    matchedPl2Diseases: MatchedCatalogDisease[];
    matchedPl1Diseases: MatchedCatalogDisease[];
    totalBhtt: number;
    isError: boolean;
    errorTypes: DoiTuongKcbErrorType[];
    primaryErrorType: DoiTuongKcbErrorType | null;
    suggestedCode: string;
    violations: DoiTuongKcbViolationDetail[];
    summaryReason: string;
    rawRecord: HosoRecord;
}

export interface DoiTuongKcbCodeSummary {
    code: string;
    name: string;
    totalRecords: number;
    errorRecords: number;
    totalBhtt: number;
}

export interface DoiTuongKcbDepartmentSummary {
    maKhoa: string;
    tenKhoa: string;
    totalRecords: number;
    errorRecords: number;
    missingPaperCount: number;
    scopeMismatchCount: number;
    pl2MismatchCount: number;
    rateOrOtherCount: number;
}

const OUTPATIENT_KCB_SET = new Set(['01', '02', '05', '08']);
const INPATIENT_KCB_SET = new Set(['03', '04', '09']);
const SELF_COMING_CODES = new Set(['1.2', '1.11', '1.12', '1.13', '1.14', '1.15', '1.16', '1.17', '1.18', '3.1', '3.3', '3.6']);
const DRUG_DELIVERY_CODES = new Set(['7', '7.1', '7.2', '7.3', '7.4']);

function extractXmlFieldStr(summary: Record<string, unknown> | null | undefined, ...keys: string[]): string {
    if (!summary || typeof summary !== 'object') return '';
    for (const k of keys) {
        let raw = summary[k];
        if (raw === undefined) {
            const actualKey = Object.keys(summary).find(objKey => objKey.toLowerCase() === k.toLowerCase());
            if (actualKey) raw = summary[actualKey];
        }
        if (raw === null || raw === undefined) continue;
        if (typeof raw === 'object') {
            const wrapped = raw as Record<string, unknown>;
            if (wrapped.__cdata !== undefined) {
                const s = String(wrapped.__cdata).trim();
                if (s) return s;
            }
            if (wrapped['#text'] !== undefined) {
                const s = String(wrapped['#text']).trim();
                if (s) return s;
            }
            continue;
        }
        const s = String(raw).trim();
        if (s !== '') return s;
    }
    return '';
}

function normalizeMaLoaiKcb(raw?: string | null): string {
    const clean = String(raw || '').trim();
    if (!clean) return '';
    if (clean.length === 1 && /^\d$/.test(clean)) return `0${clean}`;
    return clean;
}

export function normalizeIcdForCatalog(code?: string | null): string {
    if (!code) return '';
    return String(code).trim().toUpperCase().replace(/[*†]/g, '').trim();
}

export function buildNormalizedIcdCatalogMap(source: IcdCatalogSource): Map<string, string> {
    const map = new Map<string, string>();
    if (!source) return map;
    if (source instanceof Set) {
        source.forEach(c => {
            const norm = normalizeIcdForCatalog(c);
            if (norm && !map.has(norm)) map.set(norm, norm);
        });
        return map;
    }
    for (const [k, v] of Object.entries(source)) {
        const norm = normalizeIcdForCatalog(k);
        if (norm && !map.has(norm)) map.set(norm, v || norm);
    }
    return map;
}

function splitIcdCodes(raw?: string | null): string[] {
    if (!raw) return [];
    return String(raw)
        .split(/[;,]+/)
        .map(s => s.trim().toUpperCase())
        .filter(Boolean);
}

function findMatchedDiseases(
    catalogMap: Map<string, string>,
    maBenhChinh: string,
    maBenhKtList: string[],
    maBenhYhctList: string[],
    includeKt: boolean,
    includeYhct: boolean
): MatchedCatalogDisease[] {
    if (catalogMap.size === 0) return [];
    const matched: MatchedCatalogDisease[] = [];
    const seen = new Set<string>();

    const checkList = (codes: string[], source: MatchedCatalogDisease['source']) => {
        for (const raw of codes) {
            const norm = normalizeIcdForCatalog(raw);
            if (!norm) continue;
            const name = catalogMap.get(norm);
            if (name !== undefined && !seen.has(`${source}:${norm}`)) {
                seen.add(`${source}:${norm}`);
                matched.push({ code: raw, name, source });
            }
        }
    };

    if (maBenhChinh) checkList([maBenhChinh], 'MA_BENH_CHINH');
    if (includeKt && maBenhKtList.length > 0) checkList(maBenhKtList, 'MA_BENH_KT');
    if (includeYhct && maBenhYhctList.length > 0) checkList(maBenhYhctList, 'MA_BENH_YHCT');
    return matched;
}

function parseBirthOrVisitDateToUtcDay(raw?: string | null): number | null {
    if (!raw) return null;
    const clean = String(raw).trim();
    const digits = clean.match(/^(\d{4})(\d{2})(\d{2})/);
    if (digits) {
        const y = Number(digits[1]);
        const m = Number(digits[2]) - 1;
        const d = Number(digits[3]);
        return Date.UTC(y, m, d);
    }
    const vn = clean.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})/);
    if (vn) {
        const d = Number(vn[1]);
        const m = Number(vn[2]) - 1;
        const y = Number(vn[3]);
        return Date.UTC(y, m, d);
    }
    return null;
}

function getDefaultSuggestForOutpatientHospital(profile: HospitalLevelProfile, hasPl2: boolean, hasPl1: boolean): string {
    if (profile === 'CO_BAN_50_70') return hasPl2 ? '1.16' : '1.13';
    if (profile === 'CO_BAN_DUOI_50') return hasPl2 ? '1.16' : '1.12';
    if (profile === 'CO_BAN_TINH_TW_CU') return hasPl2 ? '1.16' : '1.14';
    if (profile === 'CO_BAN_HUYEN_CU') return hasPl2 ? '1.16' : '3.3';
    if (profile === 'CHUYEN_SAU_TINH_CU') return hasPl1 ? '1.17' : '1.18';
    if (profile === 'CHUYEN_SAU_TW_CU') return hasPl1 ? '1.17' : '3.1';
    if (profile === 'CAP_BAN_DAU') return '1.11 / 1.2';
    return hasPl2 ? '1.16' : '1.13';
}

function getDefaultSuggestForInpatientHospital(profile: HospitalLevelProfile, hasPl1: boolean): string {
    if (profile === 'CO_BAN_50_70' || profile === 'CO_BAN_DUOI_50' || profile === 'CO_BAN_TINH_TW_CU') return '1.15';
    if (profile === 'CO_BAN_HUYEN_CU') return '1.15 / 3.3';
    if (profile === 'CHUYEN_SAU_TINH_CU') return hasPl1 ? '1.17' : '3.6';
    if (profile === 'CHUYEN_SAU_TW_CU') return hasPl1 ? '1.17' : '3.1';
    if (profile === 'CAP_BAN_DAU') return '1.11 / 1.2';
    return '1.15';
}

function isEmptyPaperValue(raw: string): boolean {
    const clean = raw.trim();
    if (!clean) return true;
    const lower = clean.toLowerCase();
    return clean === '-' || lower === 'null' || lower === 'undefined' || lower === 'none';
}

function checkRateComplianceForCode(
    record: HosoRecord,
    summary: Record<string, unknown>,
    maDoiTuong: string,
    maLoaiKcb: string,
    ngayVao8: string
): { violated: boolean; message: string } {
    const isReducedOutpatient = maDoiTuong === '1.13' || maDoiTuong === '1.14' || maDoiTuong === '1.18';
    const isCode31 = maDoiTuong === '3.1';
    const isCode9 = maDoiTuong === '9';
    if (!isReducedOutpatient && !isCode31 && !isCode9) {
        return { violated: false, message: '' };
    }

    const totalBhtt = Number(summary?.T_BHTT) || 0;
    const xml2Group = record.groups?.find(g => g.type === 'XML2');
    const xml3Group = record.groups?.find(g => g.type === 'XML3');
    const xml2Items = getXmlDataList(xml2Group);
    const xml3Items = getXmlDataList(xml3Group);

    let expectedRate: number | null = null;
    let policyLabel = '';

    if (isCode9) {
        expectedRate = 0;
        policyLabel = 'Đối tượng 9 (không KCB BHYT) mức hưởng 0%';
    } else if (isReducedOutpatient) {
        if (ngayVao8 >= '20250101' && ngayVao8 <= '20260630') {
            expectedRate = 0;
            policyLabel = `Đối tượng ${maDoiTuong} giai đoạn 01/01/2025–30/06/2026 mức hưởng 0%`;
        } else if (ngayVao8 >= '20260701') {
            expectedRate = 50;
            policyLabel = `Đối tượng ${maDoiTuong} từ 01/07/2026 mức hưởng 50%`;
        }
    } else if (isCode31) {
        if (INPATIENT_KCB_SET.has(maLoaiKcb)) {
            expectedRate = 40;
            policyLabel = 'Đối tượng 3.1 nội trú mức hưởng 40%';
        } else if (OUTPATIENT_KCB_SET.has(maLoaiKcb)) {
            expectedRate = 0;
            policyLabel = 'Đối tượng 3.1 ngoại trú mức hưởng 0%';
        }
    }

    if (expectedRate === null) return { violated: false, message: '' };

    if (expectedRate === 0) {
        const nonZeroLines: string[] = [];
        const scanItems = (items: any[], src: string) => {
            if (!Array.isArray(items)) return;
            for (const item of items) {
                const rate = Number(item.TYLE_TT_BH);
                const lineBhtt = Number(item.T_BHTT) || 0;
                if ((!isNaN(rate) && rate > 0) || lineBhtt > 0) {
                    const name = String(item.TEN_THUOC || item.TEN_DICH_VU || item.TEN_VAT_TU || item.MA_DICH_VU || item.MA_THUOC || '').trim();
                    nonZeroLines.push(`${src}: ${name || 'dòng'} (${isNaN(rate) ? `T_BHTT=${lineBhtt}` : `${rate}%`})`);
                    if (nonZeroLines.length >= 3) break;
                }
            }
        };
        scanItems(xml2Items, 'XML2');
        if (nonZeroLines.length < 3) scanItems(xml3Items, 'XML3');

        if (totalBhtt > 0 || nonZeroLines.length > 0) {
            return {
                violated: true,
                message: `${policyLabel}, nhưng hồ sơ có T_BHTT = ${totalBhtt.toLocaleString('vi-VN')}đ${nonZeroLines.length > 0 ? ` (${nonZeroLines.join('; ')})` : ''}.`,
            };
        }
        return { violated: false, message: '' };
    }

    // Mức 50% (từ 01/07/2026) hoặc 40% (3.1 nội trú): phát hiện dòng TYLE_TT_BH > 0 nhưng khác mức chuẩn
    const badLines: string[] = [];
    const scanRate = (items: any[], src: string) => {
        if (!Array.isArray(items)) return;
        for (const item of items) {
            if (item.TYLE_TT_BH === undefined || item.TYLE_TT_BH === null || String(item.TYLE_TT_BH).trim() === '') continue;
            const rate = Number(item.TYLE_TT_BH);
            if (!isNaN(rate) && rate > 0 && rate !== expectedRate) {
                const name = String(item.TEN_THUOC || item.TEN_DICH_VU || item.TEN_VAT_TU || '').trim();
                badLines.push(`${src}: ${name || 'dòng'} đang kê ${rate}%`);
                if (badLines.length >= 3) break;
            }
        }
    };
    scanRate(xml2Items, 'XML2');
    if (badLines.length < 3) scanRate(xml3Items, 'XML3');

    if (badLines.length > 0) {
        return {
            violated: true,
            message: `${policyLabel}, nhưng phát hiện dòng kê sai TYLE_TT_BH: ${badLines.join('; ')}.`,
        };
    }
    return { violated: false, message: '' };
}

export function auditDoiTuongKcbForRecord(
    record: HosoRecord,
    pl2Source?: IcdCatalogSource,
    pl1Source?: IcdCatalogSource,
    options: DoiTuongKcbAuditOptions = DEFAULT_DOITUONG_KCB_AUDIT_OPTIONS,
    departments: Record<string, string> = {},
    preNormalizedPl2?: Map<string, string>,
    preNormalizedPl1?: Map<string, string>
): DoiTuongKcbRecordAudit {
    const summary: Record<string, unknown> = (record.summary as Record<string, unknown>) || {};
    const pl2Map = preNormalizedPl2 || buildNormalizedIcdCatalogMap(pl2Source);
    const pl1Map = preNormalizedPl1 || buildNormalizedIcdCatalogMap(pl1Source);
    const hasPl2Catalog = pl2Map.size > 0;
    const hasPl1Catalog = pl1Map.size > 0;

    const maLk = String(record.id || extractXmlFieldStr(summary, 'MA_LK') || '').trim();
    const maBn = extractXmlFieldStr(summary, 'MA_BN');
    const hoTen = extractXmlFieldStr(summary, 'HO_TEN');
    const ngaySinh = extractXmlFieldStr(summary, 'NGAY_SINH');
    const maKhoa = extractXmlFieldStr(summary, 'MA_KHOA');
    const tenKhoa = departments[maKhoa] || maKhoa || '';
    const maCskcb = extractXmlFieldStr(summary, 'MA_CSKCB').toUpperCase();
    const maDkbdRaw = extractXmlFieldStr(summary, 'MA_DKBD').toUpperCase();
    const dkbdList = maDkbdRaw.split(/[;,]+/).map(s => s.trim()).filter(Boolean);
    const maLoaiKcb = normalizeMaLoaiKcb(extractXmlFieldStr(summary, 'MA_LOAI_KCB'));
    const tenLoaiKcb = MA_LOAI_KCB_MAP[maLoaiKcb] || '';
    const maDoiTuongKcb = extractXmlFieldStr(summary, 'MA_DOITUONG_KCB', 'MA_DOI_TUONG_KCB', 'MA_DOITUONG');
    const meta = PL5_DOITUONG_MAP[maDoiTuongKcb];
    const tenDoiTuongKcb = meta?.shortName || '';
    const giayChuyenTuyen = extractXmlFieldStr(summary, 'GIAY_CHUYEN_TUYEN');
    const maNoiDi = extractXmlFieldStr(summary, 'MA_NOI_DI');
    const ngayVaoStr = extractXmlFieldStr(summary, 'NGAY_VAO');
    const ngayRaStr = extractXmlFieldStr(summary, 'NGAY_RA');
    const ngayVaoDisplay = formatXmlDateDisplay(ngayVaoStr) || ngayVaoStr;
    const ngayRaDisplay = formatXmlDateDisplay(ngayRaStr) || ngayRaStr;
    const maBenhChinh = extractXmlFieldStr(summary, 'MA_BENH_CHINH').toUpperCase();
    const maBenhKtList = splitIcdCodes(extractXmlFieldStr(summary, 'MA_BENH_KT'));
    const maBenhYhctList = splitIcdCodes(extractXmlFieldStr(summary, 'MA_BENH_YHCT'));
    const totalBhtt = Number(summary?.T_BHTT) || 0;

    const matchedPl2Diseases = findMatchedDiseases(
        pl2Map,
        maBenhChinh,
        maBenhKtList,
        maBenhYhctList,
        options.includeMaBenhKtForPl2,
        options.includeMaBenhYhctForPl2
    );
    const matchedPl1Diseases = findMatchedDiseases(
        pl1Map,
        maBenhChinh,
        maBenhKtList,
        maBenhYhctList,
        options.includeMaBenhKtForPl2,
        options.includeMaBenhYhctForPl2
    );
    const hasPl2 = matchedPl2Diseases.length > 0;
    const hasPl1 = matchedPl1Diseases.length > 0;

    const violations: DoiTuongKcbViolationDetail[] = [];
    const pushViolation = (type: DoiTuongKcbErrorType, suggestedCode: string, message: string) => {
        const errMeta = DOITUONG_KCB_ERROR_META[type];
        violations.push({
            type,
            shortLabel: errMeta.shortLabel,
            suggestedCode,
            message,
            ruleRef: errMeta.ruleRef,
        });
    };

    const isOutpatient = OUTPATIENT_KCB_SET.has(maLoaiKcb);
    const isInpatient = INPATIENT_KCB_SET.has(maLoaiKcb);
    const isDkbdMatchingHospital = Boolean(maCskcb && dkbdList.length > 0 && dkbdList.includes(maCskcb));

    // 1. Mã trống hoặc không thuộc 26 mã Phụ lục 5
    if (!maDoiTuongKcb || !meta) {
        const fallbackSuggest = isDkbdMatchingHospital
            ? '1.1'
            : isInpatient
              ? getDefaultSuggestForInpatientHospital(options.hospitalProfile, hasPl1)
              : getDefaultSuggestForOutpatientHospital(options.hospitalProfile, hasPl2, hasPl1);
        pushViolation(
            'MISSING_OR_INVALID_CODE',
            fallbackSuggest,
            !maDoiTuongKcb
                ? 'Hồ sơ XML1 đang để trống MA_DOITUONG_KCB.'
                : `Mã đối tượng KCB "${maDoiTuongKcb}" không nằm trong danh mục 26 mã Phụ lục 5.`
        );
    } else {
        // 2. Kiểm tra phù hợp Cấp / Phân hạng Bệnh viện
        if (options.checkHospitalLevel && options.hospitalProfile !== 'ALL') {
            const allowedSet = HOSPITAL_ALLOWED_CODES[options.hospitalProfile];
            const isAllowed33 = maDoiTuongKcb === '3.3' && options.allowCode33ForBasic;
            if (!allowedSet.has(maDoiTuongKcb) && !isAllowed33) {
                const profileMeta = HOSPITAL_PROFILE_OPTIONS.find(p => p.value === options.hospitalProfile);
                const fallbackSuggest = isDkbdMatchingHospital
                    ? '1.1'
                    : isInpatient
                      ? getDefaultSuggestForInpatientHospital(options.hospitalProfile, hasPl1)
                      : getDefaultSuggestForOutpatientHospital(options.hospitalProfile, hasPl2, hasPl1);
                pushViolation(
                    'WRONG_HOSPITAL_LEVEL',
                    fallbackSuggest,
                    `Mã đối tượng ${maDoiTuongKcb} (${meta.shortName}) không phù hợp với cấu hình bệnh viện (${profileMeta?.shortLabel || options.hospitalProfile}).`
                );
            }
        }

        // 3. Kiểm tra 1.3 & 1.5 bắt buộc có XML1.GIAY_CHUYEN_TUYEN
        if (options.checkGiayChuyenTuyen13 && maDoiTuongKcb === '1.3' && isEmptyPaperValue(giayChuyenTuyen)) {
            const fallbackSuggest = isDkbdMatchingHospital
                ? '1.1'
                : isInpatient
                  ? getDefaultSuggestForInpatientHospital(options.hospitalProfile, hasPl1)
                  : getDefaultSuggestForOutpatientHospital(options.hospitalProfile, hasPl2, hasPl1);
            pushViolation(
                'MISSING_GIAY_CHUYEN_TUYEN_13',
                fallbackSuggest,
                'Đối tượng 1.3 (có phiếu chuyển cơ sở KCB) nhưng XML1 đang trống GIAY_CHUYEN_TUYEN — thiếu số giấy chuyển tuyến hoặc gắn sai mã đối tượng.'
            );
        }
        if (options.checkGiayHen15 && maDoiTuongKcb === '1.5' && isEmptyPaperValue(giayChuyenTuyen)) {
            const fallbackSuggest = isDkbdMatchingHospital
                ? '1.1'
                : isInpatient
                  ? getDefaultSuggestForInpatientHospital(options.hospitalProfile, hasPl1)
                  : getDefaultSuggestForOutpatientHospital(options.hospitalProfile, hasPl2, hasPl1);
            pushViolation(
                'MISSING_GIAY_HEN_15',
                fallbackSuggest,
                'Đối tượng 1.5 (theo phiếu hẹn khám lại) nhưng XML1 đang trống GIAY_CHUYEN_TUYEN — thiếu số giấy hẹn khám lại hoặc gắn sai mã đối tượng.'
            );
        }

        // 4. Kiểm tra Ngoại trú vs Nội trú theo MA_LOAI_KCB
        if (options.checkInOutpatientScope) {
            if (meta.scopeType === 'NGOAI_TRU' && isInpatient) {
                const suggest = getDefaultSuggestForInpatientHospital(options.hospitalProfile, hasPl1);
                pushViolation(
                    'INPATIENT_WITH_OUTPATIENT_CODE',
                    suggest,
                    `Mã đối tượng ${maDoiTuongKcb} (${meta.shortName}) chỉ áp dụng cho Ngoại trú, nhưng hồ sơ có MA_LOAI_KCB = ${maLoaiKcb} (${tenLoaiKcb || 'Nội trú'}). Cần chuyển sang ${suggest}.`
                );
            } else if (meta.scopeType === 'NOI_TRU' && isOutpatient) {
                const suggest = getDefaultSuggestForOutpatientHospital(options.hospitalProfile, hasPl2, hasPl1);
                pushViolation(
                    'OUTPATIENT_WITH_INPATIENT_CODE',
                    suggest,
                    `Mã đối tượng ${maDoiTuongKcb} (${meta.shortName}) chỉ áp dụng cho Nội trú, nhưng hồ sơ có MA_LOAI_KCB = ${maLoaiKcb} (${tenLoaiKcb || 'Ngoại trú'}). Cần chuyển sang ${suggest}.`
                );
            }
        }

        // 5. Kiểm tra Phụ lục II Thông tư 01/2025/TT-BYT (cho 1.13, 1.14, 1.16)
        if (options.checkPl2Diseases && hasPl2Catalog) {
            if ((maDoiTuongKcb === '1.13' || maDoiTuongKcb === '1.14') && hasPl2) {
                const diseaseStr = matchedPl2Diseases.map(d => `${d.code} (${d.name})`).slice(0, 2).join(', ');
                pushViolation(
                    'HAS_PL2_MUST_USE_116',
                    '1.16',
                    `Mã ${maDoiTuongKcb} loại trừ các bệnh thuộc Phụ lục II TT 01/2025, nhưng hồ sơ có bệnh ${diseaseStr} thuộc Phụ lục II — cần chuyển sang 1.16 (hưởng 100%).`
                );
            }
            if (maDoiTuongKcb === '1.16' && !hasPl2) {
                const suggest = isInpatient
                    ? getDefaultSuggestForInpatientHospital(options.hospitalProfile, hasPl1)
                    : getDefaultSuggestForOutpatientHospital(options.hospitalProfile, false, hasPl1);
                pushViolation(
                    '116_NOT_IN_PL2',
                    suggest,
                    `Đối tượng 1.16 yêu cầu bệnh thuộc Phụ lục II TT 01/2025, nhưng mã bệnh ${maBenhChinh || '(trống)'} không nằm trong danh mục Phụ lục II (2.648 mã). Nên chuyển sang ${suggest}.`
                );
            }
            if (options.warn116Priority115ForInpatient && maDoiTuongKcb === '1.16' && isInpatient && hasPl2) {
                pushViolation(
                    '116_INPATIENT_PRIORITY_115',
                    '1.15',
                    `Hồ sơ Nội trú (${maLoaiKcb}) cấp cơ bản có bệnh Phụ lục II: theo thứ tự ưu tiên từ trên xuống ở PL5, STT 12 (1.15) đứng trước STT 13 (1.16).`
                );
            }
        }

        // 6. Kiểm tra Phụ lục I Thông tư 01/2025/TT-BYT (cho 1.17, 1.18, 3.1 ở cơ sở chuyên sâu)
        if (options.checkPl1Diseases && hasPl1Catalog) {
            if ((maDoiTuongKcb === '1.18' || maDoiTuongKcb === '3.1') && hasPl1) {
                const diseaseStr = matchedPl1Diseases.map(d => `${d.code} (${d.name})`).slice(0, 2).join(', ');
                pushViolation(
                    'HAS_PL1_MUST_USE_117',
                    '1.17',
                    `Mã ${maDoiTuongKcb} loại trừ các bệnh thuộc Phụ lục I TT 01/2025, nhưng hồ sơ có bệnh ${diseaseStr} thuộc Phụ lục I — cần chuyển sang 1.17 (hưởng 100%).`
                );
            }
            if (maDoiTuongKcb === '1.17' && !hasPl1) {
                const suggest = isInpatient
                    ? getDefaultSuggestForInpatientHospital(options.hospitalProfile, false)
                    : getDefaultSuggestForOutpatientHospital(options.hospitalProfile, hasPl2, false);
                pushViolation(
                    '117_NOT_IN_PL1',
                    suggest,
                    `Đối tượng 1.17 yêu cầu bệnh thuộc Phụ lục I TT 01/2025, nhưng mã bệnh ${maBenhChinh || '(trống)'} không nằm trong danh mục Phụ lục I.`
                );
            }
        }

        // 7. Kiểm tra Đúng nơi ĐKKCB ban đầu (1.1) & Thứ tự ưu tiên
        if (options.checkDkbd11) {
            if (maDoiTuongKcb === '1.1' && maCskcb && dkbdList.length > 0 && !dkbdList.includes(maCskcb)) {
                const suggest = isInpatient
                    ? getDefaultSuggestForInpatientHospital(options.hospitalProfile, hasPl1)
                    : getDefaultSuggestForOutpatientHospital(options.hospitalProfile, hasPl2, hasPl1);
                pushViolation(
                    '11_MISMATCH_DKBD',
                    suggest,
                    `Đối tượng 1.1 (đúng nơi ĐKKCB ban đầu) nhưng MA_DKBD (${maDkbdRaw}) khác với MA_CSKCB (${maCskcb}).`
                );
            }
            if (SELF_COMING_CODES.has(maDoiTuongKcb) && isDkbdMatchingHospital) {
                pushViolation(
                    'SHOULD_BE_11_PRIORITY',
                    '1.1',
                    `MA_DKBD (${maDkbdRaw}) trùng với MA_CSKCB (${maCskcb}) — đúng nơi ĐKKCB BHYT ban đầu, theo thứ tự ưu tiên từ trên xuống phải chọn mã 1.1 (100%) thay vì ${maDoiTuongKcb}.`
                );
            }
        }

        // 8. Kiểm tra 1.7 (Trẻ sơ sinh điều trị ngay sau sinh)
        if (options.checkNewborn17 && maDoiTuongKcb === '1.7') {
            const birthMs = parseBirthOrVisitDateToUtcDay(ngaySinh);
            const vaoMs = parseBirthOrVisitDateToUtcDay(ngayVaoStr);
            if (birthMs !== null && vaoMs !== null) {
                const ageDays = Math.floor((vaoMs - birthMs) / 86400000);
                if (ageDays > options.newbornMaxDays || ageDays < 0) {
                    const suggest = isDkbdMatchingHospital
                        ? '1.1'
                        : isInpatient
                          ? getDefaultSuggestForInpatientHospital(options.hospitalProfile, hasPl1)
                          : getDefaultSuggestForOutpatientHospital(options.hospitalProfile, hasPl2, hasPl1);
                    pushViolation(
                        '17_NOT_NEWBORN',
                        suggest,
                        `Đối tượng 1.7 (Trẻ sơ sinh sau sinh) nhưng tuổi tại ngày vào viện là ${ageDays} ngày (vượt ngưỡng ${options.newbornMaxDays} ngày; NGAY_SINH=${ngaySinh}).`
                    );
                }
            }
        }

        // 9. Kiểm tra 7 / 7.1–7.4 (Lĩnh thuốc theo giấy hẹn)
        if (options.checkDrugDelivery07 && DRUG_DELIVERY_CODES.has(maDoiTuongKcb)) {
            if (maLoaiKcb && maLoaiKcb !== '07') {
                pushViolation(
                    '07_DRUG_ONLY_MISMATCH',
                    '1.1 / 1.13 / 1.15',
                    `Đối tượng ${maDoiTuongKcb} (lĩnh thuốc theo giấy hẹn) nhưng MA_LOAI_KCB đang ghi ${maLoaiKcb} (${tenLoaiKcb}) thay vì 07.`
                );
            } else {
                const drugAudit = auditNhanThuocTheoHenForRecord(record);
                if (drugAudit.isError) {
                    pushViolation(
                        '07_DRUG_ONLY_MISMATCH',
                        '1.1 / 1.13',
                        `Đối tượng ${maDoiTuongKcb} (lĩnh thuốc) nhưng phát sinh chi phí ngoài thuốc: ${drugAudit.detailedReason || drugAudit.summaryMessage}`
                    );
                }
            }
        }

        // 10. Kiểm tra mức hưởng BHYT (TYLE_TT_BH / T_BHTT)
        if (options.checkBenefitRate) {
            const ngayVao8 = ngayVaoStr.replace(/\D/g, '').substring(0, 8);
            const rateCheck = checkRateComplianceForCode(record, summary, maDoiTuongKcb, maLoaiKcb, ngayVao8);
            if (rateCheck.violated) {
                pushViolation('WRONG_BENEFIT_RATE', maDoiTuongKcb, rateCheck.message);
            }
        }
    }

    const errorTypes = Array.from(new Set(violations.map(v => v.type)));
    const primaryErrorType = errorTypes[0] || null;
    const suggestedCode = violations.find(v => v.suggestedCode && v.suggestedCode !== maDoiTuongKcb)?.suggestedCode || '';
    const summaryReason = violations.map(v => v.message).join(' | ');

    return {
        maLk,
        maBn,
        hoTen,
        ngaySinh,
        maKhoa,
        tenKhoa,
        maCskcb,
        maDkbd: maDkbdRaw,
        maLoaiKcb,
        tenLoaiKcb,
        maDoiTuongKcb,
        tenDoiTuongKcb,
        giayChuyenTuyen,
        maNoiDi,
        ngayVaoStr,
        ngayRaStr,
        ngayVaoDisplay,
        ngayRaDisplay,
        maBenhChinh,
        maBenhKtList,
        maBenhYhctList,
        matchedPl2Diseases,
        matchedPl1Diseases,
        totalBhtt,
        isError: violations.length > 0,
        errorTypes,
        primaryErrorType,
        suggestedCode,
        violations,
        summaryReason,
        rawRecord: record,
    };
}

export interface DoiTuongKcbBatchSummary {
    records: DoiTuongKcbRecordAudit[];
    errorRecords: DoiTuongKcbRecordAudit[];
    totalRecords: number;
    totalErrorRecords: number;
    byErrorType: Record<DoiTuongKcbErrorType, number>;
    codeSummaries: DoiTuongKcbCodeSummary[];
    departmentSummaries: DoiTuongKcbDepartmentSummary[];
}

export function auditDoiTuongKcbBatch(
    records: HosoRecord[],
    pl2Source?: IcdCatalogSource,
    pl1Source?: IcdCatalogSource,
    options: DoiTuongKcbAuditOptions = DEFAULT_DOITUONG_KCB_AUDIT_OPTIONS,
    departments: Record<string, string> = {}
): DoiTuongKcbBatchSummary {
    const prePl2 = buildNormalizedIcdCatalogMap(pl2Source);
    const prePl1 = buildNormalizedIcdCatalogMap(pl1Source);

    const audited: DoiTuongKcbRecordAudit[] = [];
    const byErrorType: Record<DoiTuongKcbErrorType, number> = {
        MISSING_OR_INVALID_CODE: 0,
        WRONG_HOSPITAL_LEVEL: 0,
        MISSING_GIAY_CHUYEN_TUYEN_13: 0,
        MISSING_GIAY_HEN_15: 0,
        INPATIENT_WITH_OUTPATIENT_CODE: 0,
        OUTPATIENT_WITH_INPATIENT_CODE: 0,
        HAS_PL2_MUST_USE_116: 0,
        '116_NOT_IN_PL2': 0,
        '116_INPATIENT_PRIORITY_115': 0,
        HAS_PL1_MUST_USE_117: 0,
        '117_NOT_IN_PL1': 0,
        '11_MISMATCH_DKBD': 0,
        SHOULD_BE_11_PRIORITY: 0,
        '17_NOT_NEWBORN': 0,
        '07_DRUG_ONLY_MISMATCH': 0,
        WRONG_BENEFIT_RATE: 0,
    };

    const codeMap = new Map<string, DoiTuongKcbCodeSummary>();
    const deptMap = new Map<string, DoiTuongKcbDepartmentSummary>();

    for (const rec of records) {
        const res = auditDoiTuongKcbForRecord(rec, pl2Source, pl1Source, options, departments, prePl2, prePl1);
        audited.push(res);

        for (const errType of res.errorTypes) {
            byErrorType[errType] = (byErrorType[errType] || 0) + 1;
        }

        const codeKey = res.maDoiTuongKcb || '(Trống)';
        let codeEntry = codeMap.get(codeKey);
        if (!codeEntry) {
            codeEntry = {
                code: codeKey,
                name: res.tenDoiTuongKcb || (codeKey === '(Trống)' ? 'Chưa kê khai mã đối tượng' : 'Mã ngoài Phụ lục 5'),
                totalRecords: 0,
                errorRecords: 0,
                totalBhtt: 0,
            };
            codeMap.set(codeKey, codeEntry);
        }
        codeEntry.totalRecords++;
        codeEntry.totalBhtt += res.totalBhtt;
        if (res.isError) codeEntry.errorRecords++;

        const deptKey = res.maKhoa || 'KHONG_XAC_DINH';
        let deptEntry = deptMap.get(deptKey);
        if (!deptEntry) {
            deptEntry = {
                maKhoa: deptKey,
                tenKhoa: res.tenKhoa || deptKey,
                totalRecords: 0,
                errorRecords: 0,
                missingPaperCount: 0,
                scopeMismatchCount: 0,
                pl2MismatchCount: 0,
                rateOrOtherCount: 0,
            };
            deptMap.set(deptKey, deptEntry);
        }
        deptEntry.totalRecords++;
        if (res.isError) {
            deptEntry.errorRecords++;
            if (res.errorTypes.includes('MISSING_GIAY_CHUYEN_TUYEN_13') || res.errorTypes.includes('MISSING_GIAY_HEN_15')) {
                deptEntry.missingPaperCount++;
            }
            if (res.errorTypes.includes('INPATIENT_WITH_OUTPATIENT_CODE') || res.errorTypes.includes('OUTPATIENT_WITH_INPATIENT_CODE')) {
                deptEntry.scopeMismatchCount++;
            }
            if (res.errorTypes.includes('HAS_PL2_MUST_USE_116') || res.errorTypes.includes('116_NOT_IN_PL2')) {
                deptEntry.pl2MismatchCount++;
            }
            if (
                res.errorTypes.includes('WRONG_BENEFIT_RATE') ||
                res.errorTypes.includes('11_MISMATCH_DKBD') ||
                res.errorTypes.includes('SHOULD_BE_11_PRIORITY') ||
                res.errorTypes.includes('WRONG_HOSPITAL_LEVEL') ||
                res.errorTypes.includes('MISSING_OR_INVALID_CODE')
            ) {
                deptEntry.rateOrOtherCount++;
            }
        }
    }

    const errorRecords = audited.filter(r => r.isError);
    const codeSummaries = Array.from(codeMap.values()).sort((a, b) => {
        const sttA = PL5_DOITUONG_MAP[a.code]?.stt ?? 999;
        const sttB = PL5_DOITUONG_MAP[b.code]?.stt ?? 999;
        if (sttA !== sttB) return sttA - sttB;
        return a.code.localeCompare(b.code);
    });
    const departmentSummaries = Array.from(deptMap.values()).sort((a, b) => b.errorRecords - a.errorRecords);

    return {
        records: audited,
        errorRecords,
        totalRecords: audited.length,
        totalErrorRecords: errorRecords.length,
        byErrorType,
        codeSummaries,
        departmentSummaries,
    };
}

