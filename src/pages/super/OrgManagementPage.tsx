/**
 * 기관 관리 (/super/organizations · 시스템관리자) — 차량운행일지 OrgManagement와 같은 구성.
 *
 * 탭
 * - 활성 기관: 승인됨 + 소속 사용자 1명 이상
 * - 미활성 기관: 승인됐지만 아직 아무도 합류하지 않음 (관리자 등록 안내 재발송 대상)
 * - 삭제된 기관: status 'deleted'. 30일 안에 복구할 수 있고, 30일이 지나면 매일 새벽 배치(purgeDeletedOrgsScheduled)가 데이터를 파기한다.
 *
 * 기관을 펼치면 소속 사용자(역할 변경·기관에서 제거)와 규정 수를 보여준다.
 * 쓰기 경로 (Rules: superAdmin은 organizations·users update 허용)
 * - 기관 정보 수정: organizations/{id} {name, address}
 * - 삭제: {status:'deleted', deletedAt, deletedBy:'superAdmin'} / 복구: {status:'approved'} + 삭제·해지 표시 필드 제거
 * - 기관관리자의 서비스 해지(withdrawOrganization)도 같은 모양(deletedBy:'admin' + withdrawReason)이라 여기서 같이 복구한다
 * - 역할 변경: users/{uid} {role} / 기관에서 제거: users/{uid} {organizationId:null, role:'employee'}
 *   → setCustomClaims 트리거가 클레임을 맞추고, 규정 편집자 목록에서도 뺀다.
 * - 안내 재발송: sendApprovalEmail, sendManualApprovalAlimtalk / 초대 코드 재발급: regenerateInviteCode
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { mapLimit } from '../../lib/concurrency';
import {
    collection,
    deleteField,
    doc,
    getCountFromServer,
    getDocs,
    limit,
    orderBy,
    query,
    serverTimestamp,
    updateDoc,
    where,
    type Timestamp,
} from 'firebase/firestore';
import { db } from '../../lib/firebase';
import { callFn, errorMessage } from '../../lib/callables';
import { useAuth } from '../../hooks/useAuth';
import { copyText, formatDateTime, type MemberDoc, type Organization } from '../../lib/orgTypes';
import { EmptyState, Notice, PageHeader, Spinner } from '../../components/common/ui';
import { confirmDialog } from '../../components/common/ConfirmDialog';

type Tab = 'active' | 'inactive' | 'deleted';
interface OrgRow extends Organization {
    deletedAt?: Timestamp | null;
    deletedBy?: string;
    /** 기관관리자가 설정 › 서비스 해지로 지운 경우 (withdrawOrganization) */
    withdrawReason?: string;
    withdrawReasonDetail?: string;
    /** 기관관리자가 설정 › 기관 정보에서 넣은 전화번호 */
    phone?: string;
}

const WITHDRAW_REASON_LABEL: Record<string, string> = {
    no_longer_needed: '더 이상 필요하지 않음',
    too_difficult: '사용하기 어려움',
    missing_features: '필요한 기능이 없음',
    other: '기타',
};

const RESTORE_DAYS = 30;
const LIST_LIMIT = 500;

async function fetchOrgs(status: 'approved' | 'deleted'): Promise<OrgRow[]> {
    const s = await getDocs(query(collection(db, 'organizations'), where('status', '==', status), orderBy('createdAt', 'asc'), limit(LIST_LIMIT)));
    return s.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<OrgRow, 'id'>) })).reverse();
}

/** 기관별 사람 수를 한꺼번에 세지 않고 몇 개씩 — 기관이 수백 곳이면 동시 요청 수백 개가 됐다(2026-11-15) */
const COUNT_CONCURRENCY = 8;

async function countMembers(orgId: string) {
    return (await getCountFromServer(query(collection(db, 'users'), where('organizationId', '==', orgId)))).data().count;
}

function daysLeft(deletedAt: Timestamp | null | undefined): number | null {
    if (!deletedAt) return null;
    const elapsed = Math.floor((Date.now() - deletedAt.toMillis()) / 86_400_000);
    return Math.max(0, RESTORE_DAYS - elapsed);
}

