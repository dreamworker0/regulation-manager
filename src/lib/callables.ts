/**
 * Cloud Functions 호출 래퍼.
 *
 * 서버 오류는 `CallError`로 바꿔 던진다.
 * - code: Functions 오류 코드 (aborted = 다른 화면에서 변경됨, invalid-argument = 입력 오류 …)
 * - detailCode: 엔진의 세부 코드 (DRAFT_CHANGED, NO_CHANGES …)
 * - issues: 조문별 문제 목록 (화면에서 위치 표시)
 */
import { httpsCallable, type FunctionsError } from 'firebase/functions';
import { functions } from './firebase';
import type { ValidationIssue } from '../../shared/regulation';

export class CallError extends Error {
    readonly code: string;
    readonly detailCode: string | null;
    readonly issues: ValidationIssue[];

    constructor(code: string, message: string, detailCode: string | null, issues: ValidationIssue[]) {
        super(message);
        this.name = 'CallError';
        this.code = code;
        this.detailCode = detailCode;
        this.issues = issues;
    }

    /** 다른 화면에서 바뀌어 다시 불러와야 하는 오류인가 */
    get isConflict() {
        return this.code === 'aborted';
    }
}

export async function callFn<Req, Res>(name: string, data: Req): Promise<Res> {
    try {
        const res = await httpsCallable<Req, Res>(functions, name)(data);
        return res.data;
    } catch (e) {
        const err = e as FunctionsError & { details?: { code?: string; issues?: ValidationIssue[] } };
        const code = (err.code ?? 'internal').replace(/^functions\//, '');
        throw new CallError(code, callErrorText(code, err.message), err.details?.code ?? null, err.details?.issues ?? []);
    }
}

/**
 * 오류 문구 — 연결 실패(unavailable·deadline-exceeded)는 인터넷 안내로 바꾸되, 서버가 우리말 안내를 보냈으면 그대로 쓴다(2026-11-16).
 * 예전엔 서버의 '지금은 HWP를 읽을 수 없습니다…'(unavailable)까지 '인터넷 연결을 확인하세요'로 바뀌어 원인을 잘못 짚게 했다.
 */
export function callErrorText(code: string, serverMessage: string | undefined): string {
    const fromServer = !!serverMessage && /[가-힣]/.test(serverMessage);
    if ((code === 'unavailable' || code === 'deadline-exceeded') && !fromServer) return '서버에 연결할 수 없습니다. 인터넷 연결을 확인한 뒤 다시 시도하세요.';
    return serverMessage || '처리 중 오류가 발생했습니다.';
}

/** 화면에 보여줄 오류 문구 */
export function errorMessage(e: unknown): string {
    if (e instanceof CallError) return e.message;
    if (e instanceof Error) return e.message;
    return '알 수 없는 오류가 발생했습니다.';
}
