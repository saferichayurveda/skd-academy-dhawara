import { isAuthenticated, json, originIsSame } from "../_lib/auth.js";

const clean=(v,n=500)=>String(v??"").trim().slice(0,n);
const rupees=v=>Number.isFinite(Number(v))?Math.max(0,Math.round(Number(v))):0;

async function ensure(db){
 await db.prepare(`CREATE TABLE IF NOT EXISTS student_fee_register (
  admission_no TEXT PRIMARY KEY,
  fee_data TEXT NOT NULL DEFAULT '{}',
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
 )`).run();
}

export async function onRequest({request,env}){
 if(!env.SCHOOL_DB)return json({error:"SCHOOL_DB database binding नहीं है।"},503);
 if(!(await isAuthenticated(request,env)))return json({error:"पहले School Office में Admin Login करें।"},401);
 try{
  await ensure(env.SCHOOL_DB);
  if(request.method==="GET"){
   const [students,fees,payments]=await Promise.all([
    env.SCHOOL_DB.prepare("SELECT s.id, s.admission_no AS admissionNo, s.student_name AS studentName, s.father_name AS fatherName, s.mobile_number AS mobileNumber, s.class_name AS className, s.total_fee AS totalFee FROM students s ORDER BY s.admission_no LIMIT 1000").all(),
    env.SCHOOL_DB.prepare("SELECT admission_no AS admissionNo,fee_data AS feeData,updated_at AS updatedAt FROM student_fee_register").all(),
    env.SCHOOL_DB.prepare("SELECT p.id,p.receipt_no AS receiptNo,s.admission_no AS admissionNo,s.student_name AS studentName,s.father_name AS fatherName,s.class_name AS className,p.amount AS paidFee,p.payment_date AS paymentDate,p.payment_mode AS paymentMode,p.remarks FROM payments p JOIN students s ON s.id=p.student_id ORDER BY p.payment_date DESC,p.id DESC LIMIT 5000").all()
   ]);
   const feeMap=new Map((fees.results||[]).map(x=>[x.admissionNo,x]));
   const history=(payments.results||[]);
   const paidMap=new Map();
   for(const p of history){const v=paidMap.get(p.admissionNo)||{totalPaid:0,latestReceiptNo:p.receiptNo,latestReceiptDate:p.paymentDate};v.totalPaid+=Number(p.paidFee)||0;if(!v.latestReceiptNo){v.latestReceiptNo=p.receiptNo;v.latestReceiptDate=p.paymentDate}paidMap.set(p.admissionNo,v)}
   return json({students:(students.results||[]).map(s=>{const f=feeMap.get(s.admissionNo);let feeData={};try{feeData=JSON.parse(f?.feeData||"{}")}catch{}return {...s,feeData,updatedAt:f?.updatedAt||null,...(paidMap.get(s.admissionNo)||{totalPaid:0,latestReceiptNo:"",latestReceiptDate:""})}}),payments:history});
  }
  if(request.method!=="POST")return json({error:"Method not allowed"},405,{Allow:"GET,POST"});
  if(!originIsSame(request))return json({error:"अनुरोध अस्वीकार किया गया।"},403);
  const body=await request.json(),action=clean(body.action,30);
  if(action==="save"){
   const admissionNo=clean(body.admissionNo,40),row=body.row||{};
   const studentName=clean(row["Student Name"],120),fatherName=clean(row["Father's Name"],120);
   const className=clean(row["Class"],40),mobile=clean(row["Mobile Number"],10);
   if(!admissionNo||!studentName||!className)return json({error:"Admission No., विद्यार्थी का नाम और Class आवश्यक हैं।"},400);
   if(mobile&&!/^[0-9]{10}$/.test(mobile))return json({error:"मोबाइल नंबर खाली छोड़ें या 10 अंक सही भरें।"},400);
   const exists=await env.SCHOOL_DB.prepare("SELECT id FROM students WHERE admission_no=?").bind(admissionNo).first();
   if(!exists)return json({error:"यह Admission No. School Office में नहीं मिला। पहले विद्यार्थी को School Office में सेव करें।"},404);
   const total=rupees(row["Total Fee (Including Exam & Transport)"]??row["Total Charges"]);
   const feeData=JSON.stringify(row);
   if(feeData.length>30000)return json({error:"इस विद्यार्थी की फीस शीट बहुत बड़ी है।"},413);
   await env.SCHOOL_DB.prepare("UPDATE students SET student_name=?,father_name=?,mobile_number=?,class_name=?,total_fee=? WHERE admission_no=?")
    .bind(studentName,fatherName,mobile,className,total,admissionNo).run();
   await env.SCHOOL_DB.prepare("INSERT INTO student_fee_register(admission_no,fee_data,updated_at) VALUES(?,?,CURRENT_TIMESTAMP) ON CONFLICT(admission_no) DO UPDATE SET fee_data=excluded.fee_data,updated_at=CURRENT_TIMESTAMP")
    .bind(admissionNo,feeData).run();
   await env.SCHOOL_DB.prepare("UPDATE student_profiles SET student_name=?,father_name=?,mobile_number=?,class_name=?,total_fee=?,updated_at=CURRENT_TIMESTAMP WHERE admission_no=?")
    .bind(studentName,fatherName,mobile,className,total,admissionNo).run().catch(()=>{});
   return json({ok:true,saved:true,admissionNo,totalFee:total});
  }
  return json({error:"अज्ञात कार्य।"},400);
 }catch(e){console.error("Student fee register error",e);return json({error:"फीस रजिस्टर सेव नहीं हुआ। Database/API configuration जाँचें।"},500)}
}
