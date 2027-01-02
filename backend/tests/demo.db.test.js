const { test } = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const express = require('express');
const cookieParser = require('cookie-parser');
const request = require('supertest');
const { createPool } = require('../src/config/database');
const { applyMigrations } = require('../scripts/migrate');
const { createAuthRouter, requireAuth } = require('../src/auth');
const { demoEnabled } = require('../src/services/demo.service');
const createProblemsRouter = require('../src/routes/problems.routes');
const createInstructorRouter = require('../src/routes/instructor.routes');
const { createTestCaseRouter } = require('../src/routes/testcase.routes');
const { createSubmissionRepository } = require('../src/repositories/submission.repository');
const { createSubmissionStatusService } = require('../src/services/submissionStatus.service');
const { createResultRepository } = require('../src/repositories/result.repository');

test('demo mode is opt-in and requires loopback frontend and browser origin', () => {
  const local = { JUDGEBOX_DEMO_MODE:'true', FRONTEND_BIND_ADDRESS:'127.0.0.1', CORS_ORIGIN:'http://localhost:8080' };
  assert.equal(demoEnabled(local), true);
  assert.equal(demoEnabled({...local, JUDGEBOX_DEMO_MODE:'false'}), false);
  assert.equal(demoEnabled({...local, FRONTEND_BIND_ADDRESS:'0.0.0.0'}), false);
  assert.equal(demoEnabled({...local, CORS_ORIGIN:'https://judgebox.example.com'}), false);
  assert.equal(demoEnabled({}), false);
});

