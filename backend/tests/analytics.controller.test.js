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
  const repository = Object.fromEntries(names.map(name => [name, async (filter, instructorId) => ({ name, filter, instructorId })]));
  const controller = createAnalyticsController({ service: createAnalyticsService(repository) });
  const instructorId = "instructor-id";
  for (const name of names) {
    const res = response();
    await controller[name]({ query: { verdict: "AC" }, user: { id: instructorId } }, res, assert.fail);
    const expected = { name, filter: name === "students" ? { verdict: "AC", page: 1, pageSize: 20 } : { verdict: "AC" }, instructorId };
    assert.deepEqual(res.body, name === "students" ? expected : { [name]: expected });
  }
});

test("analytics handler reports invalid filters and forwards unexpected errors", async () => {
  let called = false;
  const service = createAnalyticsService({ overview: async () => { called = true; throw new Error("database"); } });
  const controller = createAnalyticsController({ service });
  const invalid = response();
  await controller.overview({ query: { verdict: "invalid" }, user: { id: "instructor-id" } }, invalid, assert.fail);
  assert.equal(invalid.code, 400);
  assert.equal(invalid.body.error.code, "INVALID_ANALYTICS_FILTER");
  assert.equal(called, false);
  let error;
  await controller.overview({ query: {}, user: { id: "instructor-id" } }, response(), value => { error = value; });
  assert.equal(error.message, "database");
});
