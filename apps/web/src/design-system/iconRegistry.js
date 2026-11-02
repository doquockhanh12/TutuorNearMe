/**
 * TutorNearMe Coral Bloom icon registry — learner/tutor web only.
 * 130 multicolor 3D-style PNGs installed in categorized static folders.
 */
export const ICON_ASSET_BASE = '/assets/icons/coral-bloom/static';
export const ICON_PACK_VERSION = '3.0.0';
const rows = (s) => s.split(';').map(p => {
  const at=p.indexOf('|');
  if(at<1) throw Error('Invalid icon declaration: '+p);
  return [p.slice(0,at).trim(),p.slice(at+1).trim()];
});
const existingGroups=[
 ['subjects','mathematics|Toán học;english|Tiếng Anh;literature|Ngữ văn;science|Khoa học;schedule|Lịch học;find_tutor|Tìm gia sư'],
 ['discovery','post_class|Đăng tin tìm lớp;search_filters|Bộ lọc tìm kiếm;compare_tutors|So sánh gia sư;favorite|Gia sư yêu thích;success_badge|Thành công;empty_search|Không tìm thấy kết quả'],
 ['trust','secure_payment|Thanh toán an toàn;fixed_price|Học phí cố định;receipt_invoice|Biên nhận;id_verified|Đã xác minh danh tính;certificate_verified|Chứng chỉ đã xác minh;trusted_support|Hỗ trợ và an toàn'],
 ['progress','goal_target|Mục tiêu học tập;progress_growth|Tiến bộ;trophy_reward|Thành tích;checklist|Danh sách kiểm tra;bookmark_book|Đánh dấu sách;notification_bell|Thông báo'],
 ['lessons','create_offering|Tạo gói môn dạy;review_request|Xem yêu cầu;confirm_lesson|Xác nhận buổi học;student_message|Tin nhắn học viên;completed_lesson|Buổi học hoàn tất;no_applications|Chưa có ứng tuyển'],
 ['general','history|Lịch sử;my_classes|Lớp học của tôi;geography|Địa lý;messages|Tin nhắn;wallet_balance|Số dư ví;profile_settings|Cài đặt hồ sơ'],
 ['learning','classroom_lesson|Lớp học;in_person_lesson|Học trực tiếp;group_study|Học nhóm;one_on_one_tutoring|Học một kèm một;video_call|Học trực tuyến;classroom_location|Địa điểm học'],
 ['learning','notebook|Sổ ghi chép;stationery_cup|Dụng cụ học tập;backpack|Cặp sách;graduation_books|Tốt nghiệp;test_paper|Bài kiểm tra;desk_lamp|Góc học tập'],
 ['subjects','physics|Vật lý;chemistry|Hóa học;biology|Sinh học;computer_science|Tin học và lập trình;art|Mỹ thuật;music|Âm nhạc'],
 ['tutor','tutor_dashboard|Tổng quan gia sư;offerings|Gói môn dạy;applications|Ứng tuyển nhận lớp;reading_materials|Tài liệu học tập;earnings_wallet|Thu nhập gia sư;tutor_profile|Hồ sơ gia sư']
];
const plannedGroups=[
 ['P0','profile','learner_profile|Hồ sơ người học;parent_guardian|Phụ huynh;credential_upload|Tải lên bằng cấp;credential_pending|Bằng cấp chờ duyệt'],
 ['P0','discovery','offering_detail|Chi tiết gói môn dạy'],
 ['P0','requests','direct_tutor_request|Yêu cầu gia sư trực tiếp;custom_offer_chat|Lời mời học qua tin nhắn'],
 ['P0','applications','application_submit|Nộp đơn ứng tuyển;application_selected|Được chọn dạy'],
 ['P0','classes','class_matched|Ghép lớp thành công'],
 ['P0','lessons','lesson_in_progress|Buổi học đang diễn ra;lesson_reschedule|Đổi lịch học;lesson_cancelled|Buổi học bị hủy;homework_assignment|Giao bài tập;homework_submission|Nộp bài tập;lesson_evidence|Minh chứng buổi học;completion_review|Xác nhận hoàn thành;lesson_rating|Đánh giá buổi học'],
 ['P0','safety','attendance_checkin|Điểm danh đến lớp;attendance_checkout|Điểm danh ra về;safety_trip|Hành trình dạy an toàn;emergency_sos|SOS khẩn cấp'],
 ['P0','finance','wallet_deposit|Nạp tiền;wallet_withdraw|Rút tiền;escrow_held|Tiền đang ký quỹ;tuition_refund|Hoàn học phí;tutor_payout|Giải ngân gia sư;finance_dispute|Tranh chấp học phí'],
 ['P0','support','report_issue|Báo cáo sự cố;user_appeal|Kháng cáo tài khoản'],
 ['P1','applications','application_rejected|Đơn bị từ chối;application_withdrawn|Rút đơn ứng tuyển'],
 ['P1','posting','post_hidden|Tin đăng bị ẩn;tutor_subject_offering|Gói môn dạy riêng;learner_class_post|Tin tìm gia sư'],
 ['P1','discovery','distance_radius|Bán kính tìm kiếm'],
 ['P1','lessons','course_renewal|Gia hạn khóa học'],
 ['P1','safety','tutor_absence|Gia sư vắng mặt'],
 ['P1','support','suspicious_class_post|Báo cáo tin đáng ngờ;dispute_evidence|Minh chứng tranh chấp'],
 ['P1','empty','empty_classes|Chưa có lớp;empty_messages|Chưa có tin nhắn;empty_wallet|Chưa có giao dịch;empty_timetable|Lịch trống'],
 ['P1','profile','identity_rejected|Xác minh bị từ chối'],
 ['P2','subjects','economics_business|Kinh tế và kinh doanh;dance|Nhảy và khiêu vũ;sports_martial_arts|Thể thao và võ thuật;chess|Cờ vua;soft_skills|Kỹ năng mềm']
];
const supplementalGroups=[["subjects","subject_history|Môn Lịch sử"],["empty","empty_offerings|Chưa có gói môn dạy"],["safety","learner_absence|Học viên vắng mặt"],["learning","homework_graded|Bài tập đã chấm điểm"],["posting","offering_archived|Gói môn dạy đã lưu trữ"],["auth","login_security|Đăng nhập an toàn;signup_account|Đăng ký tài khoản;otp_verification|Xác minh OTP;forgot_password|Khôi phục mật khẩu;account_locked|Tài khoản bị khóa"],["profile","document_upload_error|Tải tài liệu thất bại;document_deletion_requested|Đã yêu cầu xóa tài liệu;document_purging|Đang xóa tài liệu"],["lessons","schedule_conflict|Lịch học bị trùng"],["achievements","badge_friendly|Gia sư thân thiện;badge_orderly|Gia sư nền nếp;badge_dedicated|Gia sư tận tụy;rank_elite|Gia sư ưu tú;rank_inspiring|Gia sư truyền lửa;rank_tutor_of_the_year|Gia sư của năm"]];
export const ICON_ROUTE_HINTS=Object.freeze({
 auth:['/login','/register','/reset-password'],
 achievements:['/tutor/profile','/tutors/:id','/tutor/classes/:id'],
 subjects:['/learner/search','/learner/post-class','/tutor/post-class','/tutor/find-students'],
 discovery:['/learner/search','/tutor/find-students','/tutors/:id'],
 posting:['/learner/post-class','/tutor/post-class'],
 applications:['/learner/my-classes','/tutor/find-students'],
 requests:['/requests','/tutor/requests','/messages'],
 classes:['/learner/my-classes','/tutor/classes'],
 lessons:['/learner/classes/:id','/learner/schedule','/tutor/classes/:id','/tutor/timetable'],
 learning:['/learner/classes/:id','/tutor/classes/:id'],
 safety:['/tutor/timetable','/tutor/classes/:id','/safety/trip'],
 finance:['/learner/wallet','/tutor/wallet'],
 profile:['/learner/dashboard','/tutor/profile'],
 tutor:['/tutor/dashboard','/tutor/profile'],
 support:['/appeals','/help'],
 trust:['/tutor/profile','/learner/wallet'],
 progress:['/learner/dashboard','/tutor/dashboard'],empty:[],general:[]
});
const fallbackByCategory={
 auth:'ShieldCheck',achievements:'Crown',
 subjects:'BookOpen',discovery:'Search',posting:'FileText',applications:'ClipboardList',
 requests:'MessageCircle',classes:'School',lessons:'CalendarDays',
 learning:'BookOpen',safety:'ShieldCheck',finance:'Wallet',
 profile:'UserRound',tutor:'LayoutDashboard',support:'AlertTriangle',
 trust:'ShieldCheck',progress:'Target',empty:'Inbox',general:'CircleHelp'
};
const fallbackOverrides={
 mathematics:'Calculator',english:'Languages',physics:'Atom',chemistry:'FlaskConical',
 biology:'Dna',computer_science:'Code2',art:'Palette',music:'Music2',
 economics_business:'BriefcaseBusiness',dance:'Music2',sports_martial_arts:'Dumbbell',
 chess:'Crown',soft_skills:'Users',geography:'MapPin',schedule:'CalendarDays',
 notification_bell:'Bell',favorite:'Heart',messages:'MessageCircle',
 success_badge:'CircleCheck',emergency_sos:'Siren',lesson_cancelled:'CircleX',
 wallet_deposit:'ArrowDownToLine',wallet_withdraw:'ArrowUpFromLine',
 tuition_refund:'RotateCcw',class_matched:'Handshake', empty_search:'SearchX',subject_history:'BookOpen',learner_absence:'UserRound',
 badge_friendly:'Heart',badge_orderly:'ClipboardList',badge_dedicated:'Heart',
 rank_elite:'Crown',rank_inspiring:'Target',rank_tutor_of_the_year:'Crown',
 login_security:'ShieldCheck',signup_account:'UserRound',otp_verification:'ShieldCheck',
 forgot_password:'ShieldCheck',account_locked:'ShieldCheck',
 document_upload_error:'AlertTriangle',document_deletion_requested:'FileText',
 document_purging:'Inbox',schedule_conflict:'CalendarDays'
};
const categoryOverrides={
 schedule:'lessons',find_tutor:'discovery',post_class:'posting',
 favorite:'discovery',success_badge:'progress',empty_search:'empty',
 secure_payment:'finance',fixed_price:'finance',receipt_invoice:'finance',
 id_verified:'profile',certificate_verified:'profile',trusted_support:'support',
 notification_bell:'general',create_offering:'posting',review_request:'requests',
 student_message:'general',no_applications:'empty',history:'general',
 my_classes:'classes',geography:'subjects',messages:'general',wallet_balance:'finance',
 profile_settings:'profile',classroom_location:'discovery',reading_materials:'learning',
 offerings:'posting',applications:'applications',earnings_wallet:'finance',tutor_profile:'profile'
};
const tutorOnly=new Set('tutor_dashboard offerings applications create_offering earnings_wallet credential_upload credential_pending application_submit application_withdrawn application_rejected tutor_subject_offering safety_trip emergency_sos tutor_payout'.split(' '));
const learnerOnly=new Set('learner_profile parent_guardian learner_class_post find_tutor compare_tutors direct_tutor_request'.split(' '));
const outcomeIds=new Set('success_badge id_verified certificate_verified completed_lesson confirm_lesson application_selected application_rejected class_matched completion_review attendance_checkin attendance_checkout tuition_refund tutor_payout identity_rejected homework_graded offering_archived account_locked document_upload_error document_deletion_requested document_purging badge_friendly badge_orderly badge_dedicated rank_elite rank_inspiring rank_tutor_of_the_year'.split(' '));
function metadata(id,label,group){
 const category=categoryOverrides[id]||group;
 return {
  id,label,category,
  roles:Object.freeze(tutorOnly.has(id)?['tutor']:learnerOnly.has(id)?['learner']:['learner','tutor']),
  routeHints:Object.freeze(ICON_ROUTE_HINTS[category]||[]),
  fallback:fallbackOverrides[id]||fallbackByCategory[category]||'CircleHelp',
  motion:category==='subjects'?'float':category==='safety'?'pulse':'lift',
  requiresConfirmedState:outcomeIds.has(id),
  animatedSrc:null,
 };
}
export const ICON_ASSET_FOLDER_BY_ID=Object.freeze({"mathematics":"subjects","english":"subjects","literature":"subjects","science":"subjects","schedule":"learning","find_tutor":"learner","post_class":"learner","search_filters":"learner","compare_tutors":"learner","favorite":"learner","success_badge":"shared","empty_search":"learner","secure_payment":"finance","fixed_price":"finance","receipt_invoice":"finance","id_verified":"safety","certificate_verified":"safety","trusted_support":"safety","goal_target":"learning","progress_growth":"learning","trophy_reward":"learning","checklist":"learning","bookmark_book":"learning","notification_bell":"shared","create_offering":"tutor","review_request":"tutor","confirm_lesson":"learning","student_message":"shared","completed_lesson":"learning","no_applications":"tutor","history":"shared","my_classes":"learner","geography":"subjects","messages":"shared","wallet_balance":"finance","profile_settings":"shared","classroom_lesson":"learning","in_person_lesson":"learning","group_study":"learning","one_on_one_tutoring":"learning","video_call":"learning","classroom_location":"learning","notebook":"learning","stationery_cup":"learning","backpack":"learning","graduation_books":"learning","test_paper":"learning","desk_lamp":"learning","physics":"subjects","chemistry":"subjects","biology":"subjects","computer_science":"subjects","art":"subjects","music":"subjects","tutor_dashboard":"tutor","offerings":"tutor","applications":"tutor","reading_materials":"learning","earnings_wallet":"finance","tutor_profile":"tutor","learner_profile":"learner","parent_guardian":"learner","credential_upload":"tutor","credential_pending":"tutor","offering_detail":"tutor","direct_tutor_request":"learner","custom_offer_chat":"shared","application_submit":"tutor","application_selected":"tutor","class_matched":"learning","lesson_in_progress":"learning","lesson_reschedule":"learning","lesson_cancelled":"learning","homework_assignment":"learning","homework_submission":"learning","lesson_evidence":"learning","completion_review":"learning","lesson_rating":"learning","attendance_checkin":"safety","attendance_checkout":"safety","safety_trip":"safety","emergency_sos":"safety","wallet_deposit":"finance","wallet_withdraw":"finance","escrow_held":"finance","tuition_refund":"finance","tutor_payout":"finance","finance_dispute":"finance","report_issue":"safety","user_appeal":"shared","application_rejected":"tutor","application_withdrawn":"tutor","post_hidden":"shared","tutor_subject_offering":"tutor","learner_class_post":"learner","distance_radius":"learner","course_renewal":"learning","tutor_absence":"safety","suspicious_class_post":"safety","dispute_evidence":"safety","empty_classes":"learning","empty_messages":"shared","empty_wallet":"finance","empty_timetable":"learning","identity_rejected":"safety","economics_business":"subjects","dance":"subjects","sports_martial_arts":"subjects","chess":"subjects","soft_skills":"subjects","subject_history":"subjects","empty_offerings":"tutor","learner_absence":"learner","homework_graded":"learning","offering_archived":"tutor","login_security":"auth","signup_account":"auth","otp_verification":"auth","forgot_password":"auth","account_locked":"auth","document_upload_error":"tutor","document_deletion_requested":"tutor","document_purging":"tutor","schedule_conflict":"learning","badge_friendly":"achievements","badge_orderly":"achievements","badge_dedicated":"achievements","rank_elite":"achievements","rank_inspiring":"achievements","rank_tutor_of_the_year":"achievements"});
const installedList=existingGroups.flatMap(([group,text],i)=>rows(text).map(([id,label],j)=>{
 const filename=String(i+1).padStart(2,'0')+'_'+String(j+1).padStart(2,'0')+'_'+id+'.png';
 return Object.freeze({...metadata(id,label,group),priority:'existing',assetStatus:'ready',
 staticSrc:ICON_ASSET_BASE+'/'+ICON_ASSET_FOLDER_BY_ID[id]+'/'+filename,sourceFile:filename});
}));
const plannedList=plannedGroups.flatMap(([priority,group,text])=>rows(text).map(([id,label])=>
 Object.freeze({...metadata(id,label,group),priority,assetStatus:'ready',staticSrc:ICON_ASSET_BASE+'/'+ICON_ASSET_FOLDER_BY_ID[id]+'/'+id+'.png',sourceFile:id+'.png'})
));
const supplementalList=supplementalGroups.flatMap(([group,text])=>rows(text).map(([id,label])=>Object.freeze({...metadata(id,label,group),priority:'addon20',assetStatus:'ready',staticSrc:ICON_ASSET_BASE+'/'+ICON_ASSET_FOLDER_BY_ID[id]+'/'+id+'.png',sourceFile:id+'.png'})));
export const ICON_CATALOG=Object.freeze([...installedList,...plannedList,...supplementalList]);
export const ICON_REGISTRY=Object.freeze(Object.fromEntries(ICON_CATALOG.map(icon=>[icon.id,icon])));
if(Object.keys(ICON_REGISTRY).length!==ICON_CATALOG.length)throw Error('Duplicate icon ID in registry');
export function getTNMIcon(id){return ICON_REGISTRY[id]??null;}
export function listTNMIcons({role,category,priority,assetStatus}={}){
 return ICON_CATALOG.filter(icon=>
  (!role||icon.roles.includes(role))&&(!category||icon.category===category)&&
  (!priority||icon.priority===priority)&&(!assetStatus||icon.assetStatus===assetStatus));
}
export const ICON_COUNTS=Object.freeze({
 total:ICON_CATALOG.length,ready:ICON_CATALOG.filter(x=>x.assetStatus==="ready").length,pendingImport:0,planned:0,original60:installedList.length,added50:plannedList.length,added20:supplementalList.length,
 missingP0:0, installedP0:plannedList.filter(icon=>icon.priority==='P0').length,
 missingP1:0, installedP1:plannedList.filter(icon=>icon.priority==='P1').length,
 missingSubjects:0, installedSubjects:plannedList.filter(icon=>icon.priority==='P2').length
});
