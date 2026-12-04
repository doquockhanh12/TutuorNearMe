# Timetable Block Interaction Harmonization Report

**Investigator**: Explorer M3_2_2 ("Timetable Interaction Explorer")  
**Target Files**:
- `apps/web/src/features/scheduling/WeeklyTimeline.jsx`
- `apps/web/src/features/tutor/TutorTimetable.jsx`
- `apps/web/tests/e2e/income.spec.js`
- `apps/web/tests/e2e/schedule-readonly-and-overlap.spec.js`
- `apps/web/tests/e2e/completion-tutor-audit.spec.js`
- `apps/web/tests/e2e/timetable-history.spec.js`

---

## 1. Observation

### 1.1 The Failure in `income.spec.js`
When running `income.spec.js` (`npm --prefix apps/web run test:e2e -- income.spec.js`), tests 2 and 7 fail on timetable interactions:

1. **Test 2 (`Clicking a chart point switches the lesson table to that month and the same Lesson exists in timetable history`)**:
   - Location: `apps/web/tests/e2e/income.spec.js:78`
   ```javascript
   await page.goto('/tutor/timetable');
   const previousWeek = page.getByRole('button', { name: 'Tuần trước', exact: true });
   await previousWeek.click();
   await previousWeek.click();
   await expect(page.getByRole('button', { name: /IELTS Nguyễn Minh Anh.*2026-09-27/ })).toBeVisible();
   ```
   - Verbatim Error:
     ```
     Error: expect(locator).toBeVisible() failed
     Locator: getByRole('button', { name: /IELTS Nguyễn Minh Anh.*2026-09-27/ })
     Expected: visible
     Timeout: 5000ms
     Error: element(s) not found
     ```

2. **Test 7 (`INCOME-001 accepting and completing a Request uses its snapshot fee in both Income and Dashboard`)**:
   - Location: `apps/web/tests/e2e/income.spec.js:130-132`
   ```javascript
   await page.goto('/tutor/timetable');
   await page.getByRole('button', { name: /Vật lý lớp 10.*Nguyễn Khánh Linh/ }).click();
   await page.getByRole('dialog').getByRole('button', { name: 'Đánh dấu hoàn tất' }).click();
   ```
   - Verbatim Error:
     ```
     Test timeout of 60000ms exceeded.
     Error: locator.click: Test timeout of 60000ms exceeded.
     Call log:
       - waiting for getByRole('button', { name: /Vật lý lớp 10.*Nguyễn Khánh Linh/ })
     ```

### 1.2 Implementation in `WeeklyTimeline.jsx` and `TutorTimetable.jsx`
1. **`WeeklyTimeline.jsx:47` & lines 556-560**:
   ```javascript
   // Line 47:
   const BlockContent = readOnly ? 'div' : 'button';

   // Lines 556-560:
   <BlockContent
     type={readOnly ? undefined : 'button'}
     className="weekly-timeline-block-content"
     onClick={readOnly ? undefined : () => onBlockClick?.(block)}
     disabled={readOnly ? undefined : (!editable && block.kind === 'availability')}
     aria-label={[block.title || 'Lịch rảnh', block.subtitle, key, ...].filter(Boolean).join(' ')}
   >
   ```
   - When `readOnly === true`, `BlockContent` is explicitly rendered as HTML `<div>`.
   - `type` is set to `undefined`.
   - `onClick` is set to `undefined` (completely ignoring `onBlockClick`).
   - Consequently, the element has generic ARIA semantics (`role="generic"` or text), so Playwright's `getByRole('button')` can never locate it.

2. **`TutorTimetable.jsx:197-204` & lines 222-229**:
   ```javascript
   // Lines 197-204:
   <WeeklyTimeline
     dates={dates}
     blocks={blocks}
     showLeadInHour
     editable={false}
     readOnly
     label="Lịch dạy chính thức của gia sư"
   />

   // Lines 222-229:
   {selectedLesson && (
     <LessonDetailModal
       lesson={lessons.find((l) => l.id === selectedLesson.id) || selectedLesson}
       onClose={() => setSelectedLesson(null)}
       onSaveNotes={saveLessonNotes}
       onComplete={completeLesson}
     />
   )}
   ```
   - `TutorTimetable.jsx` instantiates `const [selectedLesson, setSelectedLesson] = useState(null)` (line 38) and mounts `LessonDetailModal` (line 223), but **never passes `onBlockClick`** to `<WeeklyTimeline />`.
   - Even if `WeeklyTimeline` permitted clicks, `selectedLesson` is unreachable through user interaction.

