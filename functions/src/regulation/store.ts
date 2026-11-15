/**
 * 규정 저장소 — 읽기(상태 적재)와 원자적 쓰기(설계 04 D-4 "새 리비전을 쓰고 포인터를 바꾼다").
 *
 * ## 쓰기 절차
 * 1. 상태 적재 (트랜잭션 밖) — 규정 문서를 먼저 읽고 그 값을 guard로 기억
 * 2. shared 엔진으로 결과 계산 (순수 함수)
 * 3. 큰 데이터(초안 리비전·커밋 스냅샷 묶음)를 **아직 아무도 가리키지 않는 경로**에 쓴다
 * 4. 트랜잭션: 규정 문서를 다시 읽어 guard와 같은지 확인 → 포인터·head 갱신
 *    다르면 그 사이 다른 요청이 저장한 것 → CONFLICT. 3에서 쓴 묶음은 고아가 되어 정리 배치가 지운다
 *
 * 모든 쓰기가 규정 문서를 거치므로 같은 규정에 대한 경쟁 요청은 하나만 성공한다(TX-02).
 */
import { FieldValue, Timestamp, type DocumentReference, type Transaction } from "firebase-admin/firestore";
import { HttpsError } from "firebase-functions/v2/https";
import { db } from "../core/firebase";
import { encodeChunks, decodeChunks, ChunkCorruptedError, type ChunkDoc } from "./chunks";
import { guardOf, type ActorStamp, type CommitDoc, type RegulationDoc, type RegulationGuard } from "./types";
import {
    hashArticles,
    contentBytes,
    type Article,
    type CommitChange,
    type CommitRecord,
    type CorrectionRecord,
    type PreservedHistoryRecord,
    type SpecialHistoryRecord,
    type RegulationState,
    type NewCommit,
} from "../../../shared/regulation";

/** 배치 하나에 넣는 묶음 수 — 묶음 900KB × 8 ≈ 7.2MB (요청 크기 한도 안쪽) */
const CHUNKS_PER_BATCH = 8;

export const regRef = (orgId: string, regId: string) => db.doc(`organizations/${orgId}/regulations/${regId}`);

export async function getRegulation(orgId: string, regId: string): Promise<{ ref: DocumentReference; reg: RegulationDoc }> {
    const ref = regRef(orgId, regId);
    const snap = await ref.get();
    if (!snap.exists) throw new HttpsError("not-found", "규정을 찾을 수 없습니다.");
    return { ref, reg: snap.data() as RegulationDoc };
}

async function readChunks<T>(col: FirebaseFirestore.CollectionReference, count: number, label: string): Promise<T[]> {
    const snap = await col.get();
    try {
        return decodeChunks(snap.docs.map((d) => d.data() as ChunkDoc<T>), count, label);
    } catch (e) {
        if (e instanceof ChunkCorruptedError) {
            throw new HttpsError("data-loss", `저장된 데이터가 손상되었습니다(${label}). 관리자에게 백업 복구를 요청하세요.`);
        }
        throw e;
    }
}

export async function loadDraft(ref: DocumentReference, reg: RegulationDoc): Promise<Article[]> {
    const rev = await ref.collection("draftRevisions").doc(reg.draftRevId).get();
    if (!rev.exists) throw new HttpsError("data-loss", "현재 초안 리비전을 찾을 수 없습니다.");
    const rows = await readChunks<Article>(rev.ref.collection("chunks"), rev.get("chunkCount"), "초안");
    if ((await hashArticles(rows)) !== reg.draftHash) {
        throw new HttpsError("data-loss", "초안 데이터의 해시가 맞지 않습니다. 관리자에게 백업 복구를 요청하세요.");
    }
    return rows;
}

