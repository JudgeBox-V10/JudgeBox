const { test } = require("node:test");
const assert = require("node:assert/strict");
const { createResultRepository } = require("../src/repositories/result.repository");
const { createResultCollector } = require("../src/services/resultCollector.service");
test("final result persistence uses a transaction and idempotent terminal guard", async () => {
  const calls = [];
  const client = { async query(sql) { calls.push(sql); if (sql.includes("SELECT id, status")) return { rows: [{ id: "s1", status: "RUNNING" }] }; return { rows: [] }; }, release() {} };
  const repo = createResultRepository({ connect: async () => client });
  await repo.persistFinal("s1", "p1", { verdict: "AC", testResults: [] });
  assert.ok(calls.includes("COMMIT"));
  assert.ok(calls.some(sql => sql.includes("status = $3")));
});
test("collector submits trusted DB test cases and has bounded batch settings", async () => {
  let request;
  const repository = {
    async findPending() { return [{ id: "s1", problem_id: "p1", source_code: "int main(){}", language: "cpp", status: "QUEUED", evaluation_time_limit_ms: 725, evaluation_memory_limit_bytes: String(32 * 1024 * 1024) }]; },
    async getTrustedTestCases() { return [{ id: "tc1", input: "1", expected_output: "1" }]; },
    async updateStatus() {},
    async markDaemonAccepted() {},
  };
  const collector = createResultCollector({ submissionRepository: repository, resultRepository: { async persistFinal() {} },
    evaluationService: { async submitEvaluation(payload) { request = payload; }, async getEvaluationResult(id, trustedCases) { assert.equal(id, "s1"); assert.equal(trustedCases[0].testCaseId, "tc1"); return null; } },
    intervalMs: 60000, batchSize: 5, concurrency: 1, logger: { error() {} } });
  collector.start(); await new Promise(resolve => setTimeout(resolve, 20)); await collector.stop();
  assert.equal(request.testCases[0].expectedOutput, "1");
  assert.deepEqual(request.limits, { wall_time_ms: 725, memory_mib: 32 });
  assert.throws(() => createResultCollector({ submissionRepository: repository, resultRepository: {}, evaluationService: {}, batchSize: 101 }), /batchSize/);
});

test("collector restores trusted case IDs before persisting a result after restart", async () => {
  let persisted;
  let receivedCases;
  const cases = [
    { id: "tc-a", input: "2", expected_output: "4" },
    { id: "tc-b", input: "3", expected_output: "6" },
  ];
  const repository = {
    async findPending() {
      return [{ id: "sub-restarted", problem_id: "problem-1", source_code: "int main(){}",
        language: "cpp", status: "RUNNING", daemon_accepted_at: new Date().toISOString() }];
    },
    async getTrustedTestCases() { return cases; },
    async updateStatus() {},
  };
  const collector = createResultCollector({
    submissionRepository: repository,
    resultRepository: { async persistFinal(id, problemId, result) { persisted = { id, problemId, result }; } },
    evaluationService: {
      async submitEvaluation() { assert.fail("accepted daemon jobs must not be resubmitted after restart"); },
      async getEvaluationResult(id, trustedCases) {
        assert.equal(id, "sub-restarted");
        receivedCases = trustedCases;
        return {
          status: "COMPLETED", verdict: "AC",
          testResults: trustedCases.map((item) => ({ testCaseId: item.testCaseId, verdict: "AC" })),
        };
      },
    },
    intervalMs: 60000, batchSize: 5, concurrency: 1, logger: { error() {} },
  });
  collector.start();
  await new Promise(resolve => setTimeout(resolve, 25));
  await collector.stop();
  assert.deepEqual(receivedCases.map(item => item.testCaseId), ["tc-a", "tc-b"]);
  assert.deepEqual(persisted.result.testResults.map(item => item.testCaseId), ["tc-a", "tc-b"]);
});

