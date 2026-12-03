/**
 * 규정집 나누기 안내(2026-11-26) — 가져오기 원문에 규정이 여러 개 들어 있으면 목록을 보여 주고 나눠 만든다.
 *
 * - 경계는 shared/regulation/splitBook이 찾는다. 틀릴 수 있어 사람이 이름·목록을 보고 고른 뒤 만든다.
 * - 첫 규정은 지금 이 규정에 남긴다(원문 칸을 첫 규정만으로 바꾼다).
 * - 나머지는 기관관리자가 새 규정으로 만든다(createRegulation). 분석 오류가 없으면 같은 가져오기 계산·반영
 *   (previewImportPlan → applyImport, 병합)으로 초안까지 넣고, 오류가 있으면 만들기만 하고 원문을 그 규정의
 *   가져오기 화면으로 넘긴다(importHandoff). 확정본은 만들지 않는다 — 규정마다 '검토·확정'은 사람이 한다.
 * - 중간에 실패하면 멈추고, 이미 만든 규정은 다시 누를 때 건너뛴다(같은 규정을 두 번 만들지 않게).
 */
import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { parseRegulationText, type Article, type BookPart, type ParseOptions } from '../../../shared/regulation';
import { callFn, errorMessage } from '../../lib/callables';
import { saveImportHandoff } from '../../lib/importHandoff';
import { confirmDialog } from '../common/ConfirmDialog';
import { BusySpinner, Card, Notice } from '../common/ui';

interface Props {
    orgId: string;
    parts: BookPart[];
    preamble: NonNullable<ParseOptions['preamble']>;
    isAdmin: boolean;
    /** 원문 칸을 첫 규정만으로 바꾼다 */
    onKeepFirst: (part: BookPart) => void;
    /** 원문 칸의 그 줄로 이동 */
    onJump: (line: number) => void;
    /** [나누지 않고 한 규정으로 가져오기] — 화면이 분석 결과 안내를 거둔다 */
    onDismiss?: () => void;
}

interface Done {
    regId: string;
    name: string;
    /** applied: 초안에 반영 / handoff: 원문을 넘김(오류 고쳐 반영) / lost: 넘기지 못함(다시 붙여 넣기) */
    status: 'applied' | 'handoff' | 'lost';
    issues: number;
}

interface PlanResponse {
    ok: boolean;
    draftHash: string;
    planHash: string;
}

