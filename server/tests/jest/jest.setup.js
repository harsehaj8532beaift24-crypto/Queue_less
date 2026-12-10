process.env.NODE_ENV = 'test';
if (!process.env.JWT_SECRET) {
  process.env.JWT_SECRET = 'queueless_jest_test_secret_key';
}
// Force an isolated test database so Jest never mutates development or production data
process.env.MONGO_URI =
  process.env.TEST_MONGO_URI || 'mongodb://127.0.0.1:27017/queueless_jest_test';
process.env.MONGODB_URI = process.env.MONGO_URI;
