/**
 * useOrgApplication — 기관 신청 폼 로직 (차량운행일지 useOrgApplication 이식)
 *
 * 폼 상태, 파일 처리(검증·축소·드래그), 제출을 맡는다.
 *
 * 제출은 콜러블 submitOrgApplication 하나로 끝난다. 이 함수는 **비로그인 호출을 허용**하고
 * App Check도 강제하지 않는다(인앱 브라우저로 신청 링크를 여는 기관을 막지 않기 위해서다 —
 * 서버 주석 참고). 그래서 익명 로그인도 하지 않는다. 방어선은 서버의 이메일·IP·전역 상한과
 * 시스템 관리자 심사다.
 *
 * 서버는 저장 전에 서류를 판별(프리스크린)하고, 비영리 증빙이 아니면 failed-precondition으로
 * 거절한다. 이때 기관 문서도 파일도 생기지 않으므로, 파일만 비워 다시 올리게 한다.
 */
import { useCallback, useEffect, useRef, useState, type ChangeEvent, type DragEvent, type FormEvent } from 'react';
import { useAuth } from './useAuth';
import { callFn, CallError } from '../lib/callables';
import { PRIVACY_VERSION, TERMS_VERSION } from '../lib/legal';
import { blobToBase64, compressImage, formatPhoneNumber } from '../lib/imageFile';
import { isMobilePhone, MOBILE_PHONE_MESSAGE } from '../../shared/contact/phone';

/** 서버 화이트리스트와 같은 형식만 받는다 (submitOrgApplication ALLOWED_MIME_TYPES) */
const ALLOWED_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'application/pdf'];
const MAX_FILE_SIZE = 5 * 1024 * 1024;

/** 서비스 대상이 아닌 기관 유형 — 서버 autoVerifyDocument의 BLOCKED_CATEGORIES와 같다 */
const BLOCKED_CATEGORIES = [
    { category: '종교단체', keywords: ['교회', '사찰', '성당', '수도원', '선교'] },
    { category: '학교', keywords: ['학교', '초등학교', '중학교', '고등학교', '대학교', '유치원', '어린이집'] },
    { category: '병원', keywords: ['병원', '의원', '한의원', '치과', '클리닉'] },
];

export type SubmitStage = '' | 'preparing' | 'analyzing';

interface SubmitReq {
    orgName: string;
    applicantName: string;
    applicantEmail: string;
    applicantPhone: string;
    message: string;
    imageBase64: string;
    imageMimeType: string;
    agreedTerms: boolean;
    agreedPrivacy: boolean;
    termsVersion: string;
    privacyVersion: string;
}

export interface OrgApplicationForm {
    applicantName: string;
    orgName: string;
    applicantEmail: string;
    applicantPhone: string;
    message: string;
}

