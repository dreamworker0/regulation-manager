/**
 * 규정 데이터 읽기 — Firestore 직접 구독(설계 04 §4 "읽기는 callable이 아니라 직접").
 * 쓰기는 모두 callables.ts의 callFn으로 Cloud Functions를 부른다.
 *
 * 묶음(chunk) 문서는 순번대로 이어 붙이고, 초안·스냅샷은 HASH-01로 다시 계산해
 * 저장된 해시와 맞는지 확인한다(TX-04). 맞지 않으면 손상으로 보고 화면에 쓰지 않는다.
 */
import { useEffect, useState } from 'react';
import { collection, doc, getDoc, getDocs, onSnapshot, orderBy, query, where, type Timestamp } from 'firebase/firestore';
import { db } from './firebase';
import { DataCorruptedError, joinChunks, type StoredChunk } from './chunkJoin';

export { DataCorruptedError };
import {
    applyCorrections,
    compareOrderId,
    versionViewNeeds,
    type HistorySources,
    hashArticles,
    type Article,
    type CommitChange,
    type CommitRecord,
    type CorrectionRecord,
    type SpecialHistoryRecord,
    type PreservedHistoryRecord,
    type Abolition,
    type AbolitionLogEntry,
} from '../../shared/regulation';

export interface RegulationMeta {
    id: string;
    orgId: string;
    name: string;
    nameRevision: number;
    status: 'active' | 'archived';
    editorUids: string[];
    editorsRevision: number;
    /** 공개 범위 — 없으면 전체 직원. 'restricted'면 기관관리자·편집자·viewerUids만 본문을 본다 */
    visibility?: 'all' | 'restricted';
    viewerUids?: string[];
    viewersRevision?: number;
    /** 연습용 규정 — 만든 사람에게만 목록에 보이고 통계·검색에서 빠진다 */
    practice?: boolean;
    practiceOwnerUid?: string;
    /** 폐지(2026-11-15) — 폐지일부터 효력 없음, 그 전이면 폐지 예정 */
    abolition?: Abolition | null;
    abolitionLog?: AbolitionLogEntry[];
    sortOrder: number;
    draftRevId: string;
    draftHash: string;
    draftCount: number;
    headCommitId: string | null;
    headSequence: number;
    headEffective: string | null;
    headSnapshotHash: string | null;
    baselineDone: boolean;
    correctionSeq: number;
    historyVersion: number;
    updatedAt?: Timestamp;
}

export interface CommitMeta {
    id: string;
    sequence: number;
    version: string;
    status: string;
    mode: 'AMENDMENT' | 'BASELINE';
    approved: string;
    effective: string;
    reason: string;
    basis: string;
    source: string;
    changeCount: number;
    changeSummary: { added: number; modified: number; deleted: number; moved: number; total: number };
    dataHash: string;
    snapshotChunkCount: number;
    changeChunkCount: number;
    createdBy?: { uid: string; name: string };
    createdAt?: Timestamp;
}


export { canViewRegulation, isOthersPractice } from './regulationAccess';

const regPath = (orgId: string, regId: string) => `organizations/${orgId}/regulations/${regId}`;

export function useRegulationList(orgId: string | null) {
    const [list, setList] = useState<RegulationMeta[] | null>(null);
    const [error, setError] = useState<string | null>(null);
    useEffect(() => {
        if (!orgId) return;
        return onSnapshot(
            query(collection(db, `organizations/${orgId}/regulations`), orderBy('sortOrder')),
            (s) => setList(s.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<RegulationMeta, 'id'>) }))),
            (e) => setError(e.message),
        );
    }, [orgId]);
    return { list, error };
}

export function useRegulation(orgId: string | null, regId: string | undefined) {
    const [reg, setReg] = useState<RegulationMeta | null | undefined>(undefined);
    useEffect(() => {
        if (!orgId || !regId) return;
        return onSnapshot(
            doc(db, regPath(orgId, regId)),
            (s) => setReg(s.exists() ? { id: s.id, ...(s.data() as Omit<RegulationMeta, 'id'>) } : null),
            () => setReg(null),
        );
    }, [orgId, regId]);
    return reg;
}

