import type { Metadata } from 'next';
import DoiChieuKskWorkspace from './_components/DoiChieuKskWorkspace';

export const metadata: Metadata = {
    title: 'Đối chiếu dữ liệu Khám sức khỏe (KSK) | HTQL Bệnh viện',
    description:
        'Module đối chiếu tự động gói Khám sức khỏe theo Hợp đồng (Nam/Nữ/Chung) và dữ liệu thực hiện từ HIS.',
};

export default function DoiChieuKskPage() {
    return <DoiChieuKskWorkspace />;
}

