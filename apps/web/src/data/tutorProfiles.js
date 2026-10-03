export const weekDays = ['Thứ 2', 'Thứ 3', 'Thứ 4', 'Thứ 5', 'Thứ 6', 'Thứ 7', 'Chủ nhật'];
export const teachingLevels = ['Mầm Non', 'Tiểu Học', 'THCS', 'THPT', 'Đại Học'];
const hour = (time) => time.replace(':00', 'h').replace(':', 'h');
export const scheduleRange = (slot) => `${hour(slot.start)}–${hour(slot.end)}`;
export const tutorHours = (tutor) => [...new Set(tutor.schedule.map(scheduleRange))].join(' · ');

// Additional fictional profile content for the interactive demo.
export const tutorProfiles = {
  'mai-anh': { levels: ['THCS', 'THPT', 'Ôn thi vào 10'], approach: 'Bắt đầu bằng việc kiểm tra nền tảng, chia nhỏ các dạng bài và luyện tập theo mức độ. Sau mỗi buổi, học viên nhận phần tổng kết và bài tập phù hợp với mục tiêu đang học.', areas: ['Bình Thạnh', 'Phú Nhuận'], formats: ['Tại nhà', 'Online'], duration: 90 },
  'quoc-bao': { levels: ['THCS', 'THPT', 'IELTS nền tảng'], approach: 'Kết hợp luyện nghe, giao tiếp và sửa bài trực tiếp. Xây dựng thói quen tự học với bài tập ngắn, theo dõi những lỗi thường gặp và phản hồi sau từng buổi.', areas: ['Thủ Đức', 'Bình Thạnh'], formats: ['Tại nhà', 'Online'], duration: 90 },
  'ha-linh': { levels: ['THCS', 'THPT'], approach: 'Hướng dẫn đọc hiểu, lập dàn ý và thực hành diễn đạt qua từng bài. Với ngoại ngữ, ưu tiên củng cố kiến thức trên lớp và luyện tập theo tình huống gần gũi.', areas: ['Quận 3', 'Phú Nhuận'], formats: ['Tại nhà', 'Online'], duration: 90 },
  'duc-minh': { levels: ['THCS', 'THPT', 'Ôn tập kiểm tra'], approach: 'Giải thích nguyên lý trước khi áp dụng công thức. Luyện bài từ cơ bản đến nâng cao, giúp học viên hiểu cách làm và tự kiểm tra kết quả.', areas: ['Phú Nhuận', 'Bình Thạnh'], formats: ['Tại nhà', 'Online'], duration: 120 },
  'thu-trang': { levels: ['Tiểu học', 'THCS'], approach: 'Tạo không gian học cởi mở với hoạt động thực hành và phản hồi cụ thể. Mục tiêu được chia thành các bước nhỏ để học viên dễ theo dõi tiến bộ.', areas: ['Bình Thạnh'], formats: ['Tại nhà', 'Online'], duration: 60 },
  'gia-huy': { levels: ['THCS', 'THPT'], approach: 'Liên hệ bài học với tình huống thực tế, sử dụng ví dụ trực quan và luyện tập từng bước. Ưu tiên củng cố nền tảng trước khi học dạng bài khó hơn.', areas: ['Thủ Đức'], formats: ['Tại nhà', 'Online'], duration: 90 },
};

export const profileReviews = [
  { id: 'review-1', name: 'Ngọc Lan', initials: 'NL', rating: 5, date: '12/09/2026', text: 'Giải thích dễ hiểu, chuẩn bị bài kỹ và hướng dẫn rất kiên nhẫn.' },
  { id: 'review-2', name: 'Hoàng Minh', initials: 'HM', rating: 5, date: '05/09/2026', text: 'Lịch học rõ ràng, bài tập vừa sức và có phản hồi sau mỗi buổi.' },
  { id: 'review-3', name: 'Quỳnh Trang', initials: 'QT', rating: 4, date: '28/08/2026', text: 'Cách học gần gũi, giúp mình tự tin đặt câu hỏi hơn.' },
];
