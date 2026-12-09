import "dotenv/config";
import bcrypt from "bcryptjs";
import cors from "cors";
import crypto from "node:crypto";
import express from "express";
import rateLimit from "express-rate-limit";
import helmet from "helmet";
import jwt from "jsonwebtoken";
import multer from "multer";
import nodemailer from "nodemailer";
import { mkdirSync } from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import db from "./database.js";

const app = express();
const port = Number(process.env.PORT || 3001);
const jwtSecret = process.env.JWT_SECRET || "local-development-secret-change-me";

if (process.env.NODE_ENV === "production" && !process.env.JWT_SECRET) {
  throw new Error("JWT_SECRET is required in production.");
}
const uploadDirectory = path.resolve("uploads");
mkdirSync(uploadDirectory, { recursive: true });

const upload = multer({
  storage: multer.diskStorage({
    destination: uploadDirectory,
    filename: (_request, file, callback) => {
      const extension = path.extname(file.originalname).toLowerCase();
      callback(null, `${crypto.randomUUID()}${extension}`);
    },
  }),
  limits: { fileSize: 10 * 1024 * 1024 },
  fileFilter: (_request, file, callback) => {
    const allowed = ["application/pdf", "image/jpeg", "image/png"];
    callback(null, allowed.includes(file.mimetype));
  },
});

app.disable("x-powered-by");
app.use(helmet({ contentSecurityPolicy: false }));
app.use(cors({ origin: [/^http:\/\/localhost:(5173|4173)$/, /^http:\/\/127\.0\.0\.1:(5173|4173)$/] }));
app.use(express.json({ limit: "10kb" }));

const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 20,
  standardHeaders: "draft-7",
  legacyHeaders: false,
});

const normalizeEmail = (email) => String(email || "").trim().toLowerCase();

const createToken = (user) =>
  jwt.sign({ sub: user.id, role: user.role }, jwtSecret, { expiresIn: "8h" });

const publicUser = (user) => ({
  id: user.id,
  fullName: user.full_name,
  email: user.email,
  role: user.role,
  emailVerified: Boolean(user.email_verified),
});

const queueSubscribers = new Set();

const queueSnapshot = (userId = -1) => {
  const entries = db.prepare(`
    SELECT id, token, patient_name AS patientName, department,
      wait_minutes AS waitMinutes, status,
      CASE WHEN user_id = ? THEN 1 ELSE 0 END AS isCurrentUser
    FROM queue_entries
    ORDER BY id
  `).all(userId);

  return {
    currentToken: entries.find((entry) => entry.status === "Now")?.token || "—",
    entries,
    updatedAt: new Date().toISOString(),
  };
};

const broadcastQueue = () => {
  const payload = `data: ${JSON.stringify(queueSnapshot())}\n\n`;
  queueSubscribers.forEach((response) => response.write(payload));
};

const logAudit = (actorId, action, entityType, entityId, details = "") => {
  db.prepare(`
    INSERT INTO audit_logs (actor_id, action, entity_type, entity_id, details)
    VALUES (?, ?, ?, ?, ?)
  `).run(actorId || null, action, entityType || null, entityId || null, details);
};

const mailTransport = process.env.SMTP_HOST
  ? nodemailer.createTransport({
      host: process.env.SMTP_HOST,
      port: Number(process.env.SMTP_PORT || 587),
      secure: process.env.SMTP_SECURE === "true",
      auth: process.env.SMTP_USER
        ? {
            user: process.env.SMTP_USER,
            pass: process.env.SMTP_PASSWORD,
          }
        : undefined,
    })
  : null;

const notify = async (userId, channel, subject, message) => {
  const result = db.prepare(`
    INSERT INTO notifications (user_id, channel, subject, message, status)
    VALUES (?, ?, ?, ?, 'queued')
  `).run(userId || null, channel, subject, message);
  const notificationId = Number(result.lastInsertRowid);

  if (!mailTransport || channel !== "email" || !userId) {
    return;
  }

  const user = db.prepare("SELECT email FROM users WHERE id = ?").get(userId);
  if (!user) return;

  try {
    await mailTransport.sendMail({
      from: process.env.SMTP_FROM || "E-Hospital <no-reply@ehospital.local>",
      to: user.email,
      subject,
      text: message,
    });
    db.prepare("UPDATE notifications SET status = 'sent' WHERE id = ?").run(notificationId);
  } catch (error) {
    db.prepare(`
      UPDATE notifications SET status = 'failed', delivery_error = ? WHERE id = ?
    `).run(error instanceof Error ? error.message : "Email delivery failed", notificationId);
  }
};

const optionalAuth = (request, _response, next) => {
  const header = request.headers.authorization;
  if (!header?.startsWith("Bearer ")) {
    next();
    return;
  }
  try {
    const payload = jwt.verify(header.slice(7), jwtSecret);
    request.userId = Number(payload.sub);
  } catch {
    request.userId = undefined;
  }
  next();
};

