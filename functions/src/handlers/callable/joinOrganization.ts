/**
 * joinOrganization — 초대 코드로 기관 가입 (onCall)
 *
 * 클라이언트에서 직접 Firestore를 조작하면 신규 사용자(Custom Claims 없음)가
 * 보안 규칙에 막히므로, Admin SDK로 서버사이드에서 처리한다.
 */
import { ENFORCE_APP_CHECK } from "../../core/appCheck";
import { onCall, HttpsError } from "firebase-functions/v2/https";
import { getFirestore, FieldValue } from "firebase-admin/firestore";
import { checkRateLimitByUid } from "../../utils/rateLimit";
import { RATE_LIMITS } from "../../utils/constants";

const db = getFirestore();

/** 동의한 약관 버전은 시행일(YYYY-MM-DD)만 허용 — submitOrgApplication과 동일 기준. */
import { consentVersionProblem } from "../../../../shared/legal/versions";

export const joinOrganization = onCall(
    {
        region: "asia-northeast3",
        enforceAppCheck: ENFORCE_APP_CHECK,
    },
    async (request) => {
        // 1. 인증 확인
        if (!request.auth) {
            throw new HttpsError("unauthenticated", "로그인이 필요합니다.");
        }

        const uid = request.auth.uid;
        const email = request.auth.token.email;

        // Rate Limiting: 사용자당 시간당 5회 (브루트포스 방지)
        await checkRateLimitByUid("joinOrganization", uid, RATE_LIMITS.joinOrganization.max, RATE_LIMITS.joinOrganization.windowSec);
        const displayName = request.auth.token.name || "";
        const signInProvider =
            request.auth.token.firebase?.sign_in_provider || "";

        // 익명 사용자 차단
        if (signInProvider === "anonymous" || !email) {
            throw new HttpsError(
                "failed-precondition",
                "Google 계정으로 로그인 후 다시 시도해주세요."
            );
        }

        // 2. 파라미터 검증
        const { code, agreedTerms, termsVersion } = request.data as {
            code?: string;
            agreedTerms?: boolean;
            termsVersion?: string;
        };
        if (!code || code.length !== 6) {
            throw new HttpsError(
                "invalid-argument",
                "6자리 초대 코드를 입력해주세요."
            );
        }

        // 2-1. 이용약관 동의 검증 (개인정보 동의가 아니다 — src/types/user.ts consent 주석 참고)
        // 클라이언트 버튼 disabled만으로는 콜러블 직접 호출을 막을 수 없다. 여기서 막지 않으면
        // 약관 동의 기록이 없는 계정이 생겨 면책·이용자 의무 조항을 대항할 수 없다.
        // 조직 조회보다 앞에 두어 동의 없는 요청이 Firestore를 읽지 않게 한다.
        if (agreedTerms !== true) {
            throw new HttpsError(
                "invalid-argument",
                "이용약관에 동의해야 기관에 참여할 수 있습니다."
            );
        }
        // 현재 시행 중인 약관 버전에 대한 동의만 받는다(2026-11-15)
        const versionProblem = consentVersionProblem({ terms: termsVersion }, false);
        if (versionProblem) throw new HttpsError("invalid-argument", versionProblem);

        const upperCode = code.toUpperCase();

        try {
            // 3. 초대 코드로 기관 검색
            const orgSnap = await db
                .collection("organizations")
                .where("inviteCode", "==", upperCode)
                .where("status", "==", "approved")
                .limit(1)
                .get();

            if (orgSnap.empty) {
                throw new HttpsError(
                    "not-found",
                    "유효하지 않은 초대 코드입니다."
                );
            }

            const orgDoc = orgSnap.docs[0];
            const orgId = orgDoc.id;
            const orgData = orgDoc.data();

            // 4. 이미 가입된 사용자인지 확인
            const existingUser = await db
                .collection("users")
                .doc(uid)
                .get();

            // 비활성화된 계정은 재가입으로 상태를 우회할 수 없다.
            // (비활성 사용자가 스스로 organizationId를 비운 뒤 재가입해
            //  status:'disabled'를 덮어써 관리자의 비활성화를 무력화하는 것을 차단)
            if (
                existingUser.exists &&
                existingUser.data()?.status === "disabled"
            ) {
                throw new HttpsError(
                    "permission-denied",
                    "비활성화된 계정입니다. 기관 관리자에게 문의해 주세요."
                );
            }

            // 시스템관리자는 기관에 합류할 수 없다. 합류하면 role이 admin/employee로 덮여 시스템관리자 권한을
            // 잃는다(되돌리려면 콘솔에서 users 문서를 고쳐야 함). 기관 기능을 시험하려면 다른 계정을 쓴다.
            if (existingUser.exists && existingUser.data()?.role === "superAdmin") {
                throw new HttpsError(
                    "failed-precondition",
                    "시스템관리자 계정은 기관에 합류할 수 없습니다. 다른 Google 계정으로 로그인해 주세요."
                );
            }

            if (
                existingUser.exists &&
                existingUser.data()?.organizationId
            ) {
                throw new HttpsError(
                    "already-exists",
                    "이미 기관에 소속되어 있습니다."
                );
            }

            // 5. 기존 멤버 목록에서 이메일 매칭 (이름 가져오기)
            const membersSnap = await db
                .collection("users")
                .where("organizationId", "==", orgId)
                .get();

            const matchedMember = membersSnap.docs.find(
                (d) => d.data().email === email
            );

            // 6. preRegistered 서브컬렉션에서 이메일 매칭
            let preRegName = "";
            let preRegDocId = "";
            const preRegSnap = await db
                .collection("organizations")
                .doc(orgId)
                .collection("preRegistered")
                .where("email", "==", email.toLowerCase())
                .get();

            if (!preRegSnap.empty) {
                const preRegDoc = preRegSnap.docs[0];
                preRegName = preRegDoc.data().name || "";
                preRegDocId = preRegDoc.id;
            }

            // 7·8. 역할 판정과 사용자 문서 저장을 한 트랜잭션으로(2026-11-15).
            //   새 기관에 두 사람이 동시에 합류해도 첫 관리자는 한 명만 되도록, 기관마다 잠금 문서
            //   (organizations/{orgId}/_internal/joinLock)를 읽고 쓰게 해 합류를 한 줄로 세운다 —
            //   빈 조회 결과는 잠기지 않으므로 관리자 조회만으로는 동시 합류를 막지 못한다.
            //   재가입이면 기존 사용자 문서를 덮어쓰지 않고 합친다(전화번호·생성 시각 등은 유지).
            const finalName =
                matchedMember?.data().name || preRegName || displayName || "";
            const userRef = db.collection("users").doc(uid);
            const lockRef = db.collection("organizations").doc(orgId).collection("_internal").doc("joinLock");
            const adminQuery = db.collection("users")
                .where("organizationId", "==", orgId)
                .where("role", "==", "admin")
                .limit(1);

            const role = await db.runTransaction(async (tx) => {
                const [userSnap, adminSnap] = await Promise.all([tx.get(userRef), tx.get(adminQuery), tx.get(lockRef)]);
                const cur = userSnap.exists ? userSnap.data() ?? {} : null;
                // 트랜잭션 밖에서 본 뒤 그 사이 바뀌었을 수 있어 다시 확인한다
                if (cur?.status === "disabled") {
                    throw new HttpsError("permission-denied", "비활성화된 계정입니다. 기관 관리자에게 문의해 주세요.");
                }
                if (cur?.role === "superAdmin") {
                    throw new HttpsError("failed-precondition", "시스템관리자 계정은 기관에 합류할 수 없습니다. 다른 Google 계정으로 로그인해 주세요.");
                }
                if (cur?.organizationId) throw new HttpsError("already-exists", "이미 기관에 소속되어 있습니다.");

                const r = adminSnap.empty ? "admin" : "employee";
                tx.set(userRef, {
                    email,
                    name: finalName,
                    role: r,
                    organizationId: orgId,
                    // 이용약관 동의 기록 — 동의 일시는 클라이언트 시각을 신뢰하지 않고 서버에서 찍는다.
                    consent: {
                        terms: true,
                        termsVersion,
                        agreedAt: FieldValue.serverTimestamp(),
                    },
                    ...(cur ? { updatedAt: FieldValue.serverTimestamp() } : { phone: "", createdAt: FieldValue.serverTimestamp() }),
                }, { merge: true });
                tx.set(lockRef, { lastJoinAt: FieldValue.serverTimestamp() });
                return r;
            });

            // Claims를 즉시 설정 (onDocumentWritten 트리거 대기 없이)
            // → 클라이언트의 getIdToken(true)에서 최신 Claims를 받을 수 있도록
            const { getAuth } = await import("firebase-admin/auth");
            await getAuth().setCustomUserClaims(uid, { role, orgId });

            // 9. 매칭된 preRegistered 문서 삭제
            if (preRegDocId) {
                try {
                    await db
                        .collection("organizations")
                        .doc(orgId)
                        .collection("preRegistered")
                        .doc(preRegDocId)
                        .delete();
                } catch (err) {
                    console.warn("사전 등록 문서 삭제 실패:", err);
                }
            }

            console.log(
                `[joinOrganization] 가입 완료: uid=${uid}, orgId=${orgId}, role=${role}`
            );

            return {
                success: true,
                orgId,
                orgName: orgData.name || "",
                role,
            };
        } catch (err: unknown) {
            // HttpsError는 그대로 throw
            if (err instanceof HttpsError) throw err;

            console.error("[joinOrganization] 처리 실패:", err);
            throw new HttpsError(
                "internal",
                "기관 가입 처리에 실패했습니다. 다시 시도해주세요."
            );
        }
    }
);
