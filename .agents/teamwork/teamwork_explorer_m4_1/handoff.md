# Handoff Report: Explorer M4_1 — Frontend Performance & Route-Level Code Splitting Architecture

**Agent Archetype**: Explorer M4_1 (`teamwork_explorer_m4_1`)  
**Roles**: Investigator, Architect, Synthesizer  
**Working Directory**: `d:\IE106_tutor_near_me_redesign\.agents\teamwork\teamwork_explorer_m4_1`  
**Report Path**: `d:\IE106_tutor_near_me_redesign\.agents\teamwork\teamwork_explorer_m4_1\handoff.md`  
**Target Milestone**: Milestone 4 — Frontend Performance & Route-Level Code Splitting  
**Date**: 2026-11-03T02:22:00Z  

---

## Executive Summary

1. **Current Baseline**: Production Vite build produces an un-split main JS bundle `dist/assets/index-m01-76tz.js` of **1,300.46 kB (1.30 MB minified, 346.09 kB gzip)** and CSS of **484.60 kB (81.02 kB gzip)**. All 54 route declarations in `apps/web/src/App.jsx` statically import 35+ page and feature components across Public, Learner, Tutor, Admin, SuperAdmin, Auth, and Chat.
2. **Projected Impact**: Route-level code-splitting with `React.lazy()` across 7 role subtrees will drop the entry JavaScript bundle to **~320–380 kB minified (~80–95 kB gzip)**, achieving a **>70% bundle reduction** and satisfying Feature 13 / Milestone 4 targets.
3. **Suspense Placement Invariant**: `<Suspense fallback={<RouteLoadingFallback />}>` MUST be placed **INSIDE** `motion.div` in `apps/web/src/design-system/motion/MotionSystem.jsx` wrapping `<FrozenRouteOutlet outlet={outlet} />`. This guarantees that `<AnimatePresence mode="wait">` completes its 0.22s exit animation for the departing route without unmounting or interruption before the entering route mounts its fallback.
4. **Auth Navigation & Invariants**: `<ProtectedRoute>` in `AuthNavigation.jsx` (which halts rendering on auth routes) and `<TutorRegisterRedirect>` in `App.jsx` remain 100% stable. Unauthenticated visitors to protected routes are redirected synchronously without evaluating or downloading lazy chunks, and redirect query parameters (`?redirect=...`) are completely preserved.
5. **DOM Mutation Integration**: `ViewportMotionOrchestrator` already utilizes a `MutationObserver` on `document.body`, automatically detecting and binding 3D cards and scroll reveal when lazy chunks mount.

---

## 1. Observation

### 1.1 Current Build & Asset Metrics
Empirical execution of `npm --prefix apps/web run build` on Vite 8.3.1 produced the following assets:
```text
dist/index.html                                                   0.68 kB │ gzip:   0.42 kB
dist/assets/index-K_tBNRz-.css                                  484.60 kB │ gzip:  81.02 kB
dist/assets/DemoDomainContext-BfW9MYSk.js                         0.24 kB │ gzip:   0.17 kB
dist/assets/DemoDomainContext-DqV6kg5k.js                       226.41 kB │ gzip:  66.91 kB
dist/assets/index-m01-76tz.js                                 1,300.46 kB │ gzip: 346.09 kB

[plugin builtin:vite-reporter] 
(!) Some chunks are larger than 500 kB after minification. Consider:
- Using dynamic import() to code-split the application
- Use build.rolldownOptions.output.codeSplitting to improve chunking
```
*Note*: `DemoDomainContext` is already partially chunked dynamically, but `index-m01-76tz.js` holds 1.30 MB of monolithic client code. In addition, 4 font TTF files (`jakarta-0.ttf` through `jakarta-3.ttf`, total ~253 kB) are loaded by `tutor-fonts.css` via `tutor-stitch.css`.

