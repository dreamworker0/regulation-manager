/**
 * TODO(법무 검토): 이 개인정보 처리방침은 차량운행일지 처리방침의 구조를 옮겨 이 서비스의 처리 내용으로 바꾼 **초안**이다.
 * 운영자가 정식 공개 전에 법무 검토를 받아 본문을 확정하고, src/lib/legal.ts의 PRIVACY_VERSION을 실제 시행일로
 * 바꿔야 한다. (자리표시 버전인 동안 화면에 "검토 전 초안" 경고가 뜬다.)
 * 공개 전에 반드시 확인·확정할 것:
 *  - 증빙서류 사본·규정 데이터의 보관 기간 — 삭제(해지) 30일 뒤 자동 파기(purgeDeletedOrgsScheduled, 2026-11-14)로 적었다. 장애 복구용 백업은 실제 설정(Firestore 주간 백업 98일 보관, Storage 소프트 삭제 7일)을 적었다(2026-11-14 확인)
 *  - Cloud Storage 버킷의 실제 리전 (아래는 서울 리전으로 적었다 — 콘솔에서 확인)
 *  - 접속기록 보관(「개인정보의 안전성 확보조치 기준」) 이행 방식
 *  - 개인정보 보호책임자·연락처 (차량운행일지와 같은 운영 주체로 적어 둠)
 *  - Discord·Cafe24는 요청 목록에 없었지만 서버 코드(core/discord.ts, services/alimtalk)가 실제로 쓰므로 넣었다
 */
import { Article, LegalDocLayout } from '../../components/org/public';
import { formatLegalVersion, isPlaceholderVersion, PRIVACY_VERSION, SERVICE_NAME } from '../../lib/legal';

/** 시행일 표기는 동의 기록에 남는 버전과 어긋나지 않도록 상수에서 파생한다. */
const EFFECTIVE_DATE = formatLegalVersion(PRIVACY_VERSION);

/**
 * 개인정보 처리 수탁자 목록 (제6조 위탁 / 제7조 국외 이전 공통 원본)
 *
 * 실제 코드에서 개인정보가 나가는 경로와 1:1로 대응해야 한다. 외부 연동을 추가·제거하면 함께 갱신한다.
 * - Firebase/Google Cloud: src/lib/firebase.ts, functions/src/core/firebase.ts
 * - Gemini: functions/src/services/orgVerification/documentScreen.ts (submitOrgApplication·autoVerifyDocument·ocrDocument), functions/src/core/gemini.ts (AI 기능)
 * - Claude: functions/src/core/claude.ts (consultDraft·draftRevisionSummary·reviewRegulationLaws — 기본값, 시스템관리자가 AI 설정에서 Gemini로 바꿀 수 있음, 2026-12-01)
 * - Gmail: functions/src/core/mailer.ts (승인·반려 메일 — 수동·자동 승인 모두, 직원 초대 메일 2026-12-21)
 * - 승인 공문 보관함(2026-12-21): Cloud Storage에 보관(새 수탁자 없음, 외부 AI로 보내지 않음) — 수집 항목·목적·파기에 적었다
 * - 알리고·Cafe24: functions/src/services/alimtalk/sendAlimtalk.ts
 * - Discord: functions/src/core/discord.ts 의 sendDiscordAlert 호출부
 * - Sentry: functions/src/core/sentry.ts (프론트엔드에는 없음)
 */
