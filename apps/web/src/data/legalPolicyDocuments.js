/**
 * Single Source of Truth (SSOT) cho Điều khoản sử dụng (15 Điều), Chính sách nền tảng (B–G & An ninh/Chất lượng),
 * 6 Bản cam kết chính thức (4 nhánh Tutor + 2 nhánh Learner), Mẫu số 03 (VBHN 04/VBHN-BGDĐT 2026),
 * Thể lệ Tutor Rewards V2.0 (15 Điều) và 26 Văn bản pháp luật chính thức.
 * Đồng bộ với bộ tài liệu Pháp lý V2.0 (rà soát 01/12/2026) và thư mục Giấy tờ hành chính.
 */

export const LEGAL_BASELINE_DATE = '01/12/2026';

export const POLICY_VERSIONS = Object.freeze({
  terms: {
    type: 'terms_of_service',
    version: '2.0-2026-12-01',
    effectiveStatus: 'active_review',
    contentHash: 'sha256:tnm-tos-v2.0-20261201-review',
    title: 'Điều khoản sử dụng và Chính sách TutorNearMe',
  },
  tutorCommitment: {
    type: 'role_commitment_tutor',
    role: 'tutor',
    version: '2.0-2026-12-01',
    effectiveStatus: 'active_review',
    contentHash: 'sha256:tnm-commit-tutor-v2.0-20261201-review',
    title: 'Bản cam kết khai báo thông tin và tuân thủ quy định tham gia giảng dạy',
  },
  learnerCommitment: {
    type: 'role_commitment_learner',
    role: 'learner',
    version: '2.0-2026-12-01',
    effectiveStatus: 'active_review',
    contentHash: 'sha256:tnm-commit-learner-v2.0-20261201-review',
    title: 'Bản cam kết khai báo thông tin và sử dụng dịch vụ học tập',
  },
  rewardsV2: {
    type: 'tutor_rewards_rules',
    policyId: 'tutor_of_the_year_reward',
    version: 'V2.0-2026-11-27',
    effectiveStatus: 'active_review',
    contentHash: 'sha256:tnm-rewards-v2.0-20261127-baseline',
    title: 'Thể lệ chương trình Tutor Rewards V2.0 — Gia sư của năm',
  },
});

export const INTERNAL_DRAFT_NOTICE =
  'Tài liệu pháp lý phiên bản 2.0 (rà soát 01/12/2026).';

export const DATA_COLLECTION_NOTICE = Object.freeze({
  title: 'Thông báo mục đích & căn cứ xử lý dữ liệu cá nhân (Trước khi thu thập)',
  lawRef: 'Luật Bảo vệ dữ liệu cá nhân 91/2025/QH15 (Điều 24) & Nghị định 356/2025/NĐ-CP',
  points: [
    'Dữ liệu định danh eKYC (họ tên pháp lý, ngày sinh kiểm tra đủ 18 tuổi, định danh chủ thể duy nhất) chỉ phục vụ xác minh tài khoản, chống tự giao kết và tuân thủ pháp luật.',
    'Hồ sơ chức vụ/nghề nghiệp và đơn vị học tập/công tác chỉ phục vụ kiểm soát lớp hợp pháp và phòng ngừa xung đột lợi ích — không tự động công khai giấy tờ riêng tư.',
    'Dữ liệu học viên thực tế (tên, lớp, trường) được tách biệt khỏi tên pháp lý chủ tài khoản Learner, không công khai tổ hợp nhận diện trẻ em, địa chỉ học hay CCCD.',
    'Theo Điều 24 Luật 91/2025/QH15, việc công bố/tiết lộ đời sống riêng tư hoặc bí mật cá nhân của trẻ từ đủ 7 tuổi bắt buộc có sự đồng ý của cả trẻ và người đại diện theo pháp luật.',
    'Chấp thuận Điều khoản sử dụng độc lập với căn cứ xử lý dữ liệu hợp pháp; người dùng có quyền xem lại, tải về, từ chối và thực hiện quyền chủ thể dữ liệu theo pháp luật (phản hồi trong 02 ngày làm việc theo Điều 5 Nghị định 356/2025/NĐ-CP).',
  ],
});

/** 3 văn bản giáo dục cốt lõi bắt buộc gắn kèm thông báo chặn lớp học */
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

/** Thông báo chuẩn nguyên văn khi chặn lớp học */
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
      'Đây là chính sách phòng ngừa xung đột lợi ích riêng của TutorNearMe (nghiêm hơn khoản 2 Điều 4 VBHN 04/VBHN-BGDĐT vốn cấm giáo viên dạy thêm thu tiền cho học sinh đang được nhà trường phân công giảng dạy), không diễn giải là nguyên văn lệnh cấm toàn trường của Bộ GD&ĐT.',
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

