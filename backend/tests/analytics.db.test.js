const { test } = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { createPool } = require('../src/config/database');
const { applyMigrations } = require('../scripts/migrate');
const { createAnalyticsRepository } = require('../src/repositories/analytics.repository');
const { createAnalyticsService } = require('../src/services/analytics.service');

test('TECH-42 analytics aggregate isolated PostgreSQL fixtures without double-counting test cases', {
  skip: !process.env.TEST_DATABASE_URL && 'Set TEST_DATABASE_URL for PostgreSQL analytics integration tests',
  timeout: 60000,
}, async () => {
  const admin = createPool(process.env.TEST_DATABASE_URL);
  const schema = `analytics_${randomUUID().replaceAll('-', '')}`;
  let pool;
  let created = false;
  try {
    await admin.query(`CREATE SCHEMA ${schema}`);
    created = true;
    pool = createPool(process.env.TEST_DATABASE_URL, { options: `-c search_path=${schema}` });
    assert.equal(await applyMigrations(pool), 10);
    const { rows: [instructor] } = await pool.query("INSERT INTO users(name,email,password_hash,role) VALUES ('Instructor','instructor@analytics.test','fixture','instructor') RETURNING id");
    const { rows: [otherInstructor] } = await pool.query("INSERT INTO users(name,email,password_hash,role) VALUES ('Other Instructor','other-instructor@analytics.test','fixture','instructor') RETURNING id");
    const service = createAnalyticsService(createAnalyticsRepository(pool));
    const report = (name, query = {}) => service[name](query, instructor.id);
    assert.deepEqual(await report('overview'), {
      totalStudents: 0, totalProblems: 0, totalSubmissions: 0, acceptedSubmissions: 0,
      unsuccessfulSubmissions: 0, eligibleCompletedSubmissions: 0, internalErrorSubmissions: 0,
      acceptanceRatePercent: 0,
    });
    assert.deepEqual((await report('students')).pagination, { page: 1, pageSize: 20, total: 0, totalPages: 0 });
    assert.deepEqual((await report('verdicts')).verdicts.map(item => item.count), [0, 0, 0, 0, 0, 0]);

    const { rows: users } = await pool.query(`INSERT INTO users(name,email,password_hash,role) VALUES
      ('Ada','ada@analytics.test','fixture','student'), ('Lin','lin@analytics.test','fixture','student'),
      ('No Attempts','none@analytics.test','fixture','student') RETURNING id,role,name`);
    const students = ['Ada', 'Lin', 'No Attempts'].map(name => users.find(user => user.name === name));
    const { rows: problemFixtureRows } = await pool.query(`INSERT INTO problems(slug,title,description,difficulty,status,creator_id) VALUES
      ('analytics-one','One','One','Easy','PUBLISHED',$1), ('analytics-two','Two','Two','Hard','PUBLISHED',$1),
      ('analytics-other','Other','Other','Medium','PUBLISHED',$2),
      ('analytics-empty','Empty','Empty','Easy','PUBLISHED',$1) RETURNING id,title`, [instructor.id, otherInstructor.id]);
    const problems = ['One', 'Two', 'Other', 'Empty'].map(title => problemFixtureRows.find(problem => problem.title === title));
    const { rows: cases } = await pool.query(`INSERT INTO test_cases(problem_id,input,expected_output,position) VALUES
      ($1,'a','a',1),($1,'b','b',2),($2,'c','c',1),($3,'d','d',1) RETURNING id,problem_id`,
    [problems[0].id, problems[1].id, problems[2].id]);
    const caseFor = problem => cases.filter(row => row.problem_id === problem.id);

    async function submission(userIndex, problemIndex, status, verdict, createdAt, executionCases = []) {
      const { rows: [row] } = await pool.query(`INSERT INTO submissions(user_id,problem_id,source_code,status,verdict,created_at,completed_at)
        VALUES ($1,$2,'fixture',$3,$4,$5,CASE WHEN $3 IN ('COMPLETED','FAILED') THEN $5::timestamptz ELSE NULL END) RETURNING id`,
      [students[userIndex].id, problems[problemIndex].id, status, verdict, createdAt]);
      for (const measurement of executionCases) {
        const testCase = caseFor(problems[problemIndex])[measurement.caseIndex || 0];
        await pool.query(`INSERT INTO evaluation_results
          (submission_id,test_case_id,problem_id,verdict,execution_time_ms,memory_bytes,cpu_time_ms,termination_signal)
          VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`, [row.id, testCase.id, problems[problemIndex].id,
          measurement.verdict || verdict, measurement.ms, measurement.memory, measurement.cpu, measurement.signal || null]);
      }
      return row.id;
    }

    const firstAcceptedSubmission = await submission(0, 0, 'COMPLETED', 'AC', '2026-01-01T00:00:00Z', [
      { caseIndex: 0, ms: 10, memory: 100, cpu: 5 }, { caseIndex: 1, ms: 20, memory: 200, cpu: null },
    ]);
    await assert.rejects(pool.query(`INSERT INTO evaluation_results
      (submission_id,test_case_id,problem_id,verdict) VALUES ($1,$2,$3,'AC')`,
    [firstAcceptedSubmission, cases.find(row => row.problem_id === problems[0].id).id, problems[0].id]), { code: '23505' });
    await submission(0, 0, 'COMPLETED', 'AC', '2026-01-02T08:00:00Z', [{ ms: 40, memory: 300, cpu: 12 }]);
    await submission(0, 1, 'COMPLETED', 'WA', '2026-01-02T12:00:00Z', [{ ms: 30, memory: 300, cpu: 8 }]);
    await submission(1, 0, 'COMPLETED', 'TLE', '2026-01-03T00:00:00Z', [{ ms: null, memory: 400, cpu: null }]);
    await submission(1, 1, 'COMPLETED', 'CE', '2026-01-03T12:00:00Z');
    await submission(1, 1, 'FAILED', 'IE', '2026-01-04T00:00:00Z');
    await submission(2, 1, 'QUEUED', null, '2026-01-04T01:00:00Z');
    await submission(2, 1, 'RUNNING', null, '2026-01-04T02:00:00Z');
    await submission(0, 1, 'COMPLETED', 'RE', '2026-01-05T00:00:00Z', [{ ms: 60, memory: null, cpu: 11, signal: 11 }]);
    await submission(0, 0, 'FAILED', 'IE', '2026-01-06T00:00:00Z', [
      { caseIndex: 0, verdict: 'AC', ms: 70, memory: null, cpu: null },
      { caseIndex: 1, verdict: 'IE', ms: null, memory: null, cpu: null },
    ]);
    await submission(0, 2, 'COMPLETED', 'AC', '2026-01-07T00:00:00Z', [{ ms: 900, memory: 900, cpu: 700 }]);

    assert.deepEqual(await report('overview'), {
      totalStudents: 3, totalProblems: 3, totalSubmissions: 10, acceptedSubmissions: 2,
      unsuccessfulSubmissions: 4, eligibleCompletedSubmissions: 6, internalErrorSubmissions: 2,
      acceptanceRatePercent: 33.33,
    });
    const verdicts = await report('verdicts');
    assert.equal(verdicts.total, 8);
    assert.deepEqual(verdicts.verdicts.map(item => item.count), [2, 1, 1, 1, 1, 2]);
    assert.deepEqual(await report('activity', { from: '2026-01-02', to: '2026-01-03' }), {
      timezone: 'UTC', groupedBy: 'submission created date',
      days: [{ date: '2026-01-02', count: 2 }, { date: '2026-01-03', count: 2 }],
    });
    assert.deepEqual((await report('activity', { studentId: students[0].id, problemId: problems[0].id, verdict: 'AC',
      from: '2026-01-01', to: '2026-01-01' })).days, [{ date: '2026-01-01', count: 1 }]);
    assert.equal((await report('overview', { from: '2026-01-02', to: '2026-01-02' })).totalSubmissions, 2);
    assert.equal((await report('verdicts', { studentId: students[1].id, problemId: problems[0].id, verdict: 'TLE' })).total, 1);

    const studentRows = await report('students');
    assert.equal(studentRows.pagination.total, 2);
    assert.equal(studentRows.students.some(row => row.studentId === students[2].id), false,
      'students without eligible completed outcomes are omitted by the documented policy');
    assert.deepEqual((await report('students', { studentId: students[2].id })).students, []);
    const ada = studentRows.students.find(row => row.studentId === students[0].id);
    assert.deepEqual({ attempts: ada.totalAttempts, accepted: ada.acceptedSubmissions,
      unsuccessful: ada.unsuccessfulSubmissions, solved: ada.problemsSolved, rate: ada.acceptanceRatePercent },
    { attempts: 4, accepted: 2, unsuccessful: 2, solved: 1, rate: 50 });
    assert.equal('email' in ada, false);
    assert.equal('sourceCode' in ada, false);
    assert.equal((await report('students', { studentId: students[0].id, problemId: problems[0].id, verdict: 'AC' })).students[0].totalAttempts, 2);
    assert.equal((await report('students', { from: '2026-01-03', to: '2026-01-03' })).pagination.total, 1);
    const beyond = await report('students', { page: '100' });
    assert.deepEqual(beyond.students, []);
    assert.equal(beyond.pagination.total, 2);

    const problemRows = await report('problems');
    assert.equal(problemRows.length, 3, 'all this instructor\'s problems are visible, including an empty problem');
    const one = problemRows.find(row => row.problemId === problems[0].id);
    assert.deepEqual({ attempts: one.totalAttempts, accepted: one.acceptedSubmissions,
      attempted: one.distinctStudentsAttempted, solved: one.distinctStudentsSolved,
      acceptance: one.acceptanceRatePercent, solveRate: one.solveRatePercent },
    { attempts: 3, accepted: 2, attempted: 2, solved: 1, acceptance: 66.67, solveRate: 50 });
    const emptyProblem = problemRows.find(row => row.problemId === problems[3].id);
    assert.deepEqual({ attempts: emptyProblem.totalAttempts, accepted: emptyProblem.acceptedSubmissions,
      acceptance: emptyProblem.acceptanceRatePercent, attempted: emptyProblem.distinctStudentsAttempted,
      solved: emptyProblem.distinctStudentsSolved, solveRate: emptyProblem.solveRatePercent },
    { attempts: 0, accepted: 0, acceptance: 0, attempted: 0, solved: 0, solveRate: 0 });
    assert.deepEqual(await report('problems', { problemId: problems[1].id, studentId: students[0].id, verdict: 'RE' }).then(rows => rows.map(row => row.totalAttempts)), [1]);
    assert.deepEqual(await report('problems', { problemId: problems[2].id }), []);

    const execution = await report('execution');
    assert.equal(execution.reachedExecutionSubmissions, 5);
    assert.equal(execution.timeLimitExceededSubmissions, 1);
    assert.equal(execution.runtimeErrorSubmissions, 1);
    assert.equal(execution.compilationErrorSubmissions, 1);
    assert.equal(execution.timeoutRatePercent, 20);
    assert.equal(execution.evaluationRecordCount, 7);
    assert.equal(execution.executionTimeMeasurementCount, 6);
    assert.equal(execution.executionDurationSubmissionCount, 5);
    assert.equal(execution.averageExecutionTimeMs, 46);
    assert.equal(execution.maximumExecutionTimeMs, 70);
    assert.equal(execution.averageMemoryBytes, 260);
    assert.equal(execution.maximumMemoryBytes, 400);
    assert.equal(execution.averageCpuTimeMs, 9);
    assert.equal(execution.maximumCpuTimeMs, 12);
    assert.equal((await report('execution', { problemId: problems[1].id, verdict: 'CE' })).averageExecutionTimeMs, null);
    assert.equal((await report('execution', { studentId: students[1].id, problemId: problems[0].id, from: '2026-01-03', to: '2026-01-03' })).timeLimitExceededSubmissions, 1);
  } finally {
    try { if (pool) await pool.end(); }
    finally {
      try { if (created) await admin.query(`DROP SCHEMA ${schema} CASCADE`); }
      finally { await admin.end(); }
    }
  }
});
