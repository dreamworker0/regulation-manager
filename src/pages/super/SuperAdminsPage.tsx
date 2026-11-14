/**
 * 관리자 관리 — 시스템관리자 지정·해제 (차량운행일지 SuperAdminManager에서 이식)
 *
 * 지정·해제는 setSuperAdmin 콜러블이 한다. "자기 자신·마지막 1명은 해제 불가"를 서버가 판단하므로
 * 화면의 막음은 안내일 뿐이다. 대상 계정은 먼저 Google 로그인을 한 번 해 users 문서가 있어야 한다.
 */
import { useCallback, useEffect, useState } from 'react';
import { collection, getDocs, query, where, type Timestamp } from 'firebase/firestore';
import { db } from '../../lib/firebase';
import { callFn, errorMessage } from '../../lib/callables';
import { useAuth } from '../../hooks/useAuth';
import { formatDateTime } from '../../lib/orgTypes';
import { Card, EmptyState, Notice, PageHeader, Spinner, TrashButton, BusySpinner } from '../../components/common/ui';
import { confirmDialog } from '../../components/common/ConfirmDialog';

interface AdminRow {
    id: string;
    name?: string;
    email?: string;
    promotedAt?: Timestamp | null;
}

export default function SuperAdminsPage() {
    const { user } = useAuth();
    const [admins, setAdmins] = useState<AdminRow[] | null>(null);
    const [email, setEmail] = useState('');
    const [busy, setBusy] = useState<string | null>(null);
    const [flash, setFlash] = useState<{ tone: 'success' | 'error'; text: string } | null>(null);

    const load = useCallback(async () => {
        try {
            const s = await getDocs(query(collection(db, 'users'), where('role', '==', 'superAdmin')));
            setAdmins(
                s.docs
                    .map((d) => ({ id: d.id, ...(d.data() as Omit<AdminRow, 'id'>) }))
                    .sort((a, b) => (a.name || a.email || '').localeCompare(b.name || b.email || '', 'ko')),
            );
        } catch (e) {
            setFlash({ tone: 'error', text: errorMessage(e) });
            setAdmins([]);
        }
    }, []);

    useEffect(() => {
        void load();
    }, [load]);

    async function grant(e: React.FormEvent) {
        e.preventDefault();
        const target = email.trim();
        if (!target) return;
        setBusy('grant');
        setFlash(null);
        try {
            const r = await callFn<{ action: 'grant'; email: string }, { email: string; name: string }>('setSuperAdmin', { action: 'grant', email: target });
            setFlash({ tone: 'success', text: `${r.name || r.email}님을 시스템관리자로 지정했습니다. 다음 로그인부터 관리자 메뉴가 보입니다.` });
            setEmail('');
            await load();
        } catch (err) {
            setFlash({ tone: 'error', text: errorMessage(err) });
        } finally {
            setBusy(null);
        }
    }

    async function revoke(a: AdminRow) {
        if (!await confirmDialog({ title: `${a.name || a.email}님의 시스템관리자 권한을 해제할까요?`, body: '해제하면 일반 계정이 되어 관리자 메뉴를 쓸 수 없습니다.', confirmLabel: '권한 해제', danger: true })) return;
        setBusy(a.id);
        setFlash(null);
        try {
            await callFn('setSuperAdmin', { action: 'revoke', uid: a.id });
            setFlash({ tone: 'success', text: '시스템관리자 권한을 해제했습니다.' });
            await load();
        } catch (err) {
            setFlash({ tone: 'error', text: errorMessage(err) });
        } finally {
            setBusy(null);
        }
    }

    const onlyOne = (admins?.length ?? 0) <= 1;

    return (
        <div>
            <PageHeader title="관리자 관리" subtitle="신청 심사·기관 관리를 할 수 있는 시스템관리자 계정을 지정합니다." />

            <Card className="mb-4">
                <form onSubmit={grant} className="space-y-3">
                    <label htmlFor="admin-email" className="block text-sm font-semibold text-surface-800 dark:text-surface-200">
                        시스템관리자 추가
                    </label>
                    <div className="flex flex-col gap-2 sm:flex-row">
                        <input
                            id="admin-email"
                            type="email"
                            className="input flex-1"
                            placeholder="추가할 사람의 Google 계정 이메일"
                            value={email}
                            onChange={(e) => setEmail(e.target.value)}
                            autoComplete="off"
                        />
                        <button type="submit" className="btn-primary" disabled={busy !== null || !email.trim()}>
                            <BusySpinner on={busy === 'grant'} />{busy === 'grant' ? '추가 중…' : '추가'}
                        </button>
                    </div>
                    <p className="text-xs text-surface-500 dark:text-surface-400">
                        추가할 사람이 먼저 이 서비스에 Google 로그인을 한 번 해야 합니다. 기관에 소속된 계정은 지정할 수 없습니다.
                    </p>
                </form>
            </Card>

            {flash && (
                <div className="mb-3">
                    <Notice tone={flash.tone}>{flash.text}</Notice>
                </div>
            )}

            {!admins ? (
                <Spinner />
            ) : admins.length === 0 ? (
                <EmptyState title="시스템관리자가 없습니다" />
            ) : (
                <ul className="divide-y divide-surface-100 rounded-2xl border border-surface-200 bg-white dark:divide-surface-800 dark:border-surface-700 dark:bg-surface-900">
                    {admins.map((a) => {
                        const me = a.id === user?.uid;
                        return (
                            <li key={a.id} className="flex items-center gap-3 px-4 py-3">
                                <div className="min-w-0 flex-1">
                                    <p className="truncate font-medium text-surface-900 dark:text-surface-100">
                                        {a.name || '이름 없음'}
                                        {me && <span className="badge-primary ml-2">나</span>}
                                    </p>
                                    <p className="truncate text-sm text-surface-500 dark:text-surface-400">
                                        {a.email}
                                        {a.promotedAt && <span className="ml-2 text-xs">· {formatDateTime(a.promotedAt)} 지정</span>}
                                    </p>
                                </div>
                                <TrashButton
                                    label={me ? '자기 자신은 해제할 수 없습니다' : onlyOne ? '마지막 시스템관리자는 해제할 수 없습니다' : `${a.name || a.email} 시스템관리자 해제`}
                                    onClick={() => void revoke(a)}
                                    disabled={busy !== null || me || onlyOne}
                                />
                            </li>
                        );
                    })}
                </ul>
            )}
        </div>
    );
}
