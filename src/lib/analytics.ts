/**
 * Opt-in usage analytics for the app and the web app (rules and event shape in
 * analytics-core.ts). Off until EXPO_PUBLIC_POSTHOG_KEY is set, and then only
 * after the person says yes. Events are sent in small batches; nothing is sent
 * or kept when the answer is no.
 */
import AsyncStorage from '@react-native-async-storage/async-storage';
import Constants from 'expo-constants';
import { AppState, Platform } from 'react-native';

import { analyticsConfig, analyticsEvent, batchBody, parseConsent, type AnalyticsEvent, type Consent, type Feature } from './analytics-core';
import { routePattern } from './feedback';

const CONSENT_KEY = 'tripley.analytics.consent';
const ID_KEY = 'tripley.analytics.id';

const cfg = analyticsConfig(process.env.EXPO_PUBLIC_POSTHOG_KEY, process.env.EXPO_PUBLIC_POSTHOG_HOST);
/** True when analytics is set up for this build (the consent question only shows then). */
export const analyticsAvailable = cfg !== null;

let consent: Consent = null;
let installId: string | null = null;
let loaded: Promise<void> | null = null;
let queue: AnalyticsEvent[] = [];
let timer: ReturnType<typeof setTimeout> | null = null;
const listeners = new Set<(c: Consent) => void>();

const newId = () =>
  'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = Math.floor(Math.random() * 16);
    return (c === 'x' ? r : (r & 0x3) | 0x8).toString(16);
  });

function load(): Promise<void> {
  if (!loaded) {
    loaded = (async () => {
      try {
        const [c, id] = await Promise.all([AsyncStorage.getItem(CONSENT_KEY), AsyncStorage.getItem(ID_KEY)]);
        consent = parseConsent(c);
        installId = consent === 'yes' ? id : null;
      } catch {
        consent = null;
      }
    })();
  }
  return loaded;
}

export async function getConsent(): Promise<Consent> {
  await load();
  return consent;
}

export function onConsentChange(fn: (c: Consent) => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

/** Yes makes a random id for this install; no deletes it and anything not yet sent. */
export async function setConsent(answer: 'yes' | 'no'): Promise<void> {
  await load();
  consent = answer;
  if (answer === 'yes') {
    installId = installId ?? newId();
    await Promise.all([
      AsyncStorage.setItem(CONSENT_KEY, 'yes'),
      AsyncStorage.setItem(ID_KEY, installId),
    ]).catch(() => undefined);
  } else {
    installId = null;
    queue = [];
    await AsyncStorage.setItem(CONSENT_KEY, 'no').catch(() => undefined);
    await AsyncStorage.removeItem(ID_KEY).catch(() => undefined);
  }
  listeners.forEach((fn) => fn(consent));
}

async function flush(): Promise<void> {
  timer = null;
  if (!cfg || !queue.length || consent !== 'yes') return;
  const batch = queue.splice(0, 50);
  try {
    await fetch(`${cfg.host}/batch/`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: batchBody(cfg, batch) });
  } catch {
    // Offline or blocked: these events are dropped, never retried later.
  }
}

function enqueue(e: AnalyticsEvent | null) {
  if (!e) return;
  queue.push(e);
  if (queue.length >= 20) void flush();
  else if (!timer) timer = setTimeout(() => void flush(), 15_000);
}

const ctx = () => ({ consent, installId, platform: Platform.OS, appVersion: Constants.expoConfig?.version ?? null });

export function trackScreen(pathname: string | null | undefined): void {
  if (!cfg) return;
  const screen = routePattern(pathname);
  if (!screen) return;
  void load().then(() => enqueue(analyticsEvent({ screen }, ctx())));
}

export function trackFeature(feature: Feature, detail?: string): void {
  if (!cfg) return;
  void load().then(() => enqueue(analyticsEvent({ feature, detail }, ctx())));
}

// Send what's waiting when the app goes to the background.
if (cfg) {
  AppState.addEventListener('change', (s) => {
    if (s !== 'active') void flush();
  });
}