const PROCESSORS: {
    name: string;
    country: string;
    task: string;
    items: string;
    contact: string;
}[] = [
    {
        name: 'Google LLC (Firebase · Google Cloud)',
        country: '미국',
        task: '이용자 인증, 데이터베이스(Firestore)·파일(Cloud Storage) 저장, 웹 호스팅, 서버 기능(Cloud Functions) 실행',
        items: '이메일 주소, 이름, 신청자 휴대전화번호, 기관명, 규정 본문·개정 이력과 작성자·검토자·승인자 기록, 증빙서류 사본, 동의 기록',
        contact: 'https://support.google.com/policies/troubleshooter/7575787',
    },
    {
        name: 'Google LLC (Gemini API)',
        country: '미국',
        task: '기관 신청 시 비영리 증빙서류의 문서 유형 판별 및 기관 정보 추출(OCR), 사용법 도우미 답변 생성, 기관이 켠 AI 기능(제3조)의 답변·초안 생성',
        items: '비영리 증빙서류 이미지(서류에 적힌 대표자명·주소 등 포함), 신청 기관명, 사용법 도우미·AI 기능에 입력한 질문과 최근 대화, AI 기능에 보낸 규정 조문(저장하지 않음)',
        contact: 'https://support.google.com/policies/troubleshooter/7575787',
    },
    {
        name: 'Anthropic, PBC (Claude API)',
        country: '미국',
        task: 'AI와 상의 답변, AI 개정 요약 초안, 법령 대조 점검 — 기관이 그 기능을 켠 경우(서비스 운영자가 그 기능에 Gemini를 쓰도록 정한 경우 제외, 제3조)',
        items: 'AI와 상의에 입력한 질문과 최근 대화, AI 기능에 보낸 규정 조문(저장하지 않음)',
        contact: 'privacy@anthropic.com',
    },
    {
        name: 'Google LLC (Gmail)',
        country: '미국',
        task: '기관 신청 승인·반려 안내 메일, 직원 초대 메일 발송',
        items: '이메일 주소, 이름, 기관명, 초대 코드, 반려 사유',
        contact: 'https://support.google.com/policies/troubleshooter/7575787',
    },
    {
        name: '(주)알리고',
        country: '대한민국',
        task: '기관 신청 승인·반려 및 관리자 등록 안내 카카오 알림톡 발송',
        items: '휴대전화번호, 이름, 기관명, 초대 코드, 반려 사유',
        contact: 'https://smartsms.aligo.in',
    },
    {
        name: '카페24 주식회사 (Cafe24)',
        country: '대한민국',
        task: '알림톡 발송 요청의 중계(프록시) 서버 운영',
        items: '휴대전화번호, 이름, 기관명, 초대 코드, 반려 사유',
        contact: 'https://www.cafe24.com',
    },
    {
        name: 'Discord Inc.',
        country: '미국',
        // 2026-12-13 보안 점검: 신청자 이름도 가려 보낸다. 의견·해지 알림은 본문·직접 적은 사유 없이 기관명만 보낸다.
        task: '신규 기관 신청·서류 반려·기관 해지·새 의견 접수·시스템 오류의 운영자 실시간 알림',
        items: '신청자 이름·이메일 주소(일부 가림), 기관명, 서류 판별 결과',
        contact: 'privacy@discord.com',
    },
    {
        name: 'Functional Software, Inc. (Sentry)',
        country: '미국',
        task: '서버 오류 수집 및 안정성 모니터링',
        items: '사용자 식별자, 소속 기관 식별자, 오류 발생 시점의 요청 정보',
        contact: 'compliance@sentry.io',
    },
];

/** 국외로 이전되는 수탁자만 추린 목록 (제7조) */
const OVERSEAS_PROCESSORS = PROCESSORS.filter((p) => p.country !== '대한민국');

const box = 'rounded-xl bg-surface-50 dark:bg-surface-950 p-4 space-y-2';
const boxTitle = 'font-medium text-surface-700 dark:text-surface-200';

