import { isAuthenticated, json, originIsSame } from "../_lib/auth.js";

const today = () => new Date().toISOString().slice(0, 10);
const clean = (value, max = 160) => String(value ?? "").trim().slice(0, max);
const rupees = (value) => Number.isFinite(Number(value)) ? Math.max(0, Math.round(Number(value))) : 0;

async function loadData(db) {
  await db.prepare("CREATE TABLE IF NOT EXISTS school_fee_status (admission_no TEXT PRIMARY KEY, fee_status TEXT NOT NULL DEFAULT 'unpaid' CHECK(fee_status IN ('paid','unpaid')), updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP)").run();
  const [students, payments, attendance] = await Promise.all([
    db.prepare("SELECT s.admission_no AS admissionNo, s.student_name AS studentName, s.father_name AS fatherName, s.mobile_number AS mobileNumber, s.class_name AS className, s.total_fee AS totalFee, COALESCE(SUM(p.amount),0) AS paidFee, COALESCE(fs.fee_status,'unpaid') AS feeStatus FROM students s LEFT JOIN payments p ON p.student_id=s.id LEFT JOIN school_fee_status fs ON fs.admission_no=s.admission_no GROUP BY s.admission_no ORDER BY s.admission_no LIMIT 1000").all(),
    db.prepare("SELECT p.id, p.receipt_no AS receiptNo, s.admission_no AS admissionNo, s.student_name AS studentName, s.father_name AS fatherName, s.mobile_number AS mobileNumber, s.class_name AS className, s.total_fee AS totalFee, p.amount AS paidFee, SUM(p.amount) OVER (PARTITION BY p.student_id ORDER BY p.id ROWS BETWEEN UNBOUNDED PRECEDING AND CURRENT ROW) AS cumulativePaidFee, p.payment_date AS paymentDate, p.payment_mode AS paymentMode, p.remarks FROM payments p JOIN students s ON s.id=p.student_id ORDER BY p.id DESC LIMIT 1000").all(),
    db.prepare("SELECT id, staff_name AS staffName, attendance_date AS attendanceDate, status FROM staff_attendance ORDER BY attendance_date DESC, staff_name LIMIT 2000").all()
  ]);
  return { students: students.results || [], payments: payments.results || [], attendance: attendance.results || [] };
}

