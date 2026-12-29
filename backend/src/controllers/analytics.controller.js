const { ZodError } = require("zod");

function createAnalyticsController({ analyticsService }) {
  const controller = {};
  for (const name of ["overview", "verdicts", "activity", "students", "problems", "execution"]) {
    controller[name] = async (req, res, next) => {
      try {
        const value = await analyticsService[name](req.query);
        return res.json({ [name]: value });
      } catch (error) {
        if (error instanceof ZodError) {
          return res.status(400).json({ error: { code: "INVALID_ANALYTICS_FILTER",
            message: "Check the query parameters.",
            fields: error.issues.map(issue => ({ field: issue.path.join("."), message: issue.message })) } });
        }
        return next(error);
      }
    };
  }
  return controller;
}
module.exports = { createAnalyticsController };
