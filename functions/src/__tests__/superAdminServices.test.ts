/**
 * 시스템관리자 운영 화면의 판단 로직 (차량운행일지 superAdmin 메뉴에서 이식)
 * — 대시보드 집계, 스케줄러 heartbeat 판정, 전체 공지 입력·대상, 의견 답변 메일
 */
import { computeDashboardStats, kstDay, shiftMonth, TREND_DAYS, GROWTH_MONTHS } from '../services/superAdmin/dashboardStats';
import { evaluateScheduler, lastScheduledTick, summarize, SCHEDULER_GRACE_MS, type SchedulerConfig } from '../services/superAdmin/health';
import { countRecipients, parseBroadcastInput, BROADCAST_MESSAGE_MAX } from '../services/superAdmin/broadcast';
import { buildFeedbackReplyMail } from '../services/superAdmin/feedbackReplyMail';

const kst = (iso: string) => new Date(`${iso}+09:00`).getTime();

describe('computeDashboardStats', () => {
    const now = kst('2026-11-14T12:00:00');
    const stats = computeDashboardStats({
        now,
        orgs: [
            { id: 'a', name: '가나복지관', status: 'approved', createdAt: kst('2026-11-01T10:00:00'), approvedAt: kst('2026-11-02T10:00:00') },
            { id: 'b', name: '다라센터', status: 'approved', createdAt: kst('2026-10-01T10:00:00'), approvedAt: kst('2026-10-03T10:00:00') },
            { id: 'c', name: '마바', status: 'pending', createdAt: kst('2026-11-13T10:00:00'), approvedAt: null },
            { id: 'd', name: '사아', status: 'deleted', createdAt: kst('2026-09-01T10:00:00'), approvedAt: kst('2026-09-02T10:00:00') },
        ],
        users: [
            { organizationId: 'a', role: 'admin', status: 'active', createdAt: kst('2026-11-03T09:00:00') },
            { organizationId: 'a', role: 'employee', status: 'active', createdAt: kst('2026-11-04T09:00:00') },
            { organizationId: 'a', role: 'employee', status: 'disabled', createdAt: kst('2026-11-04T09:00:00') },
            { organizationId: null, role: 'superAdmin', status: 'active', createdAt: null },
        ],
        regulations: [
            { orgId: 'a', status: 'active', createdAt: null },
            { orgId: 'a', status: 'archived', createdAt: null },
            { orgId: 'b', status: 'active', createdAt: null },
        ],
        commits: [
            { orgId: 'a', status: 'COMMITTED', mode: 'BASELINE', createdAt: kst('2026-11-05T09:00:00') },
            { orgId: 'a', status: 'COMMITTED', mode: 'AMENDMENT', createdAt: kst('2026-11-10T09:00:00') },
            { orgId: 'a', status: 'FAILED', mode: 'AMENDMENT', createdAt: kst('2026-11-11T09:00:00') },
            { orgId: 'b', status: 'PREPARING', mode: 'AMENDMENT', createdAt: kst('2026-11-12T09:00:00') },
        ],
    });

    it('기관 상태와 활성(소속 1명 이상) 여부를 센다', () => {
        expect(stats.overview.orgs).toEqual({ pending: 1, approved: 2, rejected: 0, deleted: 1, active: 1, inactive: 1 });
    });

    it('확정(COMMITTED)된 개정만 센다', () => {
        expect(stats.overview.commits).toEqual({ total: 2, amendments: 1, baselines: 1, last30d: 2 });
        expect(stats.overview.regulations).toEqual({ active: 2, archived: 1, abolished: 0 });
    });

    it('비활성 사용자는 소속 인원에서 빼고, 역할별 수는 승인 기관 기준이다', () => {
        expect(stats.overview.users).toMatchObject({ total: 4, admins: 1, employees: 2, superAdmins: 1, disabled: 1 });
        const a = stats.orgTable.find((o) => o.id === 'a')!;
        expect(a).toMatchObject({ members: 2, regulations: 1, commits: 2, lastCommitAt: kst('2026-11-10T09:00:00') });
    });

    it('활용 흐름은 승인 기관이 어디까지 왔는지 보여 준다', () => {
        expect(stats.funnel.map((f) => f.count)).toEqual([3, 2, 1, 2, 1]);
    });

    it('일별 추이는 한국 날짜 기준 30일, 월별 추이는 12개월이다', () => {
        expect(stats.trend).toHaveLength(TREND_DAYS);
        expect(stats.trend[TREND_DAYS - 1].date).toBe('2026-11-14');
        expect(stats.trend.find((t) => t.date === '2026-11-13')?.applications).toBe(1);
        expect(stats.growth).toHaveLength(GROWTH_MONTHS);
        expect(stats.growth[GROWTH_MONTHS - 1]).toMatchObject({ month: '2026-11', approvals: 1, commits: 2 });
        expect(stats.monthly.lastMonth.approvals).toBe(1);
    });

    it('최근에 개정을 확정한 기관이 표 맨 위에 온다', () => {
        expect(stats.orgTable.map((o) => o.id)).toEqual(['a', 'b']);
    });

    it('날짜 키는 한국 시각으로 자른다 (UTC 15시 = 한국 다음날 0시)', () => {
        expect(kstDay(Date.UTC(2026, 10, 13, 15, 0))).toBe('2026-11-14');
        expect(shiftMonth('2026-01', 1)).toBe('2025-12');
    });
});

