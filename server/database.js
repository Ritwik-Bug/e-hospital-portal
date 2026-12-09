import bcrypt from "bcryptjs";
import Database from "better-sqlite3";
import { mkdirSync } from "node:fs";
import path from "node:path";

const dataDirectory = path.resolve("data");
mkdirSync(dataDirectory, { recursive: true });

const databasePath = process.env.DB_PATH || path.join(dataDirectory, "ehospital.db");
const db = new Database(databasePath);

db.pragma("foreign_keys = ON");
db.pragma("journal_mode = WAL");

db.exec(`
  CREATE TABLE IF NOT EXISTS users (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    full_name TEXT NOT NULL,
    email TEXT NOT NULL UNIQUE,
    password_hash TEXT NOT NULL,
    role TEXT NOT NULL DEFAULT 'patient',
    email_verified INTEGER NOT NULL DEFAULT 0,
    verification_token TEXT,
    verification_expires TEXT,
    reset_token_hash TEXT,
    reset_expires TEXT,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  );

  CREATE TABLE IF NOT EXISTS appointments (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL,
    department TEXT NOT NULL,
    appointment_date TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'requested',
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS queue_entries (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER,
    token TEXT NOT NULL,
    patient_name TEXT NOT NULL,
    department TEXT NOT NULL,
    wait_minutes INTEGER NOT NULL,
    status TEXT NOT NULL DEFAULT 'Waiting',
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE SET NULL
  );

  CREATE TABLE IF NOT EXISTS medical_records (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL,
    title TEXT NOT NULL,
    record_type TEXT NOT NULL,
    record_date TEXT NOT NULL,
    doctor TEXT NOT NULL,
    summary TEXT,
    file_name TEXT,
    file_path TEXT,
    mime_type TEXT,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS notifications (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER,
    channel TEXT NOT NULL DEFAULT 'email',
    subject TEXT NOT NULL,
    message TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'queued',
    delivery_error TEXT,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS audit_logs (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    actor_id INTEGER,
    action TEXT NOT NULL,
    entity_type TEXT,
    entity_id INTEGER,
    details TEXT,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (actor_id) REFERENCES users(id) ON DELETE SET NULL
  );

  CREATE TABLE IF NOT EXISTS doctor_schedules (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    doctor_id INTEGER NOT NULL,
    department TEXT NOT NULL,
    schedule_date TEXT NOT NULL,
    start_time TEXT NOT NULL,
    end_time TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'available',
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (doctor_id) REFERENCES users(id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS visit_notes (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    patient_id INTEGER NOT NULL,
    doctor_id INTEGER NOT NULL,
    appointment_id INTEGER,
    diagnosis TEXT NOT NULL,
    note TEXT NOT NULL,
    follow_up_date TEXT,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (patient_id) REFERENCES users(id) ON DELETE CASCADE,
    FOREIGN KEY (doctor_id) REFERENCES users(id) ON DELETE CASCADE,
    FOREIGN KEY (appointment_id) REFERENCES appointments(id) ON DELETE SET NULL
  );

  CREATE TABLE IF NOT EXISTS prescriptions (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    patient_id INTEGER NOT NULL,
    doctor_id INTEGER NOT NULL,
    medication TEXT NOT NULL,
    dosage TEXT NOT NULL,
    instructions TEXT,
    status TEXT NOT NULL DEFAULT 'active',
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (patient_id) REFERENCES users(id) ON DELETE CASCADE,
    FOREIGN KEY (doctor_id) REFERENCES users(id) ON DELETE CASCADE
  );
`);

