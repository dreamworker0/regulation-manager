/**
 * 검증 문제 — 화면이 "어느 조문의 무엇이 문제인지" 짚어줄 수 있도록 조항ID와 코드를 함께 담는다.
 */
export type IssueCode =
    | 'TOO_MANY_ARTICLES'
    | 'EMPTY_ID'
    | 'DUPLICATE_ID'
    | 'INVALID_ORDER'
    | 'DUPLICATE_ORDER'
    | 'INVALID_TYPE'
    | 'BODY_TOO_LONG'
    | 'NOTE_TOO_LONG'
    | 'MISSING_REQUIRED'
    | 'PARENT_NOT_FOUND'
    | 'PARENT_TYPE_NOT_ALLOWED'
    | 'PARENT_REQUIRED'
    | 'PARENT_CYCLE'
    | 'DUPLICATE_SIBLING_NUMBER'
    | 'RICH_NOTE_INVALID'
    | 'RICH_NOTE_LIMIT'
    | 'CONTENT_TOO_LARGE'
    | 'IMAGES_TOO_LARGE';

export interface ValidationIssue {
    code: IssueCode;
    message: string;
    articleId?: string;
}

export class RegulationValidationError extends Error {
    readonly issues: ValidationIssue[];

    constructor(issues: ValidationIssue[]) {
        super(issues.map((i) => i.message).join('\n'));
        this.name = 'RegulationValidationError';
        this.issues = issues;
    }
}