/** 확정본들 — maxSequence를 주면 그 순번까지만(특정 버전 보기에 그 뒤 이력은 필요 없다) */
export async function loadCommits(ref: DocumentReference, maxSequence?: number): Promise<(CommitRecord & { doc: CommitDoc })[]> {
    let q = ref.collection("commits").where("status", "==", "COMMITTED");
    if (maxSequence !== undefined) q = q.where("sequence", "<=", maxSequence);
    const snap = await q.orderBy("sequence").get();
    return Promise.all(
        snap.docs.map(async (d) => {
            const doc = d.data() as CommitDoc;
            const [snapshot, changes] = await Promise.all([
                readChunks<Article>(d.ref.collection("snapshotChunks"), doc.snapshotChunkCount, `${doc.version} 스냅샷`),
                readChunks<CommitChange>(d.ref.collection("changeChunks"), doc.changeChunkCount, `${doc.version} 변경 이력`),
            ]);
            if ((await hashArticles(snapshot)) !== doc.dataHash) {
                throw new HttpsError("data-loss", `${doc.version} 스냅샷의 해시가 맞지 않습니다. 관리자에게 백업 복구를 요청하세요.`);
            }
            return {
                id: doc.id,
                sequence: doc.sequence,
                version: doc.version,
                approved: doc.approved,
                effective: doc.effective,
                reason: doc.reason,
                mode: doc.mode,
                snapshot,
                changes,
                doc,
            };
        }),
    );
}

/**
 * 초안만 읽는다 — 조문 저장·삭제·가져오기처럼 확정 이력이 필요 없는 작업용(2026-11-15).
 * loadState는 확정본마다 스냅샷·변경 이력 조각을 모두 읽어(확정 N건이면 약 3N+α번) 초안 저장마다 이력 전체를 읽었다.
 * 초안 해시 검증(loadDraft)은 그대로 하고, 충돌 검사는 호출자가 초안 해시(expectedHash·guard)로 한다.
 */
export async function loadDraftState(orgId: string, regId: string, ref: DocumentReference, reg: RegulationDoc): Promise<Pick<RegulationState, "regulationId" | "draft">> {
    return { regulationId: `${orgId}/${regId}`, draft: await loadDraft(ref, reg) };
}

/**
 * 특정 확정본 보기(getVersionView)에 필요한 이력만 — 초안은 읽지 않고, 그 버전 이후 확정본도 읽지 않는다(2026-11-15).
 */
export async function loadHistoryUpTo(ref: DocumentReference, maxSequence: number) {
    const [commits, corr, special, preserved] = await Promise.all([
        loadCommits(ref, maxSequence),
        ref.collection("corrections").orderBy("seq").get(),
        ref.collection("specialHistory").get(),
        ref.collection("preservedHistory").get(),
    ]);
    return {
        commits,
        corrections: corr.docs.map((d) => d.data() as CorrectionRecord),
        specialHistory: special.docs.map((d) => d.data() as SpecialHistoryRecord),
        preservedHistory: preserved.docs.map((d) => d.data() as PreservedHistoryRecord),
    };
}

export async function loadState(orgId: string, regId: string, ref: DocumentReference, reg: RegulationDoc): Promise<RegulationState> {
    const [draft, commits, corr, special, preserved] = await Promise.all([
        loadDraft(ref, reg),
        loadCommits(ref),
        ref.collection("corrections").orderBy("seq").get(),
        ref.collection("specialHistory").get(),
        ref.collection("preservedHistory").get(),
    ]);
    return {
        regulationId: `${orgId}/${regId}`,
        draft,
        commits,
        corrections: corr.docs.map((d) => d.data() as CorrectionRecord),
        specialHistory: special.docs.map((d) => d.data() as SpecialHistoryRecord),
        preservedHistory: preserved.docs.map((d) => d.data() as PreservedHistoryRecord),
    };
}

async function writeChunks<T>(col: FirebaseFirestore.CollectionReference, chunks: ChunkDoc<T>[]): Promise<void> {
    for (let i = 0; i < chunks.length; i += CHUNKS_PER_BATCH) {
        const batch = db.batch();
        for (const c of chunks.slice(i, i + CHUNKS_PER_BATCH)) batch.set(col.doc(String(c.index).padStart(4, "0")), c);
        await batch.commit();
    }
}

export interface PendingRevision {
    revId: string;
    hash: string;
    count: number;
    bytes: number;
}

/** 새 초안 리비전을 pending 상태로 쓴다 (아직 포인터가 가리키지 않음) */
export async function writeDraftRevision(
    ref: DocumentReference,
    rows: readonly Article[],
    reason: string,
    actor: ActorStamp,
): Promise<PendingRevision> {
    const revRef = ref.collection("draftRevisions").doc();
    const chunks = encodeChunks(rows);
    const hash = await hashArticles(rows);
    const bytes = contentBytes(rows);
    await revRef.set({
        state: "pending",
        hash,
        count: rows.length,
        chunkCount: chunks.length,
        byteSize: bytes,
        reason,
        createdAt: FieldValue.serverTimestamp(),
        createdBy: actor,
    });
    await writeChunks(revRef.collection("chunks"), chunks);
    return { revId: revRef.id, hash, count: rows.length, bytes };
}

