import React, { Suspense, lazy } from 'react';
import { ActivityIndicator, View } from 'react-native';

const DemoApp = lazy(() => import('./src/DemoApp'));
const NativeVerificationApp = lazy(() => import('./src/NativeVerificationApp'));

export default function App() {
  const mode = process.env.EXPO_PUBLIC_DATA_MODE;
  const useDemo = mode === 'DEMO' || (!mode && __DEV__ && !process.env.EXPO_PUBLIC_API_URL);
  return (
    <Suspense fallback={<View style={{ flex: 1, justifyContent: 'center' }}><ActivityIndicator /></View>}>
      {useDemo ? <DemoApp /> : <NativeVerificationApp />}
    </Suspense>
  );
}
