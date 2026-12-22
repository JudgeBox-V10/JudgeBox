const { z } = require("zod");

const uuidSchema = z.string().uuid();

const boundedText = z.string().refine(
  value => Buffer.byteLength(value, "utf8") <= 1048576,
  "Text exceeds 1 MiB"
);

const testCaseSchema = z.object({
  input: boundedText,
  expected_output: boundedText,
  position: z.number().int().positive().max(2147483647),
  is_hidden: z.boolean().default(false)
}).strict();

const updateTestCaseSchema = testCaseSchema
  .partial()
  .refine(
    data => Object.keys(data).length > 0,
    "Provide at least one field"
  );

module.exports = {
  uuidSchema,
  testCaseSchema,
  updateTestCaseSchema
};