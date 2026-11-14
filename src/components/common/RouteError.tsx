/**
 * 화면 오류 복구 — 경로의 errorElement(2026-11-15). 화면을 그리다 오류가 나면 흰 화면 대신 다시 시도 안내를 보여 준다.
 * 오류 내용은 어디에도 보내지 않는다(규정 본문·질문·인증정보가 섞일 수 있어서). 개발 중에만 콘솔에 남긴다.
 */
import { isRouteErrorResponse, Link, useRouteError } from 'react-router-dom';

export function RouteError() {
    const err = useRouteError();
    if (import.meta.env.DEV) console.error(err);
    const notFound = isRouteErrorResponse(err) && err.status === 404;
    return (
        <div className="flex min-h-dvh items-center justify-center bg-surface-50 px-4 dark:bg-surface-950">
            <div className="w-full max-w-md rounded-2xl bg-white p-6 text-center shadow-sm dark:bg-surface-900" role="alert">
                <h1 className="text-lg font-semibold text-surface-900 dark:text-surface-100">{notFound ? '페이지를 찾을 수 없습니다' : '화면을 표시하지 못했습니다'}</h1>
                <p className="mt-2 text-sm leading-relaxed text-surface-600 dark:text-surface-300">
                    {notFound
                        ? '주소가 바뀌었거나 없는 페이지입니다.'
                        : '일시적인 문제일 수 있습니다. 다시 시도해 주세요. 같은 문제가 계속되면 설정 › 앱 정보의 의견 보내기로 알려 주세요.'}
                </p>
                <div className="mt-5 flex flex-wrap justify-center gap-2">
                    {!notFound && (
                        <button type="button" className="btn-primary" onClick={() => window.location.reload()}>
                            다시 시도
                        </button>
                    )}
                    <Link to="/" className="btn-secondary" reloadDocument>
                        처음으로
                    </Link>
                </div>
            </div>
        </div>
    );
}
