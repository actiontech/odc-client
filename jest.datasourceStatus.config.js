/** Jest config for DataSourceStatusStore poll-cleanup suite. */
module.exports = {
  rootDir: __dirname,
  testEnvironment: 'node',
  setupFiles: ['<rootDir>/src/page/Workspace/SideBar/ResourceTree/__tests__/jest.setup.js'],
  moduleFileExtensions: ['ts', 'tsx', 'js', 'jsx', 'json'],
  moduleNameMapper: {
    '^.+\\.svg$':
      '<rootDir>/src/page/Workspace/SideBar/ResourceTree/__tests__/svgMock.js',
    '\\.(css|less)$': 'identity-obj-proxy',
    '^@/(.*)$': '<rootDir>/src/$1',
    '^@@/(.*)$': '<rootDir>/src/.umi/$1'
  },
  testMatch: ['<rootDir>/src/store/datasourceStatus.test.ts'],
  transform: {
    '^.+\\.tsx?$': [
      'ts-jest',
      {
        tsconfig: './tsconfig.jest.json',
        diagnostics: false,
        isolatedModules: true
      }
    ]
  }
};
