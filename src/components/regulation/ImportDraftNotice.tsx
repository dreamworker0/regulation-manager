/**
 * 가져오기 전 안내(2026-11-16) — 작업 초안에 이미 조문이 있으면 '같은 번호끼리 합쳐진다'를 먼저 알린다.
 * AI와 상의로 처음부터 만든 초안에 다른 규정 파일을 가져오면, 번호 체계가 달라 두 규정이 섞일 수 있다.
 * 가져오기를 막지는 않는다 — 일부 장만 옛 문구로 붙이거나 개정 원문을 가져오는 정상 사용이 있다.
 */
import { Link } from 'react-router-dom';
import { Notice } from '../common/ui';

export function ImportDraftNotice({ count, hasCommit }: { count: number; hasCommit: boolean }) {
    if (count === 0) return null;
    return (
        <Notice tone="warning" title={`작업 초안에 이미 ${count}개 항목이 있습니다`}>
            <p>가져오면 같은 자리·같은 번호의 조문끼리 합쳐져 파일 내용으로 바뀌고, 파일에 없는 조문은 그대로 남습니다. 반영하기 전에 [기존 초안과 비교하기]로 바뀌는 것을 먼저 보여 줍니다.</p>
            {!hasCommit && (
                <p className="mt-1">
                    파일 원문으로 새로 시작하려면 새 규정을 만들어 거기에 가져오세요(새 규정은 기관관리자가 만듭니다).{' '}
                    <Link to="/app" className="font-semibold underline">
                        규정 목록으로
                    </Link>
                </p>
            )}
        </Notice>
    );
}