export function BookSplitPanel({ orgId, parts, preamble, isAdmin, onKeepFirst, onJump, onDismiss }: Props) {
    // 나눈 결과가 바뀌면(원문을 고치면) 이름·숨김을 새로 시작한다
    const signature = parts.map((p) => `${p.startLine}:${p.name}`).join('|');
    const [names, setNames] = useState<string[]>([]);
    const [dismissed, setDismissed] = useState(false);
    const [done, setDone] = useState<Record<number, Done>>({});
    const [results, setResults] = useState<Done[] | null>(null);
    const [progress, setProgress] = useState<string | null>(null);
    const [error, setError] = useState<string | null>(null);
    useEffect(() => {
        setNames(parts.map((p) => p.name));
        setDismissed(false);
        setDone({});
        setError(null);
    }, [signature]); // parts는 매 분석마다 새 배열 — 경계·이름이 같으면 고친 이름을 지우지 않는다

    // 새 규정의 첫 조문 앞 줄(제정·개정 날짜 등)은 고른 방식대로, 고르지 않았으면 '기타'로 보존한다(잃지 않게)
    const pre = preamble === 'error' ? 'keep' : preamble;
    const parsed = useMemo(() => parts.map((p, i) => (i === 0 ? null : parseRegulationText(p.body, { preamble: pre, tables: p.tables, images: p.images }))), [parts, pre]);

    if (results) {
        return (
            <Notice tone={results.some((r) => r.status !== 'applied') ? 'warning' : 'success'} title={`새 규정 ${results.length}개를 만들었습니다`}>
                <p>이 화면에는 첫 규정만 남겼습니다. 나머지는 규정마다 열어 확인한 뒤 ‘검토·확정’으로 진행하세요.</p>
                <ul className="mt-2 space-y-1">
                    {results.map((r) => (
                        <li key={r.regId}>
                            <span className="font-semibold">{r.name}</span> —{' '}
                            {r.status === 'applied' ? (
                                <>
                                    초안에 넣었습니다. <Link className="underline" to={`/app/r/${r.regId}/edit`}>규정 편집에서 확인</Link>
                                </>
                            ) : r.status === 'handoff' ? (
                                <>
                                    오류 {r.issues}건이 있어 원문만 넘겨 두었습니다. <Link className="underline" to={`/app/r/${r.regId}/import`}>원문 가져오기에서 고치기</Link>
                                </>
                            ) : (
                                <>
                                    오류 {r.issues}건이 있습니다. 이 브라우저가 원문을 넘기지 못해, <Link className="underline" to={`/app/r/${r.regId}/import`}>원문 가져오기</Link>에 그 규정 부분을 다시 붙여 넣어 주세요.
                                </>
                            )}
                        </li>
                    ))}
                </ul>
                <button type="button" className="btn-secondary btn-sm mt-3" onClick={() => setResults(null)}>
                    닫기
                </button>
            </Notice>
        );
    }
    if (parts.length < 2 || dismissed) return null;

    const rest = parts.length - 1;
    const busy = progress !== null;
    const namesOk = names.slice(1).every((n) => n.trim() && !/[\r\n]/.test(n));

    async function createRest() {
        if (!await confirmDialog({
            title: `새 규정 ${rest - Object.keys(done).length}개를 만들까요?`,
            body: '오류가 없는 규정은 원문을 초안까지 넣고, 오류가 있는 규정은 만들기만 합니다. 확정본은 만들지 않습니다. 이 화면에는 첫 규정만 남깁니다.',
            confirmLabel: '만들기',
        })) return;
        setError(null);
        const made: Record<number, Done> = { ...done };
        try {
            for (let i = 1; i < parts.length; i++) {
                if (made[i]) continue;
                const name = names[i]!.trim();
                setProgress(`${i}/${rest} ‘${name}’ 만드는 중…`);
                const { regId } = await callFn<{ orgId: string; name: string }, { regId: string }>('createRegulation', { orgId, name });
                const r = parsed[i]!;
                let entry: Done;
                if (r.ok && r.rows.length > 0) {
                    const incoming: Article[] = r.rows;
                    const plan = await callFn<unknown, PlanResponse>('previewImportPlan', { orgId, regId, incoming, mode: 'MERGE' });
                    if (plan.ok) {
                        await callFn('applyImport', { orgId, regId, incoming, mode: 'MERGE', draftHash: plan.draftHash, planHash: plan.planHash });
                        entry = { regId, name, status: 'applied', issues: 0 };
                    } else {
                        entry = { regId, name, status: saveImportHandoff(regId, { text: parts[i]!.body, tables: parts[i]!.tables, images: parts[i]!.images }) ? 'handoff' : 'lost', issues: 1 };
                    }
                } else {
                    const n = r.issues.filter((x) => x.level === 'error').length || 1;
                    entry = { regId, name, status: saveImportHandoff(regId, { text: parts[i]!.body, tables: parts[i]!.tables, images: parts[i]!.images }) ? 'handoff' : 'lost', issues: n };
                }
                made[i] = entry;
                setDone({ ...made });
            }
            setResults(Object.values(made));
            onKeepFirst(parts[0]!);
        } catch (e) {
            setError(`${errorMessage(e)} — 이미 만든 ${Object.keys(made).length}개는 다시 눌러도 또 만들지 않습니다.`);
        } finally {
            setProgress(null);
        }
    }

    return (
        <Card>
            <h2 className="font-semibold">규정 {parts.length}개가 함께 들어 있는 것 같습니다</h2>
            <p className="mt-1 text-sm text-surface-600 dark:text-surface-300">
                규정은 하나씩 따로 관리합니다. 맨 앞 목차의 규정 이름이나, 새 제목 뒤에 제1장·제1조가 다시 나오는 곳에서 나눴습니다. 나뉜 곳과 이름이 맞는지 확인하세요 — 줄 번호를 누르면 원문의 그 줄로 갑니다.
            </p>
            {parts[0]!.startLine > 1 && (
                // 맨 앞 표지·목차는 어느 규정에도 넣지 않는다(2026-12-03, splitBook)
                <p className="mt-1 text-sm text-surface-600 dark:text-surface-300">
                    맨 앞 1~{parts[0]!.startLine - 1}행(표지·목차)은 어느 규정에도 넣지 않습니다.
                </p>
            )}
            <ol className="mt-3 space-y-2 text-sm">
                {parts.map((p, i) => {
                    const r = parsed[i];
                    const errs = r ? r.issues.filter((x) => x.level === 'error').length : 0;
                    return (
                        // 휴대폰에서는 이름 칸이 한 줄을 다 쓰고 줄 범위·배지는 아래로 내려간다(2026-11-26)
                        <li key={p.startLine} className="flex items-start gap-2">
                            <span className="w-6 shrink-0 pt-2 text-right text-surface-500 dark:text-surface-400">{i + 1}.</span>
                            <div className="flex min-w-0 flex-1 flex-wrap items-center gap-x-2 gap-y-1 pt-0.5">
                            {i === 0 ? (
                                <span className="min-w-0 pt-1.5 font-medium">{p.name || '(제목 줄 없음)'} <span className="badge-neutral ml-1">이 규정에 남김</span></span>
                            ) : (
                                <input
                                    className="input w-full sm:w-56"
                                    aria-label={`${i + 1}번째 규정 이름`}
                                    maxLength={140}
                                    value={names[i] ?? ''}
                                    disabled={busy || !!done[i]}
                                    onChange={(e) => setNames((ns) => ns.map((n, k) => (k === i ? e.target.value : n)))}
                                />
                            )}
                            <span className="text-surface-500 dark:text-surface-400">
                                <button type="button" className="underline" onClick={() => onJump(p.startLine)} title="원문의 이 줄로 이동">
                                    {p.startLine}행
                                </button>
                                ~{p.endLine}행{p.tables.length ? ` · 표 ${p.tables.length}개` : ''}{p.images.some(Boolean) ? ` · 그림 ${p.images.filter(Boolean).length}개` : ''}
                            </span>
                            {i > 0 && (done[i] ? <span className="badge-success">만듦</span> : errs ? <span className="badge-warning">오류 {errs}건 — 만든 뒤 고침</span> : <span className="badge-neutral">초안까지 넣음</span>)}
                            </div>
                        </li>
                    );
                })}
            </ol>
            {error && <div className="mt-3"><Notice tone="error">{error}</Notice></div>}
            <div className="mt-4 flex flex-wrap gap-2">
                {isAdmin ? (
                    <button type="button" className="btn-primary" disabled={busy || !namesOk} onClick={() => void createRest()}>
                        <BusySpinner on={busy} />{progress ?? `나머지 ${rest}개를 새 규정으로 만들기`}
                    </button>
                ) : (
                    <button type="button" className="btn-primary" disabled={busy} onClick={() => onKeepFirst(parts[0]!)}>
                        첫 규정만 남기기
                    </button>
                )}
                <button type="button" className="btn-secondary" disabled={busy} onClick={() => {
                    setDismissed(true);
                    onDismiss?.();
                }}>
                    나누지 않고 한 규정으로 가져오기
                </button>
            </div>
            {!isAdmin && <p className="mt-2 text-xs text-surface-500 dark:text-surface-400">새 규정은 기관관리자가 만듭니다. 나머지 규정은 관리자에게 만들어 달라고 한 뒤 각 규정에 붙여 넣으세요.</p>}
            {!namesOk && <p className="mt-2 text-xs text-red-700 dark:text-red-300">이름이 빈 규정이 있습니다.</p>}
        </Card>
    );
}
