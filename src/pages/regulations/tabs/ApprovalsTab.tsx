/**
 * 승인 공문 탭(2026-12-21, 원본 명세에 없음) — 법인·지자체에서 받은 규정 승인 공문을 판마다 올려 두고 본다.
 * 기관 의견 "공문이 오면 출력해서 보관하고 있음. 화성시는 법인 이외에 시 승인도 필요하여 보관 자료함이 필요".
 * 설정 › 기능 사용 › 승인 공문 보관함(기본 꺼짐)을 켠 기관의 기관관리자·이 규정 편집 담당자만 이 탭이 보인다.
 */
import { useMemo, useRef, useState, type FormEvent } from 'react';
import { useReg } from '../RegulationPage';
import { useAuth } from '../../../hooks/useAuth';
import { APPROVAL_ACCEPT, APPROVAL_FILE_TYPES, APPROVAL_LIMITS, formatBytes, validateApprovalMeta } from '../../../../shared/regulation';
import { openApprovalDoc, removeApprovalDoc, uploadApprovalDoc, useApprovalDocs, type ApprovalDoc } from '../../../lib/approvalDocs';
import { errorMessage } from '../../../lib/callables';
import { BusySpinner, Card, EmptyState, Notice, Spinner } from '../../../components/common/ui';
import { confirmDialog } from '../../../components/common/ConfirmDialog';

const ISSUER_SUGGESTIONS = ['법인 이사회', '법인 대표이사', '시청', '구청', '군청'];

const when = (d: Date | null) => (d ? `${d.getFullYear()}. ${d.getMonth() + 1}. ${d.getDate()}.` : '');

export default function ApprovalsTab() {
    const { orgId, reg, commits, isAdmin } = useReg();
    const { user } = useAuth();
    const { docs, error } = useApprovalDocs(orgId, reg.id, true);
    const [flash, setFlash] = useState<{ tone: 'success' | 'error'; text: string } | null>(null);
    const [busyId, setBusyId] = useState('');
    // 판 고르기 — 최신 판 먼저
    const versions = useMemo(() => [...commits].sort((a, b) => b.sequence - a.sequence), [commits]);

    async function act(id: string, fn: () => Promise<void>) {
        setBusyId(id);
        setFlash(null);
        try {
            await fn();
        } catch (e) {
            setFlash({ tone: 'error', text: errorMessage(e) });
        } finally {
            setBusyId('');
        }
    }

    async function onDelete(d: ApprovalDoc) {
        const ok = await confirmDialog({
            title: '이 공문을 지울까요?',
            body: `${d.issuer} · ${d.fileName}\n지우면 되돌릴 수 없습니다. 종이 원본이 없다면 먼저 내려받아 두세요.`,
            confirmLabel: '지우기',
            danger: true,
        });
        if (!ok) return;
        await act(d.id, async () => {
            await removeApprovalDoc(orgId, reg.id, d.id);
            setFlash({ tone: 'success', text: `${d.issuer} 공문을 지웠습니다.` });
        });
    }

    return (
        <div className="space-y-5">
            <div>
                <h2 className="text-lg font-semibold text-surface-900 dark:text-surface-100">승인 공문</h2>
                <p className="mt-1 text-sm text-surface-500 dark:text-surface-400">
                    법인·시청 등에서 받은 이 규정의 승인 공문을 판마다 보관합니다. 기관관리자와 이 규정의 편집 담당자만 보고 올릴 수 있습니다.
                </p>
            </div>
            {flash && <Notice tone={flash.tone}>{flash.text}</Notice>}
            {user && <UploadCard orgId={orgId} regId={reg.id} uid={user.uid} versions={versions} onDone={(t) => setFlash({ tone: 'success', text: t })} />}
            {error ? (
                <Notice tone="error" title="공문 목록을 불러오지 못했습니다">{error}</Notice>
            ) : !docs ? (
                <Spinner />
            ) : docs.length === 0 ? (
                <EmptyState title="아직 올린 공문이 없습니다">위에서 공문 파일(PDF·JPG·PNG)을 골라 올리세요.</EmptyState>
            ) : (
                <ul className="space-y-3" aria-label="승인 공문 목록">
                    {docs.map((d) => {
                        const canDelete = isAdmin || d.uploadedBy.uid === user?.uid;
                        const busy = busyId === d.id;
                        return (
                            <li key={d.id} className="rounded-2xl border border-surface-200 bg-white p-4 shadow-sm dark:border-surface-700 dark:bg-surface-900">
                                <div className="flex flex-wrap items-start justify-between gap-3">
                                    <div className="min-w-0 flex-1">
                                        <p className="flex flex-wrap items-center gap-2">
                                            <span className="font-semibold text-surface-900 dark:text-surface-100">{d.issuer}</span>
                                            {d.version ? (
                                                <span className="badge-primary">
                                                    {d.version.version} · 시행 {d.version.effective}
                                                </span>
                                            ) : (
                                                <span className="text-xs text-surface-500 dark:text-surface-400">판 지정 안 함</span>
                                            )}
                                        </p>
                                        <p className="mt-1 text-sm text-surface-700 dark:text-surface-300">
                                            {[d.approvedOn && `승인일 ${d.approvedOn}`, d.docNumber && `문서 번호 ${d.docNumber}`].filter(Boolean).join(' · ') || '승인일·문서 번호 없음'}
                                        </p>
                                        <p className="mt-1 break-all text-xs text-surface-500 dark:text-surface-400">
                                            {d.fileName} ({formatBytes(d.size)}) · {d.uploadedBy.name || '이름 없음'} {when(d.createdAt)} 올림
                                        </p>
                                        {d.memo && <p className="mt-2 whitespace-pre-wrap text-sm text-surface-700 dark:text-surface-300">{d.memo}</p>}
                                    </div>
                                    <div className="flex flex-wrap gap-2">
                                        <button type="button" className="btn-secondary btn-sm" disabled={busy} onClick={() => void act(d.id, () => openApprovalDoc(orgId, reg.id, d.id, false))}>
                                            <BusySpinner on={busy} />
                                            보기
                                        </button>
                                        <button type="button" className="btn-secondary btn-sm" disabled={busy} onClick={() => void act(d.id, () => openApprovalDoc(orgId, reg.id, d.id, true))}>
                                            내려받기
                                        </button>
                                        {canDelete && (
                                            <button type="button" className="btn-ghost btn-sm text-red-700 dark:text-red-300" disabled={busy} onClick={() => void onDelete(d)}>
                                                지우기
                                            </button>
                                        )}
                                    </div>
                                </div>
                            </li>
                        );
                    })}
                </ul>
            )}
            <p className="text-xs text-surface-500 dark:text-surface-400">
                파일 하나 {formatBytes(APPROVAL_LIMITS.fileBytes)}까지, 한 규정에 {APPROVAL_LIMITS.perRegulation}개까지, 기관 전체 {formatBytes(APPROVAL_LIMITS.orgBytes)}까지 보관합니다.
                공문을 열거나 지운 기록은 접속기록에 남습니다.
            </p>
        </div>
    );
}

