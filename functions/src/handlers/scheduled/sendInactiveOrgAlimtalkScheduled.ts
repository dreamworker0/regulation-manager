import { onSchedule } from "firebase-functions/v2/scheduler";
import { FieldValue, getFirestore } from "firebase-admin/firestore";
import { maskPhone } from "../../utils/mask";
import { sendReminderAlimtalk } from "../../services/alimtalk/sendAlimtalk";
import { sendDiscordAlert } from "../../core/discord";
import { recordHeartbeat } from "../../utils/helpers";
import { toKSTDate } from "../../utils/kstDate";
import { ALIMTALK_PROXY_TOKEN } from "../../core/params";
import { SERVICE_NAME } from "../../org/constants";

/**
 * 디스코드 브리핑: 비활성 기관 알림 + 월요일 주간 리포트
 * (기존 discordScheduler.ts 로직 통합)
 */
async function runDiscordBriefing(db: FirebaseFirestore.Firestore) {
    const kstNow = toKSTDate();
    const dayOfWeek = kstNow.getDay();

    // --- 1. 평일: 가입 후 3일 경과 & 미작성 기관 체크 ---
    // 평일(월~금)에만 돌므로 토·일요일에 3일째가 되는 기관(화·수요일 가입)은 매일 3~4일 창으로는 빠진다.
    // 월요일에는 3~6일 전으로 넓혀 주말 몫까지 본다(2026-11-14 검토).
    const threeDaysAgo = new Date();
    threeDaysAgo.setDate(threeDaysAgo.getDate() - 3);
    const fourDaysAgo = new Date();
    fourDaysAgo.setDate(fourDaysAgo.getDate() - (dayOfWeek === 1 ? 6 : 4));

    const inactiveSnap = await db.collection("organizations")
        .where("status", "==", "approved")
        .where("createdAt", "<=", threeDaysAgo)
        .where("createdAt", ">", fourDaysAgo)
        .get();

    if (!inactiveSnap.empty) {
        let inactiveListText = "";
        let inactiveCount = 0;

        for (const doc of inactiveSnap.docs) {
            const org = doc.data();
            const membersSnap = await db.collection("users")
                .where("organizationId", "==", doc.id)
                .limit(1)
                .get();

            if (membersSnap.empty) {
                inactiveCount++;
                inactiveListText += `• **${org.name || "이름없음"}** (가입일: ${new Date(org.createdAt?.seconds * 1000).toLocaleDateString("ko-KR", { timeZone: "Asia/Seoul" })})\n`;
            }
        }

        if (inactiveCount > 0) {
            await sendDiscordAlert({
                title: `⚠️ 가입 후 3일 경과 비활성 기관 (${inactiveCount}곳)`,
                description: `다음 기관들은 인증 완료 후 3일이 지났으나 직원을 1명도 등록하지 않았습니다.\n온보딩 지원 스탭의 팔로업이 필요합니다.\n\n${inactiveListText}`,
                color: 16753920,
            }).catch(e => console.error("Discord alert error:", e));
        }
    }

    // --- 2. 주간 브리핑 (월요일에만 실행) ---
    if (dayOfWeek === 1) {
        const sevenDaysAgo = new Date();
        sevenDaysAgo.setDate(sevenDaysAgo.getDate() - 7);

        const newOrgsAgg = await db.collection("organizations")
            .where("createdAt", ">=", sevenDaysAgo)
            .count()
            .get();
        const newOrgsCount = newOrgsAgg.data().count;

        // (차량운행일지의 "접수된 고객 의견" 집계는 이 서비스에 의견 기능이 없어 제거했다)
        await sendDiscordAlert({
            title: `📊 ${SERVICE_NAME} 주간 리포트`,
            description: "이번주 한 주를 시작하며, 지난 7일간의 서비스 운영 지표를 공유합니다.",
            color: 10181046,
            fields: [
                { name: "✨ 신규 가입 기관", value: `${newOrgsCount} 곳`, inline: true },
            ]
        }).catch(e => console.error("Discord alert error:", e));
    }

    await recordHeartbeat("discordBriefing");
}

