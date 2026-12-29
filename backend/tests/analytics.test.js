const { test } = require("node:test");
const assert = require("node:assert/strict");
const { randomUUID } = require("node:crypto");
const { createPool } = require("../src/config/database");
const { applyMigrations } = require("../scripts/migrate");
const { createAnalyticsRepository } = require("../src/repositories/analytics.repository");
const { createAnalyticsService, analyticsFilters } = require("../src/services/analytics.service");

test("execution measurements preserve nulls and convert PostgreSQL numeric values", async () => {
  const results = [
    [{ reached: "2", timeouts: "1", average_ms: "12.5", minimum_ms: "5", maximum_ms: "20", average_bytes: null }],
    [{ id: "problem", title: "Example", average_ms: "12.5", minimum_ms: "5", maximum_ms: "20" },
      { id: "other", title: "Other", average_ms: null, minimum_ms: null, maximum_ms: null }],
  ];
  const repository = createAnalyticsRepository({ query: async () => ({ rows: results.shift() }) });
  assert.deepEqual(await repository.execution(), {
    reached: 2, timeouts: 1, timeoutRate: 0.5, averageExecutionMs: 12.5,
    minExecutionMs: 5, maxExecutionMs: 20, averageMemoryBytes: null,
    byProblem: [
      { id: "problem", title: "Example", averageExecutionMs: 12.5, minExecutionMs: 5, maxExecutionMs: 20 },
      { id: "other", title: "Other", averageExecutionMs: null, minExecutionMs: null, maxExecutionMs: null },
    ],
  });
});

test("filters validate identifiers and normalize inclusive UTC days", () => {
  assert.equal(analyticsFilters.safeParse({ studentId: randomUUID(), verdict: "AC" }).success, true);
  for (const filter of [{ studentId: "invalid" }, { problemId: "invalid" }, { verdict: "unknown" },
    { from: "not-a-date" }, { from: "2026-01-02T00:00:00Z", to: "2026-01-02T00:00:00Z" },
    { startDate: "2026-01-03", endDate: "2026-01-02" }]) {
    assert.equal(analyticsFilters.safeParse(filter).success, false);
  }
  assert.deepEqual(analyticsFilters.parse({ startDate: "2026-01-02", endDate: "2026-01-02" }), {
    from: "2026-01-02T00:00:00.000Z", to: "2026-01-03T00:00:00.000Z",
  });
  assert.equal(analyticsFilters.safeParse({ from: "2026-01-03T00:00:00Z", startDate: "2026-01-02" }).success, false);
});

test("service passes normalized filters to each aggregate", async () => {
  const names = ["overview", "verdicts", "activity", "students", "problems", "execution"];
  const repository = Object.fromEntries(names.map(name => [name, async filter => ({ name, filter })]));
  const service = createAnalyticsService(repository);
  const studentId = randomUUID(), problemId = randomUUID();
  for (const name of names) {
    assert.deepEqual(await service[name]({ studentId, problemId, verdict: "AC", endDate: "2026-01-02" }), {
      name, filter: { studentId, problemId, verdict: "AC", to: "2026-01-03T00:00:00.000Z" },
    });
  }
});

