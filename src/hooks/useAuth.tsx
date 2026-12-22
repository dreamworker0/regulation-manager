/**
 * 로그인 상태 — Firebase Auth 사용자 + users/{uid} 문서 + 커스텀 클레임.
 *
 * 권한 판단의 근거는 **클레임**(role, orgId)이다. Rules와 Functions가 클레임을 보기 때문이다.
 * 클레임은 users 문서가 바뀌면 서버 트리거(setCustomClaims)가 갱신하는데, 브라우저의 ID 토큰은
 * 저절로 새로 받지 않는다. 그래서 users 문서의 role·organizationId가 토큰 클레임과 다르면
 * 토큰을 강제로 새로 받는다(가입 직후 "권한 없음"이 뜨는 문제 방지 — 차량운행일지 claimsSync와 같은 이유).
 */
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { onAuthStateChanged, signInWithPopup, signOut as fbSignOut, type User } from 'firebase/auth';
import { doc, onSnapshot } from 'firebase/firestore';
import { auth, db, googleProvider } from '../lib/firebase';
import { clearDriveToken } from '../lib/exportGoogleDocs';
import { clearCommitCache } from '../lib/regulationData';
import { clearOrgLogoCache } from '../lib/orgLogo';
import { clearAllBackups } from '../lib/editBackup';
import { Notice } from '../components/common/ui';

export type Role = 'superAdmin' | 'admin' | 'employee';

export interface UserDoc {
    email?: string;
    name?: string;
    role?: Role;
    organizationId?: string | null;
    status?: 'active' | 'disabled';
    phone?: string;
}

interface Claims {
    role: Role | null;
    orgId: string | null;
}

export interface AuthState {
    user: User | null;
    userDoc: UserDoc | null;
    /** 토큰 클레임 기준 권한 */
    role: Role | null;
    orgId: string | null;
    isSuperAdmin: boolean;
    isAdmin: boolean;
    loading: boolean;
    signInWithGoogle: () => Promise<void>;
    signOut: () => Promise<void>;
    /** 서버가 클레임을 바꾼 직후(가입·역할 변경) 토큰을 새로 받는다 */
    refreshClaims: () => Promise<void>;
}

const AuthContext = createContext<AuthState | null>(null);

async function readClaims(user: User, force = false): Promise<Claims> {
    const t = await user.getIdTokenResult(force);
    const role = (t.claims.role as Role | undefined) ?? null;
    const orgId = (t.claims.orgId as string | undefined) || null;
    return { role, orgId };
}

