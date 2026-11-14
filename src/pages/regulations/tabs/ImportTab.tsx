/**
 * 조문 일괄 가져오기 (IMPORT-01~03).
 *
 * 1. 붙여넣기·TXT → 브라우저에서 분석(외부 AI 없음, 저장 안 함)
 * 2. 방식(병합·범위 대체)과 붙일 위치를 골라 서버에 계획 요청 — 서버가 같은 엔진으로 다시 계산한다
 * 3. 계획을 확인하고 반영 — 서버는 계획을 한 번 더 계산해 미리보기와 같을 때만 저장한다(TX-05)
 * 확정본과 이력은 바뀌지 않는다. 초안만 바뀐다.
 */
import { useEffect, useMemo, useState } from 'react';
import { useUnsavedWarning } from '../../../hooks/useUnsavedWarning';
import { Link } from 'react-router-dom';
import { parseRegulationText, type Article, type ImportMode, type ParseOptions, type PlanItem, type PlanIssue } from '../../../../shared/regulation';
import { useReg } from '../RegulationPage';
import { loadDraft } from '../../../lib/regulationData';
import { callFn, CallError, errorMessage } from '../../../lib/callables';
import { articleHead, KIND_BADGE, FIELD_LABEL } from '../../../components/regulation/articleView';
import { Card, Notice } from '../../../components/common/ui';
import { PRACTICE_SAMPLE } from '../../../lib/practice';

interface PlanResponse {
    ok: boolean;
    issues: PlanIssue[];
    mode: ImportMode;
    draftHash: string;
    planHash: string;
    items: PlanItem[];
    summary: { added: number; modified: number; deleted: number; moved: number; unchanged: number };
    scope: { anchorId: string; anchorPath: string; roots: string[] };
}