export const sendInactiveOrgAlimtalkScheduled = onSchedule(
    {
        schedule: "0 14 * * 1-5", // 매주 월~금 오후 2시 실행
        timeZone: "Asia/Seoul",
        retryCount: 0,
        secrets: [ALIMTALK_PROXY_TOKEN],
        // CPU 분수 할당 — firebase-functions v2는 메모리와 무관하게 모든 함수에 1 vCPU를 붙인다
        // (options.d.ts: "Defaults to 1 for functions with <= 2GB RAM"). Cloud Run 요금은 vCPU-초가
        // GiB-초보다 약 10배 비싸므로 여기가 실질 지렛대다. gcf_gen1은 gen1의 분수 CPU로 되돌린다.
        // 이 함수는 외부 API·Firestore 응답을 기다리는 시간이 대부분이라 CPU를 줄여도 소요가 그만큼
        // 늘지 않는다. concurrency는 cpu<1이면 1이어야 하는데, 스케줄 함수는 한 번에 한 번만 도니
        // 손해가 없다. **전역 concurrency(80)를 그대로 두면 배포가 거부되므로 반드시 명시한다.**
        // (2026-08-29 Cloud Run 비용 점검 — 야간 배치 3종은 타임아웃 여유가 없어 제외했다)
        cpu: "gcf_gen1",
        concurrency: 1,
        // CPU를 1/3로 줄이는 만큼 상한에 여유를 둔다. Cloud Run은 실제 실행 시간만 과금하므로
        // 여유 자체에는 비용이 없고, 늘어난 소요가 상한에 닿아 통째로 실패하는 쪽이 훨씬 나쁘다.
        timeoutSeconds: 300,
    },
    async () => {
        const db = getFirestore();
        const nowMs = Date.now();
        const kstOffset = 9 * 60 * 60 * 1000;
        const kstDateObj = new Date(nowMs + kstOffset);

        const y = String(kstDateObj.getUTCFullYear());
        const m = String(kstDateObj.getUTCMonth() + 1).padStart(2, "0");
        const d = String(kstDateObj.getUTCDate()).padStart(2, "0");
        const todayStr = `${y}-${m}-${d}`;
        const dayOfWeek = kstDateObj.getUTCDay();

        // === Part 1: 디스코드 브리핑 (기존 discordScheduler 통합) ===
        try {
            await runDiscordBriefing(db);
        } catch (e: unknown) {
            console.error("Error in discordBriefing:", (e as Error).message);
        }

        // === Part 2: 미활성 기관 알림톡 발송 ===

        // 1. 공휴일 체크
        // TODO(확인): system/holidays 문서는 차량운행일지의 syncHolidays 스케줄러가 채웠다.
        // 이 서비스에는 그 스케줄러를 이식하지 않았으므로 문서가 없으면 공휴일에도 발송된다.
        const holidayDoc = await db.collection("system").doc("holidays").get();
        if (holidayDoc.exists) {
            const holidaysData = holidayDoc.data();
            if (holidaysData && holidaysData[y] && holidaysData[y][todayStr]) {
                const holidayName = holidaysData[y][todayStr];
                console.log(`[Scheduled Alimtalk] 오늘(${todayStr})은 공휴일(${holidayName})이므로 발송을 스킵합니다.`);
                return;
            }
        }

        // 2. 이번 주 발송 이력 확인
        const diffToMonday = dayOfWeek === 0 ? 6 : dayOfWeek - 1;
        const thisMondayKstTime = kstDateObj.getTime() - diffToMonday * 24 * 60 * 60 * 1000;

        const formatKstToDateStr = (timestamp: number) => {
            const dObj = new Date(timestamp);
            const _y = String(dObj.getUTCFullYear());
            const _m = String(dObj.getUTCMonth() + 1).padStart(2, "0");
            const _d = String(dObj.getUTCDate()).padStart(2, "0");
            return `${_y}-${_m}-${_d}`;
        };
        
        const thisMondayStr = formatKstToDateStr(thisMondayKstTime);

        const logRef = db.collection("system").doc("alimtalkLogs").collection("inactiveOrg").doc(thisMondayStr);
        const logDoc = await logRef.get();
        if (logDoc.exists && logDoc.data()?.sent) {
            console.log(`[Scheduled Alimtalk] 이번 주(${thisMondayStr} 주간)는 이미 발송이 완료되었습니다.`);
            return;
        }

        // 3. 지난주 월~일 기간 계산
        const lastWeekMondayKstTime = thisMondayKstTime - 7 * 24 * 60 * 60 * 1000;
        const lastWeekSundayKstTime = thisMondayKstTime - 1 * 24 * 60 * 60 * 1000;

        const lastWeekMondayStr = formatKstToDateStr(lastWeekMondayKstTime);
        const lastWeekSundayStr = formatKstToDateStr(lastWeekSundayKstTime);

        const lastMondayStartUtc = new Date(`${lastWeekMondayStr}T00:00:00+09:00`);
        const lastSundayEndUtc = new Date(`${lastWeekSundayStr}T23:59:59.999+09:00`);

        console.log(`[Scheduled Alimtalk] 대상 가입일: ${lastWeekMondayStr} ~ ${lastWeekSundayStr}`);

        // 4. 발송 대상 추출 및 발송
        const orgsSnap = await db.collection("organizations")
            .where("status", "==", "approved")
            .where("createdAt", ">=", lastMondayStartUtc)
            .where("createdAt", "<=", lastSundayEndUtc)
            .get();

        // 발송 기록에는 평문 전화번호를 남기지 않는다 — 기관 ID·가린 번호만(기관을 파기해도 개인정보가 남지 않게, 2026-11-15)
        const results: { orgId: string; orgName: string; phone: string; success: boolean; message?: string }[] = [];
        // 이번 주 이미 보낸 기관 — 도중에 실패해 다시 돌아도 같은 기관에 두 번 보내지 않는다
        const alreadySent = new Set<string>((logDoc.data()?.sentOrgIds as string[] | undefined) ?? []);
        let sentCount = 0;
        let failCount = 0;
        let noPhoneCount = 0;

        for (const orgDoc of orgsSnap.docs) {
            const org = orgDoc.data();

            const membersSnap = await db.collection("users")
                .where("organizationId", "==", orgDoc.id)
                .limit(1)
                .get();

            if (!membersSnap.empty) continue;
            if (alreadySent.has(orgDoc.id)) continue;

            const phone = org.applicantPhone || org.phone;
            if (!phone) {
                noPhoneCount++;
                results.push({ orgId: orgDoc.id, orgName: org.name, phone: "-", success: false, message: "전화번호 없음" });
                continue;
            }

            const name = org.applicantName || org.name;
            const inviteCode = org.inviteCode || "";

            if (!inviteCode) {
                failCount++;
                results.push({ orgId: orgDoc.id, orgName: org.name, phone: maskPhone(phone), success: false, message: "초대코드 없음" });
                continue;
            }

            try {
                const result = await sendReminderAlimtalk(phone, name, org.name, inviteCode);
                if (result.success) {
                    sentCount++;
                    // 보낸 즉시 기록 — 다음 기관에서 함수가 멈춰도 다시 돌 때 이 기관은 건너뛴다
                    await logRef.set({ sentOrgIds: FieldValue.arrayUnion(orgDoc.id), updatedAt: new Date() }, { merge: true });
                } else {
                    failCount++;
                }
                results.push({ orgId: orgDoc.id, orgName: org.name, phone: maskPhone(phone), success: result.success, message: result.message });
            } catch (err: unknown) {
                failCount++;
                results.push({ orgId: orgDoc.id, orgName: org.name, phone: maskPhone(phone), success: false, message: (err as Error).message });
            }
        }

        console.log(`[Scheduled Alimtalk] 발송 완료: 성공 ${sentCount}, 실패 ${failCount}, 번호없음 ${noPhoneCount}`);

        await logRef.set({
            sent: true,
            sentAt: new Date(),
            sentCount,
            failCount,
            noPhoneCount,
            results,
            targetWeek: `${lastWeekMondayStr} ~ ${lastWeekSundayStr}`,
            holidaySkipped: dayOfWeek > 1 ? true : false,
        }, { merge: true }); // sentOrgIds(기관별 발송 기록)를 지우지 않게 합친다

        // 5. 디스코드 알림 발송
        await sendDiscordAlert({
            title: "📢 미활성 기관 알림톡 발송 완료",
            description: `미신청 기관에 대한 리마인드 알림톡 발송이 완료되었습니다.\n대상 가입일: ${lastWeekMondayStr} ~ ${lastWeekSundayStr}`,
            color: 3066993,
            fields: [
                { name: "발송 성공", value: `${sentCount}건`, inline: true },
                { name: "발송 실패", value: `${failCount}건`, inline: true },
                { name: "전화번호 없음", value: `${noPhoneCount}건`, inline: true }
            ]
        });
    }
);

