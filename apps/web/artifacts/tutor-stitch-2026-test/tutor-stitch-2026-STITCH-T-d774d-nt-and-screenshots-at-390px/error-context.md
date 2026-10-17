# Instructions

- Following Playwright test failed.
- Explain why, be concise, respect Playwright best practices.
- Provide a snippet of code with the fix, if possible.

# Test info

- Name: tutor-stitch-2026.spec.js >> STITCH Tutor route matrix, readable content and screenshots at 390px
- Location: tests\e2e\tutor-stitch-2026.spec.js:19:3

# Error details

```
Error: /tutor/dashboard reference font loaded

expect(received).toBeTruthy()

Received: false
```

# Page snapshot

```yaml
- generic [ref=f1e2]:
  - generic [ref=f1e3]:
    - banner [ref=f1e4]:
      - generic [ref=f1e5]:
        - link "TutorNearMe" [ref=f1e7] [cursor=pointer]:
          - /url: /tutor/dashboard
        - generic [ref=f1e14]:
          - button "Thông báo" [ref=f1e16] [cursor=pointer]:
            - generic [ref=f1e20]: "1"
          - link [ref=f1e21] [cursor=pointer]:
            - /url: /tutor/profile
            - img "Ảnh đại diện của Trần Gia Bảo" [ref=f1e23]:
              - generic [aria-hidden] [ref=f1e24]: GB
          - button "Mở menu" [ref=f1e25] [cursor=pointer]
    - main [ref=f1e27]:
      - navigation "Breadcrumb" [ref=f1e28]:
        - link "Trang chủ" [ref=f1e29] [cursor=pointer]:
          - /url: /
        - generic [ref=f1e35]: Bàn làm việc của bạn
      - generic [ref=f1e36]:
        - generic [ref=f1e37]:
          - generic [ref=f1e38]:
            - heading "Bàn làm việc của bạn" [level=1] [ref=f1e39]
            - heading "Xin chào, Trần Gia Bảo" [level=2] [ref=f1e40]
            - generic [ref=f1e41]: Không gian gia sư · Demo
          - paragraph [ref=f1e45]:
            - text: Chào mừng trở lại,
            - strong [ref=f1e46]: Trần Gia Bảo
            - text: . Dữ liệu và thao tác trong không gian này được lưu trên thiết bị để trải nghiệm giao diện.
        - generic [ref=f1e47]:
          - link "Cập nhật lịch rảnh" [ref=f1e48] [cursor=pointer]:
            - /url: /tutor/timetable
          - link "Quản lý hồ sơ" [ref=f1e51] [cursor=pointer]:
            - /url: /tutor/profile
      - generic [ref=f1e56]:
        - generic [ref=f1e57]:
          - generic [ref=f1e58]:
            - generic [ref=f1e59]: Tổng thu nhập tháng này
            - generic [ref=f1e64]: 660.000đ
            - generic [ref=f1e65]: 3 buổi hoàn tất trong dữ liệu demo
          - generic [ref=f1e70]:
            - generic [ref=f1e71]: Mục tiêu minh họa 20.000.000 đ
            - generic [ref=f1e72]: 3%
        - generic [ref=f1e75]:
          - generic [ref=f1e76]:
            - generic [ref=f1e77]: Buổi học đang phụ trách
            - generic [ref=f1e83]: 5 buổi đã lên lịch
            - paragraph [ref=f1e84]: Theo lịch đã lưu trong không gian demo
          - generic [ref=f1e85]: Một lịch rảnh chung cho các môn
        - generic [ref=f1e90]:
          - generic [ref=f1e91]:
            - generic [ref=f1e92]: Đánh giá trung bình
            - generic [ref=f1e97]: 4.9 / 5.0
          - paragraph [ref=f1e110]: Điểm đánh giá của hồ sơ minh họa
        - generic [ref=f1e111]:
          - generic [ref=f1e112]:
            - generic [ref=f1e113]: Tỷ lệ hoàn thành buổi
            - generic [ref=f1e119]: 75%
            - paragraph [ref=f1e120]: 15 / 20 buổi trong dữ liệu demo
          - generic [ref=f1e121]: Theo trạng thái buổi học đã lưu
      - generic [ref=f1e126]:
        - generic [ref=f1e127]:
          - generic [ref=f1e129]:
            - generic [ref=f1e135]:
              - generic [ref=f1e136]:
                - generic [ref=f1e137]: Ca dạy minh họa
                - generic [ref=f1e138]: Mẫu theo thiết kế Stitch
              - heading "Lớp Toán 9 Ôn Thi Tuyển Sinh Vào 10" [level=3] [ref=f1e142]
              - generic [ref=f1e143]:
                - generic [ref=f1e144]: "Tối nay: 18:30 - 20:30"
                - generic [ref=f1e145]: • Quận 10 (Em Hoàng Nam)
                - generic [ref=f1e146]: • Học trực tiếp tại nhà
            - generic [ref=f1e147]:
              - link "Điểm danh & Giáo án" [ref=f1e148] [cursor=pointer]:
                - /url: /tutor/timetable
              - link "Chỉ đường" [ref=f1e149] [cursor=pointer]:
                - /url: /safety/trip
          - generic [ref=f1e150]:
            - generic [ref=f1e151]:
              - generic [ref=f1e157]:
                - heading "Tiến Độ Các Lớp Giảng Dạy" [level=2] [ref=f1e158]
                - paragraph [ref=f1e159]: Lộ trình bám sát học kỳ và các kỳ thi trọng điểm
              - link "Xem tất cả lớp" [ref=f1e160] [cursor=pointer]:
                - /url: /tutor/classes
            - paragraph [ref=f1e163]: Lộ trình minh họa theo thiết kế Stitch; tiến độ mẫu không phải nhật ký lớp đang hoạt động.
            - generic [ref=f1e164]:
              - generic [ref=f1e165]:
                - generic [ref=f1e166]:
                  - generic [ref=f1e167]:
                    - generic [ref=f1e168]: Toán 9 Tuyển Sinh 10
                    - generic [ref=f1e169]: Trực tiếp
                  - heading "Em Nguyễn Hoàng Nam" [level=4] [ref=f1e170]
                  - paragraph [ref=f1e171]: "Lộ trình: Rèn bất đẳng thức & Hình học chuyên"
                - generic [ref=f1e172]:
                  - generic [ref=f1e173]:
                    - generic [ref=f1e174]: Tiến độ kỳ 2
                    - strong [ref=f1e175]: 18/24 buổi
                  - generic [ref=f1e178]:
                    - generic [ref=f1e179]: "Buổi tới: Tối nay 18:30"
                    - link "Chi tiết" [ref=f1e180] [cursor=pointer]:
                      - /url: /tutor/requests/req-1
              - generic [ref=f1e181]:
                - generic [ref=f1e182]:
                  - generic [ref=f1e183]:
                    - generic [ref=f1e184]: Toán 10 Hình & Vectơ
                    - generic [ref=f1e185]: Online Meet
                  - heading "Em Trần Bảo Ngọc" [level=4] [ref=f1e186]
                  - paragraph [ref=f1e187]: Chương trình chuẩn GDPT mới 2018
                - generic [ref=f1e188]:
                  - generic [ref=f1e189]:
                    - generic [ref=f1e190]: Tiến độ kỳ 2
                    - strong [ref=f1e191]: 14/20 buổi
                  - generic [ref=f1e194]:
                    - generic [ref=f1e195]: "Buổi tới: Thứ 5 (19:30)"
                    - link "Chi tiết" [ref=f1e196] [cursor=pointer]:
                      - /url: /tutor/requests/req-2
              - generic [ref=f1e197]:
                - generic [ref=f1e198]:
                  - generic [ref=f1e199]:
                    - generic [ref=f1e200]: Toán 8 Nâng Cao
                    - generic [ref=f1e201]: Trực tiếp
                  - heading "Em Đỗ Minh Quân" [level=4] [ref=f1e202]
                  - paragraph [ref=f1e203]: Đại số phân thức & định lý Talet
                - generic [ref=f1e204]:
                  - generic [ref=f1e205]:
                    - generic [ref=f1e206]: Tiến độ kỳ 2
                    - strong [ref=f1e207]: 22/24 buổi
                  - generic [ref=f1e210]:
                    - generic [ref=f1e211]: "Buổi tới: Thứ 4 (17:30)"
                    - link "Chi tiết" [ref=f1e212] [cursor=pointer]:
                      - /url: /tutor/requests/req-3
              - generic [ref=f1e213]:
                - generic [ref=f1e214]:
                  - generic [ref=f1e215]:
                    - generic [ref=f1e216]: Luyện Thi ĐGNL Toán ĐHQG
                    - generic [ref=f1e217]: Online Meet
                  - heading "Nhóm 2 học sinh (12A1)" [level=4] [ref=f1e218]
                  - paragraph [ref=f1e219]: Tư duy định lượng & Phân tích số liệu
                - generic [ref=f1e220]:
                  - generic [ref=f1e221]:
                    - generic [ref=f1e222]: Tiến độ chuyên đề
                    - strong [ref=f1e223]: 8/16 buổi
                  - generic [ref=f1e226]:
                    - generic [ref=f1e227]: "Buổi tới: Thứ 7 (08:30)"
                    - link "Chi tiết" [ref=f1e228] [cursor=pointer]:
                      - /url: /tutor/requests
          - generic [ref=f1e229]:
            - generic [ref=f1e230]:
              - generic [ref=f1e238]:
                - heading "Thời Khóa Biểu Hôm Nay & Ngày Mai" [level=2] [ref=f1e239]
                - paragraph [ref=f1e240]: Lịch ca dạy đã chốt cùng phụ huynh
              - generic [ref=f1e241]:
                - button "Hôm nay (2 ca mẫu)" [pressed] [ref=f1e242] [cursor=pointer]
                - button "Ngày mai (1 ca mẫu)" [ref=f1e243] [cursor=pointer]
            - generic [ref=f1e244]:
              - generic [ref=f1e245]:
                - generic [ref=f1e246]:
                  - generic [ref=f1e247]:
                    - generic [ref=f1e248]: CA 1
                    - strong [ref=f1e249]: 18:30
                  - generic [ref=f1e250]:
                    - generic [ref=f1e251]:
                      - generic [ref=f1e252]: Toán 9 Chuyên Sâu
                      - generic [ref=f1e253]: Tại nhà học sinh
                    - paragraph [ref=f1e254]:
                      - text: "Học sinh:"
                      - strong [ref=f1e255]: Nguyễn Hoàng Nam
                      - text: "• Địa chỉ: 242 Bà Hạt, P.9, Quận 10"
                - generic [ref=f1e256]:
                  - generic [ref=f1e257]: 120 phút
                  - link "Điểm danh" [ref=f1e258] [cursor=pointer]:
                    - /url: /tutor/timetable
              - generic [ref=f1e259]:
                - generic [ref=f1e260]:
                  - generic [ref=f1e261]:
                    - generic [ref=f1e262]: CA 2
                    - strong [ref=f1e263]: 20:45
                  - generic [ref=f1e264]:
                    - generic [ref=f1e265]:
                      - generic [ref=f1e266]: Toán 10 Chuyên Đề Vectơ
                      - generic [ref=f1e267]: Google Meet
                    - paragraph [ref=f1e268]:
                      - text: "Học sinh:"
                      - strong [ref=f1e269]: Trần Bảo Ngọc
                      - text: "• Phòng: meet.google.com/tnm-math"
                - link "Vào phòng" [ref=f1e271] [cursor=pointer]:
                  - /url: https://meet.google.com
          - generic [ref=f1e275]:
            - generic [ref=f1e276]:
              - generic [ref=f1e282]:
                - heading "Việc Cần Làm Hôm Nay" [level=2] [ref=f1e283]
                - paragraph [ref=f1e284]: 3 nhiệm vụ sư phạm cần hoàn tất
              - generic [ref=f1e285]: 1 việc ưu tiên gấp
            - generic [ref=f1e286]:
              - generic [ref=f1e287]:
                - checkbox "Ghi nhận xét buổi học hôm qua cho Em Bảo Ngọc Hạn trước 17:00 Phụ huynh đang chờ phiếu đánh giá tuần để theo dõi mức độ hiểu bài tập chương Hình không gian." [ref=f1e288] [cursor=pointer]
                - generic [ref=f1e289] [cursor=pointer]:
                  - generic [ref=f1e290]:
                    - generic [ref=f1e291]: Ghi nhận xét buổi học hôm qua cho Em Bảo Ngọc
                    - generic [ref=f1e292]: Hạn trước 17:00
                  - paragraph [ref=f1e293]: Phụ huynh đang chờ phiếu đánh giá tuần để theo dõi mức độ hiểu bài tập chương Hình không gian.
              - generic [ref=f1e294]:
                - checkbox "Gửi đề thi thử Toán 9 - Kỳ thi tuyển sinh lần 2 Đề thi PDF Gửi file đính kèm qua hộp thoại tin nhắn học viên Nguyễn Hoàng Nam để học sinh chuẩn bị trước ca tối nay." [ref=f1e295] [cursor=pointer]
                - generic [ref=f1e296] [cursor=pointer]:
                  - generic [ref=f1e297]:
                    - generic [ref=f1e298]: Gửi đề thi thử Toán 9 - Kỳ thi tuyển sinh lần 2
                    - generic [ref=f1e299]: Đề thi PDF
                  - paragraph [ref=f1e300]: Gửi file đính kèm qua hộp thoại tin nhắn học viên Nguyễn Hoàng Nam để học sinh chuẩn bị trước ca tối nay.
              - generic [ref=f1e301]:
                - checkbox "Xác nhận lịch học bù ca Thứ 5 (Em Đỗ Minh Quân) Thời khóa biểu Phụ huynh xin dời ca từ 17:30 sang 19:00 do học sinh bận kiểm tra trên trường." [ref=f1e302] [cursor=pointer]
                - generic [ref=f1e303] [cursor=pointer]:
                  - generic [ref=f1e304]:
                    - generic [ref=f1e305]: Xác nhận lịch học bù ca Thứ 5 (Em Đỗ Minh Quân)
                    - generic [ref=f1e306]: Thời khóa biểu
                  - paragraph [ref=f1e307]: Phụ huynh xin dời ca từ 17:30 sang 19:00 do học sinh bận kiểm tra trên trường.
          - region [ref=f1e308]:
            - generic [ref=f1e309]:
              - generic [ref=f1e315]:
                - heading "Yêu cầu học mới (6)" [level=2] [ref=f1e316]
                - paragraph [ref=f1e317]: Phụ huynh đang chờ bạn phản hồi lịch học
              - link "Xem tất cả" [ref=f1e318] [cursor=pointer]:
                - /url: /tutor/requests
            - generic [ref=f1e321]:
              - article [ref=f1e322]:
                - generic [ref=f1e323]:
                  - generic [ref=f1e324]:
                    - generic [ref=f1e325]: Toán lớp 8
                    - heading "Phụ huynh bé An" [level=3] [ref=f1e326]
                  - strong [ref=f1e327]: 180.000đ / buổi
                - paragraph [ref=f1e328]:
                  - generic [ref=f1e332]: Bình Thạnh
                - generic [ref=f1e333]:
                  - paragraph [ref=f1e334]:
                    - strong [ref=f1e335]: "Mong muốn:"
                    - text: Muốn củng cố kiến thức học kỳ I.
                  - paragraph [ref=f1e336]:
                    - strong [ref=f1e337]: "Lịch học:"
                    - text: Tối thứ 3, 5
                - generic [ref=f1e338]:
                  - generic [ref=f1e339]: 2 giờ trước
                  - generic [ref=f1e340]:
                    - link "Xem chi tiết" [ref=f1e341] [cursor=pointer]:
                      - /url: /tutor/requests/req-1
                    - button "Từ chối" [ref=f1e342] [cursor=pointer]
                    - button "Chấp nhận" [ref=f1e343] [cursor=pointer]
              - article [ref=f1e344]:
                - generic [ref=f1e345]:
                  - generic [ref=f1e346]:
                    - generic [ref=f1e347]: Vật lý lớp 10
                    - heading "Nguyễn Khánh Linh" [level=3] [ref=f1e348]
                  - strong [ref=f1e349]: 200.000đ / buổi
                - paragraph [ref=f1e350]:
                  - generic [ref=f1e354]: Thủ Đức
                - generic [ref=f1e355]:
                  - paragraph [ref=f1e356]:
                    - strong [ref=f1e357]: "Mong muốn:"
                    - text: Cần hỗ trợ phần điện học.
                  - paragraph [ref=f1e358]:
                    - strong [ref=f1e359]: "Lịch học:"
                    - text: Chiều cuối tuần
                - generic [ref=f1e360]:
                  - generic [ref=f1e361]: 5 giờ trước
                  - generic [ref=f1e362]:
                    - link "Xem chi tiết" [ref=f1e363] [cursor=pointer]:
                      - /url: /tutor/requests/req-2
                    - button "Từ chối" [ref=f1e364] [cursor=pointer]
                    - button "Chấp nhận" [ref=f1e365] [cursor=pointer]
              - article [ref=f1e366]:
                - generic [ref=f1e367]:
                  - generic [ref=f1e368]:
                    - generic [ref=f1e369]: Toán lớp 9
                    - heading "Phụ huynh bé Nam" [level=3] [ref=f1e370]
                  - strong [ref=f1e371]: 220.000đ / buổi
                - paragraph [ref=f1e372]:
                  - generic [ref=f1e376]: Quận 3
                - generic [ref=f1e377]:
                  - paragraph [ref=f1e378]:
                    - strong [ref=f1e379]: "Mong muốn:"
                    - text: Ôn tập trước kỳ thi chuyển cấp.
                  - paragraph [ref=f1e380]:
                    - strong [ref=f1e381]: "Lịch học:"
                    - text: Tối thứ 2, 4
                - generic [ref=f1e382]:
                  - generic [ref=f1e383]: Hôm qua
                  - generic [ref=f1e384]:
                    - link "Xem chi tiết" [ref=f1e385] [cursor=pointer]:
                      - /url: /tutor/requests/req-3
                    - button "Từ chối" [ref=f1e386] [cursor=pointer]
                    - button "Chấp nhận" [ref=f1e387] [cursor=pointer]
        - generic [ref=f1e388]:
          - generic [ref=f1e389]:
            - generic [ref=f1e390]:
              - img "Ảnh đại diện của Trần Gia Bảo" [ref=f1e392]:
                - generic [aria-hidden] [ref=f1e393]: T
              - generic [ref=f1e394]:
                - heading "Trần Gia Bảo" [level=3] [ref=f1e395]
                - paragraph [ref=f1e396]: Tiếng Anh, IELTS
                - text: Hồ sơ demo trên thiết bị
            - generic [ref=f1e397]:
              - generic [ref=f1e398]:
                - generic [ref=f1e399]: "Khu vực hỗ trợ:"
                - strong [ref=f1e400]: Thủ Đức
              - generic [ref=f1e401]:
                - generic [ref=f1e402]: "Học phí:"
                - strong [ref=f1e403]: 220.000đ / buổi (demo)
              - generic [ref=f1e404]:
                - generic [ref=f1e405]: "Kinh nghiệm:"
                - strong [ref=f1e406]: Hồ sơ minh họa
              - generic [ref=f1e407]:
                - generic [ref=f1e408]: "Trạng thái nhận lớp:"
                - link "Xem lịch rảnh" [ref=f1e409] [cursor=pointer]:
                  - /url: /tutor/timetable
            - link "Chỉnh sửa hồ sơ chi tiết" [ref=f1e410] [cursor=pointer]:
              - /url: /tutor/profile
          - group [ref=f1e411]:
            - generic "Checklist hồ sơ giảng dạy" [ref=f1e412] [cursor=pointer]
          - generic [ref=f1e413]:
            - generic [ref=f1e414]:
              - heading "Ví Thu Nhập Nhanh" [level=3] [ref=f1e419]
              - link "Chi tiết ví" [ref=f1e420] [cursor=pointer]:
                - /url: /tutor/wallet
            - generic [ref=f1e421]:
              - text: Số dư khả dụng
              - generic [ref=f1e422]: 1.250.000đ
              - generic [ref=f1e423]:
                - generic [ref=f1e424]: "Tạm giữ ký quỹ:"
                - strong [ref=f1e425]: 0đ
            - link "Rút tiền nhanh về STK" [ref=f1e426] [cursor=pointer]:
              - /url: /tutor/wallet
            - paragraph [ref=f1e427]: Ví demo trên thiết bị · Không chuyển tiền thật
          - generic [ref=f1e428]:
            - generic [ref=f1e430]:
              - heading "Yêu Cầu Đặt Lớp Mới" [level=3] [ref=f1e431]
              - generic [ref=f1e432]: 6 yêu cầu đang chờ phản hồi
            - generic [ref=f1e434]:
              - link "Toán lớp 8 180.000đ/buổi Phụ huynh bé An · Bình Thạnh" [ref=f1e435] [cursor=pointer]:
                - /url: /tutor/requests/req-1
                - generic [ref=f1e436]:
                  - generic [ref=f1e437]: Toán lớp 8
                  - generic [ref=f1e438]: 180.000đ/buổi
                - paragraph [ref=f1e439]: Phụ huynh bé An · Bình Thạnh
              - link "Vật lý lớp 10 200.000đ/buổi Nguyễn Khánh Linh · Thủ Đức" [ref=f1e440] [cursor=pointer]:
                - /url: /tutor/requests/req-2
                - generic [ref=f1e441]:
                  - generic [ref=f1e442]: Vật lý lớp 10
                  - generic [ref=f1e443]: 200.000đ/buổi
                - paragraph [ref=f1e444]: Nguyễn Khánh Linh · Thủ Đức
            - link "Xem chi tiết & Chấp nhận" [ref=f1e445] [cursor=pointer]:
              - /url: /tutor/requests
          - generic [ref=f1e446]:
            - generic [ref=f1e453]:
              - heading "Hỗ Trợ & Báo Cáo Sự Cố" [level=4] [ref=f1e454]
              - paragraph [ref=f1e455]: Kênh hỗ trợ mô phỏng của TutorNearMe
            - generic [ref=f1e456]:
              - link "Mở trung tâm hỗ trợ" [ref=f1e457] [cursor=pointer]:
                - /url: /help
              - generic [ref=f1e458]: Demo
            - paragraph [ref=f1e459]: Không thay thế các dịch vụ cứu hộ hoặc số khẩn cấp tại địa phương.
    - contentinfo [ref=f1e460]:
      - generic [ref=f1e461]:
        - link "TutorNearMe" [ref=f1e462] [cursor=pointer]:
          - /url: /tutor/dashboard
        - paragraph [ref=f1e463]: Nền tảng kết nối học viên và gia sư.
      - navigation "Liên kết hỗ trợ gia sư" [ref=f1e464]:
        - link "Trợ giúp & an toàn" [ref=f1e465] [cursor=pointer]:
          - /url: /help
        - link "Hồ sơ gia sư" [ref=f1e466] [cursor=pointer]:
          - /url: /tutor/profile
        - link "Yêu cầu học" [ref=f1e467] [cursor=pointer]:
          - /url: /tutor/requests
        - link "Thu nhập" [ref=f1e468] [cursor=pointer]:
          - /url: /tutor/income
      - generic [ref=f1e469]: Bản demo giao diện · Dữ liệu lưu trên trình duyệt
  - complementary "Widget nhắn tin nhanh" [ref=f1e470]:
    - button "Mở cửa sổ trò chuyện" [ref=f1e471] [cursor=pointer]
```