function OrgCard({
    org,
    memberCount,
    tab,
    onChanged,
    setFlash,
}: {
    org: OrgRow;
    memberCount: number;
    tab: Tab;
    /** 바뀐 기관 — 그 기관의 사람 수만 다시 센다 */
    onChanged: (orgId: string) => void;
    setFlash: (f: { tone: 'success' | 'error' | 'warning'; text: string }) => void;
}) {
    const { user } = useAuth();
    const [open, setOpen] = useState(false);
    const [members, setMembers] = useState<MemberDoc[] | null>(null);
    const [regCount, setRegCount] = useState<number | null>(null);
    const [busy, setBusy] = useState<string | null>(null);
    const [editing, setEditing] = useState(false);
    const [form, setForm] = useState({ name: org.name, address: org.address ?? '' });

    const loadMembers = useCallback(async () => {
        const [m, r] = await Promise.all([
            getDocs(query(collection(db, 'users'), where('organizationId', '==', org.id))),
            getCountFromServer(collection(db, `organizations/${org.id}/regulations`)),
        ]);
        setMembers(m.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<MemberDoc, 'id'>) })));
        setRegCount(r.data().count);
    }, [org.id]);

    useEffect(() => {
        if (open && !members) void loadMembers();
    }, [open, members, loadMembers]);

    async function act(key: string, fn: () => Promise<unknown>, ok: string, reload = false) {
        setBusy(key);
        try {
            await fn();
            setFlash({ tone: 'success', text: ok });
            if (reload) onChanged(org.id);
        } catch (e) {
            setFlash({ tone: 'error', text: errorMessage(e) });
        } finally {
            setBusy(null);
        }
    }

    const left = tab === 'deleted' ? daysLeft(org.deletedAt) : null;

    return (
        <div className="rounded-2xl border border-surface-200 bg-white dark:border-surface-700 dark:bg-surface-900">
            <div className="flex flex-wrap items-center gap-2 p-4">
                <button
                    type="button"
                    onClick={() => setOpen(!open)}
                    className="flex min-w-0 flex-1 items-center gap-2 text-left"
                    aria-expanded={open}
                >
                    <span className={`text-surface-400 transition-transform dark:text-surface-500 ${open ? 'rotate-90' : ''}`} aria-hidden>
                        ›
                    </span>
                    <span className="truncate font-semibold text-surface-900 dark:text-surface-100">{org.name}</span>
                </button>
                <span className="badge-neutral">👥 {memberCount}명</span>
                <span className="badge-neutral">{formatDateTime(org.approvedAt ?? org.createdAt)}</span>
                {org.inviteCode && tab !== 'deleted' && <span className="badge-primary font-mono">{org.inviteCode}</span>}
                {tab === 'deleted' && <span className="badge-danger">{left === 0 ? '오늘 밤 파기 예정' : `복구 가능 ${left}일 남음 · 이후 자동 파기`}</span>}
                {tab === 'deleted' && org.deletedBy === 'admin' && (
                    <span className="badge-warning" title={org.withdrawReasonDetail || undefined}>
                        기관이 해지 · {WITHDRAW_REASON_LABEL[org.withdrawReason ?? ''] ?? '사유 없음'}
                    </span>
                )}
            </div>

            {open && (
                <div className="space-y-4 border-t border-surface-100 p-4 text-sm dark:border-surface-800">
                    {editing ? (
                        <div className="grid gap-2 sm:grid-cols-[1fr_1fr_auto]">
                            <label className="sr-only" htmlFor={`n-${org.id}`}>기관명</label>
                            <input id={`n-${org.id}`} className="input" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
                            <label className="sr-only" htmlFor={`a-${org.id}`}>주소</label>
                            <input id={`a-${org.id}`} className="input" placeholder="주소" value={form.address} onChange={(e) => setForm({ ...form, address: e.target.value })} />
                            <div className="flex gap-1">
                                <button
                                    type="button"
                                    className="btn-primary btn-sm"
                                    disabled={!form.name.trim() || busy !== null}
                                    onClick={() =>
                                        void act('edit', async () => {
                                            await updateDoc(doc(db, 'organizations', org.id), { name: form.name.trim(), address: form.address.trim() });
                                            setEditing(false);
                                        }, '기관 정보를 수정했습니다.', true)
                                    }
                                >
                                    저장
                                </button>
                                <button type="button" className="btn-secondary btn-sm" onClick={() => setEditing(false)}>
                                    취소
                                </button>
                            </div>
                        </div>
                    ) : (
                        <dl className="grid gap-x-4 gap-y-1 sm:grid-cols-[6rem_1fr]">
                            <dt className="text-surface-500 dark:text-surface-400">신청자</dt>
                            <dd>{org.applicantName || '-'} {org.applicantEmail && <span className="text-surface-500 dark:text-surface-400">· {org.applicantEmail}</span>}</dd>
                            {/* 신청자 전화번호는 알림톡 재발송 버튼에만 쓰이고 화면에 없었다(2026-12-03) */}
                            <dt className="text-surface-500 dark:text-surface-400">신청자 전화</dt>
                            <dd>{org.applicantPhone || '-'}</dd>
                            {/* 기관관리자가 설정 › 기관 정보에서 넣은 전화번호 — 신청자 번호와 다를 때만 따로 보인다 */}
                            {org.phone && org.phone !== org.applicantPhone && (
                                <>
                                    <dt className="text-surface-500 dark:text-surface-400">기관 전화</dt>
                                    <dd>{org.phone}</dd>
                                </>
                            )}
                            <dt className="text-surface-500 dark:text-surface-400">주소</dt>
                            <dd>{org.address || '-'}</dd>
                            <dt className="text-surface-500 dark:text-surface-400">고유번호</dt>
                            <dd>{org.uniqueNumber || '-'}</dd>
                            <dt className="text-surface-500 dark:text-surface-400">규정</dt>
                            <dd>{regCount === null ? '…' : `${regCount}개`}</dd>
                        </dl>
                    )}

                    <div>
                        <p className="mb-2 font-semibold">소속 사용자</p>
                        {!members ? (
                            <Spinner />
                        ) : members.length === 0 ? (
                            <p className="text-surface-500 dark:text-surface-400">아직 합류한 사용자가 없습니다. 초대 코드로 가입하면 첫 사용자가 기관관리자가 됩니다.</p>
                        ) : (
                            <ul className="divide-y divide-surface-100 dark:divide-surface-800">
                                {members.map((m) => (
                                    <li key={m.id} className="flex flex-wrap items-center gap-2 py-2">
                                        <span className="min-w-0 flex-1 truncate">
                                            {m.name || '(이름 없음)'} <span className="text-surface-500 dark:text-surface-400">{m.email}</span>
                                            {m.status === 'disabled' && <span className="badge-danger ml-1">사용 중지</span>}
                                        </span>
                                        <label className="sr-only" htmlFor={`r-${m.id}`}>역할</label>
                                        <select
                                            id={`r-${m.id}`}
                                            className="input w-auto py-1.5"
                                            value={m.role === 'admin' ? 'admin' : 'employee'}
                                            disabled={busy !== null || m.id === user?.uid || m.role === 'superAdmin'}
                                            onChange={async (e) => {
                                                const role = e.target.value as 'admin' | 'employee';
                                                if (!await confirmDialog({ title: `${m.name || m.email}의 역할을 ${role === 'admin' ? '기관관리자' : '직원'}(으)로 바꿀까요?`, confirmLabel: '역할 변경' })) return;
                                                void act(`role-${m.id}`, async () => {
                                                    await updateDoc(doc(db, 'users', m.id), { role, lastEditedByUid: user!.uid, lastEditedAt: serverTimestamp() });
                                                    setMembers((prev) => prev!.map((x) => (x.id === m.id ? { ...x, role } : x)));
                                                }, '역할을 바꿨습니다.');
                                            }}
                                        >
                                            <option value="admin">기관관리자</option>
                                            <option value="employee">직원</option>
                                        </select>
                                        <button
                                            type="button"
                                            className="btn-icon btn-ghost hover:bg-red-50 hover:text-red-600 dark:hover:bg-red-950/40 dark:hover:text-red-400"
                                            aria-label={`${m.name || m.email} 기관에서 제거`}
                                            title="기관에서 제거"
                                            disabled={busy !== null || m.role === 'superAdmin'}
                                            onClick={async () => {
                                                if (!await confirmDialog({ title: `${m.name || m.email}을(를) 이 기관에서 제거할까요?`, body: '초대 코드로 다시 가입할 수 있습니다.', confirmLabel: '제거', danger: true })) return;
                                                void act(`rm-${m.id}`, async () => {
                                                    await updateDoc(doc(db, 'users', m.id), { organizationId: null, role: 'employee', lastEditedByUid: user!.uid, lastEditedAt: serverTimestamp() });
                                                    setMembers((prev) => prev!.filter((x) => x.id !== m.id));
                                                }, '기관에서 제거했습니다.', true);
                                            }}
                                        >
                                            <svg className="h-5 w-5" fill="none" viewBox="0 0 24 24" strokeWidth={1.5} stroke="currentColor" aria-hidden>
                                                <path
                                                    strokeLinecap="round"
                                                    strokeLinejoin="round"
                                                    d="m14.74 9-.346 9m-4.788 0L9.26 9m9.968-3.21c.342.052.682.107 1.022.166m-1.022-.165L18.16 19.673a2.25 2.25 0 0 1-2.244 2.077H8.084a2.25 2.25 0 0 1-2.244-2.077L4.772 5.79m14.456 0a48.108 48.108 0 0 0-3.478-.397m-12 .562c.34-.059.68-.114 1.022-.165m0 0a48.11 48.11 0 0 1 3.478-.397m7.5 0v-.916c0-1.18-.91-2.164-2.09-2.201a51.964 51.964 0 0 0-3.32 0c-1.18.037-2.09 1.022-2.09 2.201v.916m7.5 0a48.667 48.667 0 0 0-7.5 0"
                                                />
                                            </svg>
                                        </button>
                                    </li>
                                ))}
                            </ul>
                        )}
                    </div>

                    <div className="flex flex-wrap gap-2 border-t border-surface-100 pt-3 dark:border-surface-800">
                        {tab !== 'deleted' ? (
                            <>
                                {org.inviteCode && (
                                    <button type="button" className="btn-secondary btn-sm" onClick={() => void copyText(org.inviteCode!).then((ok) => setFlash({ tone: ok ? 'success' : 'error', text: ok ? '초대 코드를 복사했습니다.' : '복사하지 못했습니다.' }))}>
                                        초대 코드 복사
                                    </button>
                                )}
                                <button
                                    type="button"
                                    className="btn-secondary btn-sm"
                                    disabled={busy !== null || !org.applicantEmail || !org.inviteCode}
                                    onClick={() =>
                                        void act('mail', () => callFn('sendApprovalEmail', { recipientEmail: org.applicantEmail, orgName: org.name, inviteCode: org.inviteCode, applicantName: org.applicantName }), '승인 메일을 다시 보냈습니다.')
                                    }
                                >
                                    승인 메일 재발송
                                </button>
                                <button
                                    type="button"
                                    className="btn-secondary btn-sm"
                                    disabled={busy !== null || !org.applicantPhone}
                                    onClick={() => void act('talk', () => callFn('sendManualApprovalAlimtalk', { orgId: org.id }), '승인 알림톡을 다시 보냈습니다.')}
                                >
                                    승인 알림톡 재발송
                                </button>
                                <button
                                    type="button"
                                    className="btn-secondary btn-sm"
                                    disabled={busy !== null}
                                    onClick={async () => {
                                        if (!await confirmDialog({ title: '초대 코드를 새로 발급할까요?', body: '이전 코드는 더 이상 쓸 수 없습니다.', confirmLabel: '새로 발급' })) return;
                                        void act('regen', () => callFn('regenerateInviteCode', { organizationId: org.id }), '초대 코드를 새로 발급했습니다.', true);
                                    }}
                                >
                                    초대 코드 재발급
                                </button>
                                <button type="button" className="btn-secondary btn-sm" onClick={() => setEditing(true)} disabled={editing}>
                                    기관 정보 수정
                                </button>
                                <button
                                    type="button"
                                    className="btn-soft-red btn-sm ml-auto"
                                    disabled={busy !== null}
                                    onClick={async () => {
                                        if (!await confirmDialog({ title: `${org.name} 기관을 삭제할까요?`, body: `• ${RESTORE_DAYS}일 안에는 복구할 수 있습니다.\n• ${RESTORE_DAYS}일이 지나면 규정·사용자 정보·신청 서류가 모두 파기되어 되돌릴 수 없습니다.\n• 소속 사용자는 지금부터 규정 화면에 접근할 수 없습니다.`, confirmLabel: '기관 삭제', danger: true })) return;
                                        void act('del', () => updateDoc(doc(db, 'organizations', org.id), { status: 'deleted', deletedAt: serverTimestamp(), deletedBy: 'superAdmin' }), '기관을 삭제했습니다. 30일 안에 복구할 수 있습니다.', true);
                                    }}
                                >
                                    기관 삭제
                                </button>
                            </>
                        ) : (
                            <button
                                type="button"
                                className="btn-primary btn-sm"
                                disabled={busy !== null}
                                onClick={async () => {
                                    if (!await confirmDialog({ title: `${org.name} 기관을 복구할까요?`, confirmLabel: '복구' })) return;
                                    void act('restore', () => updateDoc(doc(db, 'organizations', org.id), { status: 'approved', deletedAt: deleteField(), deletedBy: deleteField(), withdrawnBy: deleteField(), withdrawReason: deleteField(), withdrawReasonDetail: deleteField() }), '기관을 복구했습니다.', true);
                                }}
                            >
                                기관 복구
                            </button>
                        )}
                    </div>
                </div>
            )}
        </div>
    );
}

