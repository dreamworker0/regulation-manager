/**
 * 접속기록 (auditLogs) — 읽기·표시용 (차량운행일지 접속기록 점검 화면을 규정 업무에 맞게 이식)
 *
 * 쓰기는 서버만 한다(firestore.rules auditLogs write: false).
 * - 로그인: recordSession 콜러블 (IP·브라우저/OS)
 * - 규정 권한: setRegulationEditors·setRegulationViewers (편집자 지정·공개 범위 변경)
 * - 서류 열람: getOrgDocumentUrl (시스템관리자가 신청 서류를 연 기록)
 * 보관은 1년(expiresAt + Firestore TTL).
 *
 * 기관관리자는 자기 기관 기록만(규칙이 organizationId로 거른다), 시스템관리자는 전체를 본다.
 */
import { collection, doc, getDoc, getDocs, limit, orderBy, query, startAfter, Timestamp, where, type QueryDocumentSnapshot } from 'firebase/firestore';
import { db } from './firebase';

export const SYSTEM_ORG_ID = '__system__';
export const ACCESS_LOG_PAGE = 200;

export type AccessLogKind = 'all' | 'login' | 'change' | 'read';

export interface AccessLog {
    id: string;
    organizationId: string;
    action: string;
    actorUid: string;
    at: Date | null;
    ip?: string | null;
    userAgent?: string;
    regId?: string;
    regTitle?: string | null;
    visibility?: string;
    editorUids?: string[];
    viewerUids?: string[];
    targetType?: string;
    targetName?: string;
    recordCount?: number;
}

function toLog(d: QueryDocumentSnapshot): AccessLog {
    const x = d.data();
    const at = (x.at ?? x.createdAt) as Timestamp | undefined;
    return {
        id: d.id,
        organizationId: String(x.organizationId ?? ''),
        action: String(x.action ?? ''),
        actorUid: String(x.actorUid ?? ''),
        at: at?.toDate?.() ?? null,
        ip: x.ip,
        userAgent: x.userAgent,
        regId: x.regId,
        regTitle: x.regTitle,
        visibility: x.visibility,
        editorUids: Array.isArray(x.editorUids) ? x.editorUids : undefined,
        viewerUids: Array.isArray(x.viewerUids) ? x.viewerUids : undefined,
        targetType: x.targetType,
        targetName: x.targetName,
        recordCount: typeof x.recordCount === 'number' ? x.recordCount : undefined,
    };
}

/**
 * 최근 기록을 새것부터 한 쪽(200건)씩 읽는다. orgId가 null이면 전체 기관(시스템관리자).
 * cursor를 넘기면 그다음 쪽을 읽는다.
 */
export async function loadAccessLogs(orgId: string | null, days: number, cursor?: QueryDocumentSnapshot | null) {
    const since = Timestamp.fromMillis(Date.now() - days * 24 * 60 * 60 * 1000);
    const parts = [
        ...(orgId ? [where('organizationId', '==', orgId)] : []),
        where('at', '>=', since),
        orderBy('at', 'desc'),
        ...(cursor ? [startAfter(cursor)] : []),
        limit(ACCESS_LOG_PAGE),
    ];
    const snap = await getDocs(query(collection(db, 'auditLogs'), ...parts));
    return {
        logs: snap.docs.map(toLog),
        cursor: snap.docs.length === ACCESS_LOG_PAGE ? snap.docs[snap.docs.length - 1]! : null,
    };
}

export function kindOf(log: Pick<AccessLog, 'action'>): Exclude<AccessLogKind, 'all'> {
    if (log.action === 'login') return 'login';
    if (log.action === 'read' || log.action === 'export') return 'read';
    return 'change';
}

/** 기록 종류 이름 */
export function actionLabel(log: Pick<AccessLog, 'action' | 'targetType'>): string {
    switch (log.action) {
        case 'login':
            return '로그인';
        case 'regulation.setEditors':
            return '편집자 지정';
        case 'regulation.setViewers':
            return '공개 범위 변경';
        case 'read':
            return log.targetType === 'orgDocument' ? '신청 서류 열람' : '열람';
        case 'export':
            return '내보내기';
        case 'purge':
            return '기관 데이터 파기';
        default:
            return log.action || '기타';
    }
}

/** 기록 내용 한 줄 — 기록에 남은 것만 쓴다 (바뀐 값·내려받은 내용은 애초에 남기지 않는다) */
export function detailOf(log: AccessLog, nameOf: (uid: string) => string): string {
    if (log.action === 'login') {
        return [log.ip ? `IP ${log.ip}` : 'IP 알 수 없음', log.userAgent && log.userAgent !== 'unknown' ? log.userAgent : null].filter(Boolean).join(' · ');
    }
    const reg = log.regTitle ? `「${log.regTitle}」` : log.regId ? '규정' : '';
    if (log.action === 'regulation.setEditors') {
        const n = log.editorUids?.length ?? 0;
        return `${reg} 편집자 ${n}명${n ? `: ${log.editorUids!.slice(0, 5).map(nameOf).join(', ')}${n > 5 ? ` 외 ${n - 5}명` : ''}` : ' (모두 해제)'}`;
    }
    if (log.action === 'regulation.setViewers') {
        if (log.visibility === 'all') return `${reg} 전체 직원 공개`;
        const n = log.viewerUids?.length ?? 0;
        return `${reg} 지정한 직원만 ${n}명`;
    }
    if (log.action === 'purge') return `${log.targetName ? `「${log.targetName}」 ` : ''}삭제 후 30일이 지나 자동 파기 (${(log.recordCount ?? 0).toLocaleString()}건)`;
    if (typeof log.recordCount === 'number') return `${log.recordCount.toLocaleString()}건`;
    return '';
}

const KST = new Intl.DateTimeFormat('ko-KR', {
    timeZone: 'Asia/Seoul',
    year: 'numeric',
    month: 'numeric',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
});
export const formatLogTime = (d: Date | null) => (d ? KST.format(d) : '시각 기록 중');

export interface Person {
    name: string;
    email: string;
}

/** 기관 구성원 이름표 (기관관리자 화면) */
export async function loadOrgPeople(orgId: string): Promise<Map<string, Person>> {
    const s = await getDocs(query(collection(db, 'users'), where('organizationId', '==', orgId)));
    return new Map(s.docs.map((d) => [d.id, { name: String(d.get('name') ?? ''), email: String(d.get('email') ?? '') }]));
}

/** 기록에 나온 계정·기관만 골라 이름을 읽는다 (시스템관리자 화면 — 전체 사용자를 읽지 않으려고) */
export async function loadNames(uids: string[], orgIds: string[], known: { people: Map<string, Person>; orgs: Map<string, string> }) {
    const people = new Map(known.people);
    const orgs = new Map(known.orgs);
    await Promise.all([
        ...uids
            .filter((u) => u && !people.has(u))
            .map(async (u) => {
                const s = await getDoc(doc(db, 'users', u)).catch(() => null);
                people.set(u, { name: String(s?.get('name') ?? ''), email: String(s?.get('email') ?? '') });
            }),
        ...orgIds
            .filter((o) => o && o !== SYSTEM_ORG_ID && !orgs.has(o))
            .map(async (o) => {
                const s = await getDoc(doc(db, 'organizations', o)).catch(() => null);
                orgs.set(o, String(s?.get('name') ?? '') || '(지워진 기관)');
            }),
    ]);
    return { people, orgs };
}
