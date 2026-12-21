/**
 * useEmployeeManager — 기관 관리자 직원 관리 (차량운행일지 useEmployeeManager 이식)
 *
 * 읽기
 *   - users where organizationId == 내 orgId (Rules: 같은 기관 멤버 read)
 *   - organizations/{orgId} (초대 코드 — 기관 멤버 read)
 *   - organizations/{orgId}/preRegistered (기관 멤버 read)
 * 쓰기 (Firestore — Rules: 기관관리자는 자기 기관 사용자, superAdmin 대상·부여 불가, organizationId 불변)
 *   - 역할 변경: users/{uid} { role, lastEditedByUid }
 *   - 이름 수정: users/{uid} { name, lastEditedByUid }
 *   - 비활성화: users/{uid} { status:'disabled', disabledAt, lastEditedByUid }
 *   - 재활성화: users/{uid} { status:'active', disabledAt:null, lastEditedByUid }
 *   - 사전 등록: organizations/{orgId}/preRegistered add { name, email, createdAt } / delete
 * 콜러블: regenerateInviteCode { organizationId } → { inviteCode }
 *
 * 차량운행일지와 다른 점: 비활성화를 disableUser 콜러블(Auth 계정까지 정지) 대신 users 문서
 * status로만 한다 — 이 프로젝트에는 그 콜러블이 없다. 영구 삭제(deleteUserPermanently)도 뺐다.
 */
import { useCallback, useEffect, useMemo, useState } from 'react';
import {
    addDoc,
    collection,
    deleteDoc,
    doc,
    getDoc,
    getDocs,
    query,
    serverTimestamp,
    updateDoc,
    where,
} from 'firebase/firestore';
import { db } from '../lib/firebase';
import { callFn, errorMessage } from '../lib/callables';
import { useAuth } from './useAuth';
import type { MemberDoc, PreRegistered } from '../lib/orgTypes';
import { confirmDialog } from '../components/common/ConfirmDialog';

export type MemberStatus = 'active' | 'pending' | 'disabled';

/** 통합 목록의 한 행 — 활성·가입 대기(사전 등록)·비활성 */
export interface UnifiedMember {
    id: string;
    name: string;
    email: string;
    role?: 'admin' | 'employee';
    memberStatus: MemberStatus;
    /** 가입 대기 — 초대 메일을 마지막으로 보낸 때(2026-12-21) */
    invitedAt?: Date | null;
}

export type Flash = { tone: 'success' | 'warning' | 'error' | 'info'; text: string } | null;

function byName(a: { name?: string }, b: { name?: string }) {
    return (a.name || '').localeCompare(b.name || '', 'ko');
}

