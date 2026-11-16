// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import type { Article } from '../../../../shared/regulation';
import { DraftFullView } from '../DraftFullView';

afterEach(cleanup);

const row = (id: string, type: Article['type'], number: string, title: string, body: string, parent = ''): Article => ({ id, order: 0, type, number, title, body, note: '', parent });
const ROWS = [
    row('c1', '장', '제1장', '총칙', ''),
    row('a1', '조', '제1조', '목적', '이 규정은 인사를 정한다.', 'c1'),
    row('a2', '조', '제2조', '정의', '', 'c1'),
    row('a3', '조', '제3조', '채용', '', 'c1'),
    row('p1', '항', '①', '', '공개 채용을 원칙으로 한다.', 'a3'),
];

describe('작업 초안 전체 보기(2026-11-16)', () => {
    it('초안을 이어서 보여 주고, 확정 전임을 표시한다', () => {
        render(<DraftFullView rows={ROWS} onOpen={vi.fn()} onClose={vi.fn()} />);
        expect(screen.getByText('작업 초안 · 아직 확정 전')).toBeTruthy();
        expect(screen.getByText('이 규정은 인사를 정한다.')).toBeTruthy();
        expect(screen.getByText('공개 채용을 원칙으로 한다.')).toBeTruthy();
    });

    it('본문도 하위 항목도 없는 조만 (본문 없음)', () => {
        render(<DraftFullView rows={ROWS} onOpen={vi.fn()} onClose={vi.fn()} />);
        // 제2조는 비어 있고, 제3조는 본문은 없지만 ①항이 있다
        expect(screen.getAllByText('(본문 없음)')).toHaveLength(1);
    });

    it('[고치기]나 줄을 누르면 그 조문을 연다', () => {
        const onOpen = vi.fn();
        render(<DraftFullView rows={ROWS} onOpen={onOpen} onClose={vi.fn()} />);
        fireEvent.click(screen.getByRole('button', { name: '제1조(목적) 고치기' }));
        expect(onOpen).toHaveBeenLastCalledWith(ROWS[1]);
        fireEvent.click(screen.getByText('공개 채용을 원칙으로 한다.'));
        expect(onOpen).toHaveBeenLastCalledWith(ROWS[4]);
        expect(onOpen).toHaveBeenCalledTimes(2);
    });

    it('✕로 닫는다', () => {
        const onClose = vi.fn();
        render(<DraftFullView rows={ROWS} onOpen={vi.fn()} onClose={onClose} />);
        fireEvent.click(screen.getByRole('button', { name: '전체 보기 닫기' }));
        expect(onClose).toHaveBeenCalledTimes(1);
    });
});
