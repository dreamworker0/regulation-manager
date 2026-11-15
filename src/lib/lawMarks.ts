/**
 * 법령 대조 점검 결과 → 규정 본문 조문별 표시(2026-11-15).
 * 서버가 준 '비교한 법령 조문'(checked)과 '짚은 곳'(findings)의 자리(articleId)를 모아, 조문마다
 * 어떤 법령과 비교했고 무엇을 짚었는지 묶는다. 표시 단계는 짚은 정도가 가장 센 것: 어긋날 수 있음 > 확인 필요 > 법령 비교.
 * 결과는 저장하지 않는다 — 점검한 화면에서만 쓰고, 새로고침하면 사라진다(AI 안내 '저장하지 않음'과 같음).
 */

interface Place {
    articleId: string;
    label: string;
}
export interface LawRef {
    key: string;
    name: string;
    label: string;
    url: string;
    text?: string;
    effective?: string;
}
/** LawReviewPanel 결과와 같은 모양(필요한 부분만) */
export interface LawReviewLike {
    checked: (LawRef & { items: Place[] })[];
    findings: { level: 'conflict' | 'check'; regulation: string; lawRule: string; reason: string; items: Place[]; law: LawRef }[];
}

export type MarkLevel = 'conflict' | 'check' | 'compared';
export interface LawMarkFinding {
    level: 'conflict' | 'check';
    regulation: string;
    lawRule: string;
    reason: string;
    law: LawRef;
}
export interface LawMark {
    level: MarkLevel;
    /** 이 조문과 비교한 법령 조문(원문 포함, 중복 없음) */
    laws: LawRef[];
    findings: LawMarkFinding[];
}

const RANK: Record<MarkLevel, number> = { compared: 0, check: 1, conflict: 2 };

export function buildLawMarks(result: LawReviewLike | null | undefined): Map<string, LawMark> {
    const marks = new Map<string, LawMark>();
    if (!result) return marks;
    const byKey = new Map(result.checked.map((c) => [c.key, c]));
    const get = (id: string) => {
        let m = marks.get(id);
        if (!m) marks.set(id, (m = { level: 'compared', laws: [], findings: [] }));
        return m;
    };
    const addLaw = (m: LawMark, law: LawRef) => {
        if (m.laws.some((l) => l.key === law.key)) return;
        const full = byKey.get(law.key);
        m.laws.push({ key: law.key, name: law.name, label: law.label, url: law.url, text: full?.text ?? law.text, effective: full?.effective ?? law.effective });
    };
    for (const c of result.checked) for (const p of c.items) addLaw(get(p.articleId), c);
    for (const f of result.findings) {
        for (const p of f.items) {
            const m = get(p.articleId);
            m.findings.push({ level: f.level, regulation: f.regulation, lawRule: f.lawRule, reason: f.reason, law: f.law });
            addLaw(m, f.law);
            if (RANK[f.level] > RANK[m.level]) m.level = f.level;
        }
    }
    return marks;
}

export const MARK_LABEL: Record<MarkLevel, string> = { conflict: '어긋날 수 있음', check: '확인 필요', compared: '법령 비교' };
