function positiveInteger(value, fallback, max) {
  if (value === undefined) return fallback;
  if (typeof value !== 'string' || !/^[1-9]\d*$/.test(value)) return null;
  const number = Number(value);
  return Number.isSafeInteger(number) && number <= max ? number : null;
}

function createLeaderboardService(repository) {
  return {
    async list(query = {}, userId) {
      const page = positiveInteger(query.page, 1, 1000000);
      const pageSize = positiveInteger(query.pageSize, 20, 100);
      if (page === null || pageSize === null) return { invalid: true };
      const { entries, total } = await repository.list(pageSize, (page - 1) * pageSize, userId);
      return { entries, pagination: { page, pageSize, total, totalPages: Math.ceil(total / pageSize) } };
    },
    async me(userId) { return repository.getStudent(userId); },
  };
}
module.exports = { createLeaderboardService };
