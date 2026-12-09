import request from "supertest";
import { describe, expect, it } from "vitest";
import app from "../server/index.js";

describe("patient dashboard flow", () => {
  it("returns patient data and allows cancellation/rescheduling", async () => {
    const email = `dashboard-${Date.now()}@example.com`;
    const patient = await request(app)
      .post("/api/auth/register")
      .send({ fullName: "Dashboard Patient", email, password: "secret123" })
      .expect(201);

    const appointment = await request(app)
      .post("/api/appointments")
      .set("Authorization", `Bearer ${patient.body.token}`)
      .send({ department: "Cardiology", appointmentDate: "2026-12-20" })
      .expect(201);

    const dashboard = await request(app)
      .get("/api/patient/dashboard")
      .set("Authorization", `Bearer ${patient.body.token}`)
      .expect(200);

    expect(dashboard.body.profile.email).toBe(email);
    expect(dashboard.body.appointments).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ id: appointment.body.appointment.id }),
      ]),
    );

    await request(app)
      .patch(`/api/appointments/${appointment.body.appointment.id}`)
      .set("Authorization", `Bearer ${patient.body.token}`)
      .send({ appointmentDate: "2026-12-22" })
      .expect(200);

    await request(app)
      .patch(`/api/appointments/${appointment.body.appointment.id}`)
      .set("Authorization", `Bearer ${patient.body.token}`)
      .send({ status: "cancelled" })
      .expect(200);

    const updated = await request(app)
      .get("/api/appointments")
      .set("Authorization", `Bearer ${patient.body.token}`)
      .expect(200);

    expect(updated.body.appointments[0].status).toBe("cancelled");
  });
});
