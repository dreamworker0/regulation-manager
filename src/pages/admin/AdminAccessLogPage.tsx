/**
 * 접속기록 — 기관관리자가 자기 기관의 로그인·권한 변경 기록을 점검한다 (차량운행일지 접속기록 이식)
 */
import { useAuth } from '../../hooks/useAuth';
import { AccessLogList } from '../../components/common/AccessLogList';
import { PageHeader } from '../../components/common/ui';

export default function AdminAccessLogPage() {
    const { orgId } = useAuth();
    return (
        <div>
            <PageHeader
                title="접속기록"
                subtitle="누가 언제 어디서 로그인했는지, 직원 관리·규정 개정·편집자와 공개 범위 변경·파일 저장을 누가 했는지 1년 동안 남습니다. 개인정보 보호 기준에 따라 한 달에 한 번 이상 확인해 주세요."
            />
            {orgId && <AccessLogList orgId={orgId} />}
        </div>
    );
}