test("analytics aggregates persisted submissions and measurements", {
  skip: !process.env.TEST_DATABASE_URL && "Set TEST_DATABASE_URL for PostgreSQL analytics tests",
  timeout: 60000,
}, async () => {
  const admin = createPool(process.env.TEST_DATABASE_URL);
  const schema = "analytics_" + randomUUID().replaceAll("-", "");
  let pool, created = false;
  try {
    await admin.query("CREATE SCHEMA " + schema);
    created = true;
    pool = createPool(process.env.TEST_DATABASE_URL, { options: "-c search_path=" + schema });
    await applyMigrations(pool);
    const service = createAnalyticsService(createAnalyticsRepository(pool));
    assert.deepEqual(await service.overview(), {
      students: 0, problems: 0, total: 0, accepted: 0, unsuccessful: 0, acceptanceRate: 0,
    });
    assert.deepEqual(await service.execution(), {
      reached: 0, timeouts: 0, timeoutRate: 0, averageExecutionMs: null, minExecutionMs: null,
      maxExecutionMs: null, averageMemoryBytes: null, byProblem: [],
    });
    const { rows: users } = await pool.query(
      "INSERT INTO users(name,email,password_hash,role) VALUES ('A','a@test','fixture','student'), ('B','b@test','fixture','student'), ('I','i@test','fixture','instructor') RETURNING id");
    const { rows: problems } = await pool.query(
      "INSERT INTO problems(slug,title,description) VALUES ('one','One','One'), ('two','Two','Two') RETURNING id");
    const { rows: cases } = await pool.query(
      "INSERT INTO test_cases(problem_id,input,expected_output,position) VALUES ($1,'','',1),($2,'','',1) RETURNING id,problem_id",
      [problems[0].id, problems[1].id]);
    const rows = [
      [0,0,"COMPLETED","AC","2026-01-01T00:00:00Z",10],
      [0,0,"COMPLETED","WA","2026-01-01T12:00:00Z",30],
      [1,0,"COMPLETED","TLE","2026-01-02T23:59:59Z",50],
      [1,1,"COMPLETED","CE","2026-01-02T12:00:00Z",null],
      [0,1,"FAILED","IE","2026-01-03T00:00:00Z",null],
      [1,1,"QUEUED",null,"2026-01-03T01:00:00Z",null],
      [0,1,"RUNNING",null,"2026-01-03T02:00:00Z",null],
    ];
    for (const [user, problem, status, verdict, date, ms] of rows) {
      const { rows: [submission] } = await pool.query(
        "INSERT INTO submissions(user_id,problem_id,source_code,status,verdict,created_at) VALUES ($1,$2,'fixture',$3,$4,$5) RETURNING id",
        [users[user].id, problems[problem].id, status, verdict, date]);
      if (ms !== null) await pool.query(
        "INSERT INTO evaluation_results(submission_id,test_case_id,problem_id,verdict,execution_time_ms) VALUES ($1,$2,$3,$4,$5)",
        [submission.id, cases[problem].id, problems[problem].id, verdict, ms]);
    }
    assert.deepEqual(await service.overview(), {
      students: 2, problems: 2, total: 7, accepted: 1, unsuccessful: 3, acceptanceRate: 0.25,
    });
    const day = { startDate: "2026-01-02", endDate: "2026-01-02" };
    assert.equal((await service.overview(day)).total, 2);
    assert.deepEqual(await service.activity(day), [{ day: "2026-01-02", total: 2 }]);
    assert.deepEqual(await service.verdicts(day), [{ verdict: "CE", total: 1 }, { verdict: "TLE", total: 1 }]);
    assert.equal((await service.overview({ studentId: users[0].id, problemId: problems[0].id, verdict: "AC" })).total, 1);
    assert.equal((await service.students({ studentId: users[0].id }))[0].acceptanceRate, 0.5);
    const problem = (await service.problems({ problemId: problems[0].id }))[0];
    assert.equal(problem.attempted, 2);
    assert.equal(problem.solved, 1);
    assert.equal(problem.solveRate, 0.5);
    assert.deepEqual(await service.execution(), {
      reached: 3, timeouts: 1, timeoutRate: 1 / 3, averageExecutionMs: 30, averageMemoryBytes: null,
      minExecutionMs: 10, maxExecutionMs: 50,
      byProblem: [{ id: problems[0].id, title: "One", averageExecutionMs: 30, minExecutionMs: 10, maxExecutionMs: 50 }],
    });
    assert.equal((await service.execution({ problemId: problems[1].id })).averageExecutionMs, null);
    await pool.query(`INSERT INTO submissions(user_id,problem_id,source_code,status,verdict)
      SELECT $1,$2,'fixture','COMPLETED','CE' FROM generate_series(1,3000)`, [users[0].id, problems[0].id]);
    assert.equal((await service.overview()).total, 3007);
  } finally {
    if (pool) await pool.end();
    try { if (created) await admin.query("DROP SCHEMA " + schema + " CASCADE"); }
    finally { await admin.end(); }
  }
});