# Test source

```ts
  1  | import { test, expect } from '@playwright/test';
  2  | import { mkdir } from 'node:fs/promises';
  3  | import path from 'node:path';
  4  | import { resetDemo, login, fixedTime } from './demoHelpers.js';
  5  | import { createDemoState } from '../../src/features/domain/demoDomain.js';
  6  | 
  7  | const artifacts = path.resolve('../../artifacts/tutor-stitch-2026-10-15/verified');
  8  | const owned = createDemoState(fixedTime).lessons.filter(lesson => lesson.tutorId === 'quoc-bao');
  9  | const routes = [
  10 |   ['dashboard', '/tutor/dashboard'], ['profile', '/tutor/profile'],
  11 |   ['profile-preview', '/tutor/profile?view=preview'], ['search', '/tutor/find-students'],
  12 |   ['classes', '/tutor/classes'], ['class-detail', `/tutor/classes/${owned[0].id}`],
  13 |   ['timetable', '/tutor/timetable'], ['wallet', '/tutor/wallet'],
  14 |   ['requests', '/tutor/requests'], ['request-detail', '/tutor/requests/req-3'],
  15 |   ['messages', '/messages'], ['income', '/tutor/income'], ['map', '/tutor/map'],
  16 | ];
  17 | 
  18 | for (const width of [1440, 1024, 390, 320]) {
  19 |   test(`STITCH Tutor route matrix, readable content and screenshots at ${width}px`, async ({ page }) => {
  20 |     test.setTimeout(180000);
  21 |     await mkdir(artifacts, { recursive: true });
  22 |     const errors = [];
  23 |     page.on('pageerror', error => errors.push(error.message));
  24 |     await page.setViewportSize({ width, height: width < 600 ? 844 : 1000 });
  25 |     await resetDemo(page); await login(page, 'giabao', '/tutor/dashboard');
  26 |     for (const [name, route] of routes) {
  27 |       await page.goto(route);
  28 |       await expect(page.locator('.tutor-stitch')).toBeVisible();
  29 |       await expect(page.getByRole('heading').first()).toBeVisible();
  30 |       await page.evaluate(() => document.fonts.ready);
  31 |       const state = await page.evaluate(() => ({
  32 |         viewport: document.documentElement.clientWidth,
  33 |         content: document.documentElement.scrollWidth,
  34 |         text: document.querySelector('.tutor-stitch').textContent,
  35 |         font: document.fonts.check('400 14px "Plus Jakarta Sans"'),
  36 |         brokenImages: [...document.querySelectorAll('.tutor-stitch img')].filter(image => image.complete && !image.naturalWidth).map(image => image.src),
  37 |       }));
  38 |       expect(state.content, `${route} page overflow`).toBeLessThanOrEqual(state.viewport);
> 39 |       expect(state.font, `${route} reference font loaded`).toBeTruthy();
     |                                                            ^ Error: /tutor/dashboard reference font loaded
  40 |       expect(state.text, `${route} Vietnamese replacement glyphs`).not.toContain('�');
  41 |       expect(state.brokenImages, `${route} broken images`).toEqual([]);
  42 |       await page.screenshot({ path: path.join(artifacts, `${name}-${width}.png`), fullPage: true });
  43 |       await page.screenshot({ path: path.join(artifacts, `${name}-${width}-viewport.png`) });
  44 |     }
  45 |     expect(errors).toEqual([]);
  46 |   });
  47 | }
  48 | 
  49 | test('STITCH profile preview exposes only own lesson history and keeps private content hidden', async ({ page }) => {
  50 |   const state = createDemoState(fixedTime);
  51 |   const own = state.lessons.filter(lesson => lesson.tutorId === 'quoc-bao');
  52 |   own[0].notes = 'PRIVATE_NOTE_CANARY'; own[0].learner = 'PRIVATE_LEARNER_CANARY';
  53 |   state.lessons.push({ ...own[0], id: 'other-tutor-private', tutorId: 'mai-anh', subject: 'OTHER_TUTOR_CANARY' });
  54 |   await resetDemo(page, { state }); await login(page, 'giabao', '/tutor/profile');
  55 |   await page.getByRole('link', { name: 'Xem trước & lịch sử', exact: true }).click();
  56 |   const history = page.locator('section[aria-labelledby="tutor-preview-history"]');
  57 |   await expect(history.locator('article')).toHaveCount(own.length);
  58 |   await expect(page.locator('main')).not.toContainText(/PRIVATE_NOTE_CANARY|PRIVATE_LEARNER_CANARY|OTHER_TUTOR_CANARY/);
  59 |   await page.getByRole('link', { name: 'Chỉnh sửa hồ sơ', exact: true }).first().click();
  60 |   await expect(page.getByRole('heading', { name: 'Hồ sơ gia sư', exact: true })).toBeVisible();
  61 | });
  62 | 
  63 | test('STITCH Tutor messages search, unread empty state, mobile navigation and keyboard dialog', async ({ page }) => {
  64 |   await resetDemo(page); await login(page, 'giabao', '/messages');
  65 |   await page.getByLabel('Tìm kiếm cuộc trò chuyện').fill('không-có-hội-thoại');
  66 |   await expect(page.getByText('Không có hội thoại phù hợp. Thử bộ lọc khác.')).toBeVisible();
  67 |   await page.getByLabel('Tìm kiếm cuộc trò chuyện').fill('');
  68 |   await page.getByRole('button', { name: 'Chưa đọc (0)', exact: true }).click();
  69 |   await expect(page.getByText('Không có hội thoại phù hợp. Thử bộ lọc khác.')).toBeVisible();
  70 |   await page.getByRole('button', { name: 'Tất cả', exact: true }).click();
  71 |   await page.getByRole('button', { name: 'Gửi Đề xuất Học phí', exact: true }).click();
  72 |   await expect(page.getByRole('dialog')).toContainText('Không dùng để thương lượng');
  73 |   await page.keyboard.press('Escape'); await expect(page.getByRole('dialog')).toHaveCount(0);
  74 |   await page.setViewportSize({ width: 320, height: 844 });
  75 |   await page.locator('.chat-thread-item').click();
  76 |   await page.getByLabel('Nội dung tin nhắn').fill('Kiểm thử hội thoại cục bộ');
  77 |   await page.getByRole('button', { name: 'Gửi', exact: true }).click();
  78 |   await expect(page.getByText('Kiểm thử hội thoại cục bộ', { exact: true }).last()).toBeVisible();
  79 |   await page.getByRole('button', { name: 'Trở lại danh sách hội thoại' }).click();
  80 |   await expect(page.getByRole('heading', { name: 'Đoạn chat' })).toBeVisible();
  81 |   await page.getByRole('button', { name: 'Mở menu', exact: true }).click();
  82 |   await expect(page.getByRole('dialog', { name: 'Điều hướng gia sư' })).toBeVisible();
  83 |   await page.keyboard.press('Tab');
  84 |   expect(await page.evaluate(() => Boolean(document.activeElement.closest('.tutor-sidebar')))).toBeTruthy();
  85 |   await page.keyboard.press('Escape'); await expect(page.getByRole('dialog')).toHaveCount(0);
  86 | });
  87 | 
```