/**
 * TXT·Markdown·HTML 출력, Google 문서 업로드 요청 본문
 */
import { describe, expect, it } from 'vitest';
import { comparisonHtml, comparisonMd, comparisonTxt, htmlText, mdText, regulationHtml, regulationMd, regulationTxt, type ComparisonText } from '../exportText';
import { multipartBody } from '../exportGoogleDocs';
import type { DisplayArticle } from '../../components/regulation/articleView';

const art = (id: string, type: string, number: string, title: string, body: string, extra: Partial<DisplayArticle> = {}): DisplayArticle =>
    ({ id, order: 0, type, number, title, body, note: '', parent: '', ...extra }) as DisplayArticle;
const rows = [
    art('c1', '장', '제1장', '총칙', ''),
    art('a1', '조', '제1조', '목적', '이 규정은 <복무>를 정한다.', { inlineHistory: '<개정 2026.11.1>' }),
    art('h1', '항', '①', '', '연차는 15일.\n다만 예외.'),
    art('o1', '호', '1.', '', '병가'),
];
const commit = { version: 'v1.0', effective: '2026-11-01', approved: '2026-10-28', mode: 'AMENDMENT' as const, reason: '근무시간 조정' };
const branding = { orgName: '테스트복지관', logo: { dataUrl: 'data:image/png;base64,AAAA', width: 300, height: 100 } };

describe('TXT', () => {
    const txt = regulationTxt('복무규정', commit, rows, branding);
    it('기관명·제목·버전·사유가 먼저 오고, 항·호는 공백으로 들여쓴다', () => {
        const lines = txt.split('\r\n');
        expect(lines.slice(0, 5)).toEqual(['테스트복지관', '', '복무규정', 'v1.0 | 시행 2026-11-01 | 승인 2026-10-28', '개정 사유: 근무시간 조정']);
        expect(lines).toContain('제1조(목적) 이 규정은 <복무>를 정한다. <개정 2026.11.1>');
        expect(lines).toContain('  ① 연차는 15일.');
        expect(lines).toContain('  다만 예외.');
        expect(lines).toContain('    1. 병가');
    });
});

describe('Markdown', () => {
    const md = regulationMd('복무규정', commit, rows);
    it('장은 제목, 조 머리는 굵게, 꺾쇠는 태그로 읽히지 않게', () => {
        expect(md).toContain('# 복무규정');
        expect(md).toContain('## 제1장 총칙');
        expect(md).toContain('**제1조(목적)** 이 규정은 &lt;복무&gt;를 정한다. *&lt;개정 2026.11.1&gt;*');
        expect(md).toContain(String.raw`&emsp;&emsp;1\. 병가`);
        expect(md).not.toMatch(/\n{3,}/);
    });
    it('목록·제목으로 읽힐 줄 머리와 강조 기호를 글자로 바꾼다', () => {
        expect(mdText('# 제목')).toBe(String.raw`\# 제목`);
        expect(mdText('1. 첫째')).toBe(String.raw`1\. 첫째`);
        expect(mdText('a*b_c')).toBe(String.raw`a\*b\_c`);
    });
});

describe('HTML', () => {
    const html = regulationHtml('복무규정', commit, rows, branding);
    it('파일 하나로 열리고, 로고·기관명·조문이 들어가며 본문은 이스케이프한다', () => {
        expect(html.startsWith('<!doctype html>')).toBe(true);
        expect(html).toContain('<meta charset="utf-8">');
        expect(html).toContain('<img src="data:image/png;base64,AAAA" width="120" height="40"');
        expect(html).toContain('<strong>제1조(목적)</strong> 이 규정은 &lt;복무&gt;를 정한다.');
        expect(html).toContain('<p class="l1">① 연차는 15일.<br>다만 예외.</p>');
        expect(htmlText('"a" & <b>')).toBe('&quot;a&quot; &amp; &lt;b&gt;');
    });
    it('기관명이 없으면 머리를 넣지 않는다', () => {
        expect(regulationHtml('복무규정', commit, rows)).not.toContain('<header>');
    });
});

