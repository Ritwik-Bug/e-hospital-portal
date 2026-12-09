import request from "supertest";
import { describe, expect, it } from "vitest";
import app from "../server/index.js";

describe("administrative management flow", () => {
  it("uses admin authentication to confirm an appointment and create a record", async () => {
    const patientEmail = `admin-flow-${Date.now()}@example.com`;
    const patient = await request(app)
      .post("/api/auth/register")
      .send({ fullName: "Admin Flow Patient", email: patientEmail, password: "secret123" })
      .expect(201);

    const appointment = await request(app)
      .post("/api/appointments")
      .set("Authorization", `Bearer ${patient.body.token}`)
      .send({ department: "Neurology", appointmentDate: "2026-12-20" })
      .expect(201);

    const admin = await request(app)
      .post("/api/auth/login")
      .send({ email: "admin@ehospital.local", password: "admin123" })
      .expect(200);

    await request(app)
      .patch(`/api/admin/appointments/${appointment.body.appointment.id}`)
      .set("Authorization", `Bearer ${admin.body.token}`)
      .send({ status: "confirmed" })
      .expect(200);

    const record = await request(app)
      .post("/api/admin/medical-records")
      .set("Authorization", `Bearer ${admin.body.token}`)
      .send({
        patientEmail,
        title: "Neurology Consultation",
        recordType: "visit-summary",
        recordDate: "2026-12-20",
        doctor: "Dr. Meera Kapoor",
        summary: "Consultation completed.",
      })
      .expect(201);

    await request(app)
      .post(`/api/medical-records/${record.body.recordId}/file`)
      .set("Authorization", `Bearer ${admin.body.token}`)
      .attach("file", Buffer.from("%PDF-1.4 test"), {
        filename: "report.pdf",
        contentType: "application/pdf",
      })
      .expect(200);

    const downloaded = await request(app)
      .get(`/api/medical-records/${record.body.recordId}/file`)
      .set("Authorization", `Bearer ${patient.body.token}`)
      .expect(200);

    expect(downloaded.body.toString()).toContain("%PDF-1.4");

    const overview = await request(app)
      .get("/api/admin/overview")
      .set("Authorization", `Bearer ${admin.body.token}`)
      .expect(200);

    expect(overview.body.appointments).toBeGreaterThanOrEqual(1);
    expect(overview.body.records).toBeGreaterThanOrEqual(1);
  });

  describe("clinical workflow", () => {
    it("creates a doctor schedule, visit note and prescription", async () => {
      const patientEmail = `clinical-${Date.now()}@example.com`;
      const patient = await request(app)
        .post("/api/auth/register")
        .send({ fullName: "Clinical Patient", email: patientEmail, password: "secret123" })
        .expect(201);

      const doctor = await request(app)
        .post("/api/auth/login")
        .send({ email: "doctor@ehospital.local", password: "doctor123" })
        .expect(200);

      await request(app)
        .post("/api/admin/schedules")
        .set("Authorization", `Bearer ${doctor.body.token}`)
        .send({
          department: "Cardiology",
          scheduleDate: "2026-12-22",
          startTime: "10:00",
          endTime: "12:00",
        })
        .expect(201);

      await request(app)
        .post("/api/admin/visit-notes")
        .set("Authorization", `Bearer ${doctor.body.token}`)
        .send({
          patientEmail,
          diagnosis: "Routine cardiac review",
          note: "Patient is stable. Continue current care plan.",
          followUpDate: "2027-01-22",
        })
        .expect(201);

      await request(app)
        .post("/api/admin/prescriptions")
        .set("Authorization", `Bearer ${doctor.body.token}`)
        .send({
          patientEmail,
          medication: "Atorvastatin",
          dosage: "10 mg once daily",
          instructions: "Take after dinner.",
        })
        .expect(201);

      const schedules = await request(app)
        .get("/api/admin/schedules")
        .set("Authorization", `Bearer ${doctor.body.token}`)
        .expect(200);
      const notes = await request(app)
        .get("/api/admin/visit-notes")
        .set("Authorization", `Bearer ${doctor.body.token}`)
        .expect(200);
      const prescriptions = await request(app)
        .get("/api/admin/prescriptions")
        .set("Authorization", `Bearer ${doctor.body.token}`)
        .expect(200);

      expect(schedules.body.schedules).toEqual(
        expect.arrayContaining([expect.objectContaining({ department: "Cardiology" })]),
      );
      expect(notes.body.notes).toEqual(
        expect.arrayContaining([expect.objectContaining({ patientName: "Clinical Patient" })]),
      );
      expect(prescriptions.body.prescriptions).toEqual(
        expect.arrayContaining([expect.objectContaining({ medication: "Atorvastatin" })]),
      );
      expect(patient.body.user.role).toBe("patient");
    });

    describe("hospital analytics", () => {
      it("returns status, department, queue and clinical metrics", async () => {
        const admin = await request(app)
          .post("/api/auth/login")
          .send({ email: "admin@ehospital.local", password: "admin123" })
          .expect(200);

        const analytics = await request(app)
          .get("/api/admin/analytics")
          .set("Authorization", `Bearer ${admin.body.token}`)
          .expect(200);

        expect(analytics.body.appointmentsByStatus).toBeInstanceOf(Array);
        expect(analytics.body.appointmentsByDepartment).toBeInstanceOf(Array);
        expect(analytics.body.queue).toEqual(
          expect.objectContaining({ total: expect.any(Number) }),
        );
        expect(analytics.body.clinical).toEqual(
          expect.objectContaining({
            prescriptions: expect.any(Number),
            visitNotes: expect.any(Number),
            records: expect.any(Number),
          }),
        );
      });
    });
  });
});
