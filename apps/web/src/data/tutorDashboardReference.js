// Mock content transcribed from reference/figma/tutor/Dashboard.png.
export const dashboardProfile = { name: 'Nguyễn Thị Minh Anh', initials: 'MA', city: 'Hà Nội', subjects: 'Toán, Tiếng Anh', area: 'Cầu Giấy, Đống Đa', fee: '180.000đ - 250.000đ/giờ', rating: '4.9', reviewCount: 24, completion: 85 };
export const dashboardRequests = [
  { id: 'ref-1', subject: 'Toán', tone: 'blue', learner: 'Học sinh lớp 9', area: 'Cầu Giấy, Hà Nội', distance: '1.2 km', fee: '200.000đ/giờ', note: 'Ôn thi vào lớp 10, củng cố kiến thức và luyện đề.', schedule: 'Thứ 2, 4, 6 (19:00 - 21:00)', parent: 'Nguyễn Văn Nam', received: '2 giờ trước', status: 'pending' },
  { id: 'ref-2', subject: 'Tiếng Anh', tone: 'green', learner: 'Học sinh lớp 7', area: 'Đống Đa, Hà Nội', distance: '2.5 km', fee: '180.000đ/giờ', note: 'Cải thiện giao tiếp, phát âm và ngữ pháp cơ bản.', schedule: 'Thứ 3, 5 (18:00 - 20:00)', parent: 'Lê Phương Anh', received: '4 giờ trước', status: 'pending' },
  { id: 'ref-3', subject: 'Vật lý', tone: 'violet', learner: 'Học sinh lớp 11', area: 'Thanh Xuân, Hà Nội', distance: '3.1 km', fee: '220.000đ/giờ', note: 'Ôn thi học kỳ, giải đề và nâng cao kiến thức.', schedule: 'Thứ 7, Chủ nhật (14:00 - 16:00)', parent: 'Trần Minh Đức', received: '6 giờ trước', status: 'pending' },
];
export const dashboardIncome = { total: '3.200.000đ', month: 'Tháng 4/2025', items: [{ date: '12/04', subject: 'Toán - Lớp 9', amount: '200.000đ' }, { date: '10/04', subject: 'Tiếng Anh - Lớp 8', amount: '180.000đ' }, { date: '08/04', subject: 'Vật lý - Lớp 11', amount: '220.000đ' }] };
export const scheduleDays = ['T2', 'T3', 'T4', 'T5', 'T6', 'T7', 'CN'];
export const schedulePeriods = [{ id: 'morning', label: 'Sáng', time: '7:00–12:00' }, { id: 'afternoon', label: 'Chiều', time: '12:00–17:00' }, { id: 'evening', label: 'Tối', time: '17:00–22:00' }];
export const initialScheduleChecks = ['morning-2', 'afternoon-0', 'afternoon-2', 'afternoon-6', 'evening-0', 'evening-1', 'evening-3', 'evening-5'];
export const scheduledCells = { 'evening-0': { subject: 'Toán - Lớp 9', time: '19:00–21:00', place: 'Cầu Giấy, Hà Nội' }, 'evening-1': { subject: 'Tiếng Anh - Lớp 7', time: '18:00–20:00', place: 'Online (Google Meet)' }, 'evening-3': { subject: 'Toán - Lớp 8', time: '19:00–20:30', place: 'Thanh Xuân, Hà Nội' } };
