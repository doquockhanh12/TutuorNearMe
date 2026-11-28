/**
 * Single Source of Truth (SSOT) cho Điều khoản sử dụng, Chính sách nền tảng,
 * Bản cam kết Tutor/Learner, Thể lệ Tutor Rewards V2.0 (15 Điều) và 14 Văn bản pháp luật.
 * Đồng bộ tuyệt đối với bộ tài liệu Baseline 27/11/2026 (API 4.18–4.19, Chính sách & Điều khoản A–J,
 * Thể lệ Tutor Rewards V2.0, Auth V5.0).
 */

export const LEGAL_BASELINE_DATE = '27/11/2026';

export const POLICY_VERSIONS = Object.freeze({
  terms: {
    type: 'terms_of_service',
    version: '1.0-2026-11-27',
    effectiveStatus: 'approved_internal_draft',
    contentHash: 'sha256:tnm-tos-v1.0-20261127-baseline',
    title: 'Điều khoản sử dụng và Chính sách TutorNearMe',
  },
  tutorCommitment: {
    type: 'role_commitment_tutor',
    role: 'tutor',
    version: '1.0-2026-11-27',
    effectiveStatus: 'approved_internal_draft',
    contentHash: 'sha256:tnm-commit-tutor-v1.0-20261127-baseline',
    title: 'Bản cam kết khai báo thông tin và tuân thủ quy định tham gia giảng dạy',
  },
  learnerCommitment: {
    type: 'role_commitment_learner',
    role: 'learner',
    version: '1.0-2026-11-27',
    effectiveStatus: 'approved_internal_draft',
    contentHash: 'sha256:tnm-commit-learner-v1.0-20261127-baseline',
    title: 'Bản cam kết dành cho Chủ tài khoản Người học / Phụ huynh',
  },
  rewardsV2: {
    type: 'tutor_rewards_rules',
    policyId: 'tutor_of_the_year_reward',
    version: 'V2.0-2026-11-27',
    effectiveStatus: 'approved_internal_draft',
    contentHash: 'sha256:tnm-rewards-v2.0-20261127-baseline',
    title: 'Thể lệ chương trình Tutor Rewards V2.0 — Gia sư của năm',
  },
});

export const INTERNAL_DRAFT_NOTICE =
  'Trạng thái hiệu lực (Baseline 27/11/2026): Nội dung nghiệp vụ đã được phê duyệt nội bộ, chưa ban hành đối ngoại chính thức. Chỉ có hiệu lực vận hành thương mại sau khi hoàn tất thông tin pháp nhân, thẩm định pháp lý, nhà cung cấp thanh toán, quy trình hỗ trợ và đối tác tiếp nhận đóng góp hợp pháp.';

export const DATA_COLLECTION_NOTICE = Object.freeze({
  title: 'Thông báo mục đích & căn cứ xử lý dữ liệu cá nhân (Trước khi thu thập)',
  lawRef: 'Luật Bảo vệ dữ liệu cá nhân 91/2025/QH15 (Điều 24) & Nghị định 356/2025/NĐ-CP',
  points: [
    'Dữ liệu định danh eKYC (họ tên pháp lý, ngày sinh kiểm tra đủ 18 tuổi, định danh chủ thể duy nhất) chỉ phục vụ xác minh tài khoản, chống tự giao kết và tuân thủ pháp luật.',
    'Hồ sơ chức vụ/nghề nghiệp và đơn vị học tập/công tác chỉ phục vụ kiểm soát lớp hợp pháp và phòng ngừa xung đột lợi ích — không tự động công khai giấy tờ riêng tư.',
    'Dữ liệu học viên thực tế (tên, lớp, trường) được tách biệt khỏi tên pháp lý chủ tài khoản Learner, không công khai tổ hợp nhận diện trẻ em, địa chỉ học hay CCCD.',
    'Theo Điều 24 Luật 91/2025/QH15, việc công bố/tiết lộ đời sống riêng tư hoặc bí mật cá nhân của trẻ từ đủ 7 tuổi bắt buộc có sự đồng ý của cả trẻ và người đại diện theo pháp luật.',
    'Chấp thuận Điều khoản sử dụng độc lập với căn cứ xử lý dữ liệu hợp pháp; người dùng có quyền xem lại, tải về, từ chối và thực hiện quyền chủ thể dữ liệu theo pháp luật.',
  ],
});

/** 3 văn bản giáo dục cốt lõi bắt buộc gắn kèm mọi thông báo chặn lớp học (API 4.19.2) */
export const EDUCATION_LAW_REFS = Object.freeze([
  {
    code: 'Thông tư 29/2024/TT-BGDĐT',
    title: 'Quy định về dạy thêm, học thêm',
    url: 'https://vanban.chinhphu.vn/?docid=212362&pageid=27160',
  },
  {
    code: 'Thông tư 19/2026/TT-BGDĐT',
    title: 'Sửa đổi, bổ sung quy định dạy thêm, học thêm (hiệu lực 15/05/2026)',
    url: 'https://vanban.chinhphu.vn/?docid=217679&pageid=27160',
  },
  {
    code: 'VBHN 04/VBHN-BGDĐT',
    title: 'Văn bản hợp nhất quy định dạy thêm, học thêm (Điều 2–4, 6 & Mẫu 02/03)',
    url: 'https://vanban.chinhphu.vn/?docid=217950&pageid=27160',
  },
]);

