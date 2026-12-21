/**
 * 설정 — 기관관리자 (차량운행일지 Settings에서 규정 서비스에 맞는 항목만 이식)
 *
 * [기관 관리] 기관 정보: 기관명(바꿀 수 없음), 주소(비어 있을 때만), 관리자 이메일·전화번호
 *            출력 로고: 인쇄·PDF·DOCX·HWPX 머리에 기관명과 함께 (lib/orgLogo)
 * [앱 정보]   의견 보내기 (기관명·주소 변경 요청도 여기로)
 * [내 계정]   이름·이메일, 로그아웃
 * [기관 정보·해지] 기관 ID·상태·등록일, 서비스 해지(withdrawOrganization — 30일 안 복구 가능)
 *
 * 차량 전용(출발지·공휴일·기능 토글·결재 라인)은 뺐다. 이 서비스에는 아직 기관별로 켜고 끌 기능이 없다.
 */
import { useEffect, useRef, useState } from 'react';
import { doc, getDoc, updateDoc, type Timestamp } from 'firebase/firestore';
import { db } from '../../lib/firebase';
import { callFn, errorMessage } from '../../lib/callables';
import { useAuth } from '../../hooks/useAuth';
import { formatDateTime } from '../../lib/orgTypes';
import { FeedbackDialog } from '../../components/common/FeedbackDialog';
import { prepareLogo, printSize, removeOrgLogo, saveOrgLogo, useOrgLogo } from '../../lib/orgLogo';
import { isGoogleDocsExportEnabled } from '../../lib/exportGoogleDocs';
import { formatPhoneNumber } from '../../lib/imageFile';
import { Modal, Notice, PageHeader, Spinner, BusySpinner } from '../../components/common/ui';
import { confirmDialog } from '../../components/common/ConfirmDialog';
import { useUnsavedWarning } from '../../hooks/useUnsavedWarning';

interface OrgDoc {
    name?: string;
    address?: string;
    adminEmail?: string;
    phone?: string;
    status?: string;
    createdAt?: Timestamp | null;
    approvedAt?: Timestamp | null;
    /** 기능 사용 — 일부 기관만 쓰는 기능은 기관관리자가 켠다(기본 꺼짐) */
    features?: { googleDocsExport?: boolean; aiRevisionSummary?: boolean; aiRegulationQa?: boolean; aiImportCleanup?: boolean; lawReview?: boolean; aiDraftConsult?: boolean; approvalArchive?: boolean };
}

const REASONS = [
    { key: 'no_longer_needed', label: '더 이상 필요하지 않음' },
    { key: 'too_difficult', label: '사용하기 어려움' },
    { key: 'missing_features', label: '필요한 기능이 없음' },
    { key: 'other', label: '기타' },
] as const;

/**
 * 2026-11-15 화면 정리(규정 보기·편집·대시보드와 같은 원칙): 상자 9개 → 4개(기관 · 기능 사용 · 내 계정 · 서비스 해지).
 * 한 구역은 상자 하나 안에 줄을 나눠 담고, 기능 설명은 한 줄 요약 + [자세히]로 접는다. 이모지 제목은 뺐다.
 */
function Section({ title, hint, children }: { title: string; hint?: string; children: React.ReactNode }) {
    return (
        <section className="space-y-2">
            <div>
                <h2 className="text-sm font-semibold text-surface-700 dark:text-surface-300">{title}</h2>
                {hint && <p className="text-xs text-surface-500 dark:text-surface-400">{hint}</p>}
            </div>
            {children}
        </section>
    );
}

/** 구역 상자 — 안의 줄을 선으로 나눈다 */
const panel = 'divide-y divide-surface-100 overflow-hidden rounded-2xl border border-surface-200 bg-white shadow-sm dark:divide-surface-800 dark:border-surface-700 dark:bg-surface-900';
const row = 'p-5';
const rowTitle = 'font-semibold text-surface-900 dark:text-surface-100';
const muted = 'text-surface-500 dark:text-surface-400';

