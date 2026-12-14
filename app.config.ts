import { existsSync } from 'node:fs';

import type { ConfigContext, ExpoConfig } from 'expo/config';

import brand from './brand.json';

// The name, app ids, link scheme and domain all come from brand.json (see
// README, "Renaming the app"). The Android package and iOS bundle id can't
// change once the app is in a store.
const APP_NAME = brand.name;
// Public web origin used for invite links and iOS/Android deep links.
const APP_DOMAIN = process.env.EXPO_PUBLIC_APP_DOMAIN || brand.domain;
const ANDROID_PACKAGE = process.env.TRIPLEY_BUNDLE_ID || brand.androidPackage;
const IOS_BUNDLE_ID = process.env.TRIPLEY_BUNDLE_ID || brand.iosBundleId;
// Firebase's google-services.json turns on Android push (FCM). On EAS it comes
// from the file variable GOOGLE_SERVICES_JSON; locally, a file in the repo
// root (git-ignored). Without it the app builds, just without Android push.
const GOOGLE_SERVICES_FILE = process.env.GOOGLE_SERVICES_JSON || (existsSync('./google-services.json') ? './google-services.json' : undefined);
// The Expo (EAS) project that phone builds and updates belong to:
// @yashik1/claude-tirpley on expo.dev (README, "Native apps"). EAS checks that
// the slug here matches that project's, so it's set apart from brand.slug,
// which names downloads. Set both variables to build under another project.
const EAS_PROJECT_ID = process.env.EAS_PROJECT_ID || '778d81a4-7815-422e-9481-3afbac90e8c3';
const EAS_PROJECT_SLUG = process.env.EAS_PROJECT_SLUG || 'claude-tirpley';

export default ({ config }: ConfigContext): ExpoConfig => ({
  ...config,
  name: APP_NAME,
  slug: EAS_PROJECT_SLUG,
  version: '1.0.0',
  orientation: 'portrait',
  icon: './assets/images/icon.png',
  scheme: brand.scheme,
  userInterfaceStyle: 'automatic',
  // Over-the-air updates (`eas update`). A phone only takes an update built
  // for the same native code: the fingerprint changes when a native module or
  // native setting changes, and then the phones need a new build instead.
  runtimeVersion: { policy: 'fingerprint' },
  updates: { url: `https://u.expo.dev/${EAS_PROJECT_ID}` },
  ios: {
    bundleIdentifier: IOS_BUNDLE_ID,
    supportsTablet: false,
    usesAppleSignIn: true,
    associatedDomains: [`applinks:${APP_DOMAIN}`],
    infoPlist: {
      ITSAppUsesNonExemptEncryption: false,
    },
  },
  android: {
    package: ANDROID_PACKAGE,
    ...(GOOGLE_SERVICES_FILE ? { googleServicesFile: GOOGLE_SERVICES_FILE } : {}),
    adaptiveIcon: {
      backgroundColor: '#117C78',
      foregroundImage: './assets/images/android-icon-foreground.png',
      backgroundImage: './assets/images/android-icon-background.png',
      monochromeImage: './assets/images/android-icon-monochrome.png',
    },
    predictiveBackGestureEnabled: false,
    // Added by libraries but never used: Tripley doesn't record audio, change
    // contacts, draw over other apps or write to shared storage. Store
    // reviews ask about every permission an app declares.
    blockedPermissions: [
      'android.permission.WRITE_CONTACTS',
      'android.permission.SYSTEM_ALERT_WINDOW',
      'android.permission.WRITE_EXTERNAL_STORAGE',
    ],
    intentFilters: [
      {
        action: 'VIEW',
        autoVerify: true,
        data: [{ scheme: 'https', host: APP_DOMAIN, pathPrefix: '/join' }],
        category: ['BROWSABLE', 'DEFAULT'],
      },
    ],
  },
  web: {
    output: 'single',
    favicon: './assets/images/favicon.png',
    name: APP_NAME,
    shortName: APP_NAME,
    themeColor: '#117C78',
    backgroundColor: '#ffffff',
  },
  plugins: [
    'expo-router',
    [
      'expo-splash-screen',
      {
        backgroundColor: '#117C78',
        image: './assets/images/splash-icon.png',
        imageWidth: 76,
      },
    ],
    [
      'expo-location',
      {
        locationWhenInUsePermission:
          `${APP_NAME} shows your trip friends where you are while you are on a trip together.`,
        locationAlwaysAndWhenInUsePermission:
          `Allow "Always" so your trip friends can still see you when ${APP_NAME} is closed or your phone is locked. Sharing stops when the trip ends or you pause it.`,
        locationAlwaysPermission:
          `Allow "Always" so your trip friends can still see you when ${APP_NAME} is closed or your phone is locked.`,
        motionUsagePermission: false,
        isIosBackgroundLocationEnabled: true,
        isAndroidBackgroundLocationEnabled: true,
        isAndroidForegroundServiceEnabled: true,
      },
    ],
    'expo-task-manager',
    [
      'expo-notifications',
      {
        color: '#117C78',
      },
    ],
    [
      'expo-image-picker',
      {
        photosPermission: `${APP_NAME} lets you choose photos to add to your trip: receipts, trip photos, ideas and cover photos.`,
        cameraPermission: `${APP_NAME} uses the camera when you photograph a receipt or a trip moment to share with your group.`,
        // Photos only, never video, so no microphone.
        microphonePermission: false,
      },
    ],
    [
      'expo-contacts',
      {
        contactsPermission: `${APP_NAME} lets you pick a friend from your contacts to invite them to a trip.`,
      },
    ],
    'expo-apple-authentication',
    // Keeps the secure sign-in storage out of Android cloud backups (it can't be
    // decrypted on another phone). No Face ID: the app doesn't ask for it.
    ['expo-secure-store', { configureAndroidBackup: true, faceIDPermission: false }],
    '@maplibre/maplibre-react-native',
    'expo-dev-client',
  ],
  experiments: {
    typedRoutes: true,
    reactCompiler: true,
  },
  extra: {
    appDomain: APP_DOMAIN,
    eas: { projectId: EAS_PROJECT_ID },
  },
});
