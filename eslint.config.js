// Flat-config ESLint setup for typescript-eslint v8.
import tseslint from 'typescript-eslint';

export default tseslint.config(
    { ignores: ['dist/**', 'dist-test/**', 'node_modules/**'] },
    ...tseslint.configs.recommended,
    {
        rules: {
            // Allow `_`-prefixed unused args (common pattern for "intentionally ignored").
            '@typescript-eslint/no-unused-vars': ['warn', {
                argsIgnorePattern: '^_',
                varsIgnorePattern: '^_',
            }],
        },
    },
);