### 1.2 Route Architecture & Static Imports in `apps/web/src/App.jsx`
`App.jsx` currently statically imports 35+ components (lines 2–49):
```jsx
// Lines 2-25
import LearnerSearch from './features/learner/LearnerSearch.jsx';
import LearnerDashboard from './features/learner/LearnerDashboard.jsx';
import LearnerPostClass from './features/learner/LearnerPostClass.jsx';
import LearnerMyClasses from './features/learner/LearnerMyClasses.jsx';
import LearnerClassDetail from './features/learner/LearnerClassDetail.jsx';
import TutorDashboard from './features/tutor/TutorDashboard.jsx';
import TutorPostClass from './features/tutor/TutorPostClass.jsx';
import TutorClassSearch from './features/tutor/TutorClassSearch.jsx';
import TutorClasses from './features/tutor/TutorClasses.jsx';
import TutorClassDetail from './features/tutor/TutorClassDetail.jsx';
import AdminDashboard from './features/admin/AdminDashboard.jsx';
import AdminTutorsPage from './features/admin/AdminTutorsPage.jsx';
import AdminUsersPage from './features/admin/AdminUsersPage.jsx';
import AdminReviewsPage from './features/admin/AdminReviewsPage.jsx';
import AdminIssuesPage from './features/admin/AdminIssuesPage.jsx';
import AdminAppealsPage from './features/admin/AdminAppealsPage.jsx';
import AdminClassesPage from './features/admin/AdminClassesPage.jsx';
import AdminFinancePage from './features/admin/AdminFinancePage.jsx';
import AdminSubjectsPage from './features/admin/AdminSubjectsPage.jsx';
import AdminSettingsPage from './features/admin/AdminSettingsPage.jsx';
import AdminLogsPage from './features/admin/AdminLogsPage.jsx';
import SuperAdminDashboard from './features/super-admin/SuperAdminDashboard.jsx';
import UserAppealsPage from './features/appeals/UserAppealsPage.jsx';

// Lines 26-49
import HomePage from './features/public/HomePage.jsx';
import LearnerLanding from './features/public/LearnerLanding.jsx';
import TutorLanding from './features/public/TutorLanding.jsx';
import HelpCenterPage from './features/public/HelpCenterPage.jsx';
import { MyRequests, NewRequest, RequestDetail } from './features/learner/LearnerPages.jsx';
import TutorProfilePage from './features/learner/TutorProfilePage.jsx';
import { TutorProfile, TutorRequestDetail, TutorRequests } from './features/tutor/TutorPages.jsx';
import TutorTimetable from './features/tutor/TutorTimetable.jsx';
import LoginPage from './features/auth/LoginPage.jsx';
import ResetPasswordPage from './features/auth/ResetPasswordPage.jsx';
import AdminApiWorkspace from './features/admin/AdminApiWorkspace.jsx';
import RegistrationPage from './features/auth/RegistrationPage.jsx';
import LearnerWallet from './features/learner/LearnerWallet.jsx';
import LearnerSchedule from './features/learner/LearnerSchedule.jsx';
import TutorWallet from './features/tutor/TutorWallet.jsx';
import TutorTripPage from './features/tutor/TutorTripPage.jsx';
import MessagesPage from './features/chat/MessagesPage.jsx';
import FloatingChatWidget from './features/chat/FloatingChatWidget.jsx';
```

**Critical Observation on Named Exports**:
- `LearnerPages.jsx` exports `MyRequests`, `NewRequest`, `RequestDetail` as **named exports**, not `export default`.
- `TutorPages.jsx` exports `TutorProfile`, `TutorRequests`, `TutorRequestDetail` as **named exports**, not `export default`.
- Standard `React.lazy()` requires a promise resolving to `{ default: Component }`. For these named exports, the dynamic import must map:
  ```jsx
  const MyRequests = React.lazy(() => import('./features/learner/LearnerPages.jsx').then(m => ({ default: m.MyRequests })));
  ```

### 1.3 AnimatedRouteLayout & FrozenRouteOutlet in `MotionSystem.jsx`
`apps/web/src/design-system/motion/MotionSystem.jsx` (lines 570–623):
```jsx
function FrozenRouteOutlet({ outlet }) {
  const [frozenOutlet] = useState(outlet);

  useEffect(() => {
    if (typeof window !== 'undefined' && !window.location.hash) {
      window.scrollTo({ top: 0, behavior: 'instant' });
    }
  }, []);

  return frozenOutlet;
}

export function AnimatedRouteLayout() {
  const location = useLocation();
  const prefersReduced = useReducedMotion();
  const outlet = useOutlet();

  if (prefersReduced) {
    return (
      <div className="tnm-route-wrapper tnm-route-enter">
        <Outlet />
      </div>
    );
  }

  return (
    <AnimatePresence mode="wait" initial={false}>
      <motion.div
        key={location.pathname}
        initial={{ opacity: 0.88, y: 6 }}
        animate={{ opacity: 1, y: 0 }}
        exit={{ opacity: 0.88, y: -6 }}
        transition={{
          duration: 0.22,
          ease: EASE_OUT_EXPO,
        }}
        className="tnm-route-wrapper tnm-route-enter"
      >
        <FrozenRouteOutlet outlet={outlet} />
      </motion.div>
    </AnimatePresence>
  );
}
```