/**
 * 기능 사용 — 일부 기관만 쓰는 기능의 켜고 끄기(features.*, 모두 기본 꺼짐). 서버도 같은 값을 보고 막는다.
 */
function FeatureToggle({
    orgId,
    field,
    initial,
    title,
    summary,
    children,
    onText,
    offText,
    setFlash,
}: {
    orgId: string;
    field: 'googleDocsExport' | 'aiRevisionSummary' | 'aiRegulationQa' | 'aiImportCleanup' | 'lawReview' | 'aiDraftConsult' | 'approvalArchive';
    initial: boolean;
    title: string;
    /** 한 줄 요약 — AI 기능은 '전송되며 저장하지 않음'을 여기에 꼭 둔다(처리방침 안내와 같게) */
    summary: React.ReactNode;
    /** [자세히]에 접어 두는 설명 */
    children: React.ReactNode;
    onText: string;
    offText: string;
    setFlash: (f: { tone: 'success' | 'error'; text: string }) => void;
}) {
    const [on, setOn] = useState(initial);
    const [busy, setBusy] = useState(false);
    async function toggle(next: boolean) {
        setBusy(true);
        try {
            await updateDoc(doc(db, 'organizations', orgId), { [`features.${field}`]: next });
            setOn(next);
            setFlash({ tone: 'success', text: next ? onText : offText });
        } catch (e) {
            setFlash({ tone: 'error', text: `바꾸지 못했습니다. (${errorMessage(e)})` });
        } finally {
            setBusy(false);
        }
    }
    return (
        <div className={`${row} py-4`}>
            <label className="flex cursor-pointer items-start gap-3">
                <input type="checkbox" role="switch" className="mt-1 h-5 w-5 shrink-0 accent-primary-600" checked={on} disabled={busy} onChange={(e) => void toggle(e.target.checked)} />
                <span className="min-w-0">
                    <span className={`block ${rowTitle}`}>
                        {title}
                        <span className={`ml-2 text-xs font-medium ${on ? 'text-emerald-700 dark:text-emerald-300' : muted}`}>{on ? '켜짐' : '꺼짐'}</span>
                    </span>
                    <span className={`mt-0.5 block text-sm ${muted}`}>{summary}</span>
                </span>
            </label>
            <details className="ml-8 mt-1">
                <summary className="cursor-pointer text-xs font-medium text-primary-700 dark:text-primary-300">자세히</summary>
                <p className={`mt-1 text-sm leading-relaxed ${muted}`}>{children}</p>
            </details>
        </div>
    );
}