/** Toàn văn 15 Điều (Điều 0 – Điều 14) — Phần A: Điều khoản sử dụng nền tảng V2.0 */
export const TERMS_OF_SERVICE_ARTICLES = Object.freeze([
  {
    number: 'Điều 0',
    title: 'Chủ thể vận hành và phạm vi dịch vụ',
    body: 'TutorNearMe hoạt động tại Việt Nam, cung cấp môi trường giới thiệu, kết nối, giao kết, quản lý lớp học, lưu giữ chứng cứ, thanh toán qua cơ chế hợp pháp và hỗ trợ tranh chấp. Gia sư cung ứng dịch vụ giảng dạy; Người học là bên sử dụng/đặt dịch vụ hoặc người đại diện hợp pháp. Vai trò được xác định theo hoạt động thực tế, không viện dẫn tư cách trung gian để loại trừ trách nhiệm thuộc phạm vi của nền tảng.',
  },
  {
    number: 'Điều 1',
    title: 'Điều kiện tham gia',
    body: 'Chủ tài khoản từ đủ 18 tuổi, có năng lực giao kết phù hợp và hoàn tất xác minh danh tính (eKYC). Không mượn danh tính, chuyển giao tài khoản trái phép hoặc tự giao kết lớp học giữa hai vai trò của cùng một cá nhân. Người học và Gia sư là hai vai trò độc lập; quyền của người được đại diện và nghĩa vụ của người đại diện được thực hiện theo pháp luật dân sự.',
  },
  {
    number: 'Điều 2',
    title: 'Tính chính xác thông tin',
    body: 'Người dùng cung cấp thông tin trung thực, chính xác, đầy đủ và cập nhật kịp thời khi có thay đổi. Họ tên pháp lý được xác minh theo giấy tờ định danh và chỉ điều chỉnh qua quy trình xác minh hợp lệ. Nghiêm cấm sử dụng giấy tờ giả, thông tin của người khác hoặc khai sai bằng cấp, kinh nghiệm; xác minh danh tính chỉ khẳng định nhân thân, không thay thế kiểm định năng lực chuyên môn.',
  },
  {
    number: 'Điều 3',
    title: 'Trách nhiệm Người học và Người đại diện hợp pháp',
    body: 'Đăng ký học cho bản thân hoặc học viên mà mình có quyền đại diện hợp pháp; khai đúng tên, khối lớp, trường học và bảo đảm sự tự nguyện cùng các đồng ý cần thiết. Chủ tài khoản chịu nghĩa vụ giao kết và thanh toán học phí. Người đại diện đặt lợi ích tốt nhất của trẻ em lên hàng đầu, không ép buộc học viên hay sử dụng dữ liệu của trẻ sai mục đích.',
  },
  {
    number: 'Điều 4',
    title: 'Trách nhiệm Gia sư',
    body: 'Bảo đảm chuyên môn phù hợp và khai báo trung thực chức vụ, nghề nghiệp, đơn vị đào tạo hoặc công tác; giáo viên đang công tác thực hiện nghĩa vụ báo cáo Hiệu trưởng trước khi dạy thêm ngoài nhà trường và tuân thủ hạn chế dạy thêm theo quy định. Không khai sai để né chính sách xung đột lợi ích; Gia sư tự chịu trách nhiệm về điều kiện hành nghề, chất lượng giảng dạy và nghĩa vụ thuế tương ứng.',
  },
  {
    number: 'Điều 5',
    title: 'Nội dung lớp học hợp pháp',
    body: 'Không đăng tải, kết nối hoặc mở lớp có nội dung bị pháp luật cấm. TutorNearMe chặn ghép giáo viên đang công tác với học viên cùng trường theo chính sách phòng ngừa xung đột lợi ích đã công bố và áp dụng đúng phạm vi Điều 4, Điều 6 VBHN 04/VBHN-BGDĐT (bao gồm không dạy thêm chương trình phổ thông cho học sinh tiểu học lớp 1–5).',
  },
  {
    number: 'Điều 6',
    title: 'Học phí, phí nền tảng và quyết toán',
    body: 'Mọi khoản tiền, tổng học phí, lịch học, phí nền tảng, thuế (nếu có), phương thức thanh toán và chính sách hủy, hoàn, phạt đều được thông báo rõ ràng trước khi hai bên chấp thuận giao kết. Không mặc định mua thêm dịch vụ, không tự trừ tiền ngoài thỏa thuận; học phí được giữ tạm an toàn và đối soát minh bạch sau từng buổi học.',
  },
  {
    number: 'Điều 7',
    title: 'Khiếu nại và giải quyết tranh chấp',
    body: 'Các mốc 24 giờ nội bộ chỉ áp dụng cho quy trình hỗ trợ và quyết toán tự động, không giới hạn thời hiệu khởi kiện hay quyền khiếu nại theo pháp luật. TutorNearMe tiếp nhận phản ánh, yêu cầu bồi thường hoặc giải quyết tranh chấp kể cả sau khi lớp đã quyết toán xong hoặc tài khoản bị hạn chế, với thông báo tiếp nhận đối với khiếu nại người tiêu dùng trong vòng 03 ngày làm việc.',
  },
  {
    number: 'Điều 8',
    title: 'Bảo vệ dữ liệu cá nhân',
    body: 'Dữ liệu cá nhân được xử lý đúng mục đích và căn cứ đã thông báo với biện pháp bảo mật và thời hạn lưu trữ phù hợp; thông tin của học viên và trẻ em được bảo vệ nghiêm ngặt theo Luật Bảo vệ dữ liệu cá nhân 91/2025/QH15 (Điều 24) và Nghị định 356/2025/NĐ-CP. Chấp thuận Điều khoản sử dụng không thay thế sự đồng ý xử lý dữ liệu cá nhân khi pháp luật yêu cầu tách riêng.',
  },
  {
    number: 'Điều 9',
    title: 'Chương trình khen thưởng & Quỹ Trẻ Em',
    body: 'Chương trình Tutor Rewards V2.0 áp dụng công khai trên cơ sở phí nền tảng thực thu (xác suất 95%/5%, trần 40 triệu đồng mỗi chu kỳ 48 tuần), đồng thời hệ thống tự phân bổ doanh thu vào Quỹ Quyên Góp Trẻ Em Nghèo Học Tập mà không khấu trừ vào thưởng Gia sư hay học phí Người học. Nghiêm cấm thông đồng, tạo giao dịch giả hoặc can thiệp kết quả.',
  },
  {
    number: 'Điều 10',
    title: 'Trách nhiệm, bồi thường và hiệu lực',
    body: 'Mỗi bên chịu trách nhiệm theo nghĩa vụ đã giao kết và hành vi của mình. TutorNearMe chịu trách nhiệm về chất lượng dịch vụ nền tảng, bảo mật, xử lý giao dịch và nghĩa vụ hỗ trợ thuộc phạm vi của mình, thực hiện bồi thường hoặc liên đới bồi thường khi có căn cứ luật định. Mọi điều chỉnh chính sách phải được thông báo trước rõ nội dung, ngày hiệu lực và không hồi tố bất lợi cho quyền lợi đã xác lập.',
  },
  {
    number: 'Điều 11',
    title: 'Hành vi bị nghiêm cấm và sử dụng có trách nhiệm',
    body: 'Nghiêm cấm lừa đảo, mạo danh, chiếm đoạt tài khoản hoặc tiền, quấy rối, xâm hại trẻ em, mua bán dữ liệu cá nhân, phát tán mã độc, truy cập trái phép, làm giả chứng cứ, thao túng giao dịch/đánh giá, xâm phạm quyền tác giả hoặc lách cơ chế giao kết ngoài hệ thống. Mọi vi phạm được xử lý đúng quy trình, căn cứ và bảo đảm quyền giải trình, khiếu nại.',
  },
  {
    number: 'Điều 12',
    title: 'Quyền của người tiêu dùng và nhóm dễ bị tổn thương',
    body: 'Người dùng được cung cấp thông tin trung thực, đầy đủ, được quyền lựa chọn, tiếp cận điều kiện giao kết, chứng từ và yêu cầu bồi thường theo luật. Đối với trẻ em, người cao tuổi, người khuyết tật và người tiêu dùng dễ bị tổn thương, nền tảng ưu tiên hỗ trợ phù hợp, không kỳ thị, không lợi dụng hạn chế nhận thức hoặc đặt thêm giấy tờ, chi phí cản trở quyền hợp pháp.',
  },
  {
    number: 'Điều 13',
    title: 'Quyền sở hữu trí tuệ và nội dung do người dùng cung cấp',
    body: 'Người dùng giữ quyền sở hữu đối với bài giảng, tài liệu và bài làm của mình, chỉ cấp cho TutorNearMe quyền sử dụng không độc quyền giới hạn cho việc vận hành lớp học, lưu trữ và xử lý yêu cầu hợp pháp. Không sử dụng nội dung riêng tư để huấn luyện mô hình hay công khai trái phép; nền tảng duy trì đầu mối tiếp nhận và xử lý yêu cầu bảo vệ quyền sở hữu trí tuệ theo pháp luật.',
  },
  {
    number: 'Điều 14',
    title: 'Quảng cáo và hiển thị thông tin',
    body: 'Thông tin về học phí, bằng cấp, chuyên môn, trạng thái xác minh, danh hiệu và nội dung tài trợ phải trung thực, phân biệt rõ nội dung quảng cáo với kết quả tự nhiên. Không cam kết chắc chắn điểm số hay kết quả đỗ kỳ thi thiếu căn cứ; công khai tiêu chí sắp xếp, đề xuất lớp học và không sử dụng giao diện gây hiểu nhầm để ép người dùng chấp thuận hoặc trả phí.',
  },
]);