const requireAuth = (request, response, next) => {
  const header = request.headers.authorization;
  if (!header?.startsWith("Bearer ")) {
    response.status(401).json({ error: "Authentication required." });
    return;
  }
  try {
    const payload = jwt.verify(header.slice(7), jwtSecret);
    request.userId = Number(payload.sub);
    request.userRole = payload.role;
    next();
  } catch {
    response.status(401).json({ error: "Your session is invalid or expired." });
  }
};

const requireRole = (...roles) => (request, response, next) => {
  if (!roles.includes(request.userRole)) {
    response.status(403).json({ error: "You do not have permission for this action." });
    return;
  }
  next();
};

app.get("/api/health", (_request, response) => {
  response.json({ status: "ok", database: "connected" });
});

app.post("/api/auth/register", authLimiter, (request, response) => {
  const fullName = String(request.body.fullName || "").trim();
  const email = normalizeEmail(request.body.email);
  const password = String(request.body.password || "");

  if (fullName.length < 2 || !email.includes("@") || password.length < 6) {
    response.status(400).json({ error: "Enter a valid name, email and a password of at least 6 characters." });
    return;
  }

  const existing = db.prepare("SELECT id FROM users WHERE email = ?").get(email);
  if (existing) {
    response.status(409).json({ error: "An account already exists for this email." });
    return;
  }

  const result = db.prepare(`
    INSERT INTO users (
      full_name, email, password_hash, email_verified, verification_token, verification_expires
    )
    VALUES (?, ?, ?, 0, ?, datetime('now', '+24 hours'))
  `).run(
    fullName,
    email,
    bcrypt.hashSync(password, 12),
    crypto.randomBytes(32).toString("hex"),
  );

  const user = db.prepare("SELECT * FROM users WHERE id = ?").get(result.lastInsertRowid);
  const verificationToken = db.prepare(
    "SELECT verification_token AS verificationToken FROM users WHERE id = ?",
  ).get(user.id).verificationToken;
  notify(user.id, "email", "Verify your E-Hospital account", `Verification token: ${verificationToken}`);
  logAudit(user.id, "register", "user", user.id, "Patient account created");

  response.status(201).json({
    token: createToken(user),
    user: publicUser(user),
    ...(process.env.NODE_ENV !== "production" ? { verificationToken } : {}),
  });
});

app.post("/api/auth/login", authLimiter, (request, response) => {
  const email = normalizeEmail(request.body.email);
  const password = String(request.body.password || "");
  const user = db.prepare("SELECT * FROM users WHERE email = ?").get(email);

  if (!user || !bcrypt.compareSync(password, user.password_hash)) {
    response.status(401).json({ error: "Email or password is incorrect." });
    return;
  }

  logAudit(user.id, "login", "user", user.id, "Successful login");
  response.json({ token: createToken(user), user: publicUser(user) });
});

app.post("/api/auth/verify", authLimiter, (request, response) => {
  const token = String(request.body.token || "");
  const user = db.prepare(`
    SELECT * FROM users
    WHERE verification_token = ? AND verification_expires > datetime('now')
  `).get(token);

  if (!user) {
    response.status(400).json({ error: "The verification link is invalid or expired." });
    return;
  }

  db.prepare(`
    UPDATE users
    SET email_verified = 1, verification_token = NULL, verification_expires = NULL
    WHERE id = ?
  `).run(user.id);
  logAudit(user.id, "verify-email", "user", user.id, "Email verified");
  response.json({ message: "Email verified successfully." });
});

app.post("/api/auth/forgot", authLimiter, (request, response) => {
  const email = normalizeEmail(request.body.email);
  const user = db.prepare("SELECT * FROM users WHERE email = ?").get(email);

  if (user) {
    const resetToken = crypto.randomBytes(32).toString("hex");
    db.prepare(`
      UPDATE users
      SET reset_token_hash = ?, reset_expires = datetime('now', '+30 minutes')
      WHERE id = ?
    `).run(crypto.createHash("sha256").update(resetToken).digest("hex"), user.id);
    notify(user.id, "email", "Reset your E-Hospital password", `Reset token: ${resetToken}`);
    logAudit(user.id, "forgot-password", "user", user.id, "Password reset requested");

    response.json({
      message: "If the account exists, password reset instructions have been sent.",
      ...(process.env.NODE_ENV !== "production" ? { resetToken } : {}),
    });
  } else {
    response.json({ message: "If the account exists, password reset instructions have been sent." });
  }
});

