import { describe, expect, it } from 'vitest';
import { citationsInText, extractLawCitations } from '../lawCitations';

const pick = (cs: ReturnType<typeof citationsInText>) => cs.map(({ law, jo, branch, hang }) => ({ law, jo, branch, hang }));

describe('citationsInText', () => {
    it('낫표로 싼 법령과 조·가지·항 번호', () => {
        expect(pick(citationsInText('「근로기준법」 제50조에 따른 근로시간과 「사회복지사업법 시행령」 제2조의2제1항을 따른다.'))).toEqual([
            { law: '근로기준법', jo: 50, branch: undefined, hang: undefined },
            { law: '사회복지사업법 시행령', jo: 2, branch: 2, hang: 1 },
        ]);
    });

    it('낫표 없는 법령은 바로 뒤 조문 번호가 있을 때만', () => {
        expect(pick(citationsInText('연차휴가는 근로기준법 제60조에 따른다. 이 규정은 근로기준법을 따른다.'))).toEqual([{ law: '근로기준법', jo: 60, branch: undefined, hang: undefined }]);
    });

    it("'같은 법 제N조'는 바로 앞 법령, 조 없는 낫표 인용은 법령 단위", () => {
        const cs = citationsInText('「남녀고용평등과 일·가정 양립 지원에 관한 법률」에 따른 육아휴직은 같은 법 제19조를 따른다.');
        expect(pick(cs)).toEqual([
            { law: '남녀고용평등과 일·가정 양립 지원에 관한 법률', jo: undefined, branch: undefined, hang: undefined },
            { law: '남녀고용평등과 일·가정 양립 지원에 관한 법률', jo: 19, branch: undefined, hang: undefined },
        ]);
    });

    it("'이 규정'·'이 법'은 인용이 아니다", () => {
        expect(citationsInText('이 규정 제3조에 따른다. 「이 법」 제2조')).toEqual([]);
    });
});

describe('extractLawCitations', () => {
    it('같은 법령·같은 조는 하나로, 조 인용이 있으면 법령 단위 인용은 뺀다', () => {
        const rows = [
            { id: 'a1', title: '근로시간', body: '「근로기준법」에 따른다. 「근로기준법」 제50조를 따른다.' },
            { id: 'a2', title: '휴가', body: '근로기준법 제50조와 근로기준법 제60조에 따른다. 「개인정보 보호법」에 따라 처리한다.' },
        ];
        expect(extractLawCitations(rows).map((c) => `${c.law}${c.jo ? ` 제${c.jo}조` : ''}@${c.articleId}`)).toEqual([
            '근로기준법 제50조@a1',
            '근로기준법 제60조@a2',
            '개인정보 보호법@a2',
        ]);
    });
});

describe('같은 법 시행령·같은 영·앞 항 문맥·겹낫표·조례 (2026-11-15)', () => {
    it("'같은 법 시행령 제18조'는 모법이 아니라 시행령이다", () => {
        expect(pick(citationsInText('「사회복지사업법」 제34조 및 같은 법 시행령 제18조에 따른다.'))).toEqual([
            { law: '사회복지사업법', jo: 34, branch: undefined, hang: undefined },
            { law: '사회복지사업법 시행령', jo: 18, branch: undefined, hang: undefined },
        ]);
    });

    it("'같은 법 시행규칙'·'같은 영'·'같은 규칙'", () => {
        expect(pick(citationsInText('「근로기준법」 제2조, 같은 법 시행규칙 제3조와 같은 규칙 제4조')).map((c) => `${c.law} ${c.jo}`)).toEqual([
            '근로기준법 2',
            '근로기준법 시행규칙 3',
            '근로기준법 시행규칙 4',
        ]);
        expect(pick(citationsInText('「사회복지사업법 시행령」 제2조 및 같은 영 제5조')).map((c) => `${c.law} ${c.jo}`)).toEqual([
            '사회복지사업법 시행령 2',
            '사회복지사업법 시행령 5',
        ]);
    });

    it('앞 항(①)에서 든 법령을 뒤 항(②)에서 "같은 법"으로 받는다 — 새 조에서는 잇지 않는다', () => {
        const rows = [
            { id: 'j1', type: '조' as const, title: '휴가', body: '' },
            { id: 'h1', type: '항' as const, title: '', body: '연차는 「근로기준법」 제60조에 따른다.' },
            { id: 'h2', type: '항' as const, title: '', body: '사용 촉진은 같은 법 제61조에 따른다.' },
            { id: 'j2', type: '조' as const, title: '기타', body: '같은 법 제62조를 따른다.' },
        ];
        expect(extractLawCitations(rows).map((c) => `${c.law} ${c.jo}@${c.articleId}`)).toEqual(['근로기준법 60@h1', '근로기준법 61@h2']);
    });

    it('겹낫표와 조례', () => {
        expect(pick(citationsInText('『근로기준법』 제50조와 「서울특별시 사회복지기금 조례」 제3조')).map((c) => `${c.law} ${c.jo}`)).toEqual([
            '근로기준법 50',
            '서울특별시 사회복지기금 조례 3',
        ]);
    });
});

describe('이어 적은 조문(2026-12-02)', () => {
    const short = (text: string) => citationsInText(text).map((c) => `${c.law} ${c.jo ?? ''}${c.branch ? `의${c.branch}` : ''}`.trim());

    it('쉼표·및으로 이은 조문을 모두 같은 법령으로(운영 시험 문장)', () => {
        expect(short('이 조의 근로시간·휴가 등은 「근로기준법」 제50조, 제60조 및 제999조와 「사회복지사업법」에 따른다.')).toEqual([
            '근로기준법 50',
            '근로기준법 60',
            '근로기준법 999',
            '사회복지사업법',
        ]);
    });
    it('가운뎃점·과/와·또는, 가지 번호', () => {
        expect(short('「근로기준법」 제50조·제51조와 제53조의2 또는 제54조')).toEqual(['근로기준법 50', '근로기준법 51', '근로기준법 53의2', '근로기준법 54']);
    });
    it('낫표 없는 법령과 "같은 법"에도 잇는다', () => {
        expect(short('근로기준법 제60조 및 제61조, 「사회복지사업법」 제34조 및 같은 법 제35조 및 제36조')).toEqual([
            '근로기준법 60',
            '근로기준법 61',
            '사회복지사업법 34',
            '사회복지사업법 35',
            '사회복지사업법 36',
        ]);
    });
    it('범위는 처음과 끝만', () => {
        expect(short('「근로기준법」 제50조부터 제53조까지')).toEqual(['근로기준법 50', '근로기준법 53']);
        expect(short('「근로기준법」 제50조 내지 제53조')).toEqual(['근로기준법 50', '근로기준법 53']);
    });
    it('이음말 사이에 다른 낱말이 끼거나 항만 이으면 멈춘다', () => {
        expect(short('「근로기준법」 제60조에 따른 연차는 제12조에 따라 쓴다.')).toEqual(['근로기준법 60']);
        expect(short('「근로기준법」 제50조제1항 및 제2항')).toEqual(['근로기준법 50']);
        expect(short('「근로기준법」 제60조 및 이 규정 제5조')).toEqual(['근로기준법 60']);
    });
    it('묶을 때는 법령·조마다 하나', () => {
        const rows = [{ id: 'a1', title: '', body: '「근로기준법」 제50조, 제60조 및 제50조' }];
        expect(extractLawCitations(rows).map((c) => c.jo)).toEqual([50, 60]);
    });
});
