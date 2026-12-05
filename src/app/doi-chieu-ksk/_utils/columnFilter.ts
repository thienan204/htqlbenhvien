import type {
    BatchSplitColumnDef,
    BatchSplitGroupPreview,
    BatchSplitMode,
    ColumnConditionRule,
    ColumnFilterSource,
    ExamineeRecord,
    ParsedExamineeDataset,
    ParsedHisDataset,
    RawHisRow,
} from '../_types';
import {
    EMPTY_CELL_SENTINEL,
    matchesConditionRule,
    normalizeCompareKey,
    normalizeUnicodeText,
    parseKeywordList,
} from './excelParser';

export { EMPTY_CELL_SENTINEL, matchesConditionRule, parseKeywordList };

function getCellText(
    rawCells: Record<string, string | number | null>,
    columnName: string
): string {
    const val = rawCells[columnName];
    if (val === null || val === undefined) return '';
    return normalizeUnicodeText(val);
}

export function getUniqueColumnValues(
    source: ColumnFilterSource,
    columnName: string,
    hisDataset: ParsedHisDataset | null,
    examineeDataset: ParsedExamineeDataset | null
): { value: string; label: string; count: number }[] {
    if (!columnName) return [];
    const counts = new Map<string, { display: string; count: number }>();

    const recordValue = (rawVal: string) => {
        const key = rawVal === '' ? EMPTY_CELL_SENTINEL : normalizeCompareKey(rawVal);
        const existing = counts.get(key);
        if (existing) {
            existing.count += 1;
        } else {
            counts.set(key, {
                display: rawVal === '' ? '(Trống)' : rawVal,
                count: 1,
            });
        }
    };

    if (source === 'HIS' && hisDataset) {
        for (const r of hisDataset.rows) {
            recordValue(getCellText(r.rawCells, columnName));
        }
    } else if (source === 'EXAMINEE' && examineeDataset) {
        for (const ex of examineeDataset.rows) {
            recordValue(getCellText(ex.rawCells, columnName));
        }
    }

    return Array.from(counts.entries())
        .map(([normKey, info]) => ({
            value: normKey === EMPTY_CELL_SENTINEL ? EMPTY_CELL_SENTINEL : info.display,
            label: `${info.display} (${info.count})`,
            count: info.count,
        }))
        .sort((a, b) => b.count - a.count || a.label.localeCompare(b.label, 'vi'));
}

function getPatientKeyFromHisRow(
    r: RawHisRow,
    groupPatientBy: 'MA_BENH_NHAN' | 'MA_BENH_AN'
): string {
    if (groupPatientBy === 'MA_BENH_AN' && r.maBenhAn) {
        return `BA:${normalizeCompareKey(r.maBenhAn)}`;
    }
    if (r.maBenhNhan) {
        return `BN:${normalizeCompareKey(r.maBenhNhan)}`;
    }
    if (r.maBenhAn) {
        return `BA:${normalizeCompareKey(r.maBenhAn)}`;
    }
    return `NAME:${normalizeCompareKey(r.hoTen)}|${r.ngaySinh}`;
}

function getPatientKeyFromExaminee(
    ex: ExamineeRecord,
    hisRows: RawHisRow[]
): Set<string> {
    const tokens = new Set<string>();
    if (ex.maBenhNhan) tokens.add(`BN:${normalizeCompareKey(ex.maBenhNhan)}`);
    if (ex.maBenhAn) tokens.add(`BA:${normalizeCompareKey(ex.maBenhAn)}`);
    if (ex.hoTen) tokens.add(`NAME:${normalizeCompareKey(ex.hoTen)}|${ex.ngaySinh}`);
    if (tokens.size === 0 && hisRows.length === 0) tokens.add(`EX:${ex.id}`);
    return tokens;
}

