/**
 * 오픈소스·자료 출처 — 서비스가 쓰는 오픈소스와 공공 자료의 출처를 밝힌다(2026-11-14).
 * 코드를 옮겨 오거나 그대로 쓰는 오픈소스는 저작권 표시와 라이선스를 적는다. 라이선스 전문은 저장소의 THIRD_PARTY_NOTICES.md.
 * 새 오픈소스를 들이거나 코드를 옮겨 오면 여기와 THIRD_PARTY_NOTICES.md를 함께 고친다.
 */
import { Article, LegalDocLayout } from '../../components/org/public';

interface Item {
    name: string;
    url: string;
    license: string;
    copyright?: string;
    use: string;
}

/** 코드를 옮겨 왔거나 기능의 중심으로 쓰는 것 */
const FEATURED: Item[] = [
    {
        name: 'kordoc',
        url: 'https://github.com/chrisryugj/kordoc',
        license: 'MIT',
        copyright: 'Copyright (c) 2026 chrisryugj',
        use: '가져오기에서 옛 한글 파일(.hwp)과 PDF의 글과 표를 읽습니다(서버에서 사용).',
    },
    {
        name: 'korean-law-mcp',
        url: 'https://github.com/chrisryugj/korean-law-mcp',
        license: 'MIT',
        copyright: 'Copyright (c) 2025 Chris',
        use: '법제처 OPEN API를 부르는 방식을 참고했고, 봇 차단 경로 복원과 조문 내용 펼치기 코드를 옮겨 와 법령 대조 점검에 씁니다.',
    },
];

/** 화면·서버를 만드는 데 쓰는 주요 오픈소스 */
const LIBRARIES: Item[] = [
    { name: 'React', url: 'https://github.com/facebook/react', license: 'MIT', use: '화면' },
    { name: 'React Router', url: 'https://github.com/remix-run/react-router', license: 'MIT', use: '화면 이동' },
    { name: 'Vite', url: 'https://github.com/vitejs/vite', license: 'MIT', use: '웹 빌드' },
    { name: 'Tailwind CSS', url: 'https://github.com/tailwindlabs/tailwindcss', license: 'MIT', use: '화면 스타일' },
    { name: 'Firebase JavaScript SDK', url: 'https://github.com/firebase/firebase-js-sdk', license: 'Apache-2.0', use: '로그인·데이터' },
    { name: 'Firebase Admin SDK', url: 'https://github.com/firebase/firebase-admin-node', license: 'Apache-2.0', use: '서버 데이터' },
    { name: 'Cloud Functions for Firebase SDK', url: 'https://github.com/firebase/firebase-functions', license: 'MIT', use: '서버 함수' },
    { name: 'Google Gen AI SDK', url: 'https://github.com/googleapis/js-genai', license: 'Apache-2.0', use: 'AI 기능(Gemini) 호출' },
    { name: 'docx', url: 'https://github.com/dolanmiu/docx', license: 'MIT', use: 'DOCX(워드) 저장' },
    { name: 'fflate', url: 'https://github.com/101arrowz/fflate', license: 'MIT', use: 'HWPX·DOCX 압축 읽기·쓰기' },
    { name: 'PDF.js', url: 'https://github.com/mozilla/pdf.js', license: 'Apache-2.0', use: 'PDF 읽기(서버, kordoc 안에서)' },
    { name: 'Recharts', url: 'https://github.com/recharts/recharts', license: 'MIT', use: '통계 그래프' },
    { name: 'Nodemailer', url: 'https://github.com/nodemailer/nodemailer', license: 'MIT-0', use: '안내 메일 발송' },
    { name: 'Sentry JavaScript SDK', url: 'https://github.com/getsentry/sentry-javascript', license: 'MIT', use: '서버 오류 기록' },
];

const link = 'underline underline-offset-2 text-primary-700 dark:text-primary-300';

export default function OpenSourcePage() {
    return (
        <LegalDocLayout title="오픈소스·자료 출처">
            <p className="text-sm leading-relaxed text-surface-600 dark:text-surface-300">
                운영규정 관리는 아래 오픈소스와 공공 자료의 도움을 받아 만들었습니다. 만들고 공개해 주신 분들께 감사드립니다. 각 오픈소스의 저작권은
                저작권자에게 있으며, 라이선스 전문은 각 저장소에서 볼 수 있습니다.
            </p>

            <Article title="코드를 옮겨 오거나 기능에 직접 쓰는 오픈소스">
                <ul className="space-y-3">
                    {FEATURED.map((it) => (
                        <li key={it.name}>
                            <a className={`font-semibold ${link}`} href={it.url} target="_blank" rel="noopener noreferrer">
                                {it.name}
                            </a>{' '}
                            <span className="badge-neutral">{it.license}</span>
                            <p className="mt-0.5">{it.use}</p>
                            {it.copyright && <p className="text-xs text-surface-500 dark:text-surface-400">{it.copyright}</p>}
                        </li>
                    ))}
                </ul>
            </Article>

            <Article title="공공 자료">
                <p>
                    <a className={`font-semibold ${link}`} href="https://open.law.go.kr/" target="_blank" rel="noopener noreferrer">
                        법제처 국가법령정보센터 OPEN API
                    </a>{' '}
                    — 법령 대조 점검의 법령 이름·시행일·조문 원문은 법제처 국가법령정보센터에서 받습니다(현행 법령, 하루 단위로 새로
                    받음). 법령 원문은{' '}
                    <a className={link} href="https://www.law.go.kr/" target="_blank" rel="noopener noreferrer">
                        국가법령정보센터
                    </a>
                    에서 확인할 수 있습니다.
                </p>
            </Article>

            <Article title="주요 오픈소스">
                <ul className="divide-y divide-surface-100 dark:divide-surface-800">
                    {LIBRARIES.map((it) => (
                        <li key={it.name} className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5 py-1.5">
                            <a className={link} href={it.url} target="_blank" rel="noopener noreferrer">
                                {it.name}
                            </a>
                            <span className="text-xs text-surface-500 dark:text-surface-400">
                                {it.use} · {it.license}
                            </span>
                        </li>
                    ))}
                </ul>
            </Article>
        </LegalDocLayout>
    );
}
