import {test,before,after} from "node:test";
import assert from "node:assert/strict";
import {createServer} from "node:http";
import {spawn} from "node:child_process";
import {mkdtemp,readFile,writeFile,rm} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join,resolve} from "node:path";
import {fileURLToPath} from "node:url";
import {BadgeError,escapeXml,normalizeStatus,safeObservation,observationFromResult,observeDeployment,renderBadge} from "../index.mjs";

const root=resolve(fileURLToPath(new URL("..",import.meta.url))),project="11111111-1111-4111-8111-111111111111",deployment="22222222-2222-4222-8222-222222222222",other="33333333-3333-4333-8333-333333333333";
const observedAt="2020-01-01T12:34:56Z",fakeToken="gzc_cli_TEST_ONLY.fixtures.not_real";
const fixture={id:deployment,projectId:project,status:"live",url:"https://example.invalid/private-project",createdAt:"2020-01-01T00:00:00Z",internalNote:"PRIVATE_TEST_FIELD"};
const envelope={deployment:fixture,logs:[{line:"PRIVATE_TEST_LOG"}],token:"PRIVATE_FIXTURE_TOKEN"};
let dir,server,origin,mode="live";const requests=[];
before(async()=>{
 dir=await mkdtemp(join(tmpdir(),"genzcloud-status-badge-test-"));
 server=createServer((req,res)=>{
  requests.push({method:req.method,path:req.url,auth:req.headers.authorization});
  const send=(status,body)=>{res.writeHead(status,{"Content-Type":"application/json"});res.end(JSON.stringify(body));};
  if(req.method!=="GET"||req.url!=="/api/projects/"+project+"/deployments/"+deployment)return send(404,{error:{message:"PRIVATE_TEST_LOG"}});
  if(req.headers.authorization!=="Bearer local-only-fixture")return send(401,{error:{message:"PRIVATE_FIXTURE_TOKEN"}});
  if(mode==="redirect"){res.writeHead(302,{Location:"/never-requested"});return res.end();}
  if(mode==="deny")return send(403,{error:{message:"PRIVATE_FIXTURE_TOKEN"}});
  if(mode==="rate")return send(429,{error:{message:"PRIVATE_TEST_LOG"}});
  if(mode==="nonjson"){res.writeHead(200,{"Content-Type":"text/html"});return res.end("<p>Browser verification required</p>");}
  if(mode==="oversize"){res.writeHead(200,{"Content-Type":"application/json","Content-Length":5*1024*1024});return res.end("{}");}
  if(mode==="wrong-id")return send(200,{deployment:{...fixture,id:other}});
  if(mode==="wrong-project")return send(200,{deployment:{...fixture,projectId:other}});
  if(mode==="unknown")return send(200,{deployment:{...fixture,status:"unfamiliar <script>PRIVATE_TEST_LOG</script>"}});
  if(mode==="failed")return send(200,{deployment:{...fixture,status:"failed"}});
  return send(200,envelope);
 });
 await new Promise(r=>server.listen(0,"127.0.0.1",r));
 origin="http://127.0.0.1:"+server.address().port;
});
after(async()=>{
 await new Promise(r=>server.close(r));
 // Only the unique test directory created above is removed.
 if(dir)await rm(dir,{recursive:true,force:true});
});
function run(args,{input,localToken="local-only-fixture",hostedToken=fakeToken}={}){
 return new Promise((resolve,reject)=>{
  const env={...process.env,GENZCLOUD_TOKEN:hostedToken,GENZCLOUD_LOCAL_TOKEN:localToken};
  const child=spawn(process.execPath,[join(root,"cli.mjs"),...args],{env,cwd:root,stdio:["pipe","pipe","pipe"]});
  let out="",err="";child.stdout.on("data",d=>out+=d);child.stderr.on("data",d=>err+=d);child.on("error",reject);child.on("close",code=>resolve({code,out,err}));
  child.stdin.end(input);
 });
}
const checkArgs=output=>["check","--project",project,"--deployment",deployment,"--local-api-url",origin,"--output",output];
test("all known deployment states normalized and unknown inputs never echoed",()=>{
 for(const state of ["queued","building","deploying","live","failed","canceled","rolled_back","stopped"])assert.equal(normalizeStatus(state),state);
 for(const state of ["SUCCESS","<script>alert(1)</script>","__proto__","constructor",null,0])assert.equal(normalizeStatus(state),"unknown");
 assert.equal(escapeXml('<>&"\'malicious'),"&lt;&gt;&amp;&quot;&apos;malicious");
 assert.deepEqual(safeObservation({status:"live",source:"unobserved"}),{status:"unknown",source:"unobserved",observedAt:null});
 assert.throws(()=>safeObservation({source:"unknown-source",status:"live",observedAt}),BadgeError);
});
test("workflow result uses supplied actual observation time; private data stripped",()=>{
 assert.deepEqual(observationFromResult(envelope,observedAt),{status:"live",source:"workflow-result",observedAt:"2020-01-01T12:34:56.000Z"});
 assert.equal(observationFromResult(fixture,observedAt).status,"live");
 for(const bad of ["not-time","2020-02-31T12:34:56Z","2020-01-01T12:34:56+07:00","2099-01-01T12:34:56Z"])assert.throws(()=>observationFromResult(envelope,bad),BadgeError);
 assert.throws(()=>observationFromResult({id:"not-uuid",status:"live"},observedAt),BadgeError);
 const svg=renderBadge(observationFromResult(envelope,observedAt));assert.match(svg,/LIVE/);assert.match(svg,/Last observed 2020-01-01 12:34:56 UTC/);assert.match(svg,/Workflow result \(provided\)/);
 assert.doesNotMatch(svg,/PRIVATE_TEST|PRIVATE_FIXTURE|example\.invalid|11111111|22222222|<script|href=/);
});
test("unobserved SVG matches committed template and has no observation",async()=>{
 const example=await readFile(join(root,"examples/unobserved.svg"),"utf8");
 assert.equal(example,renderBadge({source:"unobserved",status:"unknown"}));assert.match(example,/No observation/);assert.match(example,/UNKNOWN/);assert.doesNotMatch(example,/Last observed|2020-|LIVE/);
});
test("hosted API uses exactly one authorized GET and no redirects (fetch mocked, no production contact)",async t=>{
 let count=0;t.mock.method(globalThis,"fetch",async(url,options)=>{
  count++;assert.equal(url,"https://genzcloud.site/api/projects/"+project+"/deployments/"+deployment);
  assert.equal(options.method,"GET");assert.equal(options.redirect,"manual");assert.equal(options.headers.authorization,"Bearer "+fakeToken);
  assert.equal(count,1);return new Response(JSON.stringify(envelope),{status:200,headers:{"Content-Type":"application/json"}});
 });
 const record=await observeDeployment({projectId:project,deploymentId:deployment,token:fakeToken});
 assert.equal(record.status,"live");assert.equal(record.source,"authorized-api");assert.ok(record.observedAt);
 assert.deepEqual(Object.keys(record).sort(),["observedAt","source","status"]);assert.equal(count,1);
 const badge=renderBadge(record);assert.match(badge,/Authorized API/);assert.doesNotMatch(badge,/gzc_cli_|PRIVATE_|example\.invalid|22222222/);
 await assert.rejects(observeDeployment({projectId:project,deploymentId:deployment,token:"ordinary-browser-token"}),BadgeError);
 await assert.rejects(observeDeployment({projectId:project,deploymentId:deployment,token:fakeToken,localApiUrl:origin,localToken:"local-only-fixture"}),BadgeError);
 await assert.rejects(observeDeployment({projectId:project,deploymentId:deployment,localApiUrl:"https://example.invalid",localToken:"local-only-fixture"}),BadgeError);
 assert.equal(count,1);
});
test("actual CLI init and from-result stdin/file never hit network",async()=>{
 const start=requests.length,output=join(dir,"from-result.svg");
 let result=await run(["init","--output",output]);assert.equal(result.code,0);assert.match(await readFile(output,"utf8"),/No observation/);
 result=await run(["from-result","--input","-","--observed-at",observedAt,"--output",output],{input:JSON.stringify(envelope)});assert.equal(result.code,0,result.err);
 const badge=await readFile(output,"utf8");assert.match(badge,/LIVE/);assert.match(badge,/Workflow result/);assert.doesNotMatch(badge,/PRIVATE_|example\.invalid|22222222/);
 const resultFile=join(dir,"trusted.result.json");await writeFile(resultFile,JSON.stringify({...fixture,status:"rolled_back"}));
 result=await run(["from-result","--input",resultFile,"--observed-at",observedAt,"--output",output]);assert.equal(result.code,0,result.err);assert.match(await readFile(output,"utf8"),/ROLLED BACK/);
 const last=await readFile(output,"utf8");result=await run(["from-result","--input","-","--observed-at","not-valid","--output",output],{input:JSON.stringify(envelope)});assert.equal(result.code,1);assert.equal(await readFile(output,"utf8"),last);assert.equal(requests.length,start);
});
test("actual CLI local mock performs one genuine read; never forwards hosted token; badge labeled LOCAL TEST",async()=>{
 mode="live";const output=join(dir,"local.svg"),start=requests.length;
 const result=await run(checkArgs(output));assert.equal(result.code,0,result.err);
 assert.equal(requests.length,start+1);assert.deepEqual(requests.at(-1),{method:"GET",path:"/api/projects/"+project+"/deployments/"+deployment,auth:"Bearer local-only-fixture"});
 const badge=await readFile(output,"utf8");assert.match(badge,/LOCAL TEST \(not production\)/);assert.match(badge,/LIVE/);assert.match(badge,/Last observed /);assert.doesNotMatch(badge,/PRIVATE_|example\.invalid|22222222|local-only-fixture/);assert.doesNotMatch(result.out,/PRIVATE_|22222222|gzc_cli_/);
});
test("real failed and unknown observations are distinguishable, raw unknown values hidden",async()=>{
 const output=join(dir,"states.svg");
 mode="failed";assert.equal((await run(checkArgs(output))).code,0);assert.match(await readFile(output,"utf8"),/FAILED/);
 mode="unknown";assert.equal((await run(checkArgs(output))).code,0);const text=await readFile(output,"utf8");assert.match(text,/UNKNOWN/);assert.doesNotMatch(text,/unfamiliar|PRIVATE_TEST|<script/);
});
test("403, 429, non-JSON, redirect, oversized body and mismatched IDs preserve existing SVG and make no extra requests",async()=>{
 const output=join(dir,"preserved.svg");await run(["init","--output",output]);const prior=await readFile(output,"utf8");
 for(const failure of ["deny","rate","redirect","nonjson","oversize","wrong-id","wrong-project"]){
  mode=failure;const start=requests.length;const outcome=await run(checkArgs(output));assert.equal(outcome.code,1,failure);assert.equal(requests.length,start+1,failure);assert.equal(await readFile(output,"utf8"),prior);assert.doesNotMatch(outcome.err,/PRIVATE_|local-only-fixture|gzc_cli_|11111111|22222222/);
 }
 assert.equal(requests.some(x=>x.path==="/never-requested"),false);
});
test("unsafe URL, missing local token, invalid UUID and invalid output rejected before request",async()=>{
 const output=join(dir,"invalid.svg"),start=requests.length;
 const tokenless=await run(checkArgs(output),{localToken:""});assert.equal(tokenless.code,1);
 const unsafe=checkArgs(output);unsafe[unsafe.indexOf("--local-api-url")+1]="https://example.invalid";assert.equal((await run(unsafe)).code,1);
 const id=checkArgs(output);id[id.indexOf("--deployment")+1]="../admin";assert.equal((await run(id)).code,1);
 const wrong=checkArgs(output);wrong[wrong.indexOf("--output")+1]=join(dir,"unexpected.json");assert.equal((await run(wrong)).code,1);
 assert.equal(requests.length,start);
});
