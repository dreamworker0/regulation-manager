/**
 * schedulerCpuOptions.test.ts — 미활성 기관 리마인드 스케줄러의 CPU 할당 회귀 가드
 * (차량운행일지 같은 이름 테스트에서 이 서비스에 이식된 스케줄러만 남겼다)
 *
 * `cpu`가 1 미만(gcf_gen1)이면 `concurrency`는 1이어야 하는데, firebase-functions는 이 조합을
 * 정의 시점에 검증하지 않는다. 전역 concurrency(80)가 얹힌 채 배포로 넘어가 거기서 거부되므로
 * 두 값을 짝으로 고정한다.
 */
jest.mock("firebase-admin/firestore", () => ({
    getFirestore: () => ({ collection: () => ({}) }),
    FieldValue: { serverTimestamp: () => "ts" },
}));
jest.mock("firebase-admin/auth", () => ({ getAuth: () => ({}) }));
jest.mock("../core/sentry", () => ({ captureError: jest.fn(), captureWarning: jest.fn() }));
jest.mock("../core/discord", () => ({ sendDiscordAlert: jest.fn() }));

import { sendInactiveOrgAlimtalkScheduled } from "../handlers/scheduled/sendInactiveOrgAlimtalkScheduled";

interface ScheduleEndpoint {
    cpu?: number | string;
    concurrency?: number | null;
    timeoutSeconds: number | null;
    scheduleTrigger?: { schedule?: string; timeZone?: string };
}

const ep = (sendInactiveOrgAlimtalkScheduled as unknown as { __endpoint: ScheduleEndpoint }).__endpoint;

describe("sendInactiveOrgAlimtalkScheduled — 스케줄러 옵션", () => {
    it("gcf_gen1 분수 CPU + concurrency 1", () => {
        expect(ep.cpu).toBe("gcf_gen1");
        expect(ep.concurrency).toBe(1);
    });

    it("CPU를 줄인 만큼 타임아웃에 여유가 있다", () => {
        expect(ep.timeoutSeconds).toBe(300);
    });

    it("평일 오후 2시(KST)에 돈다", () => {
        expect(ep.scheduleTrigger?.schedule).toBe("0 14 * * 1-5");
        expect(ep.scheduleTrigger?.timeZone).toBe("Asia/Seoul");
    });
});
