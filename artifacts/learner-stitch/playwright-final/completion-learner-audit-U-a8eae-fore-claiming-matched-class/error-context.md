# Instructions

- Following Playwright test failed.
- Explain why, be concise, respect Playwright best practices.
- Provide a snippet of code with the fix, if possible.

# Test info

- Name: completion-learner-audit.spec.js >> UI-COMP-L10 selected candidate provides a deposit next step before claiming matched class
- Location: tests\e2e\completion-learner-audit.spec.js:133:1

# Error details

```
TypeError: Cannot set properties of undefined (setting 'proposedFee')
```

# Test source

```ts
  37  |   await expect(page.locator('.chat-thread-item')).toHaveCount(0);
  38  | });
  39  | 
  40  | test('UI-COMP-L02 unauthenticated visitor cannot read private seeded chat', async ({page}) => {
  41  |   const state=seed();await resetDemo(page,{state});await page.goto('/login');
  42  |   const trigger=page.getByRole('button',{name:'Mở cửa sổ trò chuyện'});
  43  |   if (await trigger.count()) await trigger.click();
  44  |   const privateText=state.messages.find(m=>m.type==='text').text;
  45  |   await expect(page.getByText(privateText,{exact:true})).toHaveCount(0);
  46  | });
  47  | 
  48  | test('UI-COMP-L02 learner schedule only shows owned lesson IDs, not unowned history', async ({page}) => {
  49  |   await setup(page);
  50  |   await page.goto('/learner/schedule');
  51  |   await page.getByRole('button', {name:'Danh sách',exact:true}).click();
  52  |   const ownedCount=seed().lessons.filter(l=>l.learnerId==='demo-learner').length;
  53  |   await expect(page.locator('.lesson-card')).toHaveCount(ownedCount);
  54  | });
  55  | 
  56  | test('UI-COMP-L03 completed lesson cannot be cancelled by learner', async ({page}) => {
  57  |   await setup(page); await page.goto('/learner/schedule');
  58  |   await page.getByRole('button', {name:'Danh sách',exact:true}).click();
  59  |   await page.getByRole('button', {name:/Đã hoàn thành/}).click();
  60  |   await page.getByRole('button', {name:'Chi tiết & Hủy lịch'}).first().click();
  61  |   await expect(page.getByRole('dialog')).toBeVisible();
  62  |   await expect(page.getByRole('button', {name:'Hủy buổi học này'})).toHaveCount(0);
  63  | });
  64  | 
  65  | test('UI-COMP-L04 refund without linked escrow never consumes unrelated class escrow', async ({page}) => {
  66  |   await setup(page); await page.goto('/learner/schedule');
  67  |   await page.getByRole('button', {name:'Danh sách',exact:true}).click();
  68  |   await page.getByRole('button', {name:'Chi tiết & Hủy lịch'}).first().click();
  69  |   const before=await stateOf(page);
  70  |   await page.getByLabel('Lý do yêu cầu hoàn tiền').selectOption('Gia sư vắng mặt');
  71  |   await page.getByRole('button', {name:'Yêu cầu Hoàn tiền 100% vì Sự cố'}).click();
  72  |   const after=await stateOf(page);
  73  |   expect(after.escrowTransactions).toEqual(before.escrowTransactions);
  74  |   expect(after.wallets).toEqual(before.wallets);
  75  | });
  76  | 
  77  | test('UI-COMP-L05 insufficient balance cannot mark offer deposit successful', async ({page}) => {
  78  |   const state=seed();state.wallets['demo-learner'].availableBalance=0;
  79  |   await setup(page,state);await page.goto('/messages');
  80  |   await page.locator('.offer-session-picker input[type="checkbox"]').nth(0).check();
  81  |   await page.locator('.offer-session-picker input[type="checkbox"]').nth(1).check();
  82  |   await page.getByRole('button',{name:'Đồng ý & Đặt cọc ngay'}).click();
  83  |   await page.getByRole('button',{name:'Xác nhận đặt cọc',exact:true}).click();
  84  |   await expect(page.locator('[data-testid="custom-offer-card"] [data-status="accepted"]')).toHaveCount(0);
  85  |   expect((await stateOf(page)).messages.find(m=>m.type==='custom_offer').offerData.status).toBe('pending');
  86  | });
  87  | 
  88  | test('UI-COMP-L06 paid offer produces linked shared lessons visible to Tutor', async ({page}) => {
  89  |   await setup(page); await page.goto('/messages');
  90  |   const before=await stateOf(page);const offer=before.messages.find(m=>m.type==='custom_offer');
  91  |   await page.locator('.offer-session-picker input[type="checkbox"]').nth(0).check();
  92  |   await page.locator('.offer-session-picker input[type="checkbox"]').nth(1).check();
  93  |   await page.getByRole('button',{name:'Đồng ý & Đặt cọc ngay'}).click();
  94  |   await page.getByRole('button',{name:'Xác nhận đặt cọc',exact:true}).click();
  95  |   const after=await stateOf(page);
  96  |   const newEscrow=after.escrowTransactions.find(e=>!before.escrowTransactions.some(old=>old.id===e.id));
  97  |   expect(newEscrow,'Successful payment must create canonical escrow').toBeTruthy();
  98  |   await page.goto('/learner/dashboard');await logout(page);
  99  |   await login(page,'giabao','/tutor/timetable');
  100 |   const tutorState=await stateOf(page);
  101 |   expect(tutorState.lessons.filter(l=>l.escrowId===newEscrow.id||l.offerId===offer.id||l.messageId===offer.id)).toHaveLength(offer.offerData.sessionsCount);
  102 | });
  103 | 
  104 | test('UI-COMP-L07 lesson modal supports keyboard Escape and focus return', async ({page}) => {
  105 |   await setup(page);await page.goto('/learner/schedule');
  106 |   await page.getByRole('button', {name:'Danh sách',exact:true}).click();
  107 |   const trigger=page.getByRole('button',{name:'Chi tiết & Hủy lịch'}).first();
  108 |   await trigger.click();await expect(page.getByRole('dialog')).toBeVisible();
  109 |   await expect.poll(()=>page.getByRole('dialog').evaluate(el=>el.contains(document.activeElement))).toBe(true);
  110 |   await page.keyboard.press('Escape');await expect(page.getByRole('dialog')).toHaveCount(0);
  111 |   await expect(trigger).toBeFocused();
  112 | });
  113 | 
  114 | test('UI-COMP-L08 proposal profile agrees with canonical public tutor university', async ({page}) => {
  115 |   await setup(page);await page.goto('/learner/my-classes');
  116 |   await page.getByRole('button',{name:/hồ sơ ứng tuyển/}).first().click();
  117 |   const profile=seed().profiles.find(p=>p.id==='quoc-bao');
  118 |   const candidate=page.locator('.learner-application').filter({hasText:'Trần Gia Bảo'});
  119 |   await expect(candidate).toContainText(profile.university);
  120 | });
  121 | 
  122 | test('UI-COMP-L09 newly submitted class awaits Admin moderation', async ({page}) => {
  123 |   await setup(page);await page.goto('/learner/post-class');
  124 |   await page.getByRole('button',{name:/Trực tuyến/}).click();
  125 |   await page.locator('#class-goal').fill('Củng cố kiến thức cơ bản.');
  126 |   await page.locator('#class-schedule').fill('Hai buổi tối mỗi tuần.');
  127 |   const before=await stateOf(page);
  128 |   await confirmLearnerPost(page);
  129 |   const created=(await stateOf(page)).classPosts.find(p=>!before.classPosts.some(old=>old.id===p.id));
  130 |   expect(created).toBeTruthy();expect(created.moderationStatus).toBe('pending');
  131 | });
  132 | 
  133 | test('UI-COMP-L10 selected candidate provides a deposit next step before claiming matched class', async ({page}) => {
  134 |   const state=seed();
  135 |   const post=state.classPosts.find(post=>post.learnerId==='demo-learner');
  136 |   const candidateData=state.proposals.find(candidate=>candidate.classPostId===post.id&&candidate.tutorId==='quoc-bao');
> 137 |   post.budgetMode='fixed'; candidateData.proposedFee=post.budgetAmount;
      |                                                     ^ TypeError: Cannot set properties of undefined (setting 'proposedFee')
  138 |   await setup(page,state); await page.goto('/learner/my-classes');
  139 |   await page.getByRole('button',{name:/hồ sơ ứng tuyển/}).first().click();
  140 |   const candidate=page.locator('.learner-application').filter({hasText:'Trần Gia Bảo'});
  141 |   await candidate.getByRole('button',{name:'Chọn gia sư này'}).click();
  142 |   await expect(page.getByRole('link',{name:'Mở hội thoại demo'})).toBeVisible();
  143 |   expect((await stateOf(page)).classPosts.find(item=>item.id===post.id).status).toBe('awaiting_deposit');
  144 | });
  145 | 
  146 | test('UI-COMP-L11 mobile thread selection opens a readable conversation and composer', async ({page}) => {
  147 |   await page.setViewportSize({width:390,height:844});
  148 |   await setup(page);await page.goto('/messages');
  149 |   await page.locator('.chat-thread-item').first().click();
  150 |   await expect(page.getByRole('textbox',{name:'Nội dung tin nhắn'})).toBeVisible();
  151 | });
  152 | 
  153 | test('UI-COMP-L12 mobile post-class Next control stays entirely inside form', async ({page}) => {
  154 |   await page.setViewportSize({width:390,height:844});
  155 |   await setup(page);await page.goto('/learner/post-class');
  156 |   await page.evaluate(()=>document.fonts.ready);
  157 |   const next=page.getByRole('button',{name:'Tiếp tục: Kiểm tra & Đăng tin'});
  158 |   const box=await next.boundingBox();
  159 |   expect(box.x+box.width,'Full label and arrow must not clip outside the viewport').toBeLessThanOrEqual(390);
  160 | });
  161 | 
  162 | test('UI-COMP-L13 background chat cannot overlap and intercept a lesson dialog', async ({page}) => {
  163 |   await page.setViewportSize({width:390,height:844});
  164 |   await setup(page);await page.goto('/learner/schedule');
  165 |   await page.getByRole('button', {name:'Danh sách',exact:true}).click();
  166 |   await page.getByRole('button',{name:'Chi tiết & Hủy lịch'}).first().click();
  167 |   await expect(page.getByRole('dialog')).toBeVisible();
  168 |   const intercepts=await page.locator('button[aria-label="Mở cửa sổ trò chuyện"]').evaluate(button=>{
  169 |     const r=button.getBoundingClientRect();const hit=document.elementFromPoint(r.x+r.width/2,r.y+r.height/2);
  170 |     return Boolean(hit&&button.contains(hit));
  171 |   });
  172 |   expect(intercepts,'Background widget must stay below modal overlay').toBe(false);
  173 | });
  174 | 
  175 | test('UI-COMP-L14 mobile tutor profile CTA remains fully inside its card', async ({page}) => {
  176 |   await page.setViewportSize({width:390,height:844});
  177 |   await setup(page);await page.goto('/learner/search');
  178 |   await expect(page.getByLabel('Bán kính')).toBeDisabled();
  179 |   await expect(page.locator('.tutor-map')).toHaveCount(0);
  180 |   await page.evaluate(()=>document.fonts.ready);
  181 |   const card=page.locator('#tutor-card-mai-anh');
  182 |   const cardBox=await card.boundingBox();const linkBox=await card.getByRole('link',{name:'Xem hồ sơ'}).boundingBox();
  183 |   expect(linkBox.x+linkBox.width,'Profile CTA must not clip inside narrow split-list').toBeLessThanOrEqual(cardBox.x+cardBox.width);
  184 | });
  185 | 
```