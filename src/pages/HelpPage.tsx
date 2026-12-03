/**
 * 사용 안내 (/app/help) — 처음 쓰는 사람을 위한 설명서. 기관 사용자 누구나 연다.
 *
 * 화면을 덮는 튜토리얼 대신, 필요한 순간 화면 안의 '사용법' 링크(#editor 등)로 이 페이지의 해당 부분을 연다.
 * 순서: 처음 알아 둘 개념 → 직원 → 편집 담당자 → 기관관리자 → 자주 묻는 질문.
 * 화면의 버튼·탭 이름이 바뀌면 이 글도 함께 고친다.
 */
import { useEffect, type ReactNode } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { useAuth } from '../hooks/useAuth';
import { PageHeader } from '../components/common/ui';
import { PracticeStartButton } from '../components/regulation/Practice';
import { FlowDiagram, Shot, TimelineDiagram } from '../components/help/HelpVisuals';
import { openHelpChat } from '../components/help/HelpChat';

const SECTIONS = [
    { id: 'concepts', title: '처음 알아 둘 개념' },
    { id: 'staff', title: '직원: 규정 찾아보기' },
    { id: 'editor', title: '편집 담당자: 규정 고치고 확정하기' },
    { id: 'admin', title: '기관관리자: 처음 설정과 관리' },
    { id: 'faq', title: '자주 묻는 질문' },
] as const;

function Section({ id, title, children }: { id: string; title: string; children: ReactNode }) {
    return (
        <section id={id} className="scroll-mt-20 rounded-2xl border border-surface-200 bg-white p-5 dark:border-surface-700 dark:bg-surface-900 sm:p-6" aria-labelledby={`${id}-title`}>
            <h2 id={`${id}-title`} className="mb-4 text-lg font-bold text-surface-900 dark:text-surface-100">
                {title}
            </h2>
            <div className="space-y-4 text-[15px] leading-relaxed text-surface-700 dark:text-surface-300">{children}</div>
        </section>
    );
}

const H3 = ({ children }: { children: ReactNode }) => <h3 className="font-semibold text-surface-900 dark:text-surface-100">{children}</h3>;
const Ol = ({ children }: { children: ReactNode }) => <ol className="ml-5 list-decimal space-y-1.5">{children}</ol>;
const Ul = ({ children }: { children: ReactNode }) => <ul className="ml-5 list-disc space-y-1.5">{children}</ul>;
/** 화면에 보이는 버튼·탭 이름 */
const B = ({ children }: { children: ReactNode }) => <span className="font-semibold text-surface-900 dark:text-surface-100">{children}</span>;

function Faq({ q, children }: { q: string; children: ReactNode }) {
    return (
        <details className="group rounded-xl border border-surface-200 px-4 py-3 dark:border-surface-700">
            <summary className="cursor-pointer font-semibold text-surface-900 marker:text-surface-400 dark:text-surface-100">{q}</summary>
            <div className="mt-2 space-y-2">{children}</div>
        </details>
    );
}