app.post("/api/auth/reset", authLimiter, (request, response) => {
  const token = String(request.body.token || "");
  const password = String(request.body.password || "");
  const tokenHash = crypto.createHash("sha256").update(token).digest("hex");
  const user = db.prepare(`
    SELECT * FROM users
    WHERE reset_token_hash = ? AND reset_expires > datetime('now')
  `).get(tokenHash);

  if (!user || password.length < 6) {
    response.status(400).json({ error: "The reset link is invalid or the password is too short." });
    return;
  }

  db.prepare(`
    UPDATE users
    SET password_hash = ?, reset_token_hash = NULL, reset_expires = NULL
    WHERE id = ?
  `).run(bcrypt.hashSync(password, 12), user.id);
  logAudit(user.id, "reset-password", "user", user.id, "Password reset");
  response.json({ message: "Password updated successfully." });
});

app.get("/api/auth/me", requireAuth, (request, response) => {
  const user = db.prepare("SELECT * FROM users WHERE id = ?").get(request.userId);
  if (!user) {
    response.status(404).json({ error: "Patient account not found." });
    return;
  }
  response.json({ user: publicUser(user) });
});

app.get("/api/appointments", requireAuth, (request, response) => {
  const appointments = db.prepare(`
    SELECT id, department, appointment_date AS appointmentDate, status, created_at AS createdAt
    FROM appointments
    WHERE user_id = ?
    ORDER BY appointment_date DESC, id DESC
  `).all(request.userId);
  response.json({ appointments });
});

app.patch("/api/appointments/:id", requireAuth, (request, response) => {
  const appointment = db.prepare(`
    SELECT id, user_id AS userId, department, appointment_date AS appointmentDate, status
    FROM appointments WHERE id = ?
  `).get(request.params.id);

  if (!appointment || appointment.userId !== request.userId) {
    response.status(404).json({ error: "Appointment not found." });
    return;
  }
  if (["completed", "cancelled"].includes(appointment.status)) {
    response.status(400).json({ error: "This appointment cannot be changed." });
    return;
  }

  const requestedStatus = String(request.body.status || "").trim();
  const appointmentDate = String(request.body.appointmentDate || "").trim();
  if (requestedStatus === "cancelled") {
    db.prepare("UPDATE appointments SET status = 'cancelled' WHERE id = ?").run(appointment.id);
    notify(
      request.userId,
      "email",
      "Appointment cancelled",
      `Your ${appointment.department} appointment has been cancelled.`,
    );
    logAudit(request.userId, "cancel-appointment", "appointment", appointment.id, appointment.department);
    response.json({ message: "Appointment cancelled." });
    return;
  }

  if (!appointmentDate || Number.isNaN(new Date(`${appointmentDate}T00:00:00`).getTime())) {
    response.status(400).json({ error: "A valid appointment date is required." });
    return;
  }

  db.prepare(`
    UPDATE appointments
    SET appointment_date = ?, status = 'requested'
    WHERE id = ?
  `).run(appointmentDate, appointment.id);
  notify(
    request.userId,
    "email",
    "Appointment rescheduled",
    `Your ${appointment.department} appointment has been moved to ${appointmentDate}.`,
  );
  logAudit(
    request.userId,
    "reschedule-appointment",
    "appointment",
    appointment.id,
    `${appointment.appointmentDate}->${appointmentDate}`,
  );
  response.json({ message: "Appointment rescheduled." });
});

app.post("/api/appointments", requireAuth, (request, response) => {
  const department = String(request.body.department || "").trim();
  const appointmentDate = String(request.body.appointmentDate || "").trim();
  const date = new Date(`${appointmentDate}T00:00:00`);

  if (!department || !appointmentDate || Number.isNaN(date.getTime())) {
    response.status(400).json({ error: "Department and a valid appointment date are required." });
    return;
  }

  const result = db.prepare(`
    INSERT INTO appointments (user_id, department, appointment_date)
    VALUES (?, ?, ?)
  `).run(request.userId, department, appointmentDate);

  const appointment = db.prepare(`
    SELECT id, department, appointment_date AS appointmentDate, status
    FROM appointments WHERE id = ?
  `).get(result.lastInsertRowid);
  notify(
    request.userId,
    "email",
    "Appointment request received",
    `Your ${department} appointment request for ${appointmentDate} has been received.`,
  );
  logAudit(request.userId, "create-appointment", "appointment", appointment.id, department);
  response.status(201).json({ appointment });
});

app.get("/api/queue", optionalAuth, (request, response) => {
  response.json(queueSnapshot(request.userId || -1));
});

app.get("/api/queue/stream", (request, response) => {
  response.setHeader("Content-Type", "text/event-stream");
  response.setHeader("Cache-Control", "no-cache");
  response.setHeader("Connection", "keep-alive");
  response.flushHeaders();
  response.write(`data: ${JSON.stringify(queueSnapshot())}\n\n`);
  queueSubscribers.add(response);

  request.on("close", () => {
    queueSubscribers.delete(response);
  });
});

