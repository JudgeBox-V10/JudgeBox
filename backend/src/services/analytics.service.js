const { parseAnalyticsQuery } = require('../validation/analytics.validation');

function createAnalyticsService(repository) {
  const names = ['overview', 'verdicts', 'activity', 'students', 'problems', 'execution'];
  return Object.fromEntries(names.map(name => [name, async (query, instructorId) => {
    const parsed = parseAnalyticsQuery(query || {}, { pagination: name === 'students' });
    if (parsed.error) return { validationError: parsed.error };
    return repository[name](parsed.filters, instructorId);
  }]));
}

module.exports = { createAnalyticsService };
