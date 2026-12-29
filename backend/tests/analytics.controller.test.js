const { test } = require("node:test");
const assert = require("node:assert/strict");
const { createAnalyticsController } = require("../src/controllers/analytics.controller");
const { createAnalyticsService } = require("../src/services/analytics.service");

function response() {
  return { status(code) { this.code = code; return this; },
    json(body) { this.body = body; return this; } };
}

test("analytics handlers return the corresponding aggregate", async () => {
  const names = ["overview", "verdicts", "activity", "students", "problems", "execution"];
  const repository = Object.fromEntries(names.map(name => [name, async filter => ({ name, filter })]));
  const controller = createAnalyticsController({ analyticsService: createAnalyticsService(repository) });
  for (const name of names) {
    const res = response();
    await controller[name]({ query: { verdict: "AC" } }, res, assert.fail);
    assert.deepEqual(res.body, { [name]: { name, filter: { verdict: "AC" } } });
  }
});

test("analytics handler reports invalid filters and forwards unexpected errors", async () => {
  let called = false;
  const service = createAnalyticsService({ overview: async () => { called = true; throw new Error("database"); } });
  const controller = createAnalyticsController({ analyticsService: service });
  const invalid = response();
  await controller.overview({ query: { verdict: "invalid" } }, invalid, assert.fail);
  assert.equal(invalid.code, 400);
  assert.equal(invalid.body.error.code, "INVALID_ANALYTICS_FILTER");
  assert.equal(called, false);
  let error;
  await controller.overview({ query: {} }, response(), value => { error = value; });
  assert.equal(error.message, "database");
});
