function createSubmissionHistoryController({service}) {
 const notFound=res=>res.status(404).json({error:{code:"SUBMISSION_NOT_FOUND",message:"Submission not found."}});
 return {
  list:async(req,res,next)=>{try{const result=await service.list({userId:req.user.id,query:req.query});if(result.validationError)return res.status(400).json({error:{code:"INVALID_QUERY",...result.validationError}});return res.json(result);}catch(e){return next(e);}},
  detail:async(req,res,next)=>{try{const result=await service.detail(req.params.id,req.user.id);if(!result)return notFound(res);return res.json({submission:result});}catch(e){return next(e);}},
  testResults:async(req,res,next)=>{try{const result=await service.testResults(req.params.id,req.user.id);if(!result)return notFound(res);return res.json(result);}catch(e){return next(e);}}
 };
}
module.exports={createSubmissionHistoryController};