describe('스케줄러 heartbeat 판정', () => {
    const weekdays2pm: SchedulerConfig = { name: 'x', displayName: 'x', description: '', hour: 14, minute: 0, weekdays: [1, 2, 3, 4, 5] };

    it('주말에는 직전 금요일 회차를 기준으로 본다', () => {
        // 2026-11-15는 일요일
        expect(lastScheduledTick(kst('2026-11-15T10:00:00'), weekdays2pm)).toBe(kst('2026-11-13T14:00:00'));
    });

    it('직전 회차 이후 기록이 있으면 정상, 없으면 오류', () => {
        const now = kst('2026-11-16T15:00:00'); // 월요일 15시
        expect(evaluateScheduler(kst('2026-11-16T14:00:05'), now, weekdays2pm)).toBe('ok');
        expect(evaluateScheduler(kst('2026-11-13T14:00:05'), now, weekdays2pm)).toBe('error');
    });

    it('정각 직후 유예 시간 안이면 아직 실행 중일 수 있어 정상으로 본다', () => {
        const now = kst('2026-11-16T14:00:00') + SCHEDULER_GRACE_MS - 1;
        expect(evaluateScheduler(kst('2026-11-13T14:00:05'), now, weekdays2pm)).toBe('ok');
    });

    it('한 번도 돈 기록이 없으면 장애 대신 주의로 둔다', () => {
        expect(evaluateScheduler(null, kst('2026-11-16T18:00:00'), weekdays2pm)).toBe('degraded');
    });

    it('요약은 가장 나쁜 상태를 따르고, 미설정은 문제로 치지 않는다', () => {
        expect(summarize([{ status: 'ok' }, { status: 'unconfigured' }])).toBe('ok');
        expect(summarize([{ status: 'ok' }, { status: 'degraded' }])).toBe('degraded');
        expect(summarize([{ status: 'degraded' }, { status: 'error' }])).toBe('error');
    });
});

describe('전체 공지', () => {
    const base = { title: ' 약관 개정 안내 ', message: '본문', noticeId: 'abcdef0123456789' };

    it('앞뒤 공백을 다듬고 dryRun은 true일 때만 켠다', () => {
        expect(parseBroadcastInput({ ...base, dryRun: 'yes' })).toEqual({ ok: true, value: { title: '약관 개정 안내', message: '본문', noticeId: base.noticeId, dryRun: false } });
    });

    it('빈 제목·긴 본문·잘못된 공지 ID를 거부한다', () => {
        expect(parseBroadcastInput({ ...base, title: '  ' }).ok).toBe(false);
        expect(parseBroadcastInput({ ...base, message: 'a'.repeat(BROADCAST_MESSAGE_MAX + 1) }).ok).toBe(false);
        expect(parseBroadcastInput({ ...base, noticeId: '../x' }).ok).toBe(false);
        expect(parseBroadcastInput(null).ok).toBe(false);
    });

    it('승인 기관의 활성 사용자만 받는 사람으로 센다', () => {
        const users = [
            { organizationId: 'a', status: 'active' },
            { organizationId: 'a', status: 'disabled' },
            { organizationId: 'p' },
            { organizationId: null },
            {},
        ];
        expect(countRecipients(users, new Set(['a']))).toBe(1);
    });
});

