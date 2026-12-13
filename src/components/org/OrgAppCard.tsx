/**
 * OrgAppCard — 기관 신청 카드 (시스템 관리자 심사 화면)
 *
 * 차량운행일지 OrgAppCard 이식. 지도 링크 등 차량 서비스 전용 요소는 뺐고,
 * '승인됨' 탭(초대 코드·안내 재발송)을 더했다.
 */
import { memo, useId, useState, type ReactNode } from 'react';
import { OrgDocumentViewer } from './OrgDocumentViewer';
import { formatDateTime, hasOrgDocument, isNonProfitDocType, resolveOrgDocumentPath, type Organization } from '../../lib/orgTypes';
import type { AppTab } from '../../hooks/useOrgApplications';

const DEFAULT_REJECT_REASON =
    '비영리 목적의 고유번호증 또는 사업자등록증이 제출되지 않았거나 내용 식별이 어렵습니다.\n서류 보완 후 다시 신청해 주시기 바랍니다.';

interface Props {
    app: Organization;
    tab: AppTab;
    busy: string | null;
    onApprove: (app: Organization) => void;
    onReject: (app: Organization, reason: string) => void;
    onDelete: (app: Organization) => void;
    onMoveToPending: (app: Organization) => void;
    onAiReanalyze: (app: Organization) => void;
    onResendApproval: (app: Organization, channel: 'email' | 'alimtalk') => void;
    onResendRejection: (app: Organization, channel: 'email' | 'alimtalk') => void;
    onRegenerateCode: (app: Organization) => void;
}

function Field({ label, children, wide }: { label: string; children: ReactNode; wide?: boolean }) {
    return (
        <div className={`min-w-0 ${wide ? 'sm:col-span-2' : ''}`}>
            <dt className="inline text-surface-500 dark:text-surface-400">{label}: </dt>
            <dd className="inline break-words text-surface-700 dark:text-surface-200">{children}</dd>
        </div>
    );
}

function BusyLabel({ on, children }: { on: boolean; children: ReactNode }) {
    return on ? <span className="spinner h-4 w-4" aria-label="처리 중" /> : <>{children}</>;
}

