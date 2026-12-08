/**
 * OrgApplicationPage — 기관 사용 신청 (/apply, 로그인 불필요)
 *
 * 콜러블: submitOrgApplication (비로그인 허용) — 로직은 useOrgApplication.
 * 접수되면 결과 화면을 보여준다. 서버 트리거(autoVerifyDocument)가 서류를 판별해 자동 승인하거나
 * 시스템 관리자 심사로 넘기며, 승인되면 신청자 이메일·알림톡으로 초대 코드가 간다.
 */
import { Link, useNavigate } from 'react-router-dom';
import useOrgApplication from '../../hooks/useOrgApplication';
import { BackButton } from '../../components/org/public';

const STAGE_LABEL = {
    preparing: '파일 준비 중…',
    analyzing: '서류를 확인하는 중… (최대 1분)',
} as const;

export default function OrgApplicationPage() {
    const navigate = useNavigate();
    const {
        form,
        file,
        preview,
        stage,
        submitting,
        error,
        isDragging,
        success,
        agreeTerms,
        agreePrivacy,
        fileInputRef,
        user,
        setAgreeTerms,
        setAgreePrivacy,
        handleChange,
        handlePhoneChange,
        handleFileChange,
        handleDragOver,
        handleDragLeave,
        handleDrop,
        handleSubmit,
    } = useOrgApplication();

    // ─── 접수 완료 ───
    if (success) {
        return (
            <div className="flex min-h-dvh flex-col items-center justify-center bg-gradient-to-br dark:from-surface-950 dark:via-surface-950 dark:to-surface-900 from-surface-50 to-accent-50 px-4">
                <div className="w-full max-w-sm text-center" role="status">
                    <div className="mx-auto mb-6 flex h-20 w-20 items-center justify-center rounded-full bg-accent-100 dark:bg-accent-900/40">
                        <svg aria-hidden className="h-10 w-10 text-accent-600 dark:text-accent-400" fill="none" viewBox="0 0 24 24" strokeWidth={2} stroke="currentColor">
                            <path strokeLinecap="round" strokeLinejoin="round" d="m4.5 12.75 6 6 9-13.5" />
                        </svg>
                    </div>
                    <h1 className="mb-2 text-2xl font-bold text-surface-900 dark:text-surface-100">신청이 접수되었습니다</h1>
                    <p className="text-surface-600 dark:text-surface-300">
                        제출한 서류를 확인하고 있습니다.
                        <br />
                        승인되면 <strong className="text-surface-800 dark:text-surface-200">{form.applicantEmail}</strong>과 카카오 알림톡으로
                        <br />
                        <strong className="text-primary-700 dark:text-primary-300">서비스 주소와 초대 코드</strong>를 보내 드립니다.
                    </p>
                    <p className="mt-4 text-xs text-surface-500 dark:text-surface-400">
                        대부분 몇 분 안에 처리되며, 추가 확인이 필요한 경우 영업일 기준 1~2일이 걸릴 수 있습니다.
                    </p>
                    <div className="mt-6 space-y-2 text-left text-sm text-surface-600 dark:text-surface-300">
                        <p className="font-semibold text-surface-800 dark:text-surface-200">승인 후 할 일</p>
                        <ol className="list-inside list-decimal space-y-1">
                            <li>안내받은 링크를 열고 Google 계정으로 로그인합니다.</li>
                            <li>초대 코드를 입력하면 첫 가입자가 기관 관리자가 됩니다.</li>
                            <li>직원 관리 화면에서 직원들에게 초대 코드를 공유합니다.</li>
                        </ol>
                    </div>
                    <button type="button" onClick={() => navigate('/')} className="btn-primary mt-8 min-h-[48px] w-full">
                        확인
                    </button>
                </div>
            </div>
        );
    }

    // ─── 신청 폼 ───
    return (
        <div className="min-h-dvh bg-gradient-to-br dark:from-surface-950 dark:via-surface-950 dark:to-surface-900 from-surface-50 to-primary-50 px-4 py-8">
            <div className="mx-auto w-full max-w-lg">
                <BackButton to="/" />
                <div className="mb-8 text-center">
                    <h1 className="mb-1 text-2xl font-bold text-surface-900 dark:text-surface-100">기관 사용 신청</h1>
                    <p className="text-sm text-surface-500 dark:text-surface-400">운영규정 관리 서비스를 시작하세요</p>
                </div>

                <form onSubmit={handleSubmit} className="glass-card space-y-5 p-5 sm:p-6" noValidate>
                    <div className="rounded-xl border border-amber-200 dark:border-amber-800 bg-amber-50 dark:bg-amber-900/20 px-4 py-3 text-sm text-amber-800 dark:text-amber-200">
                        <p className="mb-1 font-semibold">신청 전 확인해 주세요</p>
                        <ul className="list-inside list-disc space-y-0.5">
                            <li>
                                <strong>사회복지기관·비영리단체</strong>를 대상으로 <strong>무료</strong>로 제공합니다.
                            </li>
                            <li>영리 기업과 종교단체·학교·병원은 신청이 반려될 수 있습니다.</li>
                            <li>
                                올린 서류가 비영리 증빙으로 확인되지 않으면 <strong>접수되지 않습니다.</strong> 신청 버튼을 누르면 AI가 서류를
                                먼저 확인합니다.
                            </li>
                        </ul>
                    </div>

                    {/* 신청자 정보 */}
                    <fieldset className="space-y-4">
                        <legend className="text-sm font-semibold tracking-wider text-surface-600 dark:text-surface-300">신청자 정보</legend>
                        <div>
                            <label htmlFor="applicantName" className="label">
                                이름 <span className="text-red-500 dark:text-red-400">*</span>
                            </label>
                            <input
                                id="applicantName"
                                type="text"
                                name="applicantName"
                                autoComplete="name"
                                value={form.applicantName}
                                onChange={handleChange}
                                className="input min-h-[48px]"
                                placeholder="홍길동"
                                maxLength={100}
                                required
                            />
                        </div>
                        <div>
                            <label htmlFor="applicantEmail" className="label">
                                이메일 <span className="text-red-500 dark:text-red-400">*</span>
                            </label>
                            <input
                                id="applicantEmail"
                                type="email"
                                name="applicantEmail"
                                autoComplete="email"
                                value={form.applicantEmail}
                                onChange={handleChange}
                                readOnly={!!user?.email}
                                className={`input min-h-[48px] ${user?.email ? 'bg-surface-50 dark:bg-surface-950 text-surface-500 dark:text-surface-400' : ''}`}
                                placeholder="example@email.com"
                                aria-describedby="applicantEmail-help"
                                required
                            />
                            <p id="applicantEmail-help" className="mt-1 text-xs text-surface-500 dark:text-surface-400">
                                승인 결과와 초대 코드를 받을 주소입니다.
                            </p>
                        </div>
                        <div>
                            <label htmlFor="applicantPhone" className="label">
                                휴대전화번호 <span className="text-red-500 dark:text-red-400">*</span>
                            </label>
                            <input
                                id="applicantPhone"
                                type="tel"
                                name="applicantPhone"
                                autoComplete="tel"
                                inputMode="numeric"
                                value={form.applicantPhone}
                                onChange={handlePhoneChange}
                                className="input min-h-[48px]"
                                placeholder="010-0000-0000"
                                aria-describedby="applicantPhone-help"
                                required
                            />
                            <p id="applicantPhone-help" className="mt-1 text-xs text-surface-500 dark:text-surface-400">
                                승인·반려 결과와 초대 코드를 카카오톡(알림톡)으로 보내 드립니다. 카카오톡을 쓰는 휴대폰 번호를 적어 주세요(사무실 유선 번호는 받지 못합니다).
                            </p>
                        </div>
                    </fieldset>

                    <hr className="border-surface-100 dark:border-surface-800" />

                    {/* 기관 정보 */}
                    <fieldset className="space-y-4">
                        <legend className="text-sm font-semibold tracking-wider text-surface-600 dark:text-surface-300">기관 정보</legend>
                        <div>
                            <label htmlFor="orgName" className="label">
                                기관명 <span className="text-red-500 dark:text-red-400">*</span>
                            </label>
                            <input
                                id="orgName"
                                type="text"
                                name="orgName"
                                autoComplete="organization"
                                value={form.orgName}
                                onChange={handleChange}
                                className="input min-h-[48px]"
                                placeholder="○○종합사회복지관"
                                maxLength={100}
                                required
                            />
                        </div>

                        <div>
                            <span id="doc-label" className="label">
                                비영리 증빙서류 (고유번호증 또는 비영리 사업자등록증) <span className="text-red-500 dark:text-red-400">*</span>
                            </span>
                            <div
                                role="button"
                                tabIndex={0}
                                aria-labelledby="doc-label"
                                aria-describedby="doc-help"
                                onClick={() => fileInputRef.current?.click()}
                                onKeyDown={(e) => {
                                    if (e.key === 'Enter' || e.key === ' ') {
                                        e.preventDefault();
                                        fileInputRef.current?.click();
                                    }
                                }}
                                onDragOver={handleDragOver}
                                onDragLeave={handleDragLeave}
                                onDrop={handleDrop}
                                className={`cursor-pointer rounded-xl border-2 border-dashed p-6 text-center transition ${
                                    isDragging
                                        ? 'border-primary-400 dark:border-primary-600 bg-primary-50/60'
                                        : preview
                                          ? 'border-accent-300 bg-accent-50/50'
                                          : 'border-surface-200 dark:border-surface-700 hover:border-primary-300 dark:hover:border-primary-700 hover:bg-primary-50/30'
                                }`}
                            >
                                {preview && file ? (
                                    <div className="space-y-2">
                                        {file.type === 'application/pdf' ? (
                                            <div className="py-3">
                                                <p className="text-3xl" aria-hidden>
                                                    📄
                                                </p>
                                                <p className="mt-1 break-all text-sm font-medium text-surface-700 dark:text-surface-200">{file.name}</p>
                                                <p className="text-xs text-surface-500 dark:text-surface-400">PDF 문서를 선택했습니다</p>
                                            </div>
                                        ) : (
                                            <img src={preview} alt="선택한 증빙서류 미리보기" className="mx-auto max-h-40 rounded-lg" />
                                        )}
                                        <p className="text-xs text-surface-500 dark:text-surface-400">다시 선택하려면 누르거나 끌어다 놓으세요</p>
                                    </div>
                                ) : (
                                    <div className="space-y-1">
                                        <p className="text-3xl" aria-hidden>
                                            📎
                                        </p>
                                        <p className="text-sm text-surface-600 dark:text-surface-300">
                                            {isDragging ? '여기에 놓으세요' : '눌러서 선택하거나 파일을 끌어다 놓으세요'}
                                        </p>
                                        <p className="text-xs text-surface-500 dark:text-surface-400">JPG·PNG·WebP·PDF, 5MB 이하</p>
                                    </div>
                                )}
                            </div>
                            <input
                                ref={fileInputRef}
                                id="nonprofit-document-upload"
                                aria-label="비영리 증빙서류 파일 선택"
                                type="file"
                                accept="image/jpeg,image/png,image/webp,application/pdf"
                                onChange={handleFileChange}
                                className="hidden"
                            />
                            <p id="doc-help" className="mt-2 text-xs text-surface-500 dark:text-surface-400">
                                ※ 사회복지시설 신고증은 증빙서류로 인정되지 않습니다. 고유번호증 또는 사업자등록증을 올려 주세요.
                                <br />※ 글자가 흐리거나 서류 일부만 찍히면 확인되지 않습니다. 밝은 곳에서 서류 전체가 나오게 촬영하거나 발급받은
                                PDF 원본을 올려 주세요.
                            </p>
                        </div>

                        <div>
                            <label htmlFor="message" className="label">
                                전하고 싶은 말
                            </label>
                            <textarea
                                id="message"
                                name="message"
                                value={form.message}
                                onChange={handleChange}
                                className="input min-h-[80px] resize-y"
                                placeholder="전달하고 싶은 내용이 있으면 자유롭게 적어 주세요."
                                maxLength={500}
                                rows={3}
                            />
                            <p className="mt-1 text-right text-xs text-surface-500 dark:text-surface-400" aria-live="polite">
                                {form.message.length}/500
                            </p>
                        </div>
                    </fieldset>

                    {error && (
                        <div className="rounded-xl border border-red-200 dark:border-red-800 bg-red-50 dark:bg-red-900/20 px-4 py-3 text-sm text-red-700 dark:text-red-300" role="alert">
                            {error}
                        </div>
                    )}

                    {/* 약관 동의 */}
                    <div className="space-y-2 rounded-xl bg-surface-50 dark:bg-surface-950 p-4">
                        <label htmlFor="agree-terms" className="flex min-h-[44px] cursor-pointer items-start gap-3 py-2">
                            <input
                                id="agree-terms"
                                type="checkbox"
                                checked={agreeTerms}
                                onChange={(e) => setAgreeTerms(e.target.checked)}
                                className="mt-0.5 h-4 w-4 rounded border-surface-300 dark:border-surface-600"
                            />
                            <span className="text-sm text-surface-600 dark:text-surface-300">
                                <a href="/terms" target="_blank" rel="noopener noreferrer" className="font-medium text-primary-700 dark:text-primary-300 underline underline-offset-2">
                                    이용약관
                                </a>
                                에 동의합니다. <span className="text-red-500 dark:text-red-400">*</span>
                            </span>
                        </label>
                        <label htmlFor="agree-privacy" className="flex min-h-[44px] cursor-pointer items-start gap-3 py-2">
                            <input
                                id="agree-privacy"
                                type="checkbox"
                                checked={agreePrivacy}
                                onChange={(e) => setAgreePrivacy(e.target.checked)}
                                className="mt-0.5 h-4 w-4 rounded border-surface-300 dark:border-surface-600"
                            />
                            <span className="text-sm text-surface-600 dark:text-surface-300">
                                <a href="/privacy" target="_blank" rel="noopener noreferrer" className="font-medium text-primary-700 dark:text-primary-300 underline underline-offset-2">
                                    개인정보 처리방침
                                </a>
                                에 동의합니다. <span className="text-red-500 dark:text-red-400">*</span>
                            </span>
                        </label>
                        {/* 이용약관 제9조가 위탁 계약이므로 '무엇에 동의했는지'를 신청 시점에 밝혀 둔다 */}
                        <p className="text-xs leading-relaxed text-surface-500 dark:text-surface-400">
                            동의하면 <strong>이용약관 제9조(개인정보 처리의 위탁)</strong>에 따라 기관이 개인정보처리자로서 소속 직원 개인정보의
                            처리를 서비스에 위탁하게 됩니다. 동의 사실과 동의한 문서의 시행일은 기록·보관됩니다.
                        </p>
                    </div>

                    <div className="flex flex-col-reverse gap-3 pt-2 sm:flex-row">
                        <Link to="/" className="btn-secondary min-h-[48px] flex-1">
                            취소
                        </Link>
                        <button type="submit" disabled={submitting || !agreeTerms || !agreePrivacy} className="btn-primary min-h-[48px] flex-1">
                            {submitting ? (
                                <span className="flex items-center justify-center gap-2" role="status">
                                    <span className="spinner h-4 w-4" aria-hidden />
                                    {stage ? STAGE_LABEL[stage] : '신청 중…'}
                                </span>
                            ) : (
                                '신청하기'
                            )}
                        </button>
                    </div>
                </form>
            </div>
        </div>
    );
}
