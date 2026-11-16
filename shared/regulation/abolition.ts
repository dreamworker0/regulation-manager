/**
 * 규정 폐지(2026-11-15) — 이사회 의결 등으로 규정을 없애는 공식 결정. '보관'(목록 정리, 되돌리기 가능)과 다르다.
 *
 * - 폐지일(effective)부터 효력이 없다. 그 전 날짜로 조회하면 그때 시행 중이던 판이 그대로 보인다(이력은 지우지 않는다).
 * - 폐지일 전(폐지 예정)에는 취소할 수 있고 취소도 기록에 남긴다. 폐지일이 지나면 되돌리지 않는다(다시 필요하면 새로 제정).
 * - 폐지(예정)된 규정은 편집·확정·정정을 막는다 — 폐지 예정 중에 고치려면 먼저 취소한다.
 * - 원본 명세(01·04)에는 폐지가 없다. 확정본 이력(commits)에 끼우면 '조문 없는 판'을 이력·신구대비·내보내기·정정이
 *   모두 다뤄야 해서, 규정 문서의 abolition(지금 상태)·abolitionLog(폐지·취소 기록)로 둔다.
 */
import { isValidDate } from './dates';

export interface Abolition {
    /** 폐지일 — 이날부터 효력이 없다 (YYYY-MM-DD) */
    effective: string;
    /** 의결일 (YYYY-MM-DD) */
    approved: string;
    reason: string;
    basis: string;
    /** 대신할 규정(선택) — 폐지 안내에 링크로 보인다 */
    replacedBy?: string | null;
    replacedByName?: string | null;
}

export interface AbolitionLogEntry {
    type: 'abolish' | 'cancel';
    effective: string;
    approved?: string;
    reason: string;
    basis?: string;
    replacedByName?: string | null;
    /** 기록한 때(ISO) */
    at: string;
    byName: string;
}

export const ABOLITION_REASON_MAX = 500;
export const ABOLITION_BASIS_MAX = 200;

/** 그 날짜에 폐지되어 효력이 없는가 */
export function isAbolishedAt(abolition: Pick<Abolition, 'effective'> | null | undefined, date: string): boolean {
    return !!abolition && abolition.effective <= date;
}

/** 폐지가 정해졌지만 아직 폐지일 전인가(취소 가능) */
export function isAbolitionPending(abolition: Pick<Abolition, 'effective'> | null | undefined, today: string): boolean {
    return !!abolition && abolition.effective > today;
}

/** 하루 전 날짜(YYYY-MM-DD) — '폐지 전 마지막 판 보기'에 쓴다. days에 -1을 주면 하루 뒤 */
export function dayBefore(date: string, days = 1): string {
    const [y, m, d] = date.split('-').map(Number);
    const t = new Date(Date.UTC(y!, m! - 1, d! - days));
    return t.toISOString().slice(0, 10);
}

/** 폐지일로 고를 수 있는 가장 이른 날 — 의결일 이후이면서 마지막 판 시행일 다음 날부터(validateAbolition과 같은 기준, 2026-11-16) */
export function earliestAbolitionDate(approved: string, headEffective?: string | null): string {
    const afterHead = headEffective && isValidDate(headEffective) ? dayBefore(headEffective, -1) : '';
    const fromApproved = isValidDate(approved) ? approved : '';
    return afterHead > fromApproved ? afterHead : fromApproved;
}

export interface AbolitionInput {
    effective: unknown;
    approved: unknown;
    reason: unknown;
    basis: unknown;
    replacedBy?: unknown;
    confirmName: unknown;
}

/**
 * 폐지 입력 검사 — 문제 목록(빈 배열이면 통과). 화면과 서버가 같은 기준으로 쓴다.
 * - 확정본이 있어야 한다(없으면 삭제를 쓴다)
 * - 의결일은 오늘 이후일 수 없고, 폐지일은 의결일 이후여야 한다
 * - 폐지일은 마지막 판의 시행일보다 뒤여야 한다(그날 시행되는 개정이 바로 효력을 잃지 않게)
 * - 사유·근거 필수, 확인용으로 규정 이름을 그대로 입력
 */
export function validateAbolition(
    input: AbolitionInput,
    ctx: { today: string; regId: string; regName: string; hasCommit: boolean; headEffective: string | null },
): string[] {
    const out: string[] = [];
    if (!ctx.hasCommit) out.push('확정본이 없는 규정은 폐지하지 않고 삭제합니다.');
    const effective = typeof input.effective === 'string' ? input.effective : '';
    const approved = typeof input.approved === 'string' ? input.approved : '';
    if (!isValidDate(effective)) out.push('폐지일을 올바른 날짜로 넣어 주세요.');
    if (!isValidDate(approved)) out.push('의결일을 올바른 날짜로 넣어 주세요.');
    if (isValidDate(approved) && approved > ctx.today) out.push('의결일은 오늘 이후로 넣을 수 없습니다.');
    if (isValidDate(effective) && isValidDate(approved) && effective < approved) out.push('폐지일은 의결일과 같거나 뒤여야 합니다.');
    if (isValidDate(effective) && ctx.headEffective && effective <= ctx.headEffective) out.push(`폐지일은 마지막 판의 시행일(${ctx.headEffective})보다 뒤여야 합니다.`);
    const reason = typeof input.reason === 'string' ? input.reason.trim() : '';
    const basis = typeof input.basis === 'string' ? input.basis.trim() : '';
    if (!reason) out.push('폐지 사유를 넣어 주세요.');
    if (reason.length > ABOLITION_REASON_MAX) out.push(`폐지 사유는 ${ABOLITION_REASON_MAX}자까지 쓸 수 있습니다.`);
    if (!basis) out.push('승인 근거를 넣어 주세요(예: 제5차 이사회 의결).');
    if (basis.length > ABOLITION_BASIS_MAX) out.push(`승인 근거는 ${ABOLITION_BASIS_MAX}자까지 쓸 수 있습니다.`);
    if (input.replacedBy && input.replacedBy === ctx.regId) out.push('대신할 규정으로 자기 자신을 고를 수 없습니다.');
    if (typeof input.confirmName !== 'string' || input.confirmName.trim() !== ctx.regName.trim()) out.push('확인을 위해 규정 이름을 그대로 입력해 주세요.');
    return out;
}