export default memo(function OrgAppCard({
    app,
    tab,
    busy,
    onApprove,
    onReject,
    onDelete,
    onMoveToPending,
    onAiReanalyze,
    onResendApproval,
    onResendRejection,
    onRegenerateCode,
}: Props) {
    const [showDoc, setShowDoc] = useState(false);
    const [rejecting, setRejecting] = useState(false);
    const [reason, setReason] = useState('');
    const reasonId = useId();
    const docId = useId();
    const disabled = !!busy;
    const detail = app.aiVerifyDetail;

    return (
        <article className="glass-card p-4 sm:p-5" aria-label={`${app.name} 신청`}>
            <div className="flex flex-col gap-4 md:flex-row md:items-start">
                <div className="min-w-0 flex-1 space-y-3">
                    {/* 기관명 + 상태 배지 */}
                    <div className="flex flex-wrap items-center gap-2">
                        <h3 className="text-lg font-semibold text-surface-900 dark:text-surface-100">{app.name}</h3>
                        {tab === 'pending' &&
                            (app.aiVerified ? (
                                <span className="badge-success">AI: 승인 추천</span>
                            ) : detail?.duplicateOfOrgId && !detail.rejected ? (
                                <span className="badge-warning">고유번호 겹침 — 직접 심사</span>
                            ) : detail ? (
                                <span className="badge-danger">AI: 반려 추천</span>
                            ) : (
                                <span className="badge-neutral">AI 분석 필요</span>
                            ))}
                        {tab === 'approved' && <span className="badge-success">승인됨</span>}
                        {tab === 'rejected' && <span className="badge-danger">{detail?.rejected ? 'AI 자동 반려' : '반려됨'}</span>}
                    </div>

                    <dl className="grid grid-cols-1 gap-1.5 text-sm sm:grid-cols-2">
                        <Field label="신청자">{app.applicantName || '-'}</Field>
                        <Field label="이메일">{app.applicantEmail || '-'}</Field>
                        <Field label="전화번호">{app.applicantPhone || '-'}</Field>
                        {app.uniqueNumber && (
                            <Field label="고유번호">
                                <span className="font-mono">{app.uniqueNumber}</span>
                            </Field>
                        )}
                        {app.address && (
                            <Field label="주소" wide>
                                {app.address}
                            </Field>
                        )}
                        <Field label="신청일시" wide>
                            {formatDateTime(app.createdAt)}
                        </Field>
                        {tab === 'approved' && (
                            <Field label="승인일시" wide>
                                {formatDateTime(app.approvedAt)}
                            </Field>
                        )}
                        {tab === 'rejected' && (
                            <Field label="반려일시" wide>
                                {formatDateTime(app.rejectedAt)}
                            </Field>
                        )}
                        {tab === 'rejected' && (app.rejectReason || detail?.reason) && (
                            <Field label="반려 사유" wide>
                                <span className="whitespace-pre-wrap">{app.rejectReason || detail?.reason}</span>
                            </Field>
                        )}
                    </dl>

                    {app.message && (
                        <div className="rounded-lg border border-primary-100 bg-primary-50 dark:bg-primary-900/30 px-3 py-2 text-sm">
                            <p className="text-xs font-medium text-primary-600 dark:text-primary-400">전하고 싶은 말</p>
                            <p className="mt-0.5 whitespace-pre-wrap text-surface-700 dark:text-surface-200">{app.message}</p>
                        </div>
                    )}

                    {/* 승인됨: 초대 코드 */}
                    {tab === 'approved' && (
                        <div className="flex flex-wrap items-center gap-2 rounded-lg border border-surface-200 dark:border-surface-700 bg-surface-50 dark:bg-surface-950 px-3 py-2">
                            <span className="text-xs font-semibold text-surface-500 dark:text-surface-400">초대 코드</span>
                            <span className="font-mono text-lg font-bold tracking-widest text-primary-700 dark:text-primary-300">{app.inviteCode || '없음'}</span>
                            <button type="button" className="btn-secondary btn-sm ml-auto" disabled={disabled} onClick={() => onRegenerateCode(app)}>
                                <BusyLabel on={busy === 'regen'}>{app.inviteCode ? '재발급' : '발급'}</BusyLabel>
                            </button>
                        </div>
                    )}

                    {/* 증빙서류 */}
                    {hasOrgDocument(app) && (
                        <div>
                            <button
                                type="button"
                                onClick={() => setShowDoc((v) => !v)}
                                aria-expanded={showDoc}
                                aria-controls={docId}
                                className="min-h-[36px] text-sm font-medium text-primary-700 dark:text-primary-300 hover:text-primary-800 dark:hover:text-primary-200"
                            >
                                {showDoc ? '증빙서류 닫기 ▲' : '증빙서류 보기 ▼'}
                            </button>
                            <div id={docId}>{showDoc && <OrgDocumentViewer orgId={app.id} storagePath={resolveOrgDocumentPath(app) ?? undefined} />}</div>
                        </div>
                    )}

                    {/* AI 검증 결과 */}
                    {!detail && hasOrgDocument(app) && tab !== 'approved' && (
                        <button type="button" onClick={() => onAiReanalyze(app)} disabled={disabled} className="btn-soft-primary btn-sm">
                            {busy === 'ai' ? (
                                <>
                                    <span className="spinner h-3.5 w-3.5" aria-hidden /> AI 분석 중…
                                </>
                            ) : (
                                'AI 분석 실행'
                            )}
                        </button>
                    )}
                    {detail && (
                        <div className="space-y-1.5 rounded-lg border border-surface-100 dark:border-surface-800 bg-surface-50 dark:bg-surface-950 p-3">
                            <div className="flex items-center justify-between gap-2">
                                <p className="text-xs font-semibold tracking-wider text-surface-500 dark:text-surface-400">AI 검증 결과</p>
                                {tab !== 'approved' && (
                                    <button
                                        type="button"
                                        onClick={() => onAiReanalyze(app)}
                                        disabled={disabled}
                                        className="inline-flex items-center gap-1.5 text-xs font-medium text-primary-600 dark:text-primary-400 hover:text-primary-800 dark:hover:text-primary-200"
                                    >
                                        {busy === 'ai' && <span className="spinner h-3.5 w-3.5" aria-hidden />}
                                        {busy === 'ai' ? '분석 중…' : '재분석'}
                                    </button>
                                )}
                            </div>
                            <dl className="grid grid-cols-1 gap-1.5 text-sm sm:grid-cols-2">
                                <div>
                                    <dt className="inline text-surface-500 dark:text-surface-400">문서 유형: </dt>
                                    <dd className={`inline font-medium ${isNonProfitDocType(detail.documentType) ? 'text-accent-700 dark:text-accent-300' : 'text-red-700 dark:text-red-300'}`}>
                                        {detail.documentType || '확인 불가'}
                                    </dd>
                                </div>
                                {detail.extractedName && (
                                    <div>
                                        <dt className="inline text-surface-500 dark:text-surface-400">추출 기관명: </dt>
                                        <dd className={`inline font-medium ${detail.nameMatch ? 'text-accent-700 dark:text-accent-300' : 'text-red-700 dark:text-red-300'}`}>
                                            {detail.extractedName} {detail.nameMatch ? '(일치)' : '(불일치)'}
                                        </dd>
                                    </div>
                                )}
                                {detail.uniqueNumber && (
                                    <div>
                                        <dt className="inline text-surface-500 dark:text-surface-400">{detail.documentType === '고유번호증' ? '고유번호' : '사업자번호'}: </dt>
                                        <dd className="inline font-mono text-surface-700 dark:text-surface-200">{detail.uniqueNumber}</dd>
                                    </div>
                                )}
                                {detail.address && (
                                    <div className="sm:col-span-2">
                                        <dt className="inline text-surface-500 dark:text-surface-400">주소: </dt>
                                        <dd className="inline text-surface-700 dark:text-surface-200">{detail.address}</dd>
                                    </div>
                                )}
                            </dl>
                            {detail.rejected && detail.reason && (
                                <p className="rounded-md border border-red-200 dark:border-red-800 bg-red-50 dark:bg-red-900/20 px-2.5 py-1.5 text-xs text-red-700 dark:text-red-300">
                                    <strong>자동 반려 사유:</strong> {detail.reason}
                                </p>
                            )}
                            {!detail.rejected && detail.duplicateOfOrgId && (
                                <p className="rounded-md border border-amber-200 dark:border-amber-800 bg-amber-50 dark:bg-amber-900/20 px-2.5 py-1.5 text-xs text-amber-800 dark:text-amber-200">
                                    <strong>직접 심사 필요:</strong> 같은 고유번호로 이미 신청·승인된 기관이 있습니다(기관 ID {detail.duplicateOfOrgId}).
                                    공개된 서류로 남이 먼저 신청했을 수 있으니, 어느 쪽이 진짜 기관인지 연락해 확인하세요.
                                </p>
                            )}
                        </div>
                    )}
                </div>

                {/* 동작 */}
                <div className="flex flex-wrap gap-2 md:w-44 md:flex-col">
                    {tab === 'pending' &&
                        (!rejecting ? (
                            <>
                                <button type="button" onClick={() => onApprove(app)} disabled={disabled} className="btn-success btn-sm min-h-[44px] flex-1 md:flex-none">
                                    <BusyLabel on={busy === 'approve'}>승인</BusyLabel>
                                </button>
                                <button
                                    type="button"
                                    onClick={() => {
                                        setReason(detail?.reason || DEFAULT_REJECT_REASON);
                                        setRejecting(true);
                                    }}
                                    disabled={disabled}
                                    className="btn-danger btn-sm min-h-[44px] flex-1 md:flex-none"
                                >
                                    <BusyLabel on={busy === 'reject'}>반려</BusyLabel>
                                </button>
                            </>
                        ) : (
                            <div className="w-full rounded-lg border border-red-100 bg-red-50 dark:bg-red-900/20 p-3">
                                <label htmlFor={reasonId} className="mb-1.5 block text-xs font-semibold text-red-800 dark:text-red-200">
                                    반려 사유 (메일·알림톡으로 안내)
                                </label>
                                <textarea
                                    id={reasonId}
                                    value={reason}
                                    onChange={(e) => setReason(e.target.value)}
                                    className="input resize-none text-sm"
                                    rows={4}
                                    maxLength={1000}
                                />
                                <div className="mt-2 flex flex-col gap-2">
                                    <button
                                        type="button"
                                        onClick={() => {
                                            setRejecting(false);
                                            onReject(app, reason);
                                        }}
                                        disabled={disabled || !reason.trim()}
                                        className="btn-danger btn-sm"
                                    >
                                        반려하고 안내 발송
                                    </button>
                                    <button type="button" onClick={() => setRejecting(false)} className="btn-secondary btn-sm">
                                        취소
                                    </button>
                                </div>
                            </div>
                        ))}

                    {tab === 'approved' && (
                        <>
                            <button type="button" onClick={() => onResendApproval(app, 'email')} disabled={disabled} className="btn-secondary btn-sm flex-1 md:flex-none">
                                <BusyLabel on={busy === 'resend-email'}>승인 메일 재발송</BusyLabel>
                            </button>
                            <button
                                type="button"
                                onClick={() => onResendApproval(app, 'alimtalk')}
                                disabled={disabled}
                                className="btn-secondary btn-sm flex-1 md:flex-none"
                            >
                                <BusyLabel on={busy === 'resend-alimtalk'}>승인 알림톡 재발송</BusyLabel>
                            </button>
                        </>
                    )}

                    {tab === 'rejected' && (
                        <>
                            <button type="button" onClick={() => onMoveToPending(app)} disabled={disabled} className="btn-soft-amber btn-sm flex-1 md:flex-none">
                                <BusyLabel on={busy === 'moveToPending'}>대기 중으로</BusyLabel>
                            </button>
                            <button type="button" onClick={() => onResendRejection(app, 'email')} disabled={disabled} className="btn-secondary btn-sm flex-1 md:flex-none">
                                <BusyLabel on={busy === 'resend-email'}>반려 메일 재발송</BusyLabel>
                            </button>
                            <button
                                type="button"
                                onClick={() => onResendRejection(app, 'alimtalk')}
                                disabled={disabled}
                                className="btn-secondary btn-sm flex-1 md:flex-none"
                            >
                                <BusyLabel on={busy === 'resend-alimtalk'}>반려 알림톡 재발송</BusyLabel>
                            </button>
                            <button type="button" onClick={() => onDelete(app)} disabled={disabled} className="btn-soft-red btn-sm flex-1 md:flex-none">
                                <BusyLabel on={busy === 'delete'}>기록 삭제</BusyLabel>
                            </button>
                        </>
                    )}
                </div>
            </div>
        </article>
    );
});
