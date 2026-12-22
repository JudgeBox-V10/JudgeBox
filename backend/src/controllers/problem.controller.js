function createProblemController(repository) {
  return {
    async list(req, res, next) {
      try {
        const problems = await repository.listPublic();
        res.json({ problems: problems.map((problem) => ({
          id: problem.id,
          slug: problem.slug,
          title: problem.title,
          description: problem.description,
          timeLimitMs: problem.time_limit_ms,
          memoryLimitBytes: problem.memory_limit_bytes,
          sample: problem.sample_input == null ? null : { input: problem.sample_input, output: problem.sample_output },
        })) });
      } catch (error) { next(error); }
    },
  };
}
module.exports = { createProblemController };
