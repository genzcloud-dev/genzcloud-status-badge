const OFFICIAL_ORIGIN="https://genzcloud.site";
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const SCOPED=/^gzc_cli_[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/;
const MAX_BYTES=4*1024*1024;
const styles={
 live:["LIVE","#176546","#eafff4","#3dd598"],
 queued:["QUEUED","#34475e","#e4edff","#a1b6d0"],
 building:["BUILDING","#174f9f","#eaf4ff","#8ab8ff"],
 deploying:["DEPLOYING","#174f9f","#eaf4ff","#8ab8ff"],
 failed:["FAILED","#962c41","#fff0f2","#ff9bab"],
 canceled:["CANCELED","#7c481a","#fff3d8","#ffc572"],
 rolled_back:["ROLLED BACK","#754c1d","#fff0d8","#ffca85"],
 stopped:["STOPPED","#384657","#eef3ff","#a9b8d2"],
 unknown:["UNKNOWN","#46556b","#eef3ff","#a9b8d2"]
};
const labels={
 "authorized-api":"Authorized API",
 "workflow-result":"Workflow result (provided)",
 "local-test":"LOCAL TEST (not production)",
 unobserved:"No observation"
};
export class BadgeError extends Error{constructor(message){super(message);this.name="BadgeError";}}
function fail(message){throw new BadgeError(message);}
function isObject(value){return value&&typeof value==="object"&&!Array.isArray(value);}
function requireUuid(value,label){if(typeof value!=="string"||!UUID.test(value))fail(label+" must be a UUID.");return value.toLowerCase();}
export function normalizeStatus(value){return typeof value==="string"&&Object.hasOwn(styles,value)?value:"unknown";}
export function escapeXml(value){return String(value).replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&apos;"}[c]));}
function timeValue(value){
 if(typeof value!=="string"||!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{3})?Z$/.test(value))fail("Supply an actual UTC observation time: YYYY-MM-DDTHH:mm:ssZ.");
 const canonical=value.includes(".")?value:value.slice(0,-1)+".000Z";
 const d=new Date(canonical);if(!Number.isFinite(d.getTime())||d.toISOString()!==canonical)fail("Observation time is invalid.");
 if(d.getTime()>Date.now()+300000)fail("Observation time is in the future.");
 return d.toISOString();
}
export function safeObservation({status,source,observedAt}={}){
 if(!Object.hasOwn(labels,source))fail("Unrecognized observation source.");
 if(source==="unobserved"){if(observedAt!==null&&observedAt!==undefined)fail("An unobserved badge cannot have an observation time.");return {status:"unknown",source,observedAt:null};}
 return {status:normalizeStatus(status),source,observedAt:timeValue(observedAt)};
}
function deploymentRecord(result){
 if(!isObject(result))fail("Invalid deployment result.");
 const d=Object.hasOwn(result,"deployment")?result.deployment:result;
 if(!isObject(d)||typeof d.status!=="string")fail("Expected a deployment object with an ID and status.");
 requireUuid(d.id,"Deployment ID");
 if(d.projectId!==undefined&&d.projectId!==null)requireUuid(d.projectId,"Project ID");
 return d;
}
/** Accept an already-observed CLI/SDK result. Its source and timestamp are provided, not verified by this library. */
export function observationFromResult(result,observedAt){
 const deployment=deploymentRecord(result);
 return safeObservation({status:deployment.status,source:"workflow-result",observedAt});
}
function checkedLocalOrigin(value){
 let url;try{url=new URL(value);}catch{fail("Local test URL must be an HTTP loopback origin.");}
 if(url.protocol!=="http:"||!["127.0.0.1","localhost","[::1]"].includes(url.hostname)||url.username||url.password||url.pathname!=="/"||url.search||url.hash)fail("Local test URL must be an HTTP loopback origin.");
 return url.origin;
}
function readToken(token,local){
 if(typeof token!=="string"||token.length>4096||!token.length||!(/^[\x21-\x7e]+$/).test(token))fail(local?"A separate local test token is required.":"An authorized scoped GENZCLOUD session is required in GENZCLOUD_TOKEN.");
 if(!local&&!SCOPED.test(token))fail("Hosted checks require an authorized scoped GENZCLOUD CLI session.");
 return token;
}
async function readBoundedBody(response){
 if(!response.body)fail("API returned an empty response.");
 const length=response.headers.get("content-length");
 if(length&&Number(length)>MAX_BYTES){await response.body.cancel().catch(()=>{});fail("API response exceeded the safe size limit.");}
 let size=0;const parts=[];const reader=response.body.getReader();
 try{
  for(;;){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>MAX_BYTES){await reader.cancel().catch(()=>{});fail("API response exceeded the safe size limit.");}parts.push(Buffer.from(value));}
 }catch(e){if(e instanceof BadgeError)throw e;fail("Could not read API response.");}finally{reader.releaseLock();}
 try{return JSON.parse(Buffer.concat(parts).toString("utf8"));}catch{fail("API returned invalid JSON.");}
}
/** Exactly one explicit read-only request. The raw API response and credentials never leave this function. */
export async function observeDeployment({projectId,deploymentId,token,localApiUrl,localToken}={}){
 const p=requireUuid(projectId,"Project ID"),d=requireUuid(deploymentId,"Deployment ID");
 const local=localApiUrl!==undefined;
 if(local&&token!==undefined)fail("Production tokens are not accepted in local test mode.");
 if(!local&&localToken!==undefined)fail("Local test tokens cannot be used for the hosted API.");
 const origin=local?checkedLocalOrigin(localApiUrl):OFFICIAL_ORIGIN;
 const bearer=readToken(local?localToken:token,local);
 let response;try{
  response=await fetch(origin+"/api/projects/"+p+"/deployments/"+d,{method:"GET",headers:{accept:"application/json",authorization:"Bearer "+bearer,"user-agent":"genzcloud-status-badge/0.1.0"},redirect:"manual",cache:"no-store",signal:AbortSignal.timeout(15000)});
 }catch{fail("Could not reach GENZCLOUD. No badge was updated.");}
 if(response.status!==200){
  await response.body?.cancel().catch(()=>{});
  if(response.status===401)fail("Session missing or expired. No badge was updated.");
  if(response.status===403)fail("Access denied or browser verification required. No badge was updated.");
  if(response.status===429)fail("Rate-limited. Wait before another manual check; no badge was updated.");
  if(response.status>=300&&response.status<400)fail("Unexpected redirect blocked. No badge was updated.");
  fail("API request failed. No badge was updated.");
 }
 if(!response.headers.get("content-type")?.toLowerCase().includes("application/json")){await response.body?.cancel().catch(()=>{});fail("API returned non-JSON; browser verification may be required. No badge was updated.");}
 const result=await readBoundedBody(response);
 if(!isObject(result)||!isObject(result.deployment))fail("API deployment response did not match the public contract.");
 const record=deploymentRecord(result);
 if(requireUuid(record.id,"Deployment ID")!==d||(record.projectId!=null&&requireUuid(record.projectId,"Project ID")!==p))fail("API returned a different deployment. No badge was updated.");
 return safeObservation({status:record.status,source:local?"local-test":"authorized-api",observedAt:new Date().toISOString()});
}
/** Only display-safe fixed labels, normalized states and an ISO UTC observation appear in the SVG. */
export function renderBadge(observation){
 const safe=safeObservation(observation),[status,fill,ink,dot]=styles[safe.status];
 const time=safe.observedAt?safe.observedAt.slice(0,19).replace("T"," ")+" UTC":null;
 const source=labels[safe.source];
 const note=time?"Last observed "+time+" · "+source:"No observation · No API request made";
 const description="GENZCLOUD deployment "+status.toLowerCase()+". "+note+". Deployment state is not live uptime.";
 const width=Math.max(340,Math.ceil(note.length*6.35+28));
 const pill=Math.max(96,status.length*7.2+32),labelX=width-pill/2-10;
 return '<?xml version="1.0" encoding="UTF-8"?>\n'
 +'<svg xmlns="http://www.w3.org/2000/svg" width="'+width+'" height="52" viewBox="0 0 '+width+' 52" role="img" aria-labelledby="title desc">\n'
 +'<title id="title">'+escapeXml("GENZCLOUD deployment · "+status)+'</title>\n'
 +'<desc id="desc">'+escapeXml(description)+'</desc>\n'
 +'<rect x="0.5" y="0.5" width="'+(width-1)+'" height="51" rx="9" fill="#101d33" stroke="#425978"/>\n'
 +'<rect x="11" y="9" width="23" height="23" rx="6" fill="#235bd8"/>\n'
 +'<path d="M17 20.5a4.6 4.6 0 0 1 9.2 0h-3.4m0 0v3.5h5" fill="none" stroke="#fff" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>\n'
 +'<text x="42" y="23" fill="#edf4ff" font-family="Verdana,Arial,sans-serif" font-size="12" font-weight="700">GENZCLOUD deployment</text>\n'
 +'<rect x="'+(width-pill-10)+'" y="9" width="'+pill+'" height="23" rx="5" fill="'+fill+'"/>\n'
 +'<circle cx="'+(width-pill-1)+'" cy="20.5" r="3.5" fill="'+dot+'"/>\n'
 +'<text x="'+(labelX+5)+'" y="24" fill="'+ink+'" text-anchor="middle" font-family="Verdana,Arial,sans-serif" font-size="11" font-weight="700">'+escapeXml(status)+'</text>\n'
 +'<text x="12" y="43" fill="#b9d0ef" font-family="Verdana,Arial,sans-serif" font-size="10">'+escapeXml(note)+'</text>\n'
 +'</svg>\n';
}
