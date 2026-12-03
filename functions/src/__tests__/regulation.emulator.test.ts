/**
 * 규정 callable 통합 테스트 — Firestore 에뮬레이터에서 실제 저장·트랜잭션을 돌린다.
 *
 * 실행: (functions 폴더에서)
 *   npx firebase-tools emulators:exec --only firestore --project demo-regulation "npx jest regulation.emulator --runInBand"
 *
 * 엔진 규칙은 shared/regulation의 vitest가 검증한다. 여기서는 저장 계층이 그 규칙을 지키는지 본다:
 * 묶음 저장·재조회, guard 트랜잭션의 충돌 차단, PREPARING→COMMITTED, 권한, 정정·복원 저장.
 */
process.env.FIRESTORE_EMULATOR_HOST = "127.0.0.1:8080";
process.env.GCLOUD_PROJECT = "demo-regulation";

import { getFirestore } from "firebase-admin/firestore";
import type { CallableRequest } from "firebase-functions/v2/https";
import * as fns from "../regulation/callables";

jest.setTimeout(60_000);

const ORG = "org-a";
const db = () => getFirestore();

type AnyCallable = { run: (req: CallableRequest<unknown>) => Promise<unknown> };
function call<T = Record<string, unknown>>(fn: unknown, data: unknown, who: { uid: string; role?: string; orgId?: string } = ADMIN): Promise<T> {
    const req = {
        data,
        auth: { uid: who.uid, token: { role: who.role ?? "employee", orgId: who.orgId ?? ORG, name: who.uid, email: `${who.uid}@test` } },
        rawRequest: { ip: "127.0.0.1", headers: {} },
        acceptsStreaming: false,
    } as unknown as CallableRequest<unknown>;
    return (fn as AnyCallable).run(req) as Promise<T>;
}
const ADMIN = { uid: "admin-1", role: "admin" };
const EMP = { uid: "emp-1", role: "employee" };
const OTHER_ORG_ADMIN = { uid: "admin-x", role: "admin", orgId: "org-b" };

async function expectCode(p: Promise<unknown>, code: string, detail?: string) {
    try {
        await p;
    } catch (e) {
        const err = e as { code?: string; details?: { code?: string } };
        expect(err.code).toBe(code);
        if (detail) expect(err.details?.code).toBe(detail);
        return;
    }
    throw new Error(`expected ${code}`);
}

const TEXT_FA = `제1장 총칙
제1조(목적) 이 규정은 가온복지관의 운영에 필요한 사항을 정한다. <개정 2020.1.1>
제2조(운영 원칙)
① 복지관은 다음 각 호의 원칙을 준수한다.
1. 이용자의 권리를 존중한다.
가. 이용자의 의견을 듣는다.
2. 개인정보를 보호한다.
② 담당자는 운영 결과를 기록한다.
제2장 프로그램
제1절 운영
제3조(신청) 참여자는 신청서를 제출한다.
제4조(기록) 담당자는 프로그램 운영 결과를 보관한다.
부칙
이 규정은 2025년 2월 1일부터 시행한다.
별표1 신청서
신청인 정보를 작성한다.`;

// shared 파서는 클라이언트에서 돌리는 것이 원칙이지만, 테스트에서는 직접 부른다
import { parseRegulationText } from "../../../shared/regulation";

async function clearAll() {
    await fetch("http://127.0.0.1:8080/emulator/v1/projects/demo-regulation/databases/(default)/documents", { method: "DELETE" });
}

beforeEach(async () => {
    await clearAll();
    await db().doc(`users/${EMP.uid}`).set({ email: "emp@test", organizationId: ORG, role: "employee", status: "active" });
    await db().doc(`users/${ADMIN.uid}`).set({ email: "admin@test", organizationId: ORG, role: "admin", status: "active" });
    await db().doc(`organizations/${ORG}`).set({ name: "테스트기관", status: "approved" });
});

async function newRegulationWithFA() {
    const { regId } = await call<{ regId: string }>(fns.createRegulation, { orgId: ORG, name: "운영규정" });
    const base = { orgId: ORG, regId };
    const incoming = parseRegulationText(TEXT_FA).rows;
    const plan = await call<{ ok: boolean; draftHash: string; planHash: string; summary: { added: number } }>(fns.previewImportPlan, {
        ...base,
        incoming,
        mode: "MERGE",
    });
    expect(plan.ok).toBe(true);
    expect(plan.summary.added).toBe(14);
    const applied = await call<{ draftHash: string }>(fns.applyImport, { ...base, incoming, mode: "MERGE", draftHash: plan.draftHash, planHash: plan.planHash });
    return { base, draftHash: applied.draftHash, regId };
}

