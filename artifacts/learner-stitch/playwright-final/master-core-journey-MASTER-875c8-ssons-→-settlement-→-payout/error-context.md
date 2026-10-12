# Instructions

- Following Playwright test failed.
- Explain why, be concise, respect Playwright best practices.
- Provide a snippet of code with the fix, if possible.

# Test info

- Name: master-core-journey.spec.js >> MASTER-CORE UI post → moderation → application → private offer → deposit → lessons → settlement → payout
- Location: tests\e2e\master-core-journey.spec.js:10:1

# Error details

```
TimeoutError: locator.click: Timeout 15000ms exceeded.
Call log:
  - waiting for getByRole('button', { name: 'Mở menu', exact: true })

```

# Page snapshot

```yaml
- generic [ref=f1e2]:
  - generic [ref=f1e3]:
    - complementary "Điều hướng gia sư" [ref=f1e4]:
      - link "TutorNearMe Gia sư gần bạn. Tri thức gần hơn." [ref=f1e6] [cursor=pointer]:
        - /url: /
        - strong [ref=f1e7]: TutorNearMe
        - generic [ref=f1e8]: Gia sư gần bạn. Tri thức gần hơn.
      - navigation "Các mục của gia sư" [ref=f1e9]:
        - link "Tổng quan" [ref=f1e10] [cursor=pointer]:
          - /url: /tutor/dashboard
        - link "Yêu cầu học 6" [ref=f1e17] [cursor=pointer]:
          - /url: /tutor/requests
          - generic [ref=f1e21]: Yêu cầu học
          - generic [ref=f1e22]: "6"
        - link "Lịch dạy học" [ref=f1e23] [cursor=pointer]:
          - /url: /tutor/timetable
        - link "Tìm học viên mới" [ref=f1e27] [cursor=pointer]:
          - /url: /tutor/find-students
        - link "Ví & Thu nhập" [ref=f1e34] [cursor=pointer]:
          - /url: /tutor/wallet
        - link "Thu nhập" [ref=f1e39] [cursor=pointer]:
          - /url: /tutor/income
        - link "Hồ sơ gia sư" [ref=f1e44] [cursor=pointer]:
          - /url: /tutor/profile
        - link "Tin nhắn" [ref=f1e49] [cursor=pointer]:
          - /url: /messages
        - link "Kháng cáo" [ref=f1e53] [cursor=pointer]:
          - /url: /appeals
        - link "Trung tâm Trợ giúp" [ref=f1e59] [cursor=pointer]:
          - /url: /help
    - generic [ref=f1e64]:
      - banner [ref=f1e65]:
        - navigation "Điều hướng nhanh" [ref=f1e66]:
          - link "Tìm lớp gần tôi" [ref=f1e67] [cursor=pointer]:
            - /url: /tutor/map
          - link "Tổng Quan" [ref=f1e71] [cursor=pointer]:
            - /url: /tutor/dashboard
        - generic [ref=f1e77]:
          - button "Thông báo" [ref=f1e79] [cursor=pointer]:
            - generic [ref=f1e83]: "1"
          - link "Ảnh đại diện của Trần Gia Bảo giabao" [ref=f1e84] [cursor=pointer]:
            - /url: /tutor/profile
            - img "Ảnh đại diện của Trần Gia Bảo" [ref=f1e85]:
              - generic [aria-hidden] [ref=f1e86]: GB
            - generic [ref=f1e87]: giabao
          - button "Đăng xuất" [ref=f1e88] [cursor=pointer]
      - main [ref=f1e92]:
        - generic [ref=f1e94]:
          - text: KHÔNG GIAN GIA SƯ · DEMO
          - heading "Tìm học viên & Nhận lớp mới" [level=1] [ref=f1e95]
          - paragraph [ref=f1e96]: Bảng tin tìm gia sư trực tiếp từ học viên và phụ huynh. Ứng tuyển minh bạch, nhận lớp an toàn.
        - alert [ref=f1e97]:
          - generic [ref=f1e100]:
            - strong [ref=f1e101]: "CẢNH BÁO AN TOÀN: Không chuyển tiền nhận lớp hoặc giữ chỗ ngoài ứng dụng. Kiểm tra và báo cáo yêu cầu đáng ngờ."
            - paragraph [ref=f1e102]: Tất cả giao dịch học phí và phí sàn (10% hoặc 7% cho Top-Rated) được giải ngân minh bạch qua ví số sau khi buổi học hoàn thành. Không thanh toán bất kỳ khoản tiền nào trước khi dạy.
            - paragraph [ref=f1e103]: Dùng nút “Báo cáo tin đáng ngờ” trên tin lớp để gửi lý do cho Admin kiểm tra trong bản demo.
        - tablist [ref=f1e104]:
          - tab "Bảng tin Lớp học Mới (3)" [selected] [ref=f1e105] [cursor=pointer]
          - tab "Đơn ứng tuyển của tôi (1)" [ref=f1e106] [cursor=pointer]
        - generic [ref=f1e107]:
          - complementary "Bộ lọc tìm lớp" [ref=f1e108]:
            - generic [ref=f1e109]:
              - heading "Bộ lọc tìm lớp" [level=2] [ref=f1e110]
              - button "Đặt lại" [ref=f1e112] [cursor=pointer]
            - group "Điều kiện tìm lớp" [ref=f1e113]:
              - group "Môn học Có thể chọn nhiều" [ref=f1e115]:
                - generic [ref=f1e116]:
                  - text: Môn học
                  - generic [ref=f1e117]: Có thể chọn nhiều
                - generic [ref=f1e118] [cursor=pointer]:
                  - checkbox "Toán" [ref=f1e119]
                  - generic [ref=f1e120]: Toán
                - generic [ref=f1e121] [cursor=pointer]:
                  - checkbox "Tiếng Anh" [ref=f1e122]
                  - generic [ref=f1e123]: Tiếng Anh
                - generic [ref=f1e124] [cursor=pointer]:
                  - checkbox "Vật lý" [ref=f1e125]
                  - generic [ref=f1e126]: Vật lý
              - group "Khu vực Có thể chọn nhiều" [ref=f1e127]:
                - generic [ref=f1e128]:
                  - text: Khu vực
                  - generic [ref=f1e129]: Có thể chọn nhiều
                - generic [ref=f1e130] [cursor=pointer]:
                  - checkbox "Bình Thạnh, TP. Hồ Chí Minh" [ref=f1e131]
                  - generic [ref=f1e132]: Bình Thạnh, TP. Hồ Chí Minh
                - generic [ref=f1e133] [cursor=pointer]:
                  - checkbox "Toàn quốc (Online)" [ref=f1e134]
                  - generic [ref=f1e135]: Toàn quốc (Online)
                - generic [ref=f1e136] [cursor=pointer]:
                  - checkbox "Quận 3, TP. Hồ Chí Minh" [ref=f1e137]
                  - generic [ref=f1e138]: Quận 3, TP. Hồ Chí Minh
              - paragraph [ref=f1e139]: Chưa có dữ liệu khoảng cách cho tin lớp trong bản demo.
              - group "Khoảng học phí VNĐ / buổi" [ref=f1e140]:
                - generic [ref=f1e141]:
                  - text: Khoảng học phí
                  - generic [ref=f1e142]: VNĐ / buổi
                - generic [ref=f1e143]:
                  - status "Học phí từ" [ref=f1e144]: 0đ
                  - generic [ref=f1e145]: –
                  - status "Học phí đến" [ref=f1e146]: 500.000đ
                - generic [ref=f1e147]:
                  - slider "Học phí tối thiểu": "0"
                  - slider "Học phí tối đa": "500000"
                - generic [ref=f1e149]:
                  - generic [ref=f1e150]: 0đ
                  - generic [ref=f1e151]: 500.000đ
            - generic [ref=f1e152]:
              - strong [ref=f1e153]: "Mẹo nhận lớp:"
              - text: Giới thiệu phương pháp dạy rõ ràng và mức học phí phù hợp để phụ huynh so sánh.
          - region "Danh sách lớp học mở" [ref=f1e154]:
            - generic [ref=f1e156]:
              - text: BẢNG TIN THỊ TRƯỜNG
              - heading "3 lớp đang tìm gia sư" [level=2] [ref=f1e157]
            - paragraph [ref=f1e158]: Các lớp học được đăng tải trực tiếp bởi phụ huynh và học viên. Bạn có thể tự do đề xuất mức học phí phù hợp.
            - generic [ref=f1e159]:
              - article [ref=f1e160]:
                - generic [ref=f1e161]:
                  - generic [ref=f1e162]:
                    - generic [ref=f1e163]: Toán – Lớp 8
                    - 'heading "Học viên: Nguyễn Minh Anh · Mã #post-101" [level=3] [ref=f1e166]'
                  - generic [ref=f1e167]: "Cố định: 220.000đ / buổi"
                - paragraph [ref=f1e169]: Lấy lại căn bản hình học không gian và ôn thi giữa kỳ
                - generic [ref=f1e170]:
                  - generic [ref=f1e171]: Bình Thạnh, TP. Hồ Chí Minh (Tại nhà)
                  - generic [ref=f1e175]: Thứ 3 và Thứ 5 (18:30 - 20:00)
                  - generic [ref=f1e178]: Chưa có khoảng cách được xác nhận
                  - generic [ref=f1e179]: Yêu cầu học thử 45 phút
                  - generic [ref=f1e180]: 2 đã ứng tuyển
                - generic [ref=f1e186]:
                  - generic [ref=f1e187]: "Đăng lúc: Thứ 7, 03/10"
                  - generic [ref=f1e188]:
                    - button "Báo cáo tin đáng ngờ" [ref=f1e189] [cursor=pointer]
                    - generic [ref=f1e192]: Đã nộp đơn ứng tuyển
              - article [ref=f1e195]:
                - generic [ref=f1e196]:
                  - generic [ref=f1e197]:
                    - generic [ref=f1e198]: Tiếng Anh – Lớp 9
                    - 'heading "Học viên: Trần Thu Hà · Mã #post-102" [level=3] [ref=f1e201]'
                  - generic [ref=f1e202]: "Khoảng giá: 220.000đ – 280.000đ / buổi"
                - paragraph [ref=f1e204]: Luyện đề thi tuyển sinh vào lớp 10 chuyên Anh
                - generic [ref=f1e205]:
                  - generic [ref=f1e206]: Toàn quốc (Online) (Online)
                  - generic [ref=f1e210]: Thứ 2, Thứ 4, Thứ 6 (19:30 - 21:00)
                  - generic [ref=f1e213]: 1 đã ứng tuyển
                - generic [ref=f1e219]:
                  - generic [ref=f1e220]: "Đăng lúc: CN, 04/10"
                  - generic [ref=f1e221]:
                    - button "Báo cáo tin đáng ngờ" [ref=f1e222] [cursor=pointer]
                    - button "Ứng tuyển nhận lớp" [ref=f1e225] [cursor=pointer]
              - article [ref=f1e226]:
                - generic [ref=f1e227]:
                  - generic [ref=f1e228]:
                    - generic [ref=f1e229]: Vật lý – Lớp 11
                    - 'heading "Học viên: Lê Hoàng Nam · Mã #post-103" [level=3] [ref=f1e232]'
                  - generic [ref=f1e233]: Thương lượng với gia sư
                - paragraph [ref=f1e235]: Nắm vững kiến thức điện xoay chiều và dao động điều hòa
                - generic [ref=f1e236]:
                  - generic [ref=f1e237]: Quận 3, TP. Hồ Chí Minh (Tại nhà)
                  - generic [ref=f1e241]: Thứ 7 & Chủ nhật (09:00 - 10:30)
                  - generic [ref=f1e244]: Chưa có khoảng cách được xác nhận
                  - generic [ref=f1e245]: Yêu cầu học thử 45 phút
                  - generic [ref=f1e246]: 0 đã ứng tuyển
                - generic [ref=f1e252]:
                  - generic [ref=f1e253]: "Đăng lúc: Thứ 2, 05/10"
                  - generic [ref=f1e254]:
                    - button "Báo cáo tin đáng ngờ" [ref=f1e255] [cursor=pointer]
                    - button "Ứng tuyển nhận lớp" [ref=f1e258] [cursor=pointer]
  - complementary "Widget nhắn tin nhanh" [ref=f1e259]:
    - button "Mở cửa sổ trò chuyện" [ref=f1e260] [cursor=pointer]
```

