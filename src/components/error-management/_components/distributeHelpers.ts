export interface BulkAssigneeCandidate {
    id: string;
    name: string;
    username: string;
    roleLabel: string;
    isLeader: boolean;
    isTeamLeader: boolean;
    isSystemAccount: boolean;
    attendanceCode: string | null;
    attendanceLabel: string;
    isWorkingToday: boolean;
    defaultChecked: boolean;
    activeTicketCount: number;
    totalActiveTicketCount?: number;
}

export interface PortalXmlErrorInput {
    ma_lk?: string | null;
    ma_bn?: string | null;
    ho_ten?: string | null;
    ma_the?: string | null;
    ma_khoa?: string | null;
    ten_khoa?: string | null;
    ngay_vao?: string | null;
    ngay_ra?: string | null;
    ma_dv?: string | null;
    ten_dv?: string | null;
    chi_tiet_loi?: string | null;
    sourceType?: string | null;
}

export interface ExistingXmlErrorItem {
    id: string;
    ma_lk?: string | null;
    ma_bn?: string | null;
    ho_ten?: string | null;
    ma_the?: string | null;
    ma_khoa?: string | null;
    ten_khoa?: string | null;
    chi_tiet_loi?: string | null;
    ten_dv?: string | null;
    sourceType?: string | null;
    status?: string | null;
    itRequestId?: string | null;
    departmentNote?: string | null;
}

export type DistributionStrategy = 'BALANCED' | 'ROUND_ROBIN';

export interface DistributedPreviewItem<T> {
    item: T;
    assigneeId: string;
    assigneeName: string;
}

/**
 * Phân bổ danh sách hồ sơ/công việc đều cho danh sách nhân viên được chọn.
 * - BALANCED: Mỗi lượt chọn người đang có (activeTicketCount trong ca/ngày hiện tại + số việc đã chia trong lô) thấp nhất.
 * - ROUND_ROBIN: Chia xoay vòng lần lượt 1-2-3 theo thứ tự danh sách đã chọn.
 */
export function distributeItemsToAssignees<T>(
    items: T[],
    selectedCandidates: BulkAssigneeCandidate[],
    strategy: DistributionStrategy
): DistributedPreviewItem<T>[] {
    if (items.length === 0 || selectedCandidates.length === 0) return [];

    if (strategy === 'ROUND_ROBIN') {
        return items.map((item, idx) => {
            const target = selectedCandidates[idx % selectedCandidates.length];
            return {
                item,
                assigneeId: target.id,
                assigneeName: target.name,
            };
        });
    }

    const simulatedLoads = new Map<string, number>();
    selectedCandidates.forEach((c) => {
        simulatedLoads.set(c.id, c.activeTicketCount);
    });

    return items.map((item, idx) => {
        let chosen = selectedCandidates[0];
        let minLoad = simulatedLoads.get(chosen.id) ?? 0;

        for (let i = 1; i < selectedCandidates.length; i++) {
            const candidate = selectedCandidates[i];
            const load = simulatedLoads.get(candidate.id) ?? 0;
            if (load < minLoad) {
                minLoad = load;
                chosen = candidate;
            } else if (load === minLoad && i === idx % selectedCandidates.length) {
                chosen = candidate;
            }
        }

        simulatedLoads.set(chosen.id, minLoad + 1);
        return {
            item,
            assigneeId: chosen.id,
            assigneeName: chosen.name,
        };
    });
}