function LogoCard({ orgId, orgName, uid, setFlash }: { orgId: string; orgName: string; uid: string; setFlash: (f: { tone: 'success' | 'error'; text: string }) => void }) {
    const logo = useOrgLogo(orgId);
    const [busy, setBusy] = useState(false);
    const file = useRef<HTMLInputElement>(null);

    async function pick(f: File | undefined) {
        if (!f) return;
        setBusy(true);
        try {
            await saveOrgLogo(orgId, uid, await prepareLogo(f));
            setFlash({ tone: 'success', text: '로고를 저장했습니다. 다음 출력부터 들어갑니다.' });
        } catch (e) {
            setFlash({ tone: 'error', text: errorMessage(e) });
        } finally {
            setBusy(false);
            if (file.current) file.current.value = '';
        }
    }

    async function remove() {
        if (!await confirmDialog({ title: '출력 로고를 지울까요?', body: '이후 출력물에는 기관명만 들어갑니다.', confirmLabel: '지우기', danger: true })) return;
        setBusy(true);
        try {
            await removeOrgLogo(orgId);
            setFlash({ tone: 'success', text: '로고를 지웠습니다.' });
        } catch (e) {
            setFlash({ tone: 'error', text: errorMessage(e) });
        } finally {
            setBusy(false);
        }
    }

    const size = logo ? printSize(logo) : null;
    return (
        <div className={row}>
            <div className="space-y-3">
                <div>
                    <h3 className={rowTitle}>출력 로고</h3>
                    <p className="text-sm text-surface-500 dark:text-surface-400">
                        규정을 인쇄·PDF·DOCX·HWPX로 내보낼 때 맨 위에 기관명과 함께 들어갑니다. 화면에는 보이지 않습니다.
                    </p>
                </div>
                <div className="rounded-xl border border-dashed border-surface-300 bg-white p-4 dark:border-surface-600" aria-label="출력 머리 미리보기">
                    <p className="mb-2 text-xs text-surface-400">출력 머리 미리보기</p>
                    <div className="flex items-center gap-3 border-b border-surface-300 pb-2 text-surface-900">
                        {logo === undefined ? (
                            <span className="text-sm text-surface-400">불러오는 중…</span>
                        ) : (
                            <>
                                {logo && size && <img src={logo.dataUrl} alt={`${orgName} 로고`} width={size.width} height={size.height} />}
                                <span className="font-semibold">{orgName}</span>
                            </>
                        )}
                    </div>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                    {/* 파일 칸은 숨기고 진짜 버튼이 연다 — 키보드 포커스가 보이는 버튼에 머물게 */}
                    <input ref={file} type="file" accept="image/png,image/jpeg" hidden onChange={(e) => void pick(e.target.files?.[0])} />
                    <button type="button" className="btn-secondary" disabled={busy} onClick={() => file.current?.click()}>
                        {logo ? '로고 바꾸기' : '로고 올리기'}
                    </button>
                    {logo && (
                        <button type="button" className="btn-secondary" disabled={busy} onClick={() => void remove()}>
                            지우기
                        </button>
                    )}
                    <span className="text-xs text-surface-500 dark:text-surface-400">PNG·JPG, 5MB 이하. 가로가 긴 로고가 잘 어울리고, 배경이 투명한 PNG를 권합니다.</span>
                </div>
            </div>
        </div>
    );
}

function WithdrawDialog({ orgId, orgName, onClose }: { orgId: string; orgName: string; onClose: () => void }) {
    const [reason, setReason] = useState<(typeof REASONS)[number]['key'] | ''>('');
    const [detail, setDetail] = useState('');
    const [confirm, setConfirm] = useState('');
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState('');
    const ready = reason && (reason !== 'other' || detail.trim()) && confirm.trim() === orgName.trim();

    async function submit(e: React.FormEvent) {
        e.preventDefault();
        setBusy(true);
        setError('');
        try {
            await callFn('withdrawOrganization', { organizationId: orgId, reason, reasonDetail: detail.trim(), confirmName: confirm.trim() });
            // 기관 상태가 바뀌면 가드가 "소속 기관이 삭제되었습니다" 화면으로 바꾼다
            window.location.assign('/app');
        } catch (err) {
            setError(errorMessage(err));
            setBusy(false);
        }
    }

    return (
        <Modal labelledBy="wd-title" onClose={onClose}>
            <form onSubmit={submit} className="space-y-4 p-5">
                <h2 id="wd-title" className="text-lg font-semibold text-red-600 dark:text-red-400">서비스 해지</h2>
                <Notice tone="warning">
                    해지하면 이 기관의 모든 직원이 규정 화면을 쓸 수 없습니다. 규정과 개정 이력은 30일 동안 보관되고, 그 안에 운영자에게 요청하면 복구할 수 있습니다. 30일이 지나면 규정·개정 이력·직원 정보가 모두 파기되어 되돌릴 수 없으니, 필요한 규정은 해지 전에 파일로 저장해 두세요.
                </Notice>
                <fieldset className="space-y-2">
                    <legend className="mb-1 text-sm font-semibold text-surface-800 dark:text-surface-200">해지 사유</legend>
                    {REASONS.map((r) => (
                        <label key={r.key} className="flex items-center gap-2 text-sm text-surface-700 dark:text-surface-300">
                            <input type="radio" name="reason" value={r.key} checked={reason === r.key} onChange={() => setReason(r.key)} />
                            {r.label}
                        </label>
                    ))}
                    {reason && (
                        <textarea
                            className="input min-h-[80px]"
                            maxLength={500}
                            placeholder={reason === 'other' ? '사유를 적어 주세요 (필수)' : '더 알려 주실 내용이 있으면 적어 주세요 (선택)'}
                            value={detail}
                            onChange={(e) => setDetail(e.target.value)}
                            aria-label="상세 사유"
                        />
                    )}
                </fieldset>
                <label className="block text-sm text-surface-700 dark:text-surface-300">
                    확인을 위해 기관명 <strong>{orgName}</strong>을(를) 그대로 입력하세요.
                    <input className="input mt-1" value={confirm} onChange={(e) => setConfirm(e.target.value)} autoComplete="off" />
                </label>
                {error && <Notice tone="error">{error}</Notice>}
                <div className="flex justify-end gap-2">
                    <button type="button" className="btn-secondary" onClick={onClose}>취소</button>
                    <button type="submit" className="btn-soft-red" disabled={!ready || busy}><BusySpinner on={busy} />{busy ? '처리 중…' : '해지하기'}</button>
                </div>
            </form>
        </Modal>
    );
}