### 1.4 Auth Navigation Guard Verification in `AuthNavigation.jsx`
`apps/web/src/features/auth/AuthNavigation.jsx` (lines 11–30):
```jsx
export function ProtectedRoute({ children, role }) {
  const { user, authenticated, loading } = useDemoAuth();
  const location = useLocation();
  if (loading) return <p role="status">Đang khôi phục phiên đăng nhập…</p>;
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
  return children;
}
```
Observation: When `authenticated` is false, `<ProtectedRoute>` returns `<Navigate to="..." replace />` and does NOT evaluate or render `children`.

### 1.5 Unit Test Suite Baseline
- Command: `npm --prefix apps/web test`
- Result: **375 passed, 0 failed** (12.14s duration). Zero unit tests import `App.jsx`.

---

## 2. Logic Chain

### 2.1 Why the Main Bundle is 1.30 MB and How Route Splitting Solves It
1. In `apps/web/src/App.jsx`, 35+ top-level page components are statically imported (Obs 1.2).
2. Static ESM imports form a single transitive dependency graph. Because `App.jsx` is the root component rendered in `main.jsx`, Vite Bundler places all 35+ pages, along with their imported features, into the primary `index-[hash].js` bundle (Obs 1.1).
3. Splitting these 35+ components via dynamic `React.lazy(() => import(...))` breaks the monolithic graph at each route entry. Rollup creates independent asynchronous chunks for each route subtree.
4. The root `index-[hash].js` will contain only:
   - React + React DOM + React Router runtime
   - Global Context Providers (`DemoAuthProvider`, `DemoDomainProvider`, `TutorWorkspaceProvider`)
   - The router table and shell (`AnimatedRouteLayout`, `ViewportMotionOrchestrator`)
   - Shared design system utilities (`tokens.css`, `MotionSystem.jsx`)
5. This reduces the entry JS bundle from 1,300 kB to ~320–380 kB (>70% drop), completely satisfying Milestone 4 requirements.

### 2.2 Why `<Suspense>` Belongs Inside `motion.div` in `AnimatedRouteLayout`
1. `AnimatedRouteLayout` uses `<AnimatePresence mode="wait">` with `key={location.pathname}` (Obs 1.3).
2. When the user navigates from `/` to `/learner/dashboard`:
   - `location.pathname` changes to `/learner/dashboard`.
   - In `mode="wait"`, `AnimatePresence` retains the exiting child (key: `/`).
   - The exiting child renders `FrozenRouteOutlet` containing `HomePage`, which is already in memory. It animates out cleanly over 0.22s.
3. If `<Suspense>` were placed *outside* `AnimatePresence`:
   - When the entering route `/learner/dashboard` suspends, React would replace `AnimatePresence` with the Suspense fallback.
   - This would immediately destroy the exiting page, aborting its exit animation and causing layout flicker.
4. When `<Suspense>` is placed *inside* `motion.div` wrapping `<FrozenRouteOutlet outlet={outlet} />`:
   - `AnimatePresence` completes the exit transition cleanly.
   - The entering `motion.div` mounts with `initial={{ opacity: 0.88, y: 6 }}`.
   - While the chunk downloads, `<RouteLoadingFallback />` renders smoothly inside `motion.div`.
   - When the chunk arrives, the page component replaces the fallback seamlessly.
   - For `prefersReduced`, `<Suspense fallback={<RouteLoadingFallback />}><Outlet /></Suspense>` renders cleanly without animations.

### 2.3 Preserving Auth Redirects and Query Parameters
1. In `App.jsx`, protected routes are declared as:
   ```jsx
   <Route path="/tutor/income" element={<Protected role="tutor"><TutorWallet initialTab="income" /></Protected>} />
   ```
2. When an unauthenticated visitor visits `/tutor/income`:
   - `<ProtectedRoute>` checks `authenticated`. Since it is false, it returns `<Navigate to="/login?redirect=%2Ftutor%2Fincome" replace />` (Obs 1.4).
   - Because `children` (`<TutorWallet initialTab="income" />`) is NOT rendered, React does NOT trigger the lazy dynamic import for `TutorWallet`.
   - Unauthenticated visitors do not download protected chunks.
   - Because `location.pathname.startsWith('/login')` causes `<ProtectedRoute>` to return `null` during route exit, no secondary navigation or re-render loop is triggered.
   - `?redirect=%2Ftutor%2Fincome` is 100% preserved.