app.post("/api/queue/join", requireAuth, (request, response) => {
  const department = String(request.body.department || "General Medicine").trim();
  const existing = db.prepare(`
    SELECT id FROM queue_entries WHERE user_id = ? AND status != 'Completed'
  `).get(request.userId);

  if (existing) {
    response.status(409).json({ error: "You already have an active queue entry." });
    return;
  }

  const count = db.prepare("SELECT COUNT(*) AS count FROM queue_entries").get().count;
  const token = `A-${110 + count}`;
  const waitMinutes = Math.max(12, count * 12);
  const result = db.prepare(`
    INSERT INTO queue_entries (user_id, token, patient_name, department, wait_minutes, status)
    VALUES (?, ?, 'You', ?, ?, 'Waiting')
  `).run(request.userId, token, department, waitMinutes);
  notify(
    request.userId,
    "email",
    "You joined the patient queue",
    `Your queue token is ${token} for ${department}. Estimated wait: ${waitMinutes} minutes.`,
  );
  logAudit(request.userId, "join-queue", "queue", result.lastInsertRowid, department);
  broadcastQueue();

  response.status(201).json({
    entry: db.prepare(`
      SELECT id, token, patient_name AS patientName, department,
        wait_minutes AS waitMinutes, status
      FROM queue_entries WHERE id = ?
    `).get(result.lastInsertRowid),
  });
});

app.get("/api/medical-records", requireAuth, (request, response) => {
  const records = db.prepare(`
    SELECT id, title, record_type AS recordType, record_date AS recordDate,
      doctor, summary, file_name AS fileName, mime_type AS mimeType
    FROM medical_records
    WHERE user_id = ?
    ORDER BY record_date DESC
  `).all(request.userId);
  response.json({ records });
});

app.get("/api/prescriptions", requireAuth, (request, response) => {
  const prescriptions = db.prepare(`
    SELECT p.id, d.full_name AS doctorName, p.medication, p.dosage,
      p.instructions, p.status, p.created_at AS createdAt
    FROM prescriptions p
    JOIN users d ON d.id = p.doctor_id
    WHERE p.patient_id = ?
    ORDER BY p.created_at DESC
  `).all(request.userId);
  response.json({ prescriptions });
});

app.get("/api/visit-notes", requireAuth, (request, response) => {
  const notes = db.prepare(`
    SELECT v.id, d.full_name AS doctorName, v.diagnosis, v.note,
      v.follow_up_date AS followUpDate, v.created_at AS createdAt
    FROM visit_notes v
    JOIN users d ON d.id = v.doctor_id
    WHERE v.patient_id = ?
    ORDER BY v.created_at DESC
  `).all(request.userId);
  response.json({ notes });
});

app.get("/api/patient/dashboard", requireAuth, (request, response) => {
  const profile = db.prepare(`
    SELECT id, full_name AS fullName, email, role, email_verified AS emailVerified,
      created_at AS createdAt
    FROM users WHERE id = ?
  `).get(request.userId);
  const appointments = db.prepare(`
    SELECT id, department, appointment_date AS appointmentDate, status, created_at AS createdAt
    FROM appointments WHERE user_id = ?
    ORDER BY appointment_date DESC, id DESC
  `).all(request.userId);
  const prescriptions = db.prepare(`
    SELECT p.id, d.full_name AS doctorName, p.medication, p.dosage,
      p.instructions, p.status, p.created_at AS createdAt
    FROM prescriptions p
    JOIN users d ON d.id = p.doctor_id
    WHERE p.patient_id = ?
    ORDER BY p.created_at DESC
  `).all(request.userId);
  const visitNotes = db.prepare(`
    SELECT v.id, d.full_name AS doctorName, v.diagnosis, v.note,
      v.follow_up_date AS followUpDate, v.created_at AS createdAt
    FROM visit_notes v
    JOIN users d ON d.id = v.doctor_id
    WHERE v.patient_id = ?
    ORDER BY v.created_at DESC
  `).all(request.userId);
  const records = db.prepare(`
    SELECT id, title, record_type AS recordType, record_date AS recordDate,
      doctor, summary, file_name AS fileName, mime_type AS mimeType
    FROM medical_records
    WHERE user_id = ?
    ORDER BY record_date DESC
  `).all(request.userId);
  const notifications = db.prepare(`
    SELECT id, subject, message, status, created_at AS createdAt
    FROM notifications
    WHERE user_id = ?
    ORDER BY id DESC
    LIMIT 12
  `).all(request.userId);

  response.json({ profile, appointments, prescriptions, visitNotes, records, notifications });
});

app.get("/api/notifications", requireAuth, (request, response) => {
  const notifications = db.prepare(`
    SELECT id, channel, subject, message, status, created_at AS createdAt
    FROM notifications
    WHERE user_id = ?
    ORDER BY id DESC
  `).all(request.userId);
  response.json({ notifications });
});