/**
 * 확정본 목록(메타) — COMMITTED만, 확정 순서대로.
 * 구독 오류는 빈 목록과 구분해 error로 돌려준다 — 빈 목록이면 화면이 '확정본 없음'·'기준본 이관'을 보여 주기 때문이다.
 */
export function useCommits(orgId: string | null, regId: string | undefined) {
    const [commits, setCommits] = useState<CommitMeta[] | null>(null);
    const [error, setError] = useState<string | null>(null);
    useEffect(() => {
        if (!orgId || !regId) return;
        return onSnapshot(
            query(collection(db, `${regPath(orgId, regId)}/commits`), where('status', '==', 'COMMITTED'), orderBy('sequence')),
            (s) => {
                setError(null);
                setCommits(s.docs.map((d) => d.data() as CommitMeta));
            },
            (e) => setError(e.message),
        );
    }, [orgId, regId]);
    return { commits, error };
}

async function readChunks<T>(path: string, count: number): Promise<T[]> {
    const s = await getDocs(collection(db, path));
    return joinChunks(s.docs.map((d) => d.data() as StoredChunk<T>), count);
}

export async function loadDraft(orgId: string, reg: RegulationMeta): Promise<Article[]> {
    const base = `${regPath(orgId, reg.id)}/draftRevisions/${reg.draftRevId}`;
    const rev = await getDoc(doc(db, base));
    if (!rev.exists()) throw new DataCorruptedError('현재 초안을 찾을 수 없습니다. 새로고침 후 다시 시도하세요.');
    const chunkCount = (rev.data().chunkCount as number | undefined) ?? 1;
    const rows = await readChunks<Article>(`${base}/chunks`, chunkCount);
    if ((await hashArticles(rows)) !== reg.draftHash) {
        throw new DataCorruptedError('초안 데이터의 해시가 맞지 않습니다. 새로고침 후에도 같으면 관리자에게 알려주세요.');
    }
    return rows;
}

/**
 * 확정본은 불변이라 캐시한다 — 본문(스냅샷)과 변경 이력을 따로 캐시해, 필요한 조각만 읽을 수 있게 한다(2026-11-15).
 * 오래 열어 둬도 메모리가 끝없이 늘지 않게 최근 것만(먼저 넣은 것부터 버림)
 */
const COMMIT_CACHE_MAX = 60;
const snapshotCache = new Map<string, Article[]>();
const changeCache = new Map<string, CommitChange[]>();

/** 로그아웃·계정 전환 때 비운다 — 다음 계정이 이전 계정이 읽은 규정 본문을 캐시로 보지 않게 */
export function clearCommitCache() {
    snapshotCache.clear();
    changeCache.clear();
}

function remember<T>(cache: Map<string, T>, key: string, value: T) {
    cache.set(key, value);
    while (cache.size > COMMIT_CACHE_MAX) cache.delete(cache.keys().next().value!);
}

/** 확정본 본문 — 해시(HASH-01)까지 확인한다 */
export async function loadCommitSnapshot(orgId: string, regId: string, meta: CommitMeta): Promise<Article[]> {
    const key = `${orgId}/${regId}/${meta.id}`;
    const hit = snapshotCache.get(key);
    if (hit) return hit;
    const snapshot = await readChunks<Article>(`${regPath(orgId, regId)}/commits/${meta.id}/snapshotChunks`, meta.snapshotChunkCount);
    if ((await hashArticles(snapshot)) !== meta.dataHash) {
        throw new DataCorruptedError(`${meta.version} 스냅샷의 해시가 맞지 않습니다. 관리자에게 백업 복구를 요청하세요.`);
    }
    remember(snapshotCache, key, snapshot);
    return snapshot;
}

/** 확정본 변경 이력 */
export async function loadCommitChanges(orgId: string, regId: string, meta: CommitMeta): Promise<CommitChange[]> {
    const key = `${orgId}/${regId}/${meta.id}`;
    const hit = changeCache.get(key);
    if (hit) return hit;
    const changes = await readChunks<CommitChange>(`${regPath(orgId, regId)}/commits/${meta.id}/changeChunks`, meta.changeChunkCount);
    remember(changeCache, key, changes);
    return changes;
}

const recordOf = (meta: CommitMeta, snapshot: Article[], changes: CommitChange[]): CommitRecord => ({
    id: meta.id,
    sequence: meta.sequence,
    version: meta.version,
    approved: meta.approved,
    effective: meta.effective,
    reason: meta.reason,
    mode: meta.mode,
    snapshot,
    changes,
});

