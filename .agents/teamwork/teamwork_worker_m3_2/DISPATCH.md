# Task Assignment: Worker M3_2 — Auth Navigation Guard & Timetable Interaction Harmonization

## Objective
Implement two targeted fixes identified and designed by Explorers M3_2_1 and M3_2_2:
1. **Fix Auth Redirect Query Stripping Race Condition** in `apps/web/src/features/auth/AuthNavigation.jsx` and `apps/web/src/App.jsx`.
2. **Harmonize Timetable Block Interactivity & Inspection** in `apps/web/src/features/scheduling/WeeklyTimeline.jsx`, `apps/web/src/features/tutor/TutorTimetable.jsx`, and `apps/web/tests/e2e/schedule-readonly-and-overlap.spec.js`.

## Inputs & Reports
- `d:\IE106_tutor_near_me_redesign\.agents\teamwork\ORIGINAL_REQUEST.md` (Mandatory read)
- `d:\IE106_tutor_near_me_redesign\.agents\teamwork\teamwork_explorer_m3_2_1\handoff.md` (Contains exact diff and analysis for Auth Redirect Guard)
- `d:\IE106_tutor_near_me_redesign\.agents\teamwork\teamwork_explorer_m3_2_1\auth_redirect_guard.patch` (Patch file)
- `d:\IE106_tutor_near_me_redesign\.agents\teamwork\teamwork_explorer_m3_2_2\handoff.md` (Contains exact implementation and test harmonization for Timetable)

## File Ownership
- `apps/web/src/features/auth/AuthNavigation.jsx`
- `apps/web/src/App.jsx`
- `apps/web/src/features/scheduling/WeeklyTimeline.jsx`
- `apps/web/src/features/tutor/TutorTimetable.jsx`
- `apps/web/tests/e2e/schedule-readonly-and-overlap.spec.js`

## Mandatory Warning
DO NOT CHEAT. All implementations must be genuine. DO NOT hardcode test results, create dummy/facade implementations, or circumvent the intended task. A teamwork_auditor will independently verify your work. Integrity violations WILL be detected and your work WILL be rejected.

## Detailed Tasks
### Task 1: Auth Navigation Guard
In `apps/web/src/features/auth/AuthNavigation.jsx`:
- Inside `ProtectedRoute`:
  ```jsx
  if (!authenticated) {
    if (location.pathname.startsWith('/login') || location.pathname.startsWith('/register')) return null;
    const target = `${location.pathname}${location.search}${location.hash}`;
    return <Navigate to={authPath('/login', target)} replace state={{ from: target }} />;
  }
  if (user.appealOnly) {
    if (location.pathname.startsWith('/appeals')) return null;
    return <Navigate to="/appeals" replace />;
  }
  if (role && user.role !== role) {
    const dest = defaultDestination(user.role);
    if (location.pathname.startsWith(dest)) return null;
    return <Navigate to={dest} replace />;
  }
  ```
In `apps/web/src/App.jsx`:
- Inside `TutorRegisterRedirect`:
  ```jsx
  function TutorRegisterRedirect() {
    const location = useLocation();
    if (location.pathname.startsWith('/register')) return null;
    const searchParams = new URLSearchParams(location.search);
    searchParams.set('role', 'tutor');
    return <Navigate to={`/register?${searchParams.toString()}`} replace />;
  }
  ```

### Task 2: Timetable Interaction Harmonization
In `apps/web/src/features/scheduling/WeeklyTimeline.jsx`:
- Update line 47 to:
  ```jsx
  const isBlockInteractive = Boolean(onBlockClick) || !readOnly;
  const BlockContent = isBlockInteractive ? 'button' : 'div';
  ```
- In lines 556-565, render `BlockContent` with:
  ```jsx
  type={isBlockInteractive ? 'button' : undefined}
  className="weekly-timeline-block-content"
  onClick={isBlockInteractive ? () => onBlockClick?.(block) : undefined}
  disabled={isBlockInteractive ? (!editable && block.kind === 'availability' && !onBlockClick) : undefined}
  ```
In `apps/web/src/features/tutor/TutorTimetable.jsx`:
- Pass `onBlockClick={(block) => setSelectedLesson(block)}` to `<WeeklyTimeline ... />`.

In `apps/web/tests/e2e/schedule-readonly-and-overlap.spec.js`:
- Update `calendar.locator('button')` expectation from `toHaveCount(18)` to `toHaveCount(18 + before)`.
- Update the block click assertion: clicking a lesson opens lesson details/completion viewer, NOT a schedule editor (`expect(page.locator('.schedule-confirm, .tutor-availability-dialog')).toHaveCount(0)`), and closes the lesson detail dialog.
- Update the "Tuần sau" button count assertion to `18 + nextCount`.

## Verification Commands
Worker MUST execute and document in `handoff.md`:
1. `npm --prefix apps/web test` (all 375 tests pass)
2. `npm --prefix apps/web run build` (clean Vite production build)
3. `npm --prefix apps/web run test:e2e -- auth-regressions.spec.js -g "AUTH-001"`
4. `npm --prefix apps/web run test:e2e -- income.spec.js` (all tests pass, including auth redirect and timetable tests)
5. `npm --prefix apps/web run test:e2e -- schedule-readonly-and-overlap.spec.js`
6. `npm --prefix apps/web run test:e2e -- completion-tutor-audit.spec.js`
7. `npm --prefix apps/web run test:e2e -- official-timetable-five-oclock.spec.js`

Deliver your findings, command outputs, and code changes in `handoff.md` in your working directory.