# Test source

```ts
  1  | import { expect } from '@playwright/test';
  2  | import { createDemoState, DOMAIN_STORAGE_KEY } from '../../src/features/domain/demoDomain.js';
  3  | 
  4  | export const fixedTime = new Date('2026-10-05T06:00:00+07:00');
  5  | 
  6  | export async function resetDemo(page, options = {}) {
  7  |   const referenceTime = options.referenceTime || fixedTime;
  8  |   await page.clock.install({ time: referenceTime });
  9  |   const workspace = options.state || createDemoState(referenceTime);
  10 |   if (options.lessons) workspace.lessons = options.lessons;
  11 |   if (options.savedByAccount) workspace.savedByAccount = options.savedByAccount;
  12 |   await page.addInitScript(({ seed, key: domainKey, options }) => {
  13 |     if (sessionStorage.getItem('tnm.e2e.initialized')) return;
  14 |     for (const key of Object.keys(localStorage)) {
  15 |       if (key.startsWith('tnm.') || key === 'tutornearme.demo-auth.v1') localStorage.removeItem(key);
  16 |     }
  17 |     sessionStorage.removeItem('tutornearme.demo-auth.v1');
  18 |     localStorage.setItem(domainKey, JSON.stringify(seed));
  19 |     if (options.user) localStorage.setItem('tutornearme.demo-auth.v1', JSON.stringify({ user: options.user, accounts: [] }));
  20 |     if (options.legacySaved) localStorage.setItem('tnm.savedTutors', JSON.stringify(options.legacySaved));
  21 |     sessionStorage.setItem('tnm.e2e.initialized', 'true');
  22 |   }, { seed: workspace, key: DOMAIN_STORAGE_KEY, options });
  23 | }
  24 | 
  25 | export async function login(page, username, destination) {
  26 |   await page.goto(`/login?redirect=${encodeURIComponent(destination)}`);
  27 |   await page.getByLabel('Username / Email / Số điện thoại *').fill(username);
  28 |   await page.getByLabel('Mật khẩu *', { exact: true }).fill('demo1234');
  29 |   await page.getByRole('button', { name: 'Đăng nhập', exact: true }).click();
  30 |   await expect(page).toHaveURL(new RegExp(`${destination}$`));
  31 | }
  32 | 
  33 | export async function logout(page) {
  34 |   if (await page.getByRole('button', { name: 'Đăng xuất', exact: true }).count() === 0) {
> 35 |     await page.getByRole('button', { name: 'Mở menu', exact: true }).click();
     |                                                                      ^ TimeoutError: locator.click: Timeout 15000ms exceeded.
  36 |   }
  37 |   await page.getByRole('button', { name: 'Đăng xuất', exact: true }).click();
  38 | }
  39 | 
  40 | export async function confirmLearnerPost(page) {
  41 |   await page.getByRole('button', { name: 'Tiếp tục: Kiểm tra & Đăng tin', exact: true }).click();
  42 |   const dialog = page.getByRole('dialog', { name: 'Kiểm tra thông tin trước khi đăng tin' });
  43 |   await dialog.getByRole('checkbox').check();
  44 |   await dialog.getByRole('button', { name: 'Xác nhận & Đăng tin ngay', exact: true }).click();
  45 |   await expect(page).toHaveURL(/\/learner\/classes\/[^/]+$/);
  46 | }
  47 | 
```