export default function useOrgApplication() {
    const fileInputRef = useRef<HTMLInputElement | null>(null);
    const { user, loading: authLoading } = useAuth();

    const [form, setForm] = useState<OrgApplicationForm>({
        applicantName: '',
        orgName: '',
        applicantEmail: '',
        applicantPhone: '',
        message: '',
    });
    const [file, setFile] = useState<File | null>(null);
    const [preview, setPreview] = useState<string | null>(null);
    const [stage, setStage] = useState<SubmitStage>('');
    const [error, setError] = useState('');
    const [isDragging, setIsDragging] = useState(false);
    const [success, setSuccess] = useState(false);
    const [agreeTerms, setAgreeTerms] = useState(false);
    const [agreePrivacy, setAgreePrivacy] = useState(false);

    // 로그인한 상태로 왔으면 이름·이메일을 채운다 (비워 둔 칸만)
    useEffect(() => {
        if (authLoading || !user) return;
        setForm((prev) => ({
            ...prev,
            applicantName: prev.applicantName || user.displayName || '',
            applicantEmail: prev.applicantEmail || user.email || '',
        }));
    }, [user, authLoading]);

    // 미리보기 URL 정리
    useEffect(() => {
        return () => {
            if (preview) URL.revokeObjectURL(preview);
        };
    }, [preview]);

    const handleChange = useCallback((e: ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => {
        const { name, value } = e.target;
        setForm((prev) => ({ ...prev, [name]: value }));
    }, []);

    const handlePhoneChange = useCallback((e: ChangeEvent<HTMLInputElement>) => {
        setForm((prev) => ({ ...prev, applicantPhone: formatPhoneNumber(e.target.value) }));
    }, []);

    const clearFile = useCallback(() => {
        setFile(null);
        setPreview(null);
        if (fileInputRef.current) fileInputRef.current.value = '';
    }, []);

    const processFile = useCallback((f: File | undefined) => {
        if (!f) return;
        if (!ALLOWED_TYPES.includes(f.type)) {
            setError('JPG·PNG·WebP 이미지 또는 PDF 파일만 올릴 수 있습니다.');
            return;
        }
        if (f.size > MAX_FILE_SIZE) {
            setError('파일 크기는 5MB 이하여야 합니다.');
            return;
        }
        setError('');
        setFile(f);
        setPreview(URL.createObjectURL(f));
    }, []);

    const handleFileChange = useCallback(
        (e: ChangeEvent<HTMLInputElement>) => processFile(e.target.files?.[0]),
        [processFile],
    );

    const handleDragOver = useCallback((e: DragEvent<HTMLElement>) => {
        e.preventDefault();
        e.stopPropagation();
        setIsDragging(true);
    }, []);
    const handleDragLeave = useCallback((e: DragEvent<HTMLElement>) => {
        e.preventDefault();
        e.stopPropagation();
        setIsDragging(false);
    }, []);
    const handleDrop = useCallback(
        (e: DragEvent<HTMLElement>) => {
            e.preventDefault();
            e.stopPropagation();
            setIsDragging(false);
            processFile(e.dataTransfer.files[0]);
        },
        [processFile],
    );

    const handleSubmit = useCallback(
        async (e: FormEvent<HTMLFormElement>) => {
            e.preventDefault();
            const orgName = form.orgName.trim();
            const applicantName = form.applicantName.trim();
            const applicantEmail = form.applicantEmail.trim();
            const applicantPhone = form.applicantPhone.trim();

            // 전화번호는 서버도 필수로 검사한다 — 승인·반려 알림톡 수신 번호
            if (!orgName || !applicantName || !applicantEmail || !applicantPhone) {
                setError('필수 항목을 모두 입력해 주세요.');
                return;
            }
            if (!/^\S+@\S+\.\S+$/.test(applicantEmail)) {
                setError('이메일 주소를 확인해 주세요.');
                return;
            }
            // 알림톡은 휴대폰으로만 받는다 — 유선 번호면 결과·초대 코드를 못 받는다(2026-12-08, 서버도 같은 검사)
            if (!isMobilePhone(applicantPhone)) {
                setError(MOBILE_PHONE_MESSAGE);
                return;
            }
            const blocked = BLOCKED_CATEGORIES.find((c) => c.keywords.some((kw) => orgName.includes(kw)));
            if (blocked) {
                setError(`죄송합니다. ${blocked.category}는 현재 서비스 대상이 아닙니다.`);
                return;
            }
            if (!file) {
                setError('비영리 증빙서류를 올려 주세요.');
                return;
            }
            // 버튼 disabled로도 막지만 한 번 더 — 서버도 같은 검사를 한다
            if (!agreeTerms || !agreePrivacy) {
                setError('이용약관과 개인정보 처리방침에 동의해 주세요.');
                return;
            }

            setError('');
            try {
                setStage('preparing');
                let blob: Blob = file;
                let mimeType = file.type;
                if (file.type.startsWith('image/')) {
                    const small = await compressImage(file);
                    if (small) {
                        blob = small;
                        mimeType = 'image/jpeg';
                    }
                }
                if (blob.size > MAX_FILE_SIZE) {
                    setError('파일 크기는 5MB 이하여야 합니다.');
                    return;
                }
                const imageBase64 = await blobToBase64(blob);

                setStage('analyzing');
                await callFn<SubmitReq, { success: boolean; orgId: string }>('submitOrgApplication', {
                    orgName,
                    applicantName,
                    applicantEmail,
                    applicantPhone,
                    message: form.message.trim(),
                    imageBase64,
                    imageMimeType: mimeType,
                    // 위탁 계약(약관 제9조) 성립 근거 — 동의 사실과 동의한 문서 버전. 동의 일시는 서버가 기록한다.
                    agreedTerms: agreeTerms,
                    agreedPrivacy: agreePrivacy,
                    termsVersion: TERMS_VERSION,
                    privacyVersion: PRIVACY_VERSION,
                });
                setSuccess(true);
            } catch (err) {
                if (err instanceof CallError) {
                    if (err.code === 'failed-precondition') {
                        // 서류 판별에서 반려 — 접수되지 않았다. 서버가 확정한 사유를 보여주고 파일을 비운다.
                        setError(err.message);
                        clearFile();
                    } else if (err.code === 'resource-exhausted') {
                        setError(err.message || '요청 횟수를 초과했습니다. 잠시 후 다시 시도해 주세요.');
                    } else if (err.code === 'invalid-argument' || err.code === 'out-of-range') {
                        setError(err.message);
                    } else {
                        setError(err.message || '신청 중 오류가 발생했습니다. 다시 시도해 주세요.');
                    }
                } else {
                    setError('신청 중 오류가 발생했습니다. 다시 시도해 주세요.');
                }
            } finally {
                setStage('');
            }
        },
        [form, file, agreeTerms, agreePrivacy, clearFile],
    );

    return {
        form,
        file,
        preview,
        stage,
        submitting: stage !== '',
        error,
        isDragging,
        success,
        agreeTerms,
        agreePrivacy,
        fileInputRef,
        user,
        setAgreeTerms,
        setAgreePrivacy,
        handleChange,
        handlePhoneChange,
        handleFileChange,
        handleDragOver,
        handleDragLeave,
        handleDrop,
        handleSubmit,
    };
}
