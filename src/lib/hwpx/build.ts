/**
 * HWPX(한글 문서) 만들기 — 순수 함수. 브라우저 안에서 ZIP으로 묶어 내려받는다(외부 프로그램 불필요).
 *
 * 글자·문단 모양은 template/header.xml에 미리 정의해 두고 번호로 참조한다.
 * 이 틀은 python-hwpx로 한 번 만들어 한컴오피스에서 열리는 것을 확인한 파일이다(만드는 방법은 template/README.md).
 * 본문(section0.xml)만 여기서 만든다. 구역 설정 문단(template/section-head.xml)은 틀 그대로 쓰고,
 * 그 안의 <!--HEADER--> 자리에 머리말(로고·기관명)을 넣는다.
 */
import { strToU8, zipSync, type Zippable } from 'fflate';
import headerXml from './template/header.xml?raw';
import versionXml from './template/version.xml?raw';
import settingsXml from './template/settings.xml?raw';
import containerXml from './template/container.xml?raw';
import containerRdf from './template/container.rdf?raw';
import manifestXml from './template/manifest.xml?raw';
import contentHpf from './template/content.hpf?raw';
import sectionHead from './template/section-head.xml?raw';

/** template/header.xml의 문단 모양 번호 */
export const PARA = { body: 0, title: 20, meta: 21, heading: 22, jo: 23, hang: 24, ho: 25, mok: 26, header: 27 } as const;
/** template/header.xml의 글자 모양 번호 */
export const CHAR = { normal: 7, bold: 8, title: 9, meta: 10, heading: 11, history: 12, org: 13, warn: 14 } as const;

export type ParaKind = keyof typeof PARA;
export type CharKind = keyof typeof CHAR;

export interface Run {
    text: string;
    style: CharKind;
}
export interface Block {
    kind: ParaKind;
    runs: Run[];
}
export interface HwpxLogo {
    bytes: Uint8Array;
    type: 'png' | 'jpg';
    /** 출력할 크기 (px, 96dpi) */
    width: number;
    height: number;
}
export interface HwpxInput {
    blocks: Block[];
    /** 머리말 — 기관명(+로고). 없으면 머리말을 넣지 않는다 */
    header?: { orgName: string; logo: HwpxLogo | null };
}

/** 1px(96dpi) = 75 HWPUNIT (7200 HWPUNIT = 1인치) */
export const PX_TO_HWPUNIT = 75;
/** A4에서 좌우 여백 30mm를 뺀 본문 너비 — 틀(section-head)의 pagePr와 같아야 한다 */
const TEXT_WIDTH = 42520;

/** XML 1.0에서 쓸 수 없는 제어 문자를 지우고 특수문자를 바꾼다 */
export function xmlText(s: string): string {
    return s
        .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F￾￿]/g, '')
        .replace(/\t/g, ' ')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;');
}

function runXml(r: Run): string {
    const t = xmlText(r.text);
    return `<hp:run charPrIDRef="${CHAR[r.style]}">${t ? `<hp:t>${t}</hp:t>` : '<hp:t/>'}</hp:run>`;
}

/**
 * 문단 하나 — 글 안의 줄바꿈은 같은 모양의 문단으로 나눈다(한글에서 가장 안전한 방식).
 * 그래서 문단 하나가 여러 <hp:p>가 될 수 있다.
 */
export function blockXml(b: Block, nextId: () => number): string {
    const lines: Run[][] = [[]];
    for (const r of b.runs) {
        const parts = r.text.split('\n');
        parts.forEach((part, i) => {
            if (i > 0) lines.push([]);
            if (part) lines[lines.length - 1]!.push({ text: part, style: r.style });
        });
    }
    return lines
        .map((runs) => {
            const body = runs.length ? runs.map(runXml).join('') : runXml({ text: '', style: 'normal' });
            return `<hp:p id="${nextId()}" paraPrIDRef="${PARA[b.kind]}" styleIDRef="0" pageBreak="0" columnBreak="0" merged="0">${body}</hp:p>`;
        })
        .join('');
}

