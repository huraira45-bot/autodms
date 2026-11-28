const js = require('@eslint/js');
const globals = require('globals');
module.exports = [
  {
    ignores: [
      'node_modules/**',
      'Software/frontend/**',
      'Software/mobile-android/**',
      'Software/node_modules/**',
      'Software/coverage/**',
      '.codex_tmp*/**',
      'docs/audits/**',
    ],
  },
  {
    files: [
      'Software/{controllers,services,utils,middleware,routes,config}/**/*.js',
      'Software/server.js',
      'tools/**/*.cjs',
    ],
    languageOptions: { ecmaVersion: 'latest', sourceType: 'commonjs', globals: globals.node },
    rules: {
      ...js.configs.recommended.rules,
      'no-unused-vars': 'off',
      'no-empty': ['error', { allowEmptyCatch: true }],
      'no-eval': 'error',
      'no-implied-eval': 'error',
    },
  },
  {
    files: ['tools/**/*.mjs'],
    languageOptions: { ecmaVersion: 'latest', sourceType: 'module', globals: globals.node },
    rules: js.configs.recommended.rules,
  },
];
