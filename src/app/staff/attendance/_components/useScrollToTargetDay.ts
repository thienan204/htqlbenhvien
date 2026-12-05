'use client';

import { useCallback, useEffect, useRef } from 'react';

export const ATTENDANCE_SCROLL_TO_DAY_EVENT = 'attendance:scroll-to-day';

interface UseScrollToTargetDayOptions {
    targetDateStr: string;
    ready: boolean;
    monthKey?: string;
}

function getOffsetLeftRelativeToTable(el: HTMLElement): number {
    let offset = 0;
    let current: HTMLElement | null = el;
    while (current && current.tagName !== 'TABLE') {
        offset += current.offsetLeft;
        current = current.offsetParent as HTMLElement | null;
    }
    return offset;
}

function sumStickyWidth(root: HTMLElement, selector: string): number {
    return Array.from(root.querySelectorAll<HTMLElement>(selector)).reduce(
        (total, cell) => total + cell.getBoundingClientRect().width,
        0
    );
}

/**
 * Tự động cuộn ngang bảng Ant Design sao cho cột ngày mục tiêu (Hôm nay / ngày đang chọn)
 * luôn nằm gọn trong vùng hiển thị giữa các cột fixed trái và fixed phải.
 */
export function useScrollToTargetDay({
    targetDateStr,
    ready,
    monthKey,
}: UseScrollToTargetDayOptions) {
    const containerRef = useRef<HTMLDivElement | null>(null);
    const lastScrolledSignatureRef = useRef<string>('');

    const scrollToDay = useCallback((dateStr: string, forceCenter = false, smooth = false) => {
        const rootEl = containerRef.current;
        if (!rootEl) return false;

        const scrollContainer =
            rootEl.querySelector<HTMLElement>('.attendance-matrix-table .ant-table-body') ||
            rootEl.querySelector<HTMLElement>('.attendance-matrix-table .ant-table-content');
        if (!scrollContainer) return false;

        const headerScope =
            rootEl.querySelector<HTMLElement>('.attendance-matrix-table .ant-table-header') ||
            scrollContainer;

        const dayMarker = headerScope.querySelector<HTMLElement>(
            `[data-attendance-day="${dateStr}"]`
        );
        const th = dayMarker?.closest('th') as HTMLElement | null;
        if (!th || scrollContainer.scrollWidth <= scrollContainer.clientWidth) {
            return false;
        }

        const leftStickyWidth = sumStickyWidth(headerScope, 'thead tr th.ant-table-cell-fix-left');
        const rightStickyWidth = sumStickyWidth(headerScope, 'thead tr th.ant-table-cell-fix-right');
        const middleWidth = Math.max(
            0,
            scrollContainer.clientWidth - leftStickyWidth - rightStickyWidth
        );

        const thStart = getOffsetLeftRelativeToTable(th);
        const thWidth = th.offsetWidth || 42;
        const thEnd = thStart + thWidth;

        const visibleStart = scrollContainer.scrollLeft + leftStickyWidth;
        const visibleEnd = scrollContainer.scrollLeft + scrollContainer.clientWidth - rightStickyWidth;

        // Nếu cột ngày đang nằm trọn trong vùng hiển thị ở giữa thì không cần giật thanh cuộn
        if (!forceCenter && middleWidth > thWidth && thStart >= visibleStart + 4 && thEnd <= visibleEnd - 4) {
            return true;
        }

        const preferredMiddleOffset = Math.max(0, middleWidth * 0.58 - thWidth / 2);
        const maxScrollLeft = Math.max(0, scrollContainer.scrollWidth - scrollContainer.clientWidth);
        const nextScrollLeft = Math.min(
            maxScrollLeft,
            Math.max(0, thStart - leftStickyWidth - preferredMiddleOffset)
        );

        scrollContainer.scrollTo({
            left: nextScrollLeft,
            behavior: smooth ? 'smooth' : 'auto',
        });

        if (headerScope !== scrollContainer) {
            headerScope.scrollLeft = nextScrollLeft;
        }

        return true;
    }, []);

    useEffect(() => {
        if (!ready || !targetDateStr) return;

        const signature = `${monthKey || ''}_${targetDateStr}`;
        if (lastScrolledSignatureRef.current === signature) return;

        let rafId = 0;
        let retryTimer: ReturnType<typeof setTimeout> | undefined;

        const runAttempt = (attempt = 0) => {
            const done = scrollToDay(targetDateStr, false, false);
            if (done) {
                lastScrolledSignatureRef.current = signature;
                return;
            }
            if (attempt < 4) {
                retryTimer = setTimeout(() => {
                    rafId = requestAnimationFrame(() => runAttempt(attempt + 1));
                }, 80);
            }
        };

        rafId = requestAnimationFrame(() => runAttempt(0));

        return () => {
            cancelAnimationFrame(rafId);
            if (retryTimer) clearTimeout(retryTimer);
        };
    }, [ready, targetDateStr, monthKey, scrollToDay]);

    useEffect(() => {
        const handleForceScroll = (event: Event) => {
            const customEvent = event as CustomEvent<{ dateStr?: string }>;
            const dateStr = customEvent.detail?.dateStr || targetDateStr;
            if (!dateStr) return;

            requestAnimationFrame(() => {
                setTimeout(() => {
                    scrollToDay(dateStr, true, true);
                    lastScrolledSignatureRef.current = `${monthKey || ''}_${dateStr}`;
                }, 40);
            });
        };

        window.addEventListener(ATTENDANCE_SCROLL_TO_DAY_EVENT, handleForceScroll);
        return () => {
            window.removeEventListener(ATTENDANCE_SCROLL_TO_DAY_EVENT, handleForceScroll);
        };
    }, [targetDateStr, monthKey, scrollToDay]);

    return { containerRef, scrollToDay };
}

