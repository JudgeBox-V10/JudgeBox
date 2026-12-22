const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const VERDICTS=new Set(["AC","WA","CE","TLE","RE","IE"]);
function safeNumber(v){if(v===null||v===undefined)return null;const n=Number(v);return Number.isSafeInteger(n)&&n>=0?n:null;}
function createSubmissionHistoryService({repository}) {
 return {
  async list({userId,query={}}) {
   const problemId=query.problemId||null,verdict=query.verdict||null,sort=query.sort||"newest";
   const page=query.page===undefined?1:Number(query.page),pageSize=query.pageSize===undefined?10:Number(query.pageSize);
   if(problemId&&!UUID.test(problemId))return {validationError:{field:"problemId",message:"problemId must be a valid UUID."}};
   if(verdict&&!VERDICTS.has(verdict))return {validationError:{field:"verdict",message:"Unsupported verdict."}};
   if(!["newest","oldest"].includes(sort))return {validationError:{field:"sort",message:"sort must be newest or oldest."}};
   if(!Number.isSafeInteger(page)||page<1)return {validationError:{field:"page",message:"page must be positive."}};
   if(!Number.isSafeInteger(pageSize)||pageSize<1||pageSize>50)return {validationError:{field:"pageSize",message:"pageSize must be between 1 and 50."}};
   const filters={userId,problemId,verdict,sort,limit:pageSize,offset:(page-1)*pageSize};
   const [submissions,total]=await Promise.all([repository.listForUser(filters),repository.countForUser(filters)]);
   return {submissions,pagination:{page,pageSize,total,totalPages:Math.ceil(total/pageSize)}};
  },
  async detail(id,userId) {
   if(!UUID.test(id||""))return null;
   const s=await repository.getOwnedDetails(id,userId);if(!s)return null;
   const rows=await repository.listTestResultsForOwnedSubmission(id,userId);
   const testResults=rows.map((r,i)=>({test:Number(r.position)||i+1,verdict:r.verdict,executionTimeMs:safeNumber(r.executionTimeMs),memoryBytes:safeNumber(r.memoryBytes)}));
   const times=testResults.map(x=>x.executionTimeMs).filter(Number.isSafeInteger),mem=testResults.map(x=>x.memoryBytes).filter(Number.isSafeInteger);
   return {id:s.id,problemId:s.problemId,problemTitle:s.problemTitle,sourceCode:s.sourceCode,language:s.language,status:s.status,verdict:s.verdict,submittedAt:s.submittedAt,completedAt:s.completedAt,
    compilerDiagnostics:rows.find(r=>r.compilerDiagnostics)?.compilerDiagnostics||null,runtimeDiagnostics:rows.find(r=>r.runtimeDiagnostics)?.runtimeDiagnostics||null,
    summary:{totalTests:testResults.length,passedTests:testResults.filter(x=>x.verdict==="AC").length,failedTests:testResults.filter(x=>x.verdict!=="AC").length,maxExecutionTimeMs:times.length?Math.max(...times):null,maxMemoryBytes:mem.length?Math.max(...mem):null},testResults};
  },
  async testResults(id,userId){const result=await this.detail(id,userId);return result?{submissionId:result.id,testResults:result.testResults}:null;}
 };
}
module.exports={createSubmissionHistoryService};
