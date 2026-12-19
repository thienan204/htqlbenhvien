import { redirect } from 'next/navigation';
import { requireIpApproverUser } from '@/lib/ip-access/auth-helper';
import IpAccessAdminClient from './_components/IpAccessAdminClient';

export const dynamic = 'force-dynamic';

export default async function IpAccessAdminPage() {
    const auth = await requireIpApproverUser();
    if (!auth.user) {
        redirect('/login?returnUrl=/admin/ip-access');
    }
    if (!auth.authorized) {
        redirect('/?error=unauthorized');
    }

    return <IpAccessAdminClient />;
}