/** Thông báo chuẩn nguyên văn khi chặn lớp học theo API 4.19.2 */
export const COMPLIANCE_BLOCK_MESSAGES = Object.freeze({
  PRIMARY_CURRICULUM_NOT_ALLOWED: {
    code: 'PRIMARY_CURRICULUM_NOT_ALLOWED',
    message:
      'TutorNearMe không cho phép dạy thêm nội dung chương trình phổ thông cho học sinh tiểu học theo phạm vi Điều 4',
    detail:
      'Áp dụng cho cả hình thức học trực tuyến (Online) và học tại nhà đối với học sinh Lớp 1–5 ở các môn thuộc chương trình giáo dục phổ thông. Ngoại lệ nghệ thuật, thể thao, kỹ năng sống vẫn được phép trong đúng phạm vi pháp luật và không được dùng để che giấu nội dung bị cấm.',
    links: EDUCATION_LAW_REFS,
  },
  SCHOOL_CONFLICT: {
    code: 'SCHOOL_CONFLICT',
    message:
      'Không thể ghép giáo viên với học viên cùng trường theo chính sách phòng ngừa xung đột lợi ích của TutorNearMe, tham chiếu khoản 2 Điều 4',
    detail:
      'Lưu ý minh bạch: Đây là chính sách phòng ngừa xung đột lợi ích riêng của TutorNearMe (nghiêm hơn khoản 2 Điều 4 VBHN 04/VBHN-BGDĐT vốn cấm giáo viên dạy thêm thu tiền cho học sinh đang được nhà trường phân công giảng dạy), không diễn giải là nguyên văn lệnh cấm toàn trường của Bộ GD&ĐT.',
    links: EDUCATION_LAW_REFS,
  },
  SAME_AUTH_UID: {
    code: 'SAME_AUTH_UID',
    message:
      'Không thể tự giao kết lớp học giữa hai vai trò thuộc cùng một Auth UID hoặc cùng một chủ thể eKYC đã xác minh.',
    detail:
      'Một người dùng có thể tham gia độc lập với vai trò Người học và Gia sư, nhưng hai bên của cùng một lớp học bắt buộc phải là hai cá nhân độc lập khác nhau.',
    links: EDUCATION_LAW_REFS,
  },
});

