/**
 * EmployeeListItem — 직원 목록의 한 행 (차량운행일지 EmployeeListItem 이식)
 *
 * 활성: 역할 선택(관리자·직원)·이름 수정·비활성화 / 가입 대기(사전 등록): 등록 취소 / 비활성: 다시 활성화
 */
import { useId, useState } from 'react';
import type { UnifiedMember } from '../../hooks/useEmployeeManager';

interface Props {
    member: UnifiedMember;
    selfUid: string | null;
    busy: boolean;
    onChangeRole: (m: UnifiedMember, role: 'admin' | 'employee') => void;
    onRename: (m: UnifiedMember, name: string) => Promise<void>;
    onDisable: (m: UnifiedMember) => void;
    onRestore: (m: UnifiedMember) => void;
    onRemovePreRegistered: (m: UnifiedMember) => void;
    /** 가입 대기 직원에게 초대 메일(2026-12-21) */
    onSendInvite: (m: UnifiedMember) => void;
}

const invitedLabel = (d: Date) =>
    `${d.getMonth() + 1}월 ${d.getDate()}일 ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')} 초대 메일 보냄`;

export default function EmployeeListItem({ member, selfUid, busy, onChangeRole, onRename, onDisable, onRestore, onRemovePreRegistered, onSendInvite }: Props) {
    const [editing, setEditing] = useState(false);
    const [name, setName] = useState(member.name);
    const roleId = useId();
    const nameId = useId();

    const isActive = member.memberStatus === 'active';
    const isPending = member.memberStatus === 'pending';
    const isDisabled = member.memberStatus === 'disabled';
    const isSelf = isActive && member.id === selfUid;
    const label = member.name || member.email || '이름 없음';

    const border = isDisabled ? 'border-l-4 border-l-red-400' : isPending ? 'border-l-4 border-l-amber-400' : '';
    const avatar = isDisabled ? 'bg-red-50 dark:bg-red-900/20 text-red-600 dark:text-red-400' : isPending ? 'bg-amber-50 dark:bg-amber-900/20 text-amber-600 dark:text-amber-400' : 'bg-primary-100 dark:bg-primary-900/50 text-primary-700 dark:text-primary-300';

    if (isActive && editing) {
        return (
            <li className="glass-card p-4">
                <form
                    className="flex flex-col gap-3 sm:flex-row sm:items-end"
                    onSubmit={async (e) => {
                        e.preventDefault();
                        await onRename(member, name);
                        setEditing(false);
                    }}
                >
                    <div className="flex-1">
                        <label htmlFor={nameId} className="label">
                            {member.email}의 이름
                        </label>
                        <input id={nameId} value={name} onChange={(e) => setName(e.target.value)} className="input" maxLength={50} autoFocus />
                    </div>
                    <div className="flex gap-2">
                        <button type="submit" className="btn-primary btn-sm min-h-[44px]" disabled={busy || !name.trim()}>
                            저장
                        </button>
                        <button
                            type="button"
                            className="btn-secondary btn-sm min-h-[44px]"
                            onClick={() => {
                                setName(member.name);
                                setEditing(false);
                            }}
                        >
                            취소
                        </button>
                    </div>
                </form>
            </li>
        );
    }

    return (
        <li className={`glass-card p-4 ${border} ${isActive ? '' : 'opacity-90'}`}>
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:gap-4">
                <div className="flex min-w-0 flex-1 items-center gap-3">
                    <div className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-full font-bold ${avatar}`} aria-hidden>
                        {label.charAt(0).toUpperCase()}
                    </div>
                    <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-1.5">
                            <p className="truncate font-medium text-surface-900 dark:text-surface-100">{member.name || '(이름 없음)'}</p>
                            {isActive && <span className={member.role === 'admin' ? 'badge-primary' : 'badge-neutral'}>{member.role === 'admin' ? '관리자' : '직원'}</span>}
                            {isPending && <span className="badge-warning">가입 대기</span>}
                            {isDisabled && <span className="badge-danger">비활성</span>}
                            {isSelf && <span className="badge-neutral">나</span>}
                        </div>
                        {member.email && <p className="truncate text-sm text-surface-500 dark:text-surface-400">{member.email}</p>}
                        {isPending && member.invitedAt && (
                            <p className="text-xs text-surface-500 dark:text-surface-400">✉ {invitedLabel(member.invitedAt)}</p>
                        )}
                    </div>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                    {isActive && (
                        <>
                            <label htmlFor={roleId} className="sr-only">
                                {label}의 역할
                            </label>
                            <select
                                id={roleId}
                                value={member.role ?? 'employee'}
                                onChange={(e) => onChangeRole(member, e.target.value as 'admin' | 'employee')}
                                disabled={busy || isSelf}
                                title={isSelf ? '자신의 역할은 바꿀 수 없습니다' : undefined}
                                className="min-h-[44px] rounded-lg border border-surface-200 dark:border-surface-700 bg-white dark:bg-surface-900 px-2 text-sm text-surface-700 dark:text-surface-200 disabled:opacity-50"
                            >
                                <option value="employee">직원</option>
                                <option value="admin">관리자</option>
                            </select>
                            <button
                                type="button"
                                className="btn-secondary btn-sm min-h-[44px]"
                                onClick={() => {
                                    setName(member.name);
                                    setEditing(true);
                                }}
                                disabled={busy}
                                aria-label={`${label} 이름 수정`}
                            >
                                이름 수정
                            </button>
                            {!isSelf && (
                                <button
                                    type="button"
                                    className="btn-soft-red btn-sm min-h-[44px]"
                                    onClick={() => onDisable(member)}
                                    disabled={busy}
                                    aria-label={`${label} 비활성화`}
                                >
                                    비활성화
                                </button>
                            )}
                        </>
                    )}
                    {isPending && (
                        <button
                            type="button"
                            className="btn-secondary btn-sm min-h-[44px]"
                            onClick={() => onSendInvite(member)}
                            disabled={busy}
                            aria-label={`${label}에게 초대 메일 ${member.invitedAt ? '다시 ' : ''}보내기`}
                        >
                            {member.invitedAt ? '메일 다시 보내기' : '초대 메일 보내기'}
                        </button>
                    )}
                    {isPending && (
                        <button
                            type="button"
                            className="btn-soft-red btn-sm min-h-[44px]"
                            onClick={() => onRemovePreRegistered(member)}
                            disabled={busy}
                            aria-label={`${label} 사전 등록 취소`}
                        >
                            등록 취소
                        </button>
                    )}
                    {isDisabled && (
                        <button
                            type="button"
                            className="btn-secondary btn-sm min-h-[44px]"
                            onClick={() => onRestore(member)}
                            disabled={busy}
                            aria-label={`${label} 다시 활성화`}
                        >
                            다시 활성화
                        </button>
                    )}
                    {busy && <span className="spinner h-4 w-4" aria-label="처리 중" />}
                </div>
            </div>
        </li>
    );
}
