const { test } = require('node:test');
const assert = require('node:assert/strict');
const { MAX_TEST_CASE_BYTES, uuidSchema, testCaseSchema, updateTestCaseSchema } = require('../src/validation/testcase.validation');

test('test-case API schemas validate UUIDs, positive positions, strict bodies and 1 MiB boundaries', () => {
  const id = '11111111-1111-4111-8111-111111111111';
  assert.equal(uuidSchema.safeParse(id).success, true);
  assert.equal(uuidSchema.safeParse('not-a-uuid').success, false);
  assert.equal(testCaseSchema.safeParse({ input: '', expected_output: '', position: 1 }).success, true);
  assert.equal(testCaseSchema.safeParse({ input: 'i'.repeat(MAX_TEST_CASE_BYTES), expected_output: 'o'.repeat(MAX_TEST_CASE_BYTES), position: 1 }).success, true);
  assert.equal(testCaseSchema.safeParse({ input: 'i'.repeat(MAX_TEST_CASE_BYTES + 1), expected_output: '', position: 1 }).success, false);
  assert.equal(testCaseSchema.safeParse({ input: '', expected_output: 'o'.repeat(MAX_TEST_CASE_BYTES + 1), position: 1 }).success, false);
  assert.equal(testCaseSchema.safeParse({ input: '', expected_output: '', position: 0 }).success, false);
  assert.equal(testCaseSchema.safeParse({ input: '', expected_output: '', position: 1.5 }).success, false);
  assert.equal(testCaseSchema.safeParse({ input: '', expected_output: '', position: 1, extra: true }).success, false);
  assert.equal(updateTestCaseSchema.safeParse({}).success, false);
  assert.equal(updateTestCaseSchema.safeParse({ is_hidden: true }).success, true);
});
