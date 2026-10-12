# Instructions

- Following Playwright test failed.
- Explain why, be concise, respect Playwright best practices.
- Provide a snippet of code with the fix, if possible.

# Test info

- Name: master-core-journey.spec.js >> MASTER-CORE UI post → moderation → application → private offer → deposit → lessons → settlement → payout
- Location: tests\e2e\master-core-journey.spec.js:10:1

# Error details

```
Error: expect(locator).toBeVisible() failed

Locator: locator('.lesson-card').filter({ hasText: 'Thứ 3, 06/10' }).filter({ hasText: '18:00 – 18:45' }).filter({ hasText: 'Tiếng Anh' })
Expected: visible
Timeout: 5000ms
Error: element(s) not found

Call log:
  - Expect "toBeVisible" locator('.lesson-card').filter({ hasText: 'Thứ 3, 06/10' }).filter({ hasText: '18:00 – 18:45' }).filter({ hasText: 'Tiếng Anh' }) with timeout 5000ms
  - waiting for locator('.lesson-card').filter({ hasText: 'Thứ 3, 06/10' }).filter({ hasText: '18:00 – 18:45' }).filter({ hasText: 'Tiếng Anh' })

```

```yaml
- link "Chuyển đến nội dung chính":
  - /url: "#main-content"
- banner:
  - link "TutorNearMe — trang chủ":
    - /url: /
    - text: TutorNearMe
  - navigation "Điều hướng người học":
    - link "Tìm gia sư":
      - /url: /learner/search
    - link "Lớp học":
      - /url: /learner/my-classes
    - link "Thời khóa biểu":
      - /url: /learner/schedule
    - link "Ví của tôi":
      - /url: /learner/wallet
    - link "Tin nhắn":
      - /url: /messages
  - button "Thông báo": "1"
  - link "Đăng tin tìm lớp":
    - /url: /learner/post-class
  - link "Hồ sơ Nguyễn Minh Anh":
    - /url: /learner/dashboard
    - img "Ảnh đại diện của Nguyễn Minh Anh"
  - button "Mở menu"
- main:
  - text: LỊCH HỌC & LỚP TRỰC TUYẾN
  - heading "Thời khóa biểu tuần này" [level=1]
  - paragraph: Theo dõi lịch học, tài liệu và tiến độ của bạn. Phòng học và thanh toán hiện là demo.
  - button "Danh sách"
  - button "Lịch tuần"
  - strong: "2"
  - text: Buổi học tuần này
  - strong: "2"
  - text: Buổi học sắp tới
  - strong: "5"
  - text: Buổi đã hoàn tất
  - strong: "0"
  - text: Buổi có tài liệu
  - strong: Chủ động lịch học, theo dõi đúng buổi
  - paragraph: Chọn một buổi trong lịch để xem tiến độ, tài liệu và các thao tác demo liên quan.
  - button "Tuần trước"
  - text: "Tuần: 5/10/2026 – 11/10/2026"
  - button "Tuần sau"
  - region "Thời khóa biểu của bạn, cuộn ngang và dọc để xem đầy đủ":
    - text: Giờ
    - strong: Thứ 2
    - text: 05-10
    - strong: Thứ 3
    - text: 06-10
    - strong: Thứ 4
    - text: 07-10
    - strong: Thứ 5
    - text: 08-10
    - strong: Thứ 6
    - text: 09-10
    - strong: Thứ 7
    - text: 10-10
    - strong: CN
    - text: 11-10 06:00
    - button "Mở chi tiết 06:00"
    - text: 07:00
    - button "Mở chi tiết 07:00"
    - text: 08:00
    - button "Mở chi tiết 08:00"
    - text: 09:00
    - button "Mở chi tiết 09:00"
    - text: 10:00
    - button "Mở chi tiết 10:00"
    - text: 11:00
    - button "Mở chi tiết 11:00"
    - text: 12:00
    - button "Mở chi tiết 12:00"
    - text: 13:00
    - button "Mở chi tiết 13:00"
    - text: 14:00
    - button "Mở chi tiết 14:00"
    - text: 15:00
    - button "Mở chi tiết 15:00"
    - text: 16:00
    - button "Mở chi tiết 16:00"
    - text: 17:00
    - button "Mở chi tiết 17:00"
    - text: 18:00
    - button "Mở chi tiết 18:00"
    - text: 19:00
    - button "Mở chi tiết 19:00"
    - text: 20:00
    - button "Mở chi tiết 20:00"
    - text: 21:00
    - button "Mở chi tiết 21:00"
    - text: 22:00
    - button "Mở chi tiết 22:00"
    - text: 23:00
    - button "Mở chi tiết 23:00"
    - text: 24:00
    - button "Tiếng Anh Trần Gia Bảo · Đã lên lịch 2026-10-06 18:00–18:45":
      - text: 18:00
      - strong: Tiếng Anh
      - text: 18:45
    - button "Tiếng Anh Trần Gia Bảo · Đã lên lịch 2026-10-06 18:45–19:30":
      - text: 18:45
      - strong: Tiếng Anh
      - text: 19:30
  - heading "Buổi học sắp tới" [level=2]
  - button "Tiếng Anh Thứ 3, 06/10 · 18:00–18:45":
    - strong: Tiếng Anh
    - text: Thứ 3, 06/10 · 18:00–18:45
  - button "Tiếng Anh Thứ 3, 06/10 · 18:45–19:30":
    - strong: Tiếng Anh
    - text: Thứ 3, 06/10 · 18:45–19:30
  - heading "Chủ động việc học mỗi ngày" [level=2]
  - paragraph: Mở từng buổi học để xem tài liệu, nộp bài và theo dõi nhận xét từ gia sư.
  - button "Xem tất cả buổi học"
- complementary "Widget nhắn tin nhanh":
  - button "Mở cửa sổ trò chuyện": "1"
```

