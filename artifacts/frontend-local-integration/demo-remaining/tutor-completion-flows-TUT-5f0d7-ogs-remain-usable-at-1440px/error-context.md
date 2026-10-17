# Instructions

- Following Playwright test failed.
- Explain why, be concise, respect Playwright best practices.
- Provide a snippet of code with the fix, if possible.

# Test info

- Name: tutor-completion-flows.spec.js >> TUTOR-QA all connected Tutor screens and dialogs remain usable at 1440px
- Location: tests\e2e\tutor-completion-flows.spec.js:95:36

# Error details

```
Error: expect(locator).toBeVisible() failed

Locator: getByRole('dialog').getByLabel('Số tài khoản ngân hàng:')
Expected: visible
Timeout: 5000ms
Error: element(s) not found

Call log:
  - Expect "toBeVisible" getByRole('dialog').getByLabel('Số tài khoản ngân hàng:') with timeout 5000ms
  - waiting for getByRole('dialog').getByLabel('Số tài khoản ngân hàng:')

```

```yaml
- banner:
  - link "TutorNearMe Cổng Gia Sư":
    - /url: /tutor/dashboard
  - navigation "Điều hướng chính cổng gia sư":
    - link "Bàn làm việc":
      - /url: /tutor/dashboard
    - link "Tìm lớp mới":
      - /url: /tutor/find-students
    - link "Lớp dạy":
      - /url: /tutor/classes
    - link "Thời khóa biểu":
      - /url: /tutor/timetable
    - link "Ví thu nhập":
      - /url: /tutor/wallet
    - link "Tin nhắn":
      - /url: /messages
  - button "Chuyển sang Học viên" [disabled]
  - button "Thông báo": "1"
  - link "Ảnh đại diện của Trần Gia Bảo giabao":
    - /url: /tutor/profile
    - img "Ảnh đại diện của Trần Gia Bảo"
    - text: giabao
  - button "Đăng xuất"
- main:
  - navigation "Đường dẫn trang":
    - link "Bàn làm việc":
      - /url: /tutor/dashboard
    - text: Ví & Thu nhập
  - heading "Ví & Thu nhập" [level=1]
  - paragraph: Theo dõi thu nhập giảng dạy, đối soát học phí và lịch sử giao dịch.
  - button "Ví & Số dư"
  - button "Phân tích thu nhập"
  - text: "[API: /api/wallet/me] [PAYOUT: DEMO SIMULATION]"
  - paragraph: Dữ liệu mô phỏng trong trình duyệt. Rút tiền, đối soát và giải ngân chưa kết nối thanh toán thật.
  - paragraph: Số dư khả dụng Demo
  - strong: 1.250.000 đ
  - text: Số dư khả dụng từ sổ cái. TEST MONEY — NO REAL VALUE.
  - button "Rút tiền về STK Ngân hàng"
  - paragraph: Tạm giữ đối soát Chờ đối soát
  - strong: 0 đ
  - text: Số tiền đang được ghi nhận tạm giữ; không tự tạo giao dịch. Chính sách giải ngân production đang chờ duyệt.
  - paragraph: Thu nhập đã ghi nhận
  - strong: 506.000 đ
  - text: Thực nhận 90% sau phí sàn 10%. Giao dịch cũ giữ nguyên mức phí đã ghi nhận.
  - heading "Biến động thu nhập 6 tháng gần nhất" [level=2]
  - paragraph: Tổng thu nhập được ghi nhận trong ví demo mỗi tháng.
  - text: Thực nhận ví
  - img "Thu nhập theo tháng từ lịch sử ví demo": T5 0 đ T6 0 đ T7 0 đ T8 0 đ T9 396.000 đ T10 110.000 đ
  - text: Biểu đồ dùng lịch sử hiện có, không giả lập tỷ lệ tăng trưởng.
  - heading "Lịch sử giao dịch & đối soát" [level=2]
  - paragraph: Theo dõi từng khoản thu nhập và yêu cầu rút tiền.
  - group "Lọc lịch sử giao dịch":
    - button "Tất cả" [pressed]
    - button "Thù lao dạy"
    - button "Đền bù hủy lịch"
    - button "Rút tiền"
  - list:
    - listitem:
      - strong: Hoàn thành buổi dạy
      - paragraph: Thù lao buổi dạy Toán 8 hoàn tất (440.000đ trừ 10% phí sàn)
      - text: 20:00:00 30/9/2026
      - strong: +396.000 đ
      - text: Đã ghi nhận
    - listitem:
      - strong: Đền bù hủy lịch (demo)
      - paragraph: Đền bù học viên hủy lịch sát giờ (50% học phí 220.000đ)
      - text: 18:00:00 3/10/2026
      - strong: +110.000 đ
      - text: Đã ghi nhận
  - complementary:
    - heading "Tài khoản nhận tiền" [level=2]
    - text: Vietcombank
    - strong: •••• 5678
    - text: TRAN GIA BAO
    - paragraph: Thông tin hiển thị từ yêu cầu rút demo gần nhất; không phải xác nhận liên kết ngân hàng.
    - button "Tạo yêu cầu rút tiền demo"
    - heading "Đối soát minh bạch" [level=2]
    - paragraph: Học phí cố định theo lớp. Không thương lượng giá hoặc thay đổi khoản phí đã được ghi nhận.
    - paragraph: Hoàn tiền, đền bù và settlement production đang chờ chính sách được duyệt. Bản demo không thực hiện giao dịch ngân hàng.
    - heading "Cần trợ giúp?" [level=2]
    - paragraph: Kiểm tra chi tiết lịch sử và yêu cầu rút demo trước khi liên hệ hỗ trợ.
    - link "Trung tâm hỗ trợ →":
      - /url: /help
- contentinfo:
  - link "TutorNearMe":
    - /url: /tutor/dashboard
  - paragraph: Nền tảng kết nối học viên và gia sư.
  - navigation "Liên kết hỗ trợ gia sư":
    - link "Trợ giúp & an toàn":
      - /url: /help
    - link "Hồ sơ gia sư":
      - /url: /tutor/profile
    - link "Yêu cầu học":
      - /url: /tutor/requests
    - link "Thu nhập":
      - /url: /tutor/income
  - text: Bản demo giao diện · Dữ liệu lưu trên trình duyệt
- complementary "Widget nhắn tin nhanh":
  - button "Mở cửa sổ trò chuyện"
- dialog "Rút tiền về tài khoản ngân hàng":
  - heading "Rút tiền về tài khoản ngân hàng" [level=2]
  - button "Đóng cửa sổ"
  - paragraph: Chỉ tạo yêu cầu mô phỏng; không chuyển tiền thật.
  - text: "Ngân hàng nhận tiền:"
  - combobox "Ngân hàng nhận tiền:":
    - option "Vietcombank" [selected]
    - option "MBBank (Quân Đội)"
    - option "Techcombank"
    - option "ACB (Á Châu)"
    - option "VPBank"
    - option "BIDV"
    - option "VietinBank"
    - option "TPBank"
    - option "HDBank"
    - option "Sacombank"
  - text: "Số tài khoản ngân hàng *:"
  - textbox "Số tài khoản ngân hàng *:":
    - /placeholder: "Ví dụ: 190382910283"
  - text: "Tên chủ tài khoản (in hoa không dấu) *:"
  - textbox "Tên chủ tài khoản (in hoa không dấu) *:":
    - /placeholder: TRAN GIA BAO
  - text: "Số tiền muốn rút (VNĐ) *:"
  - spinbutton "Số tiền muốn rút (VNĐ) *:": "1250000"
  - text: "Tối đa có thể rút: 1.250.000 đ"
  - button "Hủy"
  - button "Xác nhận rút tiền demo"
```

