
const request = require("supertest");
const { test, describe } = require("node:test");
const assert = require("node:assert/strict");

const app = require("../src/app");

describe("JudgeBox Backend API", () => {
  test("TC-TECH28-03: Health endpoint returns HTTP 200", async () => {
    const response = await request(app).get("/api/health");

    assert.equal(response.status, 200);
    assert.equal(response.body.success, true);
    assert.equal(response.body.message, "JudgeBox backend is running");
    assert.ok(response.body.timestamp);
  });

  test("TC-TECH28-04: Unknown route returns HTTP 404", async () => {
    const response = await request(app).get("/api/unknown");

    assert.equal(response.status, 404);
    assert.equal(response.body.success, false);
    assert.equal(response.body.message, "Route not found");
    assert.equal(response.body.path, "/api/unknown");
  });

  test("TC-TECH28-05: Malformed JSON returns HTTP 400", async () => {
    const response = await request(app)
      .post("/api/test")
      .set("Content-Type", "application/json")
      .send('{"name": }');

    assert.equal(response.status, 400);
    assert.equal(response.body.success, false);
    assert.equal(response.body.message, "Invalid JSON request body");
  });

  test("TC-TECH28-06: Oversized request returns HTTP 413", async () => {
    const response = await request(app)
      .post("/api/test")
      .set("Content-Type", "application/json")
      .send({ data: "A".repeat(110000) });

    assert.equal(response.status, 413);
    assert.equal(response.body.success, false);
    assert.equal(response.body.message, "Request body is too large");
  });
});

test("case-insensitive test-case writes with trailing slash bypass only the standard parser", async () => {
  // The route must reach authentication rather than reject a valid-size test
  // payload at the smaller global limit. No database access is necessary.
  const id="11111111-1111-4111-8111-111111111111";
  for(const [method,path] of [["post",`/api/PROBLEMS/${id}/TESTCASES/`],["patch",`/api/TESTCASES/${id}/`]]){
    const response=await request(app)[method](path).send({input:"a".repeat(110000)});
    assert.ok([401,503].includes(response.status),`Expected authentication response, got ${response.status}`);
  }
});
