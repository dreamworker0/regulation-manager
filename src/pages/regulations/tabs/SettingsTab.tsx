/**
 * 관리·설정 (기관관리자) — 규정명, 규정별 편집자(설계 D-10), 공개 범위, 보관, 폐지(2026-11-15), 삭제.
 * 삭제는 확정본이 한 번도 없는 규정만 — 확정된 개정 이력은 보존 대상이라 보관만 할 수 있다(deleteRegulation).
 * 공개 범위: 전체 직원(기본) 또는 지정한 직원만 — 기관관리자와 이 규정 편집자는 지정하지 않아도 본다.
 * 편집자는 같은 기관의 활성 직원 중에서 고른다. 기관관리자는 지정하지 않아도 모든 규정을 편집할 수 있다.
 */
import { useEffect, useState } from 'react';
import { useUnsavedWarning } from '../../../hooks/useUnsavedWarning';
import { useNavigate } from 'react-router-dom';
import { useReg } from '../RegulationPage';
import { loadOrgUsers } from '../../../lib/regulationData';
import { callFn, errorMessage } from '../../../lib/callables';
import { Card, Notice, Spinner } from '../../../components/common/ui';
import { AbolishCard } from '../../../components/regulation/AbolishCard';

type OrgUser = Awaited<ReturnType<typeof loadOrgUsers>>[number];

