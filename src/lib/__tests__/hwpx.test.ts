/**
 * HWPX 출력 — 묶음 구조·본문 문단·머리말(로고·기관명)
 * 실제로 한글에서 열리는지는 HWPX_OUT 환경변수로 파일을 남겨 한컴오피스로 확인한다(자동 테스트 밖).
 */
import { describe, expect, it } from 'vitest';
import { unzipSync, strFromU8 } from 'fflate';
import { writeFileSync } from 'node:fs';
import { blockXml, buildHwpx, CHAR, PARA, xmlText, type Block } from '../hwpx/build';
import { regulationBlocks } from '../exportHwpx';
import type { DisplayArticle } from '../../components/regulation/articleView';

const art = (id: string, type: string, number: string, title: string, body: string, extra: Partial<DisplayArticle> = {}): DisplayArticle =>
    ({ id, order: 0, type, number, title, body, note: '', parent: '', ...extra }) as DisplayArticle;

const rows = [
    art('c1', '장', '제1장', '총칙', ''),
    art('a1', '조', '제1조', '목적', '이 규정은 <복무> & 근태에 관한 사항을 정한다.', { inlineHistory: '<개정 2026.11.1>' }),
    art('a2', '조', '제2조', '휴가', ''),
    art('h1', '항', '①', '', '연차휴가는 15일로 한다.\n다만, 첫해는 예외로 한다.'),
    art('o1', '호', '1.', '', '병가'),
];
const commit = { version: 'v1.0', effective: '2026-11-01', approved: '2026-10-28', mode: 'BASELINE' as const, reason: '현행 규정 등록' };
// 1x1 투명 PNG
const PNG = Uint8Array.from(atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg=='), (c) => c.charCodeAt(0));

describe('regulationBlocks', () => {
    const blocks = regulationBlocks('복무규정', commit, rows);

    it('제목·버전·사유 다음에 조문이 온다', () => {
        expect(blocks.slice(0, 3).map((b) => b.kind)).toEqual(['title', 'meta', 'body']);
        expect(blocks[1]?.runs[0]?.text).toBe('v1.0 | 시행 2026-11-01 | 승인 2026-10-28');
        expect(blocks[2]?.runs[0]?.text).toBe('기준본 이관 사유: 현행 규정 등록');
    });

    it('장은 큰 굵은 글씨, 조 머리는 굵게, 항·호는 들여쓰고, 연혁은 파란 글씨', () => {
        const jo = blocks.find((b) => b.runs[0]?.text.startsWith('제1조'))!;
        expect(jo.kind).toBe('jo');
        expect(jo.runs.map((r) => r.style)).toEqual(['bold', 'normal', 'history']);
        expect(blocks.find((b) => b.runs[0]?.text.startsWith('제1장'))?.runs[0]?.style).toBe('heading');
        expect(blocks.find((b) => b.runs[0]?.text.startsWith('①'))?.kind).toBe('hang');
        expect(blocks.find((b) => b.runs[0]?.text.startsWith('1.'))?.kind).toBe('ho');
    });
});

describe('HWPX 묶음', () => {
    it('mimetype이 맨 앞이고 압축하지 않으며, 필수 파일이 모두 있다', () => {
        const zip = buildHwpx({ blocks: [{ kind: 'body', runs: [{ text: '본문', style: 'normal' }] }] });
        // ZIP 첫 항목: 로컬 헤더(30바이트) 뒤 파일명 'mimetype', 압축 방식 0(저장)
        expect(strFromU8(zip.slice(30, 38))).toBe('mimetype');
        expect(zip[8]).toBe(0);
        const files = unzipSync(zip);
        expect(Object.keys(files)).toEqual(expect.arrayContaining(['mimetype', 'version.xml', 'Contents/header.xml', 'Contents/section0.xml', 'Contents/content.hpf', 'META-INF/container.xml', 'settings.xml']));
        expect(strFromU8(files.mimetype!)).toBe('application/hwp+zip');
        const sec = strFromU8(files['Contents/section0.xml']!);
        expect(sec).toContain('<hp:secPr');
        expect(sec).not.toContain('<!--HEADER-->');
        expect(sec.endsWith('</hs:sec>')).toBe(true);
    });

    it('로고가 있으면 머리말에 그림과 기관명을 넣고 BinData·목록에 등록한다', () => {
        const files = unzipSync(buildHwpx({ blocks: [], header: { orgName: '테스트복지관', logo: { bytes: PNG, type: 'png', width: 96, height: 32 } } }));
        const sec = strFromU8(files['Contents/section0.xml']!);
        expect(sec).toContain('<hp:header');
        expect(sec).toContain('binaryItemIDRef="BIN0001"');
        expect(sec).toContain('<hp:sz width="7200" height="2400"');
        expect(sec).toContain('테스트복지관');
        expect(files['BinData/BIN0001.png']).toEqual(PNG);
        expect(strFromU8(files['Contents/content.hpf']!)).toContain('href="BinData/BIN0001.png" media-type="image/png"');
    });

    it('기관명이 없으면 머리말·그림을 넣지 않는다', () => {
        const files = unzipSync(buildHwpx({ blocks: [], header: { orgName: '', logo: { bytes: PNG, type: 'png', width: 10, height: 10 } } }));
        expect(strFromU8(files['Contents/section0.xml']!)).not.toContain('<hp:header');
        expect(Object.keys(files).some((k) => k.startsWith('BinData/'))).toBe(false);
    });

    it('특수문자를 바꾸고 제어 문자를 지우며, 줄바꿈은 같은 모양의 문단으로 나눈다', () => {
        expect(xmlText('a<b>&c\u0001')).toBe('a&lt;b&gt;&amp;c');
        let id = 1;
        const xml = blockXml({ kind: 'hang', runs: [{ text: '첫 줄\n둘째 줄', style: 'normal' }] }, () => id++);
        expect(xml.match(/<hp:p /g)).toHaveLength(2);
        expect(xml.match(new RegExp(`paraPrIDRef="${PARA.hang}"`, 'g'))).toHaveLength(2);
        expect(xml).toContain(`charPrIDRef="${CHAR.normal}"><hp:t>둘째 줄</hp:t>`);
        expect(blockXml({ kind: 'body', runs: [] }, () => 99)).toContain('<hp:t/>');
    });

    it('검증용 파일 남기기 (HWPX_OUT이 있을 때만)', () => {
        const out = process.env.HWPX_OUT;
        if (!out) return;
        const blocks: Block[] = regulationBlocks('복무규정', commit, rows);
        writeFileSync(`${out}/plain.hwpx`, buildHwpx({ blocks }));
        writeFileSync(`${out}/logo.hwpx`, buildHwpx({ blocks, header: { orgName: '테스트복지관', logo: { bytes: PNG, type: 'png', width: 96, height: 32 } } }));
    });
});
