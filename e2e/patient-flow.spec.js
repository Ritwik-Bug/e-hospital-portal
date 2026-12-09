import { expect, test } from "@playwright/test";

test("patient logs in and books an appointment", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Log in" }).click();
  await page.getByRole("button", { name: /Patient demo/ }).click();

  await expect(page.getByRole("heading", { name: "Overview" })).toBeVisible();
  await expect(page.getByText("Logged in as Patient.")).toBeVisible();
  await expect(page.getByText("Logged in as Patient.")).toBeHidden({ timeout: 6000 });

  await page.getByRole("button", { name: "Appointments" }).click();
  await page.locator('select[name="department"]').selectOption({ label: "Cardiology" });
  await page.locator('input[name="appointmentDate"]').fill("2026-12-20");
  await page.getByRole("button", { name: "Book appointment" }).click();

  await expect(page.getByText("Appointment request received.")).toBeVisible();

  await page.getByRole("button", { name: "Medical records" }).click();
  await expect(page.getByText("Complete Blood Count")).toBeVisible();
});