/** Toàn văn 10 Điều — Phần A: Điều khoản sử dụng nền tảng */
export const TERMS_OF_SERVICE_ARTICLES = Object.freeze([
  {
    number: 'Điều 1',
    title: 'Điều kiện tham gia',
    body: 'Chủ tài khoản từ đủ 18 tuổi, có đầy đủ năng lực hành vi dân sự và hoàn tất xác minh danh tính. Không mượn danh tính, chuyển giao tài khoản trái phép hay tự giao kết lớp học giữa hai vai trò của cùng một người.',
  },
  {
    number: 'Điều 2',
    title: 'Tính chính xác',
    body: 'Cung cấp thông tin trung thực, chính xác, đầy đủ và cập nhật kịp thời khi có thay đổi. Họ tên pháp lý được xác minh theo giấy tờ định danh và chỉ điều chỉnh qua quy trình xác minh hợp lệ.',
  },
  {
    number: 'Điều 3',
    title: 'Trách nhiệm Người học / Phụ huynh',
    body: 'Đăng ký cho bản thân hoặc học viên mà mình có quyền đại diện hợp pháp; khai đúng tên, khối lớp, trường học và bảo đảm sự tự nguyện học tập của người học. Chủ tài khoản chịu nghĩa vụ giao kết và thanh toán học phí.',
  },
  {
    number: 'Điều 4',
    title: 'Trách nhiệm Gia sư',
    body: 'Bảo đảm chuyên môn phù hợp và khai báo trung thực chức vụ, nghề nghiệp, đơn vị đào tạo hoặc công tác; giáo viên đang công tác thực hiện nghĩa vụ báo cáo Hiệu trưởng và tuân thủ hạn chế dạy thêm theo quy định, không khai sai để né chính sách xung đột lợi ích.',
  },
  {
    number: 'Điều 5',
    title: 'Nội dung lớp học hợp pháp',
    body: 'Không đăng tải, kết nối hoặc mở lớp có nội dung bị pháp luật cấm. TutorNearMe chặn ghép giáo viên đang công tác với học viên cùng trường để phòng ngừa xung đột lợi ích và tuân thủ đúng phạm vi quy định dạy thêm, học thêm.',
  },
  {
    number: 'Điều 6',
    title: 'Học phí và quyết toán',
    body: 'Mức học phí, lịch học, phí nền tảng và chính sách hủy, hoàn, phạt đều được hiển thị rõ ràng trước khi hai bên xác nhận lớp học; học phí được ký quỹ an toàn và đối soát minh bạch sau từng buổi học.',
  },
  {
    number: 'Điều 7',
    title: 'Khiếu nại và giải quyết tranh chấp',
    body: 'Người dùng có quyền gửi khiếu nại trong thời hạn 24 giờ sau khi kết thúc buổi học để được hỗ trợ xem xét và giải quyết trong vòng 24 giờ tiếp nhận. Sau khi lớp học đã quyết toán xong, quyền phản ánh, yêu cầu bồi thường hoặc giải quyết tranh chấp theo pháp luật vẫn được bảo toàn đầy đủ qua kênh hỗ trợ riêng, với thông báo tiếp nhận trong vòng 03 ngày làm việc.',
  },
  {
    number: 'Điều 8',
    title: 'Bảo vệ dữ liệu cá nhân',
    body: 'Dữ liệu cá nhân được xử lý đúng mục đích và căn cứ đã thông báo với cơ chế bảo mật và thời hạn lưu trữ phù hợp; thông tin của học viên và trẻ em được bảo vệ nghiêm ngặt theo Luật Bảo vệ dữ liệu cá nhân 91/2025/QH15 (Điều 24).',
  },
  {
    number: 'Điều 9',
    title: 'Chương trình khen thưởng & Quỹ Trẻ Em',
    body: 'Chương trình khen thưởng Gia sư của năm áp dụng công khai trên cơ sở phí nền tảng thực thu (xác suất 95%/5%, trần 40 triệu đồng mỗi chu kỳ 48 tuần), đồng thời hệ thống tự trích doanh thu vào Quỹ Quyên Góp Trẻ Em Nghèo Học Tập. Nghiêm cấm thông đồng, tạo giao dịch giả hoặc can thiệp kết quả.',
  },
  {
    number: 'Điều 10',
    title: 'Trách nhiệm và hiệu lực',
    body: 'Người dùng và TutorNearMe cùng chịu trách nhiệm thực hiện đầy đủ nghĩa vụ theo thỏa thuận và quy định pháp luật. Các điều chỉnh chính sách (nếu có) sẽ được thông báo công khai trước khi áp dụng và không hồi tố bất lợi cho quyền lợi đã xác lập.',
  },
]);

export const TERMS_CHECKBOX_LABEL =
  'Tôi đã đọc, hiểu và đồng ý với Điều khoản sử dụng TutorNearMe.';

