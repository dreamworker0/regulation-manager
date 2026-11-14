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