async function baseline(base: { orgId: string; regId: string }) {
    const p = await call<{ draftHash: string; baseCommitId: string | null; baseSnapshotHash: string | null }>(fns.previewCommit, { ...base, mode: "BASELINE" });
    return call<{ commitId: string; version: string }>(fns.createBaseline, {
        ...base,
        reason: "기존 규정 이관",
        basis: "테스트 이사회 제1호",
        approved: "2025-01-10",
        effective: "2025-02-01",
        source: "가상 승인본 F-A",
        compared: true,
        draftHash: p.draftHash,
        baseCommitId: p.baseCommitId,
        baseSnapshotHash: p.baseSnapshotHash,
    });
}

describe("규정 callable (에뮬레이터)", () => {
    it("규정 생성 → 가져오기 → 기준본 → 개정 확정 → 조회", async () => {
        const { base } = await newRegulationWithFA();
        const v0 = await baseline(base);
        expect(v0.version).toBe("v1.0");

        const reg = (await db().doc(`organizations/${ORG}/regulations/${base.regId}`).get()).data()!;
        expect(reg).toMatchObject({ headCommitId: v0.commitId, headSequence: 1, baselineDone: true, draftCount: 14 });

        // 제3조 수정 후 개정 확정
        const draftHash = reg.draftHash as string;
        const commitDoc = await db().doc(`organizations/${ORG}/regulations/${base.regId}/commits/${v0.commitId}`).get();
        expect(commitDoc.get("status")).toBe("COMMITTED");

        const view0 = await call<{ rows: { id: string; number: string }[] }>(fns.getVersionView, { ...base, commitId: v0.commitId }, EMP);
        const art3 = view0.rows.find((r) => r.number === "제3조")!;
        const saved = await call<{ draftHash: string }>(fns.saveDraftArticle, {
            ...base,
            article: { id: art3.id, type: "조", number: "제3조", title: "신청", body: "참여자는 신청서를 전자로 제출한다.", parent: (view0.rows.find((r) => r.number === "제1절") as { id: string }).id },
            expectedHash: draftHash,
        });
        const p = await call<{ draftHash: string; baseCommitId: string; baseSnapshotHash: string; summary: { modified: number } }>(fns.previewCommit, base);
        expect(p.draftHash).toBe(saved.draftHash);
        expect(p.summary.modified).toBe(1);
        const v1 = await call<{ version: string; commitId: string }>(fns.createCommit, {
            ...base,
            reason: "전자 신청 도입",
            basis: "운영위원회 2025-1호",
            approved: "2025-03-01",
            effective: "2025-04-01",
            draftHash: p.draftHash,
            baseCommitId: p.baseCommitId,
            baseSnapshotHash: p.baseSnapshotHash,
        });
        expect(v1.version).toBe("v1.1");

        const view1 = await call<{ rows: { number: string; body: string; inlineHistory: string }[] }>(fns.getVersionView, { ...base, commitId: v1.commitId }, EMP);
        expect(view1.rows.find((r) => r.number === "제3조")).toMatchObject({
            body: "참여자는 신청서를 전자로 제출한다.",
            inlineHistory: "<개정 2025. 3. 1.>",
        });
    });

    it("오래된 해시로 저장하면 충돌, 같은 확정 요청을 다시 보내도 v1.1은 하나 (T14·T38)", async () => {
        const { base, draftHash } = await newRegulationWithFA();
        await baseline(base);
        const reg = (await db().doc(`organizations/${ORG}/regulations/${base.regId}`).get()).data()!;
        await expectCode(
            call(fns.saveDraftArticle, { ...base, article: { type: "기타", body: "새 항목" }, expectedHash: draftHash + "x" }),
            "aborted",
            "DRAFT_CHANGED",
        );
        // 실제 변경 후 확정 요청을 두 번
        await call(fns.saveDraftArticle, { ...base, article: { type: "기타", body: "참고 사항" }, expectedHash: reg.draftHash });
        const p = await call<Record<string, unknown>>(fns.previewCommit, base);
        const input = { ...base, reason: "참고 추가", basis: "결재 1호", approved: "2025-03-01", effective: "2025-03-01", draftHash: p.draftHash, baseCommitId: p.baseCommitId, baseSnapshotHash: p.baseSnapshotHash };
        const [a, b] = await Promise.allSettled([call(fns.createCommit, input), call(fns.createCommit, input)]);
        const ok = [a, b].filter((x) => x.status === "fulfilled");
        expect(ok).toHaveLength(1);
        const committed = await db().collection(`organizations/${ORG}/regulations/${base.regId}/commits`).where("status", "==", "COMMITTED").get();
        expect(committed.docs.map((d) => d.get("version")).sort()).toEqual(["v1.0", "v1.1"]);
    });

    it("동시에 같은 기준으로 초안 저장 2건 → 최대 1건 성공 (T16)", async () => {
        const { base, draftHash } = await newRegulationWithFA();
        const [a, b] = await Promise.allSettled([
            call(fns.saveDraftArticle, { ...base, article: { type: "기타", body: "A" }, expectedHash: draftHash }),
            call(fns.saveDraftArticle, { ...base, article: { type: "기타", body: "B" }, expectedHash: draftHash }),
        ]);
        expect([a, b].filter((x) => x.status === "fulfilled")).toHaveLength(1);
        const reg = (await db().doc(`organizations/${ORG}/regulations/${base.regId}`).get()).data()!;
        expect(reg.draftCount).toBe(15);
    });

    it("권한: 직원은 편집 불가, 편집자로 지정되면 가능, 다른 기관 관리자는 불가", async () => {
        const { base, draftHash } = await newRegulationWithFA();
        await expectCode(call(fns.saveDraftArticle, { ...base, article: { type: "기타", body: "x" }, expectedHash: draftHash }, EMP), "permission-denied");
        await expectCode(call(fns.createRegulation, { orgId: ORG, name: "인사규정" }, EMP), "permission-denied");
        await expectCode(call(fns.saveDraftArticle, { ...base, article: { type: "기타", body: "x" }, expectedHash: draftHash }, OTHER_ORG_ADMIN), "permission-denied");

        await call(fns.setRegulationEditors, { ...base, editorUids: [EMP.uid], editorsRevision: 0 });
        const r = await call<{ changed: boolean }>(fns.saveDraftArticle, { ...base, article: { type: "기타", body: "편집자가 추가" }, expectedHash: draftHash }, EMP);
        expect(r.changed).toBe(true);

        // 비활성 사용자는 편집자 목록에 있어도 거부
        await db().doc(`users/${EMP.uid}`).update({ status: "disabled" });
        const reg = (await db().doc(`organizations/${ORG}/regulations/${base.regId}`).get()).data()!;
        await expectCode(call(fns.saveDraftArticle, { ...base, article: { type: "기타", body: "y" }, expectedHash: reg.draftHash }, EMP), "permission-denied");
    });

    it("단순 정정: 정정 기록·보존 연혁·초안 동기화가 한 번에, 오래된 계획은 거부 (T52·T56)", async () => {
        const { base } = await newRegulationWithFA();
        const v0 = await baseline(base);
        const view = await call<{ rows: { id: string; number: string }[] }>(fns.getVersionView, { ...base, commitId: v0.commitId });
        const art3 = view.rows.find((r) => r.number === "제3조")!.id;
        const input = { ...base, commitId: v0.commitId, articleId: art3, changes: { body: "참여자는 신청서를 제출 한다." }, reason: "띄어쓰기", confirmed: true };
        const plan = await call<{ planHash: string; draftSyncFields: string[] }>(fns.previewCorrection, input);
        expect(plan.draftSyncFields).toEqual(["body"]);
        const r = await call<{ correctionId: string }>(fns.applyCorrection, { ...input, planHash: plan.planHash });

        const regDoc = (await db().doc(`organizations/${ORG}/regulations/${base.regId}`).get()).data()!;
        expect(regDoc.correctionSeq).toBe(1);
        expect((await db().doc(`organizations/${ORG}/regulations/${base.regId}/corrections/${r.correctionId}`).get()).get("status")).toBe("COMMITTED");
        expect((await db().doc(`organizations/${ORG}/regulations/${base.regId}/preservedHistory/${v0.commitId}`).get()).exists).toBe(true);

        // 같은 계획으로 다시 → 상태가 바뀌어 거부
        await expectCode(call(fns.applyCorrection, { ...input, planHash: plan.planHash }), "invalid-argument");
    });

    it("초안 복원은 확인 문구가 정확해야 하고 확정본은 그대로 (T47)", async () => {
        const { base } = await newRegulationWithFA();
        const v0 = await baseline(base);
        const reg = (await db().doc(`organizations/${ORG}/regulations/${base.regId}`).get()).data()!;
        await expectCode(call(fns.restoreCommitToDraft, { ...base, commitId: v0.commitId, expectedHash: reg.draftHash, confirmText: "초안" }), "invalid-argument", "CONFIRM_MISMATCH");
        await call(fns.restoreCommitToDraft, { ...base, commitId: v0.commitId, expectedHash: reg.draftHash, confirmText: "초안 덮어쓰기" });
        const commits = await db().collection(`organizations/${ORG}/regulations/${base.regId}/commits`).get();
        expect(commits.size).toBe(1);
    });

    it("비활성화된 관리자는 토큰에 옛 클레임이 남아 있어도 쓰기 거부", async () => {
        const { base, draftHash } = await newRegulationWithFA();
        await db().doc(`users/${ADMIN.uid}`).update({ status: "disabled" });
        await expectCode(call(fns.createRegulation, { orgId: ORG, name: "인사규정" }), "permission-denied");
        await expectCode(call(fns.saveDraftArticle, { ...base, article: { type: "기타", body: "x" }, expectedHash: draftHash }), "permission-denied");
    });

    it("직원으로 바뀐 관리자는 토큰에 옛 role: admin이 남아 있어도 관리자·편집 쓰기 거부 (2026-11-14)", async () => {
        const { base, draftHash } = await newRegulationWithFA();
        await db().doc(`users/${ADMIN.uid}`).update({ role: "employee" });
        await expectCode(call(fns.createRegulation, { orgId: ORG, name: "인사규정" }), "permission-denied");
        await expectCode(call(fns.saveDraftArticle, { ...base, article: { type: "기타", body: "x" }, expectedHash: draftHash }), "permission-denied");
    });

    it("연습용 규정: 겹친 요청에도 하나만(고정 ID), 이름·편집자·공개 범위·보관 변경은 거부 (2026-11-14)", async () => {
        const [a, b] = await Promise.all([
            call<{ regId: string }>(fns.createPracticeRegulation, { orgId: ORG }, EMP),
            call<{ regId: string }>(fns.createPracticeRegulation, { orgId: ORG }, EMP),
        ]);
        expect(a.regId).toBe(`practice_${EMP.uid}`);
        expect(b.regId).toBe(a.regId);
        const regs = await db().collection(`organizations/${ORG}/regulations`).where("practiceOwnerUid", "==", EMP.uid).get();
        expect(regs.size).toBe(1);
        const base = { orgId: ORG, regId: a.regId };
        await expectCode(call(fns.saveRegulationSettings, { ...base, name: "진짜 규정", nameRevision: 0 }), "failed-precondition");
        await expectCode(call(fns.setRegulationEditors, { ...base, editorUids: [], editorsRevision: 0 }), "failed-precondition");
        await expectCode(call(fns.setRegulationViewers, { ...base, visibility: "all", viewerUids: [], viewersRevision: 0 }), "failed-precondition");
        await expectCode(call(fns.archiveRegulation, { ...base, archived: true }), "failed-precondition");
    });

    it("규정 삭제: 확정본 없는 일반 규정은 이름이 맞으면 지워지고, 확정본이 있으면 거부 (2026-12-03 — practice 칸 없는 문서가 '변경됨'으로 막히던 결함)", async () => {
        const { base } = await newRegulationWithFA();
        await expectCode(call(fns.deleteRegulation, { ...base, confirmName: "다른 이름" }), "invalid-argument");
        await expectCode(call(fns.deleteRegulation, { ...base, confirmName: "운영규정" }, EMP), "permission-denied");
        expect(await call(fns.deleteRegulation, { ...base, confirmName: "운영규정" })).toEqual({ ok: true });
        expect((await db().doc(`organizations/${ORG}/regulations/${base.regId}`).get()).exists).toBe(false);

        const kept = await newRegulationWithFA();
        await baseline(kept.base);
        await expectCode(call(fns.deleteRegulation, { ...kept.base, confirmName: "운영규정" }), "failed-precondition");
    });

    it("시스템관리자가 삭제한 기관은 쓰기 거부, 복구하면 다시 가능", async () => {
        const { base, draftHash } = await newRegulationWithFA();
        await db().doc(`organizations/${ORG}`).update({ status: "deleted" });
        await expectCode(call(fns.saveDraftArticle, { ...base, article: { type: "기타", body: "x" }, expectedHash: draftHash }), "failed-precondition");
        await expectCode(call(fns.createRegulation, { orgId: ORG, name: "인사규정" }), "failed-precondition");
        await db().doc(`organizations/${ORG}`).update({ status: "approved" });
        const r = await call<{ changed: boolean }>(fns.saveDraftArticle, { ...base, article: { type: "기타", body: "x" }, expectedHash: draftHash });
        expect(r.changed).toBe(true);
    });

    it("기준본은 한 번만 (T45)", async () => {
        const { base } = await newRegulationWithFA();
        await baseline(base);
        await expectCode(baseline(base), "failed-precondition", "BASELINE_EXISTS");
    });
});