test('demo roles, starter pack, submission review and classroom isolation on PostgreSQL', {
  skip: !process.env.TEST_DATABASE_URL && 'Set TEST_DATABASE_URL',
  timeout: 60000,
}, async () => {
  const keys = ['JUDGEBOX_DEMO_MODE','FRONTEND_BIND_ADDRESS','CORS_ORIGIN'];
  const old = Object.fromEntries(keys.map(key=>[key,process.env[key]]));
  Object.assign(process.env, { JUDGEBOX_DEMO_MODE:'false', FRONTEND_BIND_ADDRESS:'127.0.0.1', CORS_ORIGIN:'http://localhost:8080' });
  const admin = createPool(process.env.TEST_DATABASE_URL);
  const schema = 'demo_' + randomUUID().replaceAll('-', '');
  let pool, created = false;
  try {
    await admin.query('CREATE SCHEMA ' + schema);
    created = true;
    pool = createPool(process.env.TEST_DATABASE_URL, { options: '-c search_path=' + schema });
    assert.equal(await applyMigrations(pool), 10);
    const secret = randomUUID();
    const auth = requireAuth(pool, secret);
    const app = express();
    app.use(express.json(), cookieParser());
    app.use('/api/auth', createAuthRouter(pool, secret));
    app.use('/api/problems', createProblemsRouter({pool, authenticate:auth}));
    app.use('/api/instructor', createInstructorRouter({pool, authenticate:auth}));
    app.use('/api', createTestCaseRouter({pool, authenticate:auth}));
    const guest = request.agent(app), teacher = request.agent(app), regular = request.agent(app);
    await guest.get('/api/auth/demo').expect(200,{enabled:false});
    await guest.post('/api/auth/demo').send({role:'student'}).expect(403);
    process.env.JUDGEBOX_DEMO_MODE='true';
    await guest.post('/api/auth/demo').send({role:'admin'}).expect(400);
    const g = (await guest.post('/api/auth/demo').send({role:'student'}).expect(201)).body.user;
    const t = (await teacher.post('/api/auth/demo').send({role:'instructor'}).expect(201)).body.user;
    assert.equal(g.demo,true); assert.equal(g.role,'student');
    assert.equal(t.demo,true); assert.equal(t.role,'instructor');
    const other = (await request(app).post('/api/auth/demo').send({role:'student'}).expect(201)).body.user;
    assert.notEqual(other.id,g.id);
    await guest.get('/api/auth/me').expect(200);
    await guest.get('/api/instructor/submissions').expect(403);
    await guest.post('/api/instructor/starter-problems').expect(403);
    const demoProblems = (await guest.get('/api/problems?view=demo').expect(200)).body.problems;
    assert.equal(demoProblems.length,6);
    assert.ok(demoProblems.every(p => p.status==='PUBLISHED' && p.difficulty==='Easy' && p.sample));
    const problem = demoProblems.find(p=>p.title==='Sum of Two Numbers');
    const samples = (await guest.get('/api/problems/'+problem.id+'/testcases').expect(200)).body.testCases;
    assert.equal(samples.length,1); assert.equal(samples[0].expected_output,'5\n');
    const allCases = (await teacher.get('/api/problems/'+problem.id+'/testcases').expect(200)).body.testCases;
    assert.equal(allCases.length,5); assert.equal(allCases.filter(c=>c.is_hidden).length,4);
    await teacher.post('/api/instructor/starter-problems').expect(200,{added:0,total:6});
    await request(app).get('/api/problems').expect(200,{problems:[]});
    await request(app).get('/api/problems/'+problem.id).expect(404);
    const r = (await regular.post('/api/auth/register').send({name:'Regular teacher',email:'teacher@example.test',password:randomUUID()}).expect(201)).body.user;
    await pool.query("UPDATE users SET role='instructor' WHERE id=$1",[r.id]);
    await regular.get('/api/problems?view=demo').expect(403);
    await regular.post('/api/instructor/starter-problems').expect(200,{added:6,total:6});
    await regular.post('/api/instructor/starter-problems').expect(200,{added:0,total:6});
    const normal = (await request(app).get('/api/problems').expect(200)).body.problems;
    assert.equal(normal.length,6);
    assert.ok(normal.every(p=>p.createdBy===r.id));
    await teacher.get('/api/problems/'+normal[0].id+'/testcases').expect(404);
    await regular.get('/api/problems/'+problem.id+'/testcases').expect(404);
    const repo = createSubmissionRepository(pool);
    const sourceCode = '#include <iostream>\nint main(){int a,b; std::cin>>a>>b; std::cout<<a+b;}';
    assert.equal((await repo.create({userId:g.id,problemId:normal[0].id,sourceCode})).notFound,true);
    assert.equal((await repo.create({userId:r.id,problemId:problem.id,sourceCode})).notFound,true);
    const {submission} = await repo.create({userId:g.id,problemId:problem.id,sourceCode});
    assert.ok(submission.id);
    assert.equal((await repo.getTrustedTestCases(submission.id)).length,5);
    // A persisted evaluation fixture exercises the review API without pretending to run the daemon.
    await pool.query("UPDATE submissions SET status='COMPLETED',verdict='AC',passed_test_count=5,failed_test_count=0,completed_at=NOW() WHERE id=$1",[submission.id]);
    await pool.query("INSERT INTO evaluation_results (submission_id,test_case_id,problem_id,verdict,execution_time_ms,memory_bytes,actual_output,cpu_time_ms,stdout_preview_truncated) SELECT submission_id,test_case_id,problem_id,'AC',2,1024,expected_output,1,FALSE FROM submission_test_cases WHERE submission_id=$1",[submission.id]);
    const list = (await teacher.get('/api/instructor/submissions?verdict=AC').expect(200)).body;
    assert.equal(list.pagination.total,1);
    assert.equal(list.submissions[0].studentName,g.name);
    const detail = (await teacher.get('/api/instructor/submissions/'+submission.id).expect(200)).body.submission;
    assert.equal(detail.sourceCode,sourceCode);
    assert.equal(detail.summary.passedTests,5);
    assert.equal(detail.testResults.filter(t=>t.hidden).length,4);
    assert.ok(detail.testResults.every(t=>!('actual_output' in t)&&!('input' in t)));
    assert.equal(detail.testResults.find(t=>t.test===2).feedback.actual,'30\n');
    assert.equal(detail.testResults.find(t=>t.test===2).cpuTimeMs,1);
    const publicResult = await createSubmissionStatusService({submissionRepository:repo,resultRepository:createResultRepository(pool)}).getResult(submission.id,g.id);
    assert.equal(publicResult.submission.sourceCode,sourceCode);
    assert.equal(publicResult.testResults.length,1);
    assert.equal(publicResult.testResults[0].feedback.actual,'5\n');
    assert.equal(publicResult.testResults[0].feedback.expected,'5\n');
    assert.ok(!JSON.stringify(publicResult).includes('30\n'));
    assert.equal((await teacher.get('/api/instructor/submissions?student='+encodeURIComponent(g.name)).expect(200)).body.pagination.total,1);
    assert.equal((await teacher.get('/api/instructor/submissions?student=not-matching').expect(200)).body.pagination.total,0);
    await regular.get('/api/instructor/submissions/'+submission.id).expect(404);
    assert.equal((await regular.get('/api/instructor/submissions').expect(200)).body.pagination.total,0);
    await guest.get('/api/instructor/submissions/'+submission.id).expect(403);
    // Only stderr from a public snapshot may be returned to a student.
    const {submission:runtime}=await repo.create({userId:g.id,problemId:problem.id,sourceCode:'int main(){return 1;}'});
    await pool.query("UPDATE submissions SET status='COMPLETED',verdict='RE',passed_test_count=0,failed_test_count=5,completed_at=NOW() WHERE id=$1",[runtime.id]);
    await pool.query("INSERT INTO evaluation_results (submission_id,test_case_id,problem_id,verdict,runtime_diagnostics,stderr_preview_truncated) SELECT submission_id,test_case_id,problem_id,'RE',CASE WHEN is_hidden THEN 'hidden stderr sentinel' ELSE 'public stderr' END,FALSE FROM submission_test_cases WHERE submission_id=$1",[runtime.id]);
    const publicRuntime=await createSubmissionStatusService({submissionRepository:repo,resultRepository:createResultRepository(pool)}).getResult(runtime.id,g.id);
    assert.equal(publicRuntime.testResults.length,1);
    assert.equal(publicRuntime.testResults[0].runtimeFeedback,'public stderr');
    assert.ok(!JSON.stringify(publicRuntime).includes('hidden stderr sentinel'));
    // Compiler feedback is submission-wide, even if every test is hidden.
    // Hidden case data and another user's source remain inaccessible.
    await pool.query("UPDATE test_cases SET is_hidden=TRUE WHERE problem_id=$1",[problem.id]);
    const badSource='int main(){missing_name;}';
    const {submission:bad}=await repo.create({userId:g.id,problemId:problem.id,sourceCode:badSource});
    await pool.query("UPDATE submissions SET status='COMPLETED',verdict='CE',passed_test_count=0,failed_test_count=5,completed_at=NOW() WHERE id=$1",[bad.id]);
    await pool.query("INSERT INTO evaluation_results (submission_id,test_case_id,problem_id,verdict,compiler_diagnostics) SELECT submission_id,test_case_id,problem_id,'CE',$2 FROM submission_test_cases WHERE submission_id=$1",[bad.id,'/tmp/private/source.cpp:1:12: error: missing_name was not declared']);
    const resultsService=createSubmissionStatusService({submissionRepository:repo,resultRepository:createResultRepository(pool)});
    const badResult=await resultsService.getResult(bad.id,g.id);
    assert.equal(badResult.submission.sourceCode,badSource);
    assert.equal(badResult.compilationFeedback,'Line 1:12: missing_name was not declared');
    assert.deepEqual(badResult.testResults,[]);
    assert.equal(await resultsService.getResult(bad.id,other.id),null);
    const {createSubmissionHistoryRepository}=require('../src/repositories/submissionHistory.repository');
    const {createSubmissionHistoryService}=require('../src/services/submissionHistory.service');
    const history=await createSubmissionHistoryService({repository:createSubmissionHistoryRepository(pool)}).detail(bad.id,g.id);
    assert.equal(history.compilationFeedback,badResult.compilationFeedback);
    assert.deepEqual(history.testResults,[]);
    process.env.JUDGEBOX_DEMO_MODE='false';
    await teacher.get('/api/instructor/submissions').expect(401);
    await regular.get('/api/instructor/submissions').expect(200);
  } finally {
    for (const key of keys) { if (old[key]===undefined) delete process.env[key]; else process.env[key]=old[key]; }
    if (pool) await pool.end();
    try { if (created) await admin.query('DROP SCHEMA '+schema+' CASCADE'); } finally { await admin.end(); }
  }
});
