/**
 * AI 사용 설정 — 시스템관리자가 기능마다 Google Gemini 또는 Anthropic Claude를 고른다(2026-12-01, 헬스 체크 화면).
 *
 * 읽기는 system/aiSettings를 직접(시스템관리자 읽기 허용), 저장은 setAiSettings 콜러블(서버가 역할을 다시 확인하고 기록을 남긴다).
 * 기본은 모두 Claude. Claude를 쓰는 기능은 Claude 먼저 부르고, 실패하면(크레딧 소진·장애·시간 초과) 그 자리에서 Gemini로 다시 시도한다.
 * 고른 상태는 라디오 버튼(동그라미)과 글로 보여 준다 — 색만으로 구분하지 않는다.
 */
import { useEffect, useMemo, useState } from 'react';
import { doc, getDoc, type Timestamp } from 'firebase/firestore';
import { db } from '../../lib/firebase';
import { callFn, errorMessage } from '../../lib/callables';
import { BusySpinner, Notice, Spinner } from '../common/ui';
import { AI_FEATURES, normalizeAiProviders, PROVIDER_LABEL, type AiProvider, type AiProviders } from '../../../shared/ai/providers';

const PROVIDERS: AiProvider[] = ['gemini', 'claude'];

function fmt(ts: Timestamp | undefined) {
    if (!ts?.toDate) return '';
    return ts.toDate().toLocaleString('ko-KR', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' });
}

export default function AiSettingsCard() {
    const [saved, setSaved] = useState<AiProviders | null>(null);
    const [draft, setDraft] = useState<AiProviders | null>(null);
    const [updatedAt, setUpdatedAt] = useState('');
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState('');
    const [done, setDone] = useState(false);

    useEffect(() => {
        let alive = true;
        getDoc(doc(db, 'system', 'aiSettings'))
            .then((snap) => {
                if (!alive) return;
                const p = normalizeAiProviders(snap.get('providers'));
                setSaved(p);
                setDraft(p);
                setUpdatedAt(fmt(snap.get('updatedAt')));
            })
            .catch((e) => alive && setError(errorMessage(e)));
        return () => {
            alive = false;
        };
    }, []);

    const dirty = useMemo(() => !!saved && !!draft && AI_FEATURES.some((f) => saved[f.key] !== draft[f.key]), [saved, draft]);

    const save = async () => {
        if (!draft) return;
        setBusy(true);
        setError('');
        setDone(false);
        try {
            const res = await callFn<{ providers: AiProviders }, { providers: AiProviders }>('setAiSettings', { providers: draft });
            setSaved(res.providers);
            setDraft(res.providers);
            setUpdatedAt(new Date().toLocaleString('ko-KR', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' }));
            setDone(true);
        } catch (e) {
            setError(errorMessage(e));
        } finally {
            setBusy(false);
        }
    };

    return (
        <section aria-labelledby="ai-settings-title" className="rounded-2xl border border-surface-200 bg-white p-4 dark:border-surface-700 dark:bg-surface-900">
            <h2 id="ai-settings-title" className="font-semibold text-surface-900 dark:text-surface-100">AI 사용 설정</h2>
            <p className="mt-1 text-xs text-surface-500 dark:text-surface-400">
                기능마다 쓸 AI를 고릅니다(기본은 Claude). Claude를 쓰는 기능은 Claude가 먼저 답하고, 실패하면(크레딧 소진·장애·시간 초과) 그 자리에서 Gemini로 다시
                시도합니다. 바꾼 설정은 1분 안에 반영됩니다. 서류 판독·규정 질문 답변·사용법 도우미·AI 원문 정리는 언제나 Gemini를 씁니다.
            </p>
            {error && <div className="mt-3"><Notice tone="error" title="AI 설정을 처리하지 못했습니다">{error}</Notice></div>}
            {!draft ? (
                !error && <Spinner />
            ) : (
                <>
                    <ul className="mt-3 divide-y divide-surface-100 dark:divide-surface-800">
                        {AI_FEATURES.map((f) => (
                            <li key={f.key} className="py-3">
                                <fieldset>
                                    <legend className="text-sm font-medium text-surface-800 dark:text-surface-200">{f.label}</legend>
                                    <div className="mt-1.5 flex flex-col gap-1.5 sm:flex-row sm:gap-6">
                                        {PROVIDERS.map((p) => (
                                            <label key={p} className="flex items-center gap-2 text-sm text-surface-700 dark:text-surface-300">
                                                <input
                                                    type="radio"
                                                    name={`ai-${f.key}`}
                                                    value={p}
                                                    checked={draft[f.key] === p}
                                                    disabled={busy}
                                                    onChange={() => {
                                                        setDone(false);
                                                        setDraft({ ...draft, [f.key]: p });
                                                    }}
                                                />
                                                <span className="font-medium">{PROVIDER_LABEL[p]}</span>
                                                <span className="text-xs text-surface-500 dark:text-surface-400">{p === 'gemini' ? f.gemini : `${f.claude} → 실패하면 Gemini`}</span>
                                            </label>
                                        ))}
                                    </div>
                                </fieldset>
                            </li>
                        ))}
                    </ul>
                    <div className="mt-2 flex flex-wrap items-center gap-3">
                        <button type="button" className="btn-primary" disabled={!dirty || busy} onClick={() => void save()}>
                            <BusySpinner on={busy} />{busy ? '저장 중…' : '저장'}
                        </button>
                        <span className="text-xs text-surface-500 dark:text-surface-400" role="status">
                            {done ? '저장했습니다. 1분 안에 반영됩니다.' : dirty ? '바꾼 내용이 아직 저장되지 않았습니다.' : updatedAt ? `${updatedAt} 마지막 변경` : '아직 바꾼 적 없음 — 기본값(모두 Claude, 실패하면 Gemini)'}
                        </span>
                    </div>
                </>
            )}
        </section>
    );
}