export async function onRequest({ request, env }) {
  if (!env.SCHOOL_DB) return json({ error: "School management database अभी configure नहीं है। Cloudflare में SCHOOL_DB D1 binding जोड़ें।" }, 503);
  if (!(await isAuthenticated(request, env))) return json({ error: "कृपया School Admin Login करें।" }, 401);

  if (request.method === "GET") {
    try { return json(await loadData(env.SCHOOL_DB)); }
    catch (error) { console.error("School Office GET database error:", error); return json({ error: "डेटा पढ़ने में समस्या हुई।", detail: String(error?.message || error).slice(0, 240) }, 500); }
  }
  if (request.method !== "POST") return json({ error: "Method not allowed" }, 405, { Allow: "GET, POST" });
  if (!originIsSame(request)) return json({ error: "अनुरोध अस्वीकार किया गया।" }, 403);

  let body;
  try { body = await request.json(); } catch { return json({ error: "सही अनुरोध भेजें।" }, 400); }
  const action = clean(body.action, 40);

  try {
    if (action === "update_admission_no") {
      const oldAdmissionNo = clean(body.oldAdmissionNo, 40);
      const newAdmissionNo = clean(body.newAdmissionNo, 40);
      if (!oldAdmissionNo || !newAdmissionNo) return json({ error: "पुराना और नया Admission No. दोनों भरें।" }, 400);
      if (oldAdmissionNo === newAdmissionNo) return json({ ok: true, unchanged: true }, 200);
      const student = await env.SCHOOL_DB.prepare("SELECT id FROM students WHERE admission_no=?").bind(oldAdmissionNo).first();
      if (!student) return json({ error: "पुराना Admission No. रिकॉर्ड में नहीं मिला।" }, 404);
      const duplicate = await env.SCHOOL_DB.prepare("SELECT id FROM students WHERE admission_no=?").bind(newAdmissionNo).first();
      if (duplicate) return json({ error: "यह नया Admission No. किसी दूसरे विद्यार्थी को पहले से दिया गया है।" }, 409);
      const fee = await env.SCHOOL_DB.prepare("SELECT fee_status FROM school_fee_status WHERE admission_no=?").bind(oldAdmissionNo).first();
      await env.SCHOOL_DB.prepare("UPDATE students SET admission_no=? WHERE id=?").bind(newAdmissionNo, student.id).run();
      if (fee) {
        await env.SCHOOL_DB.prepare("INSERT INTO school_fee_status (admission_no, fee_status, updated_at) VALUES (?, ?, CURRENT_TIMESTAMP) ON CONFLICT(admission_no) DO UPDATE SET fee_status=excluded.fee_status, updated_at=CURRENT_TIMESTAMP").bind(newAdmissionNo, fee.fee_status).run();
        await env.SCHOOL_DB.prepare("DELETE FROM school_fee_status WHERE admission_no=?").bind(oldAdmissionNo).run();
      }
      return json({ ok: true, admissionNo: newAdmissionNo }, 200);
    }

    if (action === "save_fee_status") {
      const admissionNo = clean(body.admissionNo, 40);
      const feeStatus = clean(body.feeStatus, 10);
      if (!admissionNo || !["paid", "unpaid"].includes(feeStatus)) return json({ error: "विद्यार्थी और सही फीस स्थिति चुनें।" }, 400);
      const student = await env.SCHOOL_DB.prepare("SELECT admission_no FROM students WHERE admission_no=?").bind(admissionNo).first();
      if (!student) return json({ error: "विद्यार्थी रिकॉर्ड नहीं मिला।" }, 404);
      await env.SCHOOL_DB.prepare("INSERT INTO school_fee_status (admission_no, fee_status, updated_at) VALUES (?, ?, CURRENT_TIMESTAMP) ON CONFLICT(admission_no) DO UPDATE SET fee_status=excluded.fee_status, updated_at=CURRENT_TIMESTAMP").bind(admissionNo, feeStatus).run();
      return json({ ok: true, feeStatus }, 200);
    }

    if (action === "save_student") {
      const admissionNo = clean(body.admissionNo, 40);
      const studentName = clean(body.studentName, 120);
      const fatherName = clean(body.fatherName, 120);
      const mobileNumber = clean(body.mobileNumber, 10);
      const className = clean(body.className, 40);
      const totalFee = rupees(body.totalFee);
      if (!admissionNo || !studentName || !className || !/^[0-9]{10}$/.test(mobileNumber)) return json({ error: "Admission No., विद्यार्थी का नाम, Class और 10 अंकों का मोबाइल नंबर सही भरें।" }, 400);
      await env.SCHOOL_DB.prepare("INSERT INTO students (admission_no, student_name, father_name, mobile_number, class_name, total_fee) VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT(admission_no) DO UPDATE SET student_name=excluded.student_name, father_name=excluded.father_name, mobile_number=excluded.mobile_number, class_name=excluded.class_name, total_fee=excluded.total_fee")
        .bind(admissionNo, studentName, fatherName, mobileNumber, className, totalFee).run();
      return json({ ok: true }, 201);
    }

    if (action === "delete_student") {
      const admissionNo = clean(body.admissionNo, 40);
      if (!admissionNo) return json({ error: "Admission No. सही नहीं है।" }, 400);
      const student = await env.SCHOOL_DB.prepare("SELECT id FROM students WHERE admission_no=?").bind(admissionNo).first();
      if (!student) return json({ error: "विद्यार्थी रिकॉर्ड नहीं मिला।" }, 404);
      const payment = await env.SCHOOL_DB.prepare("SELECT id FROM payments WHERE student_id=? LIMIT 1").bind(student.id).first();
      if (payment) return json({ error: "इस विद्यार्थी की फीस जमा होने का रिकॉर्ड है। हिसाब सुरक्षित रखने के लिए इसे हटाया नहीं जा सकता। पहले विद्यार्थी का रिकॉर्ड सुधारें।" }, 409);
      await env.SCHOOL_DB.prepare("DELETE FROM students WHERE id=?").bind(student.id).run();
      return json({ ok: true }, 200);
    }

    if (action === "bulk_import_students") {
      if (!Array.isArray(body.students) || body.students.length < 1 || body.students.length > 500) {
        return json({ error: "एक बार में 1 से 500 विद्यार्थियों के रिकॉर्ड भेजें।" }, 400);
      }
      const seen = new Set();
      const rows = [];
      const feeStatuses = [];
      for (let i = 0; i < body.students.length; i++) {
        const item = body.students[i] || {};
        const admissionNo = clean(item.admissionNo, 40);
        const studentName = clean(item.studentName, 120);
        const fatherName = clean(item.fatherName, 120);
        const mobileNumber = clean(item.mobileNumber, 10);
        const className = clean(item.className, 40);
        const totalFee = rupees(item.totalFee);
        const feeStatus = clean(item.feeStatus, 10).toLowerCase();
        if (feeStatus && !["paid", "unpaid"].includes(feeStatus)) return json({ error: "CSV पंक्ति " + (Number(item.rowNumber) || i + 2) + " में Fee Status paid या unpaid होना चाहिए।" }, 400);
        if (!admissionNo || !studentName || !className || (mobileNumber && !/^[0-9]{10}$/.test(mobileNumber))) {
          return json({ error: "CSV की पंक्ति " + (Number(item.rowNumber) || i + 2) + " में Admission No., विद्यार्थी का नाम या Class अधूरी है, अथवा भरा गया मोबाइल नंबर 10 अंकों का नहीं है। कोई रिकॉर्ड सेव नहीं किया गया।" }, 400);
        }
        if (seen.has(admissionNo)) return json({ error: "CSV में Admission No. " + admissionNo + " दो बार है। डुप्लीकेट हटाकर फिर अपलोड करें।" }, 400);
        seen.add(admissionNo);
        if (feeStatus) feeStatuses.push({ admissionNo, feeStatus });
        rows.push(env.SCHOOL_DB.prepare("INSERT INTO students (admission_no, student_name, father_name, mobile_number, class_name, total_fee) VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT(admission_no) DO UPDATE SET student_name=excluded.student_name, father_name=excluded.father_name, mobile_number=excluded.mobile_number, class_name=excluded.class_name, total_fee=excluded.total_fee")
          .bind(admissionNo, studentName, fatherName, /^[0-9]{10}$/.test(mobileNumber) ? mobileNumber : "", className, totalFee));
      }
      await env.SCHOOL_DB.batch(rows);
      if (feeStatuses.length) await env.SCHOOL_DB.batch(feeStatuses.map(x => env.SCHOOL_DB.prepare("INSERT INTO school_fee_status (admission_no, fee_status, updated_at) VALUES (?, ?, CURRENT_TIMESTAMP) ON CONFLICT(admission_no) DO UPDATE SET fee_status=excluded.fee_status, updated_at=CURRENT_TIMESTAMP").bind(x.admissionNo, x.feeStatus)));
      return json({ ok: true, imported: rows.length, feeStatusesUpdated: feeStatuses.length }, 201);
    }

    if (action === "add_payment") {
      const admissionNo = clean(body.admissionNo, 40);
      const paidFee = rupees(body.paidFee);
      const paymentDate = clean(body.paymentDate, 10) || today();
      const paymentMode = clean(body.paymentMode, 30) || "Cash";
      const remarks = clean(body.remarks, 300);
      if (!admissionNo || paidFee <= 0 || !/^\d{4}-\d{2}-\d{2}$/.test(paymentDate)) return json({ error: "विद्यार्थी, जमा राशि और सही भुगतान तारीख भरें।" }, 400);
      const student = await env.SCHOOL_DB.prepare("SELECT id, admission_no, student_name, father_name, mobile_number, class_name, total_fee FROM students WHERE admission_no=?").bind(admissionNo).first();
      if (!student) return json({ error: "यह Admission No. विद्यार्थी सूची में नहीं मिला। पहले विद्यार्थी जोड़ें।" }, 404);
      const inserted = await env.SCHOOL_DB.prepare("INSERT INTO payments (student_id, amount, payment_date, receipt_no, payment_mode, remarks, mobile_number) VALUES (?, ?, ?, NULL, ?, ?, ?)")
        .bind(student.id, paidFee, paymentDate, paymentMode, remarks, student.mobile_number).run();
      const id = inserted.meta?.last_row_id;
      if (!id) return json({ error: "भुगतान दर्ज हुआ या नहीं, इसकी पुष्टि नहीं हो सकी। रिकॉर्ड जाँचें।" }, 500);
      const receiptNo = "SKD-" + String(id).padStart(4, "0");
      await env.SCHOOL_DB.prepare("UPDATE payments SET receipt_no=? WHERE id=?").bind(receiptNo, id).run();
      return json({ ok: true, receiptNo }, 201);
    }

    if (action === "add_legacy_payment") {
      const admissionNo = clean(body.admissionNo, 40);
      const paidFee = rupees(body.paidFee);
      const paymentDate = clean(body.paymentDate, 10);
      const receiptNo = clean(body.receiptNo, 40);
      const paymentMode = clean(body.paymentMode, 30) || "Cash";
      const remarks = clean(body.remarks, 300) || "पुरानी जमा फीस का रिकॉर्ड";
      if (!admissionNo || paidFee <= 0 || !/^\\d{4}-\\d{2}-\\d{2}$/.test(paymentDate) || !receiptNo) {
        return json({ error: "Admission No., पुरानी रसीद संख्या, जमा राशि और सही पुरानी तारीख आवश्यक हैं।" }, 400);
      }
      const student = await env.SCHOOL_DB.prepare("SELECT id, mobile_number FROM students WHERE admission_no=?").bind(admissionNo).first();
      if (!student) return json({ error: "यह Admission No. विद्यार्थी सूची में नहीं मिला।" }, 404);
      const duplicate = await env.SCHOOL_DB.prepare("SELECT id FROM payments WHERE receipt_no=?").bind(receiptNo).first();
      if (duplicate) return json({ error: "यह Receipt No. पहले से दर्ज है। सही पुरानी रसीद संख्या डालें।" }, 409);
      const inserted = await env.SCHOOL_DB.prepare("INSERT INTO payments (student_id, amount, payment_date, receipt_no, payment_mode, remarks, mobile_number) VALUES (?, ?, ?, ?, ?, ?, ?)")
        .bind(student.id, paidFee, paymentDate, receiptNo, paymentMode, remarks, student.mobile_number).run();
      return json({ ok: true, imported: true, receiptNo, paymentId: inserted.meta?.last_row_id || null }, 201);
    }

    if (action === "save_attendance") {
      const staffName = clean(body.staffName, 120);
      const attendanceDate = clean(body.attendanceDate, 10) || today();
      const status = clean(body.status, 1).toUpperCase();
      const remarks = clean(body.remarks, 300);
      if (!staffName || !/^\d{4}-\d{2}-\d{2}$/.test(attendanceDate) || !["P","A","L"].includes(status)) return json({ error: "शिक्षक का नाम, तारीख और P/A/L स्थिति सही भरें।" }, 400);
      await env.SCHOOL_DB.prepare("INSERT INTO staff_attendance (staff_name, attendance_date, status) VALUES (?, ?, ?) ON CONFLICT(staff_name, attendance_date) DO UPDATE SET status=excluded.status")
        .bind(staffName, attendanceDate, status).run();
      return json({ ok: true }, 201);
    }

    return json({ error: "अज्ञात कार्य अनुरोध।" }, 400);
  } catch {
    return json({ error: "रिकॉर्ड सेव नहीं हुआ। कृपया दोबारा कोशिश करें।" }, 500);
  }
}