test("collector fails a queued job safely when stored problem limits are unsupported", async () => {
  let submitted = false;
  let status;
  const collector = createResultCollector({
    submissionRepository: {
      async findPending() { return [{ id: "bad-limits", problem_id: "p1", source_code: "int main(){}", language: "cpp", status: "QUEUED", evaluation_time_limit_ms: 5001, evaluation_memory_limit_bytes: String(129 * 1024 * 1024) }]; },
      async getTrustedTestCases() { return [{ id: "tc1", input: "", expected_output: "" }]; },
      async updateStatus(_id, nextStatus) { status = nextStatus; },
    },
    resultRepository: { async persistFinal() {} },
    evaluationService: { async submitEvaluation() { submitted = true; } },
    intervalMs: 60000, batchSize: 1, concurrency: 1, logger: { error() {} },
  });
  collector.start();
  await new Promise(resolve => setTimeout(resolve, 20));
  await collector.stop();
  assert.equal(status, "FAILED");
  assert.equal(submitted, false);
});

test("collector fails permanent daemon policy rejections, but retries transient failures", async () => {
  for (const [code, expected] of [["INVALID_LIMITS", ["FAILED"]], ["QUEUE_FULL", []], ["DAEMON_UNAVAILABLE", []]]) {
    const updated = [];
    const collector = createResultCollector({
      submissionRepository: {
        async findPending() { return [{ id: "s", problem_id: "p", status: "QUEUED", source_code: "code", language: "cpp",
          evaluation_time_limit_ms: 3000, evaluation_memory_limit_bytes: 64 * 1024 * 1024 }]; },
        async getTrustedTestCases() { return [{ id: "case", input: "", expected_output: "" }]; },
        async updateStatus(id, status) { updated.push(status); },
      },
      resultRepository: { async persistFinal() { assert.fail("no terminal result"); } },
      evaluationService: { async submitEvaluation(payload) {
        assert.deepEqual(payload.limits, { wall_time_ms: 3000, memory_mib: 64 });
        throw Object.assign(new Error(code), { code });
      }},
      logger: { error() {} }, intervalMs: 60000,
    });
    collector.start(); await collector.stop();
    assert.deepEqual(updated, expected);
  }
});

test("a worker's failed status write does not release the poll guard or lose queued work", async () => {
  const jobs = ["failed", "slow", "later"].map(id => ({id, status:"QUEUED", source_code:"int main(){}", language:"cpp", problem_id:"p",
    evaluation_time_limit_ms:1000, evaluation_memory_limit_bytes:32*1024*1024}));
  let releaseSlow, slowStarted, laterStarted, pendingPolls=0;
  const slowGate=new Promise(resolve=>{releaseSlow=resolve;});
  const slowReady=new Promise(resolve=>{slowStarted=resolve;});
  const laterReady=new Promise(resolve=>{laterStarted=resolve;});
  const collector=createResultCollector({
    submissionRepository:{
      async findPending(){pendingPolls++;return jobs;},
      async getTrustedTestCases(id){return id==="failed"?[]:[{id:"case",input:"",expected_output:""}];},
      async updateStatus(){throw new Error("database write failed");},
      async markDaemonAccepted(){}
    },
    resultRepository:{},
    evaluationService:{
      async submitEvaluation({submissionId}){
        if(submissionId==="slow"){slowStarted();await slowGate;}
        if(submissionId==="later")laterStarted();
      },
      async getEvaluationResult(){return null;}
    }, intervalMs:60000, concurrency:2, logger:{error(){}}
  });
  collector.start();
  try {
    await Promise.race([Promise.all([slowReady,laterReady]),new Promise((_,reject)=>setTimeout(()=>reject(new Error("later job was skipped")),500))]);
    collector.wake();
    await new Promise(resolve=>setImmediate(resolve));
    assert.equal(pendingPolls,1,"no second poll while another worker is active");
  } finally {releaseSlow();await collector.stop();}
});
