const {describe,test}=require("node:test");
const assert=require("node:assert/strict");
const {createSubmissionHistoryService}=require("../src/services/submissionHistory.service");
const {createSubmissionHistoryController}=require("../src/controllers/submissionHistory.controller");
const submissionId="f1e1b4d2-2f0b-4a5e-8b1a-5b2a0f5f8e01", userId="student-1";
function setup(){const calls=[];const repository={
 async listForUser(filters){calls.push(filters);return [{id:submissionId,verdict:"AC"}]},
 async countForUser(){return 21},
 async getOwnedDetails(id,owner){return id===submissionId&&owner===userId?{id,problemId:"problem-1",problemTitle:"Sum",sourceCode:"int main(){}",language:"cpp",status:"COMPLETED",verdict:"AC",submittedAt:new Date(),completedAt:new Date()}:null},
 async listTestResultsForOwnedSubmission(){return [{position:1,verdict:"AC",executionTimeMs:"12",memoryBytes:"1024",compilerDiagnostics:null,runtimeDiagnostics:null}]}
 };return {service:createSubmissionHistoryService({repository}),calls};}
describe("TECH-40 submission history",()=>{
 test("returns paginated owner-filtered history",async()=>{const {service,calls}=setup();const r=await service.list({userId,query:{page:"2",pageSize:"10",sort:"oldest"}});assert.equal(r.pagination.totalPages,3);assert.equal(calls[0].userId,userId);assert.equal(calls[0].sort,"oldest");});
 test("validates filters and pagination",async()=>{const {service}=setup();assert.equal((await service.list({userId,query:{verdict:"SECRET"}})).validationError.field,"verdict");assert.equal((await service.list({userId,query:{problemId:"bad"}})).validationError.field,"problemId");assert.equal((await service.list({userId,query:{page:"0"}})).validationError.field,"page");assert.equal((await service.list({userId,query:{pageSize:"51"}})).validationError.field,"pageSize");});
 test("returns detailed metrics but no test input or output",async()=>{const {service}=setup();const r=await service.detail(submissionId,userId);assert.equal(r.sourceCode,"int main(){}");assert.equal(r.summary.passedTests,1);assert.equal(r.testResults[0].executionTimeMs,12);assert.equal(JSON.stringify(r).includes("expectedOutput"),false);assert.equal(JSON.stringify(r).includes("actualOutput"),false);});
 test("does not reveal another student's submissions",async()=>{const {service}=setup();assert.equal(await service.detail(submissionId,"student-2"),null);assert.equal(await service.testResults(submissionId,"student-2"),null);});
 test("rejects malformed and unknown ids",async()=>{const {service}=setup();assert.equal(await service.detail("not-a-uuid",userId),null);assert.equal(await service.detail("11111111-1111-4111-8111-111111111111",userId),null);});
 test("controller sends 404 for private submission",async()=>{const controller=createSubmissionHistoryController({service:{async detail(){return null;}}});const res={status(n){this.code=n;return this;},json(v){this.body=v;return this;}};await controller.detail({params:{id:submissionId},user:{id:userId}},res,e=>{throw e;});assert.equal(res.code,404);});
});