app.post("/api/medical-records/:id/file", requireAuth, upload.single("file"), (request, response) => {
  const record = db.prepare("SELECT * FROM medical_records WHERE id = ?").get(request.params.id);
  if (!record) {
    response.status(404).json({ error: "Medical record not found." });
    return;
  }
  if (request.userRole === "patient" && record.user_id !== request.userId) {
    response.status(403).json({ error: "You cannot modify this medical record." });
    return;
  }
  if (!request.file) {
    response.status(400).json({ error: "Choose a PDF, JPEG or PNG file under 10 MB." });
    return;
  }

  db.prepare(`
    UPDATE medical_records
    SET file_name = ?, file_path = ?, mime_type = ?
    WHERE id = ?
  `).run(request.file.originalname, request.file.filename, request.file.mimetype, record.id);
  logAudit(request.userId, "upload-record-file", "medical_record", record.id, request.file.originalname);
  response.json({ message: "File attached successfully." });
});

app.get("/api/medical-records/:id/file", requireAuth, (request, response) => {
  const record = db.prepare("SELECT * FROM medical_records WHERE id = ?").get(request.params.id);
  if (!record) {
    response.status(404).json({ error: "Medical record not found." });
    return;
  }
  if (request.userRole === "patient" && record.user_id !== request.userId) {
    response.status(403).json({ error: "You cannot access this medical record." });
    return;
  }
  if (!record.file_path) {
    response.status(404).json({ error: "No file is attached to this record." });
    return;
  }
  logAudit(request.userId, "download-record-file", "medical_record", record.id, record.file_name);
  response.sendFile(path.join(uploadDirectory, record.file_path));
});

app.get(
  "/api/admin/overview",
  requireAuth,
  requireRole("admin", "doctor"),
  (_request, response) => {
    response.json({
      patients: db.prepare("SELECT COUNT(*) AS count FROM users WHERE role = 'patient'").get().count,
      appointments: db.prepare("SELECT COUNT(*) AS count FROM appointments").get().count,
      activeQueue: db.prepare(
        "SELECT COUNT(*) AS count FROM queue_entries WHERE status != 'Completed'",
      ).get().count,
      records: db.prepare("SELECT COUNT(*) AS count FROM medical_records").get().count,
      recentAudit: db.prepare(`
        SELECT id, action, entity_type AS entityType, entity_id AS entityId,
          details, created_at AS createdAt
        FROM audit_logs
        ORDER BY id DESC
        LIMIT 8
      `).all(),
    });
  },
);

app.get(
  "/api/admin/analytics",
  requireAuth,
  requireRole("admin", "doctor"),
  (_request, response) => {
    const appointmentsByStatus = db.prepare(`
      SELECT status, COUNT(*) AS count
      FROM appointments
      GROUP BY status
      ORDER BY count DESC
    `).all();
    const appointmentsByDepartment = db.prepare(`
      SELECT department, COUNT(*) AS count
      FROM appointments
      GROUP BY department
      ORDER BY count DESC
    `).all();
    const recentAppointments = db.prepare(`
      SELECT appointment_date AS date, COUNT(*) AS count
      FROM appointments
      WHERE appointment_date >= date('now', '-30 days')
      GROUP BY appointment_date
      ORDER BY appointment_date
    `).all();
    const patientRegistrations = db.prepare(`
      SELECT substr(created_at, 1, 10) AS date, COUNT(*) AS count
      FROM users
      WHERE role = 'patient' AND created_at >= datetime('now', '-30 days')
      GROUP BY substr(created_at, 1, 10)
      ORDER BY date
    `).all();
    const queue = db.prepare(`
      SELECT
        COUNT(*) AS total,
        ROUND(AVG(wait_minutes), 1) AS averageWait,
        SUM(CASE WHEN status = 'Completed' THEN 1 ELSE 0 END) AS completed
      FROM queue_entries
    `).get();
    const clinical = {
      prescriptions: db.prepare("SELECT COUNT(*) AS count FROM prescriptions").get().count,
      visitNotes: db.prepare("SELECT COUNT(*) AS count FROM visit_notes").get().count,
      records: db.prepare("SELECT COUNT(*) AS count FROM medical_records").get().count,
    };

    response.json({
      appointmentsByStatus,
      appointmentsByDepartment,
      recentAppointments,
      patientRegistrations,
      queue,
      clinical,
    });
  },
);

app.get(
  "/api/admin/appointments",
  requireAuth,
  requireRole("admin", "doctor"),
  (_request, response) => {
    const appointments = db.prepare(`
      SELECT a.id, u.full_name AS patientName, u.email AS patientEmail,
        a.department, a.appointment_date AS appointmentDate, a.status,
        a.created_at AS createdAt
      FROM appointments a
      JOIN users u ON u.id = a.user_id
      ORDER BY a.appointment_date ASC, a.id DESC
    `).all();
    response.json({ appointments });
  },
);

