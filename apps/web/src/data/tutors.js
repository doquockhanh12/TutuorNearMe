export const tutors = [
  {
    id: 'mai-anh', name: 'Nguyễn Mai Anh', initials: 'MA', avatarTone: 'blue',
    schedule: [{ days: [0, 2, 4], start: '17:00', end: '21:00' }, { days: [5, 6], start: '09:00', end: '12:00' }],
    subjects: ['Toán', 'Vật lý'], location: 'Bình Thạnh', availability: ['Buổi tối', 'Buổi sáng', 'Cuối tuần'],
    price: 180000, rating: 4.9, reviews: 48, experience: '3 năm kinh nghiệm',
    university: 'ĐH Khoa học Tự nhiên', featured: true, verified: true,
    image: 'https://images.unsplash.com/photo-1551836022-d5d88e9218df?auto=format&fit=crop&w=800&q=82',
    intro: 'Giúp học sinh xây nền tảng vững chắc qua cách giải thích gần gũi và lộ trình học rõ ràng.',
  },
  {
    id: 'quoc-bao', accountId: 'demo-tutor', name: 'Trần Gia Bảo', initials: 'GB', avatarTone: 'coral',
    schedule: [{ days: [1, 3, 4], start: '18:00', end: '21:00' }, { days: [5], start: '09:00', end: '12:00' }],
    subjects: ['Tiếng Anh', 'IELTS'], location: 'Thủ Đức', availability: ['Buổi tối', 'Buổi sáng', 'Cuối tuần'],
    price: 220000, rating: 4.9, reviews: 36, experience: '4 năm kinh nghiệm',
    university: 'ĐH Ngoại thương', featured: false, verified: true,
    image: 'https://images.unsplash.com/photo-1500648767791-00dcc994a43e?auto=format&fit=crop&w=600&q=82',
    intro: 'Tập trung phản xạ giao tiếp và phương pháp tự học để học viên tiến bộ bền vững.',
  },
  {
    id: 'ha-linh', name: 'Phạm Hà Linh', initials: 'HL', avatarTone: 'yellow',
    schedule: [{ days: [0, 2, 4], start: '13:00', end: '17:00' }, { days: [5, 6], start: '09:00', end: '12:00' }],
    subjects: ['Ngữ văn', 'Tiếng Anh'], location: 'Quận 3', availability: ['Buổi chiều', 'Buổi sáng', 'Cuối tuần'],
    price: 160000, rating: 4.8, reviews: 29, experience: '2 năm kinh nghiệm',
    university: 'ĐH Sư phạm TP.HCM', featured: false, verified: true,
    image: 'https://images.unsplash.com/photo-1534528741775-53994a69daeb?auto=format&fit=crop&w=600&q=82',
    intro: 'Biến bài học thành cuộc trò chuyện dễ hiểu, khuyến khích học viên đặt câu hỏi.',
  },
  {
    id: 'duc-minh', name: 'Lê Đức Minh', initials: 'ĐM', avatarTone: 'cyan',
    schedule: [{ days: [1, 3], start: '13:00', end: '17:00' }, { days: [0, 2, 4], start: '17:00', end: '21:00' }],
    subjects: ['Toán', 'Hóa học'], location: 'Phú Nhuận', availability: ['Buổi chiều', 'Buổi tối'],
    price: 170000, rating: 4.8, reviews: 31, experience: '3 năm kinh nghiệm',
    university: 'ĐH Bách khoa TP.HCM', featured: false, verified: true,
    image: 'https://images.unsplash.com/photo-1506794778202-cad84cf45f1d?auto=format&fit=crop&w=600&q=82',
    intro: 'Hướng dẫn từng bước và luyện tập theo mức độ, phù hợp học sinh cần củng cố kiến thức.',
  },
  {
    id: 'thu-trang', name: 'Võ Thu Trang', initials: 'TT', avatarTone: 'violet',
    schedule: [{ days: [0, 2, 4, 5, 6], start: '08:00', end: '12:00' }],
    subjects: ['Tiếng Anh', 'Ngữ văn'], location: 'Bình Thạnh', availability: ['Buổi sáng', 'Cuối tuần'],
    price: 190000, rating: 4.7, reviews: 22, experience: '2 năm kinh nghiệm',
    university: 'ĐH Sư phạm TP.HCM', featured: false, verified: true,
    image: 'https://images.unsplash.com/photo-1531123897727-8f129e1688ce?auto=format&fit=crop&w=600&q=82',
    intro: 'Lớp học cởi mở, chú trọng thực hành và ghi nhận tiến bộ qua từng buổi.',
  },
  {
    id: 'gia-huy', name: 'Đặng Gia Huy', initials: 'GH', avatarTone: 'slate',
    schedule: [{ days: [1, 3, 4], start: '19:00', end: '21:00' }],
    subjects: ['Vật lý', 'Toán'], location: 'Thủ Đức', availability: ['Buổi tối'],
    price: 150000, rating: 4.7, reviews: 18, experience: '2 năm kinh nghiệm',
    university: 'ĐH Khoa học Tự nhiên', featured: false, verified: false,
    image: 'https://images.unsplash.com/photo-1504257432389-52343af06ae3?auto=format&fit=crop&w=600&q=82',
    intro: 'Liên hệ kiến thức với tình huống thực tế để các công thức trở nên dễ nhớ hơn.',
  },
];

export const subjectOptions = ['Tất cả môn', 'Toán', 'Tiếng Anh', 'Ngữ văn', 'Vật lý', 'Hóa học', 'IELTS'];
export const locationOptions = ['Tất cả khu vực', 'Bình Thạnh', 'Thủ Đức', 'Quận 3', 'Phú Nhuận'];
export const availabilityOptions = ['Mọi khung giờ', 'Buổi sáng', 'Buổi chiều', 'Buổi tối', 'Cuối tuần'];