export default function ImportTab() {
    const { orgId, reg, commits } = useReg();
    const [text, setText] = useState('');
    const [preamble, setPreamble] = useState<NonNullable<ParseOptions['preamble']>>('error');
    const [mode, setMode] = useState<ImportMode>('MERGE');
    const [anchorId, setAnchorId] = useState('');
    const [draft, setDraft] = useState<Article[]>([]);
    const [plan, setPlan] = useState<PlanResponse | null>(null);
    const [busy, setBusy] = useState(false);
    const [msg, setMsg] = useState<{ tone: 'success' | 'error' | 'warning'; text: string } | null>(null);
    // 붙여 넣고 반영하지 않은 원문이 있으면 새로고침·창 닫기 때 확인한다(반영하면 비워진다)
    useUnsavedWarning(text.trim() !== '');

    useEffect(() => {
        loadDraft(orgId, reg).then(setDraft).catch(() => setDraft([]));
    }, [orgId, reg]);

    const parsed = useMemo(() => (text.trim() ? parseRegulationText(text, { preamble }) : null), [text, preamble]);
    // 입력·방식·위치가 바뀌면 이전 계획은 무효
    useEffect(() => setPlan(null), [text, preamble, mode, anchorId, reg.draftHash]);

    const counts = useMemo(() => {
        const c: Record<string, number> = {};
        for (const a of parsed?.rows ?? []) c[a.type] = (c[a.type] ?? 0) + 1;
        return c;
    }, [parsed]);

    async function readFile(f: File) {
        setText(await f.text());
    }

    async function requestPlan() {
        if (!parsed?.ok) return;
        setBusy(true);
        setMsg(null);
        try {
            const p = await callFn<unknown, PlanResponse>('previewImportPlan', { orgId, regId: reg.id, incoming: parsed.rows, mode, anchorId: anchorId || undefined });
            setPlan(p);
        } catch (e) {
            setMsg({ tone: 'error', text: errorMessage(e) });
        } finally {
            setBusy(false);
        }
    }

    async function apply() {
        if (!plan?.ok || !parsed) return;
        if (plan.summary.deleted > 0 && !window.confirm(`기존 하위 항목 ${plan.summary.deleted}개가 초안에서 삭제됩니다. 계속할까요?`)) return;
        setBusy(true);
        setMsg(null);
        try {
            await callFn('applyImport', { orgId, regId: reg.id, incoming: parsed.rows, mode, anchorId: anchorId || undefined, draftHash: plan.draftHash, planHash: plan.planHash });
            setMsg({ tone: 'success', text: '초안에 반영했습니다. ‘규정 편집’에서 확인한 뒤 ‘검토·확정’으로 진행하세요.' });
            setText('');
        } catch (e) {
            setMsg({ tone: e instanceof CallError && e.isConflict ? 'warning' : 'error', text: errorMessage(e) });
        } finally {
            setBusy(false);
        }
    }

    const anchors = draft.filter((a) => ['장', '절', '조', '부칙'].includes(a.type));
    const changedItems = plan?.items.filter((i) => i.status !== '동일') ?? [];

    return (
        <div className="space-y-4">
            {commits.length === 0 && (
                <Notice tone="info" title="처음 등록하는 순서">
                    원문 가져오기 → 초안 반영 → ‘규정 편집’에서 전체 본문 대조 → ‘검토·확정’에서 기존 승인일·시행일·근거를 넣고 기준본으로 이관합니다.
                </Notice>
            )}
            <Card>
                <h2 className="font-semibold">1. 원문 입력</h2>
                <p className="mt-1 text-sm text-surface-500 dark:text-surface-400">규정 전문을 붙여 넣거나 TXT 파일을 고르세요. 분석은 이 브라우저에서만 하며 저장하지 않습니다.</p>
                <div className="mt-3 space-y-2">
                    <label className="sr-only" htmlFor="imp-text">규정 원문</label>
                    <textarea id="imp-text" className="input min-h-56 font-[inherit]" value={text} onChange={(e) => setText(e.target.value)} placeholder={'제1장 총칙\n제1조(목적) 이 규정은 …'} />
                    <div className="flex flex-wrap items-center gap-3 text-sm">
                        {reg.practice && (
                            <button type="button" className="btn-primary btn-sm" onClick={() => setText(PRACTICE_SAMPLE)}>
                                예문 넣기
                            </button>
                        )}
                        <label className="btn-secondary btn-sm cursor-pointer">
                            TXT 파일 열기
                            <input type="file" accept=".txt,text/plain" className="sr-only" onChange={(e) => e.target.files?.[0] && void readFile(e.target.files[0])} />
                        </label>
                        <span className="text-surface-400 dark:text-surface-500">{text.length.toLocaleString()} / 300,000자</span>
                    </div>
                </div>
            </Card>

            {parsed && (
                <Card>
                    <h2 className="font-semibold">2. 분석 결과</h2>
                    <p className="mt-1 text-sm text-surface-600 dark:text-surface-300">
                        총 {parsed.rows.length}개 항목 — {Object.entries(counts).map(([k, v]) => `${k} ${v}`).join(', ')}
                    </p>
                    {parsed.preamble.length > 0 && (
                        <div className="mt-3 flex flex-wrap items-center gap-2 text-sm">
                            <span>첫 조문 앞의 내용 {parsed.preamble.length}줄:</span>
                            <select className="input w-auto" value={preamble} onChange={(e) => setPreamble(e.target.value as typeof preamble)} aria-label="첫 조문 앞 내용 처리">
                                <option value="error">처리 방식 선택 필요</option>
                                <option value="exclude">제외</option>
                                <option value="keep">‘기타’ 항목으로 보존</option>
                            </select>
                        </div>
                    )}
                    {parsed.issues.length > 0 && (
                        <ul className="mt-3 max-h-60 space-y-1 overflow-y-auto text-sm">
                            {parsed.issues.map((i, k) => (
                                <li key={k} className={i.level === 'error' ? 'text-red-700 dark:text-red-300' : 'text-amber-700 dark:text-amber-300'}>
                                    {i.level === 'error' ? '오류' : '경고'}
                                    {i.line ? ` ${i.line}행` : ''}: {i.message}
                                </li>
                            ))}
                        </ul>
                    )}
                    {!parsed.ok && <div className="mt-3"><Notice tone="error">오류를 고친 뒤 다시 분석하세요. 오류가 있으면 반영할 수 없습니다.</Notice></div>}
                </Card>
            )}

            {parsed?.ok && (
                <Card>
                    <h2 className="font-semibold">3. 반영 방식</h2>
                    <div className="mt-3 grid gap-3 sm:grid-cols-2">
                        <div>
                            <label className="label" htmlFor="imp-mode">방식</label>
                            <select id="imp-mode" className="input" value={mode} onChange={(e) => setMode(e.target.value as ImportMode)}>
                                <option value="MERGE">병합 — 입력한 조문만 갱신, 나머지 유지</option>
                                <option value="REPLACE_SCOPED">범위 대체 — 입력한 조·부칙·별표의 빠진 하위 항목 삭제</option>
                            </select>
                        </div>
                        <div>
                            <label className="label" htmlFor="imp-anchor">붙일 위치 (부분 입력일 때)</label>
                            <select id="imp-anchor" className="input" value={anchorId} onChange={(e) => setAnchorId(e.target.value)}>
                                <option value="">전체 원문 (최상위부터)</option>
                                {anchors.map((a) => <option key={a.id} value={a.id}>{a.type} {articleHead(a)}</option>)}
                            </select>
                        </div>
                    </div>
                    <button type="button" className="btn-primary mt-4" disabled={busy} onClick={() => void requestPlan()}>
                        {busy && !plan ? '계산 중…' : '기존 초안과 비교하기'}
                    </button>
                </Card>
            )}

            {plan && (
                <Card>
                    <h2 className="font-semibold">4. 반영 계획</h2>
                    {plan.issues.map((i, k) => (
                        <div key={k} className="mt-2"><Notice tone={i.level === 'error' ? 'error' : 'warning'}>{i.message}</Notice></div>
                    ))}
                    {plan.ok && (
                        <>
                            <p className="mt-2 text-sm">
                                신설 {plan.summary.added} · 수정 {plan.summary.modified} · 삭제 {plan.summary.deleted} · 이동 {plan.summary.moved} · 동일 {plan.summary.unchanged}
                            </p>
                            <ul className="mt-3 max-h-80 space-y-1 overflow-y-auto text-sm">
                                {changedItems.map((it) => {
                                    const a = (it.after ?? it.before)!;
                                    return (
                                        <li key={it.articleId} className="flex items-start gap-2">
                                            <span className={KIND_BADGE[it.status] ?? 'badge-neutral'}>{it.status}</span>
                                            <span>
                                                {a.type} {articleHead(a) || a.body.slice(0, 30)}
                                                {it.fields.length > 0 && <span className="text-surface-400 dark:text-surface-500"> ({it.fields.map((f) => FIELD_LABEL[f]).join('·')})</span>}
                                            </span>
                                        </li>
                                    );
                                })}
                                {changedItems.length === 0 && <li className="text-surface-500 dark:text-surface-400">기존 초안과 같습니다. 반영할 변경이 없습니다.</li>}
                            </ul>
                            <button type="button" className="btn-primary mt-4" disabled={busy || changedItems.length === 0} onClick={() => void apply()}>
                                {busy ? '반영 중…' : '초안에 반영'}
                            </button>
                        </>
                    )}
                </Card>
            )}

            {msg && (
                <Notice tone={msg.tone}>
                    {msg.text}
                    {msg.tone === 'success' && (
                        <> <Link className="underline" to={`/app/r/${reg.id}/edit`}>규정 편집으로 이동</Link></>
                    )}
                </Notice>
            )}
        </div>
    );
}