export default function useEmployeeManager() {
    const { user, orgId } = useAuth();
    const selfUid = user?.uid ?? null;

    const [members, setMembers] = useState<MemberDoc[]>([]);
    const [preRegistered, setPreRegistered] = useState<PreRegistered[]>([]);
    const [inviteCode, setInviteCode] = useState<string>('');
    const [orgName, setOrgName] = useState('');
    const [loading, setLoading] = useState(true);
    const [loadError, setLoadError] = useState('');
    const [busy, setBusy] = useState<Record<string, boolean>>({});
    const [regenerating, setRegenerating] = useState(false);
    const [flash, setFlash] = useState<Flash>(null);

    const fetchData = useCallback(async () => {
        if (!orgId) return;
        setLoading(true);
        setLoadError('');
        try {
            const [memberSnap, orgSnap, preSnap] = await Promise.all([
                getDocs(query(collection(db, 'users'), where('organizationId', '==', orgId))),
                getDoc(doc(db, 'organizations', orgId)),
                getDocs(collection(db, 'organizations', orgId, 'preRegistered')),
            ]);
            setMembers(
                memberSnap.docs
                    .map((d) => ({ id: d.id, ...(d.data() as Omit<MemberDoc, 'id'>) }))
                    .filter((m) => m.role !== 'superAdmin'),
            );
            setInviteCode((orgSnap.data()?.inviteCode as string | undefined) ?? '');
            setOrgName((orgSnap.data()?.name as string | undefined) ?? '');
            setPreRegistered(
                preSnap.docs
                    .map((d) => ({
                        id: d.id,
                        name: (d.data().name as string) ?? '',
                        email: (d.data().email as string) ?? '',
                        lastInvitedAt: (d.data().lastInvitedAt as { toDate?: () => Date } | undefined)?.toDate?.() ?? null,
                    }))
                    .sort(byName),
            );
        } catch (e) {
            setLoadError(errorMessage(e));
        } finally {
            setLoading(false);
        }
    }, [orgId]);

    useEffect(() => {
        void fetchData();
    }, [fetchData]);

    const active = useMemo(
        () =>
            members
                .filter((m) => m.status !== 'disabled')
                .sort((a, b) => {
                    if (a.role === 'admin' && b.role !== 'admin') return -1;
                    if (a.role !== 'admin' && b.role === 'admin') return 1;
                    return byName(a, b);
                }),
        [members],
    );
    const disabled = useMemo(() => members.filter((m) => m.status === 'disabled').sort(byName), [members]);
    const adminCount = active.filter((m) => m.role === 'admin').length;

    const unifiedList: UnifiedMember[] = useMemo(
        () => [
            ...active.map((m) => ({
                id: m.id,
                name: m.name || '',
                email: m.email || '',
                role: m.role === 'admin' ? ('admin' as const) : ('employee' as const),
                memberStatus: 'active' as const,
            })),
            ...preRegistered.map((p) => ({ id: p.id, name: p.name, email: p.email, memberStatus: 'pending' as const, invitedAt: p.lastInvitedAt ?? null })),
            ...disabled.map((m) => ({
                id: m.id,
                name: m.name || '',
                email: m.email || '',
                role: m.role === 'admin' ? ('admin' as const) : ('employee' as const),
                memberStatus: 'disabled' as const,
            })),
        ],
        [active, disabled, preRegistered],
    );

    const stats = {
        total: unifiedList.length,
        active: active.length,
        pending: preRegistered.length,
        disabled: disabled.length,
    };

    /** 행 단위 작업 — 실패하면 문구를 띄우고 목록을 다시 읽는다(다른 화면에서 바뀌었을 수 있다) */
    const runRow = async (key: string, fn: () => Promise<void>, failText: string) => {
        setBusy((b) => ({ ...b, [key]: true }));
        try {
            await fn();
        } catch (e) {
            const code = (e as { code?: string }).code ?? '';
            setFlash({
                tone: 'error',
                text:
                    code === 'not-found' || code === 'permission-denied'
                        ? `${failText} 이미 탈퇴했거나 다른 기관으로 옮긴 직원일 수 있습니다. 목록을 새로 고칩니다.`
                        : `${failText} (${errorMessage(e)})`,
            });
            void fetchData();
        } finally {
            setBusy((b) => ({ ...b, [key]: false }));
        }
    };

    // 수정자·서버 시각 — 규칙(memberStampValid)이 요구하고, 접속기록의 '누가'가 된다
    const stamp = () => ({ lastEditedByUid: selfUid, lastEditedAt: serverTimestamp() });

    const changeRole = async (m: UnifiedMember, role: 'admin' | 'employee') => {
        if (m.id === selfUid) {
            setFlash({ tone: 'warning', text: '자신의 역할은 바꿀 수 없습니다.' });
            return;
        }
        if (role === m.role) return;
        if (role === 'employee' && m.role === 'admin' && adminCount <= 1) {
            setFlash({ tone: 'warning', text: '관리자는 최소 1명이 있어야 합니다.' });
            return;
        }
        const label = role === 'admin' ? '관리자' : '직원';
        if (!await confirmDialog({ title: `${m.name || m.email}의 역할을 ${label}(으)로 바꿀까요?`, confirmLabel: '역할 변경' })) return;
        await runRow(
            m.id,
            async () => {
                await updateDoc(doc(db, 'users', m.id), { role, ...stamp() });
                setMembers((prev) => prev.map((x) => (x.id === m.id ? { ...x, role } : x)));
                setFlash({ tone: 'success', text: `${m.name || m.email}의 역할을 ${label}(으)로 바꿨습니다.` });
            },
            '역할을 바꾸지 못했습니다.',
        );
    };

    const rename = async (m: UnifiedMember, name: string) => {
        const trimmed = name.trim();
        if (!trimmed || trimmed === m.name) return;
        await runRow(
            m.id,
            async () => {
                await updateDoc(doc(db, 'users', m.id), { name: trimmed, ...stamp() });
                setMembers((prev) => prev.map((x) => (x.id === m.id ? { ...x, name: trimmed } : x)));
            },
            '이름을 고치지 못했습니다.',
        );
    };

    const disable = async (m: UnifiedMember) => {
        if (m.id === selfUid) {
            setFlash({ tone: 'warning', text: '자기 자신은 비활성화할 수 없습니다.' });
            return;
        }
        if (m.role === 'admin' && adminCount <= 1) {
            setFlash({ tone: 'warning', text: '마지막 관리자는 비활성화할 수 없습니다.' });
            return;
        }
        if (!await confirmDialog({ title: `${m.name || m.email} 직원을 비활성화할까요?`, body: '비활성 직원은 서비스를 이용할 수 없습니다.', confirmLabel: '비활성화', danger: true })) return;
        await runRow(
            m.id,
            async () => {
                await updateDoc(doc(db, 'users', m.id), { status: 'disabled', disabledAt: serverTimestamp(), ...stamp() });
                setMembers((prev) => prev.map((x) => (x.id === m.id ? { ...x, status: 'disabled' } : x)));
                setFlash({ tone: 'success', text: `${m.name || m.email} 직원을 비활성화했습니다.` });
            },
            '비활성화하지 못했습니다.',
        );
    };

    const restore = async (m: UnifiedMember) => {
        if (!await confirmDialog({ title: `${m.name || m.email} 직원을 다시 활성화할까요?`, confirmLabel: '활성화' })) return;
        await runRow(
            m.id,
            async () => {
                await updateDoc(doc(db, 'users', m.id), { status: 'active', disabledAt: null, ...stamp() });
                setMembers((prev) => prev.map((x) => (x.id === m.id ? { ...x, status: 'active' } : x)));
                setFlash({ tone: 'success', text: `${m.name || m.email} 직원을 다시 활성화했습니다.` });
            },
            '활성화하지 못했습니다.',
        );
    };

    /**
     * 초대 메일 보내기(2026-12-21, 기관 의견) — 받는 주소는 서버가 사전 등록 문서에서 읽는다(sendStaffInvite).
     * 성공하면 true. 실패 사유(하루 한도 등)는 서버 문구를 그대로 보여 준다.
     */
    const sendInvite = async (m: { id: string; name: string; email: string }, quiet = false): Promise<boolean> => {
        if (!orgId) return false;
        const key = `pre-${m.id}`;
        setBusy((b) => ({ ...b, [key]: true }));
        try {
            await callFn<{ organizationId: string; preRegisteredId: string }, { sentAt: string }>('sendStaffInvite', { organizationId: orgId, preRegisteredId: m.id });
            const now = new Date();
            setPreRegistered((prev) => prev.map((p) => (p.id === m.id ? { ...p, lastInvitedAt: now } : p)));
            if (!quiet) setFlash({ tone: 'success', text: `${m.name || m.email}(${m.email})에게 초대 메일을 보냈습니다.` });
            return true;
        } catch (e) {
            setFlash({ tone: 'error', text: `${m.name || m.email}에게 초대 메일을 보내지 못했습니다. ${errorMessage(e)}` });
            return false;
        } finally {
            setBusy((b) => ({ ...b, [key]: false }));
        }
    };

    /** 사전 등록 — 초대 코드로 합류할 때 joinOrganization이 이메일로 대조해 이름을 채운다. sendMail이면 바로 초대 메일도 보낸다 */
    const addPreRegistered = async (name: string, email: string, sendMail = false): Promise<boolean> => {
        if (!orgId) return false;
        const n = name.trim();
        const e = email.trim().toLowerCase();
        if (!n || !/^\S+@\S+\.\S+$/.test(e)) {
            setFlash({ tone: 'warning', text: '이름과 올바른 이메일 주소를 입력해 주세요.' });
            return false;
        }
        if (members.some((m) => (m.email || '').toLowerCase() === e) || preRegistered.some((p) => p.email === e)) {
            setFlash({ tone: 'warning', text: '이미 등록된 이메일입니다.' });
            return false;
        }
        try {
            const ref = await addDoc(collection(db, 'organizations', orgId, 'preRegistered'), {
                name: n,
                email: e,
                createdAt: serverTimestamp(),
            });
            setPreRegistered((prev) => [...prev, { id: ref.id, name: n, email: e }].sort(byName));
            if (sendMail) {
                // 메일이 실패해도 등록은 된 것이다 — 실패 문구가 남고, 목록의 [초대 메일 보내기]로 다시 보낼 수 있다
                if (await sendInvite({ id: ref.id, name: n, email: e }, true)) {
                    setFlash({ tone: 'success', text: `${n}(${e})을 사전 등록하고 초대 메일을 보냈습니다.` });
                }
                return true;
            }
            setFlash({ tone: 'success', text: `${n}(${e})을 사전 등록했습니다. 초대 코드를 공유하거나 목록의 [초대 메일 보내기]를 눌러 주세요.` });
            return true;
        } catch (err) {
            setFlash({ tone: 'error', text: `사전 등록하지 못했습니다. (${errorMessage(err)})` });
            return false;
        }
    };

    const removePreRegistered = async (m: UnifiedMember) => {
        if (!orgId) return;
        if (!await confirmDialog({ title: `${m.name || m.email}의 사전 등록을 취소할까요?`, confirmLabel: '등록 취소', danger: true })) return;
        await runRow(
            `pre-${m.id}`,
            async () => {
                await deleteDoc(doc(db, 'organizations', orgId, 'preRegistered', m.id));
                setPreRegistered((prev) => prev.filter((p) => p.id !== m.id));
            },
            '사전 등록을 취소하지 못했습니다.',
        );
    };

    const regenerateCode = async () => {
        if (!orgId) return;
        if (!await confirmDialog({ title: '초대 코드를 재발급할까요?', body: '기존 코드와 링크는 더 이상 쓸 수 없습니다.', confirmLabel: '재발급' })) return;
        setRegenerating(true);
        try {
            const r = await callFn<{ organizationId: string }, { inviteCode: string }>('regenerateInviteCode', { organizationId: orgId });
            setInviteCode(r.inviteCode);
            setFlash({ tone: 'success', text: '새 초대 코드를 발급했습니다.' });
        } catch (e) {
            setFlash({ tone: 'error', text: `초대 코드를 재발급하지 못했습니다. (${errorMessage(e)})` });
        } finally {
            setRegenerating(false);
        }
    };

    return {
        selfUid,
        orgName,
        inviteCode,
        loading,
        loadError,
        busy,
        regenerating,
        flash,
        setFlash,
        unifiedList,
        stats,
        reload: fetchData,
        changeRole,
        rename,
        disable,
        restore,
        addPreRegistered,
        removePreRegistered,
        sendInvite,
        regenerateCode,
    };
}
