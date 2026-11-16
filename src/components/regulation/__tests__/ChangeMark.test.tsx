// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import type { Article, CommitChange } from '../../../../shared/regulation';
import { ChangeMarkedArticle, changeMarksFor } from '../ChangeMark';

afterEach(cleanup);

const art = (body: string): Article => ({ id: 'p2', order: 0, type: '항', number: '②', title: '', body, note: '', parent: 'a3' });
const MOD: CommitChange = { articleId: 'p2', kind: '수정', before: art('오전 9시부터 오후 6시까지'), after: art('오전 8시 30분부터 오후 5시 30분까지'), fields: [] };

describe('고른 판에서 바뀐 조문 표시(2026-11-16)', () => {
    it('개정 판이면 바뀐 조문을, 첫 판·기준본이면 비운다', () => {
        expect([...changeMarksFor({ mode: 'AMENDMENT', sequence: 2, changes: [MOD] }, 1).keys()]).toEqual(['p2']);
        expect(changeMarksFor({ mode: 'AMENDMENT', sequence: 1, changes: [MOD] }, 1).size).toBe(0);
        expect(changeMarksFor({ mode: 'BASELINE', sequence: 3, changes: [MOD] }, 1).size).toBe(0);
        expect(changeMarksFor(null, 1).size).toBe(0);
    });

    it('단추를 누르면 바꾸기 전·후, 사유, 개정이력 링크를 펼친다', () => {
        render(
            <MemoryRouter>
                <ChangeMarkedArticle change={MOD} version="v1.1" reason="근무 시작 시간 조정" historyLink="/app/r/r1/history?v=c2">
                    <p>본문</p>
                </ChangeMarkedArticle>
            </MemoryRouter>,
        );
        expect(screen.queryByText('바꾸기 전')).toBeNull();
        fireEvent.click(screen.getByRole('button', { name: /이 판에서 개정/ }));
        expect(screen.getByText('바꾸기 전')).toBeTruthy();
        expect(screen.getByText(/근무 시작 시간 조정/)).toBeTruthy();
        expect(screen.getByRole('link', { name: '개정이력에서 이 판 자세히 보기' }).getAttribute('href')).toBe('/app/r/r1/history?v=c2');
        fireEvent.click(screen.getByRole('button', { name: '바뀐 내용 닫기' }));
        expect(screen.queryByText('바꾸기 전')).toBeNull();
    });
});