/** Phần B–G: Tóm lược đầy đủ Chính sách vận hành cho người dùng tra cứu */
export const PLATFORM_POLICY_SECTIONS = Object.freeze([
  {
    code: 'B',
    title: 'Tài khoản, Hồ sơ Gia sư & Điều kiện dạy thêm',
    items: [
      {
        heading: 'Xác minh đủ 18 tuổi & Định danh duy nhất',
        body: 'Chủ tài khoản giao dịch phải từ đủ 18 tuổi và hoàn tất xác minh danh tính trước khi kích hoạt. Một cá nhân có thể mở độc lập 1 tài khoản Người học và 1 tài khoản Gia sư nhưng tuyệt đối không thể tự giao kết hai phía trong cùng một lớp học.',
      },
      {
        heading: 'Hồ sơ Học viên & Nghề nghiệp Gia sư',
        body: 'Người học tách riêng thông tin chủ tài khoản (≥ 18 tuổi) với học viên thực tế (tên, khối lớp, trường học và sự đồng ý của phụ huynh). Gia sư chọn đúng 1 trong 4 nhóm nghề nghiệp: Sinh viên, Giảng viên đại học, Giáo viên đang công tác, hoặc Nghề nghiệp khác (tự nhập rõ nghề nghiệp và nơi công tác).',
      },
      {
        heading: 'Cấm dạy thêm Tiểu học & Phòng ngừa xung đột cùng trường',
        body: 'Không mở lớp dạy thêm nội dung chương trình giáo dục phổ thông cho học sinh tiểu học lớp 1–5 (cả Online và Tại nhà); ngoại lệ nghệ thuật, thể thao, kỹ năng sống chỉ được phép trong đúng phạm vi luật. Chặn ghép giáo viên đang công tác với học viên cùng trường theo chính sách phòng ngừa xung đột lợi ích của TutorNearMe (tham chiếu khoản 2 Điều 4 VBHN 04/VBHN-BGDĐT). Giáo viên thuộc diện điều chỉnh phải tự báo cáo Hiệu trưởng theo Mẫu số 03 (Điều 6); bản cam kết ứng dụng không thay thế Mẫu 03.',
      },
      {
        heading: 'Quy trình đọc & chấp thuận minh bạch',
        body: 'Người dùng luôn được thông báo rõ mục đích xử lý dữ liệu trước khi thu thập, đọc đầy đủ Điều khoản sử dụng và Bản cam kết theo vai trò trước khi tự xác nhận, và có thể tải lưu hoặc xem lại bất cứ lúc nào.',
      },
    ],
  },
  {
    code: 'C',
    title: 'Kết nối lớp học, Giữ chỗ & Lịch học 4 tuần',
    items: [
      {
        heading: 'Đăng tin công khai & Khóa lựa chọn ứng viên',
        body: 'Tin tìm gia sư và tin mở lớp hợp lệ được hiển thị ngay để hai bên kết nối. Khi Người học chọn 1 gia sư, hệ thống tạm giữ lựa chọn đó tối đa 24 giờ để hoàn tất ký quỹ và chốt lịch; nếu chưa chốt kịp, Người học hoàn toàn chủ động chọn gia sư khác.',
      },
      {
        heading: 'Khóa học 4 tuần & Ký quỹ an toàn 100%',
        body: 'Mỗi khóa học kéo dài 4 tuần liên tiếp và được ký quỹ đủ 100% học phí trước khi chốt lịch chính thức. Lịch đã chốt được giữ cố định và không bị xáo trộn bởi các yêu cầu phát sinh sau.',
      },
    ],
  },
  {
    code: 'D',
    title: 'Điểm danh, Hoàn thành buổi học & Báo vắng',
    items: [
      {
        heading: 'Điểm danh & Xác nhận buổi học',
        body: 'Các buổi học liền giờ trong cùng một lớp được điểm danh đầu và cuối buổi thống nhất. Cửa sổ xác nhận buổi học mở từ cuối buổi đến trước buổi học kế tiếp (hoặc trong vòng 12 giờ với buổi cuối cùng của khóa).',
      },
      {
        heading: 'Báo vắng trước 24 giờ & Thu hồi thông báo vắng',
        body: 'Thông báo vắng trước ít nhất 24 giờ được tính là đúng hạn và giải phóng ngay khung giờ cho cả hai bên. Người gửi có thể thu hồi thông báo vắng không muộn hơn 24 giờ trước giờ học, tối đa 3 lần trong mỗi tháng lịch.',
      },
      {
        heading: 'Chấm dứt lớp tự nguyện & Trường hợp bất khả kháng',
        body: 'Yêu cầu chấm dứt sớm tự nguyện cần thực hiện trước giờ bắt đầu buổi cuối cùng và cho phép bên còn lại phản hồi trong 24 giờ. Trường hợp lớp thuộc diện phải dừng theo quy định pháp luật sẽ được giải quyết dừng ngay và bảo toàn đầy đủ kết quả các buổi đã học.',
      },
    ],
  },
  {
    code: 'E',
    title: 'Quy tắc vắng mặt, Xử phạt & Quyết toán',
    items: [
      {
        heading: 'Xử lý vắng mặt, đi trễ & chấm dứt sớm',
        body: 'Vắng mặt không báo trước hoặc báo muộn dưới 24 giờ không được đồng thuận sẽ bị ghi nhận vi phạm và áp dụng tỷ lệ khấu trừ theo số lần trong tháng (từ cảnh cáo ở lần thứ 3 đến tạm khóa vai trò ở lần thứ 5). Đi trễ nhiều lần hoặc chấm dứt sớm không lý do chính đáng cũng bị áp dụng chế tài bảo vệ quyền lợi bên còn lại.',
      },
      {
        heading: 'Tạm khóa theo vai trò & Thứ tự thanh toán',
        body: 'Biện pháp hạn chế chỉ áp dụng trên đúng vai trò vi phạm và không làm gián đoạn các lớp đang học bình thường hay quyền rút số dư hợp lệ. Khi quyết toán buổi học, hệ thống trừ khoản phạt (nếu có) trước khi tính phí nền tảng, tách riêng tiền bồi hoàn và hạch toán minh bạch vào ví.',
      },
    ],
  },
  {
    code: 'F',
    title: 'Khiếu nại & Bảo vệ dữ liệu trẻ em',
    items: [
      {
        heading: 'Xử lý khiếu nại một đầu mối trong 24 giờ',
        body: 'Mỗi sự việc được tiếp nhận qua một hồ sơ khiếu nại thống nhất, phản hồi xử lý trong 24 giờ và cho phép gửi yêu cầu xem xét lại trong vòng 24 giờ khi có bằng chứng mới. Quyền khiếu nại theo pháp luật luôn được bảo toàn qua kênh tiếp nhận chính thức trong vòng 03 ngày làm việc.',
      },
      {
        heading: 'Bảo vệ thông tin riêng tư của trẻ em',
        body: 'TutorNearMe không công khai tổ hợp họ tên, trường lớp, địa chỉ cụ thể, căn cước hay hình ảnh nhận diện của học viên nhỏ tuổi. Mọi thông tin liên quan đến trẻ em từ đủ 7 tuổi trở lên đều tuân thủ sự đồng thuận của cả trẻ và phụ huynh theo Điều 24 Luật 91/2025/QH15.',
      },
    ],
  },
  {
    code: 'G',
    title: 'Danh hiệu Gia sư & Tích lũy chu kỳ 4 tuần',
    items: [
      {
        heading: 'Ba huy hiệu đánh giá mỗi khóa 4 tuần',
        body: 'Gia sư được ghi nhận qua 3 tiêu chí minh bạch ở mỗi khóa hoàn thành đủ 4 tuần: Gia sư nền nếp (đi sớm > 80% buổi đủ điều kiện), Gia sư thân thiện (đánh giá hợp lệ > 8,5/10), và Gia sư tận tụy (đủ tài liệu học tập đúng hạn ≥ 90%).',
      },
      {
        heading: 'Lộ trình thăng hạng danh hiệu',
        body: 'Mỗi khóa 4 tuần đạt chuẩn cộng thêm tuần tích lũy qua các bậc: Tiêu chuẩn (+8 tuần) → Gia sư ưu tú (+16 tuần) → Gia sư truyền lửa (+24 tuần) → Gia sư của năm (đủ mốc 48 tuần xét thưởng). Không đạt một kỳ chỉ đặt lại chuỗi hiện tại chứ không xóa tổng tuần lịch sử đã tích lũy.',
      },
    ],
  },
]);

