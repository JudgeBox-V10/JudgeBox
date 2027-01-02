const { test } = require("node:test");
const assert = require("node:assert/strict");
const { validateProductionConfig } = require("../src/config/deployment");

const valid = {NODE_ENV:"production", JWT_SECRET:"a".repeat(64), DATABASE_URL:"postgresql://judgebox_app:s%40fe@postgres:5432/judgebox", POSTGRES_PASSWORD:"s@fe", POSTGRES_USER:"judgebox_app", POSTGRES_DB:"judgebox"};
test("production refuses example and mismatched credentials, accepts encoded credentials",()=>{
  assert.doesNotThrow(()=>validateProductionConfig(valid));
  assert.doesNotThrow(()=>validateProductionConfig({NODE_ENV:"development"}));
  for(const [patch,field] of [
    [{JWT_SECRET:"replace-with-at-least-32-random-bytes"},/JWT_SECRET/],
    [{JWT_SECRET:"too-short"},/JWT_SECRET/],
    [{DATABASE_URL:"postgresql://judgebox_app:replace-with-a-random-password@postgres:5432/judgebox"},/DATABASE_URL/],
    [{DATABASE_URL:"invalid"},/DATABASE_URL/],
    [{POSTGRES_PASSWORD:"private-mismatch"},/POSTGRES_PASSWORD/],
    [{POSTGRES_USER:"other"},/POSTGRES_USER/],
    [{POSTGRES_DB:"other"},/POSTGRES_DB/],
  ]){
    assert.throws(()=>validateProductionConfig({...valid,...patch}),error=>field.test(error.message)&&!error.message.includes("private-mismatch"));
  }
});
test("readiness requires both PostgreSQL and daemon and reveals no connection errors",async()=>{
  process.env.NODE_ENV="test";process.env.PORT="3000";process.env.CORS_ORIGIN="http://localhost:5173";process.env.BODY_LIMIT="100kb";
  const {createReadinessHandler}=require("../src/routes/health.routes");
  for(const db of [true,false])for(const judge of [true,false]){
    const res={status(code){this.code=code;return this;},json(value){this.body=value;return this;}};
    await createReadinessHandler({pool:()=>({query:async()=>{if(!db)throw new Error("private connection string");}}),health:async()=>({ready:judge})})(null,res);
    assert.equal(res.code,db&&judge?200:503);
    assert.deepEqual(res.body,{success:db&&judge,database:db,judge});
  }
});