export default function SettingsTab() {
    const { orgId, reg } = useReg();
    const navigate = useNavigate();
    const [name, setName] = useState(reg.name);
    const [users, setUsers] = useState<OrgUser[] | null>(null);
    const [editors, setEditors] = useState<string[]>(reg.editorUids);
    const [visibility, setVisibility] = useState<'all' | 'restricted'>(reg.visibility ?? 'all');
    const [viewers, setViewers] = useState<string[]>(reg.viewerUids ?? []);
    const [msg, setMsg] = useState<{ tone: 'success' | 'error'; text: string } | null>(null);
    const [busy, setBusy] = useState(false);
    const [confirmName, setConfirmName] = useState('');
    const hasCommit = !!reg.headCommitId || (reg.headSequence ?? 0) > 0;
    // 이름·편집자·공개 범위를 바꾸고 저장하지 않은 채 떠나면 묻는다(2026-11-15)
    const sameSet = (a: readonly string[], b: readonly string[]) => a.length === b.length && a.every((x) => b.includes(x));
    useUnsavedWarning(
        name.trim() !== reg.name ||
            !sameSet(editors, reg.editorUids) ||
            visibility !== (reg.visibility ?? 'all') ||
            (visibility === 'restricted' && !sameSet(viewers, reg.viewerUids ?? [])),
    );

    useEffect(() => {
        loadOrgUsers(orgId).then(setUsers).catch((e) => setMsg({ tone: 'error', text: errorMessage(e) }));
    }, [orgId]);
    useEffect(() => setEditors(reg.editorUids), [reg.editorUids]);
    useEffect(() => {
        setVisibility(reg.visibility ?? 'all');
        setViewers(reg.viewerUids ?? []);
    }, [reg.visibility, reg.viewerUids]);

    async function run(fn: () => Promise<unknown>, ok: string) {
        setBusy(true);
        setMsg(null);
        try {
            await fn();
            setMsg({ tone: 'success', text: ok });
        } catch (e) {
            setMsg({ tone: 'error', text: errorMessage(e) });
        } finally {
            setBusy(false);
        }
    }

    const staff = (users ?? []).filter((u) => u.status !== 'disabled' && u.role !== 'admin' && u.role !== 'superAdmin');
    const admins = (users ?? []).filter((u) => u.role === 'admin');
    const editorsChanged = [...editors].sort().join() !== [...reg.editorUids].sort().join();
    const viewersChanged =
        visibility !== (reg.visibility ?? 'all') || (visibility === 'restricted' && [...viewers].sort().join() !== [...(reg.viewerUids ?? [])].sort().join());

    // 연습용 규정은 나만 보는 연습판이라 이름·편집자·공개 범위·보관을 바꾸지 않는다(서버도 거부)
    if (reg.practice) {
        return (
            <Card>
                <h2 className="font-semibold">연습용 규정</h2>
                <p className="mt-1 text-sm text-surface-500 dark:text-surface-400">
                    연습용 규정은 만든 사람(과 기관관리자)만 보는 연습판이라 이름·편집자·공개 범위·보관을 바꿀 수 없습니다. 연습을 마치면 이 화면
                    위쪽 연습 안내의 「연습 끝내기」로 지우세요. 지우지 않아도 30일 뒤 자동으로 지워집니다.
                </p>
            </Card>
        );
    }

    return (
        <div className="space-y-4">
            {msg && <Notice tone={msg.tone}>{msg.text}</Notice>}
            <Card>
                <h2 className="font-semibold">규정명</h2>
                <div className="mt-3 flex flex-col gap-2 sm:flex-row">
                    <label className="sr-only" htmlFor="set-name">규정명</label>
                    <input id="set-name" className="input" maxLength={140} value={name} onChange={(e) => setName(e.target.value)} />
                    <button
                        type="button"
                        className="btn-primary shrink-0"
                        disabled={busy || !name.trim() || name === reg.name}
                        onClick={() => void run(() => callFn('saveRegulationSettings', { orgId, regId: reg.id, name, nameRevision: reg.nameRevision }), '규정명을 바꿨습니다.')}
                    >
                        저장
                    </button>
                </div>
            </Card>

            <Card>
                <h2 className="font-semibold">편집자</h2>
                <p className="mt-1 text-sm text-surface-500 dark:text-surface-400">
                    지정한 직원은 이 규정만 편집·확정·정정할 수 있습니다. 기관관리자({admins.map((a) => a.name || a.email).join(', ') || '없음'})는 지정하지 않아도 모든 규정을 편집합니다.
                </p>
                {!users ? (
                    <Spinner />
                ) : staff.length === 0 ? (
                    <p className="mt-3 text-sm text-surface-500 dark:text-surface-400">지정할 수 있는 직원이 없습니다. 직원이 초대코드로 가입하면 여기에 표시됩니다.</p>
                ) : (
                    <ul className="mt-3 space-y-1">
                        {staff.map((u) => (
                            <li key={u.uid}>
                                <label className="flex items-center gap-2 text-sm">
                                    <input
                                        type="checkbox"
                                        checked={editors.includes(u.uid)}
                                        onChange={(e) => setEditors(e.target.checked ? [...editors, u.uid] : editors.filter((x) => x !== u.uid))}
                                    />
                                    {u.name || '(이름 없음)'} <span className="text-surface-500 dark:text-surface-400">{u.email}</span>
                                </label>
                            </li>
                        ))}
                    </ul>
                )}
                <button
                    type="button"
                    className="btn-primary mt-3"
                    disabled={busy || !editorsChanged}
                    onClick={() => void run(() => callFn('setRegulationEditors', { orgId, regId: reg.id, editorUids: editors, editorsRevision: reg.editorsRevision }), '편집자를 저장했습니다.')}
                >
                    편집자 저장
                </button>
            </Card>

            <Card>
                <h2 className="font-semibold">공개 범위</h2>
                <p className="mt-1 text-sm text-surface-500 dark:text-surface-400">
                    누가 이 규정의 확정본을 볼 수 있는지 정합니다. 기관관리자와 이 규정의 편집자는 언제나 볼 수 있습니다.
                </p>
                <fieldset className="mt-3 space-y-2">
                    <legend className="sr-only">공개 범위</legend>
                    <label className="flex items-center gap-2 text-sm">
                        <input type="radio" name="visibility" checked={visibility === 'all'} onChange={() => setVisibility('all')} />
                        <span className="font-medium">전체 직원</span>
                        <span className="text-surface-500 dark:text-surface-400">— 기관의 모든 직원이 봅니다</span>
                    </label>
                    <label className="flex items-center gap-2 text-sm">
                        <input type="radio" name="visibility" checked={visibility === 'restricted'} onChange={() => setVisibility('restricted')} />
                        <span className="font-medium">지정한 직원만</span>
                        <span className="text-surface-500 dark:text-surface-400">— 다른 직원의 목록·검색에서 보이지 않습니다</span>
                    </label>
                </fieldset>
                {visibility === 'restricted' &&
                    (!users ? (
                        <Spinner />
                    ) : staff.length === 0 ? (
                        <p className="mt-3 text-sm text-surface-500 dark:text-surface-400">지정할 수 있는 직원이 없습니다.</p>
                    ) : (
                        <ul className="mt-3 space-y-1 rounded-xl border border-surface-200 p-3 dark:border-surface-700">
                            {staff.map((u) => {
                                const isEditor = reg.editorUids.includes(u.uid);
                                return (
                                    <li key={u.uid}>
                                        <label className={`flex items-center gap-2 text-sm ${isEditor ? 'text-surface-400' : ''}`}>
                                            <input
                                                type="checkbox"
                                                disabled={isEditor}
                                                checked={isEditor || viewers.includes(u.uid)}
                                                onChange={(e) => setViewers(e.target.checked ? [...viewers, u.uid] : viewers.filter((x) => x !== u.uid))}
                                            />
                                            {u.name || '(이름 없음)'} <span className="text-surface-500 dark:text-surface-400">{u.email}</span>
                                            {isEditor && <span className="badge-neutral">편집자</span>}
                                        </label>
                                    </li>
                                );
                            })}
                        </ul>
                    ))}
                <button
                    type="button"
                    className="btn-primary mt-3"
                    disabled={busy || !viewersChanged}
                    onClick={() =>
                        void run(
                            () =>
                                callFn('setRegulationViewers', {
                                    orgId,
                                    regId: reg.id,
                                    visibility,
                                    viewerUids: visibility === 'restricted' ? viewers.filter((v) => !reg.editorUids.includes(v)) : [],
                                    viewersRevision: reg.viewersRevision ?? 0,
                                }),
                            visibility === 'restricted' ? '공개 범위를 지정한 직원만으로 저장했습니다.' : '전체 직원에게 공개합니다.',
                        )
                    }
                >
                    공개 범위 저장
                </button>
            </Card>
            <Card>
                <h2 className="font-semibold">{reg.status === 'archived' ? '보관 해제' : '보관'}</h2>
                <p className="mt-1 text-sm text-surface-500 dark:text-surface-400">
                    보관하면 읽기 전용이 되고 왼쪽 메뉴에서 빠집니다. 규정 목록의 [보관] 단추로 모아 볼 수 있습니다. 확정본과 이력은 그대로 남습니다.
                </p>
                <button
                    type="button"
                    className={reg.status === 'archived' ? 'btn-secondary mt-3' : 'btn-soft-red mt-3'}
                    disabled={busy}
                    onClick={() =>
                        void run(async () => {
                            await callFn('archiveRegulation', { orgId, regId: reg.id, archived: reg.status !== 'archived' });
                            if (reg.status !== 'archived') navigate('/app');
                        }, '처리했습니다.')
                    }
                >
                    {reg.status === 'archived' ? '보관 해제' : '이 규정 보관'}
                </button>
            </Card>

            {/* 확정본이 있는 실제 규정만 폐지한다(확정본이 없으면 삭제, 연습 규정은 연습 끝내기) */}
            {hasCommit && !reg.practice && reg.status === 'active' && <AbolishCard orgId={orgId} reg={reg} />}

            <Card className="border-red-200 dark:border-red-900/60">
                <h2 className="font-semibold text-red-600 dark:text-red-400">규정 삭제</h2>
                {hasCommit ? (
                    <p className="mt-1 text-sm text-surface-500 dark:text-surface-400">
                        확정본이 있는 규정은 개정 이력을 보존하기 위해 삭제할 수 없습니다. 의결로 없앤 규정은 위의 폐지를, 목록만 정리하려면 보관을 이용하세요.
                    </p>
                ) : (
                    <>
                        <p className="mt-1 text-sm text-surface-500 dark:text-surface-400">
                            아직 확정본이 없는 규정이라 삭제할 수 있습니다. 작업 초안과 편집자 지정이 함께 지워지며 되돌릴 수 없습니다. 삭제한 사실은 접속기록에
                            남습니다.
                        </p>
                        <label className="label mt-3" htmlFor="del-name">
                            확인을 위해 규정 이름 「{reg.name}」을 그대로 입력하세요
                        </label>
                        <input id="del-name" className="input" autoComplete="off" value={confirmName} onChange={(e) => setConfirmName(e.target.value)} placeholder={reg.name} />
                        <button
                            type="button"
                            className="btn-soft-red mt-3"
                            disabled={busy || confirmName.trim() !== reg.name}
                            onClick={() =>
                                void run(async () => {
                                    await callFn('deleteRegulation', { orgId, regId: reg.id, confirmName: confirmName.trim() });
                                    navigate('/app', { replace: true });
                                }, '규정을 삭제했습니다.')
                            }
                        >
                            이 규정 삭제
                        </button>
                    </>
                )}
            </Card>
        </div>
    );
}