/** Toàn văn 15 Điều Thể lệ Tutor Rewards V2.0 */
export const REWARDS_V2_ARTICLES = Object.freeze([
  {
    number: 'Điều 1',
    title: 'Mục đích chương trình',
    body: 'Chương trình khen thưởng ghi nhận chất lượng, sự tận tâm và gắn bó của gia sư trên TutorNearMe, đồng thời trích doanh thu hỗ trợ trẻ em có hoàn cảnh khó khăn trong học tập. Toàn bộ kinh phí do hệ thống tự trích từ doanh thu; không thu phí dự thưởng và không cho phép mua thêm lượt xét thưởng.',
  },
  {
    number: 'Điều 2',
    title: 'Đơn vị tổ chức và phạm vi áp dụng',
    body: 'Chương trình do đơn vị vận hành nền tảng TutorNearMe tổ chức và áp dụng công khai cho đội ngũ gia sư hợp lệ trên phạm vi toàn quốc.',
  },
  {
    number: 'Điều 3',
    title: 'Đối tượng tham gia',
    body: 'Gia sư có tài khoản hợp lệ trên TutorNearMe, từ đủ 18 tuổi, đã xác minh danh tính, đáp ứng đầy đủ điều kiện giảng dạy và tuân thủ Điều khoản sử dụng nền tảng.',
  },
  {
    number: 'Điều 4',
    title: 'Điều kiện xét thưởng',
    body: 'Chu kỳ đầu tiên dành cho gia sư đồng thời đạt danh hiệu Gia sư của năm và tích lũy đủ 48 tuần đạt chuẩn chưa sử dụng từ các khóa học 4 tuần đã quyết toán. Các chu kỳ kế tiếp xét tiếp khi tích lũy đủ mỗi 48 tuần đạt chuẩn mới. Nếu bị hạ bậc danh hiệu, quyền xét thưởng được mở lại sau khi gia sư phục hồi về hạng danh hiệu yêu cầu.',
  },
  {
    number: 'Điều 5',
    title: 'Cơ sở tính thưởng (Phí nền tảng thực thu F)',
    body: 'Cơ sở tính thưởng F là tổng phí nền tảng thực thu đã quyết toán từ đúng 12 khóa học 4 tuần (48 tuần) đạt chuẩn thuộc chu kỳ. Tuyệt đối không lấy thu nhập thực nhận của gia sư làm cơ sở tính thưởng và không tính các khoản tiền nạp, hoàn tiền hay giao dịch không hợp lệ.',
  },
  {
    number: 'Điều 6',
    title: 'Cơ chế xác định tỷ lệ thưởng (2 tầng 95% / 5%)',
    body: 'Mỗi chu kỳ đủ điều kiện được xác định tỷ lệ thưởng R một lần duy nhất (làm tròn 0,01%): 95% cơ hội nhận tỷ lệ từ 30,00% đến 49,99% của F, và 5% cơ hội nhận mức thưởng cao từ 50,00% đến 80,00% của F. Hệ thống xác định ngẫu nhiên minh bạch, không thể can thiệp hoặc chọn lại kết quả.',
  },
  {
    number: 'Điều 7',
    title: 'Giá trị tiền thưởng, Trần 40 triệu & Công bố kết quả',
    body: 'Giá trị thưởng trước thuế là T = min(F × R, 40.000.000 đồng) cho mỗi chu kỳ 48 tuần (tối đa 40 triệu đồng/chu kỳ; để chạm trần 40 triệu ở mức 80%, tổng phí nền tảng F của chu kỳ cần đạt từ 50 triệu đồng trở lên). Trước khi xả van xét thưởng, hệ thống không hiển thị con số giả định; sau khi xác nhận sẽ công bố rõ F, R, T và số tiền thực nhận.',
  },
  {
    number: 'Điều 8',
    title: 'Khoản đóng góp hỗ trợ trẻ em nghèo học tập (D)',
    body: 'Khoản đóng góp quỹ trẻ em D = F × max(0, 50% − R) được hệ thống trích hoàn toàn từ doanh thu phí nền tảng và tính theo tỷ lệ R trước khi áp trần 40 triệu đồng. Khi R ≥ 50% thì D = 0 và TutorNearMe tự tài trợ phần thưởng vượt 50% từ doanh thu nền tảng, tuyệt đối không lấy quỹ trẻ em để bù thưởng, không khấu trừ vào thưởng gia sư và không thu thêm từ học viên.',
  },
  {
    number: 'Điều 9',
    title: 'Quản lý Quỹ Quyên Góp Trẻ Em Nghèo Học Tập',
    body: 'Nguồn quỹ được TutorNearMe hạch toán riêng hoàn toàn từ doanh thu nền tảng và phối hợp trao gửi thông qua các quỹ, tổ chức tiếp nhận hợp pháp. 100% nguồn tiền chỉ dùng cho học bổng, học phí, sách vở, thiết bị và quà tặng hỗ trợ trẻ em khó khăn học tập, đồng thời bảo vệ tuyệt đối dữ liệu cá nhân trẻ em theo quy định pháp luật.',
  },
  {
    number: 'Điều 10',
    title: 'Thời điểm xác lập và 4 kỳ xét thưởng hằng năm',
    body: 'Khi gia sư tích lũy đủ 48 tuần đạt chuẩn, hệ thống khóa cố định tổng phí F và tập 12 kỳ hợp lệ tương ứng. Chương trình tổ chức 4 đợt xét thưởng định kỳ hằng năm theo giờ Việt Nam vào các ngày 01/01, 01/03, 01/06 và 01/09.',
  },
  {
    number: 'Điều 11',
    title: 'Bảo lưu tuần đạt chuẩn & Duy trì danh hiệu',
    body: 'Mỗi lần xét thưởng tiêu thụ đúng 48 tuần đạt chuẩn; phần tuần vượt ngưỡng (ví dụ đạt 56 tuần trước khi xả van) được tự động bảo lưu toàn bộ (còn 8 tuần) cho chu kỳ tiếp theo. Nếu gia sư bị hạ bậc danh hiệu trước khi hoàn tất chi trả thì chu kỳ đang chờ sẽ đóng lại nhưng toàn bộ số tuần lịch sử vẫn được giữ nguyên; trường hợp đặt lại chuỗi mà giữ nguyên hạng vẫn không mất quyền thưởng.',
  },
  {
    number: 'Điều 12',
    title: 'Chi trả minh bạch & Đối soát trường hợp 0 đồng',
    body: 'Nếu chu kỳ có giá trị quy đổi 0 đồng, hệ thống đóng chu kỳ minh bạch và không phát sinh giao dịch hay biên nhận ảo. Các khoản thưởng hợp lệ đều được đối soát, khấu trừ thuế theo quy định (nếu có) và chuyển về ví thu nhập của gia sư. Khoản đóng góp quỹ trẻ em đã trích không bao giờ bị thu hồi.',
  },
  {
    number: 'Điều 13',
    title: 'Minh bạch và chống gian lận',
    body: 'Nghiêm cấm mọi hành vi tự đặt lớp học giữa hai tài khoản của cùng một người, tạo lớp học hoặc đánh giá giả, hay thông đồng làm sai lệch điều kiện xét thưởng. Khi phát hiện dấu hiệu bất thường có căn cứ, hệ thống sẽ tạm giữ quyền thưởng để kiểm tra độc lập đồng thời bảo đảm quyền giải trình của gia sư.',
  },
  {
    number: 'Điều 14',
    title: 'Giải đáp và khiếu nại kết quả',
    body: 'Gia sư có quyền yêu cầu giải thích chi tiết số tuần tích lũy, tổng phí nền tảng F, tỷ lệ R, tiền thưởng T và tình trạng giải ngân theo kênh hỗ trợ chính thức. Kết quả đã xác lập hợp lệ không bị sửa đổi hoặc xác định lại ngẫu nhiên.',
  },
  {
    number: 'Điều 15',
    title: 'Hiệu lực và chuyển tiếp thể lệ',
    body: 'Thể lệ áp dụng thống nhất cho các chu kỳ xét thưởng được xác lập từ thời điểm có hiệu lực; mọi cập nhật mới trong tương lai đều được công bố trước khi áp dụng và không hồi tố bất lợi cho các quyền lợi đã xác lập trước đó.',
  },
]);

