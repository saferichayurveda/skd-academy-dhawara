import { isAuthenticated, json, originIsSame } from "../_lib/auth.js";

const clean=(value,max=500)=>String(value??"").trim().slice(0,max);
const allowedTypes=new Set(["create_notice_draft"]);

async function ensure(db){
 await db.prepare(`CREATE TABLE IF NOT EXISTS ai_action_requests (
  request_id TEXT PRIMARY KEY,
  action_type TEXT NOT NULL,
  title TEXT NOT NULL,
  payload_json TEXT NOT NULL DEFAULT '{}',
  status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','approved','executed','rejected')),
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  approved_at TEXT,
  executed_at TEXT
 )`).run();
 await db.prepare(`CREATE TABLE IF NOT EXISTS school_notice_drafts (
  draft_id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  body TEXT NOT NULL,
  audience TEXT NOT NULL DEFAULT 'सभी अभिभावक',
  source_request_id TEXT NOT NULL UNIQUE,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
 )`).run();
}

export async function onRequest({request,env}){
 if(!env.SCHOOL_DB)return json({error:"SCHOOL_DB binding उपलब्ध नहीं है।"},503);
 if(!(await isAuthenticated(request,env)))return json({error:"पहले Admin Login करें।"},401);
 try{await ensure(env.SCHOOL_DB);}catch{return json({error:"AI Action database तैयार नहीं हो पाया।"},503);}
 if(request.method==="GET"){
  const rows=await env.SCHOOL_DB.prepare("SELECT request_id,action_type,title,payload_json,status,created_at,approved_at,executed_at FROM ai_action_requests ORDER BY created_at DESC LIMIT 30").all();
  return json({requests:(rows.results||[]).map(r=>({...r,payload:JSON.parse(r.payload_json||"{}")}))});
 }
 if(request.method!=="POST")return json({error:"केवल GET और POST स्वीकार हैं।"},405,{Allow:"GET,POST"});
 if(!originIsSame(request))return json({error:"अनुरोध अस्वीकार किया गया।"},403);
 let body;try{body=await request.json();}catch{return json({error:"सही अनुरोध भेजें।"},400);}
 const action=clean(body.action,30);
 if(action==="propose"){
  const type=clean(body.type,50),title=clean(body.title,160),noticeBody=clean(body.body,6000),audience=clean(body.audience||"सभी अभिभावक",100);
  if(!allowedTypes.has(type))return json({error:"यह AI action अभी अनुमति सूची में नहीं है।"},400);
  if(!title||!noticeBody)return json({error:"नोटिस का शीर्षक और पूरा संदेश आवश्यक है।"},400);
  const id=crypto.randomUUID();
  const payload={body:noticeBody,audience};
  await env.SCHOOL_DB.prepare("INSERT INTO ai_action_requests(request_id,action_type,title,payload_json,status) VALUES(?,?,?,?, 'pending')").bind(id,type,title,JSON.stringify(payload)).run();
  return json({ok:true,request:{request_id:id,action_type:type,title,payload,status:"pending"},message:"प्रस्ताव सेव हुआ है। आपकी स्पष्ट अनुमति के बिना कोई कार्रवाई नहीं होगी।"},201);
 }
 const id=clean(body.request_id,80);
 if(!id)return json({error:"Request ID आवश्यक है।"},400);
 const requestRow=await env.SCHOOL_DB.prepare("SELECT * FROM ai_action_requests WHERE request_id=?").bind(id).first();
 if(!requestRow)return json({error:"यह Action Request नहीं मिला।"},404);
 if(action==="approve"){
  if(requestRow.status!=="pending")return json({error:"केवल pending प्रस्ताव को अनुमति दी जा सकती है।",status:requestRow.status},409);
  await env.SCHOOL_DB.prepare("UPDATE ai_action_requests SET status='approved',approved_at=CURRENT_TIMESTAMP WHERE request_id=? AND status='pending'").bind(id).run();
  return json({ok:true,request_id:id,status:"approved",message:"अनुमति दर्ज हुई। अभी कोई नोटिस प्रकाशित नहीं हुआ है।"});
 }
 if(action==="reject"){
  if(requestRow.status!=="pending")return json({error:"केवल pending प्रस्ताव अस्वीकार किया जा सकता है।"},409);
  await env.SCHOOL_DB.prepare("UPDATE ai_action_requests SET status='rejected' WHERE request_id=? AND status='pending'").bind(id).run();
  return json({ok:true,request_id:id,status:"rejected"});
 }
 if(action==="execute"){
  if(requestRow.status!=="approved")return json({error:"पहले Admin की अनुमति आवश्यक है।",status:requestRow.status},409);
  if(requestRow.action_type!=="create_notice_draft")return json({error:"इस action का execution handler उपलब्ध नहीं है।"},400);
  const payload=JSON.parse(requestRow.payload_json||"{}"),draftId=crypto.randomUUID();
  try{
   await env.SCHOOL_DB.batch([
    env.SCHOOL_DB.prepare("INSERT INTO school_notice_drafts(draft_id,title,body,audience,source_request_id) VALUES(?,?,?,?,?)").bind(draftId,requestRow.title,clean(payload.body,6000),clean(payload.audience||"सभी अभिभावक",100),id),
    env.SCHOOL_DB.prepare("UPDATE ai_action_requests SET status='executed',executed_at=CURRENT_TIMESTAMP WHERE request_id=? AND status='approved'").bind(id)
   ]);
  }catch{return json({error:"नोटिस ड्राफ्ट सेव नहीं हो पाया। कृपया स्थिति जाँचें।"},500);}
  return json({ok:true,request_id:id,status:"executed",draft_id:draftId,message:"नोटिस ड्राफ्ट सेव हुआ है। यह वेबसाइट पर प्रकाशित या अभिभावकों को भेजा नहीं गया है।"});
 }
 return json({error:"अमान्य action है।"},400);
}
