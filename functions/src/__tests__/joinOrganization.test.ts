/**
 * joinOrganization.test — 이용약관 동의 검증·기록
 *
 * joinOrganization.emulator.test.ts는 핸들러 로직을 복제해 검증하므로 실제 배포되는
 * 코드를 보장하지 못한다. 이 파일은 onCall 핸들러를 그대로 캡처해 실제 코드를 검증한다.
 */

// ── onCall / HttpsError 캡처를 위한 Mock ──
let capturedHandler: any;

class MockHttpsError extends Error {
    code: string;
    constructor(code: string, message: string) {
        super(message);
        this.code = code;
    }
}

jest.mock('firebase-functions/v2/https', () => ({
    onCall: (_options: any, handler: any) => {
        capturedHandler = handler;
    },
    HttpsError: MockHttpsError,
}));

// ── Firestore Mock ──
// 핸들러가 타는 체인만 최소로 재현한다.
const mockUserSet = jest.fn().mockResolvedValue(undefined);
const mockPreRegDelete = jest.fn().mockResolvedValue(undefined);
let mockOrgDocs: any[] = [];
let mockExistingUser: any = { exists: false, data: () => undefined };
let mockMemberDocs: any[] = [];
let mockPreRegDocs: any[] = [];

/**
 * 읽기 호출 기록 — 어떤 컬렉션을 어떤 조건으로 읽었는지 남긴다.
 * where()/limit()를 버리는 스텁은 `.where("status","==","approved")`를 삭제해도
 * 통과시켜(미승인 기관 초대 코드로 가입 가능해지는 회귀) 무의미하므로 조건을 기록한다.
 */
type QueryRead = { label: string; wheres: unknown[][] };
const mockReads: QueryRead[] = [];
/** 테스트마다 읽기 기록을 비운다 (배열 참조는 mock 팩토리가 잡고 있으므로 재할당하지 않는다) */
const resetMockReads = () => { mockReads.length = 0; };

const makeQuery = (label: string, getDocs: () => any[], wheres: unknown[][] = []): any => ({
    where: (...args: unknown[]) => makeQuery(label, getDocs, [...wheres, args]),
    limit: () => makeQuery(label, getDocs, wheres),
    get: async () => {
        mockReads.push({ label, wheres });
        const docs = getDocs();
        return { empty: docs.length === 0, docs };
    },
});

/**
 * 트랜잭션 — 사용자 문서 읽기·관리자 조회·잠금 문서 읽기 후 사용자 문서·잠금 문서를 쓴다.
 * 관리자 조회는 role == admin 조건으로 기존 멤버 목록을 거른 결과를 돌려준다.
 */
const mockLockSet = jest.fn();
const mockRunTransaction = jest.fn(async (fn: (tx: unknown) => unknown) => fn({
    get: async (target: any) => {
        if (target?.__kind === 'adminQuery') {
            const docs = mockMemberDocs.filter((d) => d.data().role === 'admin');
            return { empty: docs.length === 0, docs };
        }
        if (target?.__kind === 'lock') return { exists: false };
        return mockExistingUser;
    },
    set: (ref: any, data: unknown, opts?: unknown) => (ref?.__kind === 'lock' ? mockLockSet(data) : mockUserSet(data, opts)),
}));

jest.mock('firebase-admin/firestore', () => ({
    getFirestore: () => ({
        runTransaction: mockRunTransaction,
        collection: (name: string) => {
            if (name === 'organizations') {
                return {
                    ...makeQuery('organizations', () => mockOrgDocs),
                    doc: () => ({
                        collection: (sub: string) => ({
                            ...makeQuery('preRegistered', () => mockPreRegDocs),
                            doc: () => (sub === '_internal' ? { __kind: 'lock' } : { delete: mockPreRegDelete }),
                        }),
                    }),
                };
            }
            // users
            const usersQuery = makeQuery('users', () => mockMemberDocs);
            return {
                ...usersQuery,
                // role == admin 조회는 트랜잭션이 읽는다 — 표시만 붙여 둔다
                where: (...args: unknown[]) => {
                    const q = usersQuery.where(...args);
                    return { ...q, where: (...a2: unknown[]) => (a2[0] === 'role' ? { limit: () => ({ __kind: 'adminQuery' }) } : q.where(...a2)) };
                },
                doc: () => ({
                    get: async () => {
                        mockReads.push({ label: 'users/doc', wheres: [] });
                        return mockExistingUser;
                    },
                    set: mockUserSet,
                }),
            };
        },
    }),
    FieldValue: {
        serverTimestamp: jest.fn(() => 'mock-timestamp'),
    },
}));

