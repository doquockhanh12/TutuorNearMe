import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { BackHandler } from 'react-native';
import {
  LEARNER_ROOT_TABS,
  LucianBottomTabBar,
  TUTOR_ROOT_TABS,
} from '../components/lucian/LucianBottomTabBar';
import AccountSecurityScreen from '../screens/auth/AccountSecurityScreen';
import LandingHomeScreen from '../screens/auth/LandingHomeScreen';
import LoginScreen from '../screens/auth/LoginScreen';
import NotificationsScreen from '../screens/auth/NotificationsScreen';
import RegisterScreen from '../screens/auth/RegisterScreen';
import ResetPasswordScreen from '../screens/auth/ResetPasswordScreen';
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
import CharityFundScreen from '../screens/shared/CharityFundScreen';
import HelpCenterScreen from '../screens/shared/HelpCenterScreen';
import LegalPoliciesScreen from '../screens/shared/LegalPoliciesScreen';
import UserAppealsScreen from '../screens/shared/UserAppealsScreen';
import TutorClassDetailScreen from '../screens/tutor/TutorClassDetailScreen';
import TutorClassesScreen from '../screens/tutor/TutorClassesScreen';
import TutorDashboardScreen from '../screens/tutor/TutorDashboardScreen';
import TutorFindStudentsScreen from '../screens/tutor/TutorFindStudentsScreen';
import TutorOfferingsManageScreen from '../screens/tutor/TutorOfferingsManageScreen';
import TutorPostClassScreen from '../screens/tutor/TutorPostClassScreen';
import TutorProfileScreen from '../screens/tutor/TutorProfileScreen';
import TutorRequestsScreen from '../screens/tutor/TutorRequestsScreen';
import TutorRewardsScreen from '../screens/tutor/TutorRewardsScreen';
import TutorTimetableScreen from '../screens/tutor/TutorTimetableScreen';
import TutorWalletScreen from '../screens/tutor/TutorWalletScreen';
import { useMobileAuth } from '../store/MobileAuthContext';
import { useMobileDomain } from '../store/MobileDomainContext';
import { useAppTheme } from '../theme/ThemeContext';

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
  'AccountSecurity',
  'Notifications',
  'SafetyTrip',
  'UserAppeals',
  'CharityFund',
  'LegalPolicies',
  'HelpCenter',
]);

const TUTOR_ALLOWED_ROUTES = new Set([
  ...TUTOR_TAB_KEYS,
  'TutorPostClass',
  'TutorOfferingsManage',
  'TutorRequests',
  'TutorClassDetail',
  'TutorProfile',
  'TutorRewards',
  'NativeEkyc',
  'MobileAttendanceCapture',
  'TutorPublicProfile',
  'AccountSecurity',
  'Notifications',
  'SafetyTrip',
  'UserAppeals',
  'CharityFund',
  'LegalPolicies',
  'HelpCenter',
]);

/**
 * Clean-Slate Coral Bloom Mobile Router.
 * Strictly enforces role isolation, suspended appeal-only lock, and zero TopAppBar Demo Switcher.
 */