export default function PrivacyPage() {
    return (
        <LegalDocLayout title="개인정보 처리방침" effectiveDate={EFFECTIVE_DATE} placeholder={isPlaceholderVersion(PRIVACY_VERSION)}>
            {/*
              지위 안내 — 조번호를 붙이지 않고 전문으로 둔다(조를 신설하면 이하 번호가 밀려 약관 제9조 참조와 어긋난다).
              본문은 이용약관 제9조(개인정보 처리의 위탁)와 짝을 이루므로 함께 개정해야 한다.
            */}
            <section className="rounded-xl border border-primary-200 dark:border-primary-800 bg-primary-50 dark:bg-primary-900/30 px-4 py-3">
                <p className="mb-2 font-medium text-primary-800 dark:text-primary-200">개인정보처리자와 수탁자의 구분</p>
                <div className="space-y-1.5 text-xs text-primary-700 dark:text-primary-300">
                    <p>
                        {SERVICE_NAME} 서비스를 이용하는 <strong>각 기관이 소속 직원 개인정보의 개인정보처리자</strong>이며, 서비스 제공자는 기관의
                        위탁을 받아 개인정보를 처리하는 <strong>수탁자</strong>입니다. 위탁의 내용은 <strong>이용약관 제9조</strong>에 정하고 있습니다.
                    </p>
                    <p>
                        따라서 소속 직원의 개인정보 열람·정정·삭제 요구는 <strong>소속 기관</strong>이 처리하며, 서비스 제공자는 이에 필요한 기술적
                        협조를 제공합니다.
                    </p>
                    <p>
                        본 처리방침은 서비스 제공자가 수탁자로서 개인정보를 어떻게 처리하는지를 밝히는 문서이며, 기관이 정보주체에게 고지할 사항을
                        대체하지 않습니다.
                    </p>
                </div>
            </section>

            <Article title="제1조 (수집하는 개인정보 항목)">
                <p>서비스는 다음의 개인정보를 수집합니다.</p>
                <div className={box}>
                    <p className={boxTitle}>필수 수집 항목</p>
                    <ul className="ml-2 list-inside list-disc space-y-1">
                        <li>이메일 주소 (Google 로그인을 통해 수집)</li>
                        <li>이름 (Google 계정 표시 이름. 기관 관리자가 직원 이름을 미리 등록한 경우 그 이름)</li>
                        <li>기관 관리자가 직원을 미리 등록한 경우 그 직원의 이름·이메일 주소(가입 전 초대 메일 발송과 가입 시 이름 확인에 씀)</li>
                        <li>기관 신청 시 신청자의 이름·이메일 주소·휴대전화번호, 기관명, 비영리 증빙서류 사본</li>
                    </ul>
                    <p className="text-xs text-surface-500 dark:text-surface-400">Google 계정의 프로필 사진은 저장하지 않습니다.</p>
                </div>
                <div className={box}>
                    <p className={boxTitle}>서비스 이용 과정에서 생성되는 정보</p>
                    <ul className="ml-2 list-inside list-disc space-y-1">
                        <li>규정 초안·개정·정정의 작성자, 검토자, 승인자 계정과 그 일시</li>
                        <li>기관 내 역할(관리자·직원), 규정별 편집자 지정 내역, 계정 사용 중지 여부</li>
                        <li>시스템 관리자의 증빙서류 열람 기록</li>
                        <li>
                            접속기록: 로그인 일시, 접속지 IP 주소, 접속 환경(브라우저·운영체제 종류만 — 기기 모델·버전은 저장하지 않습니다), 규정
                            편집자·공개 범위 변경 등 수행 업무
                        </li>
                        <li>의견 보내기를 이용한 경우 의견 내용과 첨부한 사진(최대 3장)</li>
                        <li>
                            기관이 &lsquo;승인 공문 보관함&rsquo;을 켠 경우 기관관리자·편집 담당자가 올린 승인 공문 파일과 그 안에 담긴 정보(담당자 이름·직인 등),
                            올린 사람과 일시
                        </li>
                    </ul>
                </div>
                <div className={box}>
                    <p className={boxTitle}>동의 기록</p>
                    <ul className="ml-2 list-inside list-disc space-y-1">
                        <li>기관 신청 시 이용약관·개인정보 처리방침에 동의한 사실, 동의한 문서의 시행일 버전, 동의 일시</li>
                        <li>
                            직원이 초대 코드로 합류할 때 이용약관 동의 사실, 약관의 시행일 버전, 동의 일시 (직원에게는 개인정보 수집·이용 동의를 따로
                            받지 않습니다)
                        </li>
                    </ul>
                    <p className="text-xs text-surface-500 dark:text-surface-400">
                        위탁 계약(이용약관 제9조)의 성립과 동의 사실을 입증하기 위한 항목으로, 기관 신청 기록은 해당 기관 정보와 함께, 직원 동의
                        기록은 해당 계정 정보와 함께 보관됩니다. 동의 시점의 IP 주소는 수집하지 않습니다.
                    </p>
                </div>
                <div className="rounded-xl border border-primary-200 dark:border-primary-800 bg-primary-50 dark:bg-primary-900/30 px-4 py-3">
                    <p className="mb-1 font-medium text-primary-800 dark:text-primary-200">비밀번호 미저장</p>
                    <p className="text-xs text-primary-700 dark:text-primary-300">본 서비스는 Google 계정으로 인증하며, 비밀번호를 직접 저장하거나 관리하지 않습니다.</p>
                </div>
            </Article>

            <Article title="제2조 (개인정보의 이용 목적)">
                <ul className="ml-2 list-inside list-disc space-y-1">
                    <li>서비스 이용자 식별 및 인증, 기관 내 역할에 따른 접근 권한 관리</li>
                    <li>기관 사용 신청 심사 및 승인·반려 결과 안내(이메일·카카오 알림톡)</li>
                    <li>기관 관리자가 요청한 직원 초대 메일 발송</li>
                    <li>기관이 올린 규정 승인 공문의 보관과 열람(기관관리자·해당 규정 편집 담당자만)</li>
                    <li>규정 개정·정정의 작성자·검토자·승인자 기록과 개정 이력 관리</li>
                    <li>서비스 운영 관련 공지 전달, 장애 대응 및 문의·의견 처리</li>
                    <li>접속기록 보관·점검을 통한 비정상 접근 확인(「개인정보의 안전성 확보조치 기준」 제16조)</li>
                </ul>
            </Article>

            <Article title="제3조 (AI 처리 및 증빙서류)">
                <div className="rounded-xl border border-amber-200 dark:border-amber-800 bg-amber-50 dark:bg-amber-900/20 px-4 py-3">
                    <p className="mb-2 font-medium text-amber-800 dark:text-amber-200">비영리 증빙서류 처리</p>
                    <ul className="ml-2 list-inside list-disc space-y-1 text-xs text-amber-700 dark:text-amber-300">
                        <li>비영리 증빙서류(고유번호증 또는 사업자등록증)는 기관 신청 심사 목적으로 제출받습니다.</li>
                        <li>AI(Google Gemini API)가 문서 유형을 판별하고 기관명·고유번호·주소 등을 추출합니다.</li>
                        <li>
                            비영리 증빙으로 확인되지 않은 서류는 접수하지 않으며 저장하지 않습니다. 접수된 사본은 Cloud Storage에 저장되고, 시스템
                            관리자만 짧은 시간 유효한 주소로 열람할 수 있습니다.
                        </li>
                        <li>
                            {/* 자동 파기: functions purgeDeletedOrgsScheduled (매일 새벽, 삭제 후 30일 경과 기관) */}
                            사본의 보관 기간: 기관이 서비스를 이용하는 동안 보관하며, <strong>기관 삭제(해지) 후 30일이 지나면 파기</strong>합니다.
                        </li>
                    </ul>
                </div>
                <p className="text-xs">
                    Google Gemini API는 미국에 소재한 Google LLC가 운영하므로, 위 정보는 처리 과정에서 국외로 이전됩니다. 자세한 내용은{' '}
                    <strong>제6조(위탁)</strong> 및 <strong>제7조(국외 이전)</strong>를 참고해 주십시오. 규정 본문은 원칙적으로 AI 처리 대상이 아닙니다. 다만 기관이 설정에서 &lsquo;AI 개정 요약 초안&rsquo;을 켠 경우, 편집 담당자가 [AI로 초안 쓰기]를 누를 때 작업 초안과 최신 확정본 사이에 바뀐 조문을 Gemini API로 보내 개정 사유 초안을 만들며, 서비스에는 저장하지 않습니다. 또 기관이 &lsquo;규정 질문 답변&rsquo;을 켠 경우, 직원이 [물어보기]의 &lsquo;우리 규정&rsquo;에서 질문하면 질문과 그 직원이 볼 수 있는 시행 중인 규정 조문을 Gemini API로 보내 답을 만들며, 질문·답은 저장하지 않습니다. 기관이 &lsquo;AI 원문 정리&rsquo;를 켠 경우에는 편집 담당자가 가져오기 화면에서 [AI로 줄 정리]를 누를 때 붙여 넣은 규정 원문을 Gemini API로 보내 줄바꿈을 정리하고, 분석 오류가 남았을 때 [AI에게 번호 정리 맡기기]를 누르면 오류가 난 조의 원문 줄을 Gemini API로 보내 번호 단계를 고르게 하며, 어느 쪽이든 저장하지 않습니다. 기관이 &lsquo;법령 대조 점검&rsquo;을 켠 경우에는 편집 담당자가 규정 보기에서 [법령 대조 점검]을 누를 때 그 버전의 규정 조문(편집 화면에서 누르면 작업 초안 조문)과 법제처에서 받은 법령 조문을 Gemini API로 보내 비교하며, 저장하지 않습니다. 기관이 &lsquo;AI와 상의&rsquo;를 켠 경우에는 편집 담당자가 편집 화면의 [AI와 상의]에서 물을 때 질문과 작업 초안 조문을 Gemini API로 보내 답과 제안을 만들며, 질문·답은 저장하지 않습니다. 가져오기에서 옛 한글 파일(.hwp)이나 PDF를 열면 파일을 서비스 서버로 보내 글과 표를 읽고 곧바로 버리며 저장하지 않습니다(외부 AI로 보내지 않음). 사용법 도우미에 입력한 질문은 답을 만들기 위해 Gemini API로 보내며, 서비스에는 저장하지 않습니다(질문에 개인정보를 적지 마십시오). 다만 위 기능 가운데 &lsquo;AI 개정 요약 초안&rsquo;·&lsquo;법령 대조 점검&rsquo;·&lsquo;AI와 상의&rsquo;는 Gemini API 대신 Anthropic Claude API로 먼저 보내며, Claude가 답하지 못하거나 서비스 운영자가 그 기능에 Gemini를 쓰도록 정한 경우에는 같은 내용을 Gemini API로 보냅니다. 어느 쪽이든 저장하지 않습니다. Anthropic Claude API는 미국에 소재한 Anthropic, PBC가 운영하므로 처리 과정에서 국외로 이전됩니다.
                </p>
            </Article>

            <Article title="제4조 (데이터 소유권 및 보존)">
                <div className="rounded-xl border border-accent-200 dark:border-accent-800 bg-accent-50 dark:bg-accent-900/20 px-4 py-3">
                    <p className="mb-2 font-medium text-accent-800 dark:text-accent-200">데이터 소유</p>
                    <p className="text-xs text-accent-700 dark:text-accent-300">
                        서비스 내 규정 본문과 개정 이력은 <strong>해당 기관의 소유</strong>입니다. 기관을 삭제하면 해당 기관의 데이터는{' '}
                        <strong>제8조(개인정보의 파기)</strong>에 따라 파기됩니다.
                    </p>
                </div>
                <ul className="ml-2 list-inside list-disc space-y-1">
                    <li>기관 삭제를 요청하지 않는 한 규정과 개정 이력은 유지됩니다.</li>
                    <li>확정된 개정 이력은 연혁 조회를 위해 삭제하지 않고 보존합니다.</li>
                </ul>
            </Article>

            <Article title="제5조 (개인정보의 제3자 제공)">
                <p>서비스는 이용자의 개인정보를 제3자에게 제공하지 않습니다. 다만, 법령에 의한 요청이 있는 경우 관련 법률에 따라 제공될 수 있습니다.</p>
                <p className="text-xs">
                    단, 서비스 운영에 필요한 범위에서 <strong>제6조</strong>와 같이 개인정보 처리업무를 외부에 위탁하고 있습니다. 위탁은 서비스 제공을
                    위해 처리를 대행하게 하는 것으로, 수탁자가 자신의 목적으로 이용하는 제3자 제공과는 구분됩니다.
                </p>
            </Article>

            <Article title="제6조 (개인정보 처리업무의 위탁)">
                <p>서비스는 원활한 운영을 위하여 다음과 같이 개인정보 처리업무를 위탁하고 있습니다.</p>
                <p className="text-xs">
                    본 조의 위탁은 <strong>수탁자인 서비스 제공자가 업무 수행을 위해 다시 위탁하는 것</strong>이므로, 개인정보처리자인 기관의 관점에서
                    아래 사업자는 <strong>재수탁자</strong>에 해당합니다. 재위탁의 조건은 이용약관 제9조 ④에 정하고 있습니다.
                </p>
                <ul className="divide-y divide-surface-100 dark:divide-surface-800 overflow-hidden rounded-xl border border-surface-200 dark:border-surface-700">
                    {PROCESSORS.map((p) => (
                        <li key={`${p.name}-${p.task}`} className="space-y-1.5 bg-surface-50 dark:bg-surface-950 p-4">
                            <p className="font-medium text-surface-700 dark:text-surface-200">{p.name}</p>
                            <p className="text-xs">
                                <span className="text-surface-500 dark:text-surface-400">위탁 업무 · </span>
                                {p.task}
                            </p>
                            <p className="text-xs">
                                <span className="text-surface-500 dark:text-surface-400">처리 항목 · </span>
                                {p.items}
                            </p>
                        </li>
                    ))}
                </ul>
                <ul className="ml-2 list-inside list-disc space-y-1 text-xs">
                    <li>
                        카카오 알림톡은 카페24 주식회사가 제공하는 호스팅 환경의 중계 서버를 거쳐 (주)알리고로 전달되며, 최종 발송은 카카오톡을 통해
                        이루어집니다.
                    </li>
                    <li>위탁 업무의 내용이나 수탁자가 변경될 경우 본 개인정보 처리방침을 통해 지체 없이 공개합니다.</li>
                </ul>
            </Article>

            <Article title="제7조 (개인정보의 국외 이전)">
                <p>제6조의 수탁자 중 다음 사업자는 국외에 소재하므로, 위탁 업무 수행 과정에서 개인정보가 국외로 이전됩니다.</p>
                <ul className="divide-y divide-surface-100 dark:divide-surface-800 overflow-hidden rounded-xl border border-surface-200 dark:border-surface-700">
                    {OVERSEAS_PROCESSORS.map((p) => (
                        <li key={`overseas-${p.name}`} className="space-y-1.5 bg-surface-50 dark:bg-surface-950 p-4">
                            <p className="flex flex-wrap items-center gap-x-2 gap-y-1 font-medium text-surface-700 dark:text-surface-200">
                                <span>{p.name}</span>
                                <span className="rounded-md bg-surface-200 dark:bg-surface-700 px-1.5 py-0.5 text-[11px] font-normal text-surface-600 dark:text-surface-300">{p.country}</span>
                            </p>
                            <p className="text-xs">
                                <span className="text-surface-500 dark:text-surface-400">이전 항목 · </span>
                                {p.items}
                            </p>
                            <p className="text-xs">
                                <span className="text-surface-500 dark:text-surface-400">이용 목적 · </span>
                                {p.task}
                            </p>
                            <p className="break-all text-xs">
                                <span className="text-surface-500 dark:text-surface-400">문의처 · </span>
                                {p.contact}
                            </p>
                        </li>
                    ))}
                </ul>
                <p className="font-medium text-surface-700 dark:text-surface-200">이전 시기 및 방법</p>
                <ul className="ml-2 list-inside list-disc space-y-1 text-xs">
                    <li>해당 기능을 이용하는 시점에 정보통신망을 통해 암호화(HTTPS/TLS) 전송됩니다.</li>
                    <li>
                        데이터베이스(Firestore)·파일 저장소(Cloud Storage)·서버 기능(Cloud Functions)은 Google Cloud의{' '}
                        <strong>서울(asia-northeast3) 리전</strong>에서 운영되나, 운영 주체가 미국 법인이므로 국외 이전에 해당합니다.
                    </li>
                    <li>Gemini API를 통한 증빙서류 판별, 사용법 도우미 답변 생성, AI 개정 요약 초안·규정 질문 답변·AI 원문 정리·법령 대조 점검·AI와 상의(기관이 켠 경우)는 Google의 해외 처리 시설에서 이루어질 수 있습니다.</li>
                    <li>Claude API를 통한 AI 개정 요약 초안·법령 대조 점검·AI와 상의(기관이 켠 경우)는 Anthropic의 해외 처리 시설에서 이루어질 수 있습니다.</li>
                </ul>
                <p className="font-medium text-surface-700 dark:text-surface-200">보유 및 이용 기간</p>
                <p className="text-xs">위탁 목적 달성 시까지 보유하며, 회원 탈퇴 또는 기관 삭제 시 제8조에 따라 파기합니다.</p>
                <div className="rounded-xl border border-primary-200 dark:border-primary-800 bg-primary-50 dark:bg-primary-900/30 px-4 py-3">
                    <p className="mb-2 font-medium text-primary-800 dark:text-primary-200">국외 이전 거부 방법 및 절차</p>
                    <ul className="ml-2 list-inside list-disc space-y-1 text-xs text-primary-700 dark:text-primary-300">
                        <li>제11조의 개인정보 보호책임자에게 국외 이전 거부를 요청할 수 있습니다.</li>
                        <li>
                            인증·데이터 저장(Firebase·Google Cloud), 기관 심사(Gemini), 안내 메일 발송(Gmail), 운영자 알림(Discord), 오류
                            모니터링(Sentry)은 서비스 제공에 필수적이어서 개별 거부가 어렵습니다. 거부하시는 경우 서비스 이용이 불가하며 계정 삭제로
                            처리됩니다.
                        </li>
                    </ul>
                </div>
            </Article>

            <Article title="제8조 (개인정보의 파기)">
                <ul className="ml-2 list-inside list-disc space-y-1">
                    <li>
                        기관을 삭제(해지)하면 30일 동안은 복구할 수 있도록 보관하고, <strong>30일이 지나면</strong> 규정 본문·개정 이력, 소속 사용자
                        정보, 의견과 첨부 사진, 증빙서류 사본, 승인 공문 파일 등 <strong>해당 기관의 데이터를 자동으로 파기</strong>합니다. 승인 공문은 그 전에도 기관관리자나 올린 사람이 지울 수 있습니다. 파기한 데이터는 되돌릴 수
                        없습니다.
                    </li>
                    <li>
                        접속기록(접속 일시·접속지 IP·접속 환경·수행 업무)은 「개인정보의 안전성 확보조치 기준」에 따라 <strong>1년간 보관</strong>한 뒤
                        자동으로 삭제합니다. 기관 데이터를 파기한 사실도 접속기록으로 남습니다.
                    </li>
                    <li>
                        {/* 실제 설정: Firestore 관리형 주간 백업(토요일) retention 98일 / Storage 버킷 soft delete 7일 — 설정을 바꾸면 이 문구도 바꾼다 */}
                        장애 복구용 백업: 장애나 데이터 손상에 대비해 데이터베이스 전체를 <strong>매주 1회 백업하고, 각 백업은 98일간 보관</strong>한 뒤
                        자동으로 삭제합니다(Google Cloud 서울 리전). 백업은 서비스 전체를 한 번에 보관하므로, 파기한 기관의 데이터도 이 기간 동안 백업
                        안에 남을 수 있습니다. 백업은 장애 복구에만 쓰며, 백업으로 복구하더라도 이미 파기한 기관의 데이터는 다시 파기합니다. 증빙서류
                        사본과 의견 첨부 사진 같은 파일은 백업하지 않으며, 삭제한 파일은 실수 복구를 위해 <strong>7일간 보관</strong>된 뒤 완전히
                        삭제됩니다.
                    </li>
                </ul>
            </Article>

            <Article title="제9조 (이용자의 권리)">
                <ul className="ml-2 list-inside list-disc space-y-1">
                    <li>이용자는 자신의 개인정보 열람, 정정, 삭제를 요청할 수 있습니다.</li>
                    <li>
                        개인정보처리자는 소속 기관이므로, 열람·정정·삭제 요구는 <strong>소속 기관의 관리자</strong>에게 먼저 요청해 주십시오. 서비스
                        제공자는 기관의 처리에 필요한 기술적 협조를 제공합니다.
                    </li>
                    <li>기관 관리자는 소속 직원의 정보와 권한을 관리할 수 있습니다.</li>
                    <li>기관을 통한 처리가 어려운 경우 또는 서비스 제공자의 처리 자체에 관한 문의는 제11조의 연락처로 접수할 수 있습니다.</li>
                </ul>
            </Article>

            <Article title="제10조 (개인정보 보호 조치)">
                <ul className="ml-2 list-inside list-disc space-y-1">
                    <li>모든 데이터 전송은 HTTPS(SSL/TLS)로 암호화됩니다.</li>
                    <li>Firebase 보안 규칙을 통해 기관 간 데이터가 격리됩니다.</li>
                    <li>역할 기반 접근 제어(시스템 관리자, 기관 관리자, 직원)와 규정별 편집자 지정으로 권한을 관리합니다.</li>
                    <li>증빙서류 사본은 영구 공개 주소 없이 저장하고, 시스템 관리자에게만 짧은 시간 유효한 열람 주소를 발급합니다.</li>
                </ul>
            </Article>

            <Article title="제11조 (개인정보 보호책임자)">
                <p>
                    서비스 제공자는 수탁자로서 개인정보 처리에 관한 업무를 총괄하고 이용자의 문의·불만·피해 구제에 협조하기 위하여 아래와 같이
                    개인정보 보호책임자를 지정하고 있습니다. 소속 기관의 개인정보 보호책임자는 각 기관이 별도로 지정·공개합니다.
                </p>
                {/* TODO(법무 검토): 운영 주체·책임자·연락처 확인 */}
                <div className="space-y-1 rounded-xl bg-surface-50 dark:bg-surface-950 p-4 text-xs">
                    <p>
                        <span className="text-surface-500 dark:text-surface-400">운영 주체 · </span>소셜프리즘
                    </p>
                    <p>
                        <span className="text-surface-500 dark:text-surface-400">개인정보 보호책임자 · </span>김종원
                    </p>
                    <p className="break-all">
                        <span className="text-surface-500 dark:text-surface-400">연락처 · </span>ehsheh@gmail.com
                    </p>
                </div>
                <p className="text-xs">
                    개인정보 침해로 인한 상담·신고는 개인정보침해신고센터(privacy.kisa.or.kr, 국번없이 118), 개인정보 분쟁조정위원회(kopico.go.kr,
                    1833-6972)에도 문의하실 수 있습니다.
                </p>
            </Article>

            <footer className="space-y-2 border-t border-surface-100 dark:border-surface-800 pt-4 text-center text-xs text-surface-500 dark:text-surface-400">
                <p>본 개인정보 처리방침은 {EFFECTIVE_DATE}부터 시행됩니다.</p>
                {/* 지난 개정의 날짜는 고정 문자열로 남긴다 — EFFECTIVE_DATE로 쓰면 다음 개정 때 과거 내용이 새 날짜로 바뀐다 */}
                <p>개정 이력 · {EFFECTIVE_DATE} 최초 시행</p>
            </footer>
        </LegalDocLayout>
    );
}
