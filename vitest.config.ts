import path from 'path';

export default {
  resolve: {
    alias: {
      '@': path.resolve(__dirname, 'src'),
    },
  },
  test: {
    exclude: ['**/.stryker-tmp/**', '**/node_modules/**', '**/e2e/**'],
    // Worker threads start faster than the default child processes. Files stay isolated:
    // the suite shares module state, and 11 tests fail with isolation off.
    pool: 'threads',
  },
};