export function AuthProvider({ children }: { children: ReactNode }) {
    const [user, setUser] = useState<User | null>(null);
    const [userDoc, setUserDoc] = useState<UserDoc | null>(null);
    const [claims, setClaims] = useState<Claims>({ role: null, orgId: null });
    const [loading, setLoading] = useState(true);
    const [signOutFailed, setSignOutFailed] = useState(false);

    useEffect(() => {
        let unsubDoc: (() => void) | null = null;
        // 로그인 상태가 바뀔 때마다 1씩 늘린다. await 뒤에 값이 달라졌으면 그사이 계정이 바뀐 것이라 이전 계정의
        // 클레임·구독을 반영하지 않는다 — 늦게 끝난 이전 계정 처리가 새 계정 상태를 덮거나 구독이 새는 것을 막는다(2026-11-14)
        let gen = 0;
        let lastUid: string | null = null;
        const unsubAuth = onAuthStateChanged(auth, async (u) => {
            const my = ++gen;
            unsubDoc?.();
            unsubDoc = null;
            setUser(u);
            // 로그아웃하거나 다른 계정으로 바뀌면 이전 계정의 캐시(확정본 본문·로고)와 저장 안 한 조문 임시 보관을 비운다(2026-11-15, 임시 보관은 2026-12-13)
            if ((u?.uid ?? null) !== lastUid) {
                if (lastUid !== null) {
                    clearCommitCache();
                    clearOrgLogoCache();
                    clearDriveToken();
                    clearAllBackups();
                }
                lastUid = u?.uid ?? null;
            }
            if (!u) {
                clearDriveToken();
                setUserDoc(null);
                setClaims({ role: null, orgId: null });
                setLoading(false);
                return;
            }
            setLoading(true);
            const first = await readClaims(u);
            if (my !== gen) return;
            setClaims(first);
            unsubDoc = onSnapshot(
                doc(db, 'users', u.uid),
                async (snap) => {
                    const data = snap.exists() ? (snap.data() as UserDoc) : null;
                    setUserDoc(data);
                    // 문서와 클레임이 다르면 서버 트리거가 클레임을 갱신했을 것이므로 토큰을 새로 받는다
                    const current = await readClaims(u);
                    if (my !== gen) return;
                    const wantRole = data?.role ?? null;
                    const wantOrg = data?.organizationId || null;
                    if (data && (current.role !== wantRole || current.orgId !== wantOrg)) {
                        // 트리거가 끝나기 전일 수 있어 잠시 뒤 한 번 더
                        for (const wait of [0, 1500, 4000]) {
                            await new Promise((r) => setTimeout(r, wait));
                            const fresh = await readClaims(u, true);
                            if (my !== gen) return;
                            setClaims(fresh);
                            if (fresh.role === wantRole && fresh.orgId === wantOrg) break;
                        }
                    } else {
                        setClaims(current);
                    }
                    setLoading(false);
                },
                () => {
                    if (my !== gen) return;
                    setUserDoc(null);
                    setLoading(false);
                },
            );
        });
        return () => {
            gen++;
            unsubDoc?.();
            unsubAuth();
        };
    }, []);

    const signInWithGoogle = useCallback(async () => {
        await signInWithPopup(auth, googleProvider);
    }, []);
    const signOut = useCallback(async () => {
        setSignOutFailed(false);
        try {
            await fbSignOut(auth);
        } catch (err) {
            // Firebase 13.5부터 브라우저 저장소가 막히면 로그아웃이 실패로 끝난다(예전에는 된 것처럼 보였다, 2026-12-22).
            // 공용 PC에서 로그아웃된 줄 알고 자리를 뜨지 않게 어느 화면에서든 알린다. 부른 쪽이 다음 화면으로 넘어가지 않게 다시 던진다
            setSignOutFailed(true);
            throw err;
        }
    }, []);
    const refreshClaims = useCallback(async () => {
        if (auth.currentUser) setClaims(await readClaims(auth.currentUser, true));
    }, []);

    const value = useMemo<AuthState>(
        () => ({
            user,
            userDoc,
            role: claims.role,
            orgId: claims.orgId,
            isSuperAdmin: claims.role === 'superAdmin',
            isAdmin: claims.role === 'admin',
            loading,
            signInWithGoogle,
            signOut,
            refreshClaims,
        }),
        [user, userDoc, claims, loading, signInWithGoogle, signOut, refreshClaims],
    );
    return (
        <AuthContext.Provider value={value}>
            {children}
            {signOutFailed && (
                <div className="fixed inset-x-4 top-4 z-[60] mx-auto max-w-md rounded-xl bg-white shadow-lg dark:bg-surface-900">
                    <Notice tone="error" title="로그아웃하지 못했습니다">
                        <p>아직 로그인된 상태입니다. 이 서비스를 연 다른 탭을 닫고 새로고침한 뒤 다시 로그아웃하세요.</p>
                        <div className="mt-2 flex gap-2">
                            <button type="button" className="btn-secondary" onClick={() => window.location.reload()}>
                                새로고침
                            </button>
                            <button type="button" className="btn-ghost" onClick={() => setSignOutFailed(false)}>
                                닫기
                            </button>
                        </div>
                    </Notice>
                </div>
            )}
        </AuthContext.Provider>
    );
}

export function useAuth(): AuthState {
    const ctx = useContext(AuthContext);
    if (!ctx) throw new Error('useAuth는 AuthProvider 안에서만 쓸 수 있습니다.');
    return ctx;
}