# Test source

```ts
  20  |   await expect(page.locator('main')).toContainText(/hỗ trợ/i);
  21  | });
  22  | 
  23  | test('TUTOR-FLOW Wallet fee labels follow the same earned tier as bidding',async({page})=>{
  24  |   const state=createDemoState(fixedTime);const profile=state.profiles.find(p=>p.id==='quoc-bao');
  25  |   profile.rating=4.9;profile.punctualityRate=99;
  26  |   const count=state.lessons.filter(l=>l.tutorId===profile.id&&l.status==='completed').length;
  27  |   for(let i=count;i<30;i++)state.lessons.push({id:`test-tier-${i}`,tutorId:profile.id,status:'completed',date:'2026-09-01'});
  28  |   await resetDemo(page,{state});await login(page,'giabao','/tutor/wallet');
  29  |   await expect(page.locator('main')).toContainText('7%');
  30  |   await expect(page.locator('main')).toContainText('93%');
  31  | });
  32  | 
  33  | test('TUTOR-FLOW share trip opens a functional local demo view and stays within mobile bounds', async ({ page }) => {
  34  |   await page.setViewportSize({width:390,height:844});
  35  |   await resetDemo(page); await login(page,'giabao','/tutor/timetable');
  36  |   await page.getByRole('button',{name:'Chia sẻ buổi dạy',exact:true}).first().click();
  37  |   const dialog=page.getByRole('dialog',{name:'Chia sẻ hành trình dạy học cho người thân'});
  38  |   const link=dialog.getByLabel('Liên kết demo buổi dạy');
  39  |   await expect(link).toHaveValue(/\/safety\/trip\?lesson=/);
  40  |   const box=await dialog.boundingBox(); const copy=await dialog.getByRole('button',{name:'Sao chép',exact:true}).boundingBox();
  41  |   expect(copy.x+copy.width).toBeLessThanOrEqual(box.x+box.width);
  42  |   await dialog.getByRole('link',{name:'Xem hành trình demo'}).click();
  43  |   await expect(page.getByRole('heading',{name:'Hành trình buổi dạy demo'})).toBeVisible();
  44  |   await expect(page.locator('main')).toContainText(/không.*GPS/i);
  45  | });
  46  | 
  47  | test('TUTOR-FLOW onboarding checklist and two student card images persist', async ({page})=>{
  48  |   await resetDemo(page); await login(page,'giabao','/tutor/profile');
  49  |   const image={name:'student-card.png',mimeType:'image/png',buffer:Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+j5ZkAAAAASUVORK5CYII=','base64')};
  50  |   await page.getByLabel('Ảnh mặt trước thẻ sinh viên').setInputFiles(image);
  51  |   await page.getByLabel('Ảnh mặt sau thẻ sinh viên').setInputFiles({...image,name:'student-card-back.png'});
  52  |   await page.getByRole('button',{name:'Gửi hồ sơ xác minh demo'}).click();
  53  |   await expect(page.getByRole('status')).toContainText('chờ Admin');
  54  |   await page.reload();
  55  |   await expect(page.getByRole('img',{name:'Mặt trước thẻ sinh viên'})).toBeVisible();
  56  |   await expect(page.getByRole('img',{name:'Mặt sau thẻ sinh viên'})).toBeVisible();
  57  |   await page.goto('/tutor/dashboard');
  58  |   await expect(page.getByLabel('Checklist hồ sơ gia sư')).toContainText('6/6');
  59  | });
  60  | 
  61  | test('TUTOR-FLOW pending application can be withdrawn and remains withdrawn on reload',async({page})=>{
  62  |   await resetDemo(page); await login(page,'giabao','/tutor/find-students');
  63  |   await page.getByRole('tab',{name:/Đơn ứng tuyển của tôi/}).click();
  64  |   const card=page.locator('.my-proposal-card').first();
  65  |   await card.getByRole('button',{name:'Rút đơn ứng tuyển'}).click();
  66  |   await expect(card).toContainText('Đã rút đơn'); await page.reload();
  67  |   await page.getByRole('tab',{name:/Đơn ứng tuyển của tôi/}).click();
  68  |   await expect(page.locator('.my-proposal-card').first()).toContainText('Đã rút đơn');
  69  | });
  70  | 
  71  | test('TUTOR-FLOW lesson progress, material and learner review persist through the shared domain',async({page})=>{
  72  |   const state=createDemoState(fixedTime);const lesson=state.lessons.find(l=>l.id==='seed-0');
  73  |   // Isolate learning/review behavior with the existing canonical learner identity.
  74  |   // Historical/operational lessons without learnerId cannot receive a review.
  75  |   const learner=state.users.find(u=>u.id==='demo-learner');
  76  |   lesson.learnerId=learner.id; lesson.learner=learner.fullName;
  77  |   await resetDemo(page,{state}); await login(page,'giabao','/tutor/timetable');
  78  |   await page.getByRole('button',{name:new RegExp(`${lesson.subject}.*${lesson.learner}`)}).click();
  79  |   const dialog=page.getByRole('dialog',{name:'Chi tiết lớp học'});
  80  |   await dialog.getByLabel('Nhận xét tiến độ buổi học').fill('Đã nắm chắc nội dung; luyện thêm bài tập.');
  81  |   await dialog.getByLabel('Tài liệu và bài tập buổi học').setInputFiles({name:'lesson.txt',mimeType:'text/plain',buffer:Buffer.from('Demo lesson material')});
  82  |   await dialog.getByRole('button',{name:'Lưu tiến độ và tài liệu'}).click();
  83  |   await expect(dialog.getByRole('link',{name:'lesson.txt'})).toBeVisible();
  84  |   await dialog.getByRole('button',{name:'Đánh dấu hoàn tất'}).click();
  85  |   await dialog.getByLabel('Đánh giá người học').selectOption('5');
  86  |   await dialog.getByLabel('Nhận xét về người học').fill('Người học tích cực và đúng giờ.');
  87  |   await dialog.getByRole('button',{name:'Gửi đánh giá người học'}).click();
  88  |   await expect(dialog).toContainText('Đã lưu đánh giá người học');
  89  |   const runtime=await page.evaluate(key=>JSON.parse(localStorage.getItem(key)),DOMAIN_STORAGE_KEY);
  90  |   const saved=runtime.lessons.find(l=>l.id===lesson.id);
  91  |   expect(saved.progress).toContain('Đã nắm chắc');expect(saved.materials[0].name).toBe('lesson.txt');
  92  |   expect(runtime.twoWayReviews.some(r=>r.lessonId===lesson.id)).toBe(true);
  93  | });
  94  | 
  95  | for(const width of [1440,1024,390])test(`TUTOR-QA all connected Tutor screens and dialogs remain usable at ${width}px`,async({page})=>{
  96  |   const errors=[];page.on('pageerror',error=>errors.push(String(error)));
  97  |   await page.setViewportSize({width,height:900});await resetDemo(page);await login(page,'giabao','/tutor/dashboard');
  98  |   for(const path of ['dashboard','profile','timetable','find-students','requests','requests/req-1','income','wallet']){
  99  |     await page.goto(`/tutor/${path}`);await page.evaluate(()=>document.fonts.ready);
  100 |     await expect(page.getByRole('heading',{level:1})).toBeVisible();
  101 |     expect(await page.evaluate(()=>document.documentElement.scrollWidth),path).toBeLessThanOrEqual(width);
  102 |     await page.screenshot({path:`playwright-report/completion-tutor/qa/${width}-${path.replaceAll('/','-')}.png`,fullPage:true});
  103 |     if(path==='timetable'){
  104 |       const timelines=page.locator('.weekly-timeline-scroll');await expect(timelines).toHaveCount(1);
  105 |       for(const timeline of await timelines.all()){
  106 |         await timeline.evaluate(el=>{el.scrollTop=el.scrollHeight;el.scrollLeft=el.scrollWidth;});
  107 |         expect(await timeline.evaluate(el=>Math.abs(el.scrollHeight-el.clientHeight-el.scrollTop))).toBeLessThanOrEqual(1);
  108 |       }
  109 |       await page.screenshot({path:`playwright-report/completion-tutor/qa/${width}-timetable-end.png`,fullPage:true});
  110 |       await page.getByRole('button',{name:'Chia sẻ buổi dạy',exact:true}).first().click();
  111 |       const dialog=page.getByRole('dialog');const bounds=await dialog.boundingBox();
  112 |       expect(bounds.x).toBeGreaterThanOrEqual(0);expect(bounds.x+bounds.width).toBeLessThanOrEqual(width);
  113 |       const heading=await dialog.getByRole('heading',{level:2}).boundingBox();const close=await dialog.getByRole('button',{name:'Đóng cửa sổ'}).boundingBox();
  114 |       expect(heading.x+heading.width,'Share title must not extend under close target').toBeLessThanOrEqual(close.x);
  115 |       await page.screenshot({path:`playwright-report/completion-tutor/qa/${width}-share-modal.png`});
  116 |       await page.keyboard.press('Escape');await expect(dialog).toHaveCount(0);
  117 |     }
  118 |     if(path==='wallet'){
  119 |       await page.getByRole('button',{name:'Rút tiền về STK Ngân hàng',exact:true}).click();
> 120 |       const dialog=page.getByRole('dialog');await expect(dialog.getByLabel('Số tài khoản ngân hàng:')).toBeVisible();
      |                                                                                                        ^ Error: expect(locator).toBeVisible() failed
  121 |       const bounds=await dialog.boundingBox();expect(bounds.x+bounds.width).toBeLessThanOrEqual(width);
  122 |       const heading=await dialog.getByRole('heading',{level:2}).boundingBox();const close=await dialog.getByRole('button',{name:'Đóng cửa sổ'}).boundingBox();
  123 |       expect(heading.x+heading.width,'Modal title must not extend under close target').toBeLessThanOrEqual(close.x);
  124 |       await page.screenshot({path:`playwright-report/completion-tutor/qa/${width}-payout-modal.png`});
  125 |       await page.keyboard.press('Escape');await expect(dialog).toHaveCount(0);
  126 |     }
  127 |   }
  128 |   expect(errors).toEqual([]);
  129 | });
  130 | 
```