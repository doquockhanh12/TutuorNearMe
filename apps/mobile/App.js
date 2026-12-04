import React, { useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, Linking, StyleSheet, Text, View } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import MobileRouter from './src/navigation/MobileRouter';
import { restoreDemoState } from './src/shared/webSsotBridge';
import { MobileAuthProvider } from './src/store/MobileAuthContext';
import { MobileDomainProvider } from './src/store/MobileDomainContext';
import { createMobileStorageAdapter } from './src/store/mobileStorage';
import { ThemeProvider, useAppTheme } from './src/theme/ThemeContext';
import { radii, spacing, typography } from './src/theme/tokens';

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

  // Preserve deep-link email confirmation handler without forcing Supabase env at Demo boot
  useEffect(() => {
    const processConfirmationUrl = async (url) => {
      if (!url || url.includes('expo-development-client')) return;
      if (!process.env.EXPO_PUBLIC_SUPABASE_URL) return;
      try {
        const { finishEmailConfirmation } = await import('./src/auth/supabaseClient');
        if (typeof finishEmailConfirmation === 'function') {
          await finishEmailConfirmation(url);
        }
      } catch {
        // Supabase env variables may be unset in offline Demo mode
      }
    };

    Linking.getInitialURL()
      .then((url) => processConfirmationUrl(url))
      .catch(() => {});

    const sub = Linking.addEventListener('url', ({ url }) => {
      processConfirmationUrl(url);
    });

    return () => {
      sub?.remove?.();
    };
  }, []);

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
