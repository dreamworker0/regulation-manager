/**
 * 규정 보기의 목차 — 장·절·부칙·별표와 조를 뽑는다 (순수 함수)
 *
 * 검색 중에는 보이는 조문(visible)만 남긴다. 조 자체는 안 맞고 그 아래 항·호만 맞으면
 * 조를 목차에 남기되 누르면 처음 맞은 항으로 가게 한다(target). 장은 아래에 남은 조가 있을 때만 남긴다.
 */
import type { Article } from '../../shared/regulation';

type Row = Pick<Article, 'id' | 'type' | 'number' | 'title' | 'body'> & { deleted?: boolean };

export interface TocItem {
    id: string;
    /** 눌렀을 때 이동할 조문 */
    target: string;
    /** 0 = 장·부칙·별표, 1 = 절, 2 = 조 */
    level: 0 | 1 | 2;
    label: string;
}

const LEVEL: Record<string, 0 | 1> = { 장: 0, 부칙: 0, 별표: 0, 절: 1 };

const label = (r: Row) => {
    if (r.type === '조') return `${r.number}${r.title ? ` ${r.title}` : ''}`;
    // 장·절은 제목이 본문에 있는 경우도 있다 (예: "제1장 총칙")
    return [r.number, r.title || r.body.split('\n')[0]].filter(Boolean).join(' ').slice(0, 40);
};

export function buildToc(rows: Row[], visible?: Set<string>): TocItem[] {
    const items: (TocItem & { keep: boolean })[] = [];
    let current: (TocItem & { keep: boolean }) | null = null;
    for (const r of rows) {
        if (r.deleted) continue;
        const shown = !visible || visible.has(r.id);
        if (r.type in LEVEL) {
            current = null;
            items.push({ id: r.id, target: r.id, level: LEVEL[r.type]!, label: label(r), keep: shown });
        } else if (r.type === '조') {
            current = { id: r.id, target: r.id, level: 2, label: label(r), keep: shown };
            items.push(current);
        } else if (current && shown && !current.keep) {
            // 조는 안 맞고 항·호가 맞았다 — 조를 남기고 그 항으로 이동
            current.keep = true;
            current.target = r.id;
        }
    }
    if (!visible) return items.map(({ keep: _keep, ...i }) => i);
    // 장·절은 아래에 남은 조가 있거나 자신이 맞았을 때만
    const out: TocItem[] = [];
    items.forEach((it, i) => {
        if (it.level < 2 && !it.keep) {
            for (let j = i + 1; j < items.length && items[j]!.level > it.level; j++) {
                if (items[j]!.level === 2 && items[j]!.keep) {
                    it.keep = true;
                    break;
                }
            }
        }
        if (it.keep) out.push({ id: it.id, target: it.target, level: it.level, label: it.label });
    });
    return out;
}