export default function OrgManagementPage() {
    const [approved, setApproved] = useState<OrgRow[] | null>(null);
    const [deleted, setDeleted] = useState<OrgRow[]>([]);
    const [counts, setCounts] = useState<Record<string, number>>({});
    const [tab, setTab] = useState<Tab>('active');
    const [q, setQ] = useState('');
    const [error, setError] = useState('');
    const [flash, setFlash] = useState<{ tone: 'success' | 'error' | 'warning'; text: string } | null>(null);

    // changedOrgId가 있으면 그 기관만 다시 세고, 나머지는 이미 센 값을 쓴다(목록에 새로 나온 기관은 센다)
    const countsRef = useRef<Record<string, number>>({});
    const load = useCallback(async (changedOrgId?: string) => {
        setError('');
        try {
            const [a, d] = await Promise.all([fetchOrgs('approved'), fetchOrgs('deleted')]);
            const known = countsRef.current;
            const need = [...a, ...d].filter((o) => o.id === changedOrgId || known[o.id] === undefined);
            const fresh = Object.fromEntries(await mapLimit(need, COUNT_CONCURRENCY, async (o) => [o.id, await countMembers(o.id)] as const));
            const c = { ...known, ...fresh };
            countsRef.current = c;
            setApproved(a);
            setDeleted(d);
            setCounts(c);
        } catch (e) {
            setError(errorMessage(e));
            setApproved([]);
        }
    }, []);
    useEffect(() => {
        void load();
    }, [load]);

    const lists = useMemo(() => {
        const a = approved ?? [];
        return {
            active: a.filter((o) => (counts[o.id] ?? 0) > 0),
            inactive: a.filter((o) => (counts[o.id] ?? 0) === 0),
            deleted,
        };
    }, [approved, deleted, counts]);

    const shown = useMemo(() => {
        const s = q.trim().toLowerCase();
        const list = lists[tab];
        if (!s) return list;
        return list.filter((o) =>
            [o.name, o.uniqueNumber, o.address, o.applicantName, o.applicantEmail, o.applicantPhone, o.phone, o.inviteCode].some((v) => v?.toLowerCase().includes(s)),
        );
    }, [lists, tab, q]);

    const TABS: { key: Tab; label: string; empty: string }[] = [
        { key: 'active', label: `활성 기관 (${lists.active.length})`, empty: '활성 기관이 없습니다' },
        { key: 'inactive', label: `미활성 기관 (${lists.inactive.length})`, empty: '미활성 기관이 없습니다' },
        { key: 'deleted', label: `삭제된 기관 (${lists.deleted.length})`, empty: '삭제된 기관이 없습니다' },
    ];

    return (
        <div>
            <PageHeader
                title="기관 관리"
                subtitle="승인된 기관과 소속 사용자를 관리합니다. 미활성 기관은 승인됐지만 아직 아무도 합류하지 않은 기관입니다."
                actions={
                    <button type="button" className="btn-secondary" onClick={() => { countsRef.current = {}; void load(); }}>
                        새로고침
                    </button>
                }
            />
            <div className="mb-4 flex gap-1 rounded-xl bg-surface-100 p-1 dark:bg-surface-800" role="tablist" aria-label="기관 상태">
                {TABS.map((t) => (
                    <button
                        key={t.key}
                        type="button"
                        role="tab"
                        aria-selected={tab === t.key}
                        onClick={() => setTab(t.key)}
                        className={`min-h-[44px] flex-1 rounded-lg px-2 text-sm font-medium ${
                            tab === t.key ? 'bg-white text-surface-900 shadow-sm dark:bg-surface-700 dark:text-white' : 'text-surface-500 hover:text-surface-800 dark:text-surface-400 dark:hover:text-surface-100'
                        }`}
                    >
                        {t.label}
                    </button>
                ))}
            </div>
            <label className="sr-only" htmlFor="org-q">기관 검색</label>
            <input id="org-q" className="input mb-4" placeholder="기관명, 고유번호, 주소, 신청자, 전화번호, 초대 코드 검색" value={q} onChange={(e) => setQ(e.target.value)} />

            {flash && <div className="mb-3"><Notice tone={flash.tone}>{flash.text}</Notice></div>}
            {error && <div className="mb-3"><Notice tone="error" title="기관 목록을 불러오지 못했습니다">{error}</Notice></div>}
            {!approved ? (
                <Spinner />
            ) : shown.length === 0 ? (
                <EmptyState title={q.trim() ? '검색 결과가 없습니다' : (TABS.find((t) => t.key === tab)?.empty ?? '')} />
            ) : (
                <div className="space-y-3" role="tabpanel">
                    {shown.map((o) => (
                        <OrgCard key={o.id} org={o} memberCount={counts[o.id] ?? 0} tab={tab} onChanged={(id) => void load(id)} setFlash={setFlash} />
                    ))}
                </div>
            )}
        </div>
    );
}