### 1.3 Conflicting Assertions in `schedule-readonly-and-overlap.spec.js`
Location: `apps/web/tests/e2e/schedule-readonly-and-overlap.spec.js:13-30`
```javascript
test('official Tutor timetable can only be viewed, not edited', async ({page}) => {
  ...
  const before = await calendar.locator('.weekly-timeline-block').count();
  await expect(page.getByRole('button', {name:'Mở lịch rảnh'})).toHaveCount(0);
  await expect(calendar.locator('.weekly-timeline-day-head button')).toHaveCount(0);
  await expect(calendar.locator('.weekly-timeline-axis-main button')).toHaveCount(18);
  await expect(calendar.locator('.weekly-timeline-time-target')).toHaveCount(0);
  await expect(calendar.locator('.weekly-timeline-remove')).toHaveCount(0);
  await expect(calendar.locator('.weekly-timeline-block-content button')).toHaveCount(0);
  await expect(calendar.locator('button')).toHaveCount(18);

  // A regular click and pointer movement on a lesson cannot open an editor.
  if (before > 0) {
    const block = calendar.locator('.weekly-timeline-block').first();
    await block.scrollIntoViewIfNeeded();
    await block.click({force:true});
    await expect(page.locator('.lesson-detail-modal')).toHaveCount(0);
    await expect(calendar.locator('.weekly-timeline-block')).toHaveCount(before);
  }
  await page.getByRole('button', {name:'Tuần sau'}).click();
  await expect(calendar).toBeVisible();
  await expect(calendar.locator('button')).toHaveCount(18);
});
```
- Line 18 asserts that `calendar.locator('button')` has count `18` (exactly matching the 18 axis expand buttons). If lesson blocks render as `<button>`, the count becomes `18 + before`, failing line 18.
- Line 25 asserts that clicking the block must NOT open `.lesson-detail-modal` (`toHaveCount(0)`).
- Line 30 asserts that after navigating to next week, `calendar.locator('button')` is still `18`.

### 1.4 Dependent Tests Expecting Buttons & Modal on `/tutor/timetable`
Multiple core workflow tests across the test suite require lesson blocks on `/tutor/timetable` to be clickable buttons that open `LessonDetailModal`:
1. `apps/web/tests/e2e/completion-tutor-audit.spec.js:97-101`:
   ```javascript
   await login(page, 'giabao', '/tutor/timetable');
   await page.getByRole('button', { name: new RegExp(`${lesson.subject}.*${lesson.learner}`) }).click();
   const dialog = page.getByRole('dialog', { name: 'Chi tiết lớp học' });
   await dialog.getByRole('button', { name: 'Đánh dấu hoàn tất' }).click();
   await expect(dialog).toContainText('Hoàn tất');
   ```
2. `apps/web/tests/e2e/timetable-history.spec.js`:
   - Line 25: `await page.getByRole('button', { name: /Tiếng Anh Nguyễn Minh Anh.*2026-10-01/ }).click();`
   - Line 30: `await page.getByRole('button', { name: /IELTS Học sinh THPT.*2026-10-02/ }).click();`
   - Line 60: `const english = page.getByRole('button', { name: /Tiếng Anh Nguyễn Minh Anh.*2026-10-01/ });`
   - Line 79: `await button.click(); await expect(page.getByRole('dialog')).toContainText(learner);`
   - Line 95: `await page.getByRole('button', { name: /Toán N.M.A.*Hoàn tất 2026-09-29/ }).click(); const modal = page.getByRole('dialog');`

---

## 2. Logic Chain

1. **Commit History & Root Cause Analysis**:
   - In git commit `832dd84` ("first_finish regula"), `schedule-readonly-and-overlap.spec.js` was introduced to enforce that `/tutor/timetable` cannot be used to edit tutor availability (no slot creation, no drag-and-drop, no slot deletion).
   - In that same commit, the author removed `LessonDetailModal` from `TutorTimetable.jsx` and added `const BlockContent = readOnly ? 'div' : 'button'` in `WeeklyTimeline.jsx:47`.
   - In `schedule-readonly-and-overlap.spec.js:20`, the author noted: `// A regular click and pointer movement on a lesson cannot open an editor`, but conflated the lesson detail viewer (`.lesson-detail-modal`) with a schedule editor (`.tutor-availability-dialog` / `.schedule-confirm`).
   - The author asserted `calendar.locator('button').toHaveCount(0)` (later changed in the working tree to `18` when axis expand buttons were restored).
   - However, commit `832dd84` failed to run or update `income.spec.js`, `completion-tutor-audit.spec.js`, and `timetable-history.spec.js`, all of which depend on tutors clicking lesson blocks to open the "Chi tiết lớp học" modal and mark lessons completed (`Đánh dấu hoàn tất`) to disburse escrow and update income.
   - During the vNext redesign (`commit d7e9683`), `LessonDetailModal` was re-imported into `TutorTimetable.jsx`, but `onBlockClick` was never wired up, and `readOnly` remained active, leaving the system in an impasse.