app.patch(
  "/api/admin/appointments/:id",
  requireAuth,
  requireRole("admin", "doctor"),
  (request, response) => {
    const status = String(request.body.status || "").trim();
    if (!["requested", "confirmed", "completed", "cancelled"].includes(status)) {
      response.status(400).json({ error: "Choose a valid appointment status." });
      return;
    }
    const appointment = db.prepare(`
      SELECT a.*, u.email FROM appointments a JOIN users u ON u.id = a.user_id WHERE a.id = ?
    `).get(request.params.id);
    if (!appointment) {
      response.status(404).json({ error: "Appointment not found." });
      return;
    }

    db.prepare("UPDATE appointments SET status = ? WHERE id = ?").run(status, appointment.id);
    notify(
      appointment.user_id,
      "email",
      "Appointment status updated",
      `Your ${appointment.department} appointment is now ${status}.`,
    );
    logAudit(request.userId, "update-appointment", "appointment", appointment.id, status);
    response.json({ message: "Appointment updated." });
  },
);

app.get(
  "/api/admin/queue",
  requireAuth,
  requireRole("admin", "doctor"),
  (_request, response) => {
    const entries = db.prepare(`
      SELECT id, token, patient_name AS patientName, department,
        wait_minutes AS waitMinutes, status
      FROM queue_entries
      ORDER BY id
    `).all();
    response.json({ entries });
  },
);

app.patch(
  "/api/admin/queue/:id",
  requireAuth,
  requireRole("admin", "doctor"),
  (request, response) => {
    const status = String(request.body.status || "").trim();
    const waitMinutes = Number(request.body.waitMinutes);
    if (!["Waiting", "Next", "Now", "Completed"].includes(status)) {
      response.status(400).json({ error: "Choose a valid queue status." });
      return;
    }
    if (!Number.isFinite(waitMinutes) || waitMinutes < 0) {
      response.status(400).json({ error: "Wait time must be a valid number." });
      return;
    }
    const entry = db.prepare("SELECT * FROM queue_entries WHERE id = ?").get(request.params.id);
    if (!entry) {
      response.status(404).json({ error: "Queue entry not found." });
      return;
    }

    db.prepare(`
      UPDATE queue_entries SET status = ?, wait_minutes = ? WHERE id = ?
    `).run(status, waitMinutes, entry.id);
    if (entry.user_id) {
      notify(
        entry.user_id,
        "email",
        "Queue status updated",
        `Your queue token ${entry.token} is now ${status}. Estimated wait: ${waitMinutes} minutes.`,
      );
    }
    logAudit(request.userId, "update-queue", "queue", entry.id, `${status}:${waitMinutes}`);
    broadcastQueue();
    response.json({ message: "Queue updated." });
  },
);

app.post(
  "/api/admin/medical-records",
  requireAuth,
  requireRole("admin", "doctor"),
  (request, response) => {
    const patientEmail = normalizeEmail(request.body.patientEmail);
    const title = String(request.body.title || "").trim();
    const recordType = String(request.body.recordType || "report").trim();
    const recordDate = String(request.body.recordDate || "").trim();
    const doctor = String(request.body.doctor || "").trim();
    const summary = String(request.body.summary || "").trim();
    const patient = db.prepare("SELECT id FROM users WHERE email = ?").get(patientEmail);

    if (!patient || !title || !recordDate || !doctor) {
      response.status(400).json({ error: "A valid patient, title, date and doctor are required." });
      return;
    }

    const result = db.prepare(`
      INSERT INTO medical_records (user_id, title, record_type, record_date, doctor, summary)
      VALUES (?, ?, ?, ?, ?, ?)
    `).run(patient.id, title, recordType, recordDate, doctor, summary);
    notify(patient.id, "email", "New medical record available", `A new ${title} record is available.`);
    logAudit(request.userId, "create-record", "medical_record", result.lastInsertRowid, title);
    response.status(201).json({
      message: "Medical record created.",
      recordId: result.lastInsertRowid,
    });
  },
);

app.get(
  "/api/admin/users",
  requireAuth,
  requireRole("admin", "doctor"),
  (_request, response) => {
    const users = db.prepare(`
      SELECT id, full_name AS fullName, email, role, email_verified AS emailVerified,
        created_at AS createdAt
      FROM users
      ORDER BY id DESC
    `).all();
    response.json({ users });
  },
);

