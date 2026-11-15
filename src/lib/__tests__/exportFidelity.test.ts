/**
 * 출력 충실도·방어(2026-11-15)
 *  - 신구조문대비표 HWPX·DOCX에서 바뀐 줄을 굵게 표시
 *  - HWPX 글자 정리: 비문자 U+FFFE·U+FFFF, 짝 없는 서로게이트, 따옴표
 *  - 문서 정보: 더미 작성자·고정 날짜 대신 앱 이름·내보낸 날짜
 *  - 깨진 리치 비고도 TXT·MD·HTML·HWPX에서 원문 그대로
 *  - HTML 로고는 data:image/png·jpeg만, 크기가 깨진 로고는 작은 정사각형
 */
import { describe, expect, it } from 'vitest';
import { strFromU8, unzipSync } from 'fflate';
import { buildHwpx, blockXml, CHAR, xmlText, type TableBlock } from '../hwpx/build';
import { comparisonBlocks, regulationBlocks } from '../exportHwpx';
import { logoImg, regulationHtml, regulationMd, regulationTxt } from '../exportText';
import { printSize } from '../orgLogo';
import type { DisplayArticle } from '../../components/regulation/articleView';
import type { CompareGroup } from '../../../shared/regulation';

const art = (id: string, type: string, number: string, title: string, body: string, extra: Partial<DisplayArticle> = {}): DisplayArticle =>
    ({ id, order: 0, type, number, title, body, note: '', parent: '', ...extra }) as DisplayArticle;
const commit = { version: 'v1.0', effective: '2026-11-01', approved: '2026-10-28', mode: 'AMENDMENT' as const, reason: '개정' };

describe('HWPX 글자 정리', () => {
    it('비문자·짝 없는 서로게이트를 지우고 따옴표를 바꾼다', () => {
        expect(xmlText('가￾나￿다')).toBe('가나다');
        expect(xmlText('a\uD800b\uDC00c')).toBe('abc');
        expect(xmlText('😀')).toBe('😀'); // 짝 맞은 서로게이트는 그대로
        expect(xmlText(`"a" 'b' <c> &`)).toBe('&quot;a&quot; &apos;b&apos; &lt;c&gt; &amp;');
    });

    it('문서 정보에 더미 작성자·고정 날짜가 남지 않는다', () => {
        const files = unzipSync(buildHwpx({ blocks: [{ kind: 'body', runs: [{ text: '가', style: 'normal' }] }], now: new Date('2026-11-15T01:02:03Z') }));
        const hpf = strFromU8(files['Contents/content.hpf']!);
        expect(hpf).not.toContain('synthetic-fixture-author');
        expect(hpf).toContain('<opf:meta name="CreatedDate" content="text">2026-11-15T01:02:03Z</opf:meta>');
        expect(hpf).toContain('<opf:meta name="ModifiedDate" content="text">2026-11-15T01:02:03Z</opf:meta>');
    });
});

describe('신구조문대비표 바뀐 줄', () => {
    const group: CompareGroup = {
        rootId: 'a1',
        label: '제1조(목적)',
        before: [
            { text: '제1조(목적) 옛 문장', indent: 0, articleId: 'a1', changed: true },
            { text: '① 그대로인 항', indent: 1, articleId: 'h1', changed: false },
        ],
        after: [
            { text: '제1조(목적) 새 문장', indent: 0, articleId: 'a1', changed: true },
            { text: '① 그대로인 항', indent: 1, articleId: 'h1', changed: false },
        ],
        changes: [],
        summary: '수정: 제1조(본문)',
    };

    it('HWPX 표 칸에서 바뀐 줄만 굵은 글자 모양을 쓴다', () => {
        const blocks = comparisonBlocks({ regulationName: '복무규정', baseLabel: 'v1.0', targetLabel: 'v1.1', reason: '', warning: null, groups: [group] });
        const table = blocks.find((b) => b.kind === 'table') as TableBlock;
        expect(table.rows[1]![0]!.boldLines).toEqual([true, false]);
        let id = 1;
        const xml = blockXml(table, () => id++);
        expect(xml).toContain(`charPrIDRef="${CHAR.cellBold}"><hp:t>제1조(목적) 옛 문장</hp:t>`);
        expect(xml).toContain(`charPrIDRef="${CHAR.cell}"><hp:t>  ① 그대로인 항</hp:t>`);
    });
});

describe('깨진 리치 비고', () => {
    const broken = '@@ANNEX_HTML_V1@@{깨진';
    const rows = [art('a1', '조', '제1조', '목적', '본문', { note: broken })];

    it('TXT·MD·HTML·HWPX 모두 원문 그대로 남긴다', () => {
        expect(regulationTxt('규정', commit, rows)).toContain(broken);
        expect(regulationMd('규정', commit, rows)).toContain('@@ANNEX\\_HTML\\_V1@@');
        expect(regulationHtml('규정', commit, rows)).toContain('@@ANNEX_HTML_V1@@{깨진');
        const blocks = regulationBlocks('규정', commit, rows);
        expect(JSON.stringify(blocks)).toContain('@@ANNEX_HTML_V1@@{깨진');
    });
});

describe('HTML 로고', () => {
    it('data:image/png·jpeg만 넣고 다른 스킴은 버린다', () => {
        expect(logoImg({ orgName: "가'나", logo: { dataUrl: 'data:image/png;base64,AAAA', width: 10, height: 10 } }, 40, 160)).toContain('alt="가&#39;나 로고"');
        expect(logoImg({ orgName: '가', logo: { dataUrl: 'javascript:alert(1)', width: 10, height: 10 } }, 40, 160)).toBe('');
        expect(logoImg({ orgName: '가', logo: { dataUrl: 'data:image/svg+xml;base64,AAAA', width: 10, height: 10 } }, 40, 160)).toBe('');
        expect(logoImg({ orgName: '가', logo: { dataUrl: 'data:image/png;base64,AA" onerror="x', width: 10, height: 10 } }, 40, 160)).toBe('');
    });

    it('크기가 깨진 로고는 작은 정사각형', () => {
        expect(printSize({ width: 0, height: 10 }, 40, 160)).toEqual({ width: 40, height: 40 });
        expect(printSize({ width: Number.NaN, height: 10 }, 40, 160)).toEqual({ width: 40, height: 40 });
        expect(printSize({ width: 200, height: 100 }, 40, 160)).toEqual({ width: 80, height: 40 });
    });
});
