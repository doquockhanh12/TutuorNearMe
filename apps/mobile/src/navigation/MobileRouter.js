import React, { useCallback, useEffect, useState } from 'react';
import { BackHandler } from 'react-native';
import {
  BottomTabBar,
  LEARNER_ROOT_TABS,
  TUTOR_ROOT_TABS,
} from '../components/ui/BottomTabBar';
import DemoAccountSwitcherSheet from '../screens/auth/DemoAccountSwitcherSheet';
import LoginScreen from '../screens/auth/LoginScreen';
import NotificationsScreen from '../screens/auth/NotificationsScreen';
import RegisterScreen from '../screens/auth/RegisterScreen';
import ResetPasswordScreen from '../screens/auth/ResetPasswordScreen';
import WelcomeScreen from '../screens/auth/WelcomeScreen';
import LearnerClassDetailScreen from '../screens/learner/LearnerClassDetailScreen';
import LearnerDashboardScreen from '../screens/learner/LearnerDashboardScreen';
import LearnerMyClassesScreen from '../screens/learner/LearnerMyClassesScreen';
import LearnerNewRequestScreen from '../screens/learner/LearnerNewRequestScreen';
import LearnerPostClassScreen from '../screens/learner/LearnerPostClassScreen';
import LearnerProfileScreen from '../screens/learner/LearnerProfileScreen';
import LearnerRequestsScreen from '../screens/learner/LearnerRequestsScreen';
import LearnerScheduleScreen from '../screens/learner/LearnerScheduleScreen';
import LearnerSearchScreen from '../screens/learner/LearnerSearchScreen';
import LearnerWalletScreen from '../screens/learner/LearnerWalletScreen';
import TutorPublicProfileScreen from '../screens/learner/TutorPublicProfileScreen';
import MobileAttendanceCaptureScreen from '../screens/mobile/MobileAttendanceCaptureScreen';
import NativeEkycScreen from '../screens/mobile/NativeEkycScreen';
import SafetyTripScreen from '../screens/mobile/SafetyTripScreen';
import HelpCenterScreen from '../screens/shared/HelpCenterScreen';
import UserAppealsScreen from '../screens/shared/UserAppealsScreen';
import TutorClassDetailScreen from '../screens/tutor/TutorClassDetailScreen';
import TutorClassesScreen from '../screens/tutor/TutorClassesScreen';
import TutorDashboardScreen from '../screens/tutor/TutorDashboardScreen';
import TutorFindStudentsScreen from '../screens/tutor/TutorFindStudentsScreen';
import TutorOfferingsManageScreen from '../screens/tutor/TutorOfferingsManageScreen';
import TutorPostClassScreen from '../screens/tutor/TutorPostClassScreen';
import TutorProfileScreen from '../screens/tutor/TutorProfileScreen';
import TutorRequestsScreen from '../screens/tutor/TutorRequestsScreen';
import TutorTimetableScreen from '../screens/tutor/TutorTimetableScreen';
import TutorWalletScreen from '../screens/tutor/TutorWalletScreen';
import { useMobileAuth } from '../store/MobileAuthContext';
import { useMobileDomain } from '../store/MobileDomainContext';

const LEARNER_TAB_KEYS = new Set(LEARNER_ROOT_TABS.map((t) => t.key));
const TUTOR_TAB_KEYS = new Set(TUTOR_ROOT_TABS.map((t) => t.key));

const LEARNER_ALLOWED_ROUTES = new Set([
  ...LEARNER_TAB_KEYS,
  'TutorPublicProfile',
  'LearnerNewRequest',
  'LearnerPostClass',
  'LearnerRequests',
  'LearnerClassDetail',
  'LearnerProfile',
  'Notifications',
  'SafetyTrip',
  'UserAppeals',
  'HelpCenter',
]);

const TUTOR_ALLOWED_ROUTES = new Set([
  ...TUTOR_TAB_KEYS,
  'TutorPostClass',
  'TutorOfferingsManage',
  'TutorRequests',
  'TutorClassDetail',
  'TutorProfile',
  'NativeEkyc',
  'MobileAttendanceCapture',
  'TutorPublicProfile',
  'Notifications',
  'SafetyTrip',
  'UserAppeals',
  'HelpCenter',
]);