export default function HelpPage() {
    const { isAdmin, orgId } = useAuth();
    const { hash } = useLocation();

    // 다른 화면의 '사용법' 링크(#editor 등)로 들어오면 그 부분으로 이동한다
    useEffect(() => {
        if (!hash) return;
        document.getElementById(hash.slice(1))?.scrollIntoView({ block: 'start' });
    }, [hash]);

    return (
        <div className="max-w-3xl">
            <PageHeader title="사용 안내" subtitle="운영규정 관리를 처음 쓰는 분을 위한 설명서입니다. 필요한 부분만 골라 읽으세요." />

            {orgId && (
                <div className="mb-5 flex flex-wrap items-center gap-3 rounded-2xl border border-amber-300 bg-amber-50 p-4 dark:border-amber-700/60 dark:bg-amber-900/15">
                    <div className="min-w-0 flex-1">
                        <p className="font-semibold text-amber-900 dark:text-amber-200">읽기보다 직접 해 보는 게 빠릅니다</p>
                        <p className="text-sm text-amber-900/80 dark:text-amber-200/80">
                            연습용 규정을 만들어 가져오기 → 고치기 → 확정 → 개정 → 비교까지 따라 해 보세요. 나에게만 보이고, 실제 규정에 영향이 없으며, 30일 뒤 자동으로
                            지워집니다.
                        </p>
                    </div>
                    <PracticeStartButton orgId={orgId} className="btn-primary" />
                </div>
            )}
            {orgId && (
                <div className="mb-5 flex flex-wrap items-center gap-3 rounded-2xl border border-primary-200 bg-primary-50 p-4 dark:border-primary-800 dark:bg-primary-900/20">
                    <div className="min-w-0 flex-1">
                        <p className="font-semibold text-primary-900 dark:text-primary-100">찾는 내용이 없으면 물어보세요</p>
                        <p className="text-sm text-primary-900/80 dark:text-primary-100/80">사용법 도우미가 이 설명서 내용으로 답합니다. 어느 화면에서나 오른쪽 아래 &lsquo;사용법 묻기&rsquo; 버튼으로도 열 수 있습니다.</p>
                    </div>
                    <button type="button" className="btn-secondary" onClick={openHelpChat}>
                        사용법 묻기
                    </button>
                </div>
            )}

            <nav aria-label="사용 안내 목차" className="mb-5 flex flex-wrap gap-2">
                {SECTIONS.map((s) => (
                    <a key={s.id} href={`#${s.id}`} className="btn-secondary btn-sm">
                        {s.title}
                    </a>
                ))}
            </nav>

            <div className="space-y-5">
                <Section id="concepts" title="처음 알아 둘 개념">
                    <p>이 시스템은 규정을 <b>버전으로 쌓아</b> 관리합니다. 아래 다섯 가지만 알면 대부분의 화면이 이해됩니다.</p>
                    <dl className="grid gap-3 sm:grid-cols-[9rem_minmax(0,1fr)]">
                        <dt className="font-semibold text-surface-900 dark:text-surface-100">작업 초안</dt>
                        <dd>편집 중인 내용입니다. 몇 번을 저장해도 공식 규정은 바뀌지 않습니다.</dd>
                        <dt className="font-semibold text-surface-900 dark:text-surface-100">확정본</dt>
                        <dd>
                            결재·의결을 마친 공식 규정입니다. 확정할 때마다 <b>v1.0 → v1.1 → v1.2</b>처럼 버전이 쌓이고, 확정본은 고치거나 지울 수 없습니다(바꾸려면
                            새로 개정합니다).
                        </dd>
                        <dt className="font-semibold text-surface-900 dark:text-surface-100">시행일·판</dt>
                        <dd>
                            규정 보기는 처음에 <b>오늘 시행 중인 판(현행)</b>을 보여 줍니다. 시행일이 앞으로인 판은 판 목록에 <b>시행 예정</b>으로, 예전 판은 <b>지난 판</b>으로
                            보이고 눌러서 볼 수 있습니다. <b>날짜로 찾기</b>에 날짜를 넣으면 그날 시행 중이던 판이 보입니다.
                        </dd>
                        <dt className="font-semibold text-surface-900 dark:text-surface-100">기준본 이관·제정</dt>
                        <dd>
                            첫 확정은 둘 중 하나입니다. 이미 시행 중인 규정을 옮겨 오면 <b>기준본 이관</b>, 새로 만든 규정이면 <b>제정</b>입니다.
                        </dd>
                        <dt className="font-semibold text-surface-900 dark:text-surface-100">단순 정정</dt>
                        <dd>확정본의 오탈자·띄어쓰기만, 새 버전 없이 고칩니다. 뜻이 바뀌는 수정은 개정으로 합니다.</dd>
                    </dl>
                    <H3>일의 흐름</H3>
                    <FlowDiagram />
                    <H3>판과 시행일</H3>
                    <TimelineDiagram />
                </Section>

                <Section id="staff" title="직원: 규정 찾아보기">
                    <H3>규정 찾기</H3>
                    <Ul>
                        <li>
                            왼쪽 메뉴 <B>규정</B> 아래에 볼 수 있는 규정이 나옵니다. 규정 목록 화면의 <B>규정 전체에서 찾기</B>에 낱말(예: 출장비, 육아휴직)이나
                            조 번호를 넣으면 모든 규정에서 찾습니다.
                        </li>
                        <li>
                            폐지·보관한 규정이 있으면 규정 목록 위에 <B>사용 중</B>·<B>폐지 예정</B>·<B>폐지</B>·<B>보관</B>·<B>전체</B> 단추가 생깁니다. 단추를 고르면
                            그 상태의 규정만 보이고, 무엇이 다른지 한 줄 설명이 나옵니다. 왼쪽 메뉴에는 사용 중인 규정만 나옵니다.
                        </li>
                    </Ul>
                    <H3>규정 보기</H3>
                    <Ul>
                        <li>
                            <B>판</B>: 넓은 화면은 왼쪽 칸, 휴대폰은 위쪽 칸에서 고릅니다. 처음엔 현행 판이고, 현행 판이 없으면(모두 시행 전) 가장 최근 판을 안내와 함께
                            보여 줍니다. 시행 예정·지난 판을 고르면 본문 위에 그 사실을 알립니다. <B>날짜로 찾기</B>는 그날 시행 중이던 판을 보여 줍니다.
                        </li>
                        <li>
                            <B>바뀐 곳 표시</B>: 개정 판을 보면 그 판에서 바뀐 조문에 보라 줄과 <B>이 판에서 개정</B> 단추가 붙습니다. 누르면 바로 아래에 바꾸기 전·후와
                            개정 사유가 펼쳐지고, <B>개정이력에서 이 판 자세히 보기</B>로 이어집니다. 본문 위 확인란으로 끌 수 있습니다.
                        </li>
                        <li>
                            <B>목차</B>: 장·조를 누르면 그 위치로 이동합니다. <B>조문 찾기</B> 칸에 번호·제목·본문 낱말을 넣으면 이 규정 안에서 찾습니다.
                        </li>
                        <li>
                            <B>저장·인쇄 ▾</B>: 인쇄·PDF, HWPX(한글)·DOCX(워드)·TXT·HTML·MD 가운데 골라 내려받습니다. 기관이 켜 두었다면 Google 문서로도
                            엽니다.
                        </li>
                    </Ul>
                    <Shot
                        src="/help/view.jpg"
                        alt="규정 보기 화면"
                        items={[
                            <>
                                <B>날짜로 찾기</B> — 그날 시행 중이던 판을 보여 줍니다(판은 판 목록에서도 고릅니다).
                            </>,
                            <>
                                <B>목차</B> — 누르면 그 조문으로 이동합니다.
                            </>,
                            <>
                                <B>조문 찾기</B> — 이 규정 안에서 번호·제목·본문을 찾습니다.
                            </>,
                            <>
                                <B>저장·인쇄 ▾</B> — 인쇄하거나 한글·워드 등 파일로 받습니다.
                            </>,
                            <>
                                <B>개정하기</B> — 편집 권한이 있는 사람에게만 보입니다.
                            </>,
                        ]}
                    />
                    <H3>바뀐 내용 보기</H3>
                    <Ul>
                        <li>
                            <B>개정이력</B>: 버전마다 승인일·시행일·사유와 바뀐 조문을 봅니다.
                        </li>
                        <li>
                            <B>신구대비</B>: 두 버전을 골라 현행·개정안을 나란히 비교합니다.
                        </li>
                    </Ul>
                    <Shot
                        src="/help/history.jpg"
                        alt="개정이력 화면"
                        items={[
                            <>버전을 고르면 오른쪽에 승인일·시행일·사유와 바뀐 조문이 나옵니다.</>,
                            <>
                                <B>이 버전으로 초안 복원</B> — 예전 버전 내용으로 되돌리는 개정을 준비할 때(편집 권한자).
                            </>,
                        ]}
                    />
                    <p className="text-sm text-surface-500 dark:text-surface-400">
                        불편한 점이나 오류는 왼쪽 아래 <B>의견 보내기</B>(기관관리자는 <B>설정</B>)로 운영자에게 알려 주세요. 화면 캡처를 3장까지 붙일 수 있습니다.
                    </p>
                </Section>

                <Section id="editor" title="편집 담당자: 규정 고치고 확정하기">
                    <p>
                        기관관리자와, 규정별로 지정된 편집 담당자에게는 규정 화면 오른쪽 위에 <B>개정하기</B> 버튼이 보입니다. 누르면 편집 화면으로 가고, 위쪽 작업 탭에서 순서대로 진행합니다: ① 초안 작성(<B>규정 편집</B>·<B>가져오기</B>) → ② 결재용 대비표(<B>신구대비</B>) → ③ 확정(<B>검토·확정</B>). 확정 뒤 오탈자는 <B>단순 정정</B>. 다 했으면 오른쪽 위 <B>← 규정 보기</B>로 돌아갑니다. 휴대폰·태블릿처럼 좁은 화면에서는 작업 탭 대신 <B>개정 작업</B> 칸을 눌러 단계를 고릅니다.
                    </p>
                    <H3>처음 등록: 이미 쓰고 있는 규정 옮겨 오기</H3>
                    <Ol>
                        <li>
                            규정 목록에서 <B>+ 새 규정</B>을 눌러 이름을 정합니다.
                        </li>
                        <li>
                            <B>가져오기</B>에 한글 파일의 규정 본문을 복사해 붙여넣거나, <B>파일 열기</B>로 TXT·HWP·HWPX·DOCX·PDF 파일을 엽니다. 장·조·항·호와 부칙이 자동으로
                            나뉩니다(분석은 브라우저 안에서만 하고 외부로 보내지 않습니다). 한글(HWP·HWPX)·워드(DOCX) 파일을 열면 별표의 표가 표 그대로
                            들어옵니다. PDF도 표까지 읽지만(옛 한글처럼 서버에서 읽고 저장하지 않음) 줄바꿈·띄어쓰기·표의 칸 나눔이 원본과 다를 수 있어, 원본
                            한글·워드 파일이 있으면 그쪽을 쓰세요(스캔한 PDF는 글자가 없어 읽지 못합니다). 맨 위 제목 줄은 '제외'를 고르면 됩니다.
                        </li>
                        <li>
                            규정집처럼 규정 여러 개가 한 파일에 들어 있으면 <B>규정 n개가 함께 들어 있는 것 같습니다</B> 안내가 뜹니다. 나뉜 곳과 이름을 확인하고
                            <B>나머지 n개를 새 규정으로 만들기</B>(기관관리자)를 누르면, 첫 규정은 이 화면에 남고 나머지는 규정마다 새로 만들어집니다. 오류가 없는
                            규정은 초안까지 들어가고, 오류가 있는 규정은 그 규정의 가져오기 화면에 원문이 넘어가 있으니 고쳐서 반영하세요. 확정은 규정마다 따로 합니다.
                            맨 앞에 목차가 있으면 그 규정 이름으로 나누고 표지·목차는 빼므로, 규정집의 목차 쪽까지 함께 넣는 것이 좋습니다.
                        </li>
                        <li>
                            분석 결과의 오류·경고를 확인하고 <B>기존 초안과 비교하기</B> → <B>초안에 반영</B>. 고칠 수 있는 오류 옆에는 <B>앞 줄에 이어 붙이기</B>·<B>이
                            줄 지우기</B>·<B>제목 넣기</B> 단추가 있어 원문 칸을 바로 고칩니다(고친 직후 <B>되돌리기</B>). 그림도 줄여서 그림이 있던 자리 바로 앞 조문의 비고에
                            붙고, 넣지 못한 그림(EMF·WMF 형식 등)은 경고로 알려 줍니다. 그림은 <B>규정 편집</B>의 비고 칸에서 넣거나 뺄 수 있습니다. 분석 결과 아래 <B>형식 확인</B>은 번호가 건너뛴
                            곳, 없는 조를 가리키는 인용, ①과 (1)처럼 섞인 번호 꼴, 부칙 시행일이 없는 곳을 알려 줍니다. 원문은 고치지 않으니, 옮기다 생긴 잘못만 원문
                            칸에서 고치고 원래 규정의 문제는 확정한 뒤 <B>개정하기</B>로 다듬으세요.
                        </li>
                        <li>
                            <B>규정 편집</B>에서 잘못 나뉜 조문을 고칩니다.
                        </li>
                        <li>
                            <B>검토·확정</B>에서 <B>기준본 이관</B>을 고르고, 승인일·시행일·원본 출처를 넣은 뒤 원본과 대조했다고 체크하고 <B>기준본 등록</B>.
                        </li>
                    </Ol>
                    <Shot
                        src="/help/import.jpg"
                        alt="가져오기 화면"
                        items={[
                            <>한글 파일의 규정 본문을 복사해 붙여넣습니다.</>,
                            <>장·조·항·부칙이 자동으로 나뉜 결과를 확인합니다.</>,
                            <>
                                <B>기존 초안과 비교하기</B>로 무엇이 들어갈지 봅니다.
                            </>,
                            <>
                                <B>초안에 반영</B>을 누르면 작업 초안에 들어갑니다.
                            </>,
                        ]}
                    />
                    <H3>개정하기</H3>
                    <Ol>
                        <li>
                            <B>규정 편집</B>에서 조문을 고르거나 <B>새 조항</B>으로 추가하고 <B>초안 저장</B>. 확정 전에는 공식 규정이 바뀌지 않으며, [개정하기] 버튼과 작업
                            탭의 검토·확정에 '확정 대기'가 표시됩니다. 목록 위 <B>전체 보기</B>를 누르면 저장한 초안 전체를 규정 보기 모양으로 이어 읽을 수 있고,
                            조문을 누르면 그 조문을 고칩니다.
                        </li>
                        <li>
                            <B>신구대비</B>에서 개정안을 <b>작업 초안</b>으로 고르면 결재·이사회에 올릴 신구조문대비표를 만들 수 있습니다(HWPX 가로 표).
                        </li>
                        <li>
                            승인을 받은 뒤 <B>검토·확정</B> → <B>변경사항 비교하기</B>로 바뀐 것만 확인하고, 승인일·시행일·개정 사유·승인 근거를 넣어{' '}
                            <B>개정 확정</B>.
                        </li>
                    </Ol>
                    <Shot
                        src="/help/edit.jpg"
                        alt="규정 편집 화면"
                        items={[
                            <>고칠 조문을 고릅니다.</>,
                            <>
                                <B>새 조항</B>으로 조문을 추가합니다.
                            </>,
                            <>본문을 고칩니다.</>,
                            <>
                                <B>초안 저장</B> — 작업 탭의 검토·확정에 &lsquo;확정 대기&rsquo;가 표시됩니다.
                            </>,
                            <>
                                줄 옆 <B>⋯</B>(또는 마우스 오른쪽 버튼) — 그 줄에서 하위 항·다음 조를 추가하거나 초안에서 삭제합니다.
                            </>,
                        ]}
                    />
                    <H3>AI와 상의 (기관이 켰을 때)</H3>
                    <Ul>
                        <li>
                            <B>규정 편집</B>의 작업 초안 목록 위(전체 보기 옆) <B>AI와 상의</B>를 누르면 오른쪽 칸 맨 위에 창이 열립니다. 조문을 열어 두었어도 늘 그 자리에 있고, 한 조문만 다듬으려면 편집 칸 위 <B>이 조문 AI와 상의</B>를 누릅니다. &ldquo;빠진 조항이나 꼭 넣어야 할 내용이
                            있나요?&rdquo; 같은 추천 질문을 누르거나 직접 물으면, AI가 작업 초안을 보고 답하고 근거 조문을 보여 줍니다. 처음 만드는 규정이라 초안이 비어
                            있으면 <B>목차(장·조) 만들기</B>와 &ldquo;처음 만들 때 꼭 정해야 할 것과 주의할 점은 무엇인가요?&rdquo;가 나옵니다.
                        </li>
                        <li>
                            제안은 <B>초안에 넣기</B>(바로 저장)·<B>고쳐서 넣기</B>(편집 칸에 채워 열기)·<B>건너뛰기</B> 가운데 고릅니다. 제안이 여러 개면{' '}
                            제안 위 파란 띠의 <B>남은 제안 n개 모두 넣기</B>로 차례로 넣을 수 있고(제안이 많으면 맨 아래에도 있음), 새 장과 그 아래 조를 함께 제안하면 장을 먼저 넣어야 조가 그 아래로 들어갑니다. 누르기 전에는
                            초안에 들어가지 않고, 넣은 내용도 확정 전까지는 공식 규정이 아닙니다. &lsquo;○일&rsquo;처럼 비워 둔 곳은 기관에 맞게 채우세요.
                        </li>
                        <li>
                            법령과 맞는지는 AI 기억으로 답하지 않고, <B>작업 초안 법령 대조 점검</B>으로 법제처 현행 조문과 비교하게 안내합니다. 초안 조문과 질문이
                            Google Gemini 또는 Anthropic Claude로 전송되며 저장하지 않습니다. AI 답은 참고용이고, 징계·임금·해고는 전문가 검토를 권합니다.
                        </li>
                        <li>
                            처음 만드는 규정이면 <B>목차(장·조) 만들기</B>로 장과 조 제목을 먼저 받아, 넣을 것만 골라 <B>고른 목차 넣기</B>. 그다음 장마다{' '}
                            <B>제N장 ○○ 채우기</B>를 누르면 그 장의 빈 조문 본문을 채우는 제안이 나옵니다(목차는 10~20초, 장 채우기는 20초 안팎).
                        </li>
                    </Ul>
                    <Shot
                        src="/help/compare.jpg"
                        alt="신구대비 화면"
                        items={[
                            <>
                                <B>현행</B>: 비교 기준 버전
                            </>,
                            <>
                                <B>개정안</B>: 확정 전이면 &lsquo;작업 초안&rsquo;을 고릅니다.
                            </>,
                            <>
                                <B>HWPX 저장</B> — 결재·이사회에 붙일 가로 표로 받습니다.
                            </>,
                            <>바뀐 줄이 붉은색(현행)·초록색(개정안)으로 표시됩니다.</>,
                        ]}
                    />
                    <Shot
                        src="/help/commit.jpg"
                        alt="검토·확정 화면"
                        items={[
                            <>
                                <B>변경사항 비교하기</B>로 바뀐 것만 확인합니다.
                            </>,
                            <>수정·신설·삭제된 조문 목록</>,
                            <>
                                <B>시행일</B> — 직전 버전의 시행일보다 뒤여야 합니다.
                            </>,
                            <>
                                사유·승인 근거를 넣고 <B>개정 확정</B>.
                            </>,
                        ]}
                    />
                    <H3>오탈자만 고칠 때</H3>
                    <p>
                        <B>단순 정정</B>에서 제목·본문·비고의 오탈자를 고칩니다. 버전·시행일은 그대로입니다.
                    </p>
                    <p className="rounded-xl bg-amber-50 p-3 text-sm text-amber-900 dark:bg-amber-900/20 dark:text-amber-200">
                        확정은 실제 결재·의결을 마친 뒤에만 하세요. 시스템은 승인 문서가 진짜인지 확인하지 않고, 확정본은 나중에 고치거나 지울 수 없습니다.
                    </p>
                </Section>

                <Section id="admin" title="기관관리자: 처음 설정과 관리">
                    <H3>처음 설정 순서</H3>
                    <Ol>
                        <li>
                            <B>설정</B>에서 관리자 이메일·전화번호를 확인하고, 출력 로고를 올립니다(파일 머리에 기관명과 함께 들어갑니다).
                        </li>
                        <li>
                            <B>직원 관리</B>에서 초대 코드(또는 초대 링크)를 직원에게 보냅니다. 이메일로 미리 등록해 두면 합류할 때 이름이 자동으로 채워집니다.
                        </li>
                        <li>지금 쓰는 규정을 하나씩 옮겨 옵니다(위 '처음 등록' 순서).</li>
                        <li>
                            규정마다 <B>관리·설정</B>에서 편집 담당자와 공개 범위를 정합니다.
                        </li>
                    </Ol>
                    <H3>규정별 관리·설정</H3>
                    <Ul>
                        <li>
                            <B>편집자</B>: 지정한 직원은 그 규정만 편집·확정·정정합니다. 기관관리자는 지정하지 않아도 모두 편집합니다.
                        </li>
                        <li>
                            <B>공개 범위</B>: 전체 직원 또는 지정한 직원만. 지정하지 않은 직원에게는 목록·검색에서도 보이지 않습니다.
                        </li>
                        <li>
                            <B>보관</B>: 목록 정리용입니다(읽기 전용, 언제든 되돌릴 수 있음, 효력과 무관). <B>삭제</B>는 확정본이 없는 규정만 이름을 입력해 할 수 있습니다.
                        </li>
                        <li>
                            <B>규정 폐지</B>: 이사회 의결 등으로 규정을 없앨 때 의결일·폐지일·사유·승인 근거(·대신할 규정)를 넣어 확정합니다. 폐지일부터 효력이 없고,
                            그 전 날짜로 조회하면 예전 규정이 그대로 보입니다. 폐지일 전에는 취소할 수 있고, 지나면 되돌리지 않습니다(다시 필요하면 새로 제정).
                            폐지가 정해지면 편집할 수 없고, 개정이력에 폐지 기록이 남습니다.
                        </li>
                    </Ul>
                    <Shot
                        src="/help/settings.jpg"
                        alt="관리·설정 화면"
                        items={[
                            <>
                                <B>편집자</B> — 이 규정을 고치고 확정할 직원
                            </>,
                            <>
                                <B>공개 범위</B> — 전체 직원 또는 지정한 직원만
                            </>,
                            <>
                                <B>보관</B> — 더 쓰지 않는 규정 정리(되돌릴 수 있음)
                            </>,
                        ]}
                    />
                    <H3>정기 점검</H3>
                    <Ul>
                        <li>
                            <B>접속기록</B>을 한 달에 한 번 이상 확인하세요(개인정보 보호 기준). 로그인·직원 관리·규정 확정·파일 저장이 1년 동안 남고, CSV로 받아 점검
                            근거로 보관할 수 있습니다.
                        </li>
                        <li>
                            <B>통계</B>에서 기간별 개정 현황을 엑셀(CSV)·PDF로 받을 수 있습니다.
                        </li>
                        <li>
                            <B>법령 개정 확인</B>(대시보드, &lsquo;법령 대조 점검 (AI)&rsquo;을 켠 기관): 규정마다 가장 최근 확정한 판(시행 예정 판 포함)에 적힌 「법령」 제N조를 법제처 현행 조문과 맞춰 보고, 규정 승인
                            뒤 <B>개정</B>되거나 <B>삭제</B>된 조문, 법제처에서 <B>찾지 못한</B> 인용을 규정별로 보여 줍니다. 조문 번호를 누르면 그 규정의 인용한 곳으로
                            갑니다. AI를 쓰지 않고 법제처에는 법령 이름과 조문 번호만 보냅니다. 법 개정 소식을 들었을 때나 분기마다 눌러 보세요. 법령 이름 없이 내용만 적은
                            조항은 나오지 않으니 규정마다 <B>법령 대조</B> 점검을 함께 쓰세요.
                        </li>
                    </Ul>
                    <H3>설정 › 기능 사용</H3>
                    <p>
                        일부 기관만 쓰는 기능은 여기서 켭니다(모두 처음에는 꺼져 있음). <B>법령 대조 점검 (AI)</B>을 켜면 규정의 편집자·기관관리자가
                        규정 보기의 <B>법령 대조</B> 버튼으로 법령 이름을 적지 않은 조항까지 관련 법령의 현행 조문과 비교해, 법 기준에 어긋날 수 있는 곳을 짚어 볼 수 있습니다. 규정에 적힌 법령
                        조문이 없어졌거나 규정 승인 뒤 개정된 법령도 알려 줍니다(규정 조문이 Google
                        Gemini 또는 Anthropic Claude로 전송되며 저장하지 않습니다. 검토 참고용이며 법률 자문이 아닙니다). 점검 결과는 본문에도 표시됩니다 — 해당 조문 왼쪽의 색 줄과
                        &lsquo;어긋날 수 있음&rsquo;·&lsquo;확인 필요&rsquo;·&lsquo;법령 비교&rsquo; 버튼(누르면 자세히), 목차의 ⚖, 조문 번호 버튼으로 규정·법령 나란히
                        비교. <B>AI 원문 정리</B>를 켜면 가져오기에 <B>AI로 줄 정리</B>가 생겨 줄이 어긋난 원문을 줄바꿈만 정리합니다(글자는 바꾸지 않음, 원문이 Google
                        Gemini로 전송되며 저장하지 않습니다). <B>AI와 상의</B>를 켜면 규정 편집에서 작업 초안을 두고 AI에게 묻고 제안을 받습니다(위 &lsquo;AI와 상의&rsquo;
                        참고). <B>규정 질문 답변 (AI)</B>을 켜면 오른쪽 아래 버튼이{' '}
                        <B>물어보기</B>가 되고, &lsquo;우리 규정&rsquo; 탭에서 직원이 규정 내용을 물으면 시행 중인 규정에서 근거 조문을 찾아 답합니다(답 아래 근거
                        조문을 누르면 원문으로 이동, 질문과 조문이 Google Gemini로 전송되며 저장하지 않습니다). <B>AI 개정 요약 초안</B>을 켜면 검토·확정과 신구대비에{' '}
                        <B>AI로 초안 쓰기</B>가 생겨, 바뀐 조문을 보고 개정 사유·주요 개정 내용 초안을 써 줍니다(바뀐 조문이 Google Gemini 또는 Anthropic Claude로 전송되며 저장하지
                        않습니다. 초안은 꼭 확인해 고쳐 쓰세요). <B>Google 문서로 열기</B>를 켜면 규정·신구대비를 직원 각자의 Google 드라이브에 Google 문서로
                        만들 수 있습니다.
                    </p>
                    <H3>서비스 해지</H3>
                    <p>
                        <B>설정</B> 맨 아래에서 해지합니다. 30일 안에는 운영자에게 요청해 되돌릴 수 있고, 30일이 지나면 규정·이력·직원 정보가 모두 파기됩니다.
                        필요한 규정은 해지 전에 파일로 저장해 두세요.
                    </p>
                    {isAdmin && (
                        <p>
                            <Link to="/app/admin/dashboard" className="font-semibold text-primary-700 underline dark:text-primary-300">
                                대시보드의 '시작하기'
                            </Link>
                            에서 남은 단계를 확인할 수 있습니다.
                        </p>
                    )}
                </Section>

                <Section id="faq" title="자주 묻는 질문">
                    <div className="space-y-2">
                        <Faq q="규정 보기에 '시행 중인 판이 없습니다'라고 나와요">
                            <p>날짜로 찾은 날에 시행 중인 판이 없는 경우입니다(첫 판의 시행일 전). 날짜를 지우거나 판 목록에서 판을 고르면 보입니다.</p>
                        </Faq>
                        <Faq q="확정을 잘못했어요. 지울 수 있나요?">
                            <p>
                                확정본은 공식 기록이라 고치거나 지울 수 없습니다. 내용을 고쳐 <b>새로 개정 확정</b>하세요. 오탈자라면 <B>단순 정정</B>으로 고칩니다.
                                예전 버전 내용으로 되돌리려면 <B>개정이력</B>의 <B>이 버전으로 초안 복원</B> 후 다시 확정합니다.
                            </p>
                        </Faq>
                        <Faq q="확정본이 있는 규정은 왜 삭제할 수 없나요?">
                            <p>
                                개정 이력은 기관의 공식 기록이라 보존합니다. 의결로 없앤 규정은 <B>폐지</B>, 목록만 정리하려면 <B>보관</B>을 쓰세요. 확정본이 없는(초안만 있는)
                                규정은 삭제할 수 있습니다.
                            </p>
                        </Faq>
                        <Faq q="보관과 폐지는 무엇이 다른가요?">
                            <p>
                                보관은 목록 정리입니다. 언제든 보관을 해제할 수 있고 효력과는 상관없습니다. 폐지는 공식 결정입니다. 폐지일부터 효력이 없어지고, 폐지일·사유·
                                근거가 개정이력에 남으며, 폐지일이 지나면 되돌리지 않습니다. 폐지한 규정은 규정 목록 위의 <B>폐지</B> 단추로 모아 볼 수 있고, 폐지 전 날짜로 조회하면 그때
                                본문을 볼 수 있습니다.
                            </p>
                        </Faq>
                        <Faq q="가져오기에서 조문이 잘못 나뉘어요">
                            <p>
                                줄 첫머리가 '제3조(제목)', '①', '1.', '가.' 형식인지 확인하세요. 한 줄에 여러 조가 붙어 있거나 번호 앞에 다른 글자가 있으면 잘못 나뉠 수
                                있습니다. 기관관리자가 설정에서 <B>AI 원문 정리</B>를 켰다면 <B>AI로 줄 정리</B>를 눌러 보세요(글자는 바꾸지 않고 줄만 고칩니다).
                                반영한 뒤 <B>규정 편집</B>에서 하나씩 고쳐도 됩니다.
                            </p>
                        </Faq>
                        <Faq q="가져오기의 '형식 확인'은 무엇인가요?">
                            <p>
                                원문을 분석한 뒤 조 번호가 건너뛴 곳, 본문이 가리키는 조·항이 없는 곳, ①과 (1)처럼 번호 꼴이 섞인 곳, 부칙에 시행일이 없는 곳을 알려 줍니다.
                                가져오기는 승인된 규정을 그대로 옮기는 단계라 원문을 고치지 않습니다. 원문을 잘못 옮긴 것이면 입력 칸에서 고치고, 원래 규정이 그렇다면 그대로 들여와
                                확정한 뒤 <B>개정하기</B>에서 다듬으세요(AI를 쓰지 않고, 아무 데도 보내지 않습니다).
                            </p>
                        </Faq>
                        <Faq q="이미 만든 초안에 가져오기를 하면 어떻게 되나요?">
                            <p>
                                초안이 지워지지 않고, 같은 자리·같은 번호의 조문끼리 합쳐져 파일 내용으로 바뀝니다. 파일에 없는 조문은 그대로 남아서, 번호 체계가 다른 파일을 넣으면
                                두 규정이 섞일 수 있습니다. 반영 전에 <B>기존 초안과 비교하기</B>로 바뀌는 것을 확인하세요. 파일 원문으로 새로 시작하려면 새 규정을 만들어 거기에
                                가져오는 편이 깔끔합니다.
                            </p>
                        </Faq>
                        <Faq q="AI와 상의하며 규정을 만들 수 있나요?">
                            <p>
                                기관관리자가 설정 › 기능 사용에서 <B>AI와 상의</B>를 켜면, 규정 편집 화면의 <B>AI와 상의</B>에서 &ldquo;빠진 조항이 있나요?&rdquo;,
                                &ldquo;모호한 표현을 찾아 주세요&rdquo;처럼 물을 수 있습니다. AI는 작업 초안을 보고 답하며, 조문 고치기·새 조 추가를 제안합니다.
                                제안은 <B>초안에 넣기</B>를 눌러야 들어가고, <B>고쳐서 넣기</B>로 편집 폼에서 손본 뒤 저장해도 됩니다. 법령과 맞는지는 AI 기억으로 답하지 않고,
                                <B>법령 대조 점검</B>이 법제처 원문과 작업 초안을 비교합니다. AI 답은 참고용이며, 징계·임금 같은 내용은 전문가 검토를 권합니다.
                            </p>
                        </Faq>
                        <Faq q="'다른 화면에서 바뀌었습니다'라고 나와요">
                            <p>다른 사람이 같은 초안을 먼저 저장한 경우입니다. 안내의 '최신 내용 다시 불러오기'를 누르고 다시 고치세요.</p>
                        </Faq>
                        <Faq q="직원이 규정을 볼 수 없다고 해요">
                            <p>
                                ① 아직 확정본이 없거나 시행일 전인지 ② 그 규정의 공개 범위가 '지정한 직원만'인지 ③ 직원 관리에서 사용 중지된 계정인지 확인하세요.
                            </p>
                        </Faq>
                        <Faq q="시스템이 결재·의결이 진짜인지 확인하나요?">
                            <p>아니요. 승인 근거는 기록으로만 남습니다. 실제 결재·의결을 마친 뒤 확정하세요.</p>
                        </Faq>
                    </div>
                </Section>
            </div>
        </div>
    );
}
