# Instructions

- Following Playwright test failed.
- Explain why, be concise, respect Playwright best practices.
- Provide a snippet of code with the fix, if possible.

# Test info

- Name: floating-chat-layout.spec.js >> UI-COMP-S02 mobile chat launcher does not obstruct footer navigation
- Location: tests\e2e\floating-chat-layout.spec.js:37:1

# Error details

```
Error: locator.scrollIntoViewIfNeeded: Element is not attached to the DOM
Call log:
  - attempting scroll into view action
    - waiting for element to be stable

```

# Page snapshot

```yaml
- generic [ref=e2]:
  - generic [ref=e3]:
    - link "Chuyển đến nội dung chính" [ref=e4] [cursor=pointer]:
      - /url: "#main-content"
    - banner [ref=e5]:
      - generic [ref=e6]:
        - link "TutorNearMe — trang chủ" [ref=e7] [cursor=pointer]:
          - /url: /
          - generic [aria-hidden] [ref=e8]: TN
          - generic [ref=e9]: TutorNearMe
        - generic [ref=e10]:
          - button "Thông báo" [ref=e12] [cursor=pointer]:
            - generic [ref=e16]: "1"
          - link "Hồ sơ Nguyễn Minh Anh" [ref=e17] [cursor=pointer]:
            - /url: /learner/dashboard
            - img "Ảnh đại diện của Nguyễn Minh Anh" [ref=e18]:
              - generic [aria-hidden] [ref=e19]: MA
          - button "Mở menu" [ref=e20] [cursor=pointer]
    - main [ref=e22]:
      - link "Lớp học của tôi" [ref=e23] [cursor=pointer]:
        - /url: /learner/my-classes
      - generic [ref=e26]:
        - heading "Đăng tin tìm gia sư & Tạo lớp học mới" [level=1] [ref=e27]
        - paragraph [ref=e28]: Chia sẻ nhu cầu học tập, chọn lịch phù hợp và đặt mức học phí cho lớp của bạn.
      - paragraph [ref=e29]: "Sandbox demo: tin và ứng tuyển chỉ lưu trên trình duyệt. Bản thật yêu cầu xác minh danh tính trước khi tạo lớp."
      - generic [ref=e33]:
        - generic [ref=e34]:
          - generic [ref=e35]:
            - heading "1 Thông tin lớp học" [level=2] [ref=e36]:
              - generic [ref=e37]: "1"
              - text: Thông tin lớp học
            - generic [ref=e38]: Tên lớp học
            - textbox "Tên lớp học" [ref=e39]: Toán – Lớp 8
            - paragraph [ref=e40]: Tên lớp được tạo từ môn học và khối lớp bạn chọn.
            - generic [ref=e41]:
              - generic [ref=e42]:
                - generic [ref=e43]: Môn học cần tìm gia sư *
                - combobox "Môn học cần tìm gia sư *" [ref=e44]: Toán
              - generic [ref=e45]:
                - generic [ref=e46]: Khối lớp học viên *
                - combobox "Khối lớp học viên *" [ref=e47] [cursor=pointer]:
                  - option "Mầm non"
                  - option "Lớp 1"
                  - option "Lớp 2"
                  - option "Lớp 3"
                  - option "Lớp 4"
                  - option "Lớp 5"
                  - option "Lớp 6"
                  - option "Lớp 7"
                  - option "Lớp 8" [selected]
                  - option "Lớp 9"
                  - option "Lớp 10"
                  - option "Lớp 11"
                  - option "Lớp 12"
                  - option "Đại học"
                  - option "Người đi làm"
            - generic [ref=e48]:
              - button "Toán" [pressed] [ref=e49] [cursor=pointer]
              - button "Ngữ văn" [ref=e50] [cursor=pointer]
              - button "Tiếng Anh" [ref=e51] [cursor=pointer]
              - button "Vật lý" [ref=e52] [cursor=pointer]
              - button "Hóa học" [ref=e53] [cursor=pointer]
              - button "Sinh học" [ref=e54] [cursor=pointer]
              - button "Lịch sử" [ref=e55] [cursor=pointer]
              - button "Địa lý" [ref=e56] [cursor=pointer]
          - generic [ref=e57]:
            - heading "2 Hình thức học tập mong muốn" [level=2] [ref=e58]:
              - generic [ref=e59]: "2"
              - text: Hình thức học tập mong muốn
            - generic [ref=e60]:
              - button "Tại nhà (Trực tiếp) Gia sư đến địa điểm bạn chọn" [pressed] [ref=e61] [cursor=pointer]:
                - strong [ref=e65]: Tại nhà (Trực tiếp)
                - generic [ref=e66]: Gia sư đến địa điểm bạn chọn
              - button "Trực tuyến (Online) Học qua phòng học trực tuyến" [ref=e70] [cursor=pointer]:
                - strong [ref=e73]: Trực tuyến (Online)
                - generic [ref=e74]: Học qua phòng học trực tuyến
            - generic [ref=e75]:
              - generic [ref=e76]:
                - generic [ref=e77]: Khu vực quận / huyện *
                - combobox "Khu vực quận / huyện *" [ref=e78] [cursor=pointer]:
                  - option "Quận 1 (TP. Hồ Chí Minh)" [selected]
                  - option "Quận 3 (TP. Hồ Chí Minh)"
                  - option "Quận 5 (TP. Hồ Chí Minh)"
                  - option "Quận 7 (TP. Hồ Chí Minh)"
                  - option "Quận 10 (TP. Hồ Chí Minh)"
                  - option "Bình Thạnh (TP. Hồ Chí Minh)"
                  - option "Phú Nhuận (TP. Hồ Chí Minh)"
                  - option "Thủ Đức (TP. Hồ Chí Minh)"
                  - option "Cầu Giấy (Hà Nội)"
                  - option "Đống Đa (Hà Nội)"
              - generic [ref=e79]:
                - generic [ref=e80]: Địa chỉ chi tiết *
                - textbox "Địa chỉ chi tiết *" [ref=e81]:
                  - /placeholder: Số nhà, đường, phường
            - paragraph [ref=e82]: Khu vực ở đây là dữ liệu demo, chưa có tìm kiếm khoảng cách hoặc bản đồ thật.
          - generic [ref=e83]:
            - heading "3 Đặt lịch học & Số buổi" [level=2] [ref=e84]:
              - generic [ref=e85]: "3"
              - text: Đặt lịch học & Số buổi
            - paragraph [ref=e86]: Chọn ngày giờ cụ thể để gia sư hiểu lịch mong muốn của bạn. Lịch sẽ được xác nhận khi chốt lớp.
            - generic [ref=e87]:
              - generic [ref=e88]:
                - generic [ref=e89]: Ngày học mong muốn
                - textbox "Ngày học mong muốn" [ref=e90]
              - generic [ref=e91]:
                - generic [ref=e92]: Giờ bắt đầu
                - textbox "Giờ bắt đầu" [ref=e93]
              - generic [ref=e94]:
                - generic [ref=e95]: Thời lượng buổi học
                - combobox "Thời lượng buổi học" [ref=e96] [cursor=pointer]:
                  - option "45 phút" [selected]
                  - option "90 phút"
            - button "Thêm buổi học" [ref=e97] [cursor=pointer]
            - generic [ref=e99]: Lịch học mong muốn *
            - textbox "Lịch học mong muốn *" [ref=e100]:
              - /placeholder: "Ví dụ: 2 buổi mỗi tuần, vào các buổi tối"
            - generic [ref=e101]:
              - checkbox "Yêu cầu học thử 45 phút (gia sư cần xác nhận)" [ref=e102]
              - generic [ref=e103]: Yêu cầu học thử 45 phút (gia sư cần xác nhận)
          - generic [ref=e104]:
            - heading "4 Mức học phí cố định đề xuất" [level=2] [ref=e105]:
              - generic [ref=e106]: "4"
              - text: Mức học phí cố định đề xuất
            - paragraph [ref=e107]: Bạn quyết định học phí cho mỗi buổi. Gia sư ứng tuyển theo mức phí này.
            - generic [ref=e108]: Học phí cố định (đ / buổi) *
            - generic [ref=e109]:
              - button "Giảm học phí 10.000 đồng" [ref=e110] [cursor=pointer]
              - spinbutton "Học phí cố định (đ / buổi) *" [ref=e112]: "250000"
              - generic [ref=e113]: đ / buổi
              - button "Tăng học phí 10.000 đồng" [ref=e114] [cursor=pointer]
            - generic [ref=e116]:
              - button "150.000 đ" [ref=e117] [cursor=pointer]
              - button "200.000 đ" [ref=e118] [cursor=pointer]
              - button "250.000 đ" [ref=e119] [cursor=pointer]
              - button "300.000 đ" [ref=e120] [cursor=pointer]
          - generic [ref=e121]:
            - heading "5 Ghi chú cho gia sư & Mục tiêu học tập" [level=2] [ref=e122]:
              - generic [ref=e123]: "5"
              - text: Ghi chú cho gia sư & Mục tiêu học tập
            - generic [ref=e124]: Mục tiêu học tập cụ thể *
            - textbox "Mục tiêu học tập cụ thể *" [ref=e125]:
              - /placeholder: Kiến thức cần củng cố, mục tiêu và điều bạn mong muốn ở gia sư...
          - generic [ref=e126]:
            - link "Hủy bỏ" [ref=e127] [cursor=pointer]:
              - /url: /learner/my-classes
            - 'button "Tiếp tục: Kiểm tra & Đăng tin" [ref=e128] [cursor=pointer]'
        - complementary [ref=e131]:
          - generic [ref=e132]:
            - generic [ref=e133]:
              - heading "Bản xem trước tin đăng" [level=2] [ref=e134]
              - generic [ref=e135]: DEMO
            - generic [ref=e136]:
              - generic [ref=e137]: Toán · Lớp 8
              - heading "Toán – Lớp 8" [level=3] [ref=e138]
              - list [ref=e139]:
                - listitem [ref=e140]: Quận 1, TP. Hồ Chí Minh
                - listitem [ref=e144]: Chưa chọn lịch học
                - listitem [ref=e148]: Không yêu cầu học thử
              - generic [ref=e151]:
                - generic [ref=e152]: Học phí cố định
                - strong [ref=e153]: 250.000 đ / buổi
          - generic [ref=e154]:
            - heading "Quy trình kết nối 3 bước" [level=2] [ref=e155]
            - list [ref=e156]:
              - listitem [ref=e157]:
                - strong [ref=e158]: Đăng tin tìm gia sư
                - generic [ref=e159]: Tin demo chờ kiểm duyệt trước khi mở ứng tuyển.
              - listitem [ref=e160]:
                - strong [ref=e161]: Xem hồ sơ ứng tuyển
                - generic [ref=e162]: So sánh thông tin đã có và chọn gia sư phù hợp.
              - listitem [ref=e163]:
                - strong [ref=e164]: Xác nhận lịch học
                - generic [ref=e165]: Theo dõi các buổi học được liên kết với lớp.
          - generic [ref=e166]:
            - heading "Thông tin minh bạch" [level=2] [ref=e170]
            - paragraph [ref=e171]: Chưa gửi tin tới API, chưa xác minh danh tính thật và chưa phát sinh thanh toán. Mã thao tác được giữ cho cùng nội dung khi thử lại.
            - link "Xem hướng dẫn & hỗ trợ" [ref=e172] [cursor=pointer]:
              - /url: /help
    - contentinfo [ref=e175]:
      - generic [ref=e176]:
        - generic [ref=e177]:
          - link "TN TutorNearMe Gia sư gần bạn" [ref=e178] [cursor=pointer]:
            - /url: /
            - generic [ref=e179]: TN
            - generic [ref=e180]:
              - strong [ref=e181]: TutorNearMe
              - generic [ref=e182]: Gia sư gần bạn
          - paragraph [ref=e183]: Kết nối người học và gia sư theo môn học, khu vực, lịch rảnh và mục tiêu.
        - generic [ref=e184]:
          - strong [ref=e185]: Người học
          - link "Dành cho người học" [ref=e186] [cursor=pointer]:
            - /url: /learner
          - link "Tìm gia sư" [ref=e187] [cursor=pointer]:
            - /url: /learner/search
          - link "Yêu cầu học" [ref=e188] [cursor=pointer]:
            - /url: /requests
        - generic [ref=e189]:
          - strong [ref=e190]: Gia sư
          - link "Trở thành gia sư" [ref=e191] [cursor=pointer]:
            - /url: /tutor
          - link "Không gian gia sư" [ref=e192] [cursor=pointer]:
            - /url: /tutor/dashboard
          - link "Cơ hội dạy" [ref=e193] [cursor=pointer]:
            - /url: /tutor/requests
        - generic [ref=e194]:
          - strong [ref=e195]: Khám phá
          - link "Trang chủ" [ref=e196] [cursor=pointer]:
            - /url: /
          - link "Admin demo" [ref=e197] [cursor=pointer]:
            - /url: /admin/dashboard
      - generic [ref=e198]: © 2026 TutorNearMe · Giao diện tương tác với dữ liệu minh họa.
  - complementary "Widget nhắn tin nhanh" [ref=e199]:
    - button "Mở cửa sổ trò chuyện" [ref=e200] [cursor=pointer]:
      - generic [ref=e203]: "1"
```