export default function MobileRouter() {
  const { user, quickDemoLogin, logout } = useMobileAuth();
  const { notifications = [] } = useMobileDomain();

  const [authStack, setAuthStack] = useState(['Welcome']);
  const [activeTab, setActiveTab] = useState('LearnerDashboard');
  const [appStack, setAppStack] = useState([]);
  const [switcherOpen, setSwitcherOpen] = useState(false);

  const isTutor = user?.role === 'tutor';
  const defaultTab = isTutor ? 'TutorDashboard' : 'LearnerDashboard';

  // Reset stack cleanly when logged-in user/role changes
  useEffect(() => {
    if (!user) {
      setAuthStack(['Welcome']);
      setAppStack([]);
      return;
    }
    setActiveTab(user.role === 'tutor' ? 'TutorDashboard' : 'LearnerDashboard');
    setAppStack([]);
  }, [user?.id, user?.role, user?.appealOnly]);

  const pushAuth = useCallback((screen) => {
    setAuthStack((prev) => [...prev, screen]);
  }, []);

  const popAuth = useCallback(() => {
    setAuthStack((prev) => (prev.length > 1 ? prev.slice(0, -1) : ['Welcome']));
  }, []);

  const navigate = useCallback(
    (routeName, params = {}) => {
      if (!user) {
        if (['Welcome', 'Login', 'Register', 'ResetPassword', 'HelpCenter'].includes(routeName)) {
          setAuthStack((prev) => [...prev, routeName]);
        }
        return;
      }
      if (user.appealOnly && !['UserAppeals', 'HelpCenter'].includes(routeName)) {
        return;
      }
      const allowed = isTutor ? TUTOR_ALLOWED_ROUTES : LEARNER_ALLOWED_ROUTES;
      if (!allowed.has(routeName)) {
        setActiveTab(defaultTab);
        setAppStack([]);
        return;
      }
      const tabSet = isTutor ? TUTOR_TAB_KEYS : LEARNER_TAB_KEYS;
      if (tabSet.has(routeName) && Object.keys(params || {}).length === 0) {
        setActiveTab(routeName);
        setAppStack([]);
        return;
      }
      setAppStack((prev) => [...prev, { name: routeName, params }]);
    },
    [user, isTutor, defaultTab],
  );

  const goBack = useCallback(() => {
    if (!user) {
      if (authStack.length > 1) {
        popAuth();
        return true;
      }
      return false;
    }
    if (appStack.length > 0) {
      setAppStack((prev) => prev.slice(0, -1));
      return true;
    }
    if (activeTab !== defaultTab) {
      setActiveTab(defaultTab);
      return true;
    }
    return false;
  }, [user, authStack.length, appStack.length, activeTab, defaultTab, popAuth]);

  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      if (switcherOpen) {
        setSwitcherOpen(false);
        return true;
      }
      return goBack();
    });
    return () => sub.remove();
  }, [goBack, switcherOpen]);

  const handleQuickDemo = useCallback(
    (accountId) => {
      quickDemoLogin(accountId);
    },
    [quickDemoLogin],
  );

  const handleAfterSwitch = useCallback((nextUser) => {
    setActiveTab(nextUser?.role === 'tutor' ? 'TutorDashboard' : 'LearnerDashboard');
    setAppStack([]);
  }, []);

  const unreadCount = user?.id
    ? notifications.filter((n) => n.recipientId === user.id && !n.isRead).length
    : 0;

  let content = null;

  if (!user) {
    const topAuth = authStack[authStack.length - 1] || 'Welcome';
    if (topAuth === 'Login') {
      content = (
        <LoginScreen
          onBack={popAuth}
          onGoRegister={() => pushAuth('Register')}
          onGoForgot={() => pushAuth('ResetPassword')}
        />
      );
    } else if (topAuth === 'Register') {
      content = <RegisterScreen onBack={popAuth} />;
    } else if (topAuth === 'ResetPassword') {
      content = <ResetPasswordScreen onBack={popAuth} />;
    } else if (topAuth === 'HelpCenter') {
      content = <HelpCenterScreen goBack={popAuth} />;
    } else {
      content = (
        <WelcomeScreen
          onGoLogin={() => pushAuth('Login')}
          onGoRegister={() => pushAuth('Register')}
          onQuickDemo={handleQuickDemo}
          onGoHelp={() => pushAuth('HelpCenter')}
        />
      );
    }
  } else {
    const currentStackEntry =
      user.appealOnly && appStack.length === 0
        ? { name: 'UserAppeals', params: {} }
        : appStack[appStack.length - 1] || { name: activeTab, params: {} };
    const routeName = currentStackEntry.name;
    const isRootTab = !user.appealOnly && appStack.length === 0;
    const tabs = isTutor ? TUTOR_ROOT_TABS : LEARNER_ROOT_TABS;
    const bottomTabs = isRootTab ? (
      <BottomTabBar
        tabs={tabs}
        activeTab={activeTab}
        onSelectTab={(tabKey) => {
          setActiveTab(tabKey);
          setAppStack([]);
        }}
      />
    ) : null;

    if (routeName === 'Notifications') {
      content = (
        <NotificationsScreen
          onBack={() => goBack()}
          onNavigate={(target, params) => navigate(target, params)}
        />
      );
    } else if (routeName === 'LearnerDashboard') {
      content = (
        <LearnerDashboardScreen
          routeParams={currentStackEntry.params}
          navigate={navigate}
          goBack={goBack}
          openSwitcher={() => setSwitcherOpen(true)}
          bottomTabs={bottomTabs}
        />
      );
    } else if (routeName === 'LearnerSearch') {
      content = (
        <LearnerSearchScreen
          routeParams={currentStackEntry.params}
          navigate={navigate}
          goBack={goBack}
          openSwitcher={() => setSwitcherOpen(true)}
          bottomTabs={bottomTabs}
        />
      );
    } else if (routeName === 'TutorPublicProfile') {
      content = (
        <TutorPublicProfileScreen
          routeParams={currentStackEntry.params}
          navigate={navigate}
          goBack={goBack}
        />
      );
    } else if (routeName === 'LearnerNewRequest') {
      content = (
        <LearnerNewRequestScreen
          routeParams={currentStackEntry.params}
          navigate={navigate}
          goBack={goBack}
        />
      );
    } else if (routeName === 'LearnerPostClass') {
      content = (
        <LearnerPostClassScreen
          routeParams={currentStackEntry.params}
          navigate={navigate}
          goBack={goBack}
        />
      );
    } else if (routeName === 'LearnerRequests') {
      content = (
        <LearnerRequestsScreen
          routeParams={currentStackEntry.params}
          navigate={navigate}
          goBack={goBack}
        />
      );
    } else if (routeName === 'LearnerMyClasses') {
      content = (
        <LearnerMyClassesScreen
          routeParams={currentStackEntry.params}
          navigate={navigate}
          openSwitcher={() => setSwitcherOpen(true)}
          bottomTabs={bottomTabs}
        />
      );
    } else if (routeName === 'LearnerClassDetail') {
      content = (
        <LearnerClassDetailScreen
          routeParams={currentStackEntry.params}
          navigate={navigate}
          goBack={goBack}
        />
      );
    } else if (routeName === 'LearnerSchedule') {
      content = (
        <LearnerScheduleScreen
          routeParams={currentStackEntry.params}
          navigate={navigate}
          openSwitcher={() => setSwitcherOpen(true)}
          bottomTabs={bottomTabs}
        />
      );
    } else if (routeName === 'LearnerWallet') {
      content = (
        <LearnerWalletScreen
          routeParams={currentStackEntry.params}
          navigate={navigate}
          openSwitcher={() => setSwitcherOpen(true)}
          bottomTabs={bottomTabs}
        />
      );
    } else if (routeName === 'LearnerProfile') {
      content = (
        <LearnerProfileScreen
          routeParams={currentStackEntry.params}
          navigate={navigate}
          goBack={goBack}
          openSwitcher={() => setSwitcherOpen(true)}
        />
      );
    } else if (routeName === 'TutorDashboard') {
      content = (
        <TutorDashboardScreen
          routeParams={currentStackEntry.params}
          navigate={navigate}
          openSwitcher={() => setSwitcherOpen(true)}
          bottomTabs={bottomTabs}
        />
      );
    } else if (routeName === 'TutorPostClass') {
      content = (
        <TutorPostClassScreen
          routeParams={currentStackEntry.params}
          navigate={navigate}
          goBack={goBack}
        />
      );
    } else if (routeName === 'TutorOfferingsManage') {
      content = (
        <TutorOfferingsManageScreen
          routeParams={currentStackEntry.params}
          navigate={navigate}
          goBack={goBack}
        />
      );
    } else if (routeName === 'TutorFindStudents') {
      content = (
        <TutorFindStudentsScreen
          routeParams={currentStackEntry.params}
          navigate={navigate}
          openSwitcher={() => setSwitcherOpen(true)}
          bottomTabs={bottomTabs}
        />
      );
    } else if (routeName === 'TutorRequests') {
      content = (
        <TutorRequestsScreen
          routeParams={currentStackEntry.params}
          navigate={navigate}
          goBack={goBack}
        />
      );
    } else if (routeName === 'TutorClasses') {
      content = (
        <TutorClassesScreen
          routeParams={currentStackEntry.params}
          navigate={navigate}
          openSwitcher={() => setSwitcherOpen(true)}
          bottomTabs={bottomTabs}
        />
      );
    } else if (routeName === 'TutorClassDetail') {
      content = (
        <TutorClassDetailScreen
          routeParams={currentStackEntry.params}
          navigate={navigate}
          goBack={goBack}
        />
      );
    } else if (routeName === 'TutorTimetable') {
      content = (
        <TutorTimetableScreen
          routeParams={currentStackEntry.params}
          navigate={navigate}
          openSwitcher={() => setSwitcherOpen(true)}
          bottomTabs={bottomTabs}
        />
      );
    } else if (routeName === 'TutorWallet') {
      content = (
        <TutorWalletScreen
          routeParams={currentStackEntry.params}
          navigate={navigate}
          openSwitcher={() => setSwitcherOpen(true)}
          bottomTabs={bottomTabs}
        />
      );
    } else if (routeName === 'TutorProfile') {
      content = (
        <TutorProfileScreen
          routeParams={currentStackEntry.params}
          navigate={navigate}
          goBack={goBack}
          openSwitcher={() => setSwitcherOpen(true)}
        />
      );
    } else if (routeName === 'NativeEkyc') {
      content = <NativeEkycScreen goBack={goBack} />;
    } else if (routeName === 'MobileAttendanceCapture') {
      content = (
        <MobileAttendanceCaptureScreen
          routeParams={currentStackEntry.params}
          goBack={goBack}
        />
      );
    } else if (routeName === 'SafetyTrip') {
      content = (
        <SafetyTripScreen
          routeParams={currentStackEntry.params}
          navigate={navigate}
          goBack={goBack}
        />
      );
    } else if (routeName === 'UserAppeals') {
      content = (
        <UserAppealsScreen
          goBack={goBack}
          openSwitcher={() => setSwitcherOpen(true)}
        />
      );
    } else if (routeName === 'HelpCenter') {
      content = <HelpCenterScreen goBack={goBack} />;
    } else if (isTutor) {
      content = (
        <TutorDashboardScreen
          routeParams={currentStackEntry.params}
          navigate={navigate}
          openSwitcher={() => setSwitcherOpen(true)}
          bottomTabs={bottomTabs}
        />
      );
    } else {
      content = (
        <LearnerDashboardScreen
          routeParams={currentStackEntry.params}
          navigate={navigate}
          openSwitcher={() => setSwitcherOpen(true)}
          bottomTabs={bottomTabs}
        />
      );
    }
  }

  return (
    <>
      {content}
      <DemoAccountSwitcherSheet
        visible={switcherOpen}
        onClose={() => setSwitcherOpen(false)}
        onAfterSwitch={handleAfterSwitch}
      />
    </>
  );
}
