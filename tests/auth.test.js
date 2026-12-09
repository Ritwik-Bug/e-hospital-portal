import request from "supertest";
import { describe, expect, it } from "vitest";
import app from "../server/index.js";

describe("authentication flow", () => {
  it("registers, verifies, logs in, and rejects invalid credentials", async () => {
    const email = `patient-${Date.now()}@example.com`;
    const registered = await request(app)
      .post("/api/auth/register")
      .send({ fullName: "Test Patient", email, password: "secret123" })
      .expect(201);

    expect(registered.body.token).toBeTruthy();
    expect(registered.body.verificationToken).toBeTruthy();

    await request(app)
      .post("/api/auth/verify")
      .send({ token: registered.body.verificationToken })
      .expect(200);

    const login = await request(app)
      .post("/api/auth/login")
      .send({ email, password: "secret123" })
      .expect(200);

    expect(login.body.user.email).toBe(email);

    await request(app)
      .post("/api/auth/login")
      .send({ email, password: "wrong-password" })
      .expect(401);
  });
});