export const TERMS_CHECKBOX_LABEL =
  'Tôi đã đọc, hiểu và đồng ý với Điều khoản sử dụng TutorNearMe.';

/** Phần B–G: Tóm lược Chính sách vận hành đồng bộ V2.0 cho người dùng tra cứu */
export const PLATFORM_POLICY_SECTIONS = Object.freeze([
  {
    code: 'B',
    title: 'Tài khoản, Hồ sơ Gia sư & Điều kiện dạy thêm',
    items: [
      {
        heading: 'Xác minh đủ 18 tuổi & Định danh duy nhất',
        body: 'Chủ tài khoản giao dịch phải từ đủ 18 tuổi và hoàn tất xác minh danh tính trước khi kích hoạt. Một cá nhân có thể mở độc lập 1 tài khoản Người học và 1 tài khoản Gia sư nhưng tuyệt đối không được tự giao kết hai phía trong cùng một lớp học; hai vai trò không chia sẻ ví hoặc quyền đăng nhập chéo.',
      },
      {
        heading: 'Hồ sơ Học viên tách biệt & 4 nhóm nghề nghiệp Gia sư',
        body: 'Người học tách riêng họ tên pháp lý của chủ tài khoản (≥ 18 tuổi) với hồ sơ học viên thực tế (tên, khối lớp, trường học và sự đồng ý cần thiết). Gia sư chọn đúng 1 trong 4 nhóm nghề nghiệp: Sinh viên, Giảng viên đại học, Giáo viên còn đang công tác (3 nhóm cố định chọn trong cây danh mục trường), hoặc Nghề nghiệp khác (tự nhập rõ nghề nghiệp và đơn vị công tác).',
      },
      {
        heading: 'Cấm dạy thêm Tiểu học & Phòng ngừa xung đột cùng trường',
        body: 'Không mở lớp dạy thêm nội dung chương trình giáo dục phổ thông cho học sinh tiểu học lớp 1–5 (cả Online và Tại nhà); ngoại lệ nghệ thuật, thể thao, kỹ năng sống chỉ được phép trong đúng phạm vi luật. Chặn ghép giáo viên đang công tác với học viên cùng trường theo chính sách phòng ngừa xung đột lợi ích của TutorNearMe (tham chiếu khoản 2 Điều 4 VBHN 04/VBHN-BGDĐT). Giáo viên thuộc diện điều chỉnh phải tự báo cáo Hiệu trưởng theo Mẫu số 03 (Điều 6); bản cam kết ứng dụng không thay thế Mẫu số 03 hay đăng ký kinh doanh theo Mẫu số 02.',
      },
      {
        heading: 'Quy trình đọc & chấp thuận minh bạch',
        body: 'Người dùng luôn được thông báo rõ mục đích xử lý dữ liệu trước khi thu thập, đọc đầy đủ Điều khoản sử dụng và Bản cam kết theo vai trò trước khi tự tích xác nhận (không tích sẵn), đồng thời có thể tải bản Word (.docx) hoặc xem lại lịch sử chấp thuận bất cứ lúc nào.',
      },
    ],
  },
  {
    code: 'C',
    title: 'Kết nối lớp học, Lịch 4 tuần & Quyền truy cập hợp đồng',
    items: [
      {
        heading: 'Kiểm duyệt bài đăng & Khóa lựa chọn ứng viên (24 giờ)',
        body: 'Tin đăng tìm gia sư và tin mở lớp hợp lệ được kiểm soát chặt trước công khai (chặn lộ liên hệ riêng, địa chỉ tại nhà hoặc dữ liệu trẻ em) và có thể truy cập tối thiểu 01 năm kể từ ngày đăng. Khi Người học chọn 1 gia sư, hệ thống dành cửa sổ 24 giờ để hoàn tất xác nhận và ký quỹ; đề xuất gia hạn giữa hai bên cũng có hạn phản hồi 24 giờ và nhắc trước 48 giờ khi chu kỳ 4 tuần sắp kết thúc.',
      },
      {
        heading: 'Khóa học 4 tuần, Ký quỹ 100% & Gia hạn minh bạch',
        body: 'Mỗi khóa học kéo dài 4 tuần liên tiếp (N = số buổi/tuần × 4) và ký quỹ đủ 100% học phí trước khi chốt lịch chính thức. Hệ thống không tự gia hạn hoặc tự trừ tiền; khi gia hạn lớp học tại nhà, Người học xác nhận lại địa chỉ học trước khi ký quỹ. Hợp đồng và chứng từ đã giao kết được duy trì cho phép tải/lưu ít nhất 03 năm kể từ ngày giao kết.',
      },
    ],
  },
  {
    code: 'D',
    title: 'Điểm danh, Bài tập, Báo vắng & An toàn học tập',
    items: [
      {
        heading: 'Điểm danh & Cửa sổ xác nhận buổi học',
        body: 'Các buổi liền giờ trong cùng lớp được gộp chuỗi check-in đầu và checkout cuối thống nhất bằng chứng cứ thật. Cửa sổ xác nhận buổi học mở từ cuối buổi/khối đến trước giờ bắt đầu buổi kế tiếp (hoặc +12 giờ đối với buổi cuối cùng của khóa).',
      },
      {
        heading: 'Bài tập, Chấm bài & Nộp bài lại không giới hạn lượt',
        body: 'Gia sư giao đề và đặt hạn nộp lần đầu cố định; Người học được sửa hoặc xóa bài khi Gia sư chưa tải bài về chấm (bài khóa chỉnh sửa ngay khi Gia sư thực hiện tải xuống). Sau khi nộp bài lần đầu đúng hạn và được Gia sư chấm điểm kèm nhận xét, Người học được mở lượt nộp bài lại không giới hạn số lần (chỉ cần chờ chấm xong lượt trước để mở lượt kế tiếp).',
      },
      {
        heading: 'Báo vắng từng buổi & Thu hồi báo vắng',
        body: 'Hai bên có thể gửi Báo vắng cho từng buổi chậm nhất vào đúng giờ kết thúc buổi (hệ thống không áp dụng xin đổi lịch xen ngang lịch đã chốt). Nếu báo vắng trước ít nhất 24 giờ, buổi chuyển sang chờ hủy và bên gửi có thể thu hồi chậm nhất trước mốc 24 giờ, tối đa 3 lần cho mỗi vai trò trong một tháng lịch; nếu báo vắng dưới 24 giờ hoặc sau khi buổi đã bắt đầu thì buổi hủy ngay và không thể thu hồi.',
      },
      {
        heading: 'Chấm dứt lớp trước hạn & Bảo vệ an toàn người học',
        body: 'Yêu cầu chấm dứt tự nguyện thực hiện trước giờ bắt đầu buổi cuối cùng (24 giờ phản hồi). Các trường hợp phải dừng lớp theo quyết định pháp luật được giải quyết ngay và bảo toàn kết quả các buổi đã học. Nghiêm cấm tự ý ghi âm, ghi hình, sao chép địa chỉ riêng tư hay dụ dỗ học viên gặp mặt trái phép.',
      },
    ],
  },
  {
    code: 'E',
    title: 'Quy tắc vi phạm, Tạm khóa, Quyết toán & Thuế',
    items: [
      {
        heading: 'Xử lý vắng mặt, đi trễ & Tham số an toàn tập trung',
        body: 'Vắng không báo hoặc báo muộn dưới 24 giờ không được đồng thuận sẽ ghi nhận vi phạm theo trọng số (từ cảnh cáo ở lần thứ 3 đến xem xét tạm khóa vai trò ở lần thứ 5). Các ngưỡng cảnh cáo và an toàn tài khoản toàn hệ thống được quản trị tập trung ở cấp SuperAdmin nhằm bảo đảm tính nhất quán, không tự ý thay đổi hồi tố trên từng hồ sơ.',
      },
      {
        heading: 'Hạn chế theo vai trò & Thông báo trước 05 ngày với Gia sư',
        body: 'Biện pháp hạn chế chỉ áp dụng trên đúng vai trò vi phạm, không làm gián đoạn lớp đang dạy hoặc quyền rút số dư khả dụng hợp lệ. Khi tạm ngừng hoặc hạn chế tài khoản cung ứng dịch vụ của Gia sư (trừ yêu cầu khẩn cấp từ cơ quan nhà nước có thẩm quyền), nền tảng cung cấp lý do chính đáng, thông báo trước ít nhất 05 ngày và bảo đảm quyền tải dữ liệu hợp đồng trong 03 năm.',
      },
      {
        heading: 'Thứ tự quyết toán minh bạch, Thuế & Đối soát sai sót',
        body: 'Khi quyết toán lớp (không trì hoãn để chờ nộp lại/chấm bài tập), hệ thống trừ phạt (nếu có) trước khi tính phí nền tảng, tách riêng khoản bồi hoàn và không thu hồi vượt quá khoản ký quỹ của lớp. Học phí, phí nền tảng, tiền thưởng và nghĩa vụ thuế được phân loại, đối soát minh bạch; người dùng không bao giờ được yêu cầu gửi OTP, mật khẩu hoặc PIN qua kênh hỗ trợ.',
      },
    ],
  },
  {
    code: 'F',
    title: 'Khiếu nại, Quyền chủ thể dữ liệu & Bảo vệ trẻ em',
    items: [
      {
        heading: 'Khiếu nại một đầu mối & Kênh quyền pháp lý độc lập',
        body: 'Mỗi sự việc nội bộ được tiếp nhận qua một hồ sơ thống nhất (thời hạn xử lý mục tiêu 24 giờ và tối đa 1 lượt xem xét lại khi có chứng cứ mới). Ngoài luồng nội bộ, quyền phản ánh, thương lượng, hòa giải, trọng tài hoặc khởi kiện theo pháp luật được bảo toàn đầy đủ, với thông báo tiếp nhận khiếu nại tiêu dùng trong vòng 03 ngày làm việc.',
      },
      {
        heading: 'Quyền dữ liệu cá nhân (02 ngày làm việc) & Lưu trữ tại Việt Nam',
        body: 'Chủ thể dữ liệu có quyền biết, đồng ý/rút lại đồng ý, truy cập, chỉnh sửa, yêu cầu cung cấp, xóa hoặc phản đối xử lý dữ liệu; nền tảng phản hồi yêu cầu đúng thủ tục trong 02 ngày làm việc theo Điều 5 Nghị định 356/2025/NĐ-CP (xử lý rút đồng ý/hạn chế trong 15–20 ngày, xóa dữ liệu trong 20–30 ngày). Dữ liệu người dùng tại Việt Nam tuân thủ nghĩa vụ lưu trữ trong nước theo Nghị định 333/2026/NĐ-CP và quy trình thông báo sự cố dữ liệu chậm nhất 72 giờ khi phát hiện.',
      },
      {
        heading: 'Bảo vệ riêng tư trẻ em & Kiểm soát cookie',
        body: 'TutorNearMe không công khai tổ hợp họ tên, trường lớp, địa chỉ, CCCD hay hình ảnh của học viên nhỏ tuổi; dữ liệu trẻ từ đủ 07 tuổi trở lên chỉ được tiết lộ trong phạm vi hợp pháp khi có sự đồng ý của cả trẻ và người đại diện theo Điều 24 Luật 91/2025/QH15. Cookie thiết yếu được tách biệt khỏi cookie phân tích/tiếp thị tùy chọn và không dùng OTP/thông báo giao dịch để quảng cáo.',
      },
    ],
  },
  {
    code: 'G',
    title: 'Đánh giá minh bạch, Danh hiệu & Chu kỳ 4 tuần',
    items: [
      {
        heading: 'Minh bạch đánh giá & Tách biệt kết quả xác minh',
        body: 'Nhận xét của Người học về buổi học và Gia sư được hiển thị đầy đủ, trung thực; nền tảng không xóa đánh giá bất lợi chỉ vì điểm thấp và nghiêm cấm mua bán đánh giá giả. Danh hiệu hệ thống được tách biệt rõ ràng với bằng cấp hay chứng chỉ do Nhà nước công nhận.',
      },
      {
        heading: 'Ba huy hiệu đánh giá & Lộ trình thăng hạng',
        body: 'Mỗi chu kỳ 28 ngày hoàn thành không có tiêu chí không đạt sẽ cộng +4 tuần đạt chuẩn qua 3 tiêu chí: Gia sư nền nếp (đi sớm > 80% buổi đủ điều kiện), Gia sư thân thiện (đánh giá hợp lệ > 8,5/10), và Gia sư tận tụy (đủ tài liệu học tập đúng hạn ≥ 90%). Chuỗi đạt chuẩn thăng hạng từ Tiêu chuẩn (+8 tuần) → Gia sư ưu tú (+16 tuần) → Gia sư truyền lửa (+24 tuần) → Gia sư của năm (đủ mốc 48 tuần xét thưởng) và tổng tuần lịch sử luôn được bảo lưu.',
      },
    ],
  },
]);

