// @vitest-environment jsdom
/**
 * 로그아웃 실패 안내 (2026-12-22 Firebase 13)
 *  - 브라우저 저장소가 막혀 로그아웃이 실패하면 아직 로그인된 상태라고 알리고, 다음 화면으로 넘어가지 않는다
 *  - 다시 눌러 성공하면 안내가 사라진다
 */
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';

const fbSignOut = vi.hoisted(() => vi.fn());
vi.mock('firebase/auth', () => ({ onAuthStateChanged: () => () => undefined, signInWithPopup: vi.fn(), signOut: fbSignOut }));
vi.mock('firebase/firestore', () => ({ doc: vi.fn(), onSnapshot: vi.fn() }));
vi.mock('../../lib/firebase', () => ({ auth: {}, db: {}, googleProvider: {} }));
vi.mock('../../lib/exportGoogleDocs', () => ({ clearDriveToken: vi.fn() }));
vi.mock('../../lib/regulationData', () => ({ clearCommitCache: vi.fn() }));
vi.mock('../../lib/orgLogo', () => ({ clearOrgLogoCache: vi.fn() }));
vi.mock('../../lib/editBackup', () => ({ clearAllBackups: vi.fn() }));

import { AuthProvider, useAuth } from '../useAuth';

afterEach(cleanup);

it('로그아웃이 실패하면 알리고 넘어가지 않으며, 다시 해서 되면 안내가 사라진다', async () => {
    const moved = vi.fn();
    function Button() {
        const { signOut } = useAuth();
        return <button onClick={() => void signOut().then(moved, () => undefined)}>나가기</button>;
    }
    render(<AuthProvider><Button /></AuthProvider>);

    fbSignOut.mockRejectedValueOnce(Object.assign(new Error('blocked'), { code: 'auth/internal-error' }));
    fireEvent.click(screen.getByText('나가기'));
    expect((await screen.findByRole('alert')).textContent).toContain('아직 로그인된 상태입니다');
    expect(moved).not.toHaveBeenCalled();

    fbSignOut.mockResolvedValueOnce(undefined);
    fireEvent.click(screen.getByText('나가기'));
    await waitFor(() => expect(moved).toHaveBeenCalledTimes(1));
    expect(screen.queryByRole('alert')).toBeNull();
});
