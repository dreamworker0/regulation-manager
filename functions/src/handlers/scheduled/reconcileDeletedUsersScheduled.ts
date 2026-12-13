/**
 * reconcileDeletedUsersScheduled — 매일 새벽 4시 10분(KST), Auth 계정이 사라진 사용자를 찾아 익명화한다.
 *
 * 왜(2026-12-05): 계정 삭제 시 익명화는 1세대 트리거 onUserDelete가 했는데, 1세대는 Node 24를 지원하지
 * 않고 2세대에는 계정 삭제 트리거가 없다. 계정은 Firebase 콘솔에서만 지우므로(코드에 지우는 곳이 없다)
 * 하루 한 번 대조해도 늦어야 하루다. 이미 익명화한 문서(deletedAt 있음)는 건너뛴다.
 * 12-05~09 운영에서 매일 정상(후보 0·중단 없음)을 확인한 뒤 onUserDelete를 빼고 런타임을 24로 올렸다(2026-12-10).
 *
 * 대상: users 문서 가운데 deletedAt이 없고, 같은 uid의 Auth 계정이 없는 것.
 *
 * 잘못 지우지 않기 위한 장치:
 *   - Auth 목록을 users 문서보다 **나중에** 읽고, 후보마다 getUser로 한 번 더 확인한다
 *     (방금 가입해 문서는 있는데 목록에 아직 없는 사람을 익명화하지 않게).
 *   - 후보가 MAX_PER_RUN을 넘으면 아무것도 하지 않고 오류로 남긴다 — 다른 프로젝트 Auth를 읽는 등
 *     설정이 잘못됐을 때 전원을 익명화하는 일을 막는다. 정말로 한꺼번에 많이 지웠다면 기록을 보고 사람이 처리한다.
 *
 * retryCount 0: 쓰기를 포함하므로 자동 재실행보다 다음 날 실행이 안전하다(멱등).
 */
import { onSchedule } from "firebase-functions/v2/scheduler";
import { db, auth } from "../../core/firebase";
import { log } from "../../utils/helpers";
import { anonymizeDeletedUser } from "../../services/user/anonymizeDeletedUser";

const FN = "reconcileDeletedUsers";
/** 한 번에 익명화할 수 있는 최대 인원 — 넘으면 설정 오류로 보고 멈춘다 */
export const MAX_PER_RUN = 20;

async function listAuthUids(): Promise<Set<string>> {
    const uids = new Set<string>();
    let pageToken: string | undefined;
    do {
        const page = await auth.listUsers(1000, pageToken);
        for (const u of page.users) uids.add(u.uid);
        pageToken = page.pageToken;
    } while (pageToken);
    return uids;
}

async function authUserExists(uid: string): Promise<boolean> {
    try {
        await auth.getUser(uid);
        return true;
    } catch (err) {
        if ((err as { code?: string })?.code === "auth/user-not-found") return false;
        throw err;
    }
}

export async function reconcileDeletedUsers() {
    // 순서 중요: users 문서 먼저, Auth 목록 나중(위 머리말)
    const users = await db.collection("users").select("deletedAt").get();
    const live = users.docs.filter((d) => !d.get("deletedAt"));
    const authUids = await listAuthUids();

    const suspects = live.filter((d) => !authUids.has(d.id)).map((d) => d.id);
    if (suspects.length > 0 && authUids.size === 0) {
        log("ERROR", FN, "Auth 계정을 하나도 읽지 못해 멈춤 — 설정을 확인하세요", { users: live.length });
        return { checked: live.length, suspects: suspects.length, anonymized: [] as string[], aborted: true };
    }
    if (suspects.length > MAX_PER_RUN) {
        log("ERROR", FN, `후보가 ${MAX_PER_RUN}명을 넘어 멈춤 — 사람이 확인하세요`, { suspects: suspects.length, sample: suspects.slice(0, 5) });
        return { checked: live.length, suspects: suspects.length, anonymized: [] as string[], aborted: true };
    }

    const anonymized: string[] = [];
    for (const uid of suspects) {
        try {
            if (await authUserExists(uid)) continue;
        } catch (err) {
            log("ERROR", FN, "Auth 계정 확인 실패 — 건너뜀", { uid, error: (err as Error).message });
            continue;
        }
        if (await anonymizeDeletedUser(uid, FN)) anonymized.push(uid);
    }
    return { checked: live.length, suspects: suspects.length, anonymized, aborted: false };
}

export const reconcileDeletedUsersScheduled = onSchedule(
    { schedule: "10 4 * * *", timeZone: "Asia/Seoul", region: "asia-northeast3", retryCount: 0, timeoutSeconds: 300 },
    async () => {
        const r = await reconcileDeletedUsers();
        log("INFO", FN, "삭제 계정 대조 끝", { checked: r.checked, suspects: r.suspects, anonymized: r.anonymized.length, aborted: r.aborted });
    },
);