/** Tóm lược An ninh mạng, Chất lượng dịch vụ & Ứng phó sự cố (Phần J V2.0) */
export const PLATFORM_SECURITY_STANDARDS = Object.freeze([
  {
    heading: 'Bảo mật hệ thống & Nhật ký an toàn',
    body: 'Phân quyền chặt chẽ theo vai trò, kiểm soát truy cập tệp riêng tư và không ghi mật khẩu, OTP, khóa bí mật hay ảnh CCCD vào nhật ký hệ thống; nhật ký an toàn được lưu giữ tối thiểu 12 tháng theo Nghị định 333/2026/NĐ-CP và phối hợp cơ quan có thẩm quyền khi có yêu cầu hợp pháp theo Luật An ninh mạng 116/2025/QH15.',
  },
  {
    heading: 'Cam kết dịch vụ, Sao lưu & Ứng phó sự cố',
    body: 'Dữ liệu học tập, hợp đồng và giao dịch được sao lưu định kỳ, đối soát toàn vẹn khi khôi phục và thông báo kịp thời tới người dùng khi phát sinh gián đoạn lớn hoặc sự cố dữ liệu theo quy định pháp luật (chậm nhất 72 giờ đối với sự cố dữ liệu cá nhân thuộc Điều 23 Luật 91/2025/QH15).',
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

/** Toàn văn 26 Văn bản pháp luật & đường dẫn chính thức trên vanban.chinhphu.vn (Phần V2.0) */
export const OFFICIAL_LEGAL_DOCUMENTS = Object.freeze([
  {
    id: 'vbhn-04-bgddt',
    code: 'VBHN 04/VBHN-BGDĐT',
    scope: 'Quy định dạy thêm, học thêm (Điều 2–4, 6 & Mẫu số 02/03)',
    url: 'https://vanban.chinhphu.vn/?docid=217950&pageid=27160',
  },
  {
    id: 'tt-29-2024',
    code: 'Thông tư 29/2024/TT-BGDĐT',
    scope: 'Quy định gốc về dạy thêm, học thêm ngoài nhà trường',
    url: 'https://vanban.chinhphu.vn/?docid=212362&pageid=27160',
  },
  {
    id: 'tt-19-2026',
    code: 'Thông tư 19/2026/TT-BGDĐT',
    scope: 'Sửa đổi quy định dạy thêm, học thêm (hiệu lực 15/05/2026)',
    url: 'https://vanban.chinhphu.vn/?docid=217679&pageid=27160',
  },
  {
    id: 'luat-nha-giao-73-2025',
    code: 'Luật Nhà giáo 73/2025/QH15',
    scope: 'Địa vị pháp lý, chuẩn nghề nghiệp và quy định đối với nhà giáo',
    url: 'https://vanban.chinhphu.vn/?docid=214559&pageid=27160',
  },
  {
    id: 'blds-91-2015',
    code: 'Bộ luật Dân sự 91/2015/QH13',
    scope: 'Năng lực hành vi dân sự, đại diện, hợp đồng & bồi thường thiệt hại',
    url: 'https://vanban.chinhphu.vn/?docid=183188&pageid=27160',
  },
  {
    id: 'luat-19-2023',
    code: 'Luật Bảo vệ quyền lợi người tiêu dùng 19/2023/QH15 (47/VBHN-VPQH)',
    scope: 'Quyền người tiêu dùng, nhóm dễ bị tổn thương & xử lý phản ánh (Điều 25, 31, 39)',
    url: 'https://vanban.chinhphu.vn/?docid=217232&pageid=27160',
  },
  {
    id: 'nd-55-2024',
    code: 'Nghị định 55/2024/NĐ-CP',
    scope: 'Quy định chi tiết thi hành Luật Bảo vệ quyền lợi người tiêu dùng',
    url: 'https://vanban.chinhphu.vn/?docid=210254&pageid=27160',
  },
  {
    id: 'luat-20-2023',
    code: 'Luật Giao dịch điện tử 20/2023/QH15 (154/2026/VBHN-LQ-VPQH)',
    scope: 'Giá trị pháp lý của thông điệp dữ liệu, giao kết và chứng từ điện tử',
    url: 'https://vanban.chinhphu.vn/?docid=219870&pageid=27160',
  },
  {
    id: 'luat-91-2025',
    code: 'Luật Bảo vệ dữ liệu cá nhân 91/2025/QH15',
    scope: 'Nguyên tắc xử lý dữ liệu, thông báo sự cố 72h & bảo vệ trẻ ≥ 7 tuổi (Điều 24)',
    url: 'https://vanban.chinhphu.vn/?docid=214590&pageid=27160',
  },
  {
    id: 'nd-356-2025',
    code: 'Nghị định 356/2025/NĐ-CP',
    scope: 'Chi tiết thi hành Luật Bảo vệ dữ liệu cá nhân (mốc phản hồi 02 ngày làm việc)',
    url: 'https://vanban.chinhphu.vn/?docid=216387&pageid=27160',
  },
  {
    id: 'luat-tre-em-102-2016',
    code: 'Luật Trẻ em 102/2016/QH13',
    scope: 'Quyền bí mật đời sống riêng tư và bảo vệ an toàn cho trẻ em (Điều 21, 54)',
    url: 'https://vanban.chinhphu.vn/?docid=184566&pageid=27160',
  },
  {
    id: 'nd-56-2017',
    code: 'Nghị định 56/2017/NĐ-CP',
    scope: 'Quy định chi tiết một số điều của Luật Trẻ em',
    url: 'https://vanban.chinhphu.vn/?docid=189758&pageid=27160',
  },
  {
    id: 'luat-122-2025',
    code: 'Luật Thương mại điện tử 122/2025/QH15',
    scope: 'Trách nhiệm nền tảng trung gian, lưu giữ hợp đồng 3 năm & thông báo hạn chế 5 ngày',
    url: 'https://vanban.chinhphu.vn/?docid=216503&pageid=27160',
  },
  {
    id: 'nd-248-2026',
    code: 'Nghị định 248/2026/NĐ-CP',
    scope: 'Hướng dẫn thi hành Luật Thương mại điện tử',
    url: 'https://vanban.chinhphu.vn/?docid=218747&pageid=27160',
  },
  {
    id: 'luat-an-ninh-mang-116-2025',
    code: 'Luật An ninh mạng 116/2025/QH15',
    scope: 'Bảo vệ an ninh mạng và phối hợp cung cấp thông tin hợp pháp (Điều 25)',
    url: 'https://vanban.chinhphu.vn/?docid=216499&pageid=27160',
  },
  {
    id: 'nd-333-2026',
    code: 'Nghị định 333/2026/NĐ-CP',
    scope: 'Lưu trữ dữ liệu tại Việt Nam & lưu giữ nhật ký tối thiểu 12 tháng (Điều 19–20)',
    url: 'https://vanban.chinhphu.vn/?docid=219244&pageid=27160',
  },
  {
    id: 'luat-shtt-160-2026',
    code: 'Luật Sở hữu trí tuệ (160/2026/VBHN-LQ-VPQH)',
    scope: 'Bảo vệ quyền tác giả đối với bài giảng, giáo trình và bài làm người dùng',
    url: 'https://vanban.chinhphu.vn/?docid=219876&pageid=27160',
  },
  {
    id: 'luat-quang-cao-88-vbhn',
    code: 'Luật Quảng cáo (88/VBHN-VPQH)',
    scope: 'Minh bạch thông tin dịch vụ, nội dung tài trợ và quảng cáo trung thực',
    url: 'https://vanban.chinhphu.vn/?docid=215066&pageid=27160',
  },
  {
    id: 'nd-52-2024',
    code: 'Nghị định 52/2024/NĐ-CP',
    scope: 'Quy định về thanh toán không dùng tiền mặt và đối soát giao dịch',
    url: 'https://vanban.chinhphu.vn/?docid=210262&pageid=27160',
  },
  {
    id: 'luat-pcrt-14-2022',
    code: 'Luật Phòng, chống rửa tiền 14/2022/QH15',
    scope: 'Kiểm soát giao dịch tài chính và phòng ngừa gian lận thanh toán',
    url: 'https://vanban.chinhphu.vn/?docid=207710&pageid=27160',
  },
  {
    id: 'luat-thuong-mai-36-2005',
    code: 'Luật Thương mại 36/2005/QH11',
    scope: 'Chế tài thương mại, khuyến mại và giải quyết tranh chấp (Điều 300–319)',
    url: 'https://vanban.chinhphu.vn/?docid=14765&pageid=27160',
  },
  {
    id: 'nd-81-2018',
    code: 'Nghị định 81/2018/NĐ-CP',
    scope: 'Hoạt động xúc tiến thương mại và chương trình khuyến mại',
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
    scope: 'Tổ chức, hoạt động của quỹ xã hội và quỹ từ thiện',
    url: 'https://vanban.chinhphu.vn/?docid=216622&pageid=27160',
  },
  {
    id: 'nd-117-2025',
    code: 'Nghị định 117/2025/NĐ-CP',
    scope: 'Quản lý thuế hoạt động kinh doanh trên nền tảng thương mại điện tử, nền tảng số',
    url: 'https://vanban.chinhphu.vn/?docid=213883&pageid=27160',
  },
]);

/** Danh mục 7 biểu mẫu & giấy tờ hành chính chính thức dạng Word (.docx) */
export const ADMINISTRATIVE_DOCUMENTS = Object.freeze([
  {
    id: 'commit-tutor-student',
    code: '01 · Gia sư (Sinh viên)',
    category: 'tutor_commitment',
    variant: 'student',
    title: 'Bản cam kết Gia sư — Dành cho Sinh viên',
    subtitle: 'Khai báo trường Đại học/Cao đẳng đang theo học và chuyên ngành.',
    fileUrl: '/documents/01-ban-cam-ket-tutor-sinh-vien.docx',
    downloadName: '01 — Bản cam kết Tutor — Sinh viên.docx',
    format: 'DOCX',
  },
  {
    id: 'commit-tutor-lecturer',
    code: '02 · Gia sư (Giảng viên đại học)',
    category: 'tutor_commitment',
    variant: 'university_lecturer',
    title: 'Bản cam kết Gia sư — Dành cho Giảng viên đại học',
    subtitle: 'Khai báo cơ sở giáo dục đại học đang công tác và chuyên môn giảng dạy.',
    fileUrl: '/documents/02-ban-cam-ket-tutor-giang-vien.docx',
    downloadName: '02 — Bản cam kết Tutor — Giảng viên đại học.docx',
    format: 'DOCX',
  },
  {
    id: 'commit-tutor-teacher',
    code: '03 · Gia sư (Giáo viên đang công tác)',
    category: 'tutor_commitment',
    variant: 'active_school_teacher',
    title: 'Bản cam kết Gia sư — Dành cho Giáo viên đang công tác',
    subtitle: 'Khai báo trường phổ thông, loại hình trường, môn phân công & nghĩa vụ Mẫu số 03.',
    fileUrl: '/documents/03-ban-cam-ket-tutor-giao-vien.docx',
    downloadName: '03 — Bản cam kết Tutor — Giáo viên đang công tác.docx',
    format: 'DOCX',
  },
  {
    id: 'commit-tutor-other',
    code: '04 · Gia sư (Nghề nghiệp khác)',
    category: 'tutor_commitment',
    variant: 'other',
    title: 'Bản cam kết Gia sư — Dành cho người có nghề nghiệp khác',
    subtitle: 'Khai báo nghề nghiệp thực tế, đơn vị công tác và chuyên môn giảng dạy.',
    fileUrl: '/documents/04-ban-cam-ket-tutor-nghe-khac.docx',
    downloadName: '04 — Bản cam kết Tutor — Nghề nghiệp khác.docx',
    format: 'DOCX',
  },
  {
    id: 'commit-learner-self',
    code: '05 · Người học (Tự đăng ký học)',
    category: 'learner_commitment',
    variant: 'self',
    title: 'Bản cam kết Người học — Chủ tài khoản tự đăng ký học',
    subtitle: 'Xác nhận đủ 18 tuổi, tự nguyện tham gia học tập và thông tin lớp/trường trung thực.',
    fileUrl: '/documents/05-ban-cam-ket-learner-tu-dang-ky.docx',
    downloadName: '05 — Bản cam kết Learner — Tự đăng ký học.docx',
    format: 'DOCX',
  },
  {
    id: 'commit-learner-guardian',
    code: '06 · Người học (Phụ huynh / Đại diện)',
    category: 'learner_commitment',
    variant: 'guardian',
    title: 'Bản cam kết Người học — Phụ huynh hoặc người đại diện hợp pháp',
    subtitle: 'Khai báo quan hệ đại diện hợp pháp, thông tin học viên, lớp và trường đang học.',
    fileUrl: '/documents/06-ban-cam-ket-learner-phu-huynh.docx',
    downloadName: '06 — Bản cam kết Learner — Phụ huynh hoặc người đại diện hợp pháp.docx',
    format: 'DOCX',
  },
  {
    id: 'form-03-teacher-report',
    code: 'Mẫu số 03 · VBHN 04/2026',
    category: 'regulatory_form',
    variant: 'form_03',
    title: 'Mẫu số 03 — Báo cáo giáo viên tham gia dạy thêm ngoài nhà trường',
    subtitle: 'Bản Word đối chiếu theo VBHN 04/VBHN-BGDĐT (cập nhật Thông tư 19/2026/TT-BGDĐT).',
    fileUrl: '/documents/mau-so-03-bao-cao-day-them.docx',
    downloadName: 'Mẫu số 03 — Báo cáo giáo viên tham gia dạy thêm (VBHN 04-2026, bản Word đối chiếu).docx',
    format: 'DOCX',
  },
]);

const TUTOR_BRANCH_CONFIG = Object.freeze({
  student: {
    branchSubtitle: '(Dành cho sinh viên)',
    docId: 'commit-tutor-student',
    occupationFixed: 'Sinh viên',
    workplaceLabel: 'Trường đang theo học',
    specialtyLabel: 'Chuyên ngành',
  },
  university_lecturer: {
    branchSubtitle: '(Dành cho giảng viên đại học)',
    docId: 'commit-tutor-lecturer',
    occupationFixed: 'Giảng viên đại học',
    workplaceLabel: 'Cơ sở giáo dục đại học đang công tác',
    specialtyLabel: 'Chuyên môn',
  },
  active_school_teacher: {
    branchSubtitle: '(Dành cho giáo viên đang công tác)',
    docId: 'commit-tutor-teacher',
    occupationFixed: 'Giáo viên đang công tác',
    workplaceLabel: 'Trường đang công tác',
    specialtyLabel: 'Môn học được phân công',
  },
  other: {
    branchSubtitle: '(Dành cho người có nghề nghiệp khác)',
    docId: 'commit-tutor-other',
    occupationFixed: '',
    workplaceLabel: 'Đơn vị công tác',
    specialtyLabel: 'Chuyên môn',
  },
});

const TUTOR_COMMITMENT_CLAUSES = Object.freeze([
  '1. Cung cấp thông tin, hồ sơ và tài liệu trung thực, chính xác, hợp pháp.',
  '2. Cập nhật kịp thời các thay đổi về chức vụ, nghề nghiệp, đơn vị học tập hoặc công tác, chuyên môn và điều kiện tham gia giảng dạy.',
  '3. Tuân thủ quy định của pháp luật về dạy thêm, học thêm và các hạn chế áp dụng đối với chức vụ, nghề nghiệp của mình.',
  '4. Nếu thuộc đối tượng phải báo cáo, thực hiện nghĩa vụ báo cáo người đứng đầu cơ sở giáo dục trước khi dạy thêm ngoài nhà trường và cập nhật khi có thay đổi theo quy định của pháp luật.',
  '5. Không tổ chức hoặc giảng dạy lớp học bị pháp luật cấm; không khai báo sai trường học, chức vụ, người học hoặc nội dung giảng dạy nhằm trốn tránh quy định.',
  '6. Tôn trọng quyền, lợi ích hợp pháp, danh dự, nhân phẩm và thông tin cá nhân của người học; không ép buộc, gian lận hoặc gây nguy hiểm.',
  '7. Chịu trách nhiệm trước pháp luật về tính trung thực, chính xác của thông tin đã cung cấp và hành vi của mình.',
]);

/** Tạo nội dung Bản cam kết Tutor nguyên văn theo 4 mẫu Word chính thức (01–04) */
export function buildTutorCommitmentDocument({
  branch = 'student',
  legalFullName = '..................................................',
  verifiedDob = '……/……/………',
  accountId = '…………………………',
  occupationDisplay = '',
  workplaceDisplay = '..................................................',
  specialtyDisplay = '..................................................',
  schoolType = '……………',
  timestampLabel = '…………, ngày …… tháng …… năm …………',
} = {}) {
  const effectiveBranch =
    branch === 'student' && occupationDisplay && !['Sinh viên', 'Giảng viên đại học', 'Giáo viên đang công tác', 'Giáo viên còn đang công tác'].includes(occupationDisplay)
      ? 'other'
      : TUTOR_BRANCH_CONFIG[branch]
        ? branch
        : 'student';

  const cfg = TUTOR_BRANCH_CONFIG[effectiveBranch];
  const docMeta = ADMINISTRATIVE_DOCUMENTS.find((d) => d.id === cfg.docId);
  const resolvedOccupation = cfg.occupationFixed || occupationDisplay || '..................................................';

  const fields = [
    { label: 'Họ và tên', value: legalFullName },
    { label: 'Ngày sinh', value: verifiedDob },
    { label: 'Mã tài khoản', value: accountId },
    { label: 'Nghề nghiệp', value: resolvedOccupation },
    { label: cfg.workplaceLabel, value: workplaceDisplay },
  ];

  if (effectiveBranch === 'active_school_teacher') {
    fields.push({ label: 'Loại hình trường', value: schoolType || '……………' });
  }
  fields.push({ label: cfg.specialtyLabel, value: specialtyDisplay });

  return {
    branch: effectiveBranch,
    headerLine1: 'CỘNG HÒA XÃ HỘI CHỦ NGHĨA VIỆT NAM',
    headerLine2: 'Độc lập - Tự do - Hạnh phúc',
    dateLine: timestampLabel,
    title: 'BẢN CAM KẾT',
    subtitle: 'Khai báo thông tin và tuân thủ quy định tham gia giảng dạy',
    branchSubtitle: cfg.branchSubtitle,
    recipient: 'Kính gửi: Đơn vị vận hành TutorNearMe',
    fields,
    intro: 'Tôi tự nguyện đăng ký tham gia giảng dạy và cam kết:',
    clauses: TUTOR_COMMITMENT_CLAUSES,
    disclaimer:
      'Bản cam kết này không thay thế nghĩa vụ báo cáo theo Mẫu số 03 khi pháp luật yêu cầu và không miễn trừ trách nhiệm pháp lý của TutorNearMe.',
    affirmation: 'Tôi đã đọc, hiểu rõ và tự nguyện cam kết thực hiện đầy đủ các nội dung nêu trên.',
    signerHeading: 'NGƯỜI CAM KẾT',
    signerSub: '(Ký và ghi rõ họ tên)',
    signerLine: `${legalFullName} · ${timestampLabel}`,
    checkboxLabel:
      'Tôi xác nhận thông tin đúng sự thật, đã đọc, hiểu rõ và tự nguyện cam kết thực hiện đầy đủ các nội dung nêu trên.',
    fileUrl: docMeta?.fileUrl || '/documents/01-ban-cam-ket-tutor-sinh-vien.docx',
    downloadName: docMeta?.downloadName || '01 — Bản cam kết Tutor — Sinh viên.docx',
  };
}

const LEARNER_VARIANTS = Object.freeze({
  self: {
    docId: 'commit-learner-self',
    branchSubtitle: '(Dành cho chủ tài khoản tự đăng ký học)',
    clauses: [
      '1. Tôi xác nhận mình đã đủ 18 tuổi và cung cấp thông tin, hồ sơ trung thực, chính xác, hợp pháp.',
      '2. Chỉ đăng ký học cho bản thân và bảo đảm việc tham gia học tập là tự nguyện.',
      '3. Khai báo đúng họ tên, lớp và trường của người học nếu có; không cung cấp thông tin sai lệch nhằm trốn tránh các quy định về dạy thêm, học thêm.',
      '4. Không đồng thời đứng tên bên giảng dạy và bên đăng ký học trong cùng một giao kết lớp học; không tạo lớp học, giao dịch hoặc đánh giá giả mạo.',
      '5. Chịu trách nhiệm trước pháp luật về tính trung thực, chính xác của thông tin đã cung cấp và hành vi của mình.',
    ],
    disclaimer:
      'Bản cam kết này không thay thế sự đồng ý về xử lý dữ liệu cá nhân theo quy định của pháp luật, không miễn trừ trách nhiệm pháp lý của TutorNearMe.',
  },
  guardian: {
    docId: 'commit-learner-guardian',
    branchSubtitle: '(Dành cho phụ huynh hoặc người đại diện hợp pháp)',
    clauses: [
      '1. Tôi xác nhận mình đã đủ 18 tuổi và cung cấp thông tin, hồ sơ trung thực, chính xác, hợp pháp.',
      '2. Chỉ đăng ký học cho người học mà tôi có quyền đại diện hợp pháp; bảo đảm tính tự nguyện và sự đồng ý cần thiết theo quy định của pháp luật.',
      '3. Khai báo đúng họ tên, lớp và trường của người học nếu có; không cung cấp thông tin sai lệch nhằm trốn tránh các quy định về dạy thêm, học thêm.',
      '4. Không đồng thời đứng tên bên giảng dạy và bên đăng ký học trong cùng một giao kết lớp học; không tạo lớp học, giao dịch hoặc đánh giá giả mạo.',
      '5. Chịu trách nhiệm trước pháp luật về tính trung thực, chính xác của thông tin đã cung cấp và hành vi của mình.',
    ],
    disclaimer:
      'Bản cam kết này không thay thế giấy tờ chứng minh quyền đại diện hợp pháp hoặc sự đồng ý về xử lý dữ liệu cá nhân theo quy định của pháp luật, không miễn trừ trách nhiệm pháp lý của TutorNearMe.',
  },
});

/** Tạo nội dung Bản cam kết Learner nguyên văn theo 2 mẫu Word chính thức (05 & 06) */
export function buildLearnerCommitmentDocument({
  variant = 'self',
  legalFullName = '..................................................',
  verifiedDob = '……/……/………',
  accountId = '…………………………',
  relationshipDisplay = '..................................................',
  studentFullName = '..................................................',
  gradeDisplay = '……………',
  schoolDisplay = '……………………………',
  timestampLabel = '…………, ngày …… tháng …… năm …………',
} = {}) {
  const effectiveVariant = variant === 'guardian' || variant === 'parent' ? 'guardian' : 'self';
  const cfg = LEARNER_VARIANTS[effectiveVariant];
  const docMeta = ADMINISTRATIVE_DOCUMENTS.find((d) => d.id === cfg.docId);

  const fields = [
    { label: 'Họ và tên', value: legalFullName },
    { label: 'Ngày sinh', value: verifiedDob },
    { label: 'Mã tài khoản', value: accountId },
  ];

  if (effectiveVariant === 'guardian') {
    fields.push({ label: 'Quan hệ với người học', value: relationshipDisplay });
    fields.push({ label: 'Họ và tên người học', value: studentFullName });
  }
  fields.push({ label: 'Lớp', value: gradeDisplay });
  fields.push({ label: 'Trường', value: schoolDisplay });

  return {
    variant: effectiveVariant,
    headerLine1: 'CỘNG HÒA XÃ HỘI CHỦ NGHĨA VIỆT NAM',
    headerLine2: 'Độc lập - Tự do - Hạnh phúc',
    dateLine: timestampLabel,
    title: 'BẢN CAM KẾT',
    subtitle: 'Khai báo thông tin và sử dụng dịch vụ học tập',
    branchSubtitle: cfg.branchSubtitle,
    recipient: 'Kính gửi: Đơn vị vận hành TutorNearMe',
    fields,
    intro: 'Tôi tự nguyện đăng ký sử dụng dịch vụ học tập và cam kết thực hiện các nội dung sau:',
    clauses: cfg.clauses,
    body: cfg.clauses.join(' '),
    disclaimer: cfg.disclaimer,
    affirmation: 'Tôi đã đọc, hiểu rõ và tự nguyện cam kết thực hiện đầy đủ các nội dung nêu trên.',
    signerHeading: 'NGƯỜI CAM KẾT',
    signerSub: '(Ký và ghi rõ họ tên)',
    signerLine: `${legalFullName} · ${timestampLabel}`,
    checkboxLabel:
      'Tôi xác nhận thông tin đúng sự thật, đã đọc, hiểu rõ và tự nguyện cam kết thực hiện đầy đủ các nội dung nêu trên.',
    fileUrl: docMeta?.fileUrl || '/documents/05-ban-cam-ket-learner-tu-dang-ky.docx',
    downloadName: docMeta?.downloadName || '05 — Bản cam kết Learner — Tự đăng ký học.docx',
  };
}

/** Mẫu số 03 nguyên văn theo VBHN 04/VBHN-BGDĐT (24/04/2026) & Thông tư 19/2026/TT-BGDĐT */
export const FORM_03_TEACHER_REPORT = Object.freeze({
  codeLabel: 'Mẫu số 03',
  title: 'Mẫu báo cáo của giáo viên đang dạy học tại cơ sở giáo dục tham gia dạy thêm ngoài nhà trường',
  agencyLines: [
    'SỞ GIÁO DỤC VÀ ĐÀO TẠO',
    '(HOẶC ỦY BAN NHÂN DÂN CẤP XÃ/PHƯỜNG/ĐẶC KHU [14]) [4]',
    'TRƯỜNG [5] ………………………',
  ],
  nationalHeaderLine1: 'CỘNG HÒA XÃ HỘI CHỦ NGHĨA VIỆT NAM',
  nationalHeaderLine2: 'Độc lập - Tự do - Hạnh phúc',
  recipient: 'Kính gửi: Hiệu trưởng Trường [6] …………………………',
  teacherFields: [
    { label: 'Họ và tên giáo viên', value: '....................................................................................' },
    { label: 'Môn học được phân công dạy học', value: '.............................. (tên môn học được phân công dạy học)' },
  ],
  intro:
    'Trân trọng báo cáo với Hiệu trưởng Trường [7] ........................ về việc tham gia dạy thêm ngoài nhà trường của tôi trong năm học [8] .................... như sau:',
  items: [
    '1. Môn học dạy thêm: ...........................................................................................',
    '2. Thời gian dạy thêm (Ngày trong tuần, khung giờ, thời điểm bắt đầu dạy thêm): ................................................................................................',
    '3. Hình thức dạy thêm: .........................................................................................',
    '4. Địa điểm dạy thêm: ............. (ghi rõ địa chỉ, số điện thoại của cơ sở dạy thêm).',
    '5. [16] Mối quan hệ với chủ thể đứng tên đăng kí kinh doanh cơ sở dạy thêm: ................................................................................................',
  ],
  closingStatement: 'Tôi xin chịu trách nhiệm hoàn toàn về những nội dung báo cáo nêu trên.',
  signerHeading: 'NGƯỜI BÁO CÁO [9]',
  signerSub: '(Ký và ghi rõ họ tên)',
  footnotes: [
    '[4] Tên Sở Giáo dục và Đào tạo quản lý trực tiếp cơ sở giáo dục nơi giáo viên báo cáo đang dạy học (đối với cấp trung học phổ thông), Tên Ủy ban nhân dân cấp xã/phường/đặc khu [17] quản lý trực tiếp cơ sở giáo dục nơi giáo viên báo cáo đang dạy học (đối với cấp trung học cơ sở).',
    '[5], [6], [7] Tên cơ sở giáo dục nơi giáo viên báo cáo đang dạy học.',
    '[8] Ghi năm học giáo viên viết báo cáo.',
    '[9] Tên giáo viên báo cáo.',
    '[14], [17] Cụm từ “Phòng Giáo dục và Đào tạo” được sửa đổi bởi cụm từ “Ủy ban nhân dân cấp xã/phường/đặc khu” theo Điều 10 Thông tư số 19/2026/TT-BGDĐT sửa đổi Thông tư số 29/2024/TT-BGDĐT, hiệu lực từ ngày 15/05/2026.',
    '[15] Dòng “...., ngày... tháng ... năm ...” được bãi bỏ theo Điều 10 Thông tư số 19/2026/TT-BGDĐT (hiệu lực từ ngày 15/05/2026).',
    '[16] Khoản 5 được bổ sung theo Điều 10 Thông tư số 19/2026/TT-BGDĐT (hiệu lực từ ngày 15/05/2026).',
  ],
  sourceFooter: 'Bản Word đối chiếu từ VBHN 04/VBHN-BGDĐT (24/04/2026), trang PDF 13.',
  fileUrl: '/documents/mau-so-03-bao-cao-day-them.docx',
  downloadName: 'Mẫu số 03 — Báo cáo giáo viên tham gia dạy thêm (VBHN 04-2026, bản Word đối chiếu).docx',
});
