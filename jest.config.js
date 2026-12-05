module.exports = {
  // 使用 jest-expo 预设默认的 transformIgnorePatterns：它会把 .pnpm 下的依赖
  // 全部纳入 babel-jest 转换（自定义白名单会漏掉 @react-native/jest-preset 的 ESM setup）。
  preset: 'jest-expo',
  // Jest runs the WASM adapter, while Android and iOS resolve the native adapter.
  moduleNameMapper: {
    '/adapters/js/runJavaScript$': '<rootDir>/src/adapters/js/runJavaScript.ts',
  },
  // AsyncStorage 的原生模块在 Jest 里不可用，setupFiles 统一替换为内存实现。
  setupFiles: ['<rootDir>/jest.setup.js'],
  // 测试按类型分层放在 __tests__ 下：unit/ 单元、integration/ 集成、
  // e2e/ 是 Maestro Flow（YAML，不参与 Jest）。只把 *.test.* 当作测试套件，
  // 避免 support/ 下的共享假件被当成没有用例的套件。
  testMatch: ['<rootDir>/__tests__/**/*.test.[jt]s?(x)'],
  testPathIgnorePatterns: [
    '/node_modules/',
    '/android/',
    '/ios/',
    '/build/',
    '/.cache/',
  ],
  collectCoverageFrom: ['src/**/*.{ts,tsx}', '!src/**/*.d.ts'],
};
