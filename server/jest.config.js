export default {
  testEnvironment: 'node',
  transform: {},
  testMatch: ['**/tests/jest/**/*.test.js'],
  setupFiles: ['<rootDir>/tests/jest/jest.setup.js'],
  testTimeout: 30000,
  verbose: true,
};
