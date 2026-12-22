const { z } = require('zod');

const MIB = 1024 * 1024;
const DEFAULT_TIME_LIMIT_MS = 5000;
const MIN_TIME_LIMIT_MS = 10;
const MAX_MEMORY_LIMIT_BYTES = 128 * MIB;
const MAX_TEST_TEXT_BYTES = 1024 * 1024;
const DIFFICULTIES = ['Easy', 'Medium', 'Hard'];
const STATUSES = ['DRAFT', 'PUBLISHED', 'ARCHIVED'];

const optionalText = (max) => z.string().trim().max(max);
const sampleText = z.string().max(MAX_TEST_TEXT_BYTES).refine(
  (value) => Buffer.byteLength(value, 'utf8') <= MAX_TEST_TEXT_BYTES,
  'Sample data must be 1 MiB or smaller.',
);
const timeLimit = z.number().int().min(MIN_TIME_LIMIT_MS).max(DEFAULT_TIME_LIMIT_MS);
const memoryLimit = z.number().int().min(MIB).max(MAX_MEMORY_LIMIT_BYTES).refine((value) => value % MIB === 0,
  'Memory limit must be a whole number of MiB.');

const problemFields = {
  title: z.string().trim().min(1).max(120),
  description: optionalText(10000),
  difficulty: z.enum(DIFFICULTIES),
  inputSpecification: optionalText(10000),
  outputSpecification: optionalText(10000),
  constraints: optionalText(10000),
  timeLimitMs: timeLimit,
  memoryLimitBytes: memoryLimit,
  sampleInput: sampleText,
  sampleOutput: sampleText,
};
const createProblemSchema = z.object({
  title: problemFields.title,
  description: problemFields.description.optional().default(''),
  difficulty: problemFields.difficulty.optional().default('Easy'),
  inputSpecification: problemFields.inputSpecification.optional().default(''),
  outputSpecification: problemFields.outputSpecification.optional().default(''),
  constraints: problemFields.constraints.optional().default(''),
  timeLimitMs: problemFields.timeLimitMs.optional().default(DEFAULT_TIME_LIMIT_MS),
  memoryLimitBytes: problemFields.memoryLimitBytes.optional().default(MAX_MEMORY_LIMIT_BYTES),
  sampleInput: problemFields.sampleInput.optional(),
  sampleOutput: problemFields.sampleOutput.optional(),
}).strict().superRefine((data, context) => {
  if ((data.sampleInput === undefined) !== (data.sampleOutput === undefined)) {
    context.addIssue({ code: 'custom', path: ['sampleInput'], message: 'Sample input and output must be supplied together.' });
  }
});

const updateProblemSchema = z.object({
  title: problemFields.title.optional(),
  description: problemFields.description.optional(),
  difficulty: problemFields.difficulty.optional(),
  inputSpecification: problemFields.inputSpecification.optional(),
  outputSpecification: problemFields.outputSpecification.optional(),
  constraints: problemFields.constraints.optional(),
  timeLimitMs: problemFields.timeLimitMs.optional(),
  memoryLimitBytes: problemFields.memoryLimitBytes.optional(),
  sampleInput: problemFields.sampleInput.optional(),
  sampleOutput: problemFields.sampleOutput.optional(),
}).strict().superRefine((data, context) => {
  if (Object.keys(data).length === 0) context.addIssue({ code: 'custom', message: 'At least one problem field is required.' });
  if ((data.sampleInput === undefined) !== (data.sampleOutput === undefined)) {
    context.addIssue({ code: 'custom', path: ['sampleInput'], message: 'Sample input and output must be supplied together.' });
  }
});

const statusSchema = z.object({ status: z.enum(STATUSES) }).strict();

function validateCreateProblem(body) { return createProblemSchema.safeParse(body); }
function validateUpdateProblem(body) { return updateProblemSchema.safeParse(body); }
function validateProblemStatus(body) { return statusSchema.safeParse(body); }

module.exports = {
  MIB, DEFAULT_TIME_LIMIT_MS, MIN_TIME_LIMIT_MS, MAX_MEMORY_LIMIT_BYTES, MAX_TEST_TEXT_BYTES,
  DIFFICULTIES, STATUSES, validateCreateProblem, validateUpdateProblem, validateProblemStatus,
};
