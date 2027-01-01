const { z } = require('zod');

const VERDICTS = ['AC', 'WA', 'CE', 'TLE', 'RE', 'IE'];

function utcStart(date) {
  return `${date}T00:00:00.000Z`;
}

function utcEnd(date) {
  const next = new Date(`${date}T00:00:00.000Z`);
  next.setUTCDate(next.getUTCDate() + 1);
  return next.toISOString();
}

const date = z.iso.date();
const baseSchema = z.object({
  studentId: z.string().uuid().optional(),
  problemId: z.string().uuid().optional(),
  verdict: z.enum(VERDICTS).optional(),
  from: date.optional(),
  to: date.optional(),
}).strict().refine(value => !value.from || !value.to || value.from <= value.to, {
  message: 'from must be on or before to.',
  path: ['to'],
});

const studentSchema = baseSchema.extend({
  page: z.string().regex(/^[1-9]\d*$/, 'page must be a positive integer.').optional(),
  pageSize: z.string().regex(/^[1-9]\d*$/, 'pageSize must be a positive integer.').optional(),
}).strict();

function parseAnalyticsQuery(query, { pagination = false } = {}) {
  const schema = pagination ? studentSchema : baseSchema;
  const parsed = schema.safeParse(query);
  if (!parsed.success) return { error: parsed.error.issues };

  const { from, to, page, pageSize, ...filters } = parsed.data;
  if (pagination) {
    const pageNumber = page === undefined ? 1 : Number(page);
    const size = pageSize === undefined ? 20 : Number(pageSize);
    if (!Number.isSafeInteger(pageNumber) || pageNumber > 1_000_000) {
      return { error: [{ path: ['page'], message: 'page must be between 1 and 1000000.' }] };
    }
    if (!Number.isSafeInteger(size) || size > 100) {
      return { error: [{ path: ['pageSize'], message: 'pageSize must be between 1 and 100.' }] };
    }
    filters.page = pageNumber;
    filters.pageSize = size;
  }
  if (from) filters.from = utcStart(from);
  if (to) filters.to = utcEnd(to);
  return { filters };
}

module.exports = { VERDICTS, parseAnalyticsQuery };