/** Toàn văn 14 Văn bản pháp luật & đường dẫn chính thức (Phần J.2) */
export const OFFICIAL_LEGAL_DOCUMENTS = Object.freeze([
  {
    id: 'vbhn-04-bgddt',
    code: 'VBHN 04/VBHN-BGDĐT',
    scope: 'Dạy thêm, học thêm (Điều 2–4, 6 & Mẫu số 02/03)',
    url: 'https://vanban.chinhphu.vn/?docid=217950&pageid=27160',
  },
  {
    id: 'tt-29-2024',
    code: 'Thông tư 29/2024/TT-BGDĐT',
    scope: 'Quy định về dạy thêm, học thêm',
    url: 'https://vanban.chinhphu.vn/?docid=212362&pageid=27160',
  },
  {
    id: 'tt-19-2026',
    code: 'Thông tư 19/2026/TT-BGDĐT',
    scope: 'Sửa đổi quy định dạy thêm, học thêm (hiệu lực 15/05/2026)',
    url: 'https://vanban.chinhphu.vn/?docid=217679&pageid=27160',
  },
  {
    id: 'blds-91-2015',
    code: 'Bộ luật Dân sự 91/2015/QH13',
    scope: 'Điều 20 — Năng lực hành vi dân sự & giao kết (đủ 18 tuổi)',
    url: 'https://vanban.chinhphu.vn/?classid=1&docid=183188&pageid=27160',
  },
  {
    id: 'luat-19-2023',
    code: 'Luật Bảo vệ quyền lợi người tiêu dùng 19/2023/QH15',
    scope: 'Điều 25, 31 (03 ngày làm việc thông báo tiếp nhận), 39',
    url: 'https://vanban.chinhphu.vn/?docid=208363&pageid=27160',
  },
  {
    id: 'luat-20-2023',
    code: 'Luật Giao dịch điện tử 20/2023/QH15',
    scope: 'Giá trị pháp lý chấp thuận điện tử & chứng từ bất biến',
    url: 'https://vanban.chinhphu.vn/?classid=1&docid=208421&pageid=27160',
  },
  {
    id: 'luat-91-2025',
    code: 'Luật Bảo vệ dữ liệu cá nhân 91/2025/QH15',
    scope: 'Điều 24 — Bảo vệ dữ liệu & quyền đồng ý trẻ em từ đủ 7 tuổi',
    url: 'https://vanban.chinhphu.vn/?docid=214590&pageid=27160',
  },
  {
    id: 'nd-356-2025',
    code: 'Nghị định 356/2025/NĐ-CP',
    scope: 'Quy định chi tiết thi hành Luật Bảo vệ dữ liệu cá nhân',
    url: 'https://vanban.chinhphu.vn/?docid=216387&pageid=27160',
  },
  {
    id: 'luat-122-2025',
    code: 'Luật Thương mại điện tử 122/2025/QH15',
    scope: 'Trách nhiệm nền tảng trung gian & thương mại điện tử',
    url: 'https://vanban.chinhphu.vn/?docid=216503&pageid=27160',
  },
  {
    id: 'nd-248-2026',
    code: 'Nghị định 248/2026/NĐ-CP',
    scope: 'Hướng dẫn thi hành Luật Thương mại điện tử',
    url: 'https://vanban.chinhphu.vn/?docid=218747&pageid=27160',
  },
  {
    id: 'nd-81-2018',
    code: 'Nghị định 81/2018/NĐ-CP',
    scope: 'Hoạt động xúc tiến thương mại & chương trình khuyến mại',
    url: 'https://vanban.chinhphu.vn/?docid=193772&pageid=27160',
  },
  {
    id: 'nd-128-2024',
    code: 'Nghị định 128/2024/NĐ-CP',
    scope: 'Sửa đổi, bổ sung Nghị định 81/2018/NĐ-CP về khuyến mại',
    url: 'https://vanban.chinhphu.vn/?docid=211405&pageid=27160',
  },
  {
    id: 'nd-239-2026',
    code: 'Nghị định 239/2026/NĐ-CP',
    scope: 'Sửa đổi quy định xúc tiến thương mại liên quan chương trình khen thưởng',
    url: 'https://vanban.chinhphu.vn/?docid=218591&pageid=27160',
  },
  {
    id: 'nd-03-2026',
    code: 'Nghị định 03/2026/NĐ-CP',
    scope: 'Tổ chức, hoạt động của quỹ xã hội, quỹ từ thiện',
    url: 'https://vanban.chinhphu.vn/?docid=216622&pageid=27160',
  },
]);

