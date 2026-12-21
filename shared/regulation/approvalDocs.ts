/**
 * 승인 공문 보관함(2026-12-21, 원본 명세에 없음) — 규정을 승인한 법인·지자체의 공문 파일을 규정마다 보관한다.
 * 기관 의견 "공문이 오면 출력해서 보관하고 있음. 화성시는 법인 이외에 시 승인도 필요". 웹·서버가 같은 한도·검사를 쓴다.
 *
 * 공문 파일은 규정 데이터(확정본·해시)가 아니다 — 본문·이력과 따로 두고 확정본 불변과 관계없이 올리고 지운다.
 * 파일은 Storage `organizations/{orgId}/approvals/{regId}/{docId}`(클라이언트 접근 금지, 서버가 단기 서명 URL로만 보여 줌).
 */
import { isValidDate } from './dates';

export const APPROVAL_FEATURE = 'approvalArchive';

export const APPROVAL_LIMITS = {
    /** 파일 하나 — 스캔한 공문 수십 쪽(보내 준 68쪽 표본 1.2MB)도 넉넉히 */
    fileBytes: 20 * 1024 * 1024,
    /** 규정 하나에 둘 수 있는 공문 수 */
    perRegulation: 100,
    /** 기관 전체 용량 — Storage 비용을 묶어 둔다 */
    orgBytes: 500 * 1024 * 1024,
    issuer: 40,
    docNumber: 60,
    memo: 300,
    fileName: 120,
} as const;

export type ApprovalFileType = 'application/pdf' | 'image/jpeg' | 'image/png';
export const APPROVAL_FILE_TYPES: readonly ApprovalFileType[] = ['application/pdf', 'image/jpeg', 'image/png'];
/** 파일 고르기 창의 accept — 확장자도 함께(일부 브라우저는 PDF 형식을 비워 보낸다) */
export const APPROVAL_ACCEPT = '.pdf,.jpg,.jpeg,.png,application/pdf,image/jpeg,image/png';

/** 파일 앞부분으로 실제 형식을 본다 — 이름·형식 값은 바꿔 올릴 수 있어 믿지 않는다 */
export function sniffApprovalType(head: Uint8Array): ApprovalFileType | null {
    const b = (i: number) => head[i] ?? -1;
    if (b(0) === 0x25 && b(1) === 0x50 && b(2) === 0x44 && b(3) === 0x46 && b(4) === 0x2d) return 'application/pdf'; // %PDF-
    if (b(0) === 0xff && b(1) === 0xd8 && b(2) === 0xff) return 'image/jpeg';
    if (b(0) === 0x89 && b(1) === 0x50 && b(2) === 0x4e && b(3) === 0x47) return 'image/png';
    return null;
}

export interface ApprovalMetaInput {
    /** 승인 기관 — 예: 법인 이사회, 화성시 */
    issuer: string;
    /** 문서 번호(선택) — 예: 사회복지법인○○-2026-123 */
    docNumber: string;
    /** 승인일(선택, YYYY-MM-DD) */
    approvedOn: string;
    /** 어느 판의 승인인지(선택) — 확정본 id */
    commitId: string;
    memo: string;
    fileName: string;
}
export type ApprovalMeta = ApprovalMetaInput;

const clean = (v: unknown) => (typeof v === 'string' ? v.replace(/[\u0000-\u001f\u007f]/g, ' ').trim() : '');

/** 입력 정리·검사 — 화면은 미리 알려 주고, 서버는 같은 함수로 다시 본다 */
export function validateApprovalMeta(input: Partial<Record<keyof ApprovalMetaInput, unknown>>): { ok: true; value: ApprovalMeta } | { ok: false; error: string } {
    const L = APPROVAL_LIMITS;
    const issuer = clean(input.issuer);
    const docNumber = clean(input.docNumber);
    const approvedOn = clean(input.approvedOn);
    const commitId = clean(input.commitId);
    // 메모는 줄바꿈을 살린다(제어 문자 중 \n만)
    const memo = typeof input.memo === 'string' ? input.memo.replace(/[\u0000-\u0009\u000b-\u001f\u007f]/g, ' ').trim() : '';
    // 파일 이름은 경로 구분자를 뺀 이름만
    const fileName = clean(input.fileName).replace(/[\\/]/g, '_');
    if (!issuer) return { ok: false, error: '승인 기관을 적어 주세요(예: 법인 이사회, 화성시).' };
    if (issuer.length > L.issuer) return { ok: false, error: `승인 기관은 ${L.issuer}자까지 쓸 수 있습니다.` };
    if (docNumber.length > L.docNumber) return { ok: false, error: `문서 번호는 ${L.docNumber}자까지 쓸 수 있습니다.` };
    if (approvedOn && !isValidDate(approvedOn)) return { ok: false, error: '승인일이 올바른 날짜가 아닙니다.' };
    if (commitId && !/^[A-Za-z0-9_-]{1,64}$/.test(commitId)) return { ok: false, error: '판을 다시 골라 주세요.' };
    if (memo.length > L.memo) return { ok: false, error: `메모는 ${L.memo}자까지 쓸 수 있습니다.` };
    if (!fileName) return { ok: false, error: '파일 이름이 없습니다.' };
    return { ok: true, value: { issuer, docNumber, approvedOn, commitId, memo, fileName: fileName.slice(0, L.fileName) } };
}

/** 사람이 읽는 크기 — 1.2MB, 340KB */
export function formatBytes(n: number): string {
    if (n >= 1024 * 1024) return `${(n / 1024 / 1024).toFixed(1).replace(/\.0$/, '')}MB`;
    return `${Math.max(1, Math.round(n / 1024))}KB`;
}
