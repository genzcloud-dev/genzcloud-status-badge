#!/usr/bin/env node
import {parseArgs} from "node:util";
import {createReadStream} from "node:fs";
import {stat,writeFile,rename,unlink} from "node:fs/promises";
import {basename,dirname,resolve} from "node:path";
import {randomUUID} from "node:crypto";
import {BadgeError,observeDeployment,observationFromResult,renderBadge,renderDiscordPayload,sendDiscord,validateDiscordWebhookUrl} from "./index.mjs";
const VERSION="0.2.0",MAX_BYTES=4*1024*1024;
const help =
"GENZCLOUD Status Badge "+VERSION+"\n\n"+
"Generate a static deployment-status SVG with a visible last observation time.\n"+
"Nothing polls automatically; GitHub image views never call the GENZCLOUD API.\n\n"+
"Usage:\n"+
"  genzcloud-status-badge init --output status.svg --discord-json status.discord.json\n"+
"  genzcloud-status-badge check --project PROJECT_UUID --deployment DEPLOYMENT_UUID --output status.svg\n"+
"  genzcloud-status-badge from-result --input FILE_OR_DASH --observed-at <UTC_ISO_TIME> --output status.svg\n\n"+
"check performs one authorized read on demand. GENZCLOUD_TOKEN must be an authorized scoped session.\n"+
"Do not run a check during hosting pause, idle, cooldown or if it would wake the machine.\n"+
"from-result uses an already obtained trusted CLI/SDK JSON result; '-' reads private stdin.\n"+
"init creates Unknown (no observation) and makes no request.\n\n"+
"Use --discord-json FILE.json to export a sanitized embed without sending it.\n"+
"Use --send-discord explicitly with check/from-result to notify an official Discord webhook.\n"+
"Set GENZCLOUD_DISCORD_WEBHOOK_URL privately in the environment, never in command arguments.\n"+
"No Discord send occurs without the flag. Local tests and unobserved badges cannot be sent.\n\n"+
"Flags: --help, --version\n";
const options={help:{type:"boolean",short:"h"},version:{type:"boolean",short:"v"},project:{type:"string"},deployment:{type:"string"},output:{type:"string"},input:{type:"string"},"observed-at":{type:"string"},"local-api-url":{type:"string"},"discord-json":{type:"string"},"send-discord":{type:"boolean"}};
function fail(message){throw new BadgeError(message);}
function need(values,key){const v=values[key];if(typeof v!=="string"||!v.trim())fail("Missing --"+key+".");return v;}
function checkAllowed(values,allowed){for(const key of Object.keys(values))if(!allowed.includes(key))fail("Flag is not supported for this command: --"+key+".");}
async function readInput(input){
 let stream;
 if(input==="-")stream=process.stdin;
 else{
   let info;try{info=await stat(input);}catch{fail("Could not read the private result file.");}
   if(!info.isFile()||info.size>MAX_BYTES)fail("Result must be a regular file within the safe size limit.");
   stream=createReadStream(input);
 }
 const chunks=[];let size=0;
 try{for await(const chunk of stream){const data=Buffer.isBuffer(chunk)?chunk:Buffer.from(chunk);size+=data.length;if(size>MAX_BYTES){stream.destroy();fail("Result exceeded the safe size limit.");}chunks.push(data);}}
 catch(e){if(e instanceof BadgeError)throw e;fail("Could not read the private result.");}
 try{return JSON.parse(Buffer.concat(chunks).toString("utf8"));}catch{fail("Invalid result JSON. Previous badge was left unchanged.");}
}
async function writeOutput(output,content,label){
 const target=resolve(output);
 const temp=resolve(dirname(target),"."+basename(target)+"."+randomUUID()+".tmp");
 try{await writeFile(temp,content,{encoding:"utf8",flag:"wx",mode:0o644});await rename(temp,target);}
 catch{fail("Could not write the "+label+" file. Its previous version was left unchanged.");}
 finally{await unlink(temp).catch(()=>{});}
}
async function main(){
 let parsed;try{parsed=parseArgs({args:process.argv.slice(2),options,allowPositionals:true,strict:true});}catch{fail("Invalid command or options. Run --help.");}
 const {values,positionals}=parsed;
 if(values.version){console.log(VERSION);return;}
 if(values.help||!positionals.length){console.log(help);return;}
 if(positionals.length!==1)fail("Choose exactly one command. Run --help.");
 const command=positionals[0];let observed,allowed;
 if(command==="init")allowed=["output","discord-json"];
 else if(command==="check")allowed=["project","deployment","output","local-api-url","discord-json","send-discord"];
 else if(command==="from-result")allowed=["input","observed-at","output","discord-json","send-discord"];
 else fail("Unknown command. Run --help.");
 checkAllowed(values,allowed);
 const output=values.output!==undefined?need(values,"output"):undefined,discordJson=values["discord-json"]!==undefined?need(values,"discord-json"):undefined,send=values["send-discord"]===true;
 if(!output&&!discordJson&&!send)fail("Choose --output, --discord-json or explicit --send-discord.");
 if(output&&!/\.svg$/i.test(output))fail("Choose an .svg output file.");
 if(discordJson&&!/\.json$/i.test(discordJson))fail("Choose a .json Discord export file.");
 const webhookUrl=send?process.env.GENZCLOUD_DISCORD_WEBHOOK_URL:undefined;
 if(send){if(values["local-api-url"]!==undefined)fail("Discord sends are not allowed in local test mode.");validateDiscordWebhookUrl(webhookUrl);}
 if(command==="init")observed={status:"unknown",source:"unobserved",observedAt:null};
 if(command==="from-result"){const observedAt=need(values,"observed-at");observed=observationFromResult(await readInput(need(values,"input")),observedAt);}
 if(command==="check"){
  const projectId=need(values,"project"),deploymentId=need(values,"deployment");
  if(values["local-api-url"]!==undefined){
   observed=await observeDeployment({projectId,deploymentId,localApiUrl:need(values,"local-api-url"),localToken:process.env.GENZCLOUD_LOCAL_TOKEN});
  }else observed=await observeDeployment({projectId,deploymentId,token:process.env.GENZCLOUD_TOKEN});
 }
 if(output){await writeOutput(output,renderBadge(observed),"SVG");console.log("Static SVG written. Display state: "+observed.status+". Source: "+observed.source+".");}
 if(discordJson){await writeOutput(discordJson,JSON.stringify(renderDiscordPayload(observed),null,2)+"\n","Discord JSON");console.log("Discord JSON written. Nothing was sent by the export.");}
 if(send){await sendDiscord(observed,{webhookUrl});console.log("Discord confirmed webhook acceptance.");}
}
main().catch(err=>{console.error(err instanceof BadgeError?err.message:"Badge generation failed. No sensitive details were printed.");process.exitCode=1;});