export default function AdminSettingsPage() {
    const { orgId, user, userDoc, signOut } = useAuth();
    const [org, setOrg] = useState<OrgDoc | null>(null);
    const [form, setForm] = useState({ address: '', adminEmail: '', phone: '' });
    const [saving, setSaving] = useState(false);
    const [flash, setFlash] = useState<{ tone: 'success' | 'error'; text: string } | null>(null);
    const [feedbackOpen, setFeedbackOpen] = useState(false);
    const [withdrawOpen, setWithdrawOpen] = useState(false);

    // 기관 정보를 못 읽으면 스피너에 멈추지 않고 이유와 [다시 불러오기]를 보여 준다(2026-11-14)
    const [loadError, setLoadError] = useState<string | null>(null);
    const [loadTry, setLoadTry] = useState(0);
    // 기관 정보를 고치고 저장하지 않은 채 떠나면 묻는다(아래 저장 버튼의 dirty와 같은 기준, 2026-11-15)
    useUnsavedWarning(
        !!org &&
            ((!org.address && form.address.trim() !== '') || form.adminEmail.trim() !== (org.adminEmail ?? '') || form.phone !== (org.phone ?? '')),
    );
    useEffect(() => {
        if (!orgId) return;
        setLoadError(null);
        getDoc(doc(db, 'organizations', orgId))
            .then((s) => {
                const d = (s.data() ?? {}) as OrgDoc;
                setOrg(d);
                setForm({ address: d.address ?? '', adminEmail: d.adminEmail ?? '', phone: d.phone ?? '' });
            })
            .catch((e) => setLoadError(errorMessage(e)));
    }, [orgId, loadTry]);

    useEffect(() => {
        if (flash?.tone !== 'success') return;
        const t = setTimeout(() => setFlash(null), 3000);
        return () => clearTimeout(t);
    }, [flash]);

    if (loadError && !org) {
        return (
            <Notice tone="error" title="기관 정보를 불러오지 못했습니다">
                <p>{loadError}</p>
                <button type="button" className="btn-secondary mt-2" onClick={() => setLoadTry((n) => n + 1)}>
                    다시 불러오기
                </button>
            </Notice>
        );
    }
    if (!org || !orgId) return <Spinner />;

    const addressLocked = !!org.address;
    const dirty = (!addressLocked && form.address.trim() !== (org.address ?? '')) || form.adminEmail.trim() !== (org.adminEmail ?? '') || form.phone !== (org.phone ?? '');

    async function save(e: React.FormEvent) {
        e.preventDefault();
        const email = form.adminEmail.trim();
        if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
            setFlash({ tone: 'error', text: '관리자 이메일 형식이 올바르지 않습니다.' });
            return;
        }
        setSaving(true);
        try {
            const patch: Record<string, string> = { adminEmail: email, phone: form.phone };
            if (!addressLocked) patch.address = form.address.trim();
            await updateDoc(doc(db, 'organizations', orgId!), patch);
            setOrg((o) => ({ ...o!, ...patch }));
            setFlash({ tone: 'success', text: '저장되었습니다.' });
        } catch (err) {
            setFlash({ tone: 'error', text: errorMessage(err) });
        } finally {
            setSaving(false);
        }
    }

    const statusLabel = org.status === 'approved' ? '승인됨' : org.status === 'deleted' ? '해지됨' : org.status ?? '-';

    return (
        <div className="max-w-3xl">
            <PageHeader title="설정" subtitle="기관 정보, 기능 사용, 내 계정" />
            {/* 알림은 화면 아래에 떠 있게 — 아래쪽 설정(로고·기능 토글)을 바꿔도 보인다(2026-11-15) */}
            <div role="status" aria-live="polite" className="pointer-events-none fixed inset-x-4 bottom-6 z-50 flex justify-center print:hidden">
                {flash && (
                    <div className="pointer-events-auto w-full max-w-md shadow-lg">
                        <Notice tone={flash.tone}>
                            <span className="flex items-start justify-between gap-3">
                                <span>{flash.text}</span>
                                <button type="button" className="shrink-0 text-sm underline" onClick={() => setFlash(null)}>
                                    닫기
                                </button>
                            </span>
                        </Notice>
                    </div>
                )}
            </div>

            <div className="space-y-8">
                <Section title="기관">
                    <div className={panel}>
                        <form onSubmit={save} className={`${row} space-y-4`}>
                            <div>
                                <h3 className={rowTitle}>기관 정보</h3>
                                <p className={`mt-0.5 text-xs ${muted}`}>
                                    {statusLabel} · 등록 {formatDateTime(org.approvedAt ?? org.createdAt)} · 기관 ID <span className="select-all font-mono">{orgId}</span>
                                </p>
                            </div>
                            <label className="block text-sm text-surface-700 dark:text-surface-300">
                                기관명
                                <input className="input mt-1" value={org.name ?? ''} disabled />
                            </label>
                            <label className="block text-sm text-surface-700 dark:text-surface-300">
                                주소
                                <input className="input mt-1" value={addressLocked ? org.address : form.address} disabled={addressLocked} placeholder="기관 주소" onChange={(e) => setForm({ ...form, address: e.target.value })} />
                            </label>
                            <div className="grid gap-4 sm:grid-cols-2">
                                <label className="block text-sm text-surface-700 dark:text-surface-300">
                                    관리자 이메일
                                    <input type="email" className="input mt-1" value={form.adminEmail} placeholder="안내를 받을 이메일" onChange={(e) => setForm({ ...form, adminEmail: e.target.value })} />
                                </label>
                                <label className="block text-sm text-surface-700 dark:text-surface-300">
                                    전화번호
                                    <input type="tel" className="input mt-1" value={form.phone} placeholder="010-0000-0000" onChange={(e) => setForm({ ...form, phone: formatPhoneNumber(e.target.value) })} />
                                </label>
                            </div>
                            <div className="flex flex-wrap items-center justify-between gap-2">
                                <button type="button" className="text-sm text-primary-600 underline underline-offset-2 dark:text-primary-400" onClick={() => setFeedbackOpen(true)}>
                                    기관명·주소를 바꾸려면 운영자에게 요청하세요
                                </button>
                                <button type="submit" className="btn-primary" disabled={!dirty || saving}>
                                    <BusySpinner on={saving} />{saving ? '저장 중…' : '변경사항 저장'}
                                </button>
                            </div>
                        </form>
                        {user && <LogoCard orgId={orgId} orgName={org.name ?? ''} uid={user.uid} setFlash={setFlash} />}
                    </div>
                </Section>

                <Section title="기능 사용" hint="일부 기관만 쓰는 기능입니다. 모두 처음에는 꺼져 있고, 켜면 바로 적용됩니다.">
                    <div className={panel}>
                        <FeatureToggle
                            orgId={orgId}
                            field="lawReview"
                            initial={org.features?.lawReview === true}
                            title="법령 대조 점검 (AI)"
                            summary="규정을 관련 법령의 현행 조문과 비교해 어긋날 수 있는 곳을 짚습니다(편집자·기관관리자). 규정 조문이 Google Gemini 또는 Anthropic Claude로 전송되며 저장하지 않습니다. 참고용입니다."
                            onText="법령 대조 점검을 켰습니다. 규정 보기의 [법령 대조](편집자·기관관리자)와 대시보드의 법령 개정 확인(기관관리자)에서 쓸 수 있습니다."
                            offText="법령 대조 점검을 껐습니다."
                            setFlash={setFlash}
                        >
                            규정 보기에 [법령 대조] 버튼이 생깁니다. 법령 이름을 적지 않은 조항도 AI가 관련 법령 조문을 찾고, 법제처의 현행 조문과 비교해 법
                            기준에 어긋날 수 있는 곳을 짚어 줍니다. 결과는 본문 조문 옆에도 표시됩니다. 규정에 적힌 「법령」 제N조가 현행 법령에 없거나 규정 승인
                            뒤 개정된 경우도 알려 줍니다. 규정의 편집자와 기관관리자만 쓸 수 있으며, 누르면 규정 조문이 Google Gemini 또는 Anthropic Claude로 전송되고 저장하지
                            않습니다(법제처에는 법령 이름과 조문 번호만 보냅니다). 결과는 검토 참고용이며 법률 자문이 아닙니다. 대시보드에는 &lsquo;법령 개정
                            확인&rsquo;이 생겨, 규정 전체에 적힌 법령 조문 가운데 규정 승인 뒤 개정·삭제된 곳을 한 번에 찾습니다(AI를 쓰지 않음, 기관관리자).
                        </FeatureToggle>
                        <FeatureToggle
                            orgId={orgId}
                            field="aiRegulationQa"
                            initial={org.features?.aiRegulationQa === true}
                            title="규정 질문 답변 (AI)"
                            summary="직원이 [물어보기]에서 규정 내용을 물으면 근거 조문과 함께 답합니다. 질문과 규정 조문이 Google Gemini로 전송되며 저장하지 않습니다. 참고용입니다."
                            onText="규정 질문 답변을 켰습니다. 오른쪽 아래 [물어보기]의 '우리 규정' 탭에서 쓸 수 있습니다."
                            offText="규정 질문 답변을 껐습니다."
                            setFlash={setFlash}
                        >
                            직원이 오른쪽 아래 [물어보기]에서 &ldquo;출장 승인은 누구에게 받나요?&rdquo;처럼 물으면, 오늘 시행 중인 우리 기관 규정에서 근거 조문을 찾아
                            답하고 해당 조문으로 가는 링크를 보여 줍니다. 질문한 직원이 볼 수 있는 규정만 쓰며, 질문과 규정 조문이 Google Gemini로 전송되고
                            저장하지 않습니다. AI 답은 참고용이므로 근거 조문을 꼭 확인하도록 안내됩니다.
                        </FeatureToggle>
                        <FeatureToggle
                            orgId={orgId}
                            field="aiRevisionSummary"
                            initial={org.features?.aiRevisionSummary === true}
                            title="AI 개정 요약 초안"
                            summary="검토·확정과 신구대비에서 개정 사유·주요 개정 내용 초안을 써 줍니다. 바뀐 조문이 Google Gemini 또는 Anthropic Claude로 전송되며 저장하지 않습니다."
                            onText="AI 개정 요약 초안을 켰습니다. 검토·확정과 신구대비에서 [AI로 초안 쓰기]를 쓸 수 있습니다."
                            offText="AI 개정 요약 초안을 껐습니다."
                            setFlash={setFlash}
                        >
                            검토·확정과 신구대비 화면에 [AI로 초안 쓰기]가 생겨, 바뀐 조문을 보고 &lsquo;개정 사유&rsquo;와 &lsquo;주요 개정 내용&rsquo; 초안을
                            써 줍니다. 누르면 바뀐 조문 부분이 Google Gemini 또는 Anthropic Claude로 전송되며 저장하지 않습니다. 초안은 담당자가 확인해 고쳐 쓰세요.
                        </FeatureToggle>
                        <FeatureToggle
                            orgId={orgId}
                            field="aiImportCleanup"
                            initial={org.features?.aiImportCleanup === true}
                            title="AI 원문 정리"
                            summary="가져오기에서 줄이 어긋난 원문을 장·조·항이 줄마다 시작하도록 정리하고, 규칙으로 고치지 못한 번호 오류는 AI가 번호 단계(조·항·호·목)를 골라 고칠 수 있게 합니다. 원문(번호 정리는 오류가 난 조만)이 Google Gemini로 전송되며 저장하지 않습니다."
                            onText="AI 원문 정리를 켰습니다. 규정의 가져오기 화면에서 [AI로 줄 정리]와 [AI에게 번호 정리 맡기기]를 쓸 수 있습니다."
                            offText="AI 원문 정리를 껐습니다."
                            setFlash={setFlash}
                        >
                            가져오기 화면에 [AI로 줄 정리]가 생겨, 한글·PDF에서 복사해 줄이 어긋난 원문을 장·조·항·호가 줄마다 시작하도록 정리합니다. 글자는
                            바꾸지 않고 줄바꿈·띄어쓰기만 고치며, 글자가 달라진 부분은 원문 그대로 둡니다. 원문이 Google Gemini로 전송되고 저장하지 않습니다.
                        </FeatureToggle>
                        <FeatureToggle
                            orgId={orgId}
                            field="aiDraftConsult"
                            initial={org.features?.aiDraftConsult === true}
                            title="AI와 상의"
                            summary="편집 화면에서 작업 초안을 두고 AI에게 빠진 조항·모호한 표현을 묻고 제안을 받습니다. 초안 조문과 질문이 Google Gemini 또는 Anthropic Claude로 전송되며 저장하지 않습니다."
                            onText="AI와 상의를 켰습니다. 규정 편집 화면의 [AI와 상의]에서 쓸 수 있습니다."
                            offText="AI와 상의를 껐습니다."
                            setFlash={setFlash}
                        >
                            규정 편집 화면에 [AI와 상의]가 생겨, 작업 초안을 두고 &ldquo;빠진 조항이 있나요?&rdquo;처럼 물으면 AI가 초안 조문을 근거로 답하고
                            조문 고치기·새 조 추가를 제안합니다. 제안은 담당자가 [초안에 넣기]를 눌러야 초안에 들어가며, 확정 전까지 공식 규정은 바뀌지 않습니다.
                            법령과 맞는지는 AI 기억으로 답하지 않고 법령 대조 점검(법제처 원문 비교)으로 안내합니다. 초안 조문과 질문이 Google Gemini 또는 Anthropic Claude로 전송되고
                            저장하지 않습니다. AI 답은 참고용입니다.
                        </FeatureToggle>
                        <FeatureToggle
                            orgId={orgId}
                            field="approvalArchive"
                            initial={org.features?.approvalArchive === true}
                            title="승인 공문 보관함"
                            summary="규정마다 [승인 공문] 탭이 생겨, 법인·시청 등에서 받은 승인 공문 파일(PDF·JPG·PNG)을 판별로 올려 두고 봅니다(기관관리자·그 규정 편집 담당자). 파일은 이 서비스의 저장소에 보관됩니다."
                            onText="승인 공문 보관함을 켰습니다. 규정 화면의 [승인 공문] 탭에서 쓸 수 있습니다."
                            offText="승인 공문 보관함을 껐습니다. 올려 둔 공문은 지워지지 않고, 다시 켜면 보입니다."
                            setFlash={setFlash}
                        >
                            규정 화면에 [승인 공문] 탭이 생깁니다. 법인 이사회·시청 등에서 받은 승인 공문을 스캔한 PDF나 사진(JPG·PNG)으로 올리고, 승인 기관·어느
                            판의 승인인지·문서 번호·승인일·메모를 함께 적어 둡니다. 한 규정에 여러 기관의 공문(예: 법인 승인과 시 승인)을 둘 수 있습니다. 보고 올리는
                            사람은 기관관리자와 그 규정의 편집 담당자뿐이며, 일반 직원에게는 보이지 않습니다. 파일 하나 20MB, 한 규정 100개, 기관 전체 500MB까지이고, 공문을
                            열거나 지운 기록은 접속기록에 남습니다. 공문은 외부 AI로 보내지 않습니다. 기관을 해지하면 다른 데이터와 함께 30일 뒤 파기됩니다.
                        </FeatureToggle>
                        {isGoogleDocsExportEnabled() && (
                            <FeatureToggle
                                orgId={orgId}
                                field="googleDocsExport"
                                initial={org.features?.googleDocsExport === true}
                                title="Google 문서로 열기"
                                summary="규정 보기 [저장·인쇄 ▾]에서 확정본을 누른 직원의 Google 드라이브에 Google 문서로 만듭니다."
                                onText="Google 문서로 열기를 켰습니다. 규정 보기의 [저장·인쇄 ▾]에서 쓸 수 있습니다."
                                offText="Google 문서로 열기를 껐습니다."
                                setFlash={setFlash}
                            >
                                규정 보기 › [저장·인쇄 ▾]에 &lsquo;Google 문서로 열기&rsquo;가 생깁니다. 누른 직원의 Google 드라이브에 확정본이 Google 문서로
                                만들어집니다. 처음 한 번 Google 권한 창에서 허용하면 되고, 이 앱이 만든 파일에만 접근합니다.
                            </FeatureToggle>
                        )}
                    </div>
                </Section>

                <Section title="내 계정">
                    <div className={panel}>
                        <div className={`${row} flex flex-wrap items-center gap-3`}>
                            <div className="min-w-0 flex-1">
                                <p className={rowTitle}>{userDoc?.name || user?.displayName || '이름 없음'}</p>
                                <p className={`text-sm ${muted}`}>{user?.email} · Google 계정으로 로그인</p>
                            </div>
                            <button type="button" className="btn-secondary" onClick={() => void signOut()}>로그아웃</button>
                        </div>
                        <div className={`${row} flex flex-wrap items-center gap-3`}>
                            <div className="min-w-0 flex-1">
                                <h3 className={rowTitle}>운영자에게 의견 보내기</h3>
                                <p className={`text-sm ${muted}`}>불편한 점, 바라는 기능, 오류를 알려 주세요. 답변은 메일로 받습니다.</p>
                            </div>
                            <button type="button" className="btn-secondary" onClick={() => setFeedbackOpen(true)}>의견 보내기</button>
                        </div>
                    </div>
                </Section>

                <Section title="서비스 해지">
                    <div className="rounded-2xl border border-red-200 bg-white p-5 shadow-sm dark:border-red-900/60 dark:bg-surface-900">
                        <div className="flex flex-wrap items-center gap-3">
                            <p className={`min-w-0 flex-1 text-sm ${muted}`}>기관의 서비스 이용을 끝냅니다. 30일 안에는 운영자에게 요청해 복구할 수 있고, 그 뒤에는 모든 데이터가 파기됩니다.</p>
                            <button type="button" className="btn-soft-red" onClick={() => setWithdrawOpen(true)}>해지하기</button>
                        </div>
                    </div>
                </Section>
            </div>

            {feedbackOpen && user && (
                <FeedbackDialog
                    onClose={() => setFeedbackOpen(false)}
                    who={{ uid: user.uid, email: user.email ?? '', name: userDoc?.name || user.displayName || '', orgId, orgName: org.name ?? '' }}
                />
            )}
            {withdrawOpen && <WithdrawDialog orgId={orgId} orgName={org.name ?? ''} onClose={() => setWithdrawOpen(false)} />}
        </div>
    );
}
