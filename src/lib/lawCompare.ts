/**
 * 법령 대조 점검의 '나란히 비교'용 — 비교한 규정 조문을 보기 화면의 줄 목록에서 뽑는다(2026-11-15).
 * 서버가 짚은 자리(articleId)는 조일 수도, 항·호일 수도 있다. 그 항목과 아래 항목을 문서 순서대로 모으고,
 * 항·호면 어느 조인지 알 수 있게 소속 조의 제목을 함께 돌려준다. 삭제 표시 줄은 뺀다.
 */
import type { Article } from '../../shared/regulation';
import { articleHead } from '../components/regulation/articleView';

export interface ExcerptLine {
    id: string;
    /** 뽑은 첫 항목 기준 깊이(0부터) — 들여쓰기용 */
    depth: number;
    head: string;
    body: string;
}

export interface ArticleExcerpt {
    /** 항·호를 짚었을 때 소속 조의 제목(예: 제3조(근무시간)). 조를 짚었으면 없음 */
    context?: string;
    lines: ExcerptLine[];
}

type Row = Pick<Article, 'id' | 'type' | 'number' | 'title' | 'body' | 'parent'> & { deleted?: boolean };

const ROOT_TYPES = new Set(['조', '부칙', '별표', '장', '절']);

export function articleExcerpt(rows: readonly Row[], articleId: string, maxLines = 40): ArticleExcerpt | null {
    const live = rows.filter((r) => !r.deleted);
    const byId = new Map(live.map((r) => [r.id, r]));
    const start = byId.get(articleId);
    if (!start) return null;

    // 깊이: start에서 몇 단계 아래인가(없으면 start 하위가 아님)
    const depthOf = (r: Row): number => {
        let d = 0;
        for (let cur: Row | undefined = r; cur && d < 10; d++) {
            if (cur.id === articleId) return d;
            cur = cur.parent ? byId.get(cur.parent) : undefined;
        }
        return -1;
    };
    const lines: ExcerptLine[] = [];
    for (const r of live) {
        const d = depthOf(r);
        if (d < 0) continue;
        if (lines.length >= maxLines) break;
        lines.push({ id: r.id, depth: d, head: articleHead(r), body: r.body });
    }

    let context: string | undefined;
    if (!ROOT_TYPES.has(start.type)) {
        let cur = start.parent ? byId.get(start.parent) : undefined;
        for (let i = 0; cur && i < 8; i++) {
            if (ROOT_TYPES.has(cur.type)) {
                context = articleHead(cur);
                break;
            }
            cur = cur.parent ? byId.get(cur.parent) : undefined;
        }
    }
    return { context, lines };
}