const ensureColumn = (table, column, definition) => {
  const columns = db.prepare(`PRAGMA table_info(${table})`).all();
  if (!columns.some((item) => item.name === column)) {
    db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`);
  }
};

ensureColumn("users", "email_verified", "INTEGER NOT NULL DEFAULT 0");
ensureColumn("users", "verification_token", "TEXT");
ensureColumn("users", "verification_expires", "TEXT");
ensureColumn("users", "reset_token_hash", "TEXT");
ensureColumn("users", "reset_expires", "TEXT");
ensureColumn("medical_records", "file_name", "TEXT");
ensureColumn("medical_records", "file_path", "TEXT");
ensureColumn("medical_records", "mime_type", "TEXT");
ensureColumn("notifications", "delivery_error", "TEXT");

const demoEmail = "demo@ehospital.local";
let demoUser = db.prepare("SELECT id FROM users WHERE email = ?").get(demoEmail);

if (!demoUser) {
  const result = db.prepare(`
    INSERT INTO users (full_name, email, password_hash, role)
    VALUES (?, ?, ?, 'patient')
  `).run("Rohan Patel", demoEmail, bcrypt.hashSync("demo123", 12));
  demoUser = { id: Number(result.lastInsertRowid) };

  db.prepare(`
    INSERT INTO queue_entries (user_id, token, patient_name, department, wait_minutes, status)
    VALUES (?, 'A-107', 'Rohan Patel', 'Cardiology', 0, 'Now')
  `).run(demoUser.id);

  db.prepare(`
    INSERT INTO queue_entries (user_id, token, patient_name, department, wait_minutes, status)
    VALUES (?, 'A-108', 'You', 'Cardiology', 12, 'Next')
  `).run(demoUser.id);

  db.prepare(`
    INSERT INTO queue_entries (token, patient_name, department, wait_minutes, status)
    VALUES ('A-109', 'Priya Shah', 'Cardiology', 24, 'Waiting')
  `).run();

  const recordInsert = db.prepare(`
    INSERT INTO medical_records (user_id, title, record_type, record_date, doctor, summary)
    VALUES (?, ?, ?, ?, ?, ?)
  `);
  recordInsert.run(
    demoUser.id,
    "Complete Blood Count",
    "report",
    "2026-06-12",
    "Dr. Meera Kapoor",
    "Blood count report within the expected reference range.",
  );
  recordInsert.run(
    demoUser.id,
    "ECG Report",
    "report",
    "2026-05-28",
    "Dr. Meera Kapoor",
    "Routine ECG report. Follow-up was not indicated.",
  );
}

const ensureDemoRecord = (userId, title, recordType, recordDate, doctor, summary) => {
  const existing = db.prepare(`
    SELECT id FROM medical_records
    WHERE user_id = ? AND title = ?
  `).get(userId, title);

  if (!existing) {
    db.prepare(`
      INSERT INTO medical_records (
        user_id, title, record_type, record_date, doctor, summary
      )
      VALUES (?, ?, ?, ?, ?, ?)
    `).run(userId, title, recordType, recordDate, doctor, summary);
  }
};

demoUser = db.prepare("SELECT id FROM users WHERE email = ?").get(demoEmail);
if (demoUser) {
  ensureDemoRecord(
    demoUser.id,
    "Complete Blood Count",
    "Blood test",
    "2026-06-12",
    "Dr. Meera Kapoor",
    "Hemoglobin 14.2 g/dL, white blood cells 7,200 /µL, platelets 245,000 /µL. Results are within the normal reference range.",
  );
  ensureDemoRecord(
    demoUser.id,
    "Lipid Profile",
    "Blood test",
    "2026-07-03",
    "Dr. Meera Kapoor",
    "Total cholesterol 182 mg/dL, LDL 108 mg/dL, HDL 54 mg/dL and triglycerides 112 mg/dL. Overall lipid profile is within the desirable range.",
  );
  ensureDemoRecord(
    demoUser.id,
    "Thyroid Function Test",
    "Blood test",
    "2026-08-18",
    "Dr. Arjun Rao",
    "TSH 2.1 µIU/mL, free T4 1.2 ng/dL. Thyroid function is within the normal reference range.",
  );
  ensureDemoRecord(
    demoUser.id,
    "Chest X-Ray",
    "Radiology",
    "2026-09-10",
    "Dr. Kavita Sharma",
    "Both lungs are clear with no focal consolidation. Heart size and mediastinal contours are normal.",
  );
  ensureDemoRecord(
    demoUser.id,
    "ECG Report",
    "Cardiology",
    "2026-05-28",
    "Dr. Meera Kapoor",
    "Normal sinus rhythm at 72 bpm. No ST-T changes or arrhythmia detected.",
  );
}

db.prepare(`
  UPDATE users
  SET email_verified = 1,
      password_hash = ?
  WHERE email = ?
`).run(bcrypt.hashSync("demo123", 12), demoEmail);

const ensureStaffUser = (fullName, email, password, role) => {
  const existing = db.prepare("SELECT id FROM users WHERE email = ?").get(email);
  if (!existing) {
    db.prepare(`
      INSERT INTO users (full_name, email, password_hash, role, email_verified)
      VALUES (?, ?, ?, ?, 1)
    `).run(fullName, email, bcrypt.hashSync(password, 12), role);
  }
};

ensureStaffUser("Hospital Administrator", "admin@ehospital.local", "admin123", "admin");
ensureStaffUser("Dr. Meera Kapoor", "doctor@ehospital.local", "doctor123", "doctor");

const doctor = db.prepare("SELECT id FROM users WHERE email = ?").get("doctor@ehospital.local");
if (doctor) {
  const scheduleCount = db.prepare(
    "SELECT COUNT(*) AS count FROM doctor_schedules WHERE doctor_id = ?",
  ).get(doctor.id).count;
  if (scheduleCount === 0) {
    const insertSchedule = db.prepare(`
      INSERT INTO doctor_schedules (
        doctor_id, department, schedule_date, start_time, end_time, status
      )
      VALUES (?, ?, ?, ?, ?, 'available')
    `);
    insertSchedule.run(doctor.id, "Cardiology", "2026-12-11", "09:00", "13:00");
    insertSchedule.run(doctor.id, "Cardiology", "2026-12-12", "14:00", "18:00");
  }
}

export default db;
