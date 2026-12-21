/**
 * EmployeesPage — 직원 관리 (/app/admin/employees · 기관 관리자)
 *
 * 로직: useEmployeeManager (읽기·쓰기 경로와 콜러블은 그 파일 머리 주석 참고)
 * 규정별 편집자 지정은 규정 화면에서 한다(여기서는 기관 역할만 관리).
 */
import { useMemo, useState, type FormEvent } from 'react';
import useEmployeeManager from '../../hooks/useEmployeeManager';
import EmployeeListItem from '../../components/org/EmployeeListItem';
import { Card, EmptyState, Notice, PageHeader, Spinner } from '../../components/common/ui';
import { buildInviteLink } from '../../lib/legal';
import { copyText } from '../../lib/orgTypes';

export default function EmployeesPage() {
    const {
        selfUid,
        orgName,
        inviteCode,
        loading,
        loadError,
        busy,
        regenerating,
        flash,
        setFlash,
        unifiedList,
        stats,
        reload,
        changeRole,
        rename,
        disable,
        restore,
        addPreRegistered,
        removePreRegistered,
        sendInvite,
        regenerateCode,
    } = useEmployeeManager();

    const [search, setSearch] = useState('');
    const [showAdd, setShowAdd] = useState(false);
    const [newName, setNewName] = useState('');
    const [newEmail, setNewEmail] = useState('');
    const [adding, setAdding] = useState(false);
    // 등록하면서 초대 메일도 보낼지 — 기본 켬(2026-12-21, 기관 의견 "초대하려는 직원에게 이메일 발송이 바로 되면 좋겠음")
    const [sendMail, setSendMail] = useState(true);
    const [copied, setCopied] = useState<'none' | 'link' | 'code'>('none');

    const filtered = useMemo(() => {
        const q = search.trim().toLowerCase();
        if (!q) return unifiedList;
        return unifiedList.filter((m) => m.name.toLowerCase().includes(q) || m.email.toLowerCase().includes(q));
    }, [unifiedList, search]);

    const inviteLink = inviteCode ? buildInviteLink(inviteCode) : '';

    const copy = async (type: 'link' | 'code') => {
        const text = type === 'link' ? inviteLink : inviteCode;
        if (!text) return;
        if (await copyText(text)) {
            setCopied(type);
            setTimeout(() => setCopied('none'), 2000);
        } else {
            setFlash({ tone: 'warning', text: '복사하지 못했습니다. 직접 선택해 복사해 주세요.' });
        }
    };

    const handleAdd = async (e: FormEvent) => {
        e.preventDefault();
        setAdding(true);
        const ok = await addPreRegistered(newName, newEmail, sendMail);
        setAdding(false);
        if (ok) {
            setNewName('');
            setNewEmail('');
            setShowAdd(false);
        }
    };

    if (loading) return <Spinner />;
    if (loadError) {
        return (
            <div className="space-y-3">
                <Notice tone="error" title="직원 목록을 불러오지 못했습니다">
                    {loadError}
                </Notice>
                <button type="button" className="btn-secondary btn-sm" onClick={() => void reload()}>
                    다시 시도
                </button>
            </div>
        );
    }

    return (
        <div>
            <PageHeader
                title="직원 관리"
                subtitle={
                    <>
                        {orgName && <span>{orgName} · </span>}총 {stats.total}명
                        {stats.active > 0 && <> · 활성 {stats.active}명</>}
                        {stats.pending > 0 && <span className="text-amber-700 dark:text-amber-300"> · 가입 대기 {stats.pending}명</span>}
                        {stats.disabled > 0 && <span className="text-red-600 dark:text-red-400"> · 비활성 {stats.disabled}명</span>}
                    </>
                }
                actions={
                    <button type="button" onClick={() => setShowAdd((v) => !v)} className="btn-primary btn-sm min-h-[44px]" aria-expanded={showAdd}>
                        직원 사전 등록
                    </button>
                }
            />

            {flash && (
                <div className="mb-4">
                    <Notice tone={flash.tone}>
                        <div className="flex items-start justify-between gap-3">
                            <p>{flash.text}</p>
                            <button type="button" className="shrink-0 text-xs underline" onClick={() => setFlash(null)} aria-label="알림 닫기">
                                닫기
                            </button>
                        </div>
                    </Notice>
                </div>
            )}

            {/* 직원 초대 */}
            <Card className="mb-5">
                <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                    <h2 className="text-sm font-semibold text-surface-700 dark:text-surface-200">직원 초대</h2>
                    <button type="button" onClick={() => void regenerateCode()} disabled={regenerating} className="btn-secondary btn-sm min-h-[44px]">
                        {regenerating ? <span className="spinner h-4 w-4" aria-hidden /> : null}
                        초대 코드 재발급
                    </button>
                </div>
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                    <div className="rounded-lg border border-surface-200 dark:border-surface-700 bg-surface-50 dark:bg-surface-950 p-3 sm:col-span-2">
                        <div className="mb-1 flex items-center justify-between gap-2">
                            <span className="text-xs font-semibold text-surface-500 dark:text-surface-400">초대 링크</span>
                            <button type="button" onClick={() => void copy('link')} disabled={!inviteLink} className="btn-secondary btn-sm min-h-[36px]">
                                {copied === 'link' ? '복사됨' : '링크 복사'}
                            </button>
                        </div>
                        <p className="select-all break-all font-mono text-sm text-surface-700 dark:text-surface-200">{inviteLink || '초대 코드가 없습니다'}</p>
                    </div>
                    <div className="rounded-lg border border-surface-200 dark:border-surface-700 bg-surface-50 dark:bg-surface-950 p-3">
                        <div className="mb-1 flex items-center justify-between gap-2">
                            <span className="text-xs font-semibold text-surface-500 dark:text-surface-400">초대 코드</span>
                            <button type="button" onClick={() => void copy('code')} disabled={!inviteCode} className="btn-secondary btn-sm min-h-[36px]">
                                {copied === 'code' ? '복사됨' : '코드 복사'}
                            </button>
                        </div>
                        <p className="select-all font-mono text-lg font-bold tracking-widest text-primary-700 dark:text-primary-300">{inviteCode || '------'}</p>
                    </div>
                </div>
                <p className="mt-3 text-xs text-surface-500 dark:text-surface-400">
                    링크나 코드를 직원에게 공유하세요. 직원은 Google 계정으로 로그인한 뒤 코드를 입력하면 기관에 합류합니다. 재발급하면 이전 코드는
                    쓸 수 없습니다.
                </p>
                <span className="sr-only" aria-live="polite">
                    {copied !== 'none' ? '클립보드에 복사했습니다' : ''}
                </span>
            </Card>

            {/* 사전 등록 */}
            {showAdd && (
                <Card className="mb-5">
                    <h2 className="text-sm font-semibold text-surface-700 dark:text-surface-200">직원 사전 등록</h2>
                    <p className="mt-1 text-sm text-surface-500 dark:text-surface-400">
                        이름과 이메일을 미리 등록하면, 그 이메일 계정으로 초대 코드를 입력할 때 이름이 자동으로 설정됩니다.
                        초대 메일을 함께 보내면 직원이 메일의 [초대 받기]를 눌러 바로 가입할 수 있습니다.
                    </p>
                    <form onSubmit={handleAdd} className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-[1fr_1fr_auto] sm:items-end">
                        <div>
                            <label htmlFor="pre-name" className="label">
                                이름 <span className="text-red-500 dark:text-red-400">*</span>
                            </label>
                            <input id="pre-name" value={newName} onChange={(e) => setNewName(e.target.value)} className="input" placeholder="홍길동" maxLength={50} required />
                        </div>
                        <div>
                            <label htmlFor="pre-email" className="label">
                                이메일 <span className="text-red-500 dark:text-red-400">*</span>
                            </label>
                            <input
                                id="pre-email"
                                type="email"
                                value={newEmail}
                                onChange={(e) => setNewEmail(e.target.value)}
                                className="input"
                                placeholder="example@gmail.com"
                                autoComplete="off"
                                required
                            />
                        </div>
                        <label className="flex min-h-[44px] items-center gap-2 text-sm text-surface-700 dark:text-surface-200 sm:col-span-3 sm:row-start-2">
                            <input type="checkbox" className="h-4 w-4" checked={sendMail} onChange={(e) => setSendMail(e.target.checked)} />
                            등록하면서 이 주소로 초대 메일 보내기(초대 링크·코드가 들어갑니다)
                        </label>
                        <div className="flex gap-2">
                            <button type="submit" className="btn-primary min-h-[44px] flex-1 whitespace-nowrap" disabled={adding}>
                                {sendMail ? '등록하고 메일 보내기' : '등록'}
                            </button>
                            <button type="button" className="btn-secondary min-h-[44px] flex-1" onClick={() => setShowAdd(false)}>
                                닫기
                            </button>
                        </div>
                    </form>
                </Card>
            )}

            {stats.total > 0 && (
                <div className="mb-4">
                    <label htmlFor="emp-search" className="sr-only">
                        직원 검색
                    </label>
                    <input
                        id="emp-search"
                        type="search"
                        value={search}
                        onChange={(e) => setSearch(e.target.value)}
                        className="input min-h-[44px]"
                        placeholder="이름, 이메일 검색"
                    />
                </div>
            )}

            {stats.total === 0 ? (
                <EmptyState title="등록된 직원이 없습니다">초대 링크를 직원들에게 공유하세요.</EmptyState>
            ) : filtered.length === 0 ? (
                <EmptyState title="검색 결과가 없습니다" />
            ) : (
                <ul className="space-y-3" aria-label="직원 목록">
                    {filtered.map((m) => (
                        <EmployeeListItem
                            key={`${m.memberStatus}-${m.id}`}
                            member={m}
                            selfUid={selfUid}
                            busy={!!busy[m.memberStatus === 'pending' ? `pre-${m.id}` : m.id]}
                            onChangeRole={changeRole}
                            onRename={rename}
                            onDisable={disable}
                            onRestore={restore}
                            onRemovePreRegistered={removePreRegistered}
                            onSendInvite={(x) => void sendInvite(x)}
                        />
                    ))}
                </ul>
            )}
        </div>
    );
}