function filterExamineesToHisRows(
    examinees: ExamineeRecord[],
    hisRows: RawHisRow[]
): ExamineeRecord[] {
    const bnSet = new Set<string>();
    const baSet = new Set<string>();
    const nameSet = new Set<string>();
    const nameOnlySet = new Set<string>();

    for (const r of hisRows) {
        if (r.maBenhNhan) bnSet.add(normalizeCompareKey(r.maBenhNhan));
        if (r.maBenhAn) baSet.add(normalizeCompareKey(r.maBenhAn));
        if (r.hoTen) {
            const n = normalizeCompareKey(r.hoTen);
            nameOnlySet.add(n);
            if (r.ngaySinh) nameSet.add(`${n}|${r.ngaySinh}`);
        }
    }

    return examinees.filter((ex) => {
        if (ex.maBenhNhan && bnSet.has(normalizeCompareKey(ex.maBenhNhan))) return true;
        if (ex.maBenhAn && baSet.has(normalizeCompareKey(ex.maBenhAn))) return true;
        const n = normalizeCompareKey(ex.hoTen);
        if (ex.ngaySinh && nameSet.has(`${n}|${ex.ngaySinh}`)) return true;
        if (!ex.ngaySinh && n && nameOnlySet.has(n)) return true;
        return false;
    });
}

function rebuildHisDataset(
    base: ParsedHisDataset,
    rows: RawHisRow[]
): ParsedHisDataset {
    const deptSet = new Set<string>();
    for (const r of rows) {
        if (r.khoaPhongThucHien) deptSet.add(r.khoaPhongThucHien);
    }
    return {
        ...base,
        rows,
        availablePerformingDepts: Array.from(deptSet).sort(),
    };
}

/**
 * Áp dụng danh sách điều kiện lọc (AND giữa các dòng) lên File HIS và File DS Khám.
 * Đồng bộ bệnh nhân giữa 2 tập để tránh sinh ca "Thiếu 100%" ảo khi chỉ lọc theo cột HIS.
 */
export function applyColumnConditionRules(
    hisDataset: ParsedHisDataset,
    examineeDataset: ParsedExamineeDataset | null,
    rules: ColumnConditionRule[],
    groupPatientBy: 'MA_BENH_NHAN' | 'MA_BENH_AN'
): {
    hisDataset: ParsedHisDataset;
    examineeDataset: ParsedExamineeDataset | null;
} {
    const activeRules = rules.filter((r) => Boolean(r.columnName));
    if (activeRules.length === 0) {
        return { hisDataset, examineeDataset };
    }

    const hisRules = activeRules.filter((r) => r.source === 'HIS');
    const exRules = activeRules.filter((r) => r.source === 'EXAMINEE');

    let filteredHisRows = hisDataset.rows;
    if (hisRules.length > 0) {
        // Filter at patient level if a patient's representative row matches, OR row-level match
        // Matching row-by-row keeps exact HIS lines satisfying all HIS column conditions
        filteredHisRows = hisDataset.rows.filter((r) =>
            hisRules.every((rule) => matchesConditionRule(getCellText(r.rawCells, rule.columnName), rule))
        );
    }

    let filteredExaminees = examineeDataset;
    if (examineeDataset) {
        let nextExRows = examineeDataset.rows;

        if (exRules.length > 0) {
            nextExRows = nextExRows.filter((ex) =>
                exRules.every((rule) =>
                    matchesConditionRule(getCellText(ex.rawCells, rule.columnName), rule)
                )
            );
            // Narrow HIS rows to those examinees when no explicit HIS rule already narrowed further
            if (hisRules.length === 0) {
                const exTokenSet = new Set<string>();
                for (const ex of nextExRows) {
                    for (const t of getPatientKeyFromExaminee(ex, filteredHisRows)) {
                        exTokenSet.add(t);
                    }
                }
                const allowedNames = new Set(nextExRows.map((ex) => normalizeCompareKey(ex.hoTen)).filter(Boolean));
                filteredHisRows = filteredHisRows.filter((r) => {
                    const pKey = getPatientKeyFromHisRow(r, groupPatientBy);
                    if (exTokenSet.has(pKey)) return true;
                    const nameOnly = normalizeCompareKey(r.hoTen);
                    return Boolean(nameOnly && allowedNames.has(nameOnly));
                });
            }
        } else if (hisRules.length > 0) {
            // Only HIS rules were specified: keep examinees matching filtered HIS rows
            nextExRows = filterExamineesToHisRows(nextExRows, filteredHisRows);
        }

        filteredExaminees = {
            ...examineeDataset,
            rows: nextExRows,
        };
    }

    return {
        hisDataset: rebuildHisDataset(hisDataset, filteredHisRows),
        examineeDataset: filteredExaminees,
    };
}

