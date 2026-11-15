/**
 * 어절 단위 강조 — 고친 줄 안에서 바뀐 어절·숫자만 따로 표시한다(2026-11-15).
 * 색만으로 구분하지 않도록 지운 것은 취소선, 넣은 것은 밑줄을 함께 쓴다(색각 대비).
 */
import { wordDiff, type DiffPiece } from '../../../shared/regulation';

export function DiffPieces({ pieces }: { pieces: DiffPiece[] }) {
    return (
        <>
            {pieces.map((p, i) =>
                p.kind === 'same' ? (
                    <span key={i}>{p.text}</span>
                ) : p.kind === 'del' ? (
                    <del key={i} className="diff-word-del">
                        {p.text}
                    </del>
                ) : (
                    <ins key={i} className="diff-word-ins">
                        {p.text}
                    </ins>
                ),
            )}
        </>
    );
}

/** 한쪽 줄만 그린다 — side가 before면 옛 글(지운 어절 강조), after면 새 글(넣은 어절 강조) */
export function WordDiffText({ before, after, side }: { before: string; after: string; side: 'before' | 'after' }) {
    const d = wordDiff(before, after);
    return <DiffPieces pieces={side === 'before' ? d.before : d.after} />;
}

/** 전후 본문 두 칸 — 확정 전 미리보기·가져오기 계획에서 접어 두었다 펼친다 */
export function BeforeAfter({ before, after }: { before: string; after: string }) {
    const d = wordDiff(before, after);
    return (
        <div className="mt-2 grid gap-2 sm:grid-cols-2">
            <div className="diff-del rounded p-2 pl-3 text-sm">
                <b className="block text-xs">바꾸기 전</b>
                <p className="whitespace-pre-wrap">{before ? <DiffPieces pieces={d.before} /> : '(없음)'}</p>
            </div>
            <div className="diff-add rounded p-2 pl-3 text-sm">
                <b className="block text-xs">바꾼 뒤</b>
                <p className="whitespace-pre-wrap">{after ? <DiffPieces pieces={d.after} /> : '(없음)'}</p>
            </div>
        </div>
    );
}
