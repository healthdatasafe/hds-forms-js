import globals from 'globals';
import reactHooks from 'eslint-plugin-react-hooks';
import reactRefresh from 'eslint-plugin-react-refresh';
import tseslint from 'typescript-eslint';
import neostandard from 'neostandard';

export default [
  { ignores: ['dist', 'js', 'node_modules', 'coverage', 'src-test-app', '*.d.ts'] },
  ...neostandard({ semi: true }),
  ...tseslint.configs.recommended,
  {
    files: ['**/*.{ts,tsx,js,jsx}'],
    languageOptions: {
      ecmaVersion: 2022,
      globals: { ...globals.browser }
    },
    plugins: {
      'react-hooks': reactHooks,
      'react-refresh': reactRefresh
    },
    rules: {
      ...reactHooks.configs.recommended.rules,
      // React Compiler rules new in react-hooks 7 (eslint 10 move, B-2026-11-27-59): off to keep the
      // react-hooks 5 rule set. They flag real places (refs 30, set-state-in-effect 6, globals 3,
      // immutability 2, purity 1 on 2026-12-01); fixing them changes behaviour, so it is its own task.
      // immutability is back on (B-2026-12-01-4, 2026-12-02): QuestionnaireBuilder edits its document in place, justified there.
      // purity and globals too (2026-12-03); globals stays off in tests only (below).
      // refs and set-state-in-effect too (2026-12-03): each place is fixed or justified in place.
      'react-refresh/only-export-components': ['warn', { allowConstantExport: true }],
      '@typescript-eslint/no-unused-vars': ['warn', {
        argsIgnorePattern: '^_',
        varsIgnorePattern: '^_',
        caughtErrorsIgnorePattern: '^_',
        ignoreRestSiblings: true
      }],
      '@typescript-eslint/no-explicit-any': 'off',
      '@typescript-eslint/ban-ts-comment': 'off',
      '@typescript-eslint/no-require-imports': 'off',
      '@typescript-eslint/no-empty-object-type': 'off',
      '@typescript-eslint/explicit-function-return-type': 'off',
      '@typescript-eslint/explicit-module-boundary-types': 'off'
    }
  },
  // a test's probe component hands what a hook returns to the test through a variable of the test (B-2026-12-01-4)
  {
    files: ['tests/**/*.{ts,tsx}', '**/*.test.{ts,tsx}'],
    rules: { 'react-hooks/globals': 'off' }
  }
];
