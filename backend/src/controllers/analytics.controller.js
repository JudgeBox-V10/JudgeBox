function createAnalyticsController({ service }) {
  const controller = {};
  for (const name of ['overview', 'verdicts', 'activity', 'students', 'problems', 'execution']) {
    controller[name] = async (req, res, next) => {
      try {
        const result = await service[name](req.query, req.user.id);
        if (result.validationError) {
          return res.status(400).json({
            error: {
              code: 'INVALID_ANALYTICS_FILTER',
              message: 'Check the analytics query parameters.',
              fields: result.validationError.map(issue => ({
                field: issue.path.join('.'),
                message: issue.message,
              })),
            },
          });
        }
        if (name === 'students') return res.json(result);
        return res.json({ [name]: result });
      } catch (error) {
        return next(error);
      }
    };
  }
  return controller;
}

module.exports = { createAnalyticsController };
