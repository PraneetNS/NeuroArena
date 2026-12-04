import tsParser from '@typescript-eslint/parser';

export default [
  {
    ignores: [
      '**/dist/**',
      '**/node_modules/**',
      'Assets/**',
      'ProjectSettings/**',
      'web/**',
      'legacy/**',
      'scratch/**',
      '.agents/**',
      'packages/manifest.json',
      'packages/game-core/src/data/shakespeareCorpus.ts',
      'packages/game-core/src/data/prideAndPrejudiceCorpus.ts',
      'packages/ml-core/src/generatedResults.ts'
    ]
  },
  {
    files: ['**/*.ts', '**/*.js'],
    languageOptions: {
      parser: tsParser,
      ecmaVersion: 'latest',
      sourceType: 'module'
    },
    rules: {
      'no-unused-vars': 'off',
      'no-undef': 'off',
      'no-console': 'off'
    }
  }
];