### 2.4 Handling Named Exports
1. `LearnerPages.jsx` exports `NewRequest`, `MyRequests`, `RequestDetail` as named exports (Obs 1.2).
2. `TutorPages.jsx` exports `TutorProfile`, `TutorRequests`, `TutorRequestDetail` as named exports (Obs 1.2).
3. If passed directly to `React.lazy(() => import('./features/learner/LearnerPages.jsx'))`, React throws a runtime error because `module.default` is undefined.
4. Using `.then(m => ({ default: m.<NamedExport> }))` adapts any named export into a valid React lazy component without refactoring the source files.

---

## 3. Caveats

1. **Preloading Recommendation**:
   - For highly predictable flows (e.g. Learner clicking "Tìm gia sư", Tutor clicking "Lịch dạy"), route prefetching on hover (`onMouseEnter={() => import('...')}`) can make transitions instantaneous (0ms perceived latency). This can be added as a progressive enhancement without altering router contracts.
2. **Font Loading Considerations**:
   - `tutor-stitch.css` loads 4 TTF files (`jakarta-0.ttf` through `jakarta-3.ttf`, ~253 kB total). These fonts are loaded asynchronously by the browser only when elements using `font-family: 'Plus Jakarta Sans'` render. They do not block initial DOM parsing, but font subsetting or woff2 conversion could be explored in future milestones if further optimization is desired.
3. **FloatingChatWidget Isolation**:
   - `FloatingChatWidget` is mounted globally outside `<Routes>`. It should be wrapped in `<Suspense fallback={null}>` so that it does not block initial page rendering.

---

## 4. Conclusion & Precise Worker Recommendations

### 4.1 Route Subtree Grouping & File Mapping Matrix

