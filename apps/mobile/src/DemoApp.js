import React, { useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, StyleSheet, Text, View } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import MobileRouter from './navigation/MobileRouter';
import { restoreDemoState } from './shared/webSsotBridge';
import { MobileAuthProvider } from './store/MobileAuthContext';
import { MobileDomainProvider } from './store/MobileDomainContext';
import { createMobileStorageAdapter } from './store/mobileStorage';
import { ThemeProvider, useAppTheme } from './theme/ThemeContext';
import { radii, spacing, typography } from './theme/tokens';

function RootAppContent({ storage }) {
  const { colors } = useAppTheme();
  const [hydrated, setHydrated] = useState(false);

  useEffect(() => {
    let active = true;
    storage.hydrateFromDisk().finally(() => {
      if (active) setHydrated(true);
    });
    return () => {
      active = false;
    };
  }, [storage]);

  const initialDomainUsers = useMemo(() => {
    if (!hydrated) return [];
    try {
      return restoreDemoState(storage)?.users || [];
    } catch {
      return [];
    }
  }, [hydrated, storage]);

  if (!hydrated) {
    return (
      <View style={[styles.splash, { backgroundColor: colors.canvas }]}>
        <View
          style={[
            styles.logoBox,
            { backgroundColor: colors.brandTint, borderColor: colors.borderCoral },
          ]}
        >
          <Text style={[styles.logoLetters, { color: colors.brand }]}>TN</Text>
        </View>
        <Text style={[typography.sectionTitle, { color: colors.inkPrimary }]}>TutorNearMe</Text>
        <ActivityIndicator size="small" color={colors.brand} />
        <Text style={[typography.caption, { color: colors.inkMuted }]}>
          Đang đồng bộ dữ liệu lớp học...
        </Text>
      </View>
    );
  }

  return (
    <MobileAuthProvider storage={storage} domainUsers={initialDomainUsers}>
      <MobileDomainProvider storage={storage}>
        <MobileRouter />
      </MobileDomainProvider>
    </MobileAuthProvider>
  );
}

export default function App() {
  const storage = useMemo(() => createMobileStorageAdapter(), []);

  return (
    <SafeAreaProvider>
      <ThemeProvider storage={storage}>
        <RootAppContent storage={storage} />
      </ThemeProvider>
    </SafeAreaProvider>
  );
}

const styles = StyleSheet.create({
  splash: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: spacing.xl,
    gap: spacing.sm,
  },
  logoBox: {
    width: 60,
    height: 60,
    borderRadius: radii.lg,
    borderWidth: 1.5,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: spacing.xs,
  },
  logoLetters: {
    fontSize: 22,
    fontWeight: '800',
    letterSpacing: -0.5,
  },
});
