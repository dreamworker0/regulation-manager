/**
 * 연습용 규정 — 직접 따라 해 보며 익히는 연습 (서버: createPracticeRegulation, 30일 뒤 자동 삭제)
 *
 * 진행 단계 중 확정(1·2차)·초안 반영은 규정 데이터로 판단하고, 데이터에 흔적이 남지 않는 단계
 * (조문 고치기·파일 저장·신구대비 보기)는 이 브라우저에 표시를 남긴다(localStorage). 표시를 못 남기는
 * 환경에서도 연습은 그대로 되고, 체크만 덜 될 뿐이다.
 */
import { useEffect, useState } from 'react';
import { callFn } from './callables';

/** 가져오기의 '예문 넣기' — 사용 안내·연습 안내와 같은 예문 */
export const PRACTICE_SAMPLE = `제1장 총칙
제1조(목적) 이 규정은 우리 기관 직원의 복무에 관한 사항을 정함을 목적으로 한다.
제2조(적용 범위) 이 규정은 우리 기관에 근무하는 모든 직원에게 적용한다.

제2장 근무
제3조(근무시간) ① 직원의 근무시간은 1일 8시간, 1주 40시간으로 한다.
② 근무시간은 오전 9시부터 오후 6시까지로 하며, 휴게시간은 낮 12시부터 오후 1시까지로 한다.
제4조(출장) 직원이 출장할 때에는 미리 기관장의 승인을 받아야 한다.

부칙
이 규정은 2026년 12월 1일부터 시행한다.
`;

export type PracticeFlag = 'edit' | 'save' | 'compare';
const EVENT = 'practice-progress';
const key = (regId: string) => `practice:${regId}`;

function read(regId: string): PracticeFlag[] {
    try {
        const v = JSON.parse(localStorage.getItem(key(regId)) ?? '[]');
        return Array.isArray(v) ? v : [];
    } catch {
        return [];
    }
}

/** 데이터에 흔적이 남지 않는 단계를 해냈다고 표시한다 */
export function markPractice(regId: string, flag: PracticeFlag) {
    const now = read(regId);
    if (now.includes(flag)) return;
    try {
        localStorage.setItem(key(regId), JSON.stringify([...now, flag]));
    } catch {
        /* 저장할 수 없는 환경 — 체크만 안 될 뿐 연습은 그대로 */
    }
    window.dispatchEvent(new CustomEvent(EVENT, { detail: regId }));
}

export function usePracticeFlags(regId: string): PracticeFlag[] {
    const [flags, setFlags] = useState(() => read(regId));
    useEffect(() => {
        setFlags(read(regId));
        const on = (e: Event) => (e as CustomEvent).detail === regId && setFlags(read(regId));
        window.addEventListener(EVENT, on);
        return () => window.removeEventListener(EVENT, on);
    }, [regId]);
    return flags;
}

/** 연습용 규정을 만들거나(한 사람에 하나) 이미 있으면 그것을 돌려준다 */
export async function startPractice(orgId: string): Promise<string> {
    const r = await callFn<{ orgId: string }, { regId: string; existing: boolean }>('createPracticeRegulation', { orgId });
    return r.regId;
}

export function clearPracticeFlags(regId: string) {
    try {
        localStorage.removeItem(key(regId));
    } catch {
        /* 무시 */
    }
}
