'use client';

import React, { Suspense } from 'react';
import { useSearchParams } from 'next/navigation';
import { Spin } from 'antd';
import { AssignmentWorkspace } from '../_components/AssignmentWorkspace';

function AssignmentsPageContent() {
    const searchParams = useSearchParams();
    const tabParam = (searchParams.get('tab') || '').toUpperCase();
    const initialTab = tabParam === 'OUTBOUND' ? 'OUTBOUND' : 'INBOUND';

    return <AssignmentWorkspace initialTab={initialTab} />;
}

export default function AttendanceAssignmentsPage() {
    return (
        <Suspense fallback={<div className="py-12 text-center"><Spin /></div>}>
            <AssignmentsPageContent />
        </Suspense>
    );
}