/**
 * Tách dữ liệu thành các nhóm độc lập theo 1 hoặc nhiều cột để xuất mỗi nhóm = 1 file Excel.
 */
export function splitDatasetsIntoBatchGroups(
    hisDataset: ParsedHisDataset,
    examineeDataset: ParsedExamineeDataset | null,
    splitColumns: BatchSplitColumnDef[],
    splitMode: BatchSplitMode,
    keywordText: string,
    includeUnmatchedGroup: boolean,
    groupPatientBy: 'MA_BENH_NHAN' | 'MA_BENH_AN'
): BatchSplitGroupPreview[] {
    const validCols = splitColumns.filter((c) => Boolean(c.columnName));
    if (validCols.length === 0) return [];

    const keywords = splitMode === 'KEYWORD_GROUPS' ? parseKeywordList(keywordText) : [];

    // Decide whether grouping driver is EXAMINEE (if examineeDataset exists & all/any split cols are EXAMINEE)
    const usesExamineeCols = Boolean(
        examineeDataset && validCols.some((c) => c.source === 'EXAMINEE')
    );

    const resolveGroupInfo = (combinedParts: string[]): { key: string; label: string } | null => {
        const joinedLabel = combinedParts.map((p) => p || '(Trống)').join(' - ');
        if (splitMode === 'EXACT_VALUES') {
            return {
                key: normalizeCompareKey(joinedLabel) || EMPTY_CELL_SENTINEL,
                label: joinedLabel,
            };
        }

        // KEYWORD_GROUPS
        if (keywords.length === 0) {
            return {
                key: normalizeCompareKey(joinedLabel) || EMPTY_CELL_SENTINEL,
                label: joinedLabel,
            };
        }
        const normJoined = normalizeCompareKey(combinedParts.join(' '));
        const matchedKw = keywords.find((kw) => normJoined.includes(normalizeCompareKey(kw)));
        if (matchedKw) {
            return {
                key: normalizeCompareKey(matchedKw),
                label: matchedKw,
            };
        }
        if (includeUnmatchedGroup) {
            return {
                key: '__UNMATCHED__',
                label: 'Nhóm còn lại',
            };
        }
        return null;
    };

    const groupsMap = new Map<
        string,
        {
            groupLabel: string;
            hisRows: RawHisRow[];
            patientKeys: Set<string>;
            examineeRows: ExamineeRecord[];
        }
    >();

    if (usesExamineeCols && examineeDataset) {
        const hisCols = validCols.filter((c) => c.source === 'HIS');
        const exCols = validCols.filter((c) => c.source === 'EXAMINEE');

        for (const ex of examineeDataset.rows) {
            const parts = exCols.map((c) => getCellText(ex.rawCells, c.columnName));
            if (hisCols.length > 0) {
                // Fallback: look up first matching HIS row for this examinee if mixed sources
                const matchedHis = hisDataset.rows.find(
                    (r) =>
                        (ex.maBenhAn && normalizeCompareKey(r.maBenhAn) === normalizeCompareKey(ex.maBenhAn)) ||
                        (ex.maBenhNhan && normalizeCompareKey(r.maBenhNhan) === normalizeCompareKey(ex.maBenhNhan)) ||
                        normalizeCompareKey(r.hoTen) === normalizeCompareKey(ex.hoTen)
                );
                for (const hc of hisCols) {
                    parts.push(matchedHis ? getCellText(matchedHis.rawCells, hc.columnName) : '');
                }
            }

            const info = resolveGroupInfo(parts);
            if (!info) continue;
            const entry = groupsMap.get(info.key) || {
                groupLabel: info.label,
                hisRows: [],
                patientKeys: new Set<string>(),
                examineeRows: [],
            };
            entry.examineeRows.push(ex);
            groupsMap.set(info.key, entry);
        }

        return Array.from(groupsMap.entries())
            .map(([groupKey, entry]) => {
                // Match HIS rows for this group's examinees (keep full filtered hisDataset if needed; reconcileEngine handles matching)
                const narrowedHisRows = filterHisRowsForExamineeSubset(
                    hisDataset.rows,
                    entry.examineeRows
                );
                const pKeys = new Set(
                    narrowedHisRows.map((r) => getPatientKeyFromHisRow(r, groupPatientBy))
                );
                return {
                    groupKey,
                    groupLabel: entry.groupLabel,
                    hisRowCount: narrowedHisRows.length,
                    hisPatientCount: pKeys.size,
                    examineeCount: entry.examineeRows.length,
                    dataset: rebuildHisDataset(hisDataset, narrowedHisRows),
                    examineeDataset: {
                        ...examineeDataset,
                        rows: entry.examineeRows,
                    },
                };
            })
            .sort((a, b) => a.groupLabel.localeCompare(b.groupLabel, 'vi'));
    }

    // Primary path: split by HIS column(s), grouped cleanly at PATIENT level so no patient's services are torn apart
    const patientGroups = new Map<string, RawHisRow[]>();
    for (const r of hisDataset.rows) {
        const pKey = getPatientKeyFromHisRow(r, groupPatientBy);
        const list = patientGroups.get(pKey) || [];
        list.push(r);
        patientGroups.set(pKey, list);
    }

    for (const [pKey, pRows] of patientGroups.entries()) {
        const parts = validCols.map((c) => {
            for (const r of pRows) {
                const txt = getCellText(r.rawCells, c.columnName);
                if (txt) return txt;
            }
            return '';
        });

        const info = resolveGroupInfo(parts);
        if (!info) continue;
        const entry = groupsMap.get(info.key) || {
            groupLabel: info.label,
            hisRows: [],
            patientKeys: new Set<string>(),
            examineeRows: [],
        };
        entry.hisRows.push(...pRows);
        entry.patientKeys.add(pKey);
        groupsMap.set(info.key, entry);
    }

    return Array.from(groupsMap.entries())
        .map(([groupKey, entry]) => {
            const matchedExRows = examineeDataset
                ? filterExamineesToHisRows(examineeDataset.rows, entry.hisRows)
                : [];
            return {
                groupKey,
                groupLabel: entry.groupLabel,
                hisRowCount: entry.hisRows.length,
                hisPatientCount: entry.patientKeys.size,
                examineeCount: matchedExRows.length,
                dataset: rebuildHisDataset(hisDataset, entry.hisRows),
                examineeDataset: examineeDataset
                    ? {
                          ...examineeDataset,
                          rows: matchedExRows,
                      }
                    : null,
            };
        })
        .sort((a, b) => a.groupLabel.localeCompare(b.groupLabel, 'vi'));
}

function filterHisRowsForExamineeSubset(
    hisRows: RawHisRow[],
    subset: ExamineeRecord[]
): RawHisRow[] {
    const bnSet = new Set<string>();
    const baSet = new Set<string>();
    const nameSet = new Set<string>();
    const nameOnlySet = new Set<string>();

    for (const ex of subset) {
        if (ex.maBenhNhan) bnSet.add(normalizeCompareKey(ex.maBenhNhan));
        if (ex.maBenhAn) baSet.add(normalizeCompareKey(ex.maBenhAn));
        const n = normalizeCompareKey(ex.hoTen);
        if (n) {
            nameOnlySet.add(n);
            if (ex.ngaySinh) nameSet.add(`${n}|${ex.ngaySinh}`);
        }
    }

    return hisRows.filter((r) => {
        if (r.maBenhNhan && bnSet.has(normalizeCompareKey(r.maBenhNhan))) return true;
        if (r.maBenhAn && baSet.has(normalizeCompareKey(r.maBenhAn))) return true;
        const n = normalizeCompareKey(r.hoTen);
        if (!n) return false;
        if (r.ngaySinh && nameSet.has(`${n}|${r.ngaySinh}`)) return true;
        return nameOnlySet.has(n);
    });
}