function UploadCard({
    orgId,
    regId,
    uid,
    versions,
    onDone,
}: {
    orgId: string;
    regId: string;
    uid: string;
    versions: { id: string; version: string; effective: string }[];
    onDone: (text: string) => void;
}) {
    const fileRef = useRef<HTMLInputElement>(null);
    const [file, setFile] = useState<File | null>(null);
    const [issuer, setIssuer] = useState('');
    const [commitId, setCommitId] = useState(versions[0]?.id ?? '');
    const [docNumber, setDocNumber] = useState('');
    const [approvedOn, setApprovedOn] = useState('');
    const [memo, setMemo] = useState('');
    const [progress, setProgress] = useState<number | null>(null);
    const [error, setError] = useState('');

    function pick(f: File | null) {
        setError('');
        if (!f) return setFile(null);
        const ext = f.name.toLowerCase().split('.').pop() ?? '';
        const typeOk = (APPROVAL_FILE_TYPES as readonly string[]).includes(f.type) || ['pdf', 'jpg', 'jpeg', 'png'].includes(ext);
        if (!typeOk) {
            setFile(null);
            return setError('PDF·JPG·PNG 파일만 올릴 수 있습니다. 한글(HWP) 공문은 PDF로 저장해 올려 주세요.');
        }
        if (f.size > APPROVAL_LIMITS.fileBytes) {
            setFile(null);
            return setError(`파일이 너무 큽니다(${formatBytes(f.size)}). ${formatBytes(APPROVAL_LIMITS.fileBytes)}까지 올릴 수 있습니다. 스캔 해상도를 낮춰 다시 저장해 보세요.`);
        }
        setFile(f);
    }

    async function submit(e: FormEvent) {
        e.preventDefault();
        if (!file) return setError('공문 파일을 골라 주세요.');
        const meta = { issuer, docNumber, approvedOn, commitId, memo };
        const v = validateApprovalMeta({ ...meta, fileName: file.name });
        if (!v.ok) return setError(v.error);
        setError('');
        setProgress(0);
        try {
            await uploadApprovalDoc(orgId, regId, uid, file, meta, setProgress);
            onDone(`${v.value.issuer} 공문을 올렸습니다.`);
            setFile(null);
            setIssuer('');
            setDocNumber('');
            setApprovedOn('');
            setMemo('');
            if (fileRef.current) fileRef.current.value = '';
        } catch (err) {
            setError(errorMessage(err));
        } finally {
            setProgress(null);
        }
    }

    const busy = progress !== null;
    return (
        <Card>
            <form onSubmit={(e) => void submit(e)} className="space-y-4">
                <h3 className="font-semibold text-surface-900 dark:text-surface-100">공문 올리기</h3>
                <div>
                    <label htmlFor="ap-file" className="label">
                        공문 파일 (PDF·JPG·PNG, {formatBytes(APPROVAL_LIMITS.fileBytes)}까지)
                    </label>
                    <input
                        ref={fileRef}
                        id="ap-file"
                        type="file"
                        accept={APPROVAL_ACCEPT}
                        className="block w-full text-sm text-surface-700 file:mr-3 file:rounded-lg file:border-0 file:bg-surface-100 file:px-3 file:py-2 file:text-sm file:font-medium dark:text-surface-300 dark:file:bg-surface-800 dark:file:text-surface-100"
                        onChange={(e) => pick(e.target.files?.[0] ?? null)}
                        disabled={busy}
                    />
                    {file && <p className="mt-1 text-xs text-surface-500 dark:text-surface-400">{file.name} ({formatBytes(file.size)})</p>}
                </div>
                <div className="grid gap-4 sm:grid-cols-2">
                    <div>
                        <label htmlFor="ap-issuer" className="label">
                            승인 기관
                        </label>
                        <input
                            id="ap-issuer"
                            className="input"
                            list="ap-issuer-list"
                            value={issuer}
                            onChange={(e) => setIssuer(e.target.value)}
                            placeholder="예: 법인 이사회, 화성시"
                            maxLength={APPROVAL_LIMITS.issuer}
                            required
                            disabled={busy}
                        />
                        <datalist id="ap-issuer-list">
                            {ISSUER_SUGGESTIONS.map((s) => (
                                <option key={s} value={s} />
                            ))}
                        </datalist>
                    </div>
                    <div>
                        <label htmlFor="ap-version" className="label">
                            어느 판의 승인인가요
                        </label>
                        <select id="ap-version" className="input" value={commitId} onChange={(e) => setCommitId(e.target.value)} disabled={busy}>
                            {versions.map((c) => (
                                <option key={c.id} value={c.id}>
                                    {c.version} (시행 {c.effective})
                                </option>
                            ))}
                            <option value="">판 지정 안 함</option>
                        </select>
                    </div>
                    <div>
                        <label htmlFor="ap-number" className="label">
                            문서 번호 (선택)
                        </label>
                        <input id="ap-number" className="input" value={docNumber} onChange={(e) => setDocNumber(e.target.value)} maxLength={APPROVAL_LIMITS.docNumber} disabled={busy} />
                    </div>
                    <div>
                        <label htmlFor="ap-date" className="label">
                            승인일 (선택)
                        </label>
                        <input id="ap-date" type="date" className="input" value={approvedOn} onChange={(e) => setApprovedOn(e.target.value)} disabled={busy} />
                    </div>
                </div>
                <div>
                    <label htmlFor="ap-memo" className="label">
                        메모 (선택)
                    </label>
                    <textarea id="ap-memo" className="input min-h-[4rem]" value={memo} onChange={(e) => setMemo(e.target.value)} maxLength={APPROVAL_LIMITS.memo} disabled={busy} />
                </div>
                {error && <Notice tone="error">{error}</Notice>}
                <div className="flex flex-wrap items-center justify-end gap-3">
                    {busy && (
                        <span role="status" className="text-sm text-surface-500 dark:text-surface-400">
                            {progress! < 1 ? `올리는 중 ${Math.round(progress! * 100)}%` : '확인하는 중…'}
                        </span>
                    )}
                    <button type="submit" className="btn-primary whitespace-nowrap" disabled={busy || !file}>
                        <BusySpinner on={busy} />
                        올리기
                    </button>
                </div>
            </form>
        </Card>
    );
}
