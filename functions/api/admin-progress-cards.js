import { isAuthenticated, json } from "../_lib/auth.js";

const schools = new Set(["primary","l-madhyamik","u-madhyamik"]);
const clean = (v,n=120) => String(v ?? "").trim().slice(0,n);
const norm = v => String(v ?? "").normalize("NFKD").toLowerCase().replace(/[^\p{L}\p{N}]+/gu,"");
const classNorm = v => String(v ?? "").trim().toLowerCase().replace(/^class\s*/,"").replace(/[.\s_-]/g,"");
const terms = ["first","second","annual"];
const termNames = {first:"प्रथम टर्म",second:"द्वितीय टर्म",annual:"वार्षिक"};

function summarizeMarks(list, grades) {
  const rows = Array.isArray(list) ? list : [];
  let max = 0, obtained = 0;
  const subjects = [];
  const warnings = [];
  for (const item of rows) {
    const subject = clean(item?.subject,80);
    if (!subject) { warnings.push("विषय का नाम खाली है"); continue; }
    const key = subject.toUpperCase().replace(/[^A-Z]/g,"");
    if (["ART","PT","M","TOTAL","TOTALS","TOTALSCH","TOTALSCHOLASTIC","TOTALMARKS","MAX","MAXIMUM","OBTAINED"].includes(key)) continue;
    const maxRaw = String(item?.max ?? "").trim();
    const scoreRaw = String(item?.score ?? "").trim();
    if (!maxRaw || !scoreRaw) { warnings.push(subject + ": पूर्णांक या प्राप्तांक अधूरे हैं"); continue; }
    const m = Number(maxRaw), s = Number(scoreRaw);
    if (!Number.isFinite(m) || !Number.isFinite(s) || m <= 0 || s < 0 || s > m) {
      warnings.push(subject + ": अंक अमान्य हैं");
      continue;
    }
    max += m; obtained += s;
    subjects.push({subject,max:m,obtained:s});
  }
  const grade = grades && typeof grades === "object" ? {ART:clean(grades.ART,30),PT:clean(grades.PT,30)} : {};
  return {subjects,totalMax:max,totalObtained:obtained,percentage:max ? Number((obtained/max*100).toFixed(2)) : null,grade,warnings};
}

export async function onRequest({request,env}) {
  if (request.method !== "GET") return json({error:"केवल GET अनुरोध स्वीकार है।"},405,{Allow:"GET"});
  if (!(await isAuthenticated(request,env))) return json({error:"पहले School Office में Admin Login करें।"},401);
  if (!env.SCHOOL_DB) return json({error:"SCHOOL_DB binding उपलब्ध नहीं है।"},503);
  const url = new URL(request.url);
  const school = clean(url.searchParams.get("school"),30);
  const session = clean(url.searchParams.get("session") || "2026-27",20);
  const wantedClass = classNorm(url.searchParams.get("class"));
  const wantedName = norm(url.searchParams.get("student"));
  if (!schools.has(school)) return json({error:"विद्यालय चुनें।"},400);
  if (!wantedClass && !wantedName) return json({error:"कक्षा या विद्यार्थी का नाम आवश्यक है।"},400);
  try {
    const result = await env.SCHOOL_DB.prepare("SELECT admission_no AS admissionNo, payload_json AS payloadJson, updated_at AS updatedAt FROM progress_cards WHERE school_key=? AND session=? ORDER BY admission_no").bind(school,session).all();
    const cards = [];
    for (const row of result.results || []) {
      let payload;
      try { payload = JSON.parse(row.payloadJson || "{}"); } catch { continue; }
      const className = clean(payload.className,30);
      const studentName = clean(payload.studentName,120);
      if (wantedClass && classNorm(className) !== wantedClass) continue;
      if (wantedName && !norm(studentName).includes(wantedName)) continue;
      const marks = payload.marks && typeof payload.marks === "object" ? payload.marks : {};
      const summaries = {};
      for (const term of terms) summaries[term] = summarizeMarks(marks[term],payload.grades?.[term]);
      const allWarnings = terms.flatMap(term => summaries[term].warnings.map(w => termNames[term] + " — " + w));
      cards.push({
        admissionNo:String(row.admissionNo).replace(/^PROFILE:/,""),
        studentName,className,
        fatherName:clean(payload.fatherName,120),
        roll:clean(payload.roll,30),
        examLabel:clean(payload.examLabel,100),
        terms:summaries,
        warnings:allWarnings,
        updatedAt:row.updatedAt
      });
    }
    return json({ok:true,school,session,count:cards.length,cards,source:"SCHOOL_DB.progress_cards",readOnly:true,notice:"यह रिपोर्ट केवल सेव किए गए अंकों को पढ़ती है। कोई अंक या रिकॉर्ड नहीं बदला गया।"});
  } catch (error) {
    console.error("Admin AI progress card read failed",error);
    return json({error:"Progress Card डेटाबेस पढ़ा नहीं जा सका। School Office में जाँचें।"},500);
  }
}
