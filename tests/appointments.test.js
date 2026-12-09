import request from "supertest";
import { describe, expect, it } from "vitest";
import app from "../server/index.js";

describe("appointment persistence flow", () => {
  it("creates an appointment and reads it back for the authenticated patient", async () => {
    const email = `appointment-${Date.now()}@example.com`;
    const register = await request(app)
      .post("/api/auth/register")
      .send({ fullName: "Appointment Patient", email, password: "secret123" })
      .expect(201);

    const created = await request(app)
      .post("/api/appointments")
      .set("Authorization", `Bearer ${register.body.token}`)
      .send({ department: "Cardiology", appointmentDate: "2026-12-15" })
      .expect(201);

    expect(created.body.appointment.department).toBe("Cardiology");

    const readBack = await request(app)
      .get("/api/appointments")
      .set("Authorization", `Bearer ${register.body.token}`)
      .expect(200);

    expect(readBack.body.appointments).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ id: created.body.appointment.id, status: "requested" }),
      ]),
    );

    await request(app)
      .get("/api/appointments")
      .expect(401);
  });
});