const mockSetCustomUserClaims = jest.fn().mockResolvedValue(undefined);
jest.mock('firebase-admin/auth', () => ({
    getAuth: () => ({ setCustomUserClaims: mockSetCustomUserClaims }),
}));

// rate limit은 이 테스트의 관심사가 아니므로 항상 통과
jest.mock('../utils/rateLimit', () => ({
    checkRateLimitByUid: jest.fn().mockResolvedValue(undefined),
}));

// 모듈 로드 (capturedHandler 설정)
// 동의 버전은 화면·서버 공용 기준(shared/legal/versions.ts)의 현재 값만 받는다(2026-11-15)
const { PRIVACY_VERSION, TERMS_VERSION } = require('../../../shared/legal/versions');
require('../handlers/callable/joinOrganization');

describe('joinOrganization — 이용약관 동의', () => {
    const makeRequest = (data: Record<string, unknown> = {}) => ({
        auth: {
            uid: 'user-001',
            token: {
                email: 'employee@example.com',
                name: '홍길동',
                firebase: { sign_in_provider: 'google.com' },
            },
        },
        data: { code: 'ABC123', agreedTerms: true, termsVersion: TERMS_VERSION, ...data },
    });

    beforeEach(() => {
        jest.clearAllMocks();
        resetMockReads();
        // 승인된 기관 1건, 기존 admin 1명(→ 신규 가입자는 employee)
        mockOrgDocs = [{ id: 'org-1', data: () => ({ name: '테스트복지관' }) }];
        mockExistingUser = { exists: false, data: () => undefined };
        mockMemberDocs = [{ data: () => ({ email: 'admin@example.com', role: 'admin' }) }];
        mockPreRegDocs = [];
    });

    it('시스템관리자 계정은 합류할 수 없다 — 권한이 덮어써지지 않게', async () => {
        mockExistingUser = { exists: true, data: () => ({ role: 'superAdmin', email: 'op@example.com' }) };
        await expect(capturedHandler(makeRequest())).rejects.toThrow('시스템관리자 계정은 기관에 합류할 수 없습니다');
        expect(mockUserSet).not.toHaveBeenCalled();
        expect(mockSetCustomUserClaims).not.toHaveBeenCalled();
    });

    it('동의 사실·버전·서버 시각을 사용자 문서에 저장한다', async () => {
        await capturedHandler(makeRequest());

        expect(mockUserSet).toHaveBeenCalledTimes(1);
        const savedDoc = mockUserSet.mock.calls[0][0];
        expect(savedDoc.consent).toEqual({
            terms: true,
            termsVersion: TERMS_VERSION,
            agreedAt: 'mock-timestamp',
        });
    });

    it('개인정보 처리방침 동의는 받지도, 기록하지도 않는다', async () => {
        await capturedHandler(makeRequest());
        const savedDoc = mockUserSet.mock.calls[0][0];
        // 직원 개인정보의 처리 근거는 동의가 아니라 기관의 업무 수행이다.
        // privacy 항목이 생기면 동의 철회 시 서비스를 쓸 수 없는 모순이 발생한다.
        expect(savedDoc.consent).not.toHaveProperty('privacy');
        expect(savedDoc.consent).not.toHaveProperty('privacyVersion');
    });

    it.each([
        ['agreedTerms 누락', { agreedTerms: undefined }],
        ['agreedTerms=false', { agreedTerms: false }],
        ['boolean이 아닌 truthy 값', { agreedTerms: 'yes' }],
    ])('%s → invalid-argument 거부, 사용자 문서 미생성', async (_label, overrides) => {
        await expect(
            capturedHandler(makeRequest(overrides))
        ).rejects.toMatchObject({ code: 'invalid-argument' });
        expect(mockUserSet).not.toHaveBeenCalled();
        expect(mockSetCustomUserClaims).not.toHaveBeenCalled();
    });

    it.each([
        ['termsVersion 누락', { termsVersion: undefined }],
        ['빈 문자열', { termsVersion: '' }],
        ['타입 불일치', { termsVersion: 20260805 }],
        ['형식 불일치(자유 문자열)', { termsVersion: 'latest' }],
        ['형식 불일치(구분자 없음)', { termsVersion: '20260805' }],
        ['현재 시행 버전이 아닌 날짜(옛 화면·임의 버전)', { termsVersion: '2026-08-05' }],
    ])('termsVersion %s → invalid-argument 거부', async (_label, overrides) => {
        await expect(
            capturedHandler(makeRequest(overrides))
        ).rejects.toMatchObject({ code: 'invalid-argument' });
        expect(mockUserSet).not.toHaveBeenCalled();
    });

    it('동의 검증은 기관 조회보다 앞선다 — 동의 없는 요청은 Firestore를 읽지 않는다', async () => {
        // 초대 코드가 유효해도 동의가 없으면 Firestore 읽기 이전에 거부되어야 한다.
        // 읽기 기록이 비어 있어야만 "조회보다 앞선다"가 검증된다 —
        // set/delete 미호출만 단정하면 검증을 조회 뒤로 옮겨도 통과한다.
        await expect(
            capturedHandler(makeRequest({ agreedTerms: false }))
        ).rejects.toMatchObject({ code: 'invalid-argument' });
        expect(mockReads).toEqual([]);
        expect(mockUserSet).not.toHaveBeenCalled();
        expect(mockPreRegDelete).not.toHaveBeenCalled();
    });

    it('초대 코드 검증은 동의 검증보다 앞선다 — 코드가 틀리면 코드 오류로 거부', async () => {
        // 두 검증 모두 invalid-argument를 던지므로 코드만으로는 순서를 구분할 수 없다.
        // 메시지를 단정해야 순서가 뒤바뀌는 회귀를 잡는다.
        await expect(
            capturedHandler(makeRequest({ code: 'ABC', agreedTerms: false }))
        ).rejects.toThrow('6자리 초대 코드를 입력해주세요.');
        expect(mockUserSet).not.toHaveBeenCalled();
    });

    it('동의가 있으면 기존 가입 로직(역할 판정·Claims 설정)은 그대로 동작한다', async () => {
        const result = await capturedHandler(makeRequest());

        expect(result).toMatchObject({ success: true, orgId: 'org-1', orgName: '테스트복지관', role: 'employee' });
        expect(mockSetCustomUserClaims).toHaveBeenCalledWith('user-001', { role: 'employee', orgId: 'org-1' });
    });

    it('관리자가 없는 기관의 첫 합류자는 관리자가 되고, 잠금 문서를 함께 써서 동시 합류를 한 줄로 세운다', async () => {
        mockMemberDocs = [];
        const result = await capturedHandler(makeRequest());
        expect(result).toMatchObject({ role: 'admin' });
        expect(mockRunTransaction).toHaveBeenCalledTimes(1);
        expect(mockLockSet).toHaveBeenCalledTimes(1);
        expect(mockSetCustomUserClaims).toHaveBeenCalledWith('user-001', { role: 'admin', orgId: 'org-1' });
    });

    it('재가입이면 기존 사용자 문서를 합쳐 쓴다(생성 시각·전화번호를 덮지 않음)', async () => {
        mockExistingUser = { exists: true, data: () => ({ email: 'employee@example.com', phone: '010', organizationId: null }) };
        await capturedHandler(makeRequest());
        const [saved, opts] = mockUserSet.mock.calls[0];
        expect(opts).toEqual({ merge: true });
        expect(saved).not.toHaveProperty('createdAt');
        expect(saved).not.toHaveProperty('phone');
        expect(saved).toHaveProperty('updatedAt');
    });

    it('기관 조회는 초대 코드와 승인 상태를 함께 조건으로 쓴다', async () => {
        // status=="approved" 조건이 빠지면 미승인 기관의 초대 코드로 가입할 수 있게 된다.
        await capturedHandler(makeRequest());

        const orgRead = mockReads.find((r) => r.label === 'organizations');
        expect(orgRead).toBeDefined();
        expect(orgRead!.wheres).toEqual([
            ['inviteCode', '==', 'ABC123'],
            ['status', '==', 'approved'],
        ]);
    });
});