const sameGuard = (a: RegulationGuard, b: RegulationGuard) =>
    a.draftRevId === b.draftRevId && a.headCommitId === b.headCommitId && a.correctionSeq === b.correctionSeq && a.historyVersion === b.historyVersion;

/**
 * 규정 문서가 읽었을 때와 그대로일 때만 fn을 실행하는 트랜잭션.
 * 다르면 CONFLICT(aborted) — 화면은 "다른 화면에서 변경됨, 새로고침"을 안내한다.
 */
export async function guardedUpdate<R>(
    ref: DocumentReference,
    guard: RegulationGuard,
    fn: (tx: Transaction, reg: RegulationDoc) => R,
): Promise<R> {
    return db.runTransaction(async (tx) => {
        const snap = await tx.get(ref);
        if (!snap.exists) throw new HttpsError("not-found", "규정을 찾을 수 없습니다.");
        const reg = snap.data() as RegulationDoc;
        if (!sameGuard(guardOf(reg), guard)) {
            throw new HttpsError("aborted", "다른 화면에서 규정이 변경되었습니다. 새로고침한 뒤 다시 시도하세요.", { code: "STATE_CHANGED" });
        }
        return fn(tx, reg);
    });
}

/** 초안 포인터를 새 리비전으로 바꾸는 갱신 내용 (트랜잭션 안에서 사용) */
export function draftPointerUpdate(tx: Transaction, ref: DocumentReference, reg: RegulationDoc, rev: PendingRevision, actor: ActorStamp) {
    tx.update(ref.collection("draftRevisions").doc(rev.revId), { state: "active" });
    tx.update(ref.collection("draftRevisions").doc(reg.draftRevId), { state: "superseded" });
    return {
        draftRevId: rev.revId,
        draftHash: rev.hash,
        draftCount: rev.count,
        contentBytes: rev.bytes,
        updatedAt: FieldValue.serverTimestamp(),
        updatedBy: actor,
    };
}

/** 커밋 본문(스냅샷·변경)을 PREPARING 상태로 쓰고 다시 읽어 검증한다 (COMMIT-02) */
export async function writePreparedCommit(ref: DocumentReference, commit: NewCommit, actor: ActorStamp): Promise<DocumentReference> {
    const cRef = ref.collection("commits").doc(commit.id);
    const snapChunks = encodeChunks(commit.snapshot);
    const changeChunks = encodeChunks(commit.changes);
    const doc: Omit<CommitDoc, "createdAt"> & { createdAt: FieldValue } = {
        id: commit.id,
        sequence: commit.sequence,
        version: commit.version,
        status: "PREPARING",
        mode: commit.mode,
        approved: commit.approved,
        effective: commit.effective,
        reason: commit.reason,
        basis: commit.basis,
        source: commit.source,
        changeCount: commit.changeCount,
        changeSummary: commit.changeSummary,
        dataHash: commit.dataHash,
        baseCommitId: commit.baseCommitId,
        baseSnapshotHash: commit.baseSnapshotHash,
        draftHash: commit.draftHash,
        snapshotChunkCount: snapChunks.length,
        changeChunkCount: changeChunks.length,
        createdAt: FieldValue.serverTimestamp(),
        createdBy: actor,
        error: null,
    };
    await cRef.create(doc); // 같은 ID가 이미 있으면 실패 — 재전송 중복 방지
    await writeChunks(cRef.collection("snapshotChunks"), snapChunks);
    await writeChunks(cRef.collection("changeChunks"), changeChunks);

    // 재조회 검증
    const back = await readChunks<Article>(cRef.collection("snapshotChunks"), snapChunks.length, `${commit.version} 스냅샷`);
    if ((await hashArticles(back)) !== commit.dataHash) {
        await markCommitFailed(cRef, "스냅샷 재조회 해시 불일치");
        throw new HttpsError("internal", "확정본 저장 검증에 실패했습니다. 다시 시도하세요.");
    }
    return cRef;
}

export async function markCommitFailed(cRef: DocumentReference, error: string): Promise<void> {
    try {
        await cRef.update({ status: "FAILED", error });
    } catch {
        // 실패 표시 자체가 실패해도 PREPARING은 조회에서 제외되므로 공식 데이터에 영향 없음
    }
}

export const nowStamp = () => Timestamp.now();
