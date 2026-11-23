/**
 * Crash reports for the app and the web app (src/lib/crash.ts does the
 * scrubbing and sending). Off until EXPO_PUBLIC_SENTRY_DSN is set. Catches
 * uncaught errors and rejected promises, and screens that fail to draw (the
 * root ErrorBoundary). At most 10 reports a session, one per message a minute.
 */
import Constants from 'expo-constants';
import { Platform } from 'react-native';

import brand from '../../brand.json';
import { parseDsn, sendCrash } from './crash';
import { routePattern } from './feedback';

const dsn = parseDsn(process.env.EXPO_PUBLIC_SENTRY_DSN);
export const crashReportsOn = dsn !== null;

let screen: string | null = null;
let sent = 0;
const recent = new Map<string, number>();

/** The screen the next report names, as a route pattern (no ids). */
export function setCrashScreen(pathname: string | null | undefined): void {
  screen = routePattern(pathname);
}

export function reportError(error: unknown): void {
  if (!dsn || sent >= 10) return;
  const key = error instanceof Error ? `${error.name}:${error.message}` : String(error);
  const now = Date.now();
  if ((recent.get(key) ?? 0) > now - 60_000) return;
  recent.set(key, now);
  sent += 1;
  void sendCrash(
    error,
    {
      release: `${brand.slug}@${Constants.expoConfig?.version ?? 'unknown'}`,
      environment: process.env.EXPO_PUBLIC_APP_ENV || (__DEV__ ? 'development' : 'production'),
      platform: Platform.OS,
      screen,
      source: Platform.OS === 'web' ? 'web' : 'app',
    },
    dsn,
  );
}

let installed = false;

/** Listens for uncaught errors, once. Does nothing without a DSN. */
export function installCrashReporting(): void {
  if (!dsn || installed) return;
  installed = true;
  if (Platform.OS === 'web') {
    if (typeof window === 'undefined') return;
    window.addEventListener('error', (e) => reportError(e.error ?? e.message));
    window.addEventListener('unhandledrejection', (e) => reportError(e.reason));
    return;
  }
  type Handler = (error: unknown, isFatal?: boolean) => void;
  const utils = (globalThis as { ErrorUtils?: { getGlobalHandler?: () => Handler; setGlobalHandler?: (h: Handler) => void } }).ErrorUtils;
  const previous = utils?.getGlobalHandler?.();
  utils?.setGlobalHandler?.((error, isFatal) => {
    reportError(error);
    previous?.(error, isFatal);
  });
}
