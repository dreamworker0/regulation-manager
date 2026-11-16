/**
 * 사용 안내의 그림 — 흐름도·버전 시간선(HTML로 그려 다크 모드에서도 보인다)과 실제 화면 캡처.
 *
 * 화면 캡처는 public/help/*.jpg — 에뮬레이터를 예문 데이터로 채워 Playwright로 찍고 빨간 번호를 얹었다
 * (scratchpad의 capture-help.cjs와 같은 순서). 화면이 크게 바뀌면 다시 찍는다.
 */
import type { ReactNode } from 'react';

/** 실제 화면 캡처 + 번호 설명. 누르면 원래 크기로 연다 */
/**
 * 사용 안내 캡처(public/help/*.jpg)를 다시 찍으면 이 값을 바꾼다 — 호스팅이 그림을 1년·immutable로 캐시해서,
 * 주소가 같으면 예전에 본 사람의 브라우저에는 옛 그림이 남는다(2026-11-15). scripts/capture-help-screens.cjs 참고.
 */
const HELP_SHOTS_VERSION = '2026-11-15';

export function Shot({ src: path, alt, items }: { src: string; alt: string; items: ReactNode[] }) {
    const src = `${path}?v=${HELP_SHOTS_VERSION}`;
    return (
        <figure className="space-y-2">
            <a href={src} target="_blank" rel="noopener noreferrer" className="block overflow-hidden rounded-xl border border-surface-200 dark:border-surface-700" aria-label={`${alt} (원래 크기로 보기, 새 탭)`}>
                <img src={src} alt={alt} loading="lazy" className="w-full" width={1280} height={800} style={{ height: 'auto' }} />
            </a>
            <figcaption>
                <ol className="space-y-1 text-sm">
                    {items.map((it, i) => (
                        <li key={i} className="flex gap-2">
                            <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-red-500 text-[11px] font-bold text-white" aria-hidden>
                                {i + 1}
                            </span>
                            <span>{it}</span>
                        </li>
                    ))}
                </ol>
            </figcaption>
        </figure>
    );
}

const FLOW = [
    { n: '①', title: '초안 작성', sub: '규정 편집 · 가져오기', note: '몇 번을 고쳐도 공식 규정은 그대로' },
    { n: '②', title: '대비표로 결재·의결', sub: '신구대비 → HWPX 저장', note: '개정안에 작업 초안을 고르면 됨' },
    { n: '③', title: '검토·확정', sub: 'v1.0 → v1.1 → v1.2 …', note: '확정본은 고치거나 지울 수 없음' },
    { n: '④', title: '시행일부터 적용', sub: '규정 보기', note: '판 목록·날짜로 찾기로 그때 규정 확인' },
];

/** 일의 흐름 — 초안 → 결재 → 확정 → 시행 */
export function FlowDiagram() {
    return (
        <figure aria-label="규정 개정의 흐름">
            <ol className="grid gap-5 sm:grid-cols-4 sm:gap-3">
                {FLOW.map((s, i) => (
                    <li key={s.n} className="relative">
                        <div className={`h-full rounded-xl border p-3 ${i === 2 ? 'border-primary-300 bg-primary-50 dark:border-primary-700 dark:bg-primary-900/25' : 'border-surface-200 bg-surface-50 dark:border-surface-700 dark:bg-surface-800/60'}`}>
                            <p className="text-sm font-bold text-surface-900 dark:text-surface-100">
                                <span className="mr-1 text-primary-600 dark:text-primary-300">{s.n}</span>
                                {s.title}
                            </p>
                            <p className="mt-0.5 text-xs font-medium text-primary-700 dark:text-primary-300">{s.sub}</p>
                            <p className="mt-1 text-xs text-surface-500 dark:text-surface-400">{s.note}</p>
                        </div>
                        {i < FLOW.length - 1 && (
                            <span className="absolute -bottom-[1.15rem] left-1/2 z-10 -translate-x-1/2 text-surface-400 sm:-right-[0.7rem] sm:bottom-auto sm:left-auto sm:top-1/2 sm:translate-x-0 sm:-translate-y-1/2" aria-hidden>
                                <span className="sm:hidden">↓</span>
                                <span className="hidden sm:inline">→</span>
                            </span>
                        )}
                    </li>
                ))}
            </ol>
        </figure>
    );
}

/** 판과 오늘 — 처음엔 오늘 시행 중인 판(현행)이 보인다(2026-11-16 판 목록) */
export function TimelineDiagram() {
    const versions = [
        { x: 12, v: 'v1.0', d: '11. 1. 시행', tone: 'bg-surface-400' },
        { x: 46, v: 'v1.1', d: '11. 10. 시행', tone: 'bg-primary-600' },
        { x: 82, v: 'v1.2', d: '12. 1. 시행 예정', tone: 'bg-amber-500' },
    ];
    return (
        <figure aria-label="판과 오늘" className="rounded-xl border border-surface-200 p-4 dark:border-surface-700">
            <div className="relative h-24">
                {/* 시간선 */}
                <div className="absolute left-0 right-0 top-10 h-1 rounded bg-surface-200 dark:bg-surface-700" />
                {versions.map((v) => (
                    <div key={v.v} className="absolute top-0 -translate-x-1/2 text-center" style={{ left: `${v.x}%` }}>
                        <p className="text-xs font-bold text-surface-900 dark:text-surface-100">{v.v}</p>
                        <span className={`mx-auto mt-1 block h-4 w-4 rounded-full ring-4 ring-white dark:ring-surface-900 ${v.tone}`} />
                        <p className="mt-1 whitespace-nowrap text-[11px] text-surface-500 dark:text-surface-400">{v.d}</p>
                    </div>
                ))}
                {/* 오늘 */}
                <div className="absolute top-6 -translate-x-1/2 text-center" style={{ left: '62%' }}>
                    <span className="mx-auto block h-9 w-0.5 bg-red-500" />
                    <p className="whitespace-nowrap rounded bg-red-500 px-1.5 py-0.5 text-[11px] font-bold text-white">오늘</p>
                </div>
            </div>
            <figcaption className="mt-2 text-sm text-surface-600 dark:text-surface-300">
                오늘이 v1.1 시행일과 v1.2 시행일 사이이므로 처음엔 현행 판 <b>v1.1</b>이 보입니다. v1.2는 확정됐어도 12월 1일까지는 판 목록에 '시행 예정'으로
                보이고, 판 목록이나 날짜로 찾기로 v1.0 시절의 규정도 볼 수 있습니다.
            </figcaption>
        </figure>
    );
}