| Subtree | Route Paths | Target Component | Export Type |
|---|---|---|---|
| **Public** | `/` | `./features/public/HomePage.jsx` | default |
| | `/learner` | `./features/public/LearnerLanding.jsx` | default |
| | `/tutor` | `./features/public/TutorLanding.jsx` | default |
| | `/help` | `./features/public/HelpCenterPage.jsx` | default |
| | `/safety/trip` | `./features/tutor/TutorTripPage.jsx` | default |
| | `/appeals` | `./features/appeals/UserAppealsPage.jsx` | default |
| **Auth** | `/login` | `./features/auth/LoginPage.jsx` | default |
| | `/reset-password` | `./features/auth/ResetPasswordPage.jsx` | default |
| | `/register` | `./features/auth/RegistrationPage.jsx` | default |
| | `/tutor/register` | `<TutorRegisterRedirect />` | synchronous inline component |
| **Learner** | `/learner/search` | `./features/learner/LearnerSearch.jsx` | default |
| | `/learner/dashboard` | `./features/learner/LearnerDashboard.jsx` | default |
| | `/learner/post-class` | `./features/learner/LearnerPostClass.jsx` | default |
| | `/learner/my-classes` | `./features/learner/LearnerMyClasses.jsx` | default |
| | `/learner/classes/:id` | `./features/learner/LearnerClassDetail.jsx` | default |
| | `/learner/wallet` | `./features/learner/LearnerWallet.jsx` | default |
| | `/learner/schedule` | `./features/learner/LearnerSchedule.jsx` | default |
| | `/tutors/:id` | `./features/learner/TutorProfilePage.jsx` | default |
| | `/requests/new` | `./features/learner/LearnerPages.jsx` | named (`NewRequest`) |
| | `/requests` | `./features/learner/LearnerPages.jsx` | named (`MyRequests`) |
| | `/requests/:id` | `./features/learner/LearnerPages.jsx` | named (`RequestDetail`) |
| **Tutor** | `/tutor/dashboard` | `./features/tutor/TutorDashboard.jsx` | default |
| | `/tutor/timetable` | `./features/tutor/TutorTimetable.jsx` | default |
| | `/tutor/schedule` | `<Navigate to="/tutor/timetable" replace />` | synchronous redirect |
| | `/tutor/availability` | `<Navigate to="/tutor/timetable" replace />` | synchronous redirect |
| | `/tutor/lessons` | `<Navigate to="/tutor/timetable" replace />` | synchronous redirect |
| | `/tutor/wallet` | `./features/tutor/TutorWallet.jsx` | default |
| | `/tutor/income` | `./features/tutor/TutorWallet.jsx` | default (initialTab="income") |
| | `/tutor/find-students` | `./features/tutor/TutorClassSearch.jsx` | default |
| | `/tutor/classes` | `./features/tutor/TutorClasses.jsx` | default |
| | `/tutor/post-class` | `./features/tutor/TutorPostClass.jsx` | default |
| | `/tutor/classes/:id` | `./features/tutor/TutorClassDetail.jsx` | default |
| | `/tutor/profile` | `./features/tutor/TutorPages.jsx` | named (`TutorProfile`) |
| | `/tutor/requests` | `./features/tutor/TutorPages.jsx` | named (`TutorRequests`) |
| | `/tutor/requests/:id` | `./features/tutor/TutorPages.jsx` | named (`TutorRequestDetail`) |
| **Admin** | `/admin/dashboard` | `./features/admin/AdminDashboard.jsx` | default |
| | `/admin/tutors` | `./features/admin/AdminTutorsPage.jsx` | default |
| | `/admin/users` | `./features/admin/AdminUsersPage.jsx` | default |
| | `/admin/reviews` | `./features/admin/AdminReviewsPage.jsx` | default |
| | `/admin/issues` | `./features/admin/AdminIssuesPage.jsx` | default |
| | `/admin/appeals` | `./features/admin/AdminAppealsPage.jsx` | default |
| | `/admin/classes` | `./features/admin/AdminClassesPage.jsx` | default |
| | `/admin/finance` | `./features/admin/AdminFinancePage.jsx` | default |
| | `/admin/subjects` | `./features/admin/AdminSubjectsPage.jsx` | default |
| | `/admin/locations` | `<Navigate to="/admin/dashboard" replace />` | synchronous redirect |
| | `/admin/identity` | `./features/admin/AdminApiWorkspace.jsx` | default (kind="identity") |
| | `/admin/settings` | `./features/admin/AdminSettingsPage.jsx` | default |
| | `/admin/logs` | `./features/admin/AdminLogsPage.jsx` | default |
| **SuperAdmin** | `/super-admin` | `./features/super-admin/SuperAdminDashboard.jsx` | default |
| | `/super-admin/settings` | `./features/super-admin/SuperAdminDashboard.jsx` | default (initialTab="settings") |
| | `/super-admin/logs` | `./features/super-admin/SuperAdminDashboard.jsx` | default (initialTab="logs") |
| **Chat** | `/messages` | `./features/chat/MessagesPage.jsx` | default |
| | Global Chat Widget | `./features/chat/FloatingChatWidget.jsx` | default (wrapped in Suspense fallback=null) |

---

### 4.2 Concrete Implementation Blueprint for Worker

#### File 1: `apps/web/src/design-system/motion/MotionSystem.jsx`
1. **Export `RouteLoadingFallback` component**:
```jsx
/**
 * Accessible, lightweight route loading fallback styled with Warm Coral tokens.
 * Respects prefers-reduced-motion by avoiding spinning indicators.
 */
export function RouteLoadingFallback({ message = 'Đang tải trang…' }) {
  const prefersReduced = useReducedMotion();
  return (
    <div
      role="status"
      aria-live="polite"
      className="tnm-route-fallback"
      style={{
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        justifyContent: 'center',
        minHeight: '52vh',
        gap: '0.875rem',
        color: 'var(--text-muted, #5e6d8a)',
        fontFamily: 'var(--font-ui, system-ui)',
      }}
    >
      <div
        className="tnm-route-fallback__spinner"
        style={{
          width: '36px',
          height: '36px',
          borderRadius: '50%',
          border: '3px solid var(--coral-100, #fff0ed)',
          borderTopColor: 'var(--brand-primary, #d83d2e)',
          animation: prefersReduced ? 'none' : 'tnm-spin 0.8s linear infinite',
        }}
      />
      <span style={{ fontSize: 'var(--text-compact, 0.875rem)', fontWeight: 500 }}>
        {message}
      </span>
    </div>
  );
}
```

