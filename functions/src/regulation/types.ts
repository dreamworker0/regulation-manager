/**
 * Firestore 문서 모양 — 설계 04 §3.
 */
import type { Abolition, AbolitionLogEntry } from "../../../shared/regulation";
import type { Timestamp } from "firebase-admin/firestore";

export interface ActorStamp {
    uid: string;
    name: string;
    email?: string;
}

/** organizations/{orgId}/regulations/{regId} — 규정 메타 + 동시성 기준점 (설계 D-5) */
export interface RegulationDoc {
    orgId: string;
    name: string;
    nameRevision: number;
    /** deleting — deleteRegulation이 지우는 중(중간에 실패하면 이 상태로 남고, 다시 누르면 이어서 지운다) */
    status: "active" | "archived" | "deleting";
    editorUids: string[];
    editorsRevision: number;
    /** 공개 범위 — 없으면 'all'(전체 직원). 'restricted'면 기관관리자·편집자·viewerUids만 본문을 본다 */
    visibility?: "all" | "restricted";
    viewerUids?: string[];
    viewersRevision?: number;
    sortOrder: number;
    draftRevId: string;
    draftHash: string;
    draftCount: number;
    contentBytes: number;
    headCommitId: string | null;
    headSequence: number;
    headEffective: string | null;
    headSnapshotHash: string | null;
    baselineDone: boolean;
    correctionSeq: number;
    historyVersion: number;
    restoredFrom: { backupId: string; sourceRegId: string } | null;
    /** 연습용 규정 — 만든 사람만 보고(공개 범위 restricted), 확정했어도 지울 수 있으며 30일 뒤 자동 삭제 */
    practice?: boolean;
    /** 폐지(2026-11-15) — 있으면 폐지일부터 효력 없음, 폐지일 전이면 폐지 예정(취소 가능). shared/regulation/abolition.ts */
    abolition?: Abolition | null;
    /** 폐지·폐지 취소 기록(지우지 않음) */
    abolitionLog?: AbolitionLogEntry[];
    practiceOwnerUid?: string;
    createdAt: Timestamp;
    updatedAt: Timestamp;
    updatedBy: ActorStamp;
}

export type CommitStatus = "PREPARING" | "COMMITTED" | "FAILED";

/** commits/{commitId} — 스냅샷·변경 본문은 하위 묶음 컬렉션 */
export interface CommitDoc {
    id: string;
    sequence: number;
    version: string;
    status: CommitStatus;
    mode: "AMENDMENT" | "BASELINE";
    approved: string;
    effective: string;
    reason: string;
    basis: string;
    source: string;
    changeCount: number;
    changeSummary: { added: number; modified: number; deleted: number; moved: number; total: number };
    dataHash: string;
    baseCommitId: string | null;
    baseSnapshotHash: string | null;
    draftHash: string;
    snapshotChunkCount: number;
    changeChunkCount: number;
    createdAt: Timestamp;
    createdBy: ActorStamp;
    error: string | null;
}

/** 쓰기 트랜잭션에서 "읽었을 때와 그대로인지" 비교하는 규정 문서 값 */
export interface RegulationGuard {
    draftRevId: string;
    headCommitId: string | null;
    correctionSeq: number;
    historyVersion: number;
}

export const guardOf = (r: RegulationDoc): RegulationGuard => ({
    draftRevId: r.draftRevId,
    headCommitId: r.headCommitId ?? null,
    correctionSeq: r.correctionSeq ?? 0,
    historyVersion: r.historyVersion ?? 0,
});
