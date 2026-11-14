/**
 * 규정 목록의 전체 조문 검색 — 검색을 처음 할 때 규정마다 "오늘 시행 중인 버전"을 한 번 불러 둔다.
 * 본문은 규정 보기 화면(ViewTab)과 같은 기준(그 확정본 + 정정 반영)이라 보이는 글과 검색 대상이 같다.
 * 초안은 넣지 않는다(일반 직원은 확정본만 볼 수 있다 — 누구에게나 같은 결과).
 *
 * 최신성(2026-11-15):
 *  - 불러 둔 결과의 기준 = 기관 + 볼 수 있는 규정 목록(권한에 따라 다름) + 각 규정의 확정본·연혁·정정 순번 + KST 오늘 날짜.
 *    기준이 바뀌면 이전 결과를 바로 지우고, 다음 검색에서 새로 받는다.
 *  - 자정이 지나거나(시행일이 바뀌는 날) 탭을 다시 열었을 때 날짜가 바뀌었으면 다시 받는다.
 *  - 늦게 도착한 이전 요청의 결과는 버린다(요청 순서가 뒤바뀌어도 최신 결과를 덮어쓰지 않게).
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { collection, getDocs, orderBy, query, where } from 'firebase/firestore';
import { db } from '../../lib/firebase';
import { todayKST } from '../../../shared/regulation';
import { loadCurrentArticles, type CommitMeta, type RegulationMeta } from '../../lib/regulationData';
import { errorMessage } from '../../lib/callables';
import type { SearchSource } from '../../lib/regulationSearch';
import { effectiveMetaAt } from './tabs/useVersionView';

async function loadCurrent(orgId: string, reg: RegulationMeta, today: string): Promise<SearchSource> {
    const snap = await getDocs(query(collection(db, `organizations/${orgId}/regulations/${reg.id}/commits`), where('status', '==', 'COMMITTED'), orderBy('sequence')));
    const commits = snap.docs.map((d) => d.data() as CommitMeta);
    const effective = effectiveMetaAt(commits, today);
    if (!effective) return { regId: reg.id, regName: reg.name, rows: [] };
    // 오늘 시행 중인 확정본 하나와 그 정정만 읽는다 — 검색은 연혁 표기·삭제 행을 쓰지 않는다
    return { regId: reg.id, regName: reg.name, rows: await loadCurrentArticles(orgId, reg.id, effective) };
}

/** 불러 둔 결과의 기준 열쇠(날짜 제외) — 기관·규정 목록·확정본·연혁·정정이 바뀌면 달라진다 */
export function searchSourceKey(orgId: string | null, regs: readonly RegulationMeta[]): string {
    return `${orgId ?? ''}#` + regs.map((r) => `${r.id}:${r.headCommitId ?? ''}:${r.historyVersion ?? 0}:${r.correctionSeq ?? 0}`).join('|');
}

/** 다음 KST 자정까지 남은 시간(ms) */
export function msUntilNextKstMidnight(now = Date.now()): number {
    const kst = now + 9 * 3600_000;
    const next = Math.floor(kst / 86_400_000 + 1) * 86_400_000;
    return next - kst;
}

export function useRegulationSearchSources(orgId: string | null, regs: RegulationMeta[]) {
    const [sources, setSources] = useState<SearchSource[] | null>(null);
    /** 본문을 불러오지 못한 규정 이름 — 나머지 규정은 그대로 검색한다 */
    const [failed, setFailed] = useState<string[]>([]);
    const [loading, setLoading] = useState(false);
    const [error, setError] = useState('');
    const base = searchSourceKey(orgId, regs);
    /** 지금 불러 둔(또는 불러오는 중인) 결과의 열쇠 = base@날짜 */
    const started = useRef<string | null>(null);
    /** 마지막 요청 번호 — 이보다 앞선 요청의 응답은 버린다 */
    const seq = useRef(0);
    const regsRef = useRef(regs);
    regsRef.current = regs;

    const load = useCallback(
        (force = false) => {
            if (!orgId) return;
            const today = todayKST();
            const key = `${base}@${today}`;
            if (!force && started.current === key) return;
            started.current = key;
            const my = ++seq.current;
            setLoading(true);
            setError('');
            const list = regsRef.current;
            // 규정 하나가 깨져도(해시 불일치 등) 나머지는 검색되게 규정마다 따로 받는다
            Promise.all(
                list.map((r) =>
                    r.headCommitId
                        ? loadCurrent(orgId, r, today).catch(() => ({ regId: r.id, regName: r.name, rows: [], failed: true as const }))
                        : Promise.resolve({ regId: r.id, regName: r.name, rows: [] }),
                ),
            )
                .then((s) => {
                    if (my !== seq.current) return; // 그 사이 새 요청이 나갔다 — 오래된 결과
                    setSources(s);
                    const bad = s.filter((x) => 'failed' in x).map((x) => x.regName);
                    setFailed(bad);
                    // 실패가 있으면 표시를 풀어 다음 검색 때 다시 받는다(2026-11-14)
                    if (bad.length) started.current = null;
                })
                .catch((e) => {
                    if (my !== seq.current) return;
                    started.current = null;
                    setError(errorMessage(e));
                })
                .finally(() => {
                    if (my === seq.current) setLoading(false);
                });
        },
        [orgId, base],
    );

    const ensure = useCallback(() => load(false), [load]);

    const loadedRef = useRef(false);
    loadedRef.current = sources !== null || loading;

    // 기관·권한(볼 수 있는 규정)·확정본·정정이 바뀌면 이전 결과를 바로 지운다.
    // 이미 검색 중이던 화면이면 새 기준으로 곧바로 다시 받는다(처음 그릴 때는 받지 않는다 — 검색할 때 받는다)
    const firstBase = useRef(true);
    useEffect(() => {
        if (firstBase.current) {
            firstBase.current = false;
            return;
        }
        const wasLoaded = loadedRef.current;
        seq.current++;
        started.current = null;
        setSources(null);
        setFailed([]);
        setError('');
        setLoading(false);
        if (wasLoaded) load(true);
    }, [base, load]);

    // 날짜가 바뀌면(자정·탭 다시 열기) 이미 불러 둔 결과를 그날 기준으로 다시 받는다
    useEffect(() => {
        const refreshIfDayChanged = () => {
            if (!loadedRef.current || !started.current) return;
            if (!started.current.endsWith(`@${todayKST()}`)) load(true);
        };
        const onVisible = () => document.visibilityState === 'visible' && refreshIfDayChanged();
        document.addEventListener('visibilitychange', onVisible);
        let timer: ReturnType<typeof setTimeout>;
        const arm = () => {
            timer = setTimeout(() => {
                refreshIfDayChanged();
                arm();
            }, msUntilNextKstMidnight() + 1000);
        };
        arm();
        return () => {
            document.removeEventListener('visibilitychange', onVisible);
            clearTimeout(timer);
        };
    }, [load]);

    return { sources, failed, loading, error, ensure };
}