2. **Wrap `<FrozenRouteOutlet />` with `<Suspense>` in `AnimatedRouteLayout`**:
```jsx
export function AnimatedRouteLayout() {
  const location = useLocation();
  const prefersReduced = useReducedMotion();
  const outlet = useOutlet();

  if (prefersReduced) {
    return (
      <div className="tnm-route-wrapper tnm-route-enter">
        <Suspense fallback={<RouteLoadingFallback />}>
          <Outlet />
        </Suspense>
      </div>
    );
  }

  return (
    <AnimatePresence mode="wait" initial={false}>
      <motion.div
        key={location.pathname}
        initial={{ opacity: 0.88, y: 6 }}
        animate={{ opacity: 1, y: 0 }}
        exit={{ opacity: 0.88, y: -6 }}
        transition={{
          duration: 0.22,
          ease: EASE_OUT_EXPO,
        }}
        className="tnm-route-wrapper tnm-route-enter"
      >
        <Suspense fallback={<RouteLoadingFallback />}>
          <FrozenRouteOutlet outlet={outlet} />
        </Suspense>
      </motion.div>
    </AnimatePresence>
  );
}
```

3. **Add `@keyframes tnm-spin` in `apps/web/src/design-system/motion/motion-3d.css`**:
```css
@keyframes tnm-spin {
  to {
    transform: rotate(360deg);
  }
}
```

---

#### File 2: `apps/web/src/App.jsx`
1. **Import `React, { Suspense }`** and the motion system components.
2. **Replace static page imports with `React.lazy()`**:
```jsx
import React, { Suspense } from 'react';
import { Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { isApiMode } from './api/mode.js';
import { ProtectedRoute } from './features/auth/AuthNavigation.jsx';
import useDemoAuth from './features/auth/DemoAuthContext.jsx';
import { TutorWorkspaceProvider } from './features/tutor/TutorWorkspaceState.jsx';
import { DemoDomainProvider } from './features/domain/DemoDomainContext.jsx';
import {
  AnimatedRouteLayout,
  ViewportMotionOrchestrator,
  RouteLoadingFallback,
} from './design-system/motion/MotionSystem.jsx';

// 1. Public Subtree
const HomePage = React.lazy(() => import('./features/public/HomePage.jsx'));
const LearnerLanding = React.lazy(() => import('./features/public/LearnerLanding.jsx'));
const TutorLanding = React.lazy(() => import('./features/public/TutorLanding.jsx'));
const HelpCenterPage = React.lazy(() => import('./features/public/HelpCenterPage.jsx'));
const TutorTripPage = React.lazy(() => import('./features/tutor/TutorTripPage.jsx'));
const UserAppealsPage = React.lazy(() => import('./features/appeals/UserAppealsPage.jsx'));

// 2. Auth Subtree
const LoginPage = React.lazy(() => import('./features/auth/LoginPage.jsx'));
const ResetPasswordPage = React.lazy(() => import('./features/auth/ResetPasswordPage.jsx'));
const RegistrationPage = React.lazy(() => import('./features/auth/RegistrationPage.jsx'));

// 3. Learner Subtree
const LearnerSearch = React.lazy(() => import('./features/learner/LearnerSearch.jsx'));
const LearnerDashboard = React.lazy(() => import('./features/learner/LearnerDashboard.jsx'));
const LearnerPostClass = React.lazy(() => import('./features/learner/LearnerPostClass.jsx'));
const LearnerMyClasses = React.lazy(() => import('./features/learner/LearnerMyClasses.jsx'));
const LearnerClassDetail = React.lazy(() => import('./features/learner/LearnerClassDetail.jsx'));
const LearnerWallet = React.lazy(() => import('./features/learner/LearnerWallet.jsx'));
const LearnerSchedule = React.lazy(() => import('./features/learner/LearnerSchedule.jsx'));
const TutorProfilePage = React.lazy(() => import('./features/learner/TutorProfilePage.jsx'));
const MyRequests = React.lazy(() => import('./features/learner/LearnerPages.jsx').then(m => ({ default: m.MyRequests })));
const NewRequest = React.lazy(() => import('./features/learner/LearnerPages.jsx').then(m => ({ default: m.NewRequest })));
const RequestDetail = React.lazy(() => import('./features/learner/LearnerPages.jsx').then(m => ({ default: m.RequestDetail })));

// 4. Tutor Subtree
const TutorDashboard = React.lazy(() => import('./features/tutor/TutorDashboard.jsx'));
const TutorTimetable = React.lazy(() => import('./features/tutor/TutorTimetable.jsx'));
const TutorWallet = React.lazy(() => import('./features/tutor/TutorWallet.jsx'));
const TutorClassSearch = React.lazy(() => import('./features/tutor/TutorClassSearch.jsx'));
const TutorClasses = React.lazy(() => import('./features/tutor/TutorClasses.jsx'));
const TutorPostClass = React.lazy(() => import('./features/tutor/TutorPostClass.jsx'));
const TutorClassDetail = React.lazy(() => import('./features/tutor/TutorClassDetail.jsx'));
const TutorProfile = React.lazy(() => import('./features/tutor/TutorPages.jsx').then(m => ({ default: m.TutorProfile })));
const TutorRequests = React.lazy(() => import('./features/tutor/TutorPages.jsx').then(m => ({ default: m.TutorRequests })));
const TutorRequestDetail = React.lazy(() => import('./features/tutor/TutorPages.jsx').then(m => ({ default: m.TutorRequestDetail })));

// 5. Admin Subtree
const AdminDashboard = React.lazy(() => import('./features/admin/AdminDashboard.jsx'));
const AdminTutorsPage = React.lazy(() => import('./features/admin/AdminTutorsPage.jsx'));
const AdminUsersPage = React.lazy(() => import('./features/admin/AdminUsersPage.jsx'));
const AdminReviewsPage = React.lazy(() => import('./features/admin/AdminReviewsPage.jsx'));
const AdminIssuesPage = React.lazy(() => import('./features/admin/AdminIssuesPage.jsx'));
const AdminAppealsPage = React.lazy(() => import('./features/admin/AdminAppealsPage.jsx'));
const AdminClassesPage = React.lazy(() => import('./features/admin/AdminClassesPage.jsx'));
const AdminFinancePage = React.lazy(() => import('./features/admin/AdminFinancePage.jsx'));
const AdminSubjectsPage = React.lazy(() => import('./features/admin/AdminSubjectsPage.jsx'));
const AdminApiWorkspace = React.lazy(() => import('./features/admin/AdminApiWorkspace.jsx'));
const AdminSettingsPage = React.lazy(() => import('./features/admin/AdminSettingsPage.jsx'));
const AdminLogsPage = React.lazy(() => import('./features/admin/AdminLogsPage.jsx'));

// 6. Super Admin Subtree
const SuperAdminDashboard = React.lazy(() => import('./features/super-admin/SuperAdminDashboard.jsx'));

// 7. Chat Subtree
const MessagesPage = React.lazy(() => import('./features/chat/MessagesPage.jsx'));
const FloatingChatWidget = React.lazy(() => import('./features/chat/FloatingChatWidget.jsx'));
```

