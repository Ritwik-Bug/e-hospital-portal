import { expect, test } from "@playwright/test";

test("doctor creates a schedule and visit note", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Log in" }).click();
  await page.getByPlaceholder("you@example.com").fill("doctor@ehospital.local");
  await page.getByPlaceholder("Minimum 6 characters").fill("doctor123");
  await page.getByRole("button", { name: "Log in securely" }).click();

  await expect(page.getByRole("heading", { name: "Overview" })).toBeVisible();

  await page.getByRole("button", { name: "Doctor schedule" }).click();
  await page.locator('input[name="department"]').fill("Neurology");
  await page.locator('input[name="scheduleDate"]').fill("2026-12-24");
  await page.locator('input[name="startTime"]').fill("09:00");
  await page.locator('input[name="endTime"]').fill("12:00");
  await page.getByRole("button", { name: "Create schedule" }).click();

  await expect(
    page.locator(".clinical-list").getByText(/Dr\. Meera Kapoor · Neurology/),
  ).toBeVisible();

  await page.getByRole("button", { name: "Visit notes" }).click();
  await page.locator('input[name="patientEmail"]').fill("demo@ehospital.local");
  await page.locator('input[name="diagnosis"]').fill("Routine neurological review");
  await page.locator('textarea[name="note"]').fill("Patient is stable. Continue current care plan.");
  await page.getByRole("button", { name: "Save visit note" }).click();

  await expect(
    page.locator(".clinical-list").getByText(/Routine neurological review/),
  ).toBeVisible();
});