function picXml(logo: HwpxLogo, id: number): string {
    const w = Math.round(logo.width * PX_TO_HWPUNIT);
    const h = Math.round(logo.height * PX_TO_HWPUNIT);
    return (
        `<hp:pic textWrap="SQUARE" textFlow="BOTH_SIDES" reverse="0" id="${id}" zOrder="0" numberingType="PICTURE" lock="0" dropcapstyle="None" href="" groupLevel="0" instid="${id}">` +
        `<hp:offset x="0" y="0"/><hp:orgSz width="${w}" height="${h}"/><hp:curSz width="${w}" height="${h}"/><hp:flip horizontal="0" vertical="0"/>` +
        `<hp:rotationInfo angle="0" centerX="${Math.round(w / 2)}" centerY="${Math.round(h / 2)}" rotateimage="1"/>` +
        `<hp:renderingInfo><hc:transMatrix e1="1" e2="0" e3="0" e4="0" e5="1" e6="0"/><hc:scaMatrix e1="1" e2="0" e3="0" e4="0" e5="1" e6="0"/><hc:rotMatrix e1="1" e2="0" e3="0" e4="0" e5="1" e6="0"/></hp:renderingInfo>` +
        `<hp:imgRect><hc:pt0 x="0" y="0"/><hc:pt1 x="${w}" y="0"/><hc:pt2 x="${w}" y="${h}"/><hc:pt3 x="0" y="${h}"/></hp:imgRect>` +
        `<hp:imgClip left="0" right="${w}" top="0" bottom="${h}"/><hp:inMargin left="0" right="0" top="0" bottom="0"/><hp:imgDim dimwidth="${w}" dimheight="${h}"/>` +
        `<hc:img binaryItemIDRef="BIN0001" bright="0" contrast="0" effect="REAL_PIC" alpha="0"/><hp:effects/>` +
        `<hp:sz width="${w}" height="${h}" widthRelTo="ABSOLUTE" heightRelTo="ABSOLUTE" protect="0"/>` +
        `<hp:pos treatAsChar="1" affectLSpacing="0" flowWithText="1" allowOverlap="0" holdAnchorAndSO="0" vertRelTo="PARA" horzRelTo="COLUMN" vertAlign="TOP" horzAlign="LEFT" vertOffset="0" horzOffset="0"/>` +
        `<hp:outMargin left="0" right="0" top="0" bottom="0"/><hp:shapeComment/></hp:pic>`
    );
}

function headerCtrlXml(header: NonNullable<HwpxInput['header']>, nextId: () => number): string {
    const pic = header.logo ? `<hp:run charPrIDRef="${CHAR.org}">${picXml(header.logo, nextId())}</hp:run>` : '';
    const name = runXml({ text: `${header.logo ? '  ' : ''}${header.orgName}`, style: 'org' });
    return (
        `<hp:ctrl><hp:header id="${nextId()}" applyPageType="BOTH">` +
        `<hp:subList id="" textDirection="HORIZONTAL" lineWrap="BREAK" vertAlign="BOTTOM" linkListIDRef="0" linkListNextIDRef="0" textWidth="${TEXT_WIDTH}" textHeight="4252" hasTextRef="0" hasNumRef="0">` +
        `<hp:p id="${nextId()}" paraPrIDRef="${PARA.header}" styleIDRef="0" pageBreak="0" columnBreak="0" merged="0">${pic}${name}</hp:p>` +
        `</hp:subList></hp:header></hp:ctrl>`
    );
}

/** 미리보기 글 (Preview/PrvText.txt) — 앞부분만 */
export function previewText(blocks: Block[], max = 1000): string {
    return blocks
        .map((b) => b.runs.map((r) => r.text).join(''))
        .join('\r\n')
        .slice(0, max);
}

/** HWPX를 이루는 파일들 — 순서가 중요하다(mimetype이 맨 앞, 압축하지 않음) */
export function buildHwpxFiles(input: HwpxInput): Zippable {
    let id = 1;
    const nextId = () => id++;
    const header = input.header?.orgName ? headerCtrlXml(input.header, nextId) : '';
    const section = sectionHead.replace('<!--HEADER-->', header) + input.blocks.map((b) => blockXml(b, nextId)).join('') + '</hs:sec>';
    const logo = input.header?.orgName ? input.header.logo : null;
    const hpf = logo
        ? contentHpf.replace(
              '</opf:manifest>',
              `<opf:item id="BIN0001" href="BinData/BIN0001.${logo.type}" media-type="image/${logo.type === 'png' ? 'png' : 'jpeg'}" isEmbeded="1"/></opf:manifest>`,
          )
        : contentHpf;
    const files: Zippable = {
        mimetype: [strToU8('application/hwp+zip'), { level: 0 }],
        'version.xml': strToU8(versionXml),
        'Contents/header.xml': strToU8(headerXml),
        'Contents/section0.xml': strToU8(section),
        'Contents/content.hpf': strToU8(hpf),
        'settings.xml': strToU8(settingsXml),
        'META-INF/container.xml': strToU8(containerXml),
        'META-INF/container.rdf': strToU8(containerRdf),
        'META-INF/manifest.xml': strToU8(manifestXml),
        'Preview/PrvText.txt': strToU8(previewText(input.blocks)),
    };
    if (logo) files[`BinData/BIN0001.${logo.type}`] = [logo.bytes, { level: 0 }];
    return files;
}

export function buildHwpx(input: HwpxInput): Uint8Array {
    return zipSync(buildHwpxFiles(input));
}
