import { describe, expect, it } from 'vitest';
import { amendDates, isDeletedLawArticle, lawLinks, lawLinkStatus, lawYmd } from '../lawLinks';

const row = (id: string, body: string, type = '조') => ({ id, title: '', body, type: type as '조' });

describe('lawLinks — 법령 조문 ↔ 규정 조문', () => {
    it('같은 법령·같은 조는 한 연결로 묶고 인용한 규정 조문을 모은다', () => {
        const links = lawLinks([
            row('a1', '연차휴가는 「근로기준법」 제60조에 따른다.'),
            row('a2', '근로기준법 제60조의 연차휴가를 쓸 때에는 미리 신청한다.'),
            row('a3', '휴게는 「근로기준법」 제54조에 따른다.'),
        ]);
        expect(links).toEqual([
            { law: '근로기준법', jo: 60, articleIds: ['a1', 'a2'] },
            { law: '근로기준법', jo: 54, articleIds: ['a3'] },
        ]);
    });

    it('법령 단위 인용은 같은 법령의 조 인용이 있으면 뺀다', () => {
        const links = lawLinks([row('a1', '「근로기준법」에 따른 근로시간'), row('a2', '「근로기준법」 제50조'), row('a3', '「개인정보 보호법」에 따라 처리한다.')]);
        expect(links.map((l) => [l.law, l.jo])).toEqual([
            ['근로기준법', 50],
            ['개인정보 보호법', undefined],
        ]);
    });

    it('가지 번호와 "같은 법"도 이어 받는다', () => {
        const links = lawLinks([row('a1', '「사회복지사업법」 제34조의2 및 같은 법 제35조에 따른다.')]);
        expect(links).toEqual([
            { law: '사회복지사업법', jo: 34, branch: 2, articleIds: ['a1'] },
            { law: '사회복지사업법', jo: 35, articleIds: ['a1'] },
        ]);
    });

    it('인용이 없으면 빈 목록', () => {
        expect(lawLinks([row('a1', '직원은 성실히 근무한다.')])).toEqual([]);
    });
});

describe('amendDates — 법령 원문의 개정 표기', () => {
    it('꺾쇠·대괄호 안 날짜를 모두, 띄어쓰기가 있어도', () => {
        expect(amendDates('② 1일의 근로시간은 8시간을 초과할 수 없다. <개정 2012.2.1., 2018. 3. 20.>\n[전문개정 2007. 4. 11.]')).toEqual(['2007-04-11', '2012-02-01', '2018-03-20']);
    });
    it('운영 법제처 원문 꼴 — 끝 점 없는 날짜(근로기준법 제50조, 2026-12-02 운영 캐시에서 확인)', () => {
        const text = '③ 제1항 및 제2항에 따라 근로시간을 산정하는 경우 … 근로시간으로 본다. <신설 2012.2.1, 2020.5.26>';
        expect(amendDates(text)).toEqual(['2012-02-01', '2020-05-26']);
    });
    it('묶음 밖 날짜·엉뚱한 날짜는 보지 않는다', () => {
        expect(amendDates('2020. 1. 1.부터 적용한다. <개정 2020. 13. 1.>')).toEqual([]);
    });
    it('삭제 표기와 시행일 표기', () => {
        expect(amendDates('삭제 <2020. 5. 26.>')).toEqual(['2020-05-26']);
        expect(amendDates('… 한다. [시행일: 2027. 1. 1.]')).toEqual(['2027-01-01']);
        expect(isDeletedLawArticle('삭제 <2020. 5. 26.>')).toBe(true);
        expect(isDeletedLawArticle('① 삭제된 자료는 …')).toBe(false);
    });
});

describe('lawLinkStatus — 규정 승인일과 비교', () => {
    const base = { approved: '2025-03-01', hasArticle: true, lawFound: true, lawEffective: '20260101' };

    it('승인 뒤 개정 표기가 있으면 changed(가장 늦은 날)', () => {
        expect(lawLinkStatus({ ...base, articleText: '… <개정 2019. 1. 15., 2025. 10. 14.>' })).toEqual({ status: 'changed', changedOn: '2025-10-14' });
    });
    it('승인 전·같은 날 개정이면 ok', () => {
        expect(lawLinkStatus({ ...base, articleText: '… <개정 2025. 3. 1.>' })).toEqual({ status: 'ok' });
        expect(lawLinkStatus({ ...base, articleText: '개정 표기 없는 조문' })).toEqual({ status: 'ok' });
    });
    it('법제처가 지금 판에서 바뀐 조문이라 하면 법령 시행일로 본다', () => {
        expect(lawLinkStatus({ ...base, articleText: '표기 없음', articleChangedInCurrent: true })).toEqual({ status: 'changed', changedOn: '2026-01-01' });
    });
    it('삭제된 조문은 승인일과 관계없이 deleted', () => {
        expect(lawLinkStatus({ ...base, articleText: '삭제 <2010. 1. 1.>' })).toEqual({ status: 'deleted', changedOn: '2010-01-01' });
    });
    it('법령이 없거나 조문이 없으면 notFound, 오류면 unavailable', () => {
        expect(lawLinkStatus({ ...base, lawFound: false })).toEqual({ status: 'notFound' });
        expect(lawLinkStatus({ ...base })).toEqual({ status: 'notFound' });
        expect(lawLinkStatus({ ...base, unavailable: true, articleText: '삭제' })).toEqual({ status: 'unavailable' });
    });
    it('조 번호 없는 인용은 법령 시행일로 lawChanged', () => {
        expect(lawLinkStatus({ ...base, hasArticle: false })).toEqual({ status: 'lawChanged', changedOn: '2026-01-01' });
        expect(lawLinkStatus({ ...base, hasArticle: false, lawEffective: '20240101' })).toEqual({ status: 'ok' });
    });
    it('승인일이 없으면 개정 여부를 판단하지 않는다', () => {
        expect(lawLinkStatus({ ...base, approved: '', articleText: '<개정 2025. 10. 14.>' })).toEqual({ status: 'ok' });
    });
    it('lawYmd', () => {
        expect(lawYmd('20260101')).toBe('2026-01-01');
        expect(lawYmd('2026-01-01')).toBe('2026-01-01');
        expect(lawYmd('')).toBe('');
    });
});
