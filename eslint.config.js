import js from '@eslint/js'
import globals from 'globals'

export default [
  { ignores: ['public/**', 'coverage/**', '.vercel/**'] },
  js.configs.recommended,
  {
    languageOptions: {
      ecmaVersion: 'latest',
      sourceType: 'module',
      globals: { ...globals.node },
    },
  },
  {
    files: ['scripts/**/*.cjs'],
    languageOptions: { sourceType: 'commonjs' },
  },
]