app.get(
  "/api/admin/schedules",
  requireAuth,
  requireRole("admin", "doctor"),
  (request, response) => {
    const schedules = request.userRole === "doctor"
      ? db.prepare(`
          SELECT s.id, u.full_name AS doctorName, s.department,
            s.schedule_date AS scheduleDate, s.start_time AS startTime,
            s.end_time AS endTime, s.status
          FROM doctor_schedules s
          JOIN users u ON u.id = s.doctor_id
          WHERE s.doctor_id = ?
          ORDER BY s.schedule_date, s.start_time
        `).all(request.userId)
      : db.prepare(`
          SELECT s.id, u.full_name AS doctorName, s.department,
            s.schedule_date AS scheduleDate, s.start_time AS startTime,
            s.end_time AS endTime, s.status
          FROM doctor_schedules s
          JOIN users u ON u.id = s.doctor_id
          ORDER BY s.schedule_date, s.start_time
        `).all();
    response.json({ schedules });
  },
);

app.post(
  "/api/admin/schedules",
  requireAuth,
  requireRole("admin", "doctor"),
  (request, response) => {
    const department = String(request.body.department || "").trim();
    const scheduleDate = String(request.body.scheduleDate || "").trim();
    const startTime = String(request.body.startTime || "").trim();
    const endTime = String(request.body.endTime || "").trim();
    const doctorEmail = normalizeEmail(request.body.doctorEmail);
    const doctor = request.userRole === "doctor"
      ? db.prepare("SELECT id FROM users WHERE id = ?").get(request.userId)
      : db.prepare("SELECT id FROM users WHERE email = ? AND role = 'doctor'").get(doctorEmail);

    if (!doctor || !department || !scheduleDate || !startTime || !endTime || startTime >= endTime) {
      response.status(400).json({
        error: "A valid doctor, department, date and start/end time are required.",
      });
      return;
    }

    const result = db.prepare(`
      INSERT INTO doctor_schedules (
        doctor_id, department, schedule_date, start_time, end_time
      )
      VALUES (?, ?, ?, ?, ?)
    `).run(doctor.id, department, scheduleDate, startTime, endTime);
    logAudit(request.userId, "create-schedule", "schedule", result.lastInsertRowid, department);
    response.status(201).json({ message: "Doctor schedule created." });
  },
);

app.patch(
  "/api/admin/schedules/:id",
  requireAuth,
  requireRole("admin", "doctor"),
  (request, response) => {
    const status = String(request.body.status || "").trim();
    if (!["available", "unavailable", "completed"].includes(status)) {
      response.status(400).json({ error: "Choose a valid schedule status." });
      return;
    }
    const schedule = request.userRole === "doctor"
      ? db.prepare("SELECT * FROM doctor_schedules WHERE id = ? AND doctor_id = ?")
        .get(request.params.id, request.userId)
      : db.prepare("SELECT * FROM doctor_schedules WHERE id = ?").get(request.params.id);
    if (!schedule) {
      response.status(404).json({ error: "Schedule not found." });
      return;
    }

    db.prepare("UPDATE doctor_schedules SET status = ? WHERE id = ?").run(status, schedule.id);
    logAudit(request.userId, "update-schedule", "schedule", schedule.id, status);
    response.json({ message: "Schedule updated." });
  },
);

app.get(
  "/api/admin/visit-notes",
  requireAuth,
  requireRole("admin", "doctor"),
  (request, response) => {
    const notes = request.userRole === "doctor"
      ? db.prepare(`
          SELECT v.id, p.full_name AS patientName, p.email AS patientEmail,
            d.full_name AS doctorName, v.appointment_id AS appointmentId,
            v.diagnosis, v.note, v.follow_up_date AS followUpDate, v.created_at AS createdAt
          FROM visit_notes v
          JOIN users p ON p.id = v.patient_id
          JOIN users d ON d.id = v.doctor_id
          WHERE v.doctor_id = ?
          ORDER BY v.created_at DESC
        `).all(request.userId)
      : db.prepare(`
          SELECT v.id, p.full_name AS patientName, p.email AS patientEmail,
            d.full_name AS doctorName, v.appointment_id AS appointmentId,
            v.diagnosis, v.note, v.follow_up_date AS followUpDate, v.created_at AS createdAt
          FROM visit_notes v
          JOIN users p ON p.id = v.patient_id
          JOIN users d ON d.id = v.doctor_id
          ORDER BY v.created_at DESC
        `).all();
    response.json({ notes });
  },
);