/** Tạo nội dung Bản cam kết Tutor nguyên văn Phần I.1 (điền đúng nguồn nhập 4 nhánh) */
export function buildTutorCommitmentDocument({
  legalFullName = '[Họ tên xác minh từ eKYC]',
  verifiedDob = '[Ngày sinh xác minh từ eKYC · ≥ 18 tuổi]',
  accountId = '[Mã tài khoản hệ thống]',
  occupationDisplay = '[Chức vụ / Nghề nghiệp đã khai]',
  workplaceDisplay = '[Cơ sở đào tạo / Đơn vị đang công tác đã khai]',
  specialtyDisplay = '[Chuyên môn / Môn phân công]',
  timestampLabel = '[Thời điểm xác nhận điện tử do máy chủ ghi nhận]',
} = {}) {
  return {
    headerLine1: 'CỘNG HÒA XÃ HỘI CHỦ NGHĨA VIỆT NAM',
    headerLine2: 'Độc lập - Tự do - Hạnh phúc',
    title: 'BẢN CAM KẾT KHAI BÁO THÔNG TIN VÀ TUÂN THỦ QUY ĐỊNH THAM GIA GIẢNG DẠY',
    recipient: 'Kính gửi: Đơn vị vận hành TutorNearMe',
    fields: [
      { label: 'Họ và tên (eKYC)', value: legalFullName },
      { label: 'Ngày sinh (đã xác minh)', value: verifiedDob },
      { label: 'Mã tài khoản', value: accountId },
      { label: 'Chức vụ / Nghề nghiệp', value: occupationDisplay },
      { label: 'Cơ sở đào tạo / Công tác', value: workplaceDisplay },
      { label: 'Chuyên môn', value: specialtyDisplay },
    ],
    intro: 'Tôi tự nguyện đăng ký và cam kết:',
    clauses: [
      '1. Thông tin, hồ sơ và tài liệu do tôi cung cấp trung thực, chính xác và hợp pháp.',
      '2. Tôi cập nhật kịp thời khi thay đổi chức vụ, đơn vị công tác, chuyên môn hoặc điều kiện tham gia.',
      '3. Tôi tuân pháp luật Việt Nam về dạy thêm, học thêm và hạn chế áp dụng với chức vụ/nghề nghiệp.',
      '4. Nếu thuộc phạm vi điều chỉnh, tôi báo cáo người đứng đầu cơ sở giáo dục trước khi dạy thêm ngoài nhà trường và cập nhật thay đổi theo quy định.',
      '5. Tôi không tổ chức/dạy lớp bị cấm, không khai sai trường/chức vụ/học viên/nội dung nhằm né quy định.',
      '6. Tôi tôn trọng quyền lợi, danh dự, nhân phẩm, dữ liệu học viên; không ép buộc, gian lận hoặc gây nguy hiểm.',
      '7. Tôi chịu trách nhiệm trước pháp luật về tính trung thực, chính xác và hành vi của mình; không thay thế trách nhiệm của TutorNearMe.',
    ],
    signerLine: `Người cam kết: ${legalFullName} · ${timestampLabel}`,
    checkboxLabel:
      'Tôi xác nhận thông tin đúng sự thật, đã đọc, hiểu, tự nguyện đồng ý và thực hiện cam kết.',
    disclaimer:
      'Đây là mẫu cam kết của nền tảng, không phải Mẫu số 03 của Bộ Giáo dục và Đào tạo, không thay thế nghĩa vụ báo cáo Hiệu trưởng và không miễn trách nhiệm pháp lý của TutorNearMe.',
  };
}

