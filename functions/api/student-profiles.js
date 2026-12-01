import { isAuthenticated, json, originIsSame } from "../_lib/auth.js";

const clean=(v,n=300)=>String(v??"").trim().slice(0,n);
const schools={"primary":"S. K. D. Prathmik Vidyalaya","l-madhyamik":"S. K. D. L. Madhyamik Vidyalaya","u-madhyamik":"S. K. D. U. Madhyamik Vidyalaya"};
async function ensure(db){
 await db.prepare(`CREATE TABLE IF NOT EXISTS parent_fee_status (profile_id TEXT PRIMARY KEY, school_key TEXT NOT NULL, fee_status TEXT NOT NULL DEFAULT 'unpaid' CHECK(fee_status IN ('paid','unpaid')), updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP)`).run();
 await db.prepare(`CREATE TABLE IF NOT EXISTS student_profiles (
 profile_id TEXT PRIMARY KEY, school_key TEXT NOT NULL, admission_no TEXT NOT NULL DEFAULT '',
 student_name TEXT NOT NULL, father_name TEXT NOT NULL DEFAULT '', mother_name TEXT NOT NULL DEFAULT '',
 dob TEXT NOT NULL DEFAULT '', class_name TEXT NOT NULL DEFAULT '', pen TEXT NOT NULL DEFAULT '',
 mobile_number TEXT NOT NULL DEFAULT '', total_fee INTEGER NOT NULL DEFAULT 0,
 marks_json TEXT NOT NULL DEFAULT '{}', source_row INTEGER, updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
 UNIQUE(school_key,profile_id))`).run();
}
export async function onRequest({request,env}){
 if(!env.SCHOOL_DB)return json({error:"SCHOOL_DB database binding नहीं है।"},503);
 if(!(await isAuthenticated(request,env)))return json({error:"पहले School Office में Admin Login करें।"},401);
 try{
  await ensure(env.SCHOOL_DB);
  if(request.method==="GET"){
   const u=new URL(request.url),school=clean(u.searchParams.get("school"),30);
   if(school&&!schools[school])return json({error:"सही विद्यालय चुनें।"},400);
   const q=school?await env.SCHOOL_DB.prepare("SELECT s.*,COALESCE(f.fee_status,'unpaid') AS fee_status FROM student_profiles s LEFT JOIN parent_fee_status f ON f.profile_id=s.profile_id AND f.school_key=s.school_key WHERE s.school_key=? ORDER BY s.class_name,s.student_name").bind(school).all():await env.SCHOOL_DB.prepare("SELECT s.*,COALESCE(f.fee_status,'unpaid') AS fee_status FROM student_profiles s LEFT JOIN parent_fee_status f ON f.profile_id=s.profile_id AND f.school_key=s.school_key ORDER BY s.school_key,s.class_name,s.student_name").all();
   return json({students:(q.results||[]).map(r=>({...r,marks:JSON.parse(r.marks_json||"{}")}))});
  }
  if(request.method!=="POST")return json({error:"Method not allowed"},405,{Allow:"GET,POST"});
  if(!originIsSame(request))return json({error:"अनुरोध अस्वीकार किया गया।"},403);
  const body=await request.json(), action=clean(body.action,30);
  if(action==="import"){
   if(!Array.isArray(body.students)||body.students.length<1||body.students.length>200)return json({error:"एक बार में 1 से 200 विद्यार्थी आयात करें।"},400);
   const seen=new Set(),seenAdmissions=new Set(),stmts=[],officeStmts=[];
   for(let i=0;i<body.students.length;i++){
    const s=body.students[i]||{},school=clean(s.schoolKey,30),id=clean(s.profileId,100),name=clean(s.studentName,120),cls=clean(s.className,30);
    if(!schools[school]||!id||!name||!cls)return json({error:"पंक्ति "+(i+1)+" में विद्यालय, विद्यार्थी नाम या कक्षा अधूरी है। कोई रिकॉर्ड सेव नहीं हुआ।"},400);
    const key=school+"|"+id;if(seen.has(key))return json({error:"डुप्लीकेट प्रोफ़ाइल ID: "+id},400);seen.add(key);
    const rawAdmission=clean(s.admissionNo,40);
    const admissionNo=rawAdmission||("TEMP-"+id.replace(/[^A-Za-z0-9-]/g,"").slice(0,32));
    if(seenAdmissions.has(admissionNo))return json({error:"CSV में Admission No. "+admissionNo+" दो बार है।"},400);seenAdmissions.add(admissionNo);
    const marks=JSON.stringify(s.marks||{});if(marks.length>12000)return json({error:"विद्यार्थी "+name+" के अंकों का डेटा बहुत बड़ा है।"},413);
    stmts.push(env.SCHOOL_DB.prepare(`INSERT INTO student_profiles(profile_id,school_key,admission_no,student_name,father_name,mother_name,dob,class_name,pen,mobile_number,total_fee,marks_json,source_row,updated_at)
     VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,CURRENT_TIMESTAMP)
     ON CONFLICT(profile_id) DO UPDATE SET school_key=excluded.school_key,admission_no=excluded.admission_no,student_name=excluded.student_name,father_name=excluded.father_name,mother_name=excluded.mother_name,dob=excluded.dob,class_name=excluded.class_name,pen=excluded.pen,mobile_number=excluded.mobile_number,total_fee=excluded.total_fee,marks_json=excluded.marks_json,source_row=excluded.source_row,updated_at=CURRENT_TIMESTAMP`)
     .bind(id,school,admissionNo,name,clean(s.fatherName,120),clean(s.motherName,120),clean(s.dob,30),cls,clean(s.pen,50),clean(s.mobileNumber,10),Math.max(0,Number(s.totalFee)||0),marks,Number(s.sourceRow)||null));
    const mobile=clean(s.mobileNumber,10);
    officeStmts.push(env.SCHOOL_DB.prepare("INSERT INTO students (admission_no, student_name, father_name, mobile_number, class_name, total_fee) VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT(admission_no) DO UPDATE SET student_name=excluded.student_name, father_name=excluded.father_name, mobile_number=excluded.mobile_number, class_name=excluded.class_name, total_fee=excluded.total_fee").bind(admissionNo,name,clean(s.fatherName,120),/^[0-9]{10}$/.test(mobile)?mobile:"",cls,Math.max(0,Number(s.totalFee)||0)));
   }
   await env.SCHOOL_DB.batch(stmts);
   await env.SCHOOL_DB.batch(officeStmts);
   return json({ok:true,imported:stmts.length,schoolOfficeImported:officeStmts.length});
  }
  if(action==="update_admission_no"){
   const id=clean(body.profileId,100),school=clean(body.schoolKey,30),newNo=clean(body.admissionNo,40);
   if(!id||!schools[school]||!newNo)return json({error:"सही Admission Number भरें।"},400);
   const current=await env.SCHOOL_DB.prepare("SELECT admission_no FROM student_profiles WHERE profile_id=? AND school_key=?").bind(id,school).first();
   if(!current)return json({error:"विद्यार्थी रिकॉर्ड नहीं मिला।"},404);
   const oldNo=clean(current.admission_no,40);
   if(oldNo===newNo)return json({ok:true,saved:true,unchanged:true});
   const duplicateProfile=await env.SCHOOL_DB.prepare("SELECT profile_id FROM student_profiles WHERE school_key=? AND admission_no=? AND profile_id<>? LIMIT 1").bind(school,newNo,id).first();
   if(duplicateProfile)return json({error:"यह Admission Number इसी विद्यालय के दूसरे विद्यार्थी को दिया गया है।"},409);
   const duplicateOffice=await env.SCHOOL_DB.prepare("SELECT admission_no FROM students WHERE admission_no=? AND admission_no<>? LIMIT 1").bind(newNo,oldNo).first();
   if(duplicateOffice)return json({error:"यह Admission Number School Office में पहले से मौजूद है।"},409);
   const officeRow=await env.SCHOOL_DB.prepare("SELECT admission_no FROM students WHERE admission_no=?").bind(oldNo).first();
   if(officeRow){const officeUpdate=await env.SCHOOL_DB.prepare("UPDATE students SET admission_no=? WHERE admission_no=?").bind(newNo,oldNo).run();if(!(officeUpdate.meta?.changes))return json({error:"School Office में Admission Number अपडेट नहीं हुआ।"},409)}
   const updated=await env.SCHOOL_DB.prepare("UPDATE student_profiles SET admission_no=?,updated_at=CURRENT_TIMESTAMP WHERE profile_id=? AND school_key=?").bind(newNo,id,school).run();
   if(!(updated.meta?.changes))return json({error:"विद्यार्थी Admission Number अपडेट नहीं हुआ।"},409);
   const profile=await env.SCHOOL_DB.prepare("SELECT student_name,father_name,mobile_number,class_name,total_fee FROM student_profiles WHERE profile_id=? AND school_key=?").bind(id,school).first();
   if(!profile)return json({error:"विद्यार्थी प्रोफ़ाइल सेव हुई, लेकिन School Office रिकॉर्ड नहीं मिला।"},500);
   await env.SCHOOL_DB.prepare("INSERT INTO students (admission_no,student_name,father_name,mobile_number,class_name,total_fee) VALUES (?,?,?,?,?,?) ON CONFLICT(admission_no) DO UPDATE SET student_name=excluded.student_name,father_name=excluded.father_name,mobile_number=excluded.mobile_number,class_name=excluded.class_name,total_fee=excluded.total_fee")
    .bind(newNo,profile.student_name,profile.father_name,profile.mobile_number,profile.class_name,profile.total_fee).run();
   return json({ok:true,saved:true,admissionNo:newNo,schoolOfficeSynced:true});
  }
  if(action==="assign_admission_numbers"){
   const startNo=Number(body.startNumber||101),expected=Number(body.expectedCount||88);
   if(!Number.isInteger(startNo)||startNo<1||!Number.isInteger(expected)||expected<1||expected>200)return json({error:"Admission range के लिए सही संख्या दें।"},400);
   const all=await env.SCHOOL_DB.prepare("SELECT profile_id,school_key,admission_no,student_name,father_name,mobile_number,class_name,total_fee,source_row FROM student_profiles ORDER BY CASE WHEN source_row IS NULL THEN 1 ELSE 0 END, source_row, school_key, profile_id").all();
   const rows=all.results||[];
   if(rows.length!==expected)return json({error:"डेटाबेस में कुल "+rows.length+" विद्यार्थी हैं; "+expected+" अपेक्षित थे। कोई बदलाव नहीं किया गया।"},409);
   const lastNo=startNo+expected-1,allowed=new Set(Array.from({length:expected},(_,i)=>String(startNo+i)));
   const used=new Set();
   for(const r of rows){const n=clean(r.admission_no,40);if(n&&!/^TEMP-/i.test(n)){if(!allowed.has(n))return json({error:"एक विद्यार्थी का पहले से सेव Admission No. "+n+" है, जो निर्धारित "+startNo+"–"+lastNo+" सीमा में नहीं है। कोई बदलाव नहीं किया गया।"},409);if(used.has(n))return json({error:"Admission No. "+n+" दो विद्यार्थियों को मिला हुआ है। कोई बदलाव नहीं किया गया।"},409);used.add(n)}}
   const missing=Array.from({length:expected},(_,i)=>String(startNo+i)).filter(n=>!used.has(n));
   let next=0;const plan=rows.map(r=>{const old=clean(r.admission_no,40);const n=old&&!/^TEMP-/i.test(old)?old:missing[next++];return {...r,oldNo:old,newNo:n}});
   const targetNos=plan.map(r=>r.newNo);
   const existing=await env.SCHOOL_DB.prepare("SELECT admission_no,student_name FROM students WHERE admission_no IN ("+targetNos.map(()=>"?").join(",")+")").bind(...targetNos).all();
   const profileByNo=new Map(plan.map(r=>[r.newNo,r]));
   for(const s of existing.results||[]){const p=profileByNo.get(s.admission_no);if(!p||String(s.student_name||"").trim()!==String(p.student_name||"").trim())return json({error:"Admission No. "+s.admission_no+" किसी दूसरे School Office रिकॉर्ड में मौजूद है। कोई बदलाव नहीं किया गया।"},409)}
   const stmts=[];
   for(const r of plan){
    if(r.oldNo!==r.newNo)stmts.push(env.SCHOOL_DB.prepare("UPDATE student_profiles SET admission_no=?,updated_at=CURRENT_TIMESTAMP WHERE profile_id=? AND school_key=?").bind(r.newNo,r.profile_id,r.school_key));
    if(r.oldNo&&r.oldNo!==r.newNo)stmts.push(env.SCHOOL_DB.prepare("UPDATE students SET admission_no=? WHERE admission_no=?").bind(r.newNo,r.oldNo));
    stmts.push(env.SCHOOL_DB.prepare("INSERT INTO students (admission_no,student_name,father_name,mobile_number,class_name,total_fee) VALUES (?,?,?,?,?,?) ON CONFLICT(admission_no) DO UPDATE SET student_name=excluded.student_name,father_name=excluded.father_name,mobile_number=excluded.mobile_number,class_name=excluded.class_name,total_fee=excluded.total_fee").bind(r.newNo,r.student_name,r.father_name,r.mobile_number,r.class_name,r.total_fee));
   }
   await env.SCHOOL_DB.batch(stmts);
   return json({ok:true,assigned:rows.length,firstAdmissionNo:startNo,lastAdmissionNo:lastNo,preserved:used.size,filled:missing.length,syncedToSchoolOffice:rows.length});
  }
  if(action==="update_mobile"){
   const id=clean(body.profileId,100),school=clean(body.schoolKey,30),mobile=clean(body.mobileNumber,10);
   if(!id||!schools[school]||(mobile&&!/^[0-9]{10}$/.test(mobile)))return json({error:"मोबाइल नंबर खाली छोड़ें या 10 अंक सही भरें।"},400);
   const result=await env.SCHOOL_DB.prepare("UPDATE student_profiles SET mobile_number=?,updated_at=CURRENT_TIMESTAMP WHERE profile_id=? AND school_key=?").bind(mobile,id,school).run();
   if(!(result.meta?.changes))return json({error:"विद्यार्थी रिकॉर्ड नहीं मिला।"},404);
   await env.SCHOOL_DB.prepare("UPDATE students SET mobile_number=? WHERE admission_no=(SELECT admission_no FROM student_profiles WHERE profile_id=? AND school_key=?)").bind(mobile,id,school).run();
   return json({ok:true,saved:true});
  }
  if(action==="edit"){
   const id=clean(body.profileId,100),school=clean(body.schoolKey,30),s=body.student||{};
   if(!id||!schools[school]||!clean(s.studentName,120)||!clean(s.className,30))return json({error:"नाम और कक्षा आवश्यक हैं।"},400);
   const result=await env.SCHOOL_DB.prepare(`UPDATE student_profiles SET admission_no=?,student_name=?,father_name=?,mother_name=?,dob=?,class_name=?,pen=?,mobile_number=?,total_fee=?,marks_json=?,updated_at=CURRENT_TIMESTAMP WHERE profile_id=? AND school_key=?`)
    .bind(clean(s.admissionNo,40),clean(s.studentName,120),clean(s.fatherName,120),clean(s.motherName,120),clean(s.dob,30),clean(s.className,30),clean(s.pen,50),clean(s.mobileNumber,10),Math.max(0,Number(s.totalFee)||0),JSON.stringify(s.marks||{}),id,school).run();
   if(!(result.meta?.changes))return json({error:"रिकॉर्ड नहीं मिला।"},404);return json({ok:true,saved:true});
  }
  return json({error:"अज्ञात कार्य।"},400);
 }catch(e){console.error("Student profile import error",e);return json({error:"डेटा सेव नहीं हुआ। Database/API configuration जाँचें।"},500)}
}