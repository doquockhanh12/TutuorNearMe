# TỔNG TẬP ĐẶC TẢ NGHIỆP VỤ & KẾ HOẠCH THIẾT KẾ GIAO DIỆN PRODUCTION TOÀN DIỆN – DỰ ÁN TUTORNEARME
**MASTER COMPREHENSIVE PRODUCT REQUIREMENTS & COMMERCIAL UI ARCHITECTURE SPECIFICATION**  
*Phiên bản: Master Omnichannel v6.0 (Bản Bách khoa Toàn thư Hợp nhất Toàn diện)*  
*Tác giả: Chuyên viên Phân tích Nghiệp vụ Cấp cao (Lead Business Analyst) – Dự án TutorNearMe*  
*Ngày lập: 06/10/2026 | Trạng thái: Hồ sơ Nghiệp vụ Chính thức (Planning Mode - Không sửa code)*

---

## MỤC LỤC TỔNG HỢP

1. [CHƯƠNG I: BỐI CẢNH, TẦM NHÌN & TIÊU CHUẨN THẨM MỸ QUỐC TẾ](#chương-i-bối-cảnh-tầm-nhìn--tiêu-chuẩn-thẩm-mỹ-quốc-tế)
2. [CHƯƠNG II: MA TRẬN LUỒNG CÔNG VIỆC CHỒNG CHÉO TOÀN HỆ THỐNG (CROSS-ROLE WORKFLOWS)](#chương-ii-ma-trận-luồng-công-việc-chồng-chéo-toàn-hệ-thống)
3. [CHƯƠNG III: ĐẶC TẢ CHI TIẾT PHÂN HỆ HỌC VIÊN / PHỤ HUYNH (LEARNER & PARENT)](#chương-iii-đặc-tả-chi-tiết-phân-hệ-học-viên--phụ-huynh)
4. [CHƯƠNG IV: ĐẶC TẢ CHI TIẾT PHÂN HỆ GIA SƯ SINH VIÊN (TUTOR WORKSPACE)](#chương-iv-đặc-tả-chi-tiết-phân-hệ-gia-sư-sinh-viên)
5. [CHƯƠNG V: ĐẶC TẢ CHI TIẾT PHÂN HỆ TRUNG TÂM QUẢN TRỊ ADMIN (ADMIN CONSOLE)](#chương-v-đặc-tả-chi-tiết-phân-hệ-trung-tâm-quản-trị-admin)
6. [CHƯƠNG VI: TRUNG TÂM GIAO TIẾP, ĐÀM PHÁN GIÁ & AN TOÀN HAI CHIỀU](#chương-vi-trung-tâm-giao-tiếp-đàm-phán-giá--an-toàn-hai-chiều)
7. [CHƯƠNG VII: DÒNG TIỀN KÝ QUỸ (ESCROW), VÍ ĐIỆN TỬ & QUY TẮC PHẠT HỦY](#chương-vii-dòng-tiền-ký-quỹ-escrow-ví-điện-tử--quy-tắc-phạt-hủy)
8. [CHƯƠNG VIII: TỔNG DANH MỤC MÀN HÌNH HOÀN CHỈNH (EXPANDED SCREEN INVENTORY)](#chương-viii-tổng-danh-mục-màn-hình-hoàn-chỉnh)
9. [CHƯƠNG IX: LỘ TRÌNH THỰC THI PHÂN KỲ & TIÊU CHÍ NGHIỆM THU](#chương-ix-lộ-trình-thực-thi-phân-kỳ--tiêu-chí-nghiệm-thu)

---

## CHƯƠNG I: BỐI CẢNH, TẦM NHÌN & TIÊU CHUẨN THẨM MỸ QUỐC TẾ

### 1.1. Bản chất Dự án & Tầm nhìn Thương mại
- **Tên dự án**: TutorNearMe – Sàn giao dịch Gia sư Công nghệ Kết nối Người học/Phụ huynh với Gia sư Sinh viên.
- **Mục tiêu giai đoạn hiện tại**: **Hoàn thiện Giao diện đạt chuẩn Commercial Production (Giao diện Thương mại Thực tế)**. Tách bạch hoàn toàn phần Giao diện (UI/UX) với phần Backend/Database để sau. Toàn bộ logic tương tác, chuyển đổi trạng thái, dòng tiền ví, tin nhắn, ký quỹ đều được mô phỏng logic bền vững trong `localStorage` (`tnm.demo.domain.v1`).
- **Triết lý Cốt lõi**: Xây dựng **Hệ sinh thái Niềm tin & An toàn Hai chiều (Two-Way Trust & Safety)**. Bảo vệ học viên 100% tiền bạc và chất lượng buổi học, đồng thời bảo vệ gia sư sinh viên trọn vẹn về tài chính và an toàn thân thể.

### 1.2. Quy chuẩn Thiết kế Thị giác Đỉnh cao (Visual Design System)
Loại bỏ hoàn toàn cảm giác "dashboard thô sơ" hoặc màu xanh rêu cũ `#2E5B46` (đã deprecated theo AGENTS.md), áp dụng bộ tiêu chuẩn thiết kế quốc tế:

#### A. Bảng màu Nhận diện Phân lớp (Color Hierarchy & Tokens)
- **Màu Chủ đạo (Brand Primary)**: `Deep Royal Blue (#2563EB / #1D4ED8)` – Đại diện cho tri thức, uy tín học thuật và sự chuyên nghiệp.
- **Màu Nền & Bề mặt (Surfaces)**:
  - *Nền tổng thể*: `Soft Cream White (#F8FAFC)` – Dịu mắt, tinh tế.
  - *Nền thẻ Card*: Thuần trắng `#FFFFFF` kết hợp viền Hairline `1px solid rgba(226, 232, 240, 0.8)`.
- **Màu Ngữ nghĩa Chức năng (Semantic Palette)**:
  - *Bảo hiểm & Thành công (Emerald Green)*: `#10B981` (Tích xanh thẻ sinh viên, Nạp tiền thành công, Buổi học hoàn tất).
  - *Ký quỹ & Cảnh báo (Warm Amber)*: `#F59E0B` (Tiền đang tạm giữ Escrow, Lớp chờ cọc, Đang đổi lịch).
  - *Báo động & Phạt (Vibrant Coral Red)*: `#EF4444` (Nút SOS khẩn cấp, Phạt hủy sát giờ, Khóa tài khoản).
  - *Nhận diện Phụ (Accent Violet & Cyan)*: `#8B5CF6` (Khóa học VIP / Top-Rated), `#06B6D4` (Học Online).

#### B. Nghệ thuật Typography Chuẩn Mực
- **Tiêu đề (Headings)**: Sử dụng phông **Nunito** (tròn trịa, ấm áp, truyền cảm hứng giáo dục).
  - *Display / Hero*: 32px – 36px (Weight 800, line-height 1.25).
  - *Section H1*: 26px – 28px (Weight 800, line-height 1.3).
  - *Card Title H2*: 20px – 22px (Weight 700, line-height 1.35).
  - *Subtitle H3*: 17px – 18px (Weight 700, line-height 1.4).
- **Giao diện & Nội dung (Body / UI)**: Sử dụng phông **Nunito Sans** (rõ nét, chuẩn tỷ lệ hình học, tối ưu đọc tiếng Việt có dấu).
  - *Body Regular*: 15px – 16px (Weight 400/500, line-height 1.55).
  - *Caption / Meta*: 13px – 14px (Weight 500, màu xám `#64748B`).
  - *Badges & Tags*: 11px – 12px (Weight 700, uppercase, letter-spacing 0.5px).

#### C. Đổ bóng Đa tầng (Ambient Elevation) & Bo góc
- Bo góc thẻ Card: `16px`. Bo góc nút bấm & input: `10px`. Bo góc Pills/Badges: `9999px`.
- Đổ bóng nhẹ phân tầng:
  - *Level 1 (Card tĩnh)*: `box-shadow: 0 1px 3px rgba(0,0,0,0.04), 0 4px 12px rgba(0,0,0,0.03)`.
  - *Level 2 (Hover Card / Nút nổi)*: `box-shadow: 0 8px 24px -4px rgba(37, 99, 235, 0.12), 0 2px 6px rgba(0,0,0,0.04)`.
  - *Level 3 (Modal / Popup Chat)*: `box-shadow: 0 20px 40px -8px rgba(15, 23, 42, 0.18)`.

#### D. Vi tương tác Sống động (Micro-interactions)
- Nút bấm nhấc nhẹ khi hover: `transform: translateY(-2px)` trong `180ms ease`.
- Skeleton Loading quét ánh bạc `Shimmer 1.6s` vô tận khi tải trang.
- Tích xanh phát sáng viền nhẹ khi rê chuột kèm tooltip giải thích.
- Mã VietQR có vòng tiến độ đếm ngược chuyển màu trực quan (Xanh $\rightarrow$ Vàng $\rightarrow$ Đỏ).

---

## CHƯƠNG II: MA TRẬN LUỒNG CÔNG VIỆC CHỒNG CHÉO TOÀN HỆ THỐNG

Sơ đồ thể hiện chu trình khép kín giữa Học viên $\leftrightarrow$ Gia sư $\leftrightarrow$ Quản trị viên:

```mermaid
flowchart TD
    subgraph Learner_Parent ["1. PHÂN HỆ HỌC VIÊN / PHỤ HUYNH"]
        L_Post["Đăng tin tìm gia sư (Ngân sách linh hoạt)"]
        L_ManagePost["Quản lý tin đăng & Bảng so sánh gia sư"]
        L_Search["Tìm gia sư: Danh sách & Bản đồ Split View"]
        L_Chat["Chat thương lượng & Nhận thẻ đề xuất giá"]
        L_Escrow["Nạp tiền VietQR & Đặt cọc ký quỹ Escrow"]
        L_Schedule["Thời khóa biểu tuần: Vào Google Meet"]
        L_Progress["Xem Sổ điểm danh & Báo cáo tiến độ học"]
        L_ReschedCancel["Đổi lịch hoặc Hủy lịch (Quy tắc 24h/2h)"]
        L_Review["Chấm sao 2 chiều & Tái ký gia hạn lớp"]
        L_Claim["Yêu cầu hoàn tiền 100% nếu gia sư vi phạm"]
    end

    subgraph Platform_Core ["2. TRUNG TÂM NỀN TẢNG (CANONICAL ENGINE)"]
        CatalogEngine["Danh mục Môn học (A07) & Khu vực (A11)"]
        ClassBoard["Bảng tin Lớp học Mới & Kiểm duyệt Tin đăng"]
        BiddingEngine["Đấu thầu nhận lớp & Quản lý đề xuất"]
        ChatEngine["Khung Chat nổi + Trang Messages + Thẻ chốt giá"]
        EscrowEngine["Két Ký quỹ Bảo vệ Tiền cọc & Sổ cái Ledger"]
        SafetyEngine["Lá chắn An toàn: Check-in, SOS, Chống đa cấp"]
        CancelRules["Biểu phí phạt hủy sát giờ & Hoàn tiền tự động"]
        NotifEngine["Chuông Thông báo Đa kênh & Toast Feedback"]
    end

    subgraph Tutor_Workspace ["3. PHÂN HỆ GIA SƯ SINH VIÊN"]
        T_Onboard["Đăng ký, Upload thẻ SV & Nhận Tích xanh"]
        T_Board["Khám phá Bảng tin lớp & Nộp đơn ứng tuyển"]
        T_MyBids["Quản lý Đơn ứng tuyển của tôi (Chờ/Chọn/Trượt)"]
        T_Chat["Chat tư vấn & Bắn Thẻ Đề xuất Học phí"]
        T_Schedule["Thời khóa biểu: Check-in an toàn & Nút SOS"]
        T_Lesson["Dạy học (Google Meet) & Upload bài tập"]
        T_Complete["Ghi nhận xét buổi học & Đánh dấu hoàn tất"]
        T_Wallet["Nhận giải ngân vào Ví, Phạt cọc & Rút tiền STK"]
        T_Review["Đánh giá ngược lại học sinh & phụ huynh"]
        T_Appeal["Kháng cáo: Bị bùng lịch / Đánh giá bôi nhọ"]
    end

    subgraph Admin_Console ["4. TRUNG TÂM QUẢN TRỊ ADMIN"]
        A_Dash["Dashboard live: Dòng tiền, Lớp mở, Báo động SOS"]
        A_ApproveClass["Kiểm duyệt Tin đăng lớp học (Duyệt/Ẩn tin spam)"]
        A_VerifyTutor["Duyệt Thẻ sinh viên & Cấp Tích xanh uy tín"]
        A_Finance["Quản lý Két Ký quỹ Escrow & Duyệt Lệnh rút tiền"]
        A_Appeals["Bàn đối soát Kháng cáo 3 kịch bản song song"]
        A_Catalogs["Quản lý Môn học & Khu vực (Đồng bộ tức thì)"]
        A_Settings["Cài đặt: Phí sàn 10%, Ngưỡng cảnh cáo >3 gậy"]
        A_Logs["Nhật ký Audit Log hệ thống"]
    end

    CatalogEngine -->|Đồng bộ danh mục| L_Search
    CatalogEngine -->|Đồng bộ danh mục| T_Onboard
    L_Post -->|Gửi duyệt tin| A_ApproveClass
    A_ApproveClass -->|Duyệt hiển thị| ClassBoard
    ClassBoard -->|Gia sư duyệt tin| T_Board
    T_Board -->|Nộp đơn ứng tuyển| BiddingEngine
    BiddingEngine -->|Danh sách ứng viên| L_ManagePost
    L_ManagePost <-->|Mở hội thoại đàm phán| ChatEngine
    T_Chat -->|Gửi Thẻ chốt giá| ChatEngine
    ChatEngine -->|Đồng ý & Đặt cọc| EscrowEngine

    EscrowEngine -->|Tạm giữ tiền cọc an toàn| L_Schedule
    T_Schedule -->|Kích hoạt Check-in & SOS| SafetyEngine
    SafetyEngine -->|Cảnh báo khẩn cấp| A_Dash

    T_Lesson -->|Hoàn thành buổi học| T_Complete
    T_Complete -->|Hệ thống giải ngân tiền| EscrowEngine
    EscrowEngine -->|Cộng số dư ví gia sư (Trừ 10% phí)| T_Wallet
    T_Wallet -->|Tạo lệnh rút tiền ngân hàng| A_Finance
    A_Finance -->|Duyệt chuyển tiền về STK| T_Wallet

    L_ReschedCancel <-->|Tự động tính phạt| CancelRules
    CancelRules -->|Phạt 50%-100% bồi thường| T_Wallet

    L_Claim -->|Gửi khiếu nại hoàn tiền 100%| A_Appeals
    T_Appeal -->|Gửi khiếu nại bùng lịch/review| A_Appeals
    A_Appeals -->|Phán quyết hoàn cọc / Giải ngân| EscrowEngine
```

---

## CHƯƠNG III: ĐẶC TẢ CHI TIẾT PHÂN HỆ HỌC VIÊN / PHỤ HUYNH

### 3.1. Tìm kiếm & Khám phá Gia sư Hai Chế độ (`/learner/search`)
- **Hai chế độ xem linh hoạt**:
  1. *Chế độ Danh sách (List View)*: Thẻ gia sư danh thiếp hiện đại, hiển thị avatar, trường đại học, bằng cấp, học phí, đánh giá sao, và huy hiệu Tích xanh.
  2. *Chế độ Bản đồ Trực quan (Split Map View)*:
     - Nửa trái (50%): Danh sách thẻ gia sư có phân trang.
     - Nửa phải (50%): Bản đồ tương tác hiển thị các ghim vị trí nổi (`220k`, `250k`).
     - Tương tác: Rê chuột vào thẻ gia sư $\rightarrow$ Ghim trên bản đồ nảy lên và đổi màu; Bấm vào ghim $\rightarrow$ Danh sách cuộn đến đúng người.
     - Bộ lọc bán kính: `3km`, `5km`, `10km` quanh địa chỉ học viên.
- **Bộ lọc đa tiêu chí bên trái**: Lọc nhiều môn (OR trong nhóm, AND giữa nhóm), cấp độ học, khu vực, khung thời gian rảnh, khoảng học phí.

### 3.2. Đăng tin Tìm Gia sư Mới (`/learner/post-class`)
- **Form Đa bước với Thanh tiến độ (Step-by-step Form)**:
  - *Bước 1: Môn học & Khối lớp*: Chọn môn từ danh mục, chọn cấp độ (Mầm non đến Đại học).
  - *Bước 2: Địa điểm & Lịch học*: Hình thức (Online hoặc Tại nhà kèm quận/huyện, địa chỉ cụ thể); Chọn các buổi rảnh trong tuần.
  - *Bước 3: Ngân sách & Mục tiêu*:
    - **Bộ điều khiển Ngân sách 4 Chế độ**:
      1. `Giá cố định`: Nhập số tiền cụ thể (ví dụ: `250.000 đ / buổi`).
      2. `Khoảng giá dao động`: Thanh trượt Min - Max (ví dụ: `200.000đ - 300.000đ / buổi`).
      3. `Mức giá tối đa`: Nhập ngân sách trần tối đa.
      4. `Thương lượng với gia sư`: Checkbox cho phép thỏa thuận theo năng lực.
    - *Mục tiêu học tập*: Nhập tình trạng học lực hiện tại và mục tiêu cụ thể.
    - *Tùy chọn Học thử*: Checkbox *"Yêu cầu 1 buổi học thử (30-45 phút) trước khi cọc cả khóa"*.

### 3.3. Quản lý Tin đăng & Công cụ So sánh Ứng viên (`/learner/my-classes`)
- Quản lý các bài đăng tìm gia sư phân loại theo tab: `Đang tìm gia sư (Mở)`, `Đã chốt gia sư`, `Đã đóng/Hết hạn`.
- **Bảng So sánh Ứng viên Gia sư (Tutor Comparison Tool)**:
  - Khi một bài đăng nhận được từ 2 đơn ứng tuyển trở lên, phụ huynh bấm nút **`"So sánh các ứng viên"`**:
  - Mở bảng so sánh song song dạng cột:
    - Học phí đề xuất (`220.000đ` vs `250.000đ`).
    - Trường ĐH & Chuyên ngành đào tạo.
    - Huy hiệu: Tích xanh thẻ SV, Danh hiệu Top-Rated Tutor.
    - Đánh giá sao & Tỷ lệ đúng giờ (`99%`).
    - Khoảng cách di chuyển đến nhà học viên.
    - Nút chọn nhanh: `"Nhắn tin phỏng vấn"` hoặc `"Chấp nhận gia sư này"`.

### 3.4. Thời khóa biểu & Chi tiết Buổi học (`/learner/schedule`)
- **Hai chế độ hiển thị**: Chế độ Lịch tuần 7 ngày trực quan VÀ Chế độ Danh sách buổi học phân nhóm (*Sắp diễn ra*, *Đã hoàn thành*, *Đã hủy*).
- **Modal Chi tiết Buổi học Tích hợp**:
  - Thông tin lớp: Gia sư, môn học, ngày giờ, học phí.
  - **Nút "Vào phòng học Online"**: Biểu tượng Video camera màu xanh, click mở tab Google Meet / Zoom demo.
  - **Tài liệu buổi học**: Xem bài giảng và tải bài tập về nhà do gia sư đính kèm.
  - **Sổ Nhật ký Tiến độ & Chuyên cần**: Xem nhận xét của gia sư sau buổi học.
  - **Nút "Yêu cầu Hoàn tiền 100% vì Sự cố" (One-Click Refund)**: Dropdown chọn lý do (Gia sư vắng mặt, Gia sư trễ $\ge$ 15 phút, Buổi đầu không hài lòng) $\rightarrow$ Kích hoạt quy trình hoàn cọc tức thì từ Escrow.
  - **Nút "Hủy / Đổi lịch"**: Tự động tính toán số tiền hoàn cọc theo mốc thời gian (hủy trước 24h hoàn 100%, hủy 2h-24h hoàn 50%, hủy dưới 2h không hoàn).

### 3.5. Ví điện tử Học viên & Thanh toán VietQR (`/learner/wallet`)
- **Thẻ Số dư Ví**: Hiển thị *Số dư khả dụng* và *Tiền đang tạm giữ Ký quỹ (Escrow)* kèm biểu tượng ổ khóa bảo vệ.
- **Nạp tiền VietQR Napas 247**: Modal hiển thị mã QR động, hướng dẫn chuyển khoản, đồng hồ đếm ngược `04:59` và tự động phát hiện nạp tiền thành công sau 3 giây.
- **Sổ sao kê giao dịch**: Bảng lịch sử nạp tiền, đặt cọc ký quỹ, hoàn tiền cọc với mã giao dịch và trạng thái rõ ràng.

### 3.6. Đánh giá Hai chiều & Gia hạn Khóa học
- Đánh giá gia sư sau khi hoàn thành buổi học (1–5 sao, nhận xét).
- Nút **`"Gia hạn khóa học với Gia sư [Tên]"` (Re-booking)**: Chọn thêm 4/8/12 buổi với học phí đã thỏa thuận để đặt cọc tiếp mà không phải đăng lại bài từ đầu.

---

## CHƯƠNG IV: ĐẶC TẢ CHI TIẾT PHÂN HỆ GIA SƯ SINH VIÊN

### 4.1. Đăng ký & Onboarding Checklist (`/tutor/dashboard`)
- **Checklist Tiến độ Hoàn thiện Hồ sơ (Banner động)**:
  - Hiển thị thanh tiến độ: `Hoàn thiện hồ sơ giảng dạy (4/6 bước - 67%)`.
  - Các bước: Cập nhật cấp độ dạy, Đặt học phí, Đăng ký lịch rảnh, Tải ảnh thẻ sinh viên 2 mặt để nhận Tích xanh.
  - Cho phép gia sư tự do thiết lập mà không bị ép kẹt trong wizard bắt buộc.

### 4.2. Bảng tin Khám phá Lớp học & Nộp đơn Ứng tuyển (`/tutor/find-students`)
- **Bảng tin Lớp học Mới**: Hiển thị các bài đăng tìm gia sư từ học viên với tag hình thức (Online/Tại nhà), môn học, lịch học, khoảng học phí mong muốn.
- **Modal Ứng tuyển & Báo giá**:
  - Nhập mức học phí đề xuất (`VNĐ / buổi`).
  - Hệ thống tự động tính toán dòng tiền minh bạch:
    - *Học phí đề xuất*: `250.000 đ / buổi`
    - *Phí nền tảng (10%)*: `-25.000 đ`
    - *Thực nhận về ví*: `225.000 đ / buổi`
  - Nhập lời nhắn giới thiệu phương pháp dạy và gửi đến phụ huynh.
- **Tab "Đơn ứng tuyển của tôi" (My Proposals Manager)**: Theo dõi trạng thái các đơn đã nộp (*Đang chờ phản hồi*, *Được chọn & Chờ cọc*, *Đã ghép lớp thành công*, *Chưa phù hợp*), kèm nút rút lại đơn.

### 4.3. Thời khóa biểu Hợp nhất & Lá chắn An toàn (`/tutor/timetable`)
- **Timeline 7 ngày từ 06:00 đến 24:00**: Kết hợp cả Lịch rảnh (availability) và Lịch dạy (lessons).
- **Lá chắn An toàn Gia sư khi Dạy tại Nhà (Tutor Safety Shield)**:
  - *Nút "Bắt đầu di chuyển"* $\rightarrow$ *Nút "Check-in đã đến nơi an toàn"* $\rightarrow$ *Nút "Check-out ra về an toàn"*.
  - **Nút Báo động Khẩn cấp SOS**: Nút tròn màu đỏ nổi bật (bấm giữ 3 giây) $\rightarrow$ Kích hoạt hotline 113/Tổng đài khẩn cấp, đồng thời tự động gửi tin nhắn SMS tọa độ GPS và thông tin nhà phụ huynh tới Người thân khẩn cấp.
  - **Nút "Chia sẻ buổi dạy hôm nay cho người thân"**: Gửi link bảo mật cho bố mẹ/bạn bè theo dõi thời gian và vị trí dạy.
- **Thực hiện buổi dạy**: Nút vào lớp Google Meet, khu vực upload bài tập về nhà, ô ghi nhận xét buổi học và nút bấm Hoàn tất buổi học (Complete Lesson).

### 4.4. Ví Gia sư & Nhận Tiền Đền bù Hủy sát giờ (`/tutor/wallet` / `/tutor/income`)
- **Tự động nhận tiền đền bù**: Khi học viên hủy lịch trong vòng 2h-24h, ví gia sư tự động được cộng **50% học phí buổi học**; nếu học viên hủy dưới 2h hoặc vắng mặt (No-show), gia sư nhận đủ **100% học phí**.
- **Giải ngân tự động**: Khi buổi học hoàn tất thành công, tiền ký quỹ Escrow được trừ 10% phí sàn và chuyển ngay vào Số dư khả dụng của gia sư.
- **Lập lệnh Rút tiền về Ngân hàng**: Nhập tên ngân hàng, số tài khoản, số tiền cần rút $\rightarrow$ Tạo lệnh rút tiền gửi Admin phê duyệt.

### 4.5. Đánh giá Ngược lại Học viên & Hệ thống Thăng hạng (Tutor Tiers)
- Sau buổi học, gia sư chấm sao đánh giá thái độ học tập của học sinh và sự tôn trọng của phụ huynh.
- **Hệ thống 3 Cấp bậc Danh hiệu**:
  - 🥉 *Gia sư Mới (Active)*: Phí sàn 10%.
  - 🥈 *Gia sư Tiêu biểu (Pro Tutor)*: $\ge 10$ buổi, $\ge 4.8\star$, đúng giờ $\ge 95\%$. Gắn huy hiệu Bạc.
  - 🥇 *Gia sư Xuất sắc (Top-Rated Tutor)*: $\ge 30$ buổi, $\ge 4.9\star$, đúng giờ $99\%$. Giảm phí sàn xuống **7%**, gắn huy hiệu Vàng nổi bật nhất sàn.

---

## CHƯƠNG V: ĐẶC TẢ CHI TIẾT PHÂN HỆ TRUNG TÂM QUẢN TRỊ ADMIN

### 5.1. Dashboard Vận hành Thời gian thực (`/admin/dashboard`)
- Thống kê Live: Tổng tiền ký quỹ đang tạm giữ trong Escrow, Doanh thu phí sàn tích lũy, Số lớp học đang tìm gia sư, Số gia sư chờ duyệt thẻ sinh viên, Số sự cố/kháng cáo đang mở, và **Cảnh báo Báo động SOS khẩn cấp (nếu có)**.

### 5.2. Quản lý Tài khoản & Kiểm duyệt Thẻ Sinh viên (`/admin/tutors`, `/admin/users`)
- Xem chi tiết hồ sơ gia sư và ảnh chụp 2 mặt Thẻ sinh viên / Bằng cấp.
- Nút **`"Xác nhận hợp lệ & Cấp Tích xanh"`** hoặc từ chối kèm lý do.
- Khóa / Mở khóa tài khoản người dùng kèm nhập văn bản lý do.

### 5.3. Kiểm duyệt Tin đăng Lớp học (`/admin/classes`)
- Danh sách các bài đăng tìm gia sư của học viên: Lọc theo *Chờ duyệt*, *Đang hiển thị*, *Vi phạm*.
- Thẩm định mức giá và nội dung để ngăn chặn tin rác, tin mờ ám, hoặc bẫy lừa đảo đa cấp.
- Nút Duyệt hiển thị hoặc Từ chối tin đăng.

### 5.4. Quản trị Dòng tiền Ký quỹ & Duyệt Rút tiền (`/admin/finance`)
- Giám sát toàn bộ két ký quỹ Escrow trên toàn hệ thống.
- **Bảng Duyệt Lệnh Rút tiền của Gia sư**: Xem thông tin ngân hàng, số tài khoản, số tiền rút $\rightarrow$ Nút `"Duyệt chuyển khoản"` hoặc `"Từ chối & Hoàn tiền về ví"`.
- Sổ cái tra cứu toàn bộ dòng tiền nạp, cọc, giải ngân, hoàn tiền.

### 5.5. Bàn Đối soát Kháng cáo Song song (`/admin/appeals`)
- Slide-over Drawer thiết kế theo mô hình **So sánh 2 Cột Đối soát (Side-by-side Comparison)**:
  - Cột trái: Lời giải trình & Bằng chứng ảnh/PDF của Học viên.
  - Cột phải: Lời giải trình & Bằng chứng của Gia sư.
  - Phía dưới: Tóm tắt tiền cọc đang giữ trong két Escrow.
- Phán quyết dứt khoát:
  - *Kịch bản 1 (Khóa nick)*: Mở lại tài khoản (Unsuspend) & giảm gậy cảnh cáo HOẶC Duy trì khóa.
  - *Kịch bản 2 (Tranh chấp tiền cọc)*: Hoàn tiền 100% cho Học viên HOẶC Giải ngân 100% cho Gia sư HOẶC Chia hòa giải 50/50.
  - *Kịch bản 3 (Review bôi nhọ)*: Chấp thuận Ẩn đánh giá khỏi hồ sơ công khai HOẶC Bác bỏ.

### 5.6. Quản lý Danh mục Môn học (A07) & Khu vực (A11)
- Routes: `/admin/subjects` và `/admin/locations`.
- Bảng dữ liệu sticky header, đếm bản ghi, tab lọc trạng thái (Active / Inactive), drawer thêm/sửa.
- **Đồng bộ hóa tức thì**: Thêm môn/khu vực mới lập tức phản ánh sang bộ lọc tìm kiếm và hồ sơ gia sư; Tạm ẩn môn sẽ không cho chọn mới nhưng giữ nguyên dữ liệu lớp cũ.

### 5.7. Cài đặt Hệ thống (A13) & Nhật ký Hoạt động (A14)
- `/admin/settings`: Cấu hình tỷ lệ phí sàn (mặc định 10%), thời lượng buổi học (45/90p), giờ hoạt động tối đa (22:00), ngưỡng tự động khóa tài khoản (>3 lần cảnh cáo).
- `/admin/logs`: Bảng Audit log ghi nhận toàn bộ lịch sử thao tác của Admin.

---

## CHƯƠNG VI: TRUNG TÂM GIAO TIẾP, ĐÀM PHÁN GIÁ & AN TOÀN HAI CHIỀU

### 6.1. Khung Chat Hội thoại Tương tác Cao (Direct Messaging & In-Chat Commerce)
- **Hai hình thức hiển thị đồng bộ**:
  1. *Widget Chat nổi (Floating Docked Chat)*: Luôn nằm ở góc phải màn hình, có thể thu gọn/mở rộng tiện lợi khi đang lướt web.
  2. *Trang Tin nhắn toàn màn hình (`/messages`)*: Bố cục 2 cột chuyên nghiệp (Danh sách hội thoại bên trái, Cửa sổ chat bên phải).
- **Thẻ Đề xuất Học phí / Chốt lớp Trực tiếp (Custom Offer Card)**:
  - Gia sư bấm nút *"Gửi đề xuất học phí"* $\rightarrow$ Khối thẻ nổi bật xuất hiện ngay trong dòng tin nhắn:
    - *Môn học, số buổi/tuần, mức học phí, khung giờ thỏa thuận*.
    - Nút hành động trực tiếp: Học viên bấm **`"Đồng ý & Đặt cọc ngay"`** $\rightarrow$ Mở popup thanh toán ký quỹ chốt lớp tức thì.
- **Hộp Cảnh báo An toàn & Miễn trừ Trách nhiệm Ngoài Sàn**:
  - Banner vàng nổi bật trên đầu cuộc trò chuyện:  
    *"⚠️ **CẢNH BÁO:** Mọi thỏa thuận chuyển khoản ngoài sàn sẽ **MẤT TOÀN BỘ BẢO HIỂM HOÀN TIỀN 100%**. TutorNearMe miễn trừ mọi trách nhiệm khi gia sư bùng tiền, đi trễ hoặc dạy kém ngoài hệ thống."*

### 6.2. Cơ chế Phòng chống Bẫy Lừa đảo & Đa cấp (Anti-Scam Protection)
- Cam kết cấm thu phí nhận lớp: Biểu ngữ đanh thép trên Bảng tin khẳng định gia sư không bao giờ phải đóng tiền cọc nhận lớp.
- Bộ lọc gắn cờ tin đăng có mức giá hoặc nội dung bất thường.
- Nút *"Báo cáo địa điểm đáng ngờ / Nghi vấn đa cấp"* để Admin khóa ngay tài khoản lừa đảo.

---

## CHƯƠNG VII: DÒNG TIỀN KÝ QUỸ (ESCROW), VÍ ĐIỆN TỬ & QUY TẮC PHẠT HỦY

### 7.1. Chu trình Ký quỹ Bảo vệ Tiền cọc (Escrow Lifecycle)
1. **Đặt cọc (Hold)**: Học viên thanh toán tiền học $\rightarrow$ Tiền chuyển vào két Escrow (trạng thái `in_escrow`).
2. **Bảo vệ trong giờ học**: Tiền nằm an toàn ở trung gian trong suốt thời gian diễn ra buổi học.
3. **Giải ngân (Disburse)**: Buổi học Hoàn tất thành công $\rightarrow$ Khấu trừ 10% phí sàn $\rightarrow$ Giải ngân 90% vào số dư khả dụng của Gia sư.
4. **Hoàn trả (Refund)**: Nếu gia sư vi phạm hoặc hủy hợp lệ $\rightarrow$ Giải phóng tiền cọc về ví học viên.

### 7.2. Biểu phí Phạt Hủy Lớp Tự động (Cancellation Matrix)
- **Hủy trước 24 tiếng**: Miễn phí $\rightarrow$ Hoàn 100% tiền cọc cho học viên; mở lại slot rảnh cho gia sư.
- **Hủy từ 2h đến 24 tiếng**:
  - Nếu Học viên hủy: Phạt 50% tiền cọc chuyển vào ví Gia sư đền bù; hoàn 50% cho học viên.
  - Nếu Gia sư hủy: Hoàn 100% tiền cọc cho học viên + Gia sư bị phạt ghi nhận 1 lần cảnh cáo.
- **Hủy dưới 2 tiếng hoặc Vắng mặt không lý do (No-show)**:
  - Nếu Học viên vắng mặt: Phạt 100% tiền cọc giải ngân toàn bộ cho Gia sư.
  - Nếu Gia sư vắng mặt: Hoàn 100% tiền cọc cho học viên + Tài khoản Gia sư bị tạm khóa đối soát.

---

## CHƯƠNG VIII: TỔNG DANH MỤC MÀN HÌNH HOÀN CHỈNH (THE MASTER SCREEN INVENTORY V6.0)

| Mã MH | Tên Màn hình / Tính năng | Vai trò | Route | Cấp độ Đạt chuẩn |
|:---|:---|:---|:---|:---|
| **L-SEARCH** | **Tìm gia sư: Danh sách + Bản đồ Trực quan (Split Map View)** | Learner | `/learner/search` | Chuẩn Production |
| **L-POST** | **Đăng tin tìm gia sư (Form đa bước, 4 chế độ ngân sách)** | Learner | `/learner/post-class` | Chuẩn Production |
| **L-CLASSES**| **Quản lý Bài đăng & Bảng So sánh Ứng viên gia sư** | Learner | `/learner/my-classes` | Chuẩn Production |
| **L-SCHED** | **Lịch học tuần, Nút Google Meet, Khiếu nại hoàn cọc 100%** | Learner | `/learner/schedule` | Chuẩn Production |
| **L-WALLET** | **Ví học viên, Quét VietQR đếm ngược & Sao kê dòng tiền** | Learner | `/learner/wallet` | Chuẩn Production |
| **T-BOARD** | **Bảng tin Khám phá lớp học, Bộ lọc bán kính & Anti-Scam** | Tutor | `/tutor/find-students` | Chuẩn Production |
| **T-BIDS** | **Quản lý Đơn ứng tuyển của tôi (My Proposals Manager)** | Tutor | Tab trong find-students | Chuẩn Production |
| **T-TIMETBL**| **Lịch dạy, Check-in an toàn, Nút SOS khẩn cấp, Share trip** | Tutor | `/tutor/timetable` | Chuẩn Production |
| **T-TIERS** | **Hồ sơ thăng hạng: Top-Rated Tutor, Tích xanh & Uy tín** | Tutor | `/tutor/profile` | Chuẩn Production |
| **T-WALLET** | **Ví gia sư, Nhận tiền bồi thường hủy sát giờ & Rút tiền STK**| Tutor | `/tutor/wallet` | Chuẩn Production |
| **CHAT** | **Widget Chat nổi + Trang `/messages` + Thẻ chốt giá trực tiếp**| Cả hai | Floating & `/messages` | Chuẩn Production |
| **APPEAL-3** | **Kháng cáo 3 kịch bản: Két Escrow / Khóa nick / Bôi nhọ review**| Cả hai | `/appeals` | Chuẩn Production |
| **HELP** | **Trung tâm Trợ giúp, FAQ chuyên đề & Hotline Khẩn cấp** | Cả ba | `/help` | Chuẩn Production |
| **A-DASH** | **Dashboard live: Giám sát Ký quỹ, Lớp mở, Báo động SOS** | Admin | `/admin/dashboard` | Chuẩn Production |
| **A-CLASSES**| **Kiểm duyệt Tin đăng lớp học (Ngăn chặn tin lừa đảo)** | Admin | `/admin/classes` | Chuẩn Production |
| **A-FINANCE**| **Quản lý Két Ký quỹ Escrow & Phê duyệt Lệnh rút tiền ngân hàng**| Admin | `/admin/finance` | Chuẩn Production |
| **A-TUTORS** | **Duyệt Thẻ sinh viên, Cấp tích xanh & Quản lý hồ sơ** | Admin | `/admin/tutors` | Chuẩn Production |
| **A-APPEALS**| **Bàn đối soát Kháng cáo song song (Side-by-side comparison)**| Admin | `/admin/appeals` | Chuẩn Production |
| **A-CATALOG**| **Quản lý Danh mục Môn học (A07) & Khu vực (A11)** | Admin | `/admin/subjects`, `/admin/locations`| Chuẩn Production |
| **A-SETTLOG**| **Cài đặt Hệ thống (A13) & Nhật ký Hoạt động (A14)** | Admin | `/admin/settings`, `/admin/logs` | Chuẩn Production |
| **SHARED** | **Chuông Thông báo Đa kênh & Toast Feedback tương tác cao** | Cả 3 | Header của cả 3 Shell | Chuẩn Production |

---

## CHƯƠNG IX: LỘ TRÌNH THỰC THI PHÂN KỲ & TIÊU CHÍ NGHIỆM THU

### 9.1. Lộ trình Triển khai Phân kỳ 5 Pha (Khi Phát Lệnh Code)
1. **Pha 1 – Mở rộng Nền tảng Dữ liệu Dùng chung (Canonical Foundation)**: Bổ sung các thực thể Ví điện tử, Két Escrow, Tin đăng, Ứng tuyển, Tin nhắn chat, Báo động SOS, và Đánh giá 2 chiều trong `demoDomain.js`. Bảo toàn 100% các bài test hiện có.
2. **Pha 2 – Khám phá & Thị trường Hai Chiều (Marketplace & Discovery)**: Xây dựng Tìm kiếm bản đồ Split View (`/learner/search`), Đăng tin tìm gia sư (`/learner/post-class`), Bảng tin lớp học (`/tutor/find-students`) và Bảng so sánh ứng viên.
3. **Pha 3 – Giao tiếp & Thương lượng Giá (Communication & Negotiation)**: Hoàn thiện Widget Chat nổi, Trang tin nhắn toàn màn hình (`/messages`), Thẻ chốt giá trực tiếp và Đánh giá 2 chiều.
4. **Pha 4 – Tài chính Ký quỹ & Lá chắn An toàn (Financial & Safety Shield)**: Triển khai Ví điện tử VietQR, Két Escrow, Check-in an toàn, Nút SOS khẩn cấp, Biểu phí phạt hủy sát giờ và Thời khóa biểu học viên.
5. **Pha 5 – Trung tâm Quản trị Admin, Help Center & UI Polish Toàn diện**: Hoàn thiện Admin Finance, Admin Classes, Bàn đối soát kháng cáo song song, Trung tâm trợ giúp `/help`, và hoàn thiện toàn bộ các vi tương tác/empty states.

### 9.2. Tiêu chí Nghiệm thu Chất lượng (Acceptance Criteria)
- **Tính trọn vẹn (End-to-End Zero Dead-Ends)**: Không có bất kỳ trang hay nút bấm nào rơi vào ngõ cụt; mọi hành động đều có phản hồi thị giác và đồng bộ chéo giữa 3 vai trò.
- **Tính chân thực (Commercial Realism)**: Trải nghiệm quét mã VietQR có đếm ngược, Thẻ chốt giá trong chat, Báo động SOS, Bảng so sánh ứng viên mang lại cảm giác của một sản phẩm thương mại thực thụ trị giá hàng triệu USD.
- **Bảo toàn Kỹ thuật**: Giữ vững kiến trúc React 19 + CSS Tokens, tương thích 100% trên Mobile (390px), Tablet (1024px) và Desktop (1440px), không bao giờ lỗi tràn khung hình.

---
*Tài liệu này là Bản Đặc tả Nghiệp vụ & Kế hoạch Thiết kế Giao diện Duy nhất, Toàn diện và Hợp nhất 100% toàn bộ các cuộc trao đổi từ trước đến nay. Toàn bộ mã nguồn dự án hiện tại vẫn được giữ nguyên vẹn tuyệt đối.*