# Test source

```ts
  1  | import { test, expect } from '@playwright/test';
  2  | import { resetDemo, login } from './demoHelpers.js';
  3  | test('UI-COMP-S02 mobile chat launcher does not cover the post-class primary action', async ({ page }) => {
  4  |   await resetDemo(page);
  5  |   await page.setViewportSize({ width: 390, height: 900 });
  6  |   await login(page, 'minhanh', '/learner/post-class');
  7  |   const primary = page.getByRole('button', { name: /Tiếp tục/ });
  8  |   await primary.scrollIntoViewIfNeeded();
  9  |   await expect(primary).toBeVisible();
  10 |   const usable = await primary.evaluate(button => {
  11 |     const r = button.getBoundingClientRect();
  12 |     return [.15, .5, .85, .97].every(fraction => [.15, .5, .85].every(vertical => {
  13 |       const hit = document.elementFromPoint(r.left + r.width * fraction, r.top + r.height * vertical);
  14 |       return hit === button || button.contains(hit);
  15 |     }));
  16 |   });
  17 |   expect(usable, 'Every section of the primary action should accept its own clicks, including the right edge').toBe(true);
  18 | });
  19 | 
  20 | test('UI-COMP-S02 mobile chat launcher avoids controls while scrolling the form', async ({ page }, testInfo) => {
  21 |   await resetDemo(page); await page.setViewportSize({ width:390, height:844 });
  22 |   await login(page,'minhanh','/learner/post-class');
  23 |   for (const selector of ['#class-subject','#class-budget']) {
  24 |     const control=page.locator(selector); await control.scrollIntoViewIfNeeded();
  25 |     await expect.poll(() => control.evaluate(node => {
  26 |       const r=node.getBoundingClientRect();
  27 |       return [.15,.5,.85].every(horizontal => {
  28 |         const hit=document.elementFromPoint(r.left+r.width*horizontal,r.top+r.height/2);
  29 |         return hit===node||node.contains(hit);
  30 |       });
  31 |     })).toBe(true);
  32 |     await page.screenshot({path:testInfo.outputPath(selector.slice(1)+'-launcher.png')});
  33 |   }
  34 |   await expect(page.getByRole('heading',{name:/Mức học phí cố định đề xuất/})).toBeVisible();
  35 | });
  36 | 
  37 | test('UI-COMP-S02 mobile chat launcher does not obstruct footer navigation', async ({ page }) => {
  38 |   await resetDemo(page);
  39 |   await page.setViewportSize({ width: 390, height: 844 });
  40 |   await login(page, 'minhanh', '/learner/post-class');
  41 |   const link = page.getByRole('contentinfo').getByRole('link', { name: 'Không gian gia sư', exact: true });
> 42 |   await link.scrollIntoViewIfNeeded();
     |              ^ Error: locator.scrollIntoViewIfNeeded: Element is not attached to the DOM
  43 |   await expect.poll(() => link.evaluate(element => {
  44 |     const r = element.getBoundingClientRect();
  45 |     return [.15, .5, .85].every(horizontal => {
  46 |       const hit = document.elementFromPoint(r.left + r.width * horizontal, r.top + r.height / 2);
  47 |       return hit === element || element.contains(hit);
  48 |     });
  49 |   })).toBe(true);
  50 | });
  51 | 
  52 | for (const height of [844, 900]) {
  53 |   test(`UI-COMP-S02 chat launcher leaves Tutor wallet explanation readable at 390x${height}`, async ({ page }, testInfo) => {
  54 |     await resetDemo(page);
  55 |     await page.setViewportSize({ width: 390, height });
  56 |     await login(page, 'giabao', '/tutor/wallet');
  57 |     await page.evaluate(() => document.fonts.ready);
  58 |     const explanation = page.getByText(/^Bao gồm thù lao các buổi dạy đã hoàn tất/);
  59 |     const launcher = page.getByRole('button', { name: 'Mở cửa sổ trò chuyện' });
  60 |     await expect(explanation).toBeVisible();
  61 |     await expect.poll(async () => {
  62 |       const text = await explanation.boundingBox(); const button = await launcher.boundingBox();
  63 |       return text.x < button.x + button.width && text.x + text.width > button.x
  64 |         && text.y < button.y + button.height && text.y + text.height > button.y;
  65 |     }, { message: 'Chat launcher must not cover the visible wallet explanation' }).toBe(false);
  66 |     const feeBadge = page.getByText('Thù lao đã ghi nhận sau phí nền tảng TutorNearMe', { exact: true });
  67 |     await expect.poll(async () => {
  68 |       const badge = await feeBadge.boundingBox(); const button = await launcher.boundingBox();
  69 |       return badge.x < button.x + button.width && badge.x + badge.width > button.x
  70 |         && badge.y < button.y + button.height && badge.y + badge.height > button.y;
  71 |     }, { message: 'Chat launcher must leave the entire fee explanation badge unobscured' }).toBe(false);
  72 |     await page.screenshot({ path: testInfo.outputPath('wallet-launcher.png') });
  73 |   });
  74 | }
  75 | 
```