# Test source

```ts
  41  |     await page.locator('#class-goal').fill(goal);
  42  |     await confirmLearnerPost(page);
  43  |     await expect(page.locator('main')).toContainText('Chờ kiểm duyệt');
  44  |   });
  45  | 
  46  |   const created = (await readState(page)).classPosts.find(post => post.learningGoal === goal);
  47  |   expect(created).toMatchObject({ learnerId: learner.id, subject: profile.subjects[0], moderationStatus: 'pending' });
  48  |   expect(created.proposals).toEqual(sessions);
  49  | 
  50  |   await test.step('Admin approves the new post and Tutor submits an application', async () => {
  51  |     await logout(page);
  52  |     await login(page, tutor.username, '/tutor/find-students');
  53  |     await expect(page.locator('.tutor-find__class').filter({ hasText: goal })).toHaveCount(0);
  54  |     await logout(page);
  55  |     await login(page, admin.username, '/admin/classes');
  56  |     await page.getByRole('button', { name: 'Chờ kiểm duyệt', exact: true }).click();
  57  |     const row = page.locator('tbody tr').filter({ hasText: profile.subjects[0] }).filter({ hasText: exemplar.grade });
  58  |     await expect(row).toHaveCount(1);
  59  |     await row.getByRole('button', { name: 'Duyệt hiển thị', exact: true }).click();
  60  |     await expect.poll(async () => (await readState(page)).classPosts.find(post => post.id === created.id).moderationStatus).toBe('approved');
  61  |     await logout(page);
  62  |     await login(page, tutor.username, '/tutor/find-students');
  63  |     const card = page.locator('.tutor-find__class').filter({ hasText: goal });
  64  |     await expect(card).toBeVisible();
  65  |     await card.getByRole('button', { name: 'Ứng tuyển nhận lớp', exact: true }).click();
  66  |     await page.getByLabel('Học phí đề xuất của bạn (VNĐ / buổi học) *').fill(String(profile.price));
  67  |     await page.getByLabel('Lời nhắn gửi phụ huynh & Giới thiệu phương pháp dạy *').fill(`Kiểm thử ứng tuyển: ${profile.intro}`);
  68  |     await page.getByRole('button', { name: 'Gửi hồ sơ ứng tuyển', exact: true }).click();
  69  |     await expect(page.getByRole('dialog')).toHaveCount(0);
  70  |   });
  71  | 
  72  |   const application = (await readState(page)).proposals.find(item => item.classPostId === created.id && item.tutorId === tutor.id);
  73  |   expect(application).toBeTruthy();
  74  | 
  75  |   await test.step('Learner selects that Tutor without booking early and sends a private message', async () => {
  76  |     await logout(page);
  77  |     await login(page, learner.username, '/learner/my-classes');
  78  |     const card = page.locator('.learner-owned-card').filter({ hasText: goal });
  79  |     await card.getByRole('button', { name: /hồ sơ ứng tuyển/ }).click();
  80  |     const candidate = page.locator('.learner-application').filter({ hasText: profile.name });
  81  |     await candidate.getByRole('button', { name: 'Chọn gia sư này', exact: true }).click();
  82  |     await expect(card).toContainText('Đã chọn · Chờ chốt lớp demo');
  83  |     const selected = await readState(page);
  84  |     expect(selected.classPosts.find(post => post.id === created.id)).toMatchObject({ status: 'awaiting_deposit', selectedProposalId: application.id });
  85  |     expect(selected.lessons.map(lesson => lesson.id)).toEqual(seed.lessons.map(lesson => lesson.id));
  86  |     expect(selected.wallets[learner.id].availableBalance).toBe(seed.wallets[learner.id].availableBalance);
  87  |     await page.getByRole('link', { name: 'Mở hội thoại demo', exact: true }).click();
  88  |     await expect(page).toHaveURL(/\/messages\?thread=/);
  89  |     await page.getByLabel('Nội dung tin nhắn', { exact: true }).fill('Tin nhắn kiểm thử riêng: xác nhận hai buổi học đã chọn.');
  90  |     await page.getByRole('button', { name: 'Gửi', exact: true }).click();
  91  |     await expect(page.locator('.chat-messages-stream')).toContainText('Tin nhắn kiểm thử riêng');
  92  |   });
  93  | 
  94  |   const thread = (await readState(page)).chatThreads.find(item => item.classPostId === created.id);
  95  |   expect(thread.participants.slice().sort()).toEqual([learner.id, tutor.id].sort());
  96  |   const threadRoute = `/messages?thread=${encodeURIComponent(thread.id)}`;
  97  | 
  98  |   await test.step('Tutor reads the same private message and sends a concrete two-session offer', async () => {
  99  |     await page.goto('/learner/my-classes'); await logout(page);
  100 |     await login(page, tutor.username, '/tutor/dashboard');
  101 |     await page.goto(threadRoute);
  102 |     await expect(page.locator('.chat-messages-stream')).toContainText('Tin nhắn kiểm thử riêng');
  103 |     await page.getByRole('button', { name: 'Gửi Đề xuất Học phí', exact: true }).first().click();
  104 |     await page.getByLabel('Môn học', { exact: true }).fill(profile.subjects[0]);
  105 |     await page.getByLabel('Khối lớp / Trình độ').fill(exemplar.grade);
  106 |     await page.getByLabel('Số buổi học', { exact: true }).fill('2');
  107 |     await page.getByLabel('Học phí / buổi (VNĐ)').fill(String(profile.price));
  108 |     await page.getByLabel('Lịch học dự kiến').fill(sessions.map(proposalLabel).join(' · '));
  109 |     for (const session of sessions) await page.getByRole('dialog').getByRole('checkbox', { name: proposalLabel(session), exact: true }).check();
  110 |     await page.getByRole('button', { name: 'Xác nhận gửi đề xuất', exact: true }).click();
  111 |     await expect(page.getByRole('dialog')).toHaveCount(0);
  112 |   });
  113 | 
  114 |   const sent = (await readState(page)).messages.find(message => message.threadId === thread.id && message.type === 'custom_offer');
  115 |   expect(sent.offerData.proposals).toEqual(sessions);
  116 |   const beforeDeposit = await readState(page);
  117 |   await test.step('Learner deposits from existing balance and both roles share exact Request/Lesson/Escrow IDs', async () => {
  118 |     await page.goto('/tutor/dashboard'); await logout(page);
  119 |     await login(page, learner.username, '/learner/my-classes'); await page.goto(threadRoute);
  120 |     const offer = page.getByTestId('custom-offer-card');
  121 |     await expect(offer).toHaveCount(1);
  122 |     await offer.getByRole('button', { name: 'Đồng ý & Đặt cọc ngay', exact: true }).click();
  123 |     await page.getByRole('button', { name: 'Xác nhận đặt cọc', exact: true }).click();
  124 |     await expect(offer.locator('[data-status="accepted"]')).toBeVisible();
  125 |   });
  126 |   const paid = await readState(page);
  127 |   const request = paid.requests.find(item => item.threadId === thread.id);
  128 |   const booked = paid.lessons.filter(lesson => lesson.requestId === request.id);
  129 |   const escrow = paid.escrowTransactions.find(item => item.id === request.escrowId);
  130 |   expect(booked).toHaveLength(2);
  131 |   expect(escrow.lessonIds).toEqual(booked.map(lesson => lesson.id));
  132 |   expect(request).toMatchObject({ learnerId: learner.id, tutorId: profile.id, classPostId: created.id, status: 'accepted', sessionFee: profile.price });
  133 |   expect(paid.classPosts.find(post => post.id === created.id)).toMatchObject({ status: 'matched', requestId: request.id, escrowId: escrow.id });
  134 |   expect(paid.proposals.find(item => item.id === application.id).status).toBe('matched');
  135 |   expect(escrow).toMatchObject({ learnerId: learner.id, tutorId: tutor.id, amount: profile.price * 2, status: 'held' });
  136 |   expect(paid.wallets[learner.id].availableBalance).toBe(beforeDeposit.wallets[learner.id].availableBalance - escrow.amount);
  137 |   for (const lesson of booked) expect(lesson).toMatchObject({ learnerId: learner.id, tutorId: profile.id, sessionFee: profile.price, escrowId: escrow.id, status: 'confirmed' });
  138 | 
  139 |   await test.step('Tutor completes those same Lesson IDs and receives only their linked allocation', async () => {
  140 |     await page.goto('/learner/schedule');
> 141 |     for (const lesson of booked) await expect(page.locator('.lesson-card').filter({ hasText: shortDate(lesson.date) }).filter({ hasText: `${timeLabel(lesson.start)} – ${timeLabel(lesson.end)}` }).filter({ hasText: lesson.subject })).toBeVisible();
      |                                                                                                                                                                                                                                          ^ Error: expect(locator).toBeVisible() failed
  142 |     await logout(page); await login(page, tutor.username, '/tutor/timetable');
  143 |     for (const lesson of booked) {
  144 |       const blockName = `${lesson.subject} ${learner.fullName} ${lesson.date} ${timeLabel(lesson.start)}–${timeLabel(lesson.end)}`;
  145 |       await page.getByRole('button', { name: blockName, exact: true }).click();
  146 |       await expect(page.getByRole('dialog')).toContainText(profile.price.toLocaleString('vi-VN'));
  147 |       await page.getByRole('button', { name: 'Đánh dấu hoàn tất', exact: true }).click();
  148 |       await expect(page.getByRole('dialog')).toContainText('Đã đánh dấu hoàn tất');
  149 |       await page.keyboard.press('Escape');
  150 |       await expect(page.getByRole('dialog')).toHaveCount(0);
  151 |       await expect.poll(async () => (await readState(page)).lessons.find(item => item.id === lesson.id).status).toBe('completed');
  152 |     }
  153 |   });
  154 |   const completed = await readState(page);
  155 |   const settled = completed.escrowTransactions.find(item => item.id === escrow.id);
  156 |   expect(settled.status).toBe('disbursed');
  157 |   expect(settled.settlements.map(item => item.lessonId)).toEqual(booked.map(lesson => lesson.id));
  158 |   expect(settled.settlements.reduce((sum, item) => sum + item.amount, 0)).toBe(escrow.amount);
  159 |   const net = escrow.amount * (1 - escrow.platformFeePercent / 100);
  160 |   expect(completed.wallets[tutor.id].availableBalance).toBe(paid.wallets[tutor.id].availableBalance + net);
  161 |   expect(completed.escrowTransactions.filter(item => item.id !== escrow.id)).toEqual(paid.escrowTransactions.filter(item => item.id !== escrow.id));
  162 | 
  163 |   await test.step('Tutor requests a demo payout and Admin approves the same payout ID', async () => {
  164 |     await page.goto('/tutor/wallet');
  165 |     await page.getByRole('button', { name: 'Rút tiền về STK Ngân hàng', exact: true }).click();
  166 |     // Canonical demo bank details; no real banking action is performed.
  167 |     const bank = seed.wallets[tutor.id].bankAccount;
  168 |     await page.getByLabel('Ngân hàng nhận tiền:').selectOption(bank.bankName);
  169 |     await page.getByLabel('Số tài khoản ngân hàng:').fill(bank.accountNumber);
  170 |     await page.getByLabel('Tên chủ tài khoản (Viết hoa không dấu):').fill(bank.accountHolder);
  171 |     await page.getByLabel('Số tiền muốn rút (VNĐ):').fill('100000');
  172 |     await page.getByRole('button', { name: 'Xác nhận rút tiền', exact: true }).click();
  173 |     await expect(page.getByRole('dialog')).toHaveCount(0);
  174 |     const pending = await readState(page);
  175 |     const payout = pending.payoutRequests.find(item => !seed.payoutRequests.some(prior => prior.id === item.id));
  176 |     expect(payout).toMatchObject({ tutorId: tutor.id, status: 'pending', amount: 100000, accountNumber: bank.accountNumber });
  177 |     expect(pending.wallets[tutor.id].availableBalance).toBe(completed.wallets[tutor.id].availableBalance - payout.amount);
  178 |     await logout(page); await login(page, admin.username, '/admin/finance');
  179 |     const row = page.locator('tbody tr').filter({ hasText: bank.accountNumber }).filter({ hasText: '100.000' }).filter({ hasText: 'Chờ phê duyệt' });
  180 |     await expect(row).toHaveCount(1);
  181 |     await row.getByRole('button', { name: 'Duyệt chuyển', exact: true }).click();
  182 |     await expect(row).toHaveCount(0);
  183 |     const approved = await readState(page);
  184 |     expect(approved.payoutRequests.find(item => item.id === payout.id).status).toBe('approved');
  185 |     expect(approved.wallets[tutor.id].availableBalance).toBe(pending.wallets[tutor.id].availableBalance);
  186 |     await page.reload();
  187 |     expect((await readState(page)).payoutRequests.find(item => item.id === payout.id).status).toBe('approved');
  188 |   });
  189 | 
  190 |   await test.step('Learner sees the completed shared lessons after role switch and reload', async () => {
  191 |     await logout(page); await login(page, learner.username, '/learner/schedule');
  192 |     await page.getByRole('button', { name: 'Danh sách', exact: true }).click();
  193 |     await page.getByRole('button', { name: 'Đã hoàn thành', exact: true }).click();
  194 |     for (const lesson of booked) {
  195 |       const card = page.locator('.lesson-card').filter({ hasText: shortDate(lesson.date) }).filter({ hasText: `${timeLabel(lesson.start)} – ${timeLabel(lesson.end)}` }).filter({ hasText: lesson.subject });
  196 |       await expect(card).toBeVisible();
  197 |       await card.getByRole('button', { name: 'Chi tiết & Hủy lịch', exact: true }).click();
  198 |       await expect(page.getByRole('dialog')).toContainText('Đánh giá & Gia hạn khóa học');
  199 |       await page.keyboard.press('Escape');
  200 |     }
  201 |     await page.reload();
  202 |     const finalState = await readState(page);
  203 |     for (const lesson of booked) expect(finalState.lessons.find(item => item.id === lesson.id)).toMatchObject({ status: 'completed', requestId: request.id, escrowId: escrow.id, sessionFee: profile.price });
  204 |     expect(finalState.wallets[learner.id].availableBalance).toBe(paid.wallets[learner.id].availableBalance);
  205 |     expect(finalState.wallets[learner.id].escrowBalance).toBe(beforeDeposit.wallets[learner.id].escrowBalance);
  206 |     expect(finalState.messages.find(message => message.id === sent.id).offerData).toMatchObject({ status: 'accepted', requestId: request.id, escrowId: escrow.id });
  207 |   });
  208 |   expect(errors).toEqual([]);
  209 | });
  210 | 
```