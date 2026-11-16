/**
 * 규정 배지(2026-11-16) — 상태는 색으로 칠하고, 성질은 테두리와 아이콘으로 구분한다.
 * 예전엔 '연습'(성질)·'폐지 예정'(다가오는 일)·'준비 중'(만드는 중)이 모두 노란색이라 색으로 뜻을 알 수 없었고,
 * '일부 공개'만 🔒 이모지가 붙어 있었다.
 *
 * - 상태: 준비 중(파랑·연필) · 폐지 예정(노랑·시계 — 노란색은 이것만) · 폐지됨(회색·금지) · 보관됨(회색·상자)
 * - 성질: 일부 공개(테두리·자물쇠) · 연습(테두리·비커)
 * - 모든 배지에 아이콘을 붙여 색만으로 구분하지 않는다(접근성). 아이콘은 글을 읽어 주지 않게 숨긴다.
 */
import type { ReactNode } from 'react';
import { ICON, Icon } from '../common/icons';

export type RegBadgeKind = 'draft' | 'pending' | 'abolished' | 'archived' | 'restricted' | 'practice';

const STYLE: Record<RegBadgeKind, { cls: string; icon: string; label: string }> = {
    draft: { cls: 'badge-primary', icon: ICON.pencil, label: '준비 중' },
    pending: { cls: 'badge-warning', icon: ICON.clock, label: '폐지 예정' },
    abolished: { cls: 'badge-neutral', icon: ICON.noSymbol, label: '폐지됨' },
    archived: { cls: 'badge-neutral', icon: ICON.archiveBox, label: '보관됨' },
    restricted: { cls: 'badge-outline', icon: ICON.lock, label: '일부 공개' },
    practice: { cls: 'badge-outline', icon: ICON.beaker, label: '연습' },
};

export function RegBadge({ kind, children, title }: { kind: RegBadgeKind; children?: ReactNode; title?: string }) {
    const s = STYLE[kind];
    return (
        <span className={`${s.cls} whitespace-nowrap`} title={title}>
            <Icon d={s.icon} className="h-3.5 w-3.5" />
            {children ?? s.label}
        </span>
    );
}
