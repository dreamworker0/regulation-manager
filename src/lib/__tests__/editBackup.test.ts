// @vitest-environment jsdom
/**
 * 저장 안 한 조문 임시 보관 — 로그아웃·계정 바뀜 때 모두 지운다(2026-12-13 보안 점검)
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { backupKey, clearAllBackups, readBackup, writeBackup, type ArticleFields } from '../editBackup';

const f: ArticleFields = { type: '조', number: '1', title: '목적', body: '본문', note: '', parent: '' };

describe('editBackup', () => {
    beforeEach(() => sessionStorage.clear());

    it('임시 보관만 지우고 다른 값은 그대로 둔다', () => {
        writeBackup(backupKey('org', 'reg-1', 'a1'), f);
        writeBackup(backupKey('org', 'reg-2', undefined), f);
        sessionStorage.setItem('other', 'keep');
        clearAllBackups();
        expect(readBackup(backupKey('org', 'reg-1', 'a1'))).toBeNull();
        expect(readBackup(backupKey('org', 'reg-2', undefined))).toBeNull();
        expect(sessionStorage.getItem('other')).toBe('keep');
    });
});