3. **Wrap `FloatingChatWidget` in `<Suspense fallback={null}>`**:
```jsx
{(!isApiMode() || ['learner','tutor'].includes(user?.role)) && (
  <Suspense fallback={null}>
    <FloatingChatWidget />
  </Suspense>
)}
```

---

## 5. Verification Method

To verify the implementation once executed by Worker:

### 5.1 Verification Commands
```powershell
# 1. Run full unit test suite (must pass 375/375)
npm --prefix apps/web test

# 2. Run production Vite build and verify bundle reduction
npm --prefix apps/web run build

# 3. Check that main JS bundle is under 450 kB (expected ~320-380 kB, >70% drop)
# and that separate chunks exist for admin, tutor, learner, public subtrees

# 4. Verify auth redirect preservation in Income E2E test
npm --prefix apps/web run test:e2e -- income.spec.js -g "Income route preserves auth redirect" --trace off

# 5. Verify protected navigation keep redirect through login & register (AUTH-001)
npm --prefix apps/web run test:e2e -- auth-regressions.spec.js -g "AUTH-001" --trace off

# 6. Verify timetable read-only invariants and lesson modal opening
npm --prefix apps/web run test:e2e -- schedule-readonly-and-overlap.spec.js --trace off

# 7. Run full income test suite (7 tests)
npm --prefix apps/web run test:e2e -- income.spec.js --trace off
```

### 5.2 Invalidation Conditions
- Main bundle `index-[hash].js` remains over 500 kB after minification.
- Unauthenticated access to `/tutor/income` fails to preserve `?redirect=%2Ftutor%2Fincome`.
- Route transition causes flash of blank page, unmounting of `AnimatedRouteLayout`, or infinite update depth loop.
- Any of the 375 unit tests fail.