app.post(
  "/api/admin/visit-notes",
  requireAuth,
  requireRole("admin", "doctor"),
  (request, response) => {
    const patientEmail = normalizeEmail(request.body.patientEmail);
    const diagnosis = String(request.body.diagnosis || "").trim();
    const note = String(request.body.note || "").trim();
    const followUpDate = String(request.body.followUpDate || "").trim() || null;
    const appointmentId = request.body.appointmentId ? Number(request.body.appointmentId) : null;
    const doctorEmail = normalizeEmail(request.body.doctorEmail);
    const patient = db.prepare("SELECT id FROM users WHERE email = ? AND role = 'patient'")
      .get(patientEmail);
    const doctor = request.userRole === "doctor"
      ? db.prepare("SELECT id FROM users WHERE id = ?").get(request.userId)
      : db.prepare("SELECT id FROM users WHERE email = ? AND role = 'doctor'").get(doctorEmail);

    if (!patient || !doctor || !diagnosis || !note) {
      response.status(400).json({
        error: "A valid patient, doctor, diagnosis and visit note are required.",
      });
      return;
    }

    if (appointmentId) {
      const appointment = db.prepare(`
        SELECT id FROM appointments WHERE id = ? AND user_id = ?
      `).get(appointmentId, patient.id);
      if (!appointment) {
        response.status(400).json({ error: "The appointment does not belong to this patient." });
        return;
      }
    }

    const result = db.prepare(`
      INSERT INTO visit_notes (
        patient_id, doctor_id, appointment_id, diagnosis, note, follow_up_date
      )
      VALUES (?, ?, ?, ?, ?, ?)
    `).run(patient.id, doctor.id, appointmentId, diagnosis, note, followUpDate);
    notify(patient.id, "email", "New visit note available", `A visit note for ${diagnosis} was added.`);
    logAudit(request.userId, "create-visit-note", "visit_note", result.lastInsertRowid, diagnosis);
    response.status(201).json({ message: "Visit note created." });
  },
);

app.get(
  "/api/admin/prescriptions",
  requireAuth,
  requireRole("admin", "doctor"),
  (request, response) => {
    const prescriptions = request.userRole === "doctor"
      ? db.prepare(`
          SELECT p.id, patient.full_name AS patientName, patient.email AS patientEmail,
            doctor.full_name AS doctorName, p.medication, p.dosage,
            p.instructions, p.status, p.created_at AS createdAt
          FROM prescriptions p
          JOIN users patient ON patient.id = p.patient_id
          JOIN users doctor ON doctor.id = p.doctor_id
          WHERE p.doctor_id = ?
          ORDER BY p.created_at DESC
        `).all(request.userId)
      : db.prepare(`
          SELECT p.id, patient.full_name AS patientName, patient.email AS patientEmail,
            doctor.full_name AS doctorName, p.medication, p.dosage,
            p.instructions, p.status, p.created_at AS createdAt
          FROM prescriptions p
          JOIN users patient ON patient.id = p.patient_id
          JOIN users doctor ON doctor.id = p.doctor_id
          ORDER BY p.created_at DESC
        `).all();
    response.json({ prescriptions });
  },
);

app.post(
  "/api/admin/prescriptions",
  requireAuth,
  requireRole("admin", "doctor"),
  (request, response) => {
    const patientEmail = normalizeEmail(request.body.patientEmail);
    const medication = String(request.body.medication || "").trim();
    const dosage = String(request.body.dosage || "").trim();
    const instructions = String(request.body.instructions || "").trim();
    const doctorEmail = normalizeEmail(request.body.doctorEmail);
    const patient = db.prepare("SELECT id FROM users WHERE email = ? AND role = 'patient'")
      .get(patientEmail);
    const doctor = request.userRole === "doctor"
      ? db.prepare("SELECT id FROM users WHERE id = ?").get(request.userId)
      : db.prepare("SELECT id FROM users WHERE email = ? AND role = 'doctor'").get(doctorEmail);

    if (!patient || !doctor || !medication || !dosage) {
      response.status(400).json({
        error: "A valid patient, doctor, medication and dosage are required.",
      });
      return;
    }

    const result = db.prepare(`
      INSERT INTO prescriptions (patient_id, doctor_id, medication, dosage, instructions)
      VALUES (?, ?, ?, ?, ?)
    `).run(patient.id, doctor.id, medication, dosage, instructions);
    notify(
      patient.id,
      "email",
      "New prescription available",
      `A prescription for ${medication} has been added.`,
    );
    logAudit(request.userId, "create-prescription", "prescription", result.lastInsertRowid, medication);
    response.status(201).json({ message: "Prescription created." });
  },
);

app.use((error, _request, response, _next) => {
  console.error(error);
  response.status(500).json({ error: "Unexpected server error." });
});

const currentDirectory = path.dirname(fileURLToPath(import.meta.url));
const distDirectory = path.resolve(currentDirectory, "../dist");
app.use(express.static(distDirectory));
app.use((request, response, next) => {
  if (request.method === "GET" && !request.path.startsWith("/api") && request.accepts("html")) {
    response.sendFile(path.join(distDirectory, "index.html"));
  } else {
    next();
  }
});

export default app;

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  app.listen(port, () => {
    console.log(`E-Hospital API running at http://localhost:${port}`);
  });
}
