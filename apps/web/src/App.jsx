import React, { Suspense } from 'react';
import { Spinner } from '@astryxdesign/core';
import { Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { isApiMode } from './api/mode.js';
import { ProtectedRoute } from './features/auth/AuthNavigation.jsx';
import useDemoAuth from './features/auth/DemoAuthContext.jsx';
import { TutorWorkspaceProvider } from './features/tutor/TutorWorkspaceState.jsx';
import { DemoDomainProvider } from './features/domain/DemoDomainContext.jsx';
import { AppErrorBoundary, NotFoundPage, ForbiddenPage, ServerErrorPage } from './features/public/ErrorPages.jsx';
import {
  AnimatedRouteLayout,
  ViewportMotionOrchestrator,
  RouteLoadingFallback,
} from './design-system/motion/MotionSystem.jsx';

// 1. Public Subtree (HomePage eager for instant landing LCP; secondary public pages lazy)
import HomePage from './features/public/HomePage.jsx';
const LearnerLanding = React.lazy(() => import('./features/public/LearnerLanding.jsx'));
const TutorLanding = React.lazy(() => import('./features/public/TutorLanding.jsx'));
const HelpCenterPage = React.lazy(() => import('./features/public/HelpCenterPage.jsx'));
const LegalPoliciesPage = React.lazy(() => import('./features/public/LegalPoliciesPage.jsx'));
const CharityFundPage = React.lazy(() => import('./features/charity/CharityFundPage.jsx'));
const TutorTripPage = React.lazy(() => import('./features/tutor/TutorTripPage.jsx'));
const UserAppealsPage = React.lazy(() => import('./features/appeals/UserAppealsPage.jsx'));

// 2. Auth Subtree (LoginPage eager for instant auth redirects; secondary auth pages lazy)
import LoginPage from './features/auth/LoginPage.jsx';
const ResetPasswordPage = React.lazy(() => import('./features/auth/ResetPasswordPage.jsx'));
const RegistrationPage = React.lazy(() => import('./features/auth/RegistrationPage.jsx'));
const RegisterEntryPage = React.lazy(() => import('./features/auth/RegisterEntryPage.jsx'));
const AuthRoleSelectPage = React.lazy(() => import('./features/auth/AuthRoleSelectPage.jsx'));
const CreateSecondRolePage = React.lazy(() => import('./features/auth/CreateSecondRolePage.jsx'));
const AuthCallbackPage = React.lazy(() => import('./features/auth/AuthCallbackPage.jsx'));
const OnboardingPage = React.lazy(() => import('./features/auth/OnboardingPage.jsx'));
const AccountSecurityPage = React.lazy(() => import('./features/auth/AccountSecurityPage.jsx'));

// 3. Learner Subtree
const LearnerMapPage = React.lazy(() => import('./features/learner/LearnerMapPage.jsx'));
const LearnerSearch = React.lazy(() => import('./features/learner/LearnerSearch.jsx'));
const LearnerDashboard = React.lazy(() => import('./features/learner/LearnerDashboard.jsx'));
const LearnerPostClass = React.lazy(() => import('./features/learner/LearnerPostClass.jsx'));
const LearnerMyClasses = React.lazy(() => import('./features/learner/LearnerMyClasses.jsx'));
const LearnerClassDetail = React.lazy(() => import('./features/learner/LearnerClassDetail.jsx'));
const LearnerWallet = React.lazy(() => import('./features/learner/LearnerWallet.jsx'));
const LearnerSchedule = React.lazy(() => import('./features/learner/LearnerSchedule.jsx'));
const LearnerProfilePage = React.lazy(() => import('./features/learner/LearnerProfilePage.jsx'));
const TutorProfilePage = React.lazy(() => import('./features/learner/TutorProfilePage.jsx'));
const MyRequests = React.lazy(() => import('./features/learner/LearnerPages.jsx').then(m => ({ default: m.MyRequests })));
const NewRequest = React.lazy(() => import('./features/learner/LearnerPages.jsx').then(m => ({ default: m.NewRequest })));
const RequestDetail = React.lazy(() => import('./features/learner/LearnerPages.jsx').then(m => ({ default: m.RequestDetail })));

// 4. Tutor Subtree
const TutorDashboard = React.lazy(() => import('./features/tutor/TutorDashboard.jsx'));
const TutorPostClass = React.lazy(() => import('./features/tutor/TutorPostClass.jsx'));
const TutorClassSearch = React.lazy(() => import('./features/tutor/TutorClassSearch.jsx'));
const TutorClasses = React.lazy(() => import('./features/tutor/TutorClasses.jsx'));
const TutorClassDetail = React.lazy(() => import('./features/tutor/TutorClassDetail.jsx'));
const TutorTimetable = React.lazy(() => import('./features/tutor/TutorTimetable.jsx'));
const TutorWallet = React.lazy(() => import('./features/tutor/TutorWallet.jsx'));
const TutorRewardsPage = React.lazy(() => import('./features/tutor/TutorRewardsPage.jsx'));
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
const AdminSettingsPage = React.lazy(() => import('./features/admin/AdminSettingsPage.jsx'));
const AdminPoliciesPage = React.lazy(() => import('./features/admin/AdminSettingsPage.jsx').then(m => ({ default: m.AdminPoliciesPage })));
const AdminLogsPage = React.lazy(() => import('./features/admin/AdminLogsPage.jsx'));
const AdminApiWorkspace = React.lazy(() => import('./features/admin/AdminApiWorkspace.jsx'));

// 6. Super Admin Subtree
const SuperAdminDashboard = React.lazy(() => import('./features/super-admin/SuperAdminDashboard.jsx'));

// 7. Error Subtree & Safe Redirects
function MessagesDisabledRedirect() {
  const { user, loading } = useDemoAuth();
  if (loading) return <Spinner label="Đang khôi phục phiên đăng nhập…" />;
  const target =
    user?.role === 'tutor'
      ? '/tutor/dashboard'
      : user?.role === 'admin'
        ? '/admin/dashboard'
        : user?.role === 'super_admin'
          ? '/super-admin'
          : user?.role === 'learner'
            ? '/learner/dashboard'
            : '/';
  return <Navigate to={target} replace />;
}

function Protected({ role, children }) { return <ProtectedRoute role={role}>{children}</ProtectedRoute>; }

function TutorRegisterRedirect() {
  const location = useLocation();
  if (location.pathname.startsWith('/register')) return null;
  const searchParams = new URLSearchParams(location.search);
  searchParams.set('role', 'tutor');
  return <Navigate to={`/register/start?${searchParams.toString()}`} replace />;
}

export default function App() {
  const { user } = useDemoAuth();
  // Super Admin is an isolated console: do not mount learner/tutor chat widgets.
  if (user?.role === 'super_admin') return (
    <AppErrorBoundary>
      <DemoDomainProvider>
        <ViewportMotionOrchestrator />
        <Suspense fallback={<RouteLoadingFallback />}>
          <Routes>
            <Route element={<AnimatedRouteLayout />}>
              <Route path="/super-admin" element={<Protected role="super_admin"><SuperAdminDashboard tab="admins" /></Protected>} />
              <Route path="/super-admin/settings" element={<Protected role="super_admin"><SuperAdminDashboard tab="settings" /></Protected>} />
              <Route path="/super-admin/logs" element={<Protected role="super_admin"><SuperAdminDashboard tab="logs" /></Protected>} />
              <Route path="/reset-password" element={<ResetPasswordPage />} />
              <Route path="/auth/callback" element={<AuthCallbackPage />} />
              <Route path="/auth/onboarding" element={<OnboardingPage />} />
              <Route path="/auth/select-role" element={<AuthRoleSelectPage />} />
              <Route path="/auth/create-role" element={<CreateSecondRolePage />} />
              <Route path="/account/security" element={<Protected><AccountSecurityPage /></Protected>} />
              <Route path="/messages" element={<MessagesDisabledRedirect />} />
              <Route path="/error/403" element={<ForbiddenPage />} />
              <Route path="/error/500" element={<ServerErrorPage code="500" />} />
              <Route path="/error/505" element={<ServerErrorPage code="505" />} />
              <Route path="*" element={<NotFoundPage />} />
            </Route>
          </Routes>
        </Suspense>
      </DemoDomainProvider>
    </AppErrorBoundary>
  );
  return (
    <AppErrorBoundary>
      <TutorWorkspaceProvider>
        <ViewportMotionOrchestrator />
        <Suspense fallback={<RouteLoadingFallback />}>
          <Routes>
          <Route element={<AnimatedRouteLayout />}>
            <Route path="/" element={<HomePage />} /><Route path="/learner" element={<LearnerLanding />} /><Route path="/tutor" element={<TutorLanding />} />
            <Route path="/help" element={<HelpCenterPage />} />
            <Route path="/policies" element={<LegalPoliciesPage />} />
            <Route path="/charity" element={<CharityFundPage shellMode="auto" />} />
            <Route path="/safety/trip" element={<TutorTripPage />} />
            <Route path="/login" element={<LoginPage />} /><Route path="/reset-password" element={<ResetPasswordPage />} /><Route path="/register" element={<RegistrationPage />} /><Route path="/register/start" element={<RegisterEntryPage />} /><Route path="/tutor/register" element={<TutorRegisterRedirect />} />
            <Route path="/auth/callback" element={<AuthCallbackPage />} /><Route path="/auth/onboarding" element={<OnboardingPage />} /><Route path="/auth/select-role" element={<AuthRoleSelectPage />} /><Route path="/auth/create-role" element={<CreateSecondRolePage />} /><Route path="/account/security" element={<Protected><AccountSecurityPage /></Protected>} />
            <Route path="/learner/search" element={<Protected role="learner"><LearnerSearch /></Protected>} />

            <Route path="/learner/map" element={<Protected role="learner"><LearnerMapPage /></Protected>} />
            <Route path="/learner/dashboard" element={<Protected role="learner"><LearnerDashboard /></Protected>} />
            <Route path="/learner/post-class" element={<Protected role="learner"><LearnerPostClass /></Protected>} />
            <Route path="/learner/my-classes" element={<Protected role="learner"><LearnerMyClasses /></Protected>} />
            <Route path="/learner/classes/:id" element={<Protected role="learner"><LearnerClassDetail /></Protected>} />
            <Route path="/learner/wallet" element={<Protected role="learner"><LearnerWallet /></Protected>} />
            <Route path="/learner/charity" element={<Protected role="learner"><CharityFundPage shellMode="learner" /></Protected>} />
            <Route path="/learner/schedule" element={<Protected role="learner"><LearnerSchedule /></Protected>} />
            <Route path="/learner/profile" element={<Protected role="learner"><LearnerProfilePage /></Protected>} />
            <Route path="/tutor/timetable" element={<Protected role="tutor"><TutorTimetable /></Protected>} />
            <Route path="/tutor/schedule" element={<Protected role="tutor"><Navigate to="/tutor/timetable" replace /></Protected>} />
            <Route path="/tutor/wallet" element={<Protected role="tutor"><TutorWallet /></Protected>} />
            <Route path="/tutor/rewards" element={<Protected role="tutor"><TutorRewardsPage /></Protected>} />
            <Route path="/tutor/charity" element={<Protected role="tutor"><CharityFundPage shellMode="tutor" /></Protected>} />
            <Route path="/tutor/income" element={<Protected role="tutor"><TutorWallet initialTab="income" /></Protected>} />

            <Route path="/tutor/map" element={<Protected role="tutor"><Navigate to="/tutor/find-students" replace /></Protected>} />
            <Route path="/tutor/find-students" element={<Protected role="tutor"><TutorClassSearch /></Protected>} />
            <Route path="/tutor/classes" element={<Protected role="tutor"><TutorClasses /></Protected>} />
            <Route path="/tutor/post-class" element={<Protected role="tutor"><TutorPostClass /></Protected>} />
            <Route path="/tutor/classes/:id" element={<Protected role="tutor"><TutorClassDetail /></Protected>} />
            <Route path="/tutors/:id" element={<Protected role="learner"><TutorProfilePage /></Protected>} />
            <Route path="/requests/new" element={<Protected role="learner"><NewRequest /></Protected>} /><Route path="/requests" element={<Protected role="learner"><MyRequests /></Protected>} /><Route path="/requests/:id" element={<Protected role="learner"><RequestDetail /></Protected>} />
            <Route path="/messages" element={<MessagesDisabledRedirect />} />
            <Route path="/tutor/dashboard" element={<Protected role="tutor"><TutorDashboard /></Protected>} /><Route path="/tutor/profile" element={<Protected role="tutor"><TutorProfile /></Protected>} /><Route path="/tutor/availability" element={<Protected role="tutor"><Navigate to="/tutor/timetable" replace /></Protected>} /><Route path="/tutor/requests" element={<Protected role="tutor"><TutorRequests /></Protected>} /><Route path="/tutor/requests/:id" element={<Protected role="tutor"><TutorRequestDetail /></Protected>} /><Route path="/tutor/lessons" element={<Protected role="tutor"><Navigate to="/tutor/timetable" replace /></Protected>} />
            <Route path="/super-admin" element={<Protected role="super_admin"><SuperAdminDashboard /></Protected>} />
            <Route path="/super-admin/settings" element={<Protected role="super_admin"><SuperAdminDashboard tab="settings" /></Protected>} />
            <Route path="/super-admin/logs" element={<Protected role="super_admin"><SuperAdminDashboard tab="logs" /></Protected>} />
            <Route path="/admin/dashboard" element={<Protected role="admin"><AdminDashboard /></Protected>} />
            <Route path="/admin/tutors" element={<Protected role="admin"><AdminTutorsPage /></Protected>} />
            <Route path="/admin/users" element={<Protected role="admin"><AdminUsersPage /></Protected>} />
            <Route path="/admin/reviews" element={<Protected role="admin"><AdminReviewsPage /></Protected>} />
            <Route path="/admin/issues" element={<Protected role="admin"><AdminIssuesPage /></Protected>} />
            <Route path="/admin/appeals" element={<Protected role="admin"><AdminAppealsPage /></Protected>} />
            <Route path="/admin/classes" element={<Protected role="admin"><AdminClassesPage /></Protected>} />
            <Route path="/admin/finance" element={<Protected role="admin"><AdminFinancePage /></Protected>} />
            <Route path="/admin/subjects" element={<Protected role="admin"><AdminSubjectsPage /></Protected>} />
            <Route path="/admin/locations" element={<Navigate to="/admin/dashboard" replace />} />
            <Route path="/admin/identity" element={<Protected role="admin"><AdminApiWorkspace kind="identity" /></Protected>} />
            <Route path="/admin/settings" element={<Protected role="admin"><AdminSettingsPage /></Protected>} />
            <Route path="/admin/policies" element={<Protected role="admin"><AdminPoliciesPage /></Protected>} />
            <Route path="/admin/logs" element={<Protected role="admin"><AdminLogsPage /></Protected>} />
            <Route path="/appeals" element={<UserAppealsPage />} />
            <Route path="/error/403" element={<ForbiddenPage />} />
            <Route path="/error/500" element={<ServerErrorPage code="500" />} />
            <Route path="/error/505" element={<ServerErrorPage code="505" />} />
            <Route path="*" element={<NotFoundPage />} />
          </Route>
        </Routes>
      </Suspense>
    </TutorWorkspaceProvider>
    </AppErrorBoundary>
  );
}
