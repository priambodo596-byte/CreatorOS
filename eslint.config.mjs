import { defineConfig, globalIgnores } from 'eslint/config';
import nextVitals from 'eslint-config-next/core-web-vitals';

export default defineConfig([
  ...nextVitals,
  {
    rules: {
      // Aturan React Compiler baru (eslint-config-next 16) menandai pola
      // pengambilan data lama aplikasi ini (setState di effect, dsb.)
      // di ~100 tempat. Dimatikan sementara agar upgrade keamanan tidak
      // memaksa refactor besar berisiko; aktifkan lagi bertahap saat
      // pola fetch dimigrasi. Aturan hooks inti tetap menyala.
      'react-hooks/set-state-in-effect': 'off',
      'react-hooks/purity': 'off',
      'react-hooks/static-components': 'off',
      'react-hooks/refs': 'off',
      'react-hooks/immutability': 'off',
    },
  },
  globalIgnores([
    '.next/**',
    'out/**',
    'build/**',
    'next-env.d.ts',
    '**/*.d.mts',
  ]),
]);
