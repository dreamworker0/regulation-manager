/**
 * 작업 초안 전체 보기(2026-11-16) — 규정 편집에서 저장한 초안을 규정 보기와 같은 모양(장·조·항)으로 이어 읽는다.
 * 왼쪽 목록은 조문 제목만 보여 줘서, AI와 상의로 여러 조를 넣은 뒤 순서·번호·중복을 한 번에 살피기 어려웠다.
 *
 * - 저장한 초안만 보여 준다(편집 칸에서 아직 저장하지 않은 입력은 없다). 읽기 전용 — 고치기는 편집 칸에서.
 * - 조문을 누르면(또는 [고치기]) 그 조문 편집 칸을 연다.
 * - 본문이 빈 조(하위 항목도 없음)는 '(본문 없음)'으로 보인다 — 목차만 넣은 조를 찾기 쉽게.
 * - 오른쪽 위 ✕로 닫는다(AI와 상의 창과 같은 방식, 2026-11-16 — 토글 단추만으로는 켜졌는지 알기 어려웠다).
 */
import type { Article } from '../../../shared/regulation';
import { ArticleBlock, articleHead } from './articleView';
import { CloseButton } from '../common/icons';

export function DraftFullView({ rows, onOpen, onClose }: { rows: Article[]; onOpen: (a: Article) => void; onClose: () => void }) {
    const hasChild = new Set(rows.map((a) => a.parent));
    return (
        <section className="relative rounded-2xl border border-surface-200 bg-white p-4 pr-11 dark:border-surface-700 dark:bg-surface-900" aria-labelledby="draft-full-title">
            <CloseButton onClick={onClose} label="전체 보기 닫기" />
            <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 id="draft-full-title" className="font-semibold">
                    전체 보기
                </h2>
                <span className="badge-warning">작업 초안 · 아직 확정 전</span>
            </div>
            <p className="mt-1 text-xs text-surface-500 dark:text-surface-400">저장한 초안을 규정 보기와 같은 모양으로 이어 읽습니다. 고칠 조문을 누르세요.</p>
            <div className="mt-3 space-y-0.5">
                {rows.map((a) => {
                    const head = articleHead(a) || a.body.slice(0, 20) || a.type;
                    const empty = a.type === '조' && !a.body.trim() && !hasChild.has(a.id);
                    return (
                        // 마우스로는 줄 어디를 눌러도 열고, 키보드·화면 읽기는 [고치기] 버튼으로 연다
                        <div key={a.id} className="group relative cursor-pointer rounded-lg px-2 py-0.5 hover:bg-primary-50/60 dark:hover:bg-primary-900/20" onClick={() => onOpen(a)}>
                            <ArticleBlock a={a} />
                            {empty && <p className="text-sm text-surface-500 dark:text-surface-400">(본문 없음)</p>}
                            <button
                                type="button"
                                className="btn-ghost btn-sm absolute right-1 top-0.5 opacity-0 focus-visible:opacity-100 group-hover:opacity-100 [@media(hover:none)]:opacity-100"
                                aria-label={`${head} 고치기`}
                                onClick={(e) => {
                                    e.stopPropagation();
                                    onOpen(a);
                                }}
                            >
                                고치기
                            </button>
                        </div>
                    );
                })}
            </div>
        </section>
    );
}
