import { Stack } from 'expo-router';

import { Landing } from '@/components/Landing';

/** The home page (what Spasso is), reachable when signed in from the Spasso logo. */
export default function HomePage() {
  return (
    <>
      <Stack.Screen options={{ headerShown: false, title: 'Spasso' }} />
      <Landing />
    </>
  );
}