describe('의견 답변 메일', () => {
    it('본문·인용을 HTML 이스케이프하고 서비스명을 제목에 넣는다', () => {
        const mail = buildFeedbackReplyMail({ to: 'u@x.kr', userName: '홍길동', original: '<script>', reply: '답변 & 감사', from: 'f' });
        expect(mail.subject).toBe('[운영규정 관리] 보내 주신 의견에 답변드립니다');
        expect(mail.html).toContain('&lt;script&gt;');
        expect(mail.html).toContain('답변 &amp; 감사');
        expect(mail.text).toContain('홍길동님');
    });

    it('이름이 없으면 "사용자"로 부르고, 긴 원문은 줄여 인용한다', () => {
        const mail = buildFeedbackReplyMail({ to: 'u@x.kr', userName: ' ', original: 'a'.repeat(1500), reply: 'r', from: 'f' });
        expect(mail.text).toContain('사용자님');
        expect(mail.text).toContain('a'.repeat(1000) + '…');
    });

    // 2026-12-10 — 답변·인용을 마크다운으로 그린다(운영자 화면과 같은 해석기)
    it('답변의 서식을 HTML로 그리고, 섞인 HTML은 글자로만 넣는다', () => {
        const reply = ['**고쳤습니다**', '- 첫째', '3. 셋째', '[안내](https://a.kr) <img src=x onerror=alert(1)>'].join('\n');
        const mail = buildFeedbackReplyMail({ to: 'u@x.kr', userName: '홍길동', original: '*급해요* <script>x</script>', reply, from: 'f' });
        expect(mail.html).toContain('<strong>고쳤습니다</strong>');
        expect(mail.html).toMatch(/<ul[^>]*><li[^>]*>첫째<\/li><\/ul>/);
        expect(mail.html).toContain('<ol start="3"');
        expect(mail.html).toContain('href="https://a.kr"');
        expect(mail.html).toContain('rel="noopener noreferrer"');
        expect(mail.html).toContain('&lt;img src=x onerror=alert(1)&gt;');
        expect(mail.html).not.toMatch(/<img|<script/);
        expect(mail.html).toContain('<em>급해요</em>');
        // 평문 부분은 원문 그대로 — 링크 주소를 잃지 않는다
        expect(mail.text).toContain('[안내](https://a.kr)');
    });

    it('javascript: 링크는 링크로 만들지 않는다', () => {
        const mail = buildFeedbackReplyMail({ to: 'u@x.kr', userName: '홍', original: 'q', reply: '[누르기](javascript:alert(1))', from: 'f' });
        expect(mail.html).not.toContain('href="javascript');
        expect(mail.html).toContain('[누르기](javascript:alert(1))');
    });
});

import { canViewSync } from '../regulation/access';

describe('규정 공개 범위 (canViewSync)', () => {
    const actor = (uid: string, role = 'employee', orgId = 'o1') => ({ uid, name: '', email: '', orgId, role });
    const restricted = { visibility: 'restricted' as const, viewerUids: ['v1'], editorUids: ['e1'] };

    it('다른 기관은 볼 수 없다', () => {
        expect(canViewSync(actor('u1', 'admin', 'o2'), 'o1', { editorUids: [] })).toBe(false);
    });
    it('전체 공개(기본)면 같은 기관 누구나', () => {
        expect(canViewSync(actor('u1'), 'o1', { editorUids: [] })).toBe(true);
    });
    it('지정한 직원만이면 기관관리자·편집자·지정 열람자만', () => {
        expect(canViewSync(actor('a', 'admin'), 'o1', restricted)).toBe(true);
        expect(canViewSync(actor('e1'), 'o1', restricted)).toBe(true);
        expect(canViewSync(actor('v1'), 'o1', restricted)).toBe(true);
        expect(canViewSync(actor('u1'), 'o1', restricted)).toBe(false);
    });
});

// 2026-11-15 폐지된 규정(오늘 기준)은 등록 규정 수에서 빼고 abolished로 센다
describe('computeDashboardStats — 폐지된 규정', () => {
    it('폐지일이 지난 규정만 빼고, 폐지 예정은 그대로 센다', () => {
        const now = kst('2026-11-15T12:00:00');
        const stats = computeDashboardStats({
            now,
            orgs: [{ id: 'a', name: '가나복지관', status: 'approved', createdAt: null, approvedAt: null }],
            users: [],
            regulations: [
                { orgId: 'a', status: 'active', createdAt: null },
                { orgId: 'a', status: 'active', createdAt: null, abolishedOn: '2026-11-15' },
                { orgId: 'a', status: 'active', createdAt: null, abolishedOn: '2027-01-01' },
                { orgId: 'a', status: 'archived', createdAt: null },
            ],
            commits: [],
        });
        expect(stats.overview.regulations).toEqual({ active: 2, archived: 1, abolished: 1 });
    });
});