/** Tạo nội dung Bản cam kết Learner nguyên văn Phần I.2 */
export function buildLearnerCommitmentDocument({
  legalFullName = '[Họ tên pháp lý xác minh từ eKYC]',
  accountId = '[Mã tài khoản hệ thống]',
  timestampLabel = '[Thời điểm xác nhận điện tử do máy chủ ghi nhận]',
} = {}) {
  return {
    title: 'BẢN CAM KẾT DÀNH CHO CHỦ TÀI KHOẢN NGƯỜI HỌC / PHỤ HUYNH',
    fields: [
      { label: 'Họ tên pháp lý (eKYC)', value: legalFullName },
      { label: 'Mã tài khoản', value: accountId },
      { label: 'Thời điểm xác nhận', value: timestampLabel },
    ],
    body: `Tôi là ${legalFullName} (mã tài khoản ${accountId}). Tôi xác nhận từ đủ 18 tuổi, cung cấp thông tin đúng sự thật, chỉ đăng ký cho bản thân hoặc học viên mà tôi có quyền đại diện hợp pháp; khai đúng tên, khối lớp và trường đang học của học viên; bảo đảm sự tự nguyện học tập và sự đồng ý cần thiết của cha mẹ/người giám hộ (và trẻ từ đủ 7 tuổi theo phạm vi luật định); không tự giao kết lớp học giữa hai vai trò của cùng một người, không tạo lớp hay đánh giá giả, không khai sai dữ liệu để né quy định; chịu trách nhiệm về thông tin và hành vi của mình theo pháp luật. Tôi đã đọc, hiểu và tự nguyện đồng ý.`,
    checkboxLabel:
      'Tôi xác nhận thông tin đúng sự thật, đã đọc, hiểu và tự nguyện đồng ý.',
    disclaimer:
      'Tên pháp lý của chủ tài khoản Người học được bảo vệ tách biệt và không bị ghi đè khi nhập thông tin học viên thực tế.',
  };
}
