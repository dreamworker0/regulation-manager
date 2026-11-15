/**
 * useOrgApplications — 시스템 관리자 기관 신청 심사 (차량운행일지 OrgApplicationList 로직 이식)
 *
 * 읽기: organizations where status == pending | approved | rejected (Rules: superAdmin read)
 * 쓰기(Firestore, superAdmin update/delete):
 *   - 승인: { status:'approved', approvedAt } → 이어서 regenerateInviteCode 콜러블로 서버가 초대 코드 발급
 *   - 반려: { status:'rejected', rejectedAt, rejectReason }
 *   - 대기로 되돌리기: { status:'pending', rejectedAt:null }
 *   - AI 재분석 결과: { aiVerified, aiVerifyDetail, uniqueNumber, address }
 *   - 제거(반려 건): deleteDoc
 * 콜러블: regenerateInviteCode, sendApprovalEmail, sendRejectionEmail,
 *        sendManualApprovalAlimtalk, sendManualRejectionAlimtalk, ocrDocument
 *
 * 차량운행일지와 다른 점: 초대 코드를 브라우저 난수로 만들지 않고 regenerateInviteCode(서버 난수 +
 * 전체 기관 중복 검사)로 받는다. 승인 상태를 먼저 써야 그 콜러블이 동작한다(승인된 기관만 발급).
 * 그 콜러블의 시간당 상한에 걸리면 브라우저 난수 + 중복 조회 후 { inviteCode }를 직접 쓴다(issueInviteCode).
 * 신청 단계에 기관 소속 사용자가 없으므로(비로그인 신청) 관리자 users 문서 갱신·인앱 알림은 뺐다.
 */
import { useCallback, useEffect, useState } from 'react';
import {
    collection,
    deleteDoc,
    doc,
    getDocs,
    limit,
    orderBy,
    query,
    serverTimestamp,
    updateDoc,
    where,
} from 'firebase/firestore';
import { db } from '../lib/firebase';
import { callFn, CallError, errorMessage } from '../lib/callables';
import { generateInviteCodeLocal } from '../lib/inviteCode';
import { resolveOrgDocumentPath, type AiVerifyDetail, type Organization, type OrgStatus } from '../lib/orgTypes';
import { confirmDialog } from '../components/common/ConfirmDialog';

export type AppTab = 'pending' | 'approved' | 'rejected';

/** 상태별 목록 상한 — 폭주 시 전체 스캔 방지 */
const LIST_LIMIT = 500;

export type Flash = { tone: 'success' | 'warning' | 'error' | 'info'; text: string } | null;

interface AlimtalkRes {
    success: boolean;
    message?: string;
}

interface OcrRes {
    documentType: string;
    uniqueNumber: string | null;
    extractedName: string | null;
    address: string | null;
    nameMatch: boolean;
    aiVerified: boolean;
}

/**
 * 승인된 기관의 초대 코드 발급 — 서버(regenerateInviteCode: 서버 난수 + 전체 중복 검사)가 기본이다.
 * 그 콜러블은 uid당 시간당 5회 상한이 있어, 시스템 관리자가 한 시간에 여러 기관을 승인하면 걸린다.
 * 그때만 차량운행일지처럼 브라우저 난수로 만들고 중복을 확인한 뒤 직접 쓴다(Rules: superAdmin update 허용).
 */
async function issueInviteCode(orgId: string): Promise<string> {
    try {
        const r = await callFn<{ organizationId: string }, { inviteCode: string }>('regenerateInviteCode', { organizationId: orgId });
        return r.inviteCode;
    } catch (e) {
        if (!(e instanceof CallError) || e.code !== 'resource-exhausted') throw e;
    }
    for (let attempt = 0; attempt < 5; attempt++) {
        const candidate = generateInviteCodeLocal();
        const dup = await getDocs(query(collection(db, 'organizations'), where('inviteCode', '==', candidate), limit(1)));
        if (dup.empty) {
            await updateDoc(doc(db, 'organizations', orgId), { inviteCode: candidate });
            return candidate;
        }
    }
    throw new Error('초대 코드 생성에 실패했습니다.');
}

