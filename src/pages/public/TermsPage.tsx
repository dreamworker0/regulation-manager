/**
 * TODO(법무 검토): 이 이용약관은 차량운행일지 약관의 구조를 옮겨 서비스명·목적만 바꾼 **초안**이다.
 * 운영자가 정식 공개 전에 법무 검토를 받아 본문을 확정하고, src/lib/legal.ts의 TERMS_VERSION을
 * 실제 시행일로 바꿔야 한다. (자리표시 버전인 동안 화면에 "검토 전 초안" 경고가 뜬다.)
 * 특히 확인할 것: 제3조 기능 목록, 제6조 면책 범위(규정 내용의 적법성 책임), 제7조 삭제 절차,
 * 제9조 위탁 조항(개인정보 보호법 제26조 요건), 개정 이력 문구.
 */
import { Article, LegalDocLayout } from '../../components/org/public';
import { formatLegalVersion, isPlaceholderVersion, SERVICE_NAME, TERMS_VERSION } from '../../lib/legal';

/** 시행일 표기는 동의 기록에 남는 버전과 어긋나지 않도록 상수에서 파생한다. */
const EFFECTIVE_DATE = formatLegalVersion(TERMS_VERSION);

export default function TermsPage() {
    return (
        <LegalDocLayout title="이용약관" effectiveDate={EFFECTIVE_DATE} placeholder={isPlaceholderVersion(TERMS_VERSION)}>
            <Article title="제1조 (목적)">
                <p>
                    본 약관은 {SERVICE_NAME} 서비스(이하 &quot;서비스&quot;)의 이용 조건 및 절차, 이용자와 서비스 제공자의 권리·의무·책임사항을
                    규정함을 목적으로 합니다.
                </p>
            </Article>

            <Article title="제2조 (서비스 대상)">
                <p>
                    본 서비스는 다음에 해당하는 기관을 대상으로 하며, 기관 인증을 거쳐 <strong>무료</strong>로 제공됩니다.
                </p>
                <ul className="ml-2 list-inside list-disc space-y-1">
                    <li>사회복지기관 (사회복지법인, 사회복지시설 등)</li>
                    <li>비영리단체 (비영리법인, 비영리민간단체 등)</li>
                </ul>
                <p>
                    영리 목적의 일반 기업은 본 서비스의 사용 대상이 아니며, 신청 시 <strong>거부</strong>될 수 있습니다.
                </p>
            </Article>

            <Article title="제3조 (서비스 내용)">
                <p>서비스는 다음의 기능을 제공합니다.</p>
                <ul className="ml-2 list-inside list-disc space-y-1">
                    <li>기관 규정의 개정 초안 작성, 변경 검토, 승인 후 개정 확정</li>
                    <li>날짜별 현행 규정 조회</li>
                    <li>개정 연혁 표기 및 신구조문대비표 생성</li>
                    <li>내용 변경이 없는 단순 정정과 그 기록</li>
                    <li>규정별 편집자 지정 등 기관 내 권한 관리</li>
                    <li>AI 기반 비영리 증빙서류 검증 (기관 신청 심사)</li>
                </ul>
            </Article>

            <Article title="제4조 (이용자의 의무)">
                <ul className="ml-2 list-inside list-disc space-y-1">
                    <li>이용자는 정확한 기관 정보를 제공해야 합니다.</li>
                    <li>타인의 계정을 무단으로 사용할 수 없습니다.</li>
                    <li>서비스를 부정한 목적으로 이용할 수 없습니다.</li>
                    <li>이용자는 관련 법령과 본 약관의 규정을 준수해야 합니다.</li>
                </ul>
            </Article>

            <Article title="제5조 (서비스의 변경 및 중단)">
                <ul className="ml-2 list-inside list-disc space-y-1">
                    <li>서비스 제공자는 서비스의 내용을 변경하거나 일부 또는 전부를 중단할 수 있습니다.</li>
                    <li>서비스 변경 또는 중단 시 사전에 공지합니다. 다만, 긴급한 경우 사후에 공지할 수 있습니다.</li>
                    <li>무료로 제공되는 서비스의 변경·중단에 대해 별도의 보상을 하지 않습니다.</li>
                </ul>
            </Article>

            <Article title="제6조 (면책 조항)">
                <ul className="ml-2 list-inside list-disc space-y-1">
                    <li>
                        서비스는 규정의 작성·개정·보관을 돕는 도구이며, <strong>규정 내용의 적법성·타당성과 기관 내부 의결 절차의 이행</strong>에
                        대한 책임은 기관에 있습니다.
                    </li>
                    <li>서비스가 자동으로 만드는 연혁 표기·신구조문대비표는 이용자가 확정 전에 확인해야 합니다.</li>
                    <li>서비스 제공자는 AI 서류 판별 결과의 정확성을 보장하지 않으며, 최종 승인 여부는 심사를 거쳐 정합니다.</li>
                    <li>천재지변, 시스템 장애 등 불가항력으로 인한 서비스 중단에 대해 책임을 지지 않습니다.</li>
                    <li>이용자가 입력한 데이터의 정확성에 대한 책임은 이용자에게 있습니다.</li>
                </ul>
            </Article>

            <Article title="제7조 (기관 삭제 및 탈퇴)">
                <ul className="ml-2 list-inside list-disc space-y-1">
                    <li>
                        기관 관리자는 설정에서 서비스를 해지하거나 서비스 관리자에게 기관 삭제를 요청할 수 있습니다. 삭제(해지) 후 30일 동안은
                        복구할 수 있으며, 30일이 지나면 해당 기관의 모든 데이터(규정 본문, 개정 이력, 구성원 정보 등)가 파기되어 되돌릴 수 없습니다.
                        기관은 삭제 전에 필요한 규정과 이력을 직접 보관해야 합니다.
                    </li>
                    <li>기관을 삭제하면 소속 직원은 즉시 접근이 차단되고, 30일 뒤 직원의 서비스 정보도 함께 파기됩니다.</li>
                </ul>
            </Article>

            <Article title="제8조 (약관의 변경)">
                <p>
                    본 약관은 필요 시 변경될 수 있으며, 변경 사항은 서비스 내 공지를 통해 안내합니다. 변경된 약관에 동의하지 않는 경우
                    서비스 이용을 중단할 수 있습니다.
                </p>
            </Article>

            {/*
              제9조 — 개인정보 보호법 제26조 제1항이 위탁 시 문서에 포함하도록 정한 항목을 전부 담는다
              (목적 외 처리 금지 / 기술적·관리적 보호조치 / 목적과 범위 / 재위탁 제한 / 접근 제한 등 안전성 확보조치 /
              관리 현황 점검 등 감독 / 손해배상 책임). 수탁자 목록·국외 이전은 처리방침 제7조·제8조가 단일 원본이다.
            */}
            <Article title="제9조 (개인정보 처리의 위탁)">
                <div className="rounded-xl border border-primary-200 dark:border-primary-800 bg-primary-50 dark:bg-primary-900/30 px-4 py-3">
                    <p className="mb-2 font-medium text-primary-800 dark:text-primary-200">개인정보처리자는 기관입니다</p>
                    <p className="text-xs text-primary-700 dark:text-primary-300">
                        서비스를 이용하는 <strong>기관이 소속 직원 개인정보의 개인정보처리자(위탁자)</strong>이며, 서비스 제공자는 기관의 위탁을
                        받아 개인정보를 처리하는 <strong>수탁자</strong>입니다. 기관은 서비스 이용을 신청할 때 본 조에 따라 개인정보 처리업무를
                        서비스 제공자에게 위탁합니다.
                    </p>
                </div>

                <p className="font-medium text-surface-700 dark:text-surface-200">① 위탁업무의 목적 및 범위</p>
                <ul className="ml-2 list-inside list-disc space-y-1 text-xs">
                    <li>제3조의 서비스 기능 제공 (규정 본문·개정 이력의 저장·조회·출력, 작성자·승인자 기록, 안내 발송)</li>
                    <li>이용자 인증 및 역할 기반 접근 권한 관리</li>
                    <li>서비스의 운영·유지보수, 장애 대응 및 문의 처리</li>
                    <li>위탁 대상 개인정보 항목은 개인정보 처리방침 제1조에 따릅니다.</li>
                </ul>

                <p className="font-medium text-surface-700 dark:text-surface-200">② 목적 외 처리 금지</p>
                <p className="text-xs">
                    서비스 제공자는 위탁받은 개인정보를 제1항의 목적 범위를 넘어 이용하거나 제3자에게 제공하지 않습니다. 법령에 의한 요청이 있는
                    경우에만 관련 법률에 따라 제공될 수 있습니다.
                </p>

                <p className="font-medium text-surface-700 dark:text-surface-200">③ 기술적·관리적 보호조치 및 접근 제한</p>
                <p className="text-xs">
                    서비스 제공자는 개인정보 처리방침 제10조에 정한 보호조치를 이행합니다. 기관별 데이터는 보안 규칙으로 격리되며, 개인정보에
                    접근할 수 있는 권한은 업무 수행에 필요한 최소한의 범위로 제한합니다.
                </p>

                <p className="font-medium text-surface-700 dark:text-surface-200">④ 재위탁 제한</p>
                <ul className="ml-2 list-inside list-disc space-y-1 text-xs">
                    <li>
                        서비스 제공자는 위탁업무 수행에 필수적인 범위에서만 제3자에게 다시 위탁(재위탁)하며, 그 수탁자와 업무 범위를 개인정보
                        처리방침 제6조에 공개합니다.
                    </li>
                    <li>
                        기관은 본 조에 동의함으로써 <strong>처리방침 제6조에 공개된 범위의 재위탁에 동의</strong>합니다. 그 밖의 재위탁은 기관의
                        사전 동의 없이 하지 않습니다.
                    </li>
                    <li>
                        재위탁 대상이나 업무 내용이 변경되는 경우 처리방침을 통해 지체 없이 공개하며, 기관이 변경 내용에 동의하지 않는 경우
                        제7조에 따라 기관 삭제를 요청할 수 있습니다.
                    </li>
                </ul>

                <p className="font-medium text-surface-700 dark:text-surface-200">⑤ 관리 현황 점검 등 감독</p>
                <ul className="ml-2 list-inside list-disc space-y-1 text-xs">
                    <li>기관은 서비스 제공자의 개인정보 처리 현황을 점검할 수 있으며, 서비스 제공자는 이에 성실히 협조합니다.</li>
                    <li>서비스 제공자는 기관의 요청 시 위탁업무와 관련한 개인정보 처리 현황을 제공합니다.</li>
                    <li>기관은 소속 직원의 서비스 내 접근 권한을 직접 부여·변경·말소할 수 있습니다.</li>
                </ul>

                <p className="font-medium text-surface-700 dark:text-surface-200">⑥ 손해배상 책임</p>
                <p className="text-xs">
                    서비스 제공자가 본 조의 의무를 위반하여 개인정보가 분실·도난·유출·위조·변조 또는 훼손되어 기관 또는 정보주체에게 손해가
                    발생한 경우, 서비스 제공자는 그 범위에서 책임을 부담합니다. 다만 제6조(면책 조항)에 해당하는 사유로 인한 손해는 제외합니다.
                </p>

                <p className="font-medium text-surface-700 dark:text-surface-200">⑦ 기관(위탁자)의 의무</p>
                <ul className="ml-2 list-inside list-disc space-y-1 text-xs">
                    <li>기관은 소속 직원에게 개인정보의 수집·이용 및 본 위탁 사실을 고지할 책임이 있습니다.</li>
                    <li>
                        소속 직원의 개인정보 열람·정정·삭제 요구는 개인정보처리자인 기관이 처리하며, 서비스 제공자는 처리에 필요한 기술적 협조를
                        제공합니다.
                    </li>
                    <li>
                        개인정보 유출이 확인된 경우 정보주체 통지 및 관계 기관 신고는 기관이 수행하며, 서비스 제공자는 유출 사실을 인지한 즉시
                        기관에 통지하고 필요한 자료를 제공합니다.
                    </li>
                    <li>규정 본문에는 업무상 필요하지 않은 개인정보(이용자·직원의 주민등록번호, 연락처 등)를 적지 않아야 합니다.</li>
                </ul>
            </Article>

            <footer className="space-y-2 border-t border-surface-100 dark:border-surface-800 pt-4 text-center text-xs text-surface-500 dark:text-surface-400">
                <p>본 약관은 {EFFECTIVE_DATE}부터 시행됩니다.</p>
                {/* 지난 개정의 날짜는 고정 문자열로 남긴다 — EFFECTIVE_DATE로 쓰면 다음 개정 때 과거 내용이 새 날짜로 바뀐다 */}
                <p>개정 이력 · {EFFECTIVE_DATE} 최초 시행</p>
            </footer>
        </LegalDocLayout>
    );
}
