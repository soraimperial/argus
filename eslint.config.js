import js from '@eslint/js';
import globals from 'globals';

export default [
  { ignores: ['node_modules/', 'tools/calibration/', 'site/vendor/'] },
  js.configs.recommended,
  {
    languageOptions: {
      ecmaVersion: 2023,
      sourceType: 'module',
      globals: { ...globals.browser, ...globals.worker, ...globals.node },
    },
    rules: {
      'no-unused-vars': ['error', { argsIgnorePattern: '^_' }],
      eqeqeq: ['error', 'always'],
      'no-implicit-globals': 'error',
      'no-eval': 'error',
      'no-implied-eval': 'error',
      'no-new-func': 'error',
      'prefer-const': 'error',
      'no-var': 'error',
      // Untrusted text must never become HTML.
      'no-restricted-properties': ['error',
        { property: 'innerHTML', message: 'Use textContent or DOM nodes; never put data into HTML.' },
        { property: 'outerHTML', message: 'Use textContent or DOM nodes.' },
        { object: 'document', property: 'write', message: 'Not allowed.' }],
    },
  },
];
