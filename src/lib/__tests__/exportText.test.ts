/**
 * TXT·Markdown·HTML 출력, Google 문서 업로드 요청 본문
 */
import { describe, expect, it } from 'vitest';
import { htmlText, mdText, regulationHtml, regulationMd, regulationTxt } from '../exportText';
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
