// https://docs.expo.dev/guides/using-eslint/
const expoConfig = require('eslint-config-expo/flat');
const globals = require('globals');

module.exports = [
  ...expoConfig,
  {
    ignores: ['dist/*', 'supabase/functions/*', 'tests/e2e/*', 'public/maplibre-gl-worker.mjs'],
    // eslint-plugin-import's namespace rule invokes its TypeScript resolver,
    // which currently exposes an incompatible resolver interface in Expo's
    // bundled plugin tree. Keep the rest of the import checks enabled.
    rules: { 'import/namespace': 'off' },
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
