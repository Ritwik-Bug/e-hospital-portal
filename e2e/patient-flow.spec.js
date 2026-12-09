import { expect, test } from "@playwright/test";

test("patient logs in and books an appointment", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Log in" }).click();
  await page.getByRole("button", { name: /Patient demo/ }).click();

  await expect(page.getByRole("button", { name: "Rohan" })).toBeVisible();
  await expect(page.getByText("Logged in as Patient.")).toBeVisible();
  await expect(page.getByText("Logged in as Patient.")).toBeHidden({ timeout: 6000 });

  await page.getByRole("button", { name: "Access my records" }).click();
  await expect(page.getByRole("heading", { name: "Your records" })).toBeVisible();
  await expect(
    page.locator(".records-modal").getByRole("button", { name: /Complete Blood Count/ }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Close" }).click();

  await page.getByRole("button", { name: "Book an appointment" }).click();
  await page.locator('select[name="department"]').selectOption({ label: "Cardiology" });
  await page.locator('input[name="appointmentDate"]').fill("2026-12-20");
  await page.getByRole("button", { name: "Find available doctors" }).click();

  await expect(page.getByText("Appointment request received!")).toBeVisible();
});