describe('Google 문서 업로드 본문', () => {
    it('메타데이터(Google 문서로 변환)와 DOCX를 multipart/related로 묶는다', async () => {
        const body = await multipartBody('복무규정_확정본', new Blob(['DOCX']), 'B').text();
        expect(body).toBe(
            '--B\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n{"name":"복무규정_확정본","mimeType":"application/vnd.google-apps.document"}\r\n' +
                '--B\r\nContent-Type: application/vnd.openxmlformats-officedocument.wordprocessingml.document\r\n\r\nDOCX\r\n--B--',
        );
    });
});

describe('신구조문대비표 TXT·MD·HTML', () => {
    const line = (text: string, indent: number, changed: boolean) => ({ text, indent, articleId: null, changed });
    const cmp: ComparisonText = {
        regulationName: '연습용 복무규정',
        baseLabel: 'v1.0',
        targetLabel: 'v1.1',
        reason: '근무 시작 시간 조정',
        warning: null,
        groups: [
            {
                rootId: 'a3',
                label: '제3조(근무시간)',
                before: [line('제3조(근무시간)', 0, false), line('② 오전 9시부터 오후 6시까지 | <휴게>', 1, true)],
                after: [line('제3조(근무시간)', 0, false), line('② 오전 8시 30분부터 오후 5시 30분까지 | <휴게>', 1, true)],
                changes: [],
                summary: '수정: ②(본문)',
            },
            { rootId: 'a6', label: '제6조(신설)', before: [], after: [line('제6조(신설) 새 조문', 0, true)], changes: [], summary: '신설: 제6조' },
        ],
    };

    it('TXT — 묶음마다 현행·개정안, 바뀐 줄 표시, 없는 쪽은 (없음), CRLF', () => {
        const t = comparisonTxt(cmp, { orgName: '테스트복지관', logo: null });
        expect(t.startsWith('테스트복지관\r\n\r\n연습용 복무규정 신구조문대비표\r\nv1.0 → v1.1\r\n개정 사유: 근무 시작 시간 조정')).toBe(true);
        expect(t).toContain('■ 제3조(근무시간)  — 수정: ②(본문)\r\n[현행]\r\n  제3조(근무시간)\r\n▶   ② 오전 9시');
        expect(t).toContain('■ 제6조(신설)  — 신설: 제6조\r\n[현행]\r\n  (없음)\r\n[개정안]\r\n▶ 제6조(신설) 새 조문');
    });

    it('MD — 표 한 개, 칸 안 <br>·들여쓰기, 바뀐 줄 굵게, | 와 꺾쇠는 글자로', () => {
        const m = comparisonMd(cmp);
        expect(m).toContain('| 현행 | 개정안 | 개정 내용 및 사유 |\n| --- | --- | --- |');
        expect(m).toContain('| 제3조(근무시간)<br>**&emsp;② 오전 9시부터 오후 6시까지 \\| &lt;휴게&gt;** |');
        expect(m).toContain('|   | **제6조(신설) 새 조문** | 신설: 제6조 |');
        expect(m.split('\n').filter((l) => l.startsWith('| ')).length).toBe(4); // 머리·구분선·두 묶음
    });

    it('HTML — 가로 인쇄, 현행은 del·개정안은 ins 바탕, 이스케이프, 머리 반복', () => {
        const h = comparisonHtml({ ...cmp, warning: '작업 초안 기준' });
        expect(h).toContain('@page{size:A4 landscape');
        expect(h).toContain('<p class="l1 del">② 오전 9시부터 오후 6시까지 | &lt;휴게&gt;</p>');
        expect(h).toContain('<p class="l1 ins">② 오전 8시 30분부터');
        expect(h).toContain('<p class="warn">※ 작업 초안 기준</p>');
        expect(h).toContain('<thead><tr><th>현행</th><th>개정안</th><th>개정 내용 및 사유</th></tr></thead>');
    });
});
