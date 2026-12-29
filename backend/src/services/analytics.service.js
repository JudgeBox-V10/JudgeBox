const { z } = require("zod");

const timestamp = z.iso.datetime({ offset: true });
const calendarDate = z.union([z.iso.date(), timestamp]);
function dayBoundary(value, end = false) {
  if (!value) return undefined;
  const date = new Date(value);
  date.setUTCHours(0, 0, 0, 0);
  if (end) date.setUTCDate(date.getUTCDate() + 1);
  return date.toISOString();
}
const filters = z.object({
  studentId: z.string().uuid().optional(),
  problemId: z.string().uuid().optional(),
  verdict: z.enum(["AC", "WA", "CE", "TLE", "RE", "IE"]).optional(),
  from: timestamp.optional(),
  to: timestamp.optional(),
  startDate: calendarDate.optional(),
  endDate: calendarDate.optional(),
}).strict().refine(value => !(value.from && value.startDate && Date.parse(value.from) !== Date.parse(dayBoundary(value.startDate))) &&
  !(value.to && value.endDate && Date.parse(value.to) !== Date.parse(dayBoundary(value.endDate, true))), {
  message: "Use one value for each date boundary.",
}).refine(value => !(value.from || value.startDate) || !(value.to || value.endDate) ||
  Date.parse(value.from || dayBoundary(value.startDate)) < Date.parse(value.to || dayBoundary(value.endDate, true)), {
  message: "from must be earlier than to", path: ["to"],
}).transform(({ startDate, endDate, ...filter }) => {
  if (startDate) filter.from = dayBoundary(startDate);
  if (endDate) filter.to = dayBoundary(endDate, true);
  return filter;
});

// Internal aggregation interface. No HTTP route is registered by this module.
function createAnalyticsService(repository) {
  const service = {};
  for (const name of ["overview", "verdicts", "activity", "students", "problems", "execution"]) {
    service[name] = async input => repository[name](filters.parse(input || {}));
  }
  return service;
}
module.exports = { createAnalyticsService, analyticsFilters: filters };