async function fetchByStatus(status: OrgStatus): Promise<Organization[]> {
    // firestore.indexes.json의 (status ASC, createdAt ASC) 복합 색인을 그대로 쓰고, 화면에서 최신순으로 뒤집는다
    const q = query(collection(db, 'organizations'), where('status', '==', status), orderBy('createdAt', 'asc'), limit(LIST_LIMIT));
    const snap = await getDocs(q);
    return snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<Organization, 'id'>) })).reverse();
}

export default function useOrgApplications() {
    const [lists, setLists] = useState<Record<AppTab, Organization[]>>({ pending: [], approved: [], rejected: [] });
    const [loading, setLoading] = useState(true);
    const [loadError, setLoadError] = useState('');
    const [busy, setBusy] = useState<Record<string, string | null>>({});
    const [flash, setFlash] = useState<Flash>(null);

    const load = useCallback(async () => {
        setLoading(true);
        setLoadError('');
        try {
            // 승인된 기관은 이 화면에 탭이 없다(기관 관리 화면에서 본다) — 최대 500건을 읽지 않는다(2026-11-15).
            // 이 화면에서 승인한 건만 approved 목록에 잠시 옮겨 둔다(moveApp)
            const [pending, rejected] = await Promise.all([fetchByStatus('pending'), fetchByStatus('rejected')]);
            setLists((prev) => ({ pending, approved: prev.approved, rejected }));
        } catch (e) {
            setLoadError(errorMessage(e));
        } finally {
            setLoading(false);
        }
    }, []);

    useEffect(() => {
        void load();
    }, [load]);

    const run = async (id: string, action: string, fn: () => Promise<void>) => {
        setBusy((b) => ({ ...b, [id]: action }));
        try {
            await fn();
        } finally {
            setBusy((b) => ({ ...b, [id]: null }));
        }
    };

    /** 한 기관을 목록 사이에서 옮기거나 갱신한다 */
    const moveApp = (app: Organization, to: AppTab | null) => {
        setLists((prev) => {
            const next: Record<AppTab, Organization[]> = {
                pending: prev.pending.filter((a) => a.id !== app.id),
                approved: prev.approved.filter((a) => a.id !== app.id),
                rejected: prev.rejected.filter((a) => a.id !== app.id),
            };
            if (to) next[to] = [app, ...next[to]];
            return next;
        });
    };
    const patchApp = (id: string, patch: Partial<Organization>) => {
        setLists((prev) => ({
            pending: prev.pending.map((a) => (a.id === id ? { ...a, ...patch } : a)),
            approved: prev.approved.map((a) => (a.id === id ? { ...a, ...patch } : a)),
            rejected: prev.rejected.map((a) => (a.id === id ? { ...a, ...patch } : a)),
        }));
    };

    /** 승인 메일·알림톡 발송 — 실패해도 승인은 유지되므로 경고 문구만 모은다 */
    const notifyApproval = async (app: Organization, inviteCode: string, channels: Array<'email' | 'alimtalk'>): Promise<string[]> => {
        const warnings: string[] = [];
        if (channels.includes('email')) {
            if (!app.applicantEmail) warnings.push('신청자 이메일이 없어 메일을 보내지 못했습니다.');
            else {
                try {
                    await callFn('sendApprovalEmail', {
                        // 서버는 orgId로 기관 문서를 읽어 보낸다(아래 값은 옛 서버 호환용)
                        orgId: app.id,
                        recipientEmail: app.applicantEmail,
                        orgName: app.name,
                        inviteCode,
                        applicantName: app.applicantName ?? '',
                    });
                } catch (e) {
                    warnings.push(`승인 메일 발송 실패: ${errorMessage(e)}`);
                }
            }
        }
        if (channels.includes('alimtalk')) {
            if (!app.applicantPhone) warnings.push('신청자 전화번호가 없어 알림톡을 보내지 못했습니다.');
            else {
                try {
                    const r = await callFn<{ orgId: string }, AlimtalkRes>('sendManualApprovalAlimtalk', { orgId: app.id });
                    if (!r.success) warnings.push(`알림톡 발송 실패: ${r.message ?? '원인 미상'}`);
                } catch (e) {
                    warnings.push(`알림톡 발송 실패: ${errorMessage(e)}`);
                }
            }
        }
        return warnings;
    };

    const notifyRejection = async (app: Organization, reason: string, channels: Array<'email' | 'alimtalk'>): Promise<string[]> => {
        const warnings: string[] = [];
        if (channels.includes('email')) {
            if (!app.applicantEmail) warnings.push('신청자 이메일이 없어 반려 메일을 보내지 못했습니다.');
            else {
                try {
                    await callFn('sendRejectionEmail', {
                        orgId: app.id,
                        recipientEmail: app.applicantEmail,
                        orgName: app.name,
                        applicantName: app.applicantName ?? '',
                        reason,
                    });
                } catch (e) {
                    warnings.push(`반려 메일 발송 실패: ${errorMessage(e)}`);
                }
            }
        }
        if (channels.includes('alimtalk')) {
            if (!app.applicantPhone) warnings.push('신청자 전화번호가 없어 반려 알림톡을 보내지 못했습니다.');
            else {
                try {
                    const r = await callFn<{ orgId: string; reason: string }, AlimtalkRes>('sendManualRejectionAlimtalk', { orgId: app.id, reason });
                    if (!r.success) warnings.push(`반려 알림톡 발송 실패: ${r.message ?? '원인 미상'}`);
                } catch (e) {
                    warnings.push(`반려 알림톡 발송 실패: ${errorMessage(e)}`);
                }
            }
        }
        return warnings;
    };

    const approve = (app: Organization) =>
        run(app.id, 'approve', async () => {
            try {
                await updateDoc(doc(db, 'organizations', app.id), { status: 'approved', approvedAt: serverTimestamp() });
            } catch (e) {
                setFlash({ tone: 'error', text: `승인 처리에 실패했습니다: ${errorMessage(e)}` });
                return;
            }
            let inviteCode: string;
            try {
                inviteCode = await issueInviteCode(app.id);
            } catch (e) {
                moveApp({ ...app, status: 'approved', approvedAt: new Date() }, 'approved');
                setFlash({
                    tone: 'warning',
                    text: `승인은 됐지만 초대 코드 발급에 실패했습니다(${errorMessage(e)}). '승인됨' 탭에서 초대 코드 재발급 후 안내를 다시 보내 주세요.`,
                });
                return;
            }
            const updated: Organization = { ...app, status: 'approved', approvedAt: new Date(), inviteCode };
            moveApp(updated, 'approved');
            const warnings = await notifyApproval(updated, inviteCode, ['email', 'alimtalk']);
            setFlash(
                warnings.length
                    ? { tone: 'warning', text: `${app.name} 승인 완료 (초대 코드 ${inviteCode}). ${warnings.join(' ')}` }
                    : { tone: 'success', text: `${app.name} 승인 완료 — 초대 코드 ${inviteCode}를 메일·알림톡으로 보냈습니다.` },
            );
        });

    const reject = (app: Organization, reason: string) =>
        run(app.id, 'reject', async () => {
            const r = reason.trim();
            if (!r) return;
            try {
                await updateDoc(doc(db, 'organizations', app.id), { status: 'rejected', rejectedAt: serverTimestamp(), rejectReason: r });
            } catch (e) {
                setFlash({ tone: 'error', text: `반려 처리에 실패했습니다: ${errorMessage(e)}` });
                return;
            }
            moveApp({ ...app, status: 'rejected', rejectedAt: new Date(), rejectReason: r }, 'rejected');
            const warnings = await notifyRejection(app, r, ['email', 'alimtalk']);
            setFlash(
                warnings.length
                    ? { tone: 'warning', text: `${app.name} 반려 완료. ${warnings.join(' ')}` }
                    : { tone: 'success', text: `${app.name} 반려 완료 — 사유를 메일·알림톡으로 보냈습니다.` },
            );
        });

    const moveToPending = async (app: Organization) => {
        if (!await confirmDialog({ title: `${app.name} 기관의 신청을 대기 중으로 되돌릴까요?`, confirmLabel: '되돌리기' })) return;
        await run(app.id, 'moveToPending', async () => {
            try {
                await updateDoc(doc(db, 'organizations', app.id), { status: 'pending', rejectedAt: null });
                moveApp({ ...app, status: 'pending', rejectedAt: null }, 'pending');
                setFlash({ tone: 'success', text: `${app.name} 기관을 대기 중으로 옮겼습니다.` });
            } catch (e) {
                setFlash({ tone: 'error', text: `대기 중으로 옮기지 못했습니다: ${errorMessage(e)}` });
            }
        });
    };

    const remove = async (app: Organization) => {
        if (!await confirmDialog({ title: `${app.name} 기관의 신청 기록을 완전히 삭제할까요?`, body: '되돌릴 수 없습니다.', confirmLabel: '삭제', danger: true })) return;
        await run(app.id, 'delete', async () => {
            try {
                await deleteDoc(doc(db, 'organizations', app.id));
                moveApp(app, null);
                setFlash({ tone: 'success', text: `${app.name} 신청 기록을 삭제했습니다.` });
            } catch (e) {
                setFlash({ tone: 'error', text: `삭제하지 못했습니다: ${errorMessage(e)}` });
            }
        });
    };

    const aiReanalyze = (app: Organization) =>
        run(app.id, 'ai', async () => {
            const storagePath = resolveOrgDocumentPath(app);
            if (!storagePath) {
                setFlash({ tone: 'warning', text: '증빙서류가 없어 AI 분석을 할 수 없습니다.' });
                return;
            }
            try {
                const r = await callFn<{ storagePath: string; orgName: string }, OcrRes>('ocrDocument', { storagePath, orgName: app.name });
                // Firestore는 undefined를 거부하므로 null로 맞춘다
                const detail: AiVerifyDetail = {
                    documentType: r.documentType ?? null,
                    uniqueNumber: r.uniqueNumber ?? null,
                    extractedName: r.extractedName ?? null,
                    nameMatch: r.nameMatch ?? false,
                    address: r.address ?? null,
                };
                const patch = {
                    aiVerified: !!r.aiVerified,
                    aiVerifyDetail: detail,
                    uniqueNumber: r.uniqueNumber ?? '',
                    address: r.address ?? '',
                };
                await updateDoc(doc(db, 'organizations', app.id), patch);
                patchApp(app.id, patch);
            } catch (e) {
                setFlash({ tone: 'error', text: `AI 문서 분석에 실패했습니다: ${errorMessage(e)}` });
            }
        });

    const resendApproval = (app: Organization, channel: 'email' | 'alimtalk') =>
        run(app.id, `resend-${channel}`, async () => {
            if (!app.inviteCode) {
                setFlash({ tone: 'warning', text: '초대 코드가 없습니다. 먼저 초대 코드를 재발급해 주세요.' });
                return;
            }
            const warnings = await notifyApproval(app, app.inviteCode, [channel]);
            setFlash(
                warnings.length
                    ? { tone: 'warning', text: warnings.join(' ') }
                    : { tone: 'success', text: `${app.name}에 승인 안내 ${channel === 'email' ? '메일' : '알림톡'}을 다시 보냈습니다.` },
            );
        });

    const resendRejection = (app: Organization, channel: 'email' | 'alimtalk') =>
        run(app.id, `resend-${channel}`, async () => {
            const reason = app.rejectReason || app.aiVerifyDetail?.reason || '';
            const warnings = await notifyRejection(app, reason, [channel]);
            setFlash(
                warnings.length
                    ? { tone: 'warning', text: warnings.join(' ') }
                    : { tone: 'success', text: `${app.name}에 반려 안내 ${channel === 'email' ? '메일' : '알림톡'}을 다시 보냈습니다.` },
            );
        });

    const regenerateCode = async (app: Organization) => {
        if (app.inviteCode && !(await confirmDialog({ title: `${app.name}의 초대 코드를 재발급할까요?`, body: `기존 코드(${app.inviteCode})는 더 이상 쓸 수 없습니다.`, confirmLabel: '재발급' }))) {
            return;
        }
        await run(app.id, 'regen', async () => {
            try {
                const { inviteCode } = await callFn<{ organizationId: string }, { inviteCode: string }>('regenerateInviteCode', {
                    organizationId: app.id,
                });
                patchApp(app.id, { inviteCode });
                setFlash({ tone: 'success', text: `새 초대 코드 ${inviteCode}를 발급했습니다. 필요하면 안내를 다시 보내 주세요.` });
            } catch (e) {
                setFlash({ tone: 'error', text: `초대 코드를 재발급하지 못했습니다: ${errorMessage(e)}` });
            }
        });
    };

    return {
        lists,
        loading,
        loadError,
        busy,
        flash,
        setFlash,
        reload: load,
        approve,
        reject,
        moveToPending,
        remove,
        aiReanalyze,
        resendApproval,
        resendRejection,
        regenerateCode,
    };
}
