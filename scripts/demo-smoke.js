#!/usr/bin/env node
// Hits the real frontend proxy, backend, PostgreSQL, and Linux daemon.
// Run only on a trusted local demo instance. Never clears database records.
const assert = require('node:assert/strict');
const { setTimeout: sleep } = require('node:timers/promises');
const base = process.env.JUDGEBOX_SMOKE_URL || 'http://localhost:8080';
const origin = new URL(base).origin;
if (!['localhost','127.0.0.1','[::1]'].includes(new URL(base).hostname)) throw Error('Demo smoke test requires a loopback URL.');
function session() {
  let cookie = '';
  return async (path, {method='GET', body, expected=200}={}) => {
    const res = await fetch(base+path, {
      method, headers:{ Accept:'application/json', ...(cookie?{Cookie:cookie}:{}),
        ...(body!==undefined?{'Content-Type':'application/json',Origin:origin}:{}) },
      ...(body!==undefined?{body:JSON.stringify(body)}:{}),
      signal:AbortSignal.timeout(15000),
    });
    const nextCookie=res.headers.getSetCookie().find(c=>c.startsWith('judgebox_session='));
    if(nextCookie) cookie=nextCookie.split(';')[0];
    assert.equal(res.status,expected,`${method} ${path}: got ${res.status}, wanted ${expected}`);
    return res.json();
  };
}
async function waitForHealth() {
  let last;
  for(let i=0;i<90;i++) {
    try {
      const r=await fetch(base+'/api/health/judge',{signal:AbortSignal.timeout(4000)});
      if(r.ok) return;
      last=r.status;
    }catch(e){last=e.name;}
    await sleep(1000);
  }
  throw Error('Judge health never became ready: '+last);
}
async function main() {
  await waitForHealth();
  const student=session(), teacher=session();
  const {enabled}=await student('/api/auth/demo');
  assert.equal(enabled,true,'Start Compose with JUDGEBOX_DEMO_MODE=true and local bind/CORS.');
  const {user:guest}=await student('/api/auth/demo',{method:'POST',body:{role:'student'},expected:201});
  await teacher('/api/auth/demo',{method:'POST',body:{role:'instructor'},expected:201});
  const {problems}=await student('/api/problems?view=demo');
  const problem=problems.find(p=>p.title==='Sum of Two Numbers');
  assert.ok(problem,'Starter problem missing or unpublished');
  const solutions=[
    ['AC', '#include <iostream>\nint main(){int a,b;std::cin>>a>>b;std::cout<<a+b<<"\\n";}',5],
    ['WA', '#include <iostream>\nint main(){std::cout<<5<<"\\n";}',1],
    ['CE', 'int main(){ this_is_not_valid_cpp; }',0],
    ['RE', '#include <iostream>\nint main(){std::cerr<<"runtime demo error\\n";return 1;}',0],
    ['TLE','int main(){volatile unsigned i=0;for(;;)++i;}',0],
  ];
  for(const [verdict,sourceCode,passed] of solutions){
    const {submission}=await student('/api/submissions',{method:'POST',body:{problemId:problem.id,language:'cpp',sourceCode},expected:202});
    const id=submission.id;
    let status;
    const deadline=Date.now()+90000;
    do {
      status=(await student(`/api/submissions/${id}/status`)).submission;
      if(['COMPLETED','FAILED'].includes(status.status))break;
      await sleep(700);
    }while(Date.now()<deadline);
    assert.equal(status.verdict,verdict,`${id}: final verdict`);
    const {result}=await student(`/api/submissions/${id}/result`);
    assert.equal(result.submission.sourceCode,sourceCode,'Receipt includes exact submitted source');
    assert.equal(result.summary.passedTests,passed);
    assert.equal(result.summary.totalTests,5);
    assert.equal(result.testResults.length,1,'Only public sample for student');
    const {submission:review}=await teacher(`/api/instructor/submissions/${id}`);
    assert.equal(review.sourceCode,sourceCode);
    assert.equal(review.studentName,guest.name);
    assert.equal(review.testResults.length,5);
    assert.equal(review.testResults.filter(t=>t.hidden).length,4);
    if(verdict==='AC'||verdict==='WA') {
      assert.equal(result.testResults[0].feedback.expected,'5\n');
      assert.equal(result.testResults[0].feedback.actual,'5\n');
      assert.ok(result.testResults[0].memoryBytes>0,'Measured RSS');
      assert.ok(Number.isInteger(result.testResults[0].cpuTimeMs),'Measured CPU time');
      assert.equal(review.testResults[1].feedback.actual,verdict==='AC'?'30\n':'5\n');
    }
    if(verdict==='CE') {
      assert.ok(result.testResults[0].compilationFeedback);
      assert.match(result.compilationFeedback,/Line 1:\d+:/);
    }
    if(verdict==='RE') assert.equal(result.testResults[0].runtimeFeedback,'runtime demo error\n');
    console.log(`PASS ${verdict}: ${passed}/5; student and instructor agree`);
  }
  console.log('All five real verdicts and owner-only evaluation feedback passed.');
}
main().catch(error=>{console.error(error.message);process.exitCode=1;});
