const { z } = require("zod");

const uuidSchema = z.string().uuid();
const MAX_TEST_CASE_BYTES = 1024 * 1024;

const boundedText = z.string().refine(
  value => Buffer.byteLength(value, "utf8") <= MAX_TEST_CASE_BYTES,
  "Text exceeds 1 MiB"
);

const testCaseFields = {
  input: boundedText,
  expected_output: boundedText,
  position: z.number().int().positive().max(2147483647),
  is_hidden: z.boolean(),
};

const testCaseSchema = z.object({
  ...testCaseFields,
  is_hidden: z.boolean().default(false)
}).strict();

const updateTestCaseSchema = z.object(testCaseFields)
  .partial()
  .strict()
  .refine(
    data => Object.keys(data).length > 0,
    "Provide at least one field"
  );

module.exports = {
  MAX_TEST_CASE_BYTES,
  uuidSchema,
  testCaseSchema,
  updateTestCaseSchema
};
