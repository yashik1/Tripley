// https://docs.expo.dev/guides/using-eslint/
const expoConfig = require('eslint-config-expo/flat');
const globals = require('globals');

module.exports = [
  ...expoConfig,
  // Keep generated bundles, edge functions, and browser automation scripts
  // out of the app-source lint pass. Flat config ignores must be a standalone
  // object to apply globally.
  {
    ignores: [
      'dist/**',
      'supabase/functions/**',
      'tests/e2e/**',
      'public/maplibre-gl-worker.mjs',
    ],
  },
  {
    // Expo's bundled import plugin currently loads a TypeScript resolver with
    // an incompatible interface in this dependency tree. TypeScript's own
    // compiler check is authoritative for module resolution in CI; retain
    // the remaining Expo and ESLint rules.
    rules: {
      'import/namespace': 'off',
      'import/no-unresolved': 'off',
      'import/export': 'off',
    },
  },
  {
    // Node-only CommonJS scripts (web server, migrations).
    files: ['scripts/**/*.cjs'],
    languageOptions: { sourceType: 'commonjs', globals: globals.node },
  },
  {
    // The web app's service worker.
    files: ['public/sw.js'],
    languageOptions: { sourceType: 'script', globals: globals.serviceworker },
  },
];