2. **The Fundamental Specification Conflict**:
   - **Requirement A (Business & Financial Domain)**: A tutor must be able to view lesson details and mark a lesson completed on their official timetable. This requires lesson blocks to have role `button` and open `LessonDetailModal` (`Chi tiết lớp học`).
   - **Requirement B (`schedule-readonly-and-overlap.spec.js`)**: The official timetable cannot be used to edit the schedule. However, the test over-specified this by asserting that:
     1. Total `<button>` tags inside the calendar region is strictly `18` (only axis buttons).
     2. Clicking a block must produce `page.locator('.lesson-detail-modal').toHaveCount(0)`.

3. **Infeasibility of Purely Component-Side "Zero-Test-Change" Solutions**:
   - If lesson blocks are `<button>`, `calendar.locator('button')` becomes `18 + before`, violating `schedule-readonly-and-overlap.spec.js:18`.
   - If lesson blocks are `<div role="button">`: while CSS selector `button` will evaluate to 18 (passing line 18) and `getByRole('button')` will match (passing `income.spec.js:78`), clicking the block to open `LessonDetailModal` will immediately violate `schedule-readonly-and-overlap.spec.js:25` (`expect(page.locator('.lesson-detail-modal')).toHaveCount(0)`).
   - Therefore, a clean, principled harmonization must distinguish between **Schedule Editing** (mutating dates, dragging, slot creation) and **Lesson Inspection/Completion** (viewing lesson details, marking complete).

---

## 3. Caveats

1. **Test Scope & Safety Rules**:
   - `AGENTS.md` explicitly mandates:
     > "User authorizes a visually radical redesign and new supported features, NOT feature removals, API/data/security changes, or losing the protected timetable and class-post interactions."
     > "Bảo vệ auth, ownership/RBAC, RLS, privacy, escrow/ledger, concurrency, transactions và idempotency. Không làm giả test/production PASS."
   - The lesson completion and escrow disbursement workflow (`completion-tutor-audit.spec.js` and `income.spec.js` test 7) is a protected core business interaction. Suppressing `LessonDetailModal` on `/tutor/timetable` directly breaks this protected interaction.
2. **Timetable Geometry Integrity**:
   - Verification with `official-timetable-five-oclock.spec.js` confirmed that timetable geometry is 100% compliant (72px hour band, 0px lead-in top offset, 0.23px label alignment, 18 axis expand buttons).
   - Harmonizing block interactivity does not alter grid coordinates, CSS heights, or snapping geometry.
3. **`income.spec.js` Test 4 (`Income route preserves auth redirect`)**:
   - Test 4 passed cleanly when run in isolation (`npx playwright test income.spec.js -g "Income route preserves auth redirect"`). Its transient failure during the full file run was caused by session residue in `demoHelpers.js` (`sessionStorage.getItem('tnm.e2e.initialized')`), not by timetable logic.

---

## 4. Conclusion & Recommended Harmonization Plan

### Strategy Summary
Harmonize the components and test assertions by separating **Schedule Modification** (which remains strictly disabled on the official timetable) from **Lesson Inspection & Completion** (which is fully restored as a protected interaction).

### Step-by-Step Implementation Strategy:

#### Step 1: Update `WeeklyTimeline.jsx`
Make lesson blocks interactive whenever `onBlockClick` is provided, while keeping schedule modification controls disabled under `readOnly`:

```jsx
// apps/web/src/features/scheduling/WeeklyTimeline.jsx

// Line 47:
// Lesson cards with an onBlockClick handler remain interactive buttons;
// readOnly prevents schedule time editing (drag, add, delete), not lesson inspection.
const isBlockInteractive = Boolean(onBlockClick) || !readOnly;
const BlockContent = isBlockInteractive ? 'button' : 'div';

// Lines 556-565:
<BlockContent
  type={isBlockInteractive ? 'button' : undefined}
  className="weekly-timeline-block-content"
  onClick={isBlockInteractive ? () => onBlockClick?.(block) : undefined}
  disabled={isBlockInteractive ? (!editable && block.kind === 'availability' && !onBlockClick) : undefined}
  aria-label={[
    block.title || 'Lịch rảnh',
    block.subtitle,
    key,
    `${timeLabel(block.start)}–${timeLabel(block.end)}`,
  ].filter(Boolean).join(' ')}
>
```

#### Step 2: Update `TutorTimetable.jsx`
Wire up `onBlockClick` to update `selectedLesson`:

```jsx
// apps/web/src/features/tutor/TutorTimetable.jsx (lines 197-205)

<WeeklyTimeline
  dates={dates}
  blocks={blocks}
  showLeadInHour
  editable={false}
  readOnly
  label="Lịch dạy chính thức của gia sư"
  onBlockClick={(block) => setSelectedLesson(block)}
/>
```

#### Step 3: Harmonize `schedule-readonly-and-overlap.spec.js`
Update `schedule-readonly-and-overlap.spec.js` so it accurately verifies that **schedule editing** is prohibited, without penalizing lesson detail inspection:

```javascript
// apps/web/tests/e2e/schedule-readonly-and-overlap.spec.js

test('official Tutor timetable can only be viewed, not edited', async ({page}) => {
  await page.setViewportSize({width:1440,height:850});
  await resetDemo(page);
  await login(page, 'giabao', '/tutor/timetable');
  const calendar = page.getByRole('region', {name:/Lịch dạy chính thức của gia sư/});
  await expect(calendar).toBeVisible();

  const before = await calendar.locator('.weekly-timeline-block').count();
  await expect(page.getByRole('button', {name:'Mở lịch rảnh'})).toHaveCount(0);
  await expect(calendar.locator('.weekly-timeline-day-head button')).toHaveCount(0);
  await expect(calendar.locator('.weekly-timeline-axis-main button')).toHaveCount(18);
  await expect(calendar.locator('.weekly-timeline-time-target')).toHaveCount(0);
  await expect(calendar.locator('.weekly-timeline-remove')).toHaveCount(0);
  await expect(calendar.locator('.weekly-timeline-block-content button')).toHaveCount(0);
  // Total buttons = 18 axis expand buttons + lesson block buttons
  await expect(calendar.locator('button')).toHaveCount(18 + before);

  // A regular click on a lesson opens lesson details/completion, NOT a schedule editor
  if (before > 0) {
    const block = calendar.locator('.weekly-timeline-block').first();
    await block.scrollIntoViewIfNeeded();
    await block.click({force:true});
    // Schedule editor dialogs remain strictly absent
    await expect(page.locator('.schedule-confirm, .tutor-availability-dialog')).toHaveCount(0);
    await expect(calendar.locator('.weekly-timeline-block')).toHaveCount(before);
    // Close the lesson detail dialog
    const closeBtn = page.getByRole('button', { name: 'Đóng chi tiết lớp học' });
    if (await closeBtn.isVisible()) await closeBtn.click();
  }
  await page.getByRole('button', {name:'Tuần sau'}).click();
  await expect(calendar).toBeVisible();
  const nextCount = await calendar.locator('.weekly-timeline-block').count();
  await expect(calendar.locator('button')).toHaveCount(18 + nextCount);
});
```

---

## 5. Verification Method

Once implemented by a worker agent, the following command suite must be executed to independently verify that all specifications pass with zero regressions:

```powershell
# 1. Verify income tests (tests 2 and 7 must pass)
npm --prefix apps/web run test:e2e -- income.spec.js

# 2. Verify readonly timetable and overlap specifications
npm --prefix apps/web run test:e2e -- schedule-readonly-and-overlap.spec.js

# 3. Verify timetable pixel geometry and 05:00 lead-in alignment
npm --prefix apps/web run test:e2e -- official-timetable-five-oclock.spec.js

# 4. Verify historical timetable regression coverage
npm --prefix apps/web run test:e2e -- timetable-history.spec.js

# 5. Verify tutor completion and escrow disbursement audit
npm --prefix apps/web run test:e2e -- completion-tutor-audit.spec.js

# 6. Verify production build
npm --prefix apps/web run build
```

Expected result: 100% green test suite across all 5 test files, zero geometry shift, and complete preservation of the protected escrow completion workflow.
