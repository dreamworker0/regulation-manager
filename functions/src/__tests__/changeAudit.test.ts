/**
 * changeAudit.test.ts — 직원 관리 접속기록(누가·무엇을)
 *
 * 고정하는 계약:
 *   - 화면 쓰기는 lastEditedAt이 이번에 바뀌었을 때만 lastEditedByUid를 행위자로 본다(예전 값 재사용 금지)
 *   - 소속이 생기면 본인 합류, 사라지면 그 기관 기준 제거
 *   - 역할·사용 상태·이름 변화를 각각 남기고, 문서 삭제는 남기지 않는다(기관 파기가 따로 남김)
 */
jest.mock("../utils/helpers", () => ({ log: jest.fn() }));
jest.mock("../services/audit/writeAuditEntry", () => ({ SYSTEM_ORG_ID: "__system__", auditExpiresAt: () => "exp" }));

import { memberChangeEntries } from "../services/audit/changeAudit";

const ts = (ms: number) => ({ toMillis: () => ms });
const emp = { email: "e@test", name: "이직원", organizationId: "org1", role: "employee" };

describe("memberChangeEntries", () => {
    it("기관관리자가 역할을 바꾸면 그 사람이 행위자", () => {
        const out = memberChangeEntries("u1", { ...emp, lastEditedAt: ts(1), lastEditedByUid: "old" }, { ...emp, role: "admin", lastEditedAt: ts(2), lastEditedByUid: "adm" });
        expect(out).toEqual([
            expect.objectContaining({ action: "member.role", organizationId: "org1", actorUid: "adm", subjectUids: ["u1"], roleFrom: "employee", roleTo: "admin", targetName: "이직원" }),
        ]);
    });

    it("lastEditedAt이 그대로면(서버 처리) 예전 수정자를 행위자로 쓰지 않는다", () => {
        const out = memberChangeEntries("u1", { ...emp, lastEditedAt: ts(1), lastEditedByUid: "adm" }, { ...emp, status: "disabled", lastEditedAt: ts(1), lastEditedByUid: "adm" });
        expect(out).toEqual([expect.objectContaining({ action: "member.disable", actorUid: "system" })]);
    });

    it("초대 코드 합류는 본인이 행위자", () => {
        const out = memberChangeEntries("u1", { email: "e@test", role: "employee" }, { ...emp });
        expect(out).toEqual([expect.objectContaining({ action: "member.join", organizationId: "org1", actorUid: "u1", roleTo: "employee" })]);
    });

    it("처음 만들어진 문서에 소속이 있으면 합류", () => {
        expect(memberChangeEntries("u1", undefined, { ...emp })).toEqual([expect.objectContaining({ action: "member.join", actorUid: "u1" })]);
    });

    it("기관에서 제거는 떠난 기관 기준으로 남고, 함께 바뀐 역할은 따로 남기지 않는다", () => {
        const out = memberChangeEntries("u1", { ...emp, role: "admin" }, { ...emp, organizationId: null, role: "employee", lastEditedAt: ts(5), lastEditedByUid: "sup" });
        expect(out).toEqual([expect.objectContaining({ action: "member.remove", organizationId: "org1", actorUid: "sup" })]);
    });

    it("사용 재개·이름 수정", () => {
        const out = memberChangeEntries("u1", { ...emp, status: "disabled" }, { ...emp, name: "새이름", status: "active", lastEditedAt: ts(9), lastEditedByUid: "adm" });
        expect(out.map((e) => e.action)).toEqual(["member.enable", "member.rename"]);
        expect(out[1]!.targetName).toBe("새이름");
    });

    it("문서 삭제·변화 없음은 남기지 않는다", () => {
        expect(memberChangeEntries("u1", emp, undefined)).toEqual([]);
        expect(memberChangeEntries("u1", { ...emp, lastLoginAt: 1 }, { ...emp, lastLoginAt: 2 })).toEqual([]);
    });

    it("시스템관리자 지정(소속 없음)은 시스템 기록으로", () => {
        const out = memberChangeEntries("u1", { email: "s@test", role: "employee" }, { email: "s@test", role: "superAdmin", lastEditedAt: ts(3), lastEditedByUid: "sup" });
        expect(out).toEqual([expect.objectContaining({ action: "member.role", organizationId: "__system__", actorUid: "sup", roleTo: "superAdmin" })]);
    });
});