export default function MobileRouter() {
  const { user, logout } = useMobileAuth();
  const { notifications = [] } = useMobileDomain();
  const { isDark, toggleTheme } = useAppTheme();

  const [authStack, setAuthStack] = useState([{ name: 'LandingHome', params: {} }]);
  const [activeTab, setActiveTab] = useState('LearnerDashboard');
  const [appStack, setAppStack] = useState([]);

  const isTutor = user?.role === 'tutor';
  const defaultTab = isTutor ? 'TutorDashboard' : 'LearnerDashboard';

  useEffect(() => {
    if (!user) {
      setAuthStack([{ name: 'LandingHome', params: {} }]);
      setAppStack([]);
      return;
    }
    setActiveTab(user.role === 'tutor' ? 'TutorDashboard' : 'LearnerDashboard');
    setAppStack([]);
  }, [user?.id, user?.role, user?.appealOnly]);

  const pushAuth = useCallback((name, params = {}) => {
    setAuthStack((prev) => [...prev, { name, params }]);
  }, []);

  const popAuth = useCallback(() => {
    setAuthStack((prev) => (prev.length > 1 ? prev.slice(0, -1) : [{ name: 'LandingHome', params: {} }]));
  }, []);

  const navigate = useCallback(
    (routeName, params = {}) => {
      if (!user) {
        if (
          ['LandingHome', 'Login', 'Register', 'ResetPassword', 'CharityFund', 'LegalPolicies', 'HelpCenter'].includes(
            routeName,
          )
        ) {
          pushAuth(routeName, params);
        }
        return;
      }
      if (user.appealOnly && !['UserAppeals', 'HelpCenter', 'LegalPolicies'].includes(routeName)) {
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
    [user, isTutor, defaultTab, pushAuth],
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
    const sub = BackHandler.addEventListener('hardwareBackPress', () => goBack());
    return () => sub.remove();
  }, [goBack]);

  const unreadCount = useMemo(
    () => (user?.id ? notifications.filter((n) => n.recipientId === user.id && !n.isRead).length : 0),
    [notifications, user?.id],
  );

  const avatarInitials = useMemo(() => {
    const parts = String(user?.fullName || 'TN')
      .trim()
      .split(/\s+/);
    if (parts.length >= 2) {
      return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
    }
    return String(user?.fullName || 'TN').slice(0, 2).toUpperCase();
  }, [user?.fullName]);

  const avatarMenuItems = useMemo(() => {
    if (!user) return [];
    return [
      {
        key: 'profile',
        label: isTutor ? 'Hồ sơ gia sư' : 'Hồ sơ cá nhân',
        icon: 'user',
        onPress: () => navigate(isTutor ? 'TutorProfile' : 'LearnerProfile'),
      },
      {
        key: 'wallet',
        label: isTutor ? 'Ví & Thu nhập' : 'Ví học viên',
        icon: 'wallet',
        onPress: () => navigate(isTutor ? 'TutorWallet' : 'LearnerWallet'),
      },
      ...(isTutor
        ? [
            {
              key: 'rewards',
              label: 'Tutor Rewards V2',
              icon: 'award',
              onPress: () => navigate('TutorRewards'),
            },
          ]
        : []),
      {
        key: 'security',
        label: 'Bảo mật tài khoản',
        icon: 'shield-check',
        onPress: () => navigate('AccountSecurity'),
      },
      {
        key: 'theme',
        label: isDark ? 'Chuyển giao diện Sáng' : 'Chuyển giao diện Tối',
        icon: isDark ? 'sun' : 'moon',
        onPress: toggleTheme,
      },
      {
        key: 'charity',
        label: 'Quỹ Từ Thiện',
        icon: 'heart',
        dividerBefore: true,
        onPress: () => navigate('CharityFund'),
      },
      {
        key: 'policies',
        label: 'Chính sách & Điều khoản',
        icon: 'file-text',
        onPress: () => navigate('LegalPolicies'),
      },
      {
        key: 'help',
        label: 'Trung tâm Trợ giúp',
        icon: 'help-circle',
        onPress: () => navigate('HelpCenter'),
      },
      {
        key: 'logout',
        label: 'Đăng xuất',
        icon: 'log-out',
        danger: true,
        dividerBefore: true,
        onPress: logout,
      },
    ];
  }, [user, isTutor, isDark, toggleTheme, navigate, logout]);

  if (!user) {
    const topAuth = authStack[authStack.length - 1] || { name: 'LandingHome', params: {} };
    if (topAuth.name === 'Login') {
      return (
        <LoginScreen
          onBack={popAuth}
          onGoRegister={(role, extra) => pushAuth('Register', { initialRole: role, ...(extra || {}) })}
          onGoForgot={() => pushAuth('ResetPassword')}
        />
      );
    }
    if (topAuth.name === 'Register') {
      return (
        <RegisterScreen
          initialRole={topAuth.params?.initialRole || 'learner'}
          onBack={popAuth}
          onGoLogin={() => pushAuth('Login')}
        />
      );
    }
    if (topAuth.name === 'ResetPassword') {
      return <ResetPasswordScreen onBack={popAuth} />;
    }
    if (topAuth.name === 'CharityFund') {
      return <CharityFundScreen goBack={popAuth} navigate={navigate} />;
    }
    if (topAuth.name === 'LegalPolicies') {
      return <LegalPoliciesScreen goBack={popAuth} />;
    }
    if (topAuth.name === 'HelpCenter') {
      return <HelpCenterScreen goBack={popAuth} navigate={(name, params) => pushAuth(name, params)} />;
    }
    return (
      <LandingHomeScreen
        onGoLogin={() => pushAuth('Login')}
        onGoRegister={(role) => pushAuth('Register', { initialRole: role })}
        onGoCharity={() => pushAuth('CharityFund')}
        onGoPolicies={() => pushAuth('LegalPolicies')}
        onGoHelp={() => pushAuth('HelpCenter')}
      />
    );
  }

  const currentStackEntry =
    user.appealOnly && appStack.length === 0
      ? { name: 'UserAppeals', params: {} }
      : appStack[appStack.length - 1] || { name: activeTab, params: {} };
  const routeName = currentStackEntry.name;
  const isRootTab = !user.appealOnly && appStack.length === 0;
  const tabs = isTutor ? TUTOR_ROOT_TABS : LEARNER_ROOT_TABS;

  const bottomTabs = isRootTab ? (
    <LucianBottomTabBar
      tabs={tabs}
      activeTab={activeTab}
      onSelectTab={(tabKey) => {
        setActiveTab(tabKey);
        setAppStack([]);
      }}
    />
  ) : null;

  const sharedHeaderChrome = {
    unreadCount,
    onOpenNotifications: () => navigate('Notifications'),
    avatarInitials,
    avatarName: user.fullName || 'Tài khoản',
    avatarRoleLabel: isTutor ? 'Gia sư' : user.accountType === 'parent' ? 'Phụ huynh' : 'Học viên',
    avatarMenuItems,
  };

  if (routeName === 'LearnerDashboard') {
    return (
      <LearnerDashboardScreen
        routeParams={currentStackEntry.params}
        navigate={navigate}
        goBack={goBack}
        bottomTabs={bottomTabs}
        headerChrome={sharedHeaderChrome}
      />
    );
  }
  if (routeName === 'LearnerSearch') {
    return (
      <LearnerSearchScreen
        routeParams={currentStackEntry.params}
        navigate={navigate}
        goBack={goBack}
        bottomTabs={bottomTabs}
        headerChrome={sharedHeaderChrome}
      />
    );
  }
  if (routeName === 'TutorPublicProfile') {
    return (
      <TutorPublicProfileScreen
        routeParams={currentStackEntry.params}
        navigate={navigate}
        goBack={goBack}
      />
    );
  }
  if (routeName === 'LearnerNewRequest') {
    return (
      <LearnerNewRequestScreen
        routeParams={currentStackEntry.params}
        navigate={navigate}
        goBack={goBack}
      />
    );
  }
  if (routeName === 'LearnerPostClass') {
    return (
      <LearnerPostClassScreen
        routeParams={currentStackEntry.params}
        navigate={navigate}
        goBack={goBack}
      />
    );
  }
  if (routeName === 'LearnerRequests') {
    return (
      <LearnerRequestsScreen
        routeParams={currentStackEntry.params}
        navigate={navigate}
        goBack={goBack}
      />
    );
  }
  if (routeName === 'LearnerMyClasses') {
    return (
      <LearnerMyClassesScreen
        routeParams={currentStackEntry.params}
        navigate={navigate}
        bottomTabs={bottomTabs}
        headerChrome={sharedHeaderChrome}
      />
    );
  }
  if (routeName === 'LearnerClassDetail') {
    return (
      <LearnerClassDetailScreen
        routeParams={currentStackEntry.params}
        navigate={navigate}
        goBack={goBack}
      />
    );
  }
  if (routeName === 'LearnerSchedule') {
    return (
      <LearnerScheduleScreen
        routeParams={currentStackEntry.params}
        navigate={navigate}
        bottomTabs={bottomTabs}
        headerChrome={sharedHeaderChrome}
      />
    );
  }
  if (routeName === 'LearnerWallet') {
    return (
      <LearnerWalletScreen
        routeParams={currentStackEntry.params}
        navigate={navigate}
        bottomTabs={bottomTabs}
        headerChrome={sharedHeaderChrome}
      />
    );
  }
  if (routeName === 'LearnerProfile') {
    return (
      <LearnerProfileScreen
        routeParams={currentStackEntry.params}
        navigate={navigate}
        goBack={goBack}
      />
    );
  }
  if (routeName === 'TutorDashboard') {
    return (
      <TutorDashboardScreen
        routeParams={currentStackEntry.params}
        navigate={navigate}
        bottomTabs={bottomTabs}
        headerChrome={sharedHeaderChrome}
      />
    );
  }
  if (routeName === 'TutorFindStudents') {
    return (
      <TutorFindStudentsScreen
        routeParams={currentStackEntry.params}
        navigate={navigate}
        bottomTabs={bottomTabs}
        headerChrome={sharedHeaderChrome}
      />
    );
  }
  if (routeName === 'TutorPostClass') {
    return (
      <TutorPostClassScreen
        routeParams={currentStackEntry.params}
        navigate={navigate}
        goBack={goBack}
      />
    );
  }
  if (routeName === 'TutorOfferingsManage') {
    return (
      <TutorOfferingsManageScreen
        routeParams={currentStackEntry.params}
        navigate={navigate}
        goBack={goBack}
      />
    );
  }
  if (routeName === 'TutorRequests') {
    return (
      <TutorRequestsScreen
        routeParams={currentStackEntry.params}
        navigate={navigate}
        goBack={goBack}
      />
    );
  }
  if (routeName === 'TutorClasses') {
    return (
      <TutorClassesScreen
        routeParams={currentStackEntry.params}
        navigate={navigate}
        bottomTabs={bottomTabs}
        headerChrome={sharedHeaderChrome}
      />
    );
  }
  if (routeName === 'TutorClassDetail') {
    return (
      <TutorClassDetailScreen
        routeParams={currentStackEntry.params}
        navigate={navigate}
        goBack={goBack}
      />
    );
  }
  if (routeName === 'TutorTimetable') {
    return (
      <TutorTimetableScreen
        navigate={navigate}
        bottomTabs={bottomTabs}
        headerChrome={sharedHeaderChrome}
      />
    );
  }
  if (routeName === 'TutorWallet') {
    return (
      <TutorWalletScreen
        navigate={navigate}
        bottomTabs={bottomTabs}
        headerChrome={sharedHeaderChrome}
      />
    );
  }
  if (routeName === 'TutorRewards') {
    return <TutorRewardsScreen navigate={navigate} goBack={goBack} />;
  }
  if (routeName === 'TutorProfile') {
    return <TutorProfileScreen navigate={navigate} goBack={goBack} />;
  }
  if (routeName === 'UserAppeals') {
    return <UserAppealsScreen goBack={goBack} navigate={navigate} />;
  }
  if (routeName === 'HelpCenter') {
    return <HelpCenterScreen goBack={goBack} navigate={navigate} />;
  }
  if (routeName === 'NativeEkyc') {
    return <NativeEkycScreen goBack={goBack} />;
  }
  if (routeName === 'MobileAttendanceCapture') {
    return <MobileAttendanceCaptureScreen routeParams={currentStackEntry.params} goBack={goBack} />;
  }
  if (routeName === 'SafetyTrip') {
    return <SafetyTripScreen routeParams={currentStackEntry.params} goBack={goBack} />;
  }
  if (routeName === 'AccountSecurity') {
    return <AccountSecurityScreen goBack={goBack} navigate={navigate} />;
  }
  if (routeName === 'Notifications') {
    return <NotificationsScreen goBack={goBack} navigate={navigate} />;
  }
  if (routeName === 'CharityFund') {
    return <CharityFundScreen goBack={goBack} navigate={navigate} />;
  }
  if (routeName === 'LegalPolicies') {
    return <LegalPoliciesScreen goBack={goBack} />;
  }

  if (user.appealOnly) {
    return <UserAppealsScreen goBack={goBack} navigate={navigate} />;
  }
  if (isTutor) {
    return (
      <TutorDashboardScreen
        routeParams={currentStackEntry.params}
        navigate={navigate}
        bottomTabs={bottomTabs}
        headerChrome={sharedHeaderChrome}
      />
    );
  }
  return (
    <LearnerDashboardScreen
      routeParams={currentStackEntry.params}
      navigate={navigate}
      goBack={goBack}
      bottomTabs={bottomTabs}
      headerChrome={sharedHeaderChrome}
    />
  );
}
