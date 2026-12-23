const { z } = require("zod");
const MAX_SOURCE_BYTES = 256 * 1024;
const submissionSchema = z.object({
  problemId: z.string().uuid(),
  language: z.literal("cpp"),
  sourceCode: z.string().min(1).refine(value => value.trim().length > 0, "Source code cannot be empty.")
    .refine(value => Buffer.byteLength(value, "utf8") <= MAX_SOURCE_BYTES, "Source code must not exceed 256 KiB."),
}).strict();
function validateSubmission(body) { return submissionSchema.safeParse(body); }
module.exports = { validateSubmission, MAX_SOURCE_BYTES };
