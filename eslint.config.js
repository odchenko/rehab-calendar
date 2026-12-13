// Lint: catches mistakes (undefined names, unused code), not style. `npm run lint`.
import js from '@eslint/js';
import globals from 'globals';

export default [
  { ignores: ['vendor/', 'node_modules/', 'samples/', 'private/', 'test/out/'] },
  js.configs.recommended,
  {
    files: ['js/**/*.js', 'config.js'],
    languageOptions: { ecmaVersion: 2024, sourceType: 'module', globals: { ...globals.browser, Tesseract: 'readonly' } },
  },
  {
    files: ['sw.js'],
    languageOptions: { ecmaVersion: 2024, sourceType: 'script', globals: { ...globals.serviceworker } },
  },
  {
    files: ['test/**/*.mjs', 'tools/**/*.mjs', 'eslint.config.js'],
    languageOptions: { ecmaVersion: 2024, sourceType: 'module', globals: { ...globals.node } },
  },
  {
    rules: {
      'no-unused-vars': ['error', { args: 'none', caughtErrors: 'none' }],
    },
  },
  {
    // Google Apps Script: its own globals; install/uninstall/cleanup are run from the Apps Script editor.
    files: ['apps-script/**/*.gs'],
    languageOptions: { ecmaVersion: 2020, sourceType: 'script', globals: { CalendarApp: 'readonly', ScriptApp: 'readonly', console: 'readonly' } },
    rules: { 'no-unused-vars': 'off' },
  },
];
