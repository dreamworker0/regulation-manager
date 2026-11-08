/**
 * 테스트 시나리오(02 문서 §2) 예시 데이터를 조문 배열로 옮긴 것.
 * 가상의 테스트 규정이며 실제 승인 문서가 아니다.
 *
 * F-A는 원래 텍스트 파서의 입력이지만, 파서는 다음 단계에서 만든다. 여기서는 "파서가 만들어야 할 결과"를
 * 손으로 적어 검증·정렬·해시·비교 엔진을 먼저 시험한다. 파서가 생기면 이 값과 대조하는 테스트를 추가한다.
 */
import type { Article, ArticleType } from '../types';
import { serializeRichNote } from '../richNote';

export const art = (
    id: string,
    type: ArticleType,
    number: string,
    opts: Partial<Omit<Article, 'id' | 'type' | 'number'>> = {},
): Article => ({
    id,
    order: opts.order ?? 10,
    type,
    number,
    title: opts.title ?? '',
    body: opts.body ?? '',
    note: opts.note ?? '',
    parent: opts.parent ?? '',
});

/** F-A — 14개 노드. order는 원문 순서. */
export function fixtureFA(): Article[] {
    const rows: Article[] = [
        art('ID-1장', '장', '제1장', { title: '총칙' }),
        art('ID-제1조', '조', '제1조', {
            title: '목적',
            body: '이 규정은 가온복지관의 운영에 필요한 사항을 정한다.',
            parent: 'ID-1장',
            note: serializeRichNote({ version: 1, tables: [], plainNote: '', originalHistory: ['<개정 2020. 1. 1.>'] }),
        }),
        art('ID-제2조', '조', '제2조', { title: '운영 원칙', parent: 'ID-1장' }),
        art('ID-①', '항', '①', { body: '복지관은 다음 각 호의 원칙을 준수한다.', parent: 'ID-제2조' }),
        art('ID-1.', '호', '1.', { body: '이용자의 권리를 존중한다.', parent: 'ID-①' }),
        art('ID-가.', '목', '가.', { body: '이용자의 의견을 듣는다.', parent: 'ID-1.' }),
        art('ID-2.', '호', '2.', { body: '개인정보를 보호한다.', parent: 'ID-①' }),
        art('ID-②', '항', '②', { body: '담당자는 운영 결과를 기록한다.', parent: 'ID-제2조' }),
        art('ID-2장', '장', '제2장', { title: '프로그램' }),
        art('ID-1절', '절', '제1절', { title: '운영', parent: 'ID-2장' }),
        art('ID-제3조', '조', '제3조', { title: '신청', body: '참여자는 신청서를 제출한다.', parent: 'ID-1절' }),
        art('ID-제4조', '조', '제4조', { title: '기록', body: '담당자는 프로그램 운영 결과를 보관한다.', parent: 'ID-1절' }),
        art('ID-부칙', '부칙', '부칙', { body: '이 규정은 2025년 2월 1일부터 시행한다.' }),
        art('ID-별표1', '별표', '별표1', { title: '신청서', body: '신청인 정보를 작성한다.' }),
    ];
    return rows.map((a, i) => ({ ...a, order: (i + 1) * 10 }));
}

/** F-B — S2(F-A 확정) 초안에 02 문서 §2.3의 네 가지 편집을 적용 */
export function applyFB(rows: readonly Article[]): Article[] {
    return [
        ...rows
            .filter((a) => a.id !== 'ID-제4조')
            .map((a) => {
                if (a.id === 'ID-제1조') return { ...a, body: a.body + ' 지역사회와 협력한다.' };
                if (a.id === 'ID-별표1') return { ...a, note: '서명 후 제출' };
                return a;
            }),
        art('ID-제3조의2', '조', '제3조의2', {
            title: '취소',
            body: '참여자는 취소 의사를 담당자에게 알린다.',
            parent: 'ID-1절',
            order: 9999,
        }),
    ];
}

/** 배열 순서를 결정적으로 섞는다(시드 고정) */
export function shuffled<T>(xs: readonly T[], seed = 7): T[] {
    const out = [...xs];
    let s = seed;
    for (let i = out.length - 1; i > 0; i--) {
        s = (s * 1103515245 + 12345) & 0x7fffffff;
        const j = s % (i + 1);
        [out[i], out[j]] = [out[j]!, out[i]!];
    }
    return out;
}
