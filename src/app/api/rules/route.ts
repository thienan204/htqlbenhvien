import { NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { ValidationRule } from '@prisma/client';
import { getCurrentUserFromRequest } from '@/actions/auth';
import { createDeleteSnapshot, SnapshotLimitError } from '@/lib/deleteProtection';

export const dynamic = 'force-dynamic';

export async function GET() {
    try {
        console.log('API Rules GET: Accessing prisma...');
        console.log('Prisma keys:', Object.keys(prisma));
        // keys might be hidden, try accessing directly or non-enumerable
        console.log('validationRule in prisma:', 'validationRule' in prisma);

        let rules = await prisma.validationRule.findMany({
            orderBy: {
                createdAt: 'asc'
            }
        });

        // Tự động bổ sung hoặc cập nhật rule_bed_days_audit vào DB nếu chưa có/chưa có loại trừ
        const existingBedRule = rules.find(r => r.id === 'rule_bed_days_audit');
        if (existingBedRule) {
            const needUpdate = !existingBedRule.excludeConditionField || !existingBedRule.excludeConditionValue || !existingBedRule.name?.includes('24/24h');
            if (needUpdate) {
                try {
                    await prisma.validationRule.update({
                        where: { id: 'rule_bed_days_audit' },
                        data: {
                            name: 'Kiểm soát Tiền ngày giường Nội trú (24/24h) (XML1 vs XML3)',
                            excludeConditionField: 'MA_BENH_CHINH',
                            excludeConditionValue: 'Z38.0,Z38,Z38.1,Z38.2,Z38.3,Z38.4,Z38.5,Z38.6,Z38.7,Z38.8'
                        }
                    });
                    existingBedRule.name = 'Kiểm soát Tiền ngày giường Nội trú (24/24h) (XML1 vs XML3)';
                    existingBedRule.excludeConditionField = 'MA_BENH_CHINH';
                    existingBedRule.excludeConditionValue = 'Z38.0,Z38,Z38.1,Z38.2,Z38.3,Z38.4,Z38.5,Z38.6,Z38.7,Z38.8';
                } catch (updateErr) {
                    console.warn('Could not update rule_bed_days_audit:', updateErr);
                }
            }
        } else if (rules.length > 0) {
            try {
                const created = await prisma.validationRule.create({
                    data: {
                        id: 'rule_bed_days_audit',
                        active: true,
                        type: 'Xuất toán',
                        xmlType: 'XML1',
                        field: 'SO_NGAY_DTRI',
                        name: 'Kiểm soát Tiền ngày giường Nội trú (24/24h) (XML1 vs XML3)',
                        description: 'Đối chiếu số ngày giường nội trú chuẩn (mã KCB 03, 09) theo 4 nhóm ca (T <= 4h, cùng ngày > 4h, khác ngày ra viện thường, khác ngày tử vong/chuyển viện) với tổng số lượng giường XML3 (nhóm 14, 15).',
                        code: 'CHECK_BED_DAYS(MA_LOAI_KCB, NGAY_VAO_NOI_TRU, NGAY_RA, KET_QUA_DTRI, MA_LOAI_RV)',
                        conditionField: 'MA_NHOM',
                        conditionValue: '14,15',
                        excludeConditionField: 'MA_BENH_CHINH',
                        excludeConditionValue: 'Z38.0,Z38,Z38.1,Z38.2,Z38.3,Z38.4,Z38.5,Z38.6,Z38.7,Z38.8',
                        errorMessage: 'Lệch số lượng ngày giường nội trú chuẩn so với thực tế kê khai trong XML3',
                        checkNotNull: false
                    }
                });
                rules = [created, ...rules];
            } catch (seedErr) {
                console.warn('Could not auto-seed rule_bed_days_audit:', seedErr);
            }
        }

        // Tự động bổ sung rule_bed_days_daycare_audit vào DB nếu chưa có
        const existingDaycareRule = rules.find(r => r.id === 'rule_bed_days_daycare_audit');
        if (!existingDaycareRule && rules.length > 0) {
            try {
                const created = await prisma.validationRule.create({
                    data: {
                        id: 'rule_bed_days_daycare_audit',
                        active: true,
                        type: 'Xuất toán',
                        xmlType: 'XML1',
                        field: 'SO_NGAY_DTRI',
                        name: 'Kiểm soát Tiền ngày giường Điều trị ban ngày (07h - 17h) (XML1 vs XML3)',
                        description: 'Đối chiếu số ngày giường điều trị ban ngày (mã KCB 04) trong khung giờ hành chính (07:00 - 17:00). Mốc tính 1 ngày giường là ≥ 4 giờ trong giờ hành chính.',
                        code: 'CHECK_BED_DAYS_DAYCARE(MA_LOAI_KCB, NGAY_VAO, NGAY_RA)',
                        conditionField: 'MA_NHOM',
                        conditionValue: '14,15',
                        errorMessage: 'Lệch số lượng ngày giường điều trị ban ngày chuẩn (khung giờ HC 07h-17h) so với thực tế kê khai trong XML3',
                        checkNotNull: false
                    }
                });
                rules = [created, ...rules];
            } catch (seedErr) {
                console.warn('Could not auto-seed rule_bed_days_daycare_audit:', seedErr);
            }
        }

        // Tự động bổ sung rule_bhyt_rate_audit vào DB nếu chưa có
        const existingBhytRateRule = rules.find(r => r.id === 'rule_bhyt_rate_audit');
        if (!existingBhytRateRule && rules.length > 0) {
            try {
                const created = await prisma.validationRule.create({
                    data: {
                        id: 'rule_bhyt_rate_audit',
                        active: true,
                        type: 'Xuất toán',
                        xmlType: 'XML1',
                        field: 'MA_THE_BHYT',
                        name: 'Kiểm soát Tỷ lệ thanh toán BHYT (XML1 vs XML2, XML3)',
                        description: 'Đối chiếu tỷ lệ thanh toán BHYT (TYLE_TT_BH) trên XML2 và XML3 theo ký tự thứ 3 của thẻ BHYT (1,2,5=100%, 3=95%, 4=80%), thời hạn thẻ và mốc miễn cùng chi trả (NGAY_MIEN_CCT).',
                        code: 'CHECK_TYLE_TT_BHYT(MA_THE_BHYT, GT_THE_TU, GT_THE_DEN, NGAY_MIEN_CCT)',
                        errorMessage: 'Sai lệch tỷ lệ thanh toán BHYT giữa thẻ và chi tiết dịch vụ/thuốc (XML2, XML3)',
                        checkNotNull: false
                    }
                });
                rules = [created, ...rules];
            } catch (seedErr) {
                console.warn('Could not auto-seed rule_bhyt_rate_audit:', seedErr);
            }
        }

        // Tự động bổ sung rule_nhan_thuoc_theo_hen_audit vào DB nếu chưa có
        const existingNhanThuocRule = rules.find(r => r.id === 'rule_nhan_thuoc_theo_hen_audit');
        if (!existingNhanThuocRule && rules.length > 0) {
            try {
                const created = await prisma.validationRule.create({
                    data: {
                        id: 'rule_nhan_thuoc_theo_hen_audit',
                        active: true,
                        type: 'Xuất toán',
                        xmlType: 'XML1',
                        field: 'MA_LOAI_KCB',
                        name: 'Kiểm tra KCB Nhận thuốc theo hẹn (MA_LOAI_KCB = 07) không được phát sinh chi phí ngoài thuốc',
                        description: 'Căn cứ Phụ lục 01 QĐ 824/QĐ-BYT & QĐ 1804/QĐ-BYT (chỉ tiêu số 7): Loại hình KCB nhận thuốc theo hẹn (07) không thuộc trường hợp đi KCB, nghiêm cấm phát sinh các chi phí ngoài chi phí thuốc (tiền khám, xét nghiệm, CĐHA, PTTT, ngày giường...).',
                        code: 'CHECK_NHAN_THUOC_THEO_HEN(MA_LOAI_KCB)',
                        errorMessage: 'Hồ sơ Nhận thuốc theo hẹn (MA_LOAI_KCB = 07) nhưng phát sinh chi phí ngoài thuốc (xét nghiệm, CĐHA, khám, giường...)',
                        checkNotNull: false
                    }
                });
                rules = [created, ...rules];
            } catch (seedErr) {
                console.warn('Could not auto-seed rule_nhan_thuoc_theo_hen_audit:', seedErr);
            }
        }

        // Đồng bộ rule_doituong_113_rate_audit sang chuẩn QĐ 3276 và tắt trùng lặp (đã gộp vào rule_doituong_kcb_pl5_audit)
        const existingDoiTuong113Rule = rules.find(r => r.id === 'rule_doituong_113_rate_audit');
        const next113Name = 'Kiểm tra Mức hưởng BHYT (MUC_HUONG) của đối tượng 1.13 theo QĐ 3276/QĐ-BYT (Đã gộp vào PL5)';
        const next113Code = 'CHECK_DOITUONG_113_RATE(MA_DOITUONG_KCB, MUC_HUONG)';
        const next113Desc = 'Kiểm tra mức hưởng BHYT (MUC_HUONG) đối tượng 1.13 theo QĐ 3276/QĐ-BYT (01/01/2025-30/06/2026: 0%; từ 01/07/2026: 50% × Mức hưởng thẻ). Đã gộp vào rule Rà soát Mã đối tượng KCB (rule_doituong_kcb_pl5_audit) để tránh báo trùng.';
        const next113ErrMsg = 'Đối tượng KCB 1.13 kê khai sai MUC_HUONG theo quy định QĐ 3276/QĐ-BYT';
        if (existingDoiTuong113Rule) {
            if (existingDoiTuong113Rule.code === 'CHECK_DOITUONG_113_RATE(MA_DOITUONG_KCB, TYLE_TT_BH)') {
                try {
                    await prisma.validationRule.update({
                        where: { id: 'rule_doituong_113_rate_audit' },
                        data: {
                            active: false,
                            name: next113Name,
                            description: next113Desc,
                            code: next113Code,
                            errorMessage: next113ErrMsg
                        }
                    });
                    existingDoiTuong113Rule.active = false;
                    existingDoiTuong113Rule.name = next113Name;
                    existingDoiTuong113Rule.description = next113Desc;
                    existingDoiTuong113Rule.code = next113Code;
                    existingDoiTuong113Rule.errorMessage = next113ErrMsg;
                } catch (updateErr) {
                    console.warn('Could not migrate rule_doituong_113_rate_audit:', updateErr);
                }
            }
        } else if (rules.length > 0) {
            try {
                const created = await prisma.validationRule.create({
                    data: {
                        id: 'rule_doituong_113_rate_audit',
                        active: false,
                        type: 'Xuất toán',
                        xmlType: 'XML1',
                        field: 'MA_DOITUONG_KCB',
                        name: next113Name,
                        description: next113Desc,
                        code: next113Code,
                        errorMessage: next113ErrMsg,
                        checkNotNull: false
                    }
                });
                rules = [created, ...rules];
            } catch (seedErr) {
                console.warn('Could not auto-seed rule_doituong_113_rate_audit:', seedErr);
            }
        }

        // Tự động bổ sung rule_mau06_machine_catalog_audit vào DB nếu chưa có
        const existingMau06Rule = rules.find(r => r.id === 'rule_mau06_machine_catalog_audit');
        if (!existingMau06Rule && rules.length > 0) {
            try {
                const created = await prisma.validationRule.create({
                    data: {
                        id: 'rule_mau06_machine_catalog_audit',
                        active: true,
                        type: 'Xuất toán',
                        xmlType: 'XML3',
                        field: 'MA_MAY',
                        name: 'Mã máy thực hiện (MA_MAY) không tồn tại trong Danh mục Thiết bị y tế (Mẫu 06/TB)',
                        description: 'Kiểm tra mã máy thực hiện trong XML3: Nếu có kê khai mã máy (khác null và không rỗng) thì bắt buộc mã máy đó phải có trong Danh mục Thiết bị y tế Mẫu 06/TB đã phê duyệt. Báo lỗi nếu mã máy không tồn tại trong danh mục.',
                        code: "MA_MAY != null && MA_MAY != '' && !EXISTS_IN('Mau06_MA_MAY', MA_MAY)",
                        errorMessage: 'Mã máy thực hiện [{MA_MAY}] của dịch vụ {TEN_DICH_VU} (Mã: {MA_DICH_VU}) không tồn tại trong Danh mục Thiết bị y tế (Mẫu 06/TB) của bệnh viện',
                        checkNotNull: false
                    }
                });
                rules = [created, ...rules];
            } catch (seedErr) {
                console.warn('Could not auto-seed rule_mau06_machine_catalog_audit:', seedErr);
            }
        }

        // Tự động bổ sung rule_loai_kcb_tt25_audit vào DB nếu chưa có
        const existingLoaiKcbTt25Rule = rules.find(r => r.id === 'rule_loai_kcb_tt25_audit');
        if (!existingLoaiKcbTt25Rule && rules.length > 0) {
            try {
                const created = await prisma.validationRule.create({
                    data: {
                        id: 'rule_loai_kcb_tt25_audit',
                        active: true,
                        type: 'Xuất toán',
                        xmlType: 'XML1',
                        field: 'MA_LOAI_KCB',
                        name: 'Rà soát hợp lệ Mã loại KCB (02, 03, 04, 05, 08, 09) theo Thông tư 25/2025/TT-BYT',
                        description: 'Kiểm tra theo TT25/2025/TT-BYT: (1) Mã 02 không dùng cho bệnh dài ngày thuộc Phụ lục I TT25 & chiều ngược lại 05/08; (2) Mã 03/04 điều trị dưới 4h phải dùng mã 09; (3) Mã 04 ban ngày không lưu qua đêm (17h-07h); (4) Mã 05 có phát sinh DVKT phải chuyển sang mã 08.',
                        code: 'CHECK_LOAI_KCB_TT25(MA_LOAI_KCB, MA_BENH_CHINH, NGAY_VAO, NGAY_RA)',
                        errorMessage: 'Mã loại KCB (MA_LOAI_KCB) chưa đúng quy định Thông tư 25/2025/TT-BYT',
                        checkNotNull: false
                    }
                });
                rules = [created, ...rules];
            } catch (seedErr) {
                console.warn('Could not auto-seed rule_loai_kcb_tt25_audit:', seedErr);
            }
        }

        // Tự động bổ sung rule_doituong_kcb_pl5_audit vào DB nếu chưa có
        const existingDoiTuongPl5Rule = rules.find(r => r.id === 'rule_doituong_kcb_pl5_audit');
        if (!existingDoiTuongPl5Rule && rules.length > 0) {
            try {
                const created = await prisma.validationRule.create({
                    data: {
                        id: 'rule_doituong_kcb_pl5_audit',
                        active: true,
                        type: 'Xuất toán',
                        xmlType: 'XML1',
                        field: 'MA_DOITUONG_KCB',
                        name: 'Rà soát Mã đối tượng KCB (Phụ lục 5 QĐ-BYT 2025 & Phụ lục II TT 01/2025)',
                        description: 'Kiểm tra chéo 26 mã Phụ lục 5: (1) 1.3/1.5 bắt buộc có XML1.GIAY_CHUYEN_TUYEN; (2) 1.13/1.14/1.18 chỉ ngoại trú, 1.15/3.6 chỉ nội trú; (3) 1.13/1.14 vs 1.16 theo Phụ lục II TT01/2025; (4) Đúng ĐKKCB 1.1, cấp BV cơ bản 50-70đ, tuổi sơ sinh 1.7 và tỷ lệ hưởng.',
                        code: 'CHECK_DOITUONG_KCB_PL5(MA_DOITUONG_KCB, MA_LOAI_KCB, MA_BENH_CHINH, GIAY_CHUYEN_TUYEN)',
                        errorMessage: 'Mã đối tượng KCB (MA_DOITUONG_KCB) chưa đúng quy định Phụ lục 5',
                        checkNotNull: false
                    }
                });
                rules = [created, ...rules];
            } catch (seedErr) {
                console.warn('Could not auto-seed rule_doituong_kcb_pl5_audit:', seedErr);
            }
        }

        // Đảm bảo rule kiểm tra MA_MAY (1768445961548) luôn có code chuẩn (miễn trừ DV Trả KQ sau Mẫu 05), tuyệt đối không can thiệp trạng thái active
        const legacyMachineRuleCodes = new Set([
            "EXISTS_IN('Mau05_REQUIRE_MACHINE', MA_DICH_VU) && MA_MAY == null",
            "EXISTS_IN('Mau05_REQUIRE_MACHINE', MA_DICH_VU) && MA_MAY == null && (!EXISTS_IN('Mau05_TRA_KQ_SAU', MA_DICH_VU) || NGAY_KQ == null || NGAY_KQ <= XML1.NGAY_RA)"
        ]);
        const nextMachineRuleCode = "EXISTS_IN('Mau05_REQUIRE_MACHINE', MA_DICH_VU) && MA_MAY == null && !EXISTS_IN('Mau05_TRA_KQ_SAU', MA_DICH_VU)";
        const machineRule = rules.find(r => r.id === '1768445961548');
        if (machineRule && (!machineRule.code || !machineRule.code.includes('Mau05_REQUIRE_MACHINE') || legacyMachineRuleCodes.has(machineRule.code.trim()))) {
            const nextDesc = 'Đối chiếu danh mục DVKT bắt buộc có mã máy từ Mẫu 05 với trường MA_MAY trong XML3 (miễn trừ các dịch vụ có bật tùy chọn Trả kết quả sau trên Mẫu 05).';
            const nextErrorMsg = 'Dịch vụ kỹ thuật [TEN_DICH_VU] (Mã: [MA_DICH_VU]) bắt buộc phải có Mã máy thực hiện (MA_MAY) theo quy định BHXH nhưng trong XML3 đang để trống';
            try {
                await prisma.validationRule.update({
                    where: { id: '1768445961548' },
                    data: {
                        code: nextMachineRuleCode,
                        description: nextDesc,
                        errorMessage: nextErrorMsg
                    }
                });
                machineRule.code = nextMachineRuleCode;
                machineRule.description = nextDesc;
                machineRule.errorMessage = nextErrorMsg;
            } catch (err) {
                console.warn('Could not auto-update rule 1768445961548:', err);
            }
        }

        // Tự động bổ sung nhóm rule kiểm soát mã bệnh KSK không thanh toán BHYT (tự cấu hình) và ICD-10 XML1/XML2/XML3 nếu chưa có
        const icdRulesToSeed = [
            {
                id: 'rule_icd_non_bhyt_xml1',
                active: true,
                type: 'Xuất toán',
                xmlType: 'XML1',
                field: 'MA_BENH_KT',
                name: 'Cảnh báo mã bệnh khám sức khỏe / không thanh toán BHYT (XML1)',
                description: 'Kiểm tra hồ sơ có thanh toán BHYT nhưng có mã bệnh thuộc danh sách tự khai báo (mặc định Z00.0) tại MA_BENH_CHINH, MA_BENH_KT hoặc MA_BENH_YHCT. Có thể tự thêm/sửa danh sách mã trong ngoặc đơn (cách nhau dấu phẩy hoặc ;, hỗ trợ dấu *).',
                code: "IS_BHYT_HOSO() && HAS_ANY_ICD('Z00.0', MA_BENH_CHINH, MA_BENH_KT, MA_BENH_YHCT)",
                errorMessage: 'Hồ sơ BHYT chứa mã bệnh khám sức khỏe / không được thanh toán BHYT trên XML1',
                checkNotNull: false
            },
            {
                id: 'rule_icd_non_bhyt_xml2',
                active: true,
                type: 'Xuất toán',
                xmlType: 'XML2',
                field: 'MA_BENH',
                name: 'Cảnh báo mã bệnh khám sức khỏe / không thanh toán BHYT (XML2 - Thuốc)',
                description: 'Kiểm tra từng dòng thuốc thanh toán BHYT trong XML2 có chứa mã bệnh thuộc danh sách tự khai báo (mặc định Z00.0) tại MA_BENH hay không. Có thể tự thêm mã bệnh trong ngoặc đơn.',
                code: "IS_BHYT_LINE() && HAS_ANY_ICD('Z00.0', MA_BENH)",
                errorMessage: 'Dòng thuốc BHYT (XML2) chứa mã bệnh khám sức khỏe / không được thanh toán BHYT',
                checkNotNull: false
            },
            {
                id: 'rule_icd_non_bhyt_xml3',
                active: true,
                type: 'Xuất toán',
                xmlType: 'XML3',
                field: 'MA_BENH',
                name: 'Cảnh báo mã bệnh khám sức khỏe / không thanh toán BHYT (XML3 - DVKT)',
                description: 'Kiểm tra từng dòng DVKT/VTYT thanh toán BHYT trong XML3 có chứa mã bệnh thuộc danh sách tự khai báo (mặc định Z00.0) tại MA_BENH hay không. Có thể tự thêm mã bệnh trong ngoặc đơn.',
                code: "IS_BHYT_LINE() && HAS_ANY_ICD('Z00.0', MA_BENH)",
                errorMessage: 'Dòng DVKT/VTYT BHYT (XML3) chứa mã bệnh khám sức khỏe / không được thanh toán BHYT',
                checkNotNull: false
            },
            {
                id: 'rule_icd10_yhct_audit',
                active: true,
                type: 'Xuất toán',
                xmlType: 'XML1',
                field: 'MA_BENH_YHCT',
                name: 'MA_BENH_YHCT không nằm trong Danh mục ICD TT06 2026',
                description: 'Kiểm tra các mã bệnh YHCT (XML1, phân cách dấu ;) có tồn tại trong Danh mục ICD-10 chuẩn của bệnh viện hay không.',
                code: 'CHECK_NOT_IN_ICD10(MA_BENH_YHCT)',
                errorMessage: 'MA_BENH_YHCT không nằm trong Danh mục ICD TT06 2026',
                checkNotNull: false
            },
            {
                id: 'rule_icd10_xml2_audit',
                active: true,
                type: 'Xuất toán',
                xmlType: 'XML2',
                field: 'MA_BENH',
                name: 'Mã bệnh (MA_BENH) trong XML2 không nằm trong Danh mục ICD TT06 2026',
                description: 'Kiểm tra trường MA_BENH trên từng dòng thuốc XML2 (có thể nhiều mã cách nhau dấu ;) xem có mã nào không tồn tại trong Danh mục ICD-10 chuẩn hay không.',
                code: 'CHECK_NOT_IN_ICD10(MA_BENH)',
                errorMessage: 'Mã bệnh (MA_BENH) trong XML2 không nằm trong Danh mục ICD TT06 2026',
                checkNotNull: false
            },
            {
                id: 'rule_icd10_xml3_audit',
                active: true,
                type: 'Xuất toán',
                xmlType: 'XML3',
                field: 'MA_BENH',
                name: 'Mã bệnh (MA_BENH) trong XML3 không nằm trong Danh mục ICD TT06 2026',
                description: 'Kiểm tra trường MA_BENH trên từng dòng DVKT/VTYT XML3 (có thể nhiều mã cách nhau dấu ;) xem có mã nào không tồn tại trong Danh mục ICD-10 chuẩn hay không.',
                code: 'CHECK_NOT_IN_ICD10(MA_BENH)',
                errorMessage: 'Mã bệnh (MA_BENH) trong XML3 không nằm trong Danh mục ICD TT06 2026',
                checkNotNull: false
            }
        ];

        if (rules.length > 0) {
            for (const ruleDef of icdRulesToSeed) {
                if (!rules.some(r => r.id === ruleDef.id)) {
                    try {
                        const created = await prisma.validationRule.create({ data: ruleDef });
                        rules = [created, ...rules];
                    } catch (seedErr) {
                        console.warn(`Could not auto-seed ${ruleDef.id}:`, seedErr);
                    }
                }
            }
        }

        return NextResponse.json(rules);
    } catch (error) {
        console.error('Error fetching rules:', error);

        // Debugging info
        const debugInfo = {
            prismaKeys: Object.keys(prisma),
            hasValidationRule: 'validationRule' in prisma,
            protoKeys: Object.keys(Object.getPrototypeOf(prisma) || {}),
            instanceId: (prisma as any)._instanceId
        };

        return NextResponse.json({
            error: 'Failed to fetch rules',
            details: error instanceof Error ? error.message : String(error),
            debug: debugInfo
        }, { status: 500 });
    }
}

export async function POST(request: Request) {
    try {
        const body = await request.json();

        if (!Array.isArray(body)) {
            return NextResponse.json({ error: 'Invalid data format. Expected array of rules.' }, { status: 400 });
        }

        const existingCount = await prisma.validationRule.count();
        const user = await getCurrentUserFromRequest(request);

        // Chặn ghi đè bằng mảng rỗng khi DB đang có quy tắc (trừ ADMIN có cờ confirmClearAll)
        if (existingCount > 0 && body.length === 0) {
            return NextResponse.json(
                { error: 'Đã chặn lưu danh sách rỗng để bảo vệ bộ Quy tắc Kiểm soát BHYT.' },
                { status: 400 }
            );
        }

        // Nếu DB đã có dữ liệu quy tắc, yêu cầu phải đăng nhập và không phải GUEST thường
        if (existingCount > 0 && (!user || user.role === 'GUEST')) {
            return NextResponse.json(
                { error: 'Vui lòng đăng nhập bằng tài khoản được phân quyền để cập nhật Quy tắc XML.' },
                { status: 403 }
            );
        }

        const result = await prisma.$transaction(async (tx) => {
            const oldRules = await tx.validationRule.findMany();
            if (oldRules.length > 0 && body.length < oldRules.length) {
                await createDeleteSnapshot({
                    tx,
                    tableName: 'ValidationRule',
                    displayName: 'Bộ Quy tắc Kiểm soát BHYT (trước khi giảm/xóa)',
                    actionType: 'SYNC_OVERWRITE',
                    filterSummary: `${oldRules.length} -> ${body.length} quy tắc`,
                    recordsCount: oldRules.length,
                    data: oldRules,
                    user,
                });
            }

            await tx.validationRule.deleteMany({});

            const rulesToCreate = body.map((rule: any) => ({
                id: rule.id || undefined,
                active: rule.active,
                type: rule.type,
                xmlType: rule.xmlType,
                field: rule.field,
                name: rule.name,
                description: rule.description,
                code: rule.code,
                mathExpression: rule.mathExpression,
                checkNotNull: rule.checkNotNull,
                conditionField: rule.conditionField,
                conditionValue: rule.conditionValue,
                conditionMaDichVu: rule.conditionMaDichVu,
                conditionMaDichVuValue: rule.conditionMaDichVuValue,
                excludeConditionField: rule.excludeConditionField,
                excludeConditionValue: rule.excludeConditionValue,
                errorMessage: rule.errorMessage,
                isGroupCount: rule.isGroupCount,
                minCountVal: rule.minCountVal,
                maxCountVal: rule.maxCountVal
            }));

            return await tx.validationRule.createMany({
                data: rulesToCreate
            });
        }, { timeout: 30000 });

        return NextResponse.json({ success: true, count: result.count });
    } catch (error) {
        console.error('Error saving rules:', error);
        if (error instanceof SnapshotLimitError) {
            return NextResponse.json({ error: error.message }, { status: 400 });
        }
        return NextResponse.json({
            error: 'Failed to save rules',
            details: error instanceof Error ? error.message : String(error)
        }, { status: 500 });
    }
}
