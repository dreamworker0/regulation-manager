/**
 * 접속기록 — 시스템관리자가 전체 기관의 로그인·권한 변경·서류 열람 기록을 본다
 */
import { AccessLogList } from '../../components/common/AccessLogList';
import { PageHeader } from '../../components/common/ui';

export default function AccessLogPage() {
    return (
        <div>
            <PageHeader
                title="접속기록"
                subtitle="모든 기관의 로그인, 규정 권한 변경, 신청 서류 열람 기록입니다. 1년 동안 남습니다."
            />
            <AccessLogList orgId={null} />
        </div>
    );
}
