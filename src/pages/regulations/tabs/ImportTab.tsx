/**
 * 조문 일괄 가져오기 (IMPORT-01~03).
 *
 * 1. 붙여넣기·TXT·HWPX·DOCX → 브라우저에서 분석(외부 AI 없음, 저장 안 함). PDF는 HWP처럼 서버(kordoc)에서 읽고, 읽은 뒤 대조 경고를 띄운다(2026-11-26)
 *    옛 한글(.hwp)은 브라우저가 읽지 못해 서버(readHwpFile, kordoc)에서 읽어 같은 모양(줄·표)으로 받는다 — 파일은 저장하지 않는다
 *    HWPX는 본문 글과 표를 따로 읽어, 표 자리에 "[표 n]" 줄을 두고 분석 뒤 그 자리의 조문 비고에 표를 붙인다(2026-11-14)
 * 2. 방식(병합·범위 대체)과 붙일 위치를 골라 서버에 계획 요청 — 서버가 같은 엔진으로 다시 계산한다
 * 3. 계획을 확인하고 반영 — 서버는 계획을 한 번 더 계산해 미리보기와 같을 때만 저장한다(TX-05)
 * 확정본과 이력은 바뀌지 않는다. 초안만 바뀐다.
 */
import { useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import { useUnsavedWarning } from '../../../hooks/useUnsavedWarning';
import { Link, useNavigate } from 'react-router-dom';
import { BookSplitPanel, type BookSplitHandle } from '../../../components/regulation/BookSplitPanel';
import { ImportGuidePanel } from '../../../components/regulation/ImportGuidePanel';
import { importGuide, type GuideActionId } from '../../../lib/importGuide';
import { BulkFixChanges } from '../../../components/regulation/BulkFixChanges';
import { aiLevelBlocks, planAiLevels, type AiLevelPlan } from '../../../lib/aiLevels';
import type { AiLevelAnswer } from '../../../../shared/ai/importLevels';
import { useAuth } from '../../../hooks/useAuth';
import { takeImportHandoff } from '../../../lib/importHandoff';
import { fixesFor, planAllFixes, type ImportFix } from '../../../lib/importFixes';
import { groupIssues, lineSummary } from '../../../lib/issueGroups';
import { checkImportFormat, isTocEntry, parseRegulationText, splitRegulationBook, type Article, type ImportMode, type ParseOptions, type PlanItem, type ParseIssue, type PlanIssue, type RichImage, type RichTable } from '../../../../shared/regulation';
import { readImportFile } from '../../../lib/importFile';
import { useOrgFeature } from '../../../lib/orgPublic';
import { useReg } from '../RegulationPage';
import { loadDraft } from '../../../lib/regulationData';
import { callFn, CallError, errorMessage } from '../../../lib/callables';
import { articleHead, articleText, KIND_BADGE, FIELD_LABEL } from '../../../components/regulation/articleView';
import { BeforeAfter } from '../../../components/regulation/WordDiff';
import { Card, Notice, BusySpinner } from '../../../components/common/ui';
import { PRACTICE_SAMPLE } from '../../../lib/practice';
import { confirmDialog } from '../../../components/common/ConfirmDialog';
import { ImportDraftNotice } from '../../../components/regulation/ImportDraftNotice';
import { ICON, Icon } from '../../../components/common/icons';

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


/**
 * 원문 칸에서 pos 글자가 놓인 줄의 위쪽 위치(px) — 긴 줄은 칸 안에서 여러 줄로 접히므로 줄 수 × 줄 높이로 셈하면
 * 뒤쪽 줄일수록 위치가 크게 어긋나 그 줄이 화면 밖에 있었다(2026-12-21, 108행으로 가기를 눌러도 어딘지 못 찾음).
 * 같은 폭·글꼴의 보이지 않는 칸에 pos 앞 글만 넣어 높이를 잰다.
 */
function textTopOf(ta: HTMLTextAreaElement, pos: number): number {
    const cs = getComputedStyle(ta);
    const m = document.createElement('textarea');
    for (const k of ['fontFamily', 'fontSize', 'fontWeight', 'letterSpacing', 'lineHeight', 'paddingLeft', 'paddingRight', 'paddingTop', 'borderLeftWidth', 'borderRightWidth', 'boxSizing', 'whiteSpace', 'wordBreak', 'overflowWrap', 'tabSize'] as const) {
        m.style[k] = cs[k];
    }
    m.style.width = `${ta.offsetWidth}px`;
    m.style.position = 'absolute';
    m.style.visibility = 'hidden';
    m.style.top = '0';
    m.style.left = '-9999px';
    m.style.height = '0';
    m.style.paddingBottom = '0';
    m.style.overflowY = 'scroll'; // 원문 칸처럼 세로 막대 폭을 빼고 접는다
    m.rows = 1;
    m.value = ta.value.slice(0, pos);
    document.body.appendChild(m);
    const lh = parseFloat(cs.lineHeight) || 24;
    // pos가 줄 맨 앞이면 앞 글 높이가 곧 그 줄의 위쪽이다(마지막 빈 줄 한 칸 포함이라 한 줄 뺌)
    const top = m.scrollHeight - lh;
    m.remove();
    return Math.max(0, top);
}

export default function ImportTab() {
    const { orgId, reg, commits } = useReg();
    const [text, setText] = useState('');
    // HWPX에서 읽은 표 — 원문의 "[표 n]" 줄 자리에 붙는다. 원문을 비우거나 다른 파일을 열면 바뀐다
    const [tables, setTables] = useState<RichTable[]>([]);
    // 파일에서 꺼내 줄인 그림 — 원문의 "[그림 n]" 줄 자리 조문 비고에 붙는다(2026-11-26). 못 넣은 그림은 null
    const [images, setImages] = useState<(RichImage | null)[]>([]);
    // AI 원문 정리 — 기관이 켰을 때만. 정리 전 글을 기억해 [되돌리기]를 둔다
    const aiCleanup = useOrgFeature(orgId, 'aiImportCleanup');
    const [beforeClean, setBeforeClean] = useState<string | null>(null);
    const [cleanMsg, setCleanMsg] = useState<{ tone: 'success' | 'warning' | 'error'; text: string } | null>(null);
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

    useEffect(() => {
        if (!text.trim()) {
            setTables([]);
            setImages([]);
        }
    }, [text]);

    // 규정집을 나눠 새로 만든 규정이면 넘겨받은 원문을 넣어 둔다(2026-11-26, BookSplitPanel). 위 효과보다 뒤에 둬야 표가 지워지지 않는다
    const [handedOff, setHandedOff] = useState<string | null>(null);
    // 규정집 나누기를 거쳤는지(넘겨받았거나 이 화면에서 나눔) — 도우미 단계 표시용(2026-12-03)
    const [splitDone, setSplitDone] = useState(false);
    const [splitProgress, setSplitProgress] = useState<string | null>(null);
    useEffect(() => {
        const h = takeImportHandoff(reg.id);
        if (!h) return;
        setText(h.text);
        setTables(h.tables);
        setImages(h.images);
        if (h.preamble) setPreamble(h.preamble);
        setHandedOff(h.text);
        setSplitDone(true);
    }, [reg.id]);
    const { isAdmin } = useAuth();

    // 분석 + 표 붙이기 — 표는 분석기 안에서 연혁 분리·검증보다 먼저 붙는다(조문 끝 연혁 + [표 n]도 바르게, 2026-11-15).
    // 분석은 늦춘 값(useDeferredValue)으로 — 30만 자 원문에서도 글자를 칠 때 입력이 밀리지 않게
    const deferredText = useDeferredValue(text);
    const analyzing = deferredText !== text;
    const parsed = useMemo(() => {
        if (!deferredText.trim()) return null;
        return parseRegulationText(deferredText, { preamble, tables, images });
    }, [deferredText, preamble, tables, images]);
    // 오류 바로 고치기(2026-11-26, lib/importFixes) — 원문 칸만 바꾸고, 고친 직후에는 [되돌리기]를 둔다
    const issueLines = useMemo(() => deferredText.split('\n'), [deferredText]);
    const rowById = useMemo(() => new Map((parsed?.rows ?? []).map((a) => [a.id, a])), [parsed]);
    const [titleEdit, setTitleEdit] = useState<{ k: number; value: string; fix: ImportFix } | null>(null);
    const [beforeFix, setBeforeFix] = useState<string | null>(null);
    const [fixedText, setFixedText] = useState<string | null>(null);
    const [fixMsg, setFixMsg] = useState<string | null>(null);
    function applyFix(fix: ImportFix, input?: string) {
        setFixMsg(null);
        if (analyzing) return;
        const next = fix.apply(text, input);
        if (next === null) {
            setFixMsg(fix.input ? '제목에는 괄호와 줄바꿈을 넣을 수 없습니다.' : '이 줄은 자동으로 고칠 수 없습니다. 원문 칸에서 직접 고치세요.');
            return;
        }
        setBeforeFix(text);
        setFixedText(next);
        setTitleEdit(null);
        setText(next);
    }
    function undoFix() {
        if (beforeFix === null) return;
        setText(beforeFix);
        setBeforeFix(null);
        setFixedText(null);
    }
    // 규정 여러 개가 한 원문에 들어 있는지(2026-11-26) — 2개 이상이면 나눠 만들기 안내를 띄운다
    const bookParts = useMemo(() => (deferredText.trim() ? splitRegulationBook(deferredText, tables, images) : []), [deferredText, tables, images]);
    // 나누기 안내를 닫았는지 — 닫지 않았으면 아래 분석 결과가 규정집 전체를 한 규정으로 본 것임을 알린다(2026-12-03)
    const bookSig = bookParts.map((p) => `${p.startLine}:${p.name}`).join('|');
    const [bookDismissedSig, setBookDismissedSig] = useState<string | null>(null);
    const bookPending = bookParts.length > 1 && bookDismissedSig !== bookSig;
    // 나누기 전 한 덩어리로 본 오류·경고는 접어 둔다 — 나누면 대부분 사라진다(2026-12-03)
    const [showBookIssues, setShowBookIssues] = useState(false);
    // 오류는 한 줄씩 먼저, 같은 종류 경고는 묶어서(2026-12-03, lib/issueGroups)
    const issueView = useMemo(() => groupIssues(parsed?.issues ?? []), [parsed]);
    // 오류 한 번에 고치기(2026-12-03, lib/bulkFixes) — 번호 단계 뒤바뀜·조 없는 지침·끝에 붙은 참고 글.
    // 고친 원문을 다시 분석해 오류가 실제로 줄 때만 보인다(줄어드는 건수를 함께 알린다). 나누기 전 규정집 전체에는 내지 않는다
    const bulk = useMemo(() => {
        if (analyzing || bookPending || !parsed || parsed.ok) return null;
        // 2026-12-04: 남은 '같은 번호가 두 번'도 앞 번호에 이어 매긴다(lib/importFixes planAllFixes — 나누기 자동 고치기와 같은 계산)
        return planAllFixes(deferredText, (t) => parseRegulationText(t, { preamble, tables, images }), parsed);
    }, [analyzing, bookPending, parsed, deferredText, preamble, tables, images]);
    const [bulkOpen, setBulkOpen] = useState(false);
    function applyBulk() {
        if (!bulk || analyzing) return;
        setFixMsg(null);
        setBeforeFix(text);
        setFixedText(bulk.text);
        setTitleEdit(null);
        setBulkOpen(false);
        setText(bulk.text);
    }
    const textRef = useRef<HTMLTextAreaElement>(null);
    const fileRef = useRef<HTMLInputElement>(null);
    const [dragOver, setDragOver] = useState(false);
    // 읽는 중인 파일 이름 — HWP는 서버에서 읽어 몇 초 걸리므로 무엇을 하는지 보여 준다(2026-11-16)
    const [reading, setReading] = useState<string | null>(null);
    /** 오류의 N행을 누르면 원문 칸의 그 줄로 이동해 선택한다(위에서 1/3쯤에 오게) */
    function jumpToLine(line: number) {
        const ta = textRef.current;
        if (!ta) return;
        const lines = ta.value.split('\n');
        const start = lines.slice(0, line - 1).reduce((n, l) => n + l.length + 1, 0);
        const end = start + (lines[line - 1]?.length ?? 0);
        ta.focus();
        ta.setSelectionRange(start, end);
        ta.scrollTop = Math.max(0, textTopOf(ta, start) - ta.clientHeight / 3);
    }
    // 입력·방식·위치가 바뀌면 이전 계획은 무효
    useEffect(() => setPlan(null), [text, deferredText, preamble, mode, anchorId, reg.draftHash]);

    // 형식 확인(2026-11-15) — 번호 건너뜀·없는 조 인용·번호 꼴 섞임·부칙 시행일. 원문은 고치지 않고 알려만 준다.
    // 승인된 규정을 그대로 옮기는 단계라서다. 부분 입력이면 기존 초안의 조를 인용해도 '없음'이 아니다
    const formatNotes = useMemo(
        () => (parsed?.ok ? checkImportFormat(parsed.rows, { known: draft, partial: anchorId !== '' }) : []),
        [parsed, draft, anchorId],
    );

    const counts = useMemo(() => {
        const c: Record<string, number> = {};
        for (const a of parsed?.rows ?? []) c[a.type] = (c[a.type] ?? 0) + 1;
        return c;
    }, [parsed]);

    // 파일을 읽은 뒤의 경고(PDF는 줄바꿈·띄어쓰기·표가 원본과 다를 수 있음, 2026-11-26) — 그 파일의 글이 원문 칸에 있는 동안만 보인다
    const [fileNotice, setFileNotice] = useState<{ text: string; forText: string } | null>(null);
    async function readFile(f: File) {
        setMsg(null);
        setReading(f.name);
        const r = await readImportFile(f, setBusy).finally(() => setReading(null));
        if (!r.ok) {
            setMsg({ tone: r.tone, text: r.message });
            return;
        }
        setText(r.text);
        setTables(r.tables);
        setImages(r.images);
        setFileNotice(r.notice ? { text: r.notice, forText: r.text } : null);
    }

    async function cleanWithAi() {
        setBusy(true);
        setCleanMsg(null);
        try {
            const r = await callFn<unknown, { text: string; cleaned: number; kept: number; failed: number; chunks: number }>('cleanImportText', { orgId, regId: reg.id, text });
            if (r.text === text.trim()) {
                setCleanMsg({ tone: 'success', text: '고칠 줄바꿈이 없었습니다. 원문 그대로입니다.' });
                return;
            }
            setBeforeClean(text);
            setText(r.text);
            const notes = [
                `${r.chunks}개 부분 중 ${r.cleaned}개를 정리했습니다.`,
                r.kept ? `${r.kept}개는 AI가 글자를 바꿔 원문 그대로 두었습니다.` : '',
                r.failed ? `${r.failed}개는 정리하지 못해 원문 그대로 두었습니다.` : '',
                '아래 분석 결과로 조·항·호가 맞게 나뉘었는지 확인하세요.',
            ].filter(Boolean);
            setCleanMsg({ tone: r.kept || r.failed ? 'warning' : 'success', text: notes.join(' ') });
        } catch (e) {
            setCleanMsg({ tone: 'error', text: errorMessage(e) });
        } finally {
            setBusy(false);
        }
    }

    // AI 번호 단계 정리(2026-12-04, lib/aiLevels·서버 suggestImportLevels) — 규칙(한 번에 고치기)으로 못 고친 오류가 남았을 때 마지막 단계.
    // 오류가 난 조의 줄만 보내고, AI가 고른 단계대로 번호 표시만 바꾼 제안을 보인다. 원문이 바뀌면 제안은 버린다
    const [aiLevels, setAiLevels] = useState<{ base: string; plan: AiLevelPlan } | null>(null);
    const [aiLevelsBusy, setAiLevelsBusy] = useState(false);
    const [aiLevelsMsg, setAiLevelsMsg] = useState<{ tone: 'warning' | 'error'; text: string; base: string } | null>(null);
    const [aiLevelsOpen, setAiLevelsOpen] = useState(false);
    const aiPlan = aiLevels && aiLevels.base === deferredText && !analyzing ? aiLevels.plan : null;
    const aiLevelsReady = aiCleanup && !!parsed && !parsed.ok && !bookPending && !bulk && !analyzing && !aiPlan;
    async function askAiLevels() {
        if (!parsed || parsed.ok || analyzing || aiLevelsBusy) return;
        const base = text;
        const current = parsed;
        const { blocks, cut } = aiLevelBlocks(base, current);
        setAiLevelsMsg(null);
        if (!blocks.length) {
            setAiLevelsMsg({ tone: 'warning', text: 'AI에게 보낼 번호 줄이 없습니다. 오류가 난 줄로 가서 직접 고쳐 주세요.', base });
            return;
        }
        setAiLevelsBusy(true);
        try {
            const r = await callFn<unknown, { levels: AiLevelAnswer[]; asked: number; failed: number }>('suggestImportLevels', { orgId, regId: reg.id, blocks });
            const p = planAiLevels(base, r.levels, (t) => parseRegulationText(t, { preamble, tables, images }), current);
            if (!p) {
                setAiLevelsMsg({ tone: 'warning', text: 'AI가 고른 단계로 바꿔도 오류가 줄지 않아 원문을 그대로 두었습니다. 오류가 난 줄로 가서 직접 고쳐 주세요.', base });
                return;
            }
            setAiLevels({ base, plan: p });
            setAiLevelsOpen(false);
            if (cut || r.failed) setAiLevelsMsg({ tone: 'warning', text: `오류가 난 곳이 많아 일부만 AI에게 보냈습니다${r.failed ? `(${r.failed}곳은 답을 받지 못함)` : ''}. 고친 뒤 남은 오류는 다시 맡기거나 직접 고쳐 주세요.`, base });
        } catch (e) {
            setAiLevelsMsg({ tone: 'error', text: errorMessage(e), base });
        } finally {
            setAiLevelsBusy(false);
        }
    }
    function applyAiLevels() {
        if (!aiPlan || analyzing) return;
        setFixMsg(null);
        setBeforeFix(text);
        setFixedText(aiPlan.text);
        setTitleEdit(null);
        setAiLevels(null);
        setAiLevelsMsg(null);
        setText(aiPlan.text);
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
        if (plan.summary.deleted > 0 && !await confirmDialog({ title: '가져온 내용을 초안에 반영할까요?', body: `기존 하위 항목 ${plan.summary.deleted}개가 초안에서 삭제됩니다.`, confirmLabel: '반영' })) return;
        setBusy(true);
        setMsg(null);
        try {
            await callFn('applyImport', { orgId, regId: reg.id, incoming: parsed.rows, mode, anchorId: anchorId || undefined, draftHash: plan.draftHash, planHash: plan.planHash });
            setMsg({ tone: 'success', text: '초안에 반영했습니다. ‘규정 편집’에서 확인한 뒤 ‘검토·확정’으로 진행하세요.' });
            setApplied(true);
            setText('');
        } catch (e) {
            setMsg({ tone: e instanceof CallError && e.isConflict ? 'warning' : 'error', text: errorMessage(e) });
        } finally {
            setBusy(false);
        }
    }

    const anchors = draft.filter((a) => ['장', '절', '조', '부칙'].includes(a.type));
    const changedItems = plan?.items.filter((i) => i.status !== '동일') ?? [];

    // 가져오기 도우미(2026-12-03, lib/importGuide) — 지금 할 일 하나와 단추를 오른쪽(휴대폰은 위)에 보인다. 규칙이며 AI가 아니다
    const navigate = useNavigate();
    const splitRef = useRef<BookSplitHandle>(null);
    const [applied, setApplied] = useState(false);
    useEffect(() => {
        if (text.trim()) setApplied(false);
    }, [text]);
    const [errorIndex, setErrorIndex] = useState(0);
    const errorList = issueView.errors.map((e) => e.issue);
    const currentError = errorList.length ? errorList[Math.min(errorIndex, errorList.length - 1)]! : null;
    const errorFixes = currentError && !analyzing ? fixesFor(currentError, currentError.articleId ? rowById.get(currentError.articleId) : undefined, issueLines, parsed ?? undefined).filter((f) => !f.input) : [];
    const guide = importGuide({
        hasText: text.trim() !== '',
        working: splitProgress ? `새 규정을 만드는 중이에요 — ${splitProgress}` : reading ? `‘${reading}’ 읽는 중이에요` : analyzing ? '원문을 분석하는 중이에요' : aiLevelsBusy ? 'AI가 번호 단계를 고르는 중이에요(오류가 난 곳만 보냈어요)' : busy ? (plan?.ok ? '초안에 넣는 중이에요' : '계산하는 중이에요') : null,
        practice: !!reg.practice,
        isAdmin,
        bookParts: bookParts.length,
        bookPending,
        splitDone,
        preamble,
        preambleLines: parsed?.preamble.length ?? 0,
        preambleToc: (parsed?.preamble ?? []).some((p) => isTocEntry(p.text) || /^[<〈[(]?\s*목\s*차/.test(p.text.trim())),
        errors: errorList,
        errorIndex,
        errorFixes,
        bulk: bulk ? { before: bulk.before, after: bulk.after, lines: bulk.lines } : null,
        canUndo: beforeFix !== null && fixedText === text,
        ok: !!parsed?.ok,
        rows: parsed?.rows.length ?? 0,
        plan: plan ? { ok: plan.ok, changed: changedItems.length, added: plan.summary.added, modified: plan.summary.modified, deleted: plan.summary.deleted, problem: plan.issues.map((i) => i.message).join(' ') || undefined } : null,
        applied: applied && !text.trim(),
        ai: { available: aiLevelsReady && !busy, plan: aiPlan ? { before: aiPlan.before, after: aiPlan.after, lines: aiPlan.lines } : null },
    });
    function scrollToId(id: string) {
        document.getElementById(id)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
    function keepFirst(p: (typeof bookParts)[number]) {
        setText(p.text);
        setTables(p.tables);
        setImages(p.images);
        setSplitDone(true);
    }
    function onGuide(id: GuideActionId) {
        if (id.startsWith('fix:')) {
            const f = errorFixes.find((x) => `fix:${x.key}` === id);
            if (f) applyFix(f);
            return;
        }
        switch (id) {
            case 'open-file': fileRef.current?.click(); break;
            case 'focus-text': textRef.current?.focus(); break;
            case 'sample': setText(PRACTICE_SAMPLE); break;
            case 'split-create': splitRef.current?.create(); break;
            case 'split-keep-first': if (bookParts[0]) keepFirst(bookParts[0]); break;
            case 'split-dismiss': setBookDismissedSig(bookSig); break;
            case 'show-split': scrollToId('imp-split'); break;
            case 'preamble-keep': setPreamble('keep'); break;
            case 'preamble-exclude': setPreamble('exclude'); break;
            case 'jump-preamble': jumpToLine(parsed?.preamble[0]?.line ?? 1); break;
            case 'bulk-apply': applyBulk(); break;
            case 'bulk-preview': setBulkOpen(true); scrollToId('imp-bulk'); break;
            case 'jump-error': if (currentError?.line) jumpToLine(currentError.line); break;
            case 'next-error': setErrorIndex((k) => (errorList.length ? (Math.min(k, errorList.length - 1) + 1) % errorList.length : 0)); break;
            case 'show-errors': scrollToId('imp-result'); break;
            case 'compare': void requestPlan(); break;
            case 'apply': void apply(); break;
            case 'show-plan': scrollToId('imp-plan'); break;
            case 'go-edit': navigate(`/app/r/${reg.id}/edit`); break;
            case 'undo-fix': undoFix(); break;
            case 'ai-levels': void askAiLevels(); break;
            case 'ai-apply': applyAiLevels(); break;
            case 'ai-preview': setAiLevelsOpen(true); scrollToId('imp-ai-levels'); break;
            case 'ai-dismiss': setAiLevels(null); setAiLevelsOpen(false); break;
        }
    }

    /** 오류·경고 한 줄 — 오류는 [고치기] 단추와 함께(2026-11-26). k는 분석 결과 issues의 원래 위치 */
    function renderIssue(i: ParseIssue, k: number) {
        // 고치기 단추(2026-11-26) — 분석이 원문을 따라잡았을 때만(줄 번호가 어긋나지 않게)
        const fixes = analyzing ? [] : fixesFor(i, i.articleId ? rowById.get(i.articleId) : undefined, issueLines, parsed ?? undefined);
        const editing = titleEdit?.k === k ? titleEdit : null;
        return (
            <li key={k} className={i.level === 'error' ? 'text-red-700 dark:text-red-300' : 'text-amber-700 dark:text-amber-300'}>
                {i.level === 'error' ? '오류' : '경고'}
                {'line' in i && i.line ? (
                    <>
                        {' '}
                        <button type="button" className="font-semibold underline" onClick={() => jumpToLine(i.line!)} title="원문의 이 줄로 이동">
                            {i.line}행
                        </button>
                    </>
                ) : (
                    ''
                )}
                : {i.message}
                {fixes.length > 0 && !editing && (
                    <span className="ml-2 inline-flex flex-wrap gap-1 align-middle">
                        {fixes.map((f) => (
                            <button
                                key={f.key}
                                type="button"
                                className="btn-secondary btn-sm"
                                aria-label={`${i.line}행 ${f.label}`}
                                onClick={() => (f.input ? setTitleEdit({ k, value: '', fix: f }) : applyFix(f))}
                            >
                                {f.label}
                            </button>
                        ))}
                    </span>
                )}
                {editing && (
                    <form
                        className="mt-1 flex flex-wrap items-center gap-2"
                        onSubmit={(e) => {
                            e.preventDefault();
                            applyFix(editing.fix, editing.value);
                        }}
                    >
                        <input
                            className="input w-48 max-w-full"
                            autoFocus
                            aria-label={editing.fix.input!.label}
                            placeholder={editing.fix.input!.placeholder}
                            value={editing.value}
                            maxLength={60}
                            onChange={(e) => setTitleEdit({ ...editing, value: e.target.value })}
                        />
                        <button className="btn-primary btn-sm" disabled={!editing.value.trim()}>
                            넣기
                        </button>
                        <button type="button" className="btn-secondary btn-sm" onClick={() => setTitleEdit(null)}>
                            취소
                        </button>
                    </form>
                )}
            </li>
        );
    }

    return (
        <div className="lg:grid lg:grid-cols-[minmax(0,1fr)_17rem] lg:items-start lg:gap-5">
        <aside className="mb-4 lg:sticky lg:top-4 lg:order-2 lg:mb-0" aria-label="가져오기 도우미">
            <ImportGuidePanel guide={guide} onAction={onGuide} />
        </aside>
        <div className="min-w-0 space-y-4 lg:order-1">
            {commits.length === 0 && (
                <Notice tone="info" title="처음 등록하는 순서">
                    원문 가져오기 → 초안 반영 → ‘규정 편집’에서 전체 본문 대조 → ‘검토·확정’에서 기존 승인일·시행일·근거를 넣고 기준본으로 이관합니다.
                </Notice>
            )}
            {/* 2026-11-16 이미 만든 초안(AI와 상의 등)에 다른 파일을 넣으면 같은 번호끼리 합쳐져 섞일 수 있어 먼저 알린다 */}
            <ImportDraftNotice count={draft.length} hasCommit={commits.length > 0} />
            <Card>
                <h2 className="font-semibold">1. 원문 입력</h2>
                <p className="mt-1 text-sm text-surface-500 dark:text-surface-400">
                    규정 전문을 붙여 넣거나 TXT·HWP·HWPX·DOCX·PDF 파일을 고르세요. 한글(HWP·HWPX)·워드(DOCX)는 별표의 표를 표 그대로, 워드의 자동 번호(①, 1.,
                    가.)도 살려 가져옵니다(옛 워드 .doc는 .docx로 저장해 여세요). PDF도 표까지 읽지만 원본보다 덜 정확해, 원본 한글·워드 파일이 있으면
                    그쪽을 쓰세요(스캔한 PDF는 읽지 못합니다). 분석은 이 브라우저에서 하며 저장하지 않습니다. HWP·PDF만 서버에서 읽고 바로 버립니다.
                </p>
                <div className="mt-3 space-y-2">
                    <label className="sr-only" htmlFor="imp-text">규정 원문</label>
                    {/* 파일을 끌어다 놓아도 연다 — 2026-11-16 테두리만 굵어져 받는지 알기 어려웠다: 놓을 때 안내·읽는 중 표시를 칸 위에 띄운다 */}
                    <div
                        onDragOver={(e) => {
                            if (!e.dataTransfer.types.includes('Files')) return;
                            e.preventDefault();
                            e.dataTransfer.dropEffect = 'copy';
                            setDragOver(true);
                        }}
                        onDragLeave={(e) => {
                            // 안쪽 요소로 옮겨 갈 때는 끄지 않는다(깜빡임 방지)
                            if (e.currentTarget.contains(e.relatedTarget as Node | null)) return;
                            setDragOver(false);
                        }}
                        onDrop={(e) => {
                            if (!e.dataTransfer.files.length) return;
                            e.preventDefault();
                            setDragOver(false);
                            void readFile(e.dataTransfer.files[0]!);
                        }}
                        className={`relative rounded-xl ${dragOver ? 'ring-2 ring-primary-500 ring-offset-2 dark:ring-offset-surface-900' : ''}`}
                    >
                        {(dragOver || reading) && (
                            <div
                                className="pointer-events-none absolute inset-0 z-10 flex flex-col items-center justify-center gap-2 rounded-xl border-2 border-dashed border-primary-400 bg-primary-50/95 text-center text-primary-800 dark:border-primary-500 dark:bg-surface-900/95 dark:text-primary-200"
                                role={reading ? 'status' : undefined}
                            >
                                {reading ? <BusySpinner on /> : <Icon d={ICON.upload} className="h-8 w-8" />}
                                <p className="font-semibold">{reading ? `‘${reading}’ 읽는 중…` : '여기에 놓으면 파일을 엽니다'}</p>
                                <p className="text-sm">{reading ? (/\.(hwp|pdf)$/i.test(reading) ? '옛 한글(.hwp)·PDF는 서버에서 읽어 몇 초 걸립니다.' : '잠시만 기다려 주세요.') : 'TXT·HWP·HWPX·DOCX·PDF'}</p>
                            </div>
                        )}
                        <textarea
                            ref={textRef}
                            id="imp-text"
                            className="input min-h-56 font-[inherit]"
                            value={text}
                            onChange={(e) => setText(e.target.value)}
                            placeholder={'제1장 총칙\n제1조(목적) 이 규정은 …\n\n(파일을 여기로 끌어다 놓아도 됩니다)'}
                        />
                    </div>
                    <div className="flex flex-wrap items-center gap-3 text-sm">
                        {reg.practice && (
                            <button type="button" className="btn-primary btn-sm" onClick={() => setText(PRACTICE_SAMPLE)}>
                                예문 넣기
                            </button>
                        )}
                        {/* 키보드로도 포커스 링이 보이도록 진짜 버튼이 숨긴 파일 칸을 연다 */}
                        <button type="button" className="btn-secondary btn-sm" onClick={() => fileRef.current?.click()}>
                            파일 열기
                        </button>
                        <input
                            ref={fileRef}
                            type="file"
                            accept=".txt,.hwpx,.hwp,.docx,.doc,.pdf,text/plain,application/pdf"
                            hidden
                            onChange={(e) => {
                                const f = e.target.files?.[0];
                                e.target.value = ''; // 같은 파일을 다시 골라도 읽게
                                if (f) void readFile(f);
                            }}
                        />
                        {aiCleanup && text.trim() && (
                            <button type="button" className="btn-secondary btn-sm" disabled={busy} onClick={() => void cleanWithAi()}>
                                <BusySpinner on={busy && !plan} />{busy && !plan ? 'AI가 정리하는 중…' : 'AI로 줄 정리'}
                            </button>
                        )}
                        {tables.length > 0 && <span className="badge-primary">표 {tables.length}개 읽음 — 원문의 [표 n] 줄 자리에 붙습니다</span>}
                        {images.some(Boolean) && <span className="badge-primary">그림 {images.filter(Boolean).length}개 읽음 — [그림 n] 줄 바로 앞 조문에 붙습니다</span>}
                        <span className="text-surface-500 dark:text-surface-400">{text.length.toLocaleString()} / 300,000자</span>
                        {analyzing && <span className="text-surface-500 dark:text-surface-400" role="status">분석 중…</span>}
                    </div>
                    {fileNotice && fileNotice.forText === text && (
                        <Notice tone="warning" title="확인해 주세요">
                            {fileNotice.text}
                            {aiCleanup && ' 줄이 어긋났으면 [AI로 줄 정리]를 눌러 보세요.'}
                        </Notice>
                    )}
                    {cleanMsg && (
                        <Notice tone={cleanMsg.tone}>
                            {cleanMsg.text}
                            {beforeClean !== null && cleanMsg.tone !== 'error' && (
                                <button
                                    type="button"
                                    className="ml-2 underline"
                                    onClick={() => {
                                        setText(beforeClean);
                                        setBeforeClean(null);
                                        setCleanMsg(null);
                                    }}
                                >
                                    되돌리기
                                </button>
                            )}
                        </Notice>
                    )}
                </div>
            </Card>

            {handedOff !== null && text === handedOff && (
                <Notice tone="info" title="규정집에서 나눈 원문을 넣어 두었습니다">
                    아래 분석 결과의 오류를 고친 뒤 초안에 반영하세요.
                </Notice>
            )}
            <div id="imp-split" className="scroll-mt-4">
            <BookSplitPanel
                handle={splitRef}
                onProgress={setSplitProgress}
                orgId={orgId}
                parts={bookDismissedSig === bookSig ? [] : bookParts}
                preamble={preamble}
                isAdmin={isAdmin}
                onJump={jumpToLine}
                onDismiss={() => setBookDismissedSig(bookSig)}
                onKeepFirst={keepFirst}
            />
            </div>

            {parsed && (
                <Card>
                    <h2 id="imp-result" className="scroll-mt-4 font-semibold">2. 분석 결과</h2>
                    <p className="mt-1 text-sm text-surface-600 dark:text-surface-300">
                        총 {parsed.rows.length}개 항목 — {Object.entries(counts).map(([k, v]) => `${k} ${v}`).join(', ')}
                    </p>
                    {bookPending && (
                        <div className="mt-3">
                            <Notice tone="info" title={`규정 ${bookParts.length}개를 한 규정으로 본 결과입니다`}>
                                아래 오류는 규정이 섞여서 생긴 것이 많습니다. 먼저 위에서 규정집을 나누세요 — 나누면 이 화면에는 첫 규정만 남아 다시 분석합니다.
                            </Notice>
                        </div>
                    )}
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
                    {fixedText !== null && fixedText === text && (
                        <div className="mt-3 flex flex-wrap items-center gap-2 text-sm" role="status">
                            <span className="text-surface-600 dark:text-surface-300">원문 칸을 고쳤습니다.</span>
                            <button type="button" className="btn-secondary btn-sm" onClick={undoFix}>
                                되돌리기
                            </button>
                        </div>
                    )}
                    {bulk && (
                        <div id="imp-bulk" className="mt-3 scroll-mt-4 rounded-xl border border-primary-300 bg-primary-50 px-4 py-3 text-sm dark:border-primary-700 dark:bg-primary-900/20" role="status">
                            <p className="font-semibold">
                                원문의 번호 모양 때문에 생긴 오류를 한 번에 고칠 수 있습니다 — 오류 {bulk.before}건 → {bulk.after}건
                            </p>
                            <ul className="mt-1 list-disc space-y-0.5 pl-5">
                                {bulk.groups.map((g) => (
                                    <li key={g.kind}>{g.label}</li>
                                ))}
                            </ul>
                            <div className="mt-2 flex flex-wrap items-center gap-2">
                                <button type="button" className="btn-primary btn-sm" onClick={applyBulk}>
                                    한 번에 고치기
                                </button>
                                <button type="button" className="btn-secondary btn-sm" aria-expanded={bulkOpen} onClick={() => setBulkOpen((v) => !v)}>
                                    {bulkOpen ? '바뀌는 줄 접기' : `바뀌는 줄 ${bulk.lines}개 미리 보기`}
                                </button>
                            </div>
                            <p className="mt-1.5 text-xs text-surface-600 dark:text-surface-300">
                                원문 칸의 글만 바뀌고, 고친 뒤 [되돌리기]로 되돌릴 수 있습니다.
                                {bulk.after > 0 && ` 남는 오류 ${bulk.after}건은 고친 뒤 아래 목록에서 하나씩 확인하세요.`}
                            </p>
                            {bulkOpen && <BulkFixChanges groups={bulk.groups} />}
                        </div>
                    )}
                    {/* AI 번호 단계 정리(2026-12-04) — 규칙으로 못 고친 오류가 남았을 때 마지막 단계. 'AI 원문 정리'를 켠 기관만 */}
                    {aiPlan ? (
                        <div id="imp-ai-levels" className="mt-3 scroll-mt-4 rounded-xl border border-primary-300 bg-primary-50 px-4 py-3 text-sm dark:border-primary-700 dark:bg-primary-900/20" role="status">
                            <p className="font-semibold">
                                AI 제안: 번호 단계를 고르면 오류가 줄어듭니다 — 오류 {aiPlan.before}건 → {aiPlan.after}건
                            </p>
                            <ul className="mt-1 list-disc space-y-0.5 pl-5">
                                {aiPlan.groups.map((g) => (
                                    <li key={g.kind}>{g.label}</li>
                                ))}
                            </ul>
                            <div className="mt-2 flex flex-wrap items-center gap-2">
                                <button type="button" className="btn-primary btn-sm" onClick={applyAiLevels}>
                                    제안대로 고치기
                                </button>
                                <button type="button" className="btn-secondary btn-sm" aria-expanded={aiLevelsOpen} onClick={() => setAiLevelsOpen((v) => !v)}>
                                    {aiLevelsOpen ? '바뀌는 줄 접기' : `바뀌는 줄 ${aiPlan.lines}개 미리 보기`}
                                </button>
                                <button type="button" className="btn-secondary btn-sm" onClick={() => { setAiLevels(null); setAiLevelsOpen(false); }}>
                                    버리기
                                </button>
                            </div>
                            <p className="mt-1.5 text-xs text-surface-600 dark:text-surface-300">
                                AI는 번호 줄의 단계(조·항·호·목)만 골랐고, 번호 표시는 규칙이 바꿉니다 — 글자는 바뀌지 않습니다. AI 판단이라 틀릴 수 있으니 바뀌는 줄을 확인하세요. 고친 뒤 [되돌리기]로 되돌릴 수 있습니다.
                            </p>
                            {aiLevelsOpen && <BulkFixChanges groups={aiPlan.groups} />}
                        </div>
                    ) : (
                        aiLevelsReady && (
                            <div className="mt-3 rounded-xl border border-surface-200 px-4 py-3 text-sm dark:border-surface-700" role="note">
                                <div className="flex flex-wrap items-center gap-2">
                                    <span>규칙으로 고치지 못한 오류가 남았습니다.</span>
                                    <button type="button" className="btn-secondary btn-sm" disabled={aiLevelsBusy || busy} onClick={() => void askAiLevels()}>
                                        {aiLevelsBusy ? 'AI가 번호 단계를 고르는 중…' : 'AI에게 번호 정리 맡기기'}
                                    </button>
                                </div>
                                <p className="mt-1.5 text-xs text-surface-600 dark:text-surface-300">
                                    오류가 난 조의 줄만 Google Gemini로 전송되며 저장하지 않습니다. AI는 번호 줄의 단계만 고르고 글자는 바꾸지 않으며, 오류가 줄어들 때만 제안합니다(참고용).
                                </p>
                            </div>
                        )
                    )}
                    {aiLevelsMsg && aiLevelsMsg.base === text && (
                        <p className={`mt-2 text-sm ${aiLevelsMsg.tone === 'error' ? 'text-red-700 dark:text-red-300' : 'text-amber-700 dark:text-amber-300'}`} role="status">
                            {aiLevelsMsg.text}
                        </p>
                    )}
                    {parsed.issues.length > 0 && bookPending && !showBookIssues && (
                        <div className="mt-3 flex flex-wrap items-center gap-2 text-sm">
                            <span className="text-surface-600 dark:text-surface-300">
                                한 규정으로 본 오류 {issueView.errors.length}건·경고 {parsed.issues.length - issueView.errors.length}건은 나누면 대부분 사라지므로 접어 두었습니다.
                            </span>
                            <button type="button" className="btn-secondary btn-sm" onClick={() => setShowBookIssues(true)}>
                                펼쳐 보기
                            </button>
                        </div>
                    )}
                    {parsed.issues.length > 0 && (!bookPending || showBookIssues) && (
                        <ul className="mt-3 max-h-80 space-y-1.5 overflow-y-auto text-sm">
                            {issueView.errors.map(({ issue, index }) => renderIssue(issue, index))}
                            {issueView.warnings.map((w) =>
                                w.kind === 'one' ? (
                                    renderIssue(w.item.issue, w.item.index)
                                ) : (
                                    <li key={`g-${w.code}`} className="text-amber-700 dark:text-amber-300">
                                        <details>
                                            <summary className="cursor-pointer">
                                                경고 {w.items.length}곳{lineSummary(w.items) ? ` (${lineSummary(w.items)})` : ''}: {w.label}
                                            </summary>
                                            <ul className="mt-1 space-y-1 border-l-2 border-amber-300 pl-3 dark:border-amber-700/60">
                                                {w.items.map(({ issue, index }) => renderIssue(issue, index))}
                                            </ul>
                                        </details>
                                    </li>
                                ),
                            )}
                        </ul>
                    )}
                    {fixMsg && <p className="mt-2 text-sm text-red-700 dark:text-red-300" role="alert">{fixMsg}</p>}
                    {!parsed.ok && <div className="mt-3"><Notice tone="error">오류를 고친 뒤 다시 분석하세요. 오류가 있으면 반영할 수 없습니다.</Notice></div>}
                    {parsed.ok && (
                        <section className="mt-4 border-t border-surface-200 pt-3 dark:border-surface-700" aria-labelledby="format-check-title">
                            <h3 id="format-check-title" className="text-sm font-semibold">
                                형식 확인 {formatNotes.length > 0 ? `${formatNotes.length}건` : '— 어긋난 곳 없음'}
                            </h3>
                            <p className="mt-0.5 text-xs text-surface-500 dark:text-surface-400">
                                번호 순서·조문 인용·번호 꼴·부칙 시행일을 봅니다. 승인된 규정 그대로 들여오고, 고칠 곳은 확정한 뒤 ‘개정하기’에서 다듬으세요.
                            </p>
                            {formatNotes.length > 0 && (
                                <ul className="mt-2 max-h-60 divide-y divide-surface-100 overflow-y-auto text-sm dark:divide-surface-800">
                                    {formatNotes.map((n, k) => {
                                        const line = n.articleId ? parsed.lineOf[n.articleId] : undefined;
                                        return (
                                            <li key={k} className="flex items-start gap-2 py-1.5">
                                                <span className={`${n.kind === '번호' || n.kind === '인용' ? 'badge-warning' : 'badge-neutral'} mt-0.5 shrink-0`}>{n.kind}</span>
                                                <span className="min-w-0">
                                                    {line && (
                                                        <>
                                                            <button type="button" className="font-semibold underline" onClick={() => jumpToLine(line)} title="원문의 이 줄로 이동">
                                                                {line}행
                                                            </button>
                                                            {' '}
                                                        </>
                                                    )}
                                                    {n.message}
                                                </span>
                                            </li>
                                        );
                                    })}
                                </ul>
                            )}
                        </section>
                    )}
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
                    <button type="button" className="btn-primary mt-4" disabled={busy || analyzing} onClick={() => void requestPlan()}>
                        <BusySpinner on={busy && !plan} />{busy && !plan ? '계산 중…' : '기존 초안과 비교하기'}
                    </button>
                </Card>
            )}

            {plan && (
                <Card>
                    <h2 id="imp-plan" className="scroll-mt-4 font-semibold">4. 반영 계획</h2>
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
                                        <li key={it.articleId}>
                                            {/* 눌러서 전후 본문을 펼쳐 본다 — 바뀐 어절은 따로 강조(2026-11-15) */}
                                            <details>
                                                <summary className="flex cursor-pointer items-start gap-2">
                                                    <span className={KIND_BADGE[it.status] ?? 'badge-neutral'}>{it.status}</span>
                                                    <span>
                                                        {a.type} {articleHead(a) || a.body.slice(0, 30)}
                                                        {it.fields.length > 0 && <span className="text-surface-500 dark:text-surface-400"> ({it.fields.map((f) => FIELD_LABEL[f]).join('·')})</span>}
                                                    </span>
                                                </summary>
                                                <BeforeAfter before={articleText(it.before)} after={articleText(it.after)} />
                                            </details>
                                        </li>
                                    );
                                })}
                                {changedItems.length === 0 && <li className="text-surface-500 dark:text-surface-400">기존 초안과 같습니다. 반영할 변경이 없습니다.</li>}
                            </ul>
                            <button type="button" className="btn-primary mt-4" disabled={busy || changedItems.length === 0} onClick={() => void apply()}>
                                <BusySpinner on={busy} />{busy ? '반영 중…' : '초안에 반영'}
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
        </div>
    );
}