/** 확정본 하나의 스냅샷·변경 이력 (불변이라 캐시해도 된다) */
export async function loadCommitRecord(orgId: string, regId: string, meta: CommitMeta): Promise<CommitRecord> {
    const [snapshot, changes] = await Promise.all([loadCommitSnapshot(orgId, regId, meta), loadCommitChanges(orgId, regId, meta)]);
    return recordOf(meta, snapshot, changes);
}

async function loadSideHistory(orgId: string, regId: string) {
    const base = regPath(orgId, regId);
    const [corr, special, preserved] = await Promise.all([
        getDocs(query(collection(db, `${base}/corrections`), orderBy('seq'))),
        getDocs(collection(db, `${base}/specialHistory`)),
        getDocs(collection(db, `${base}/preservedHistory`)),
    ]);
    return {
        corrections: corr.docs.map((d) => d.data() as CorrectionRecord),
        specialHistory: special.docs.map((d) => d.data() as SpecialHistoryRecord),
        preservedHistory: preserved.docs.map((d) => d.data() as PreservedHistoryRecord),
    };
}

export async function loadHistorySources(orgId: string, regId: string, commits: CommitMeta[]) {
    const [records, side] = await Promise.all([Promise.all(commits.map((c) => loadCommitRecord(orgId, regId, c))), loadSideHistory(orgId, regId)]);
    return { commits: records, ...side };
}

/**
 * 한 확정본의 버전 보기에 필요한 조각만 읽는다(2026-11-15) — versionViewNeeds 참고.
 * 대상 뒤의 확정본, 첫 확정본의 변경 이력(본문만큼 크다), 삭제가 없던 확정본 앞의 본문은 읽지 않는다.
 * 결과로 buildVersionView를 돌리면 모두 읽었을 때와 같다(shared/regulation/__tests__/versionViewNeeds.test.ts).
 */
export async function loadVersionSources(orgId: string, regId: string, commits: CommitMeta[], targetId: string): Promise<HistorySources> {
    const need = versionViewNeeds(commits.map((c) => ({ id: c.id, sequence: c.sequence, deleted: c.changeSummary?.deleted })), targetId);
    const byId = new Map(commits.map((c) => [c.id, c]));
    const [records, side] = await Promise.all([
        Promise.all(
            need.upto.map(async (id) => {
                const meta = byId.get(id)!;
                const [snapshot, changes] = await Promise.all([
                    need.snapshots.has(id) ? loadCommitSnapshot(orgId, regId, meta) : Promise.resolve([]),
                    need.changes.has(id) ? loadCommitChanges(orgId, regId, meta) : Promise.resolve([]),
                ]);
                return recordOf(meta, snapshot, changes);
            }),
        ),
        loadSideHistory(orgId, regId),
    ]);
    return { commits: records, ...side };
}

/**
 * 확정본 하나의 지금 조문(정정 반영) — 연혁 표기가 필요 없는 검색·단순 정정용 경량 로더.
 * 그 확정본의 묶음과 그 확정본에 대한 정정만 읽는다. 결과는 buildVersionView의 (삭제 행이 아닌) 행과 같은 글이다.
 * 예전에는 검색 한 번에 모든 규정의 모든 확정본 묶음과 전체 이력을 내려받았다(2026-11-14 검토).
 */
export async function loadCurrentArticles(orgId: string, regId: string, meta: CommitMeta): Promise<Article[]> {
    const [rec, corr] = await Promise.all([
        loadCommitSnapshot(orgId, regId, meta).then((snapshot) => recordOf(meta, snapshot, [])),
        getDocs(query(collection(db, `${regPath(orgId, regId)}/corrections`), where('commitId', '==', meta.id))),
    ]);
    return applyCorrections(rec, corr.docs.map((d) => d.data() as CorrectionRecord)).sort(compareOrderId);
}

/** 조직 사용자 목록 (편집자 지정용) */
export async function loadOrgUsers(orgId: string) {
    const s = await getDocs(query(collection(db, 'users'), where('organizationId', '==', orgId)));
    return s.docs.map((d) => ({ uid: d.id, ...(d.data() as { name?: string; email?: string; role?: string; status?: string }) }));
}
