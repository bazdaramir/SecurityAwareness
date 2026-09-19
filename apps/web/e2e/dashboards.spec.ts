import { expect, test } from "@playwright/test";
import { ACCOUNTS, expectNoSeriousAccessibilityIssues, navigateTo, shot, signIn } from "./helpers";

test("manager sees aggregate team patterns only", async ({ page }) => {
  await signIn(page, ACCOUNTS.manager);
  await navigateTo(page, "Team patterns");
  await expect(page.getByRole("heading", { name: "Team patterns" })).toBeVisible();
  await expect(page.getByText(/individual results are not available/i)).toBeVisible();
  await expect(page.getByRole("link", { name: "People & roles" })).toHaveCount(0);
  await shot(page, "20-manager-team");
  await expectNoSeriousAccessibilityIssues(page, "team dashboard");
});

test("program overview separates metric layers and filters", async ({ page }) => {
  await signIn(page, ACCOUNTS.admin);
  await navigateTo(page, "Overview");
  await expect(page.getByRole("heading", { name: "Program overview" })).toBeVisible();
  await expect(page.getByRole("heading", { level: 2, name: /^Behavior/ }).first()).toBeVisible();
  await expect(page.getByRole("heading", { level: 2, name: /^Skills/ }).first()).toBeVisible();
  await expect(page.getByText("Safe decisions").first()).toBeVisible();
  await expect(page.getByText(/simulated scenarios/i).first()).toBeVisible();
  await shot(page, "21-program-overview");
  await expectNoSeriousAccessibilityIssues(page, "program overview");

  await page.getByLabel("Topic").selectOption({ label: "Phishing" });
  await expect(page.getByText("Safe decisions").first()).toBeVisible();
  await shot(page, "22-program-filtered");
});

test("scenario effectiveness lists calibration flags and drills into a scenario", async ({ page }) => {
  await signIn(page, ACCOUNTS.admin);
  await navigateTo(page, "Scenario effectiveness");
  await expect(page.getByRole("heading", { name: "Scenario effectiveness" })).toBeVisible();
  await shot(page, "23-scenario-effectiveness");
  await expectNoSeriousAccessibilityIssues(page, "scenario effectiveness");

  await page.getByRole("link", { name: "Urgent Finance Request" }).click();
  await expect(page.getByText("Authored difficulty")).toBeVisible();
  await expect(page.getByText(/what do you do\?/i).first()).toBeVisible();
  await shot(page, "24-scenario-detail");
});

test("leadership view shows themes, maturity and operational indicators", async ({ page }) => {
  await signIn(page, ACCOUNTS.leader);
  await navigateTo(page, "Human risk");
  await expect(page.getByRole("heading", { name: "Human risk" })).toBeVisible();
  await expect(page.getByText("Program maturity")).toBeVisible();
  await expect(page.getByText(/Promoting Awareness & Behavior Change/)).toBeVisible();
  await shot(page, "25-leadership");
  await expectNoSeriousAccessibilityIssues(page, "leadership");
});

test("executive view is concise and carries no individual data", async ({ page }) => {
  await signIn(page, ACCOUNTS.executive);
  await expect(page.getByRole("heading", { name: /security behavior at a glance/i })).toBeVisible();
  await expect(page.getByText(/no individual results are shown/i)).toBeVisible();
  await expect(page.getByText("Suggested actions")).toBeVisible();
  await expect(page.getByRole("link", { name: "Overview" })).toHaveCount(0);
  await shot(page, "26-executive");
  await expectNoSeriousAccessibilityIssues(page, "executive");
});

test("auditor sees the audit log and nothing else", async ({ page }) => {
  await signIn(page, ACCOUNTS.auditor);
  await expect(page.getByRole("heading", { name: "Audit log" })).toBeVisible();
  await expect(page.getByRole("table")).toContainText("auth.login_succeeded");
  await expect(page.getByRole("link", { name: "Overview" })).toHaveCount(0);
  await shot(page, "27-audit");
});

test("individual drill-down requires a stated purpose", async ({ page }) => {
  await signIn(page, ACCOUNTS.admin);
  await navigateTo(page, "People & roles");
  await expect(page.getByRole("heading", { name: "People & roles" })).toBeVisible();
  await page.getByRole("button", { name: "Skills…" }).first().click();
  await expect(page.getByText(/recorded in the audit log/i)).toBeVisible();
  await page.getByLabel("Purpose of access").fill("Preparing a supportive coaching conversation");
  await page.getByRole("button", { name: "View profile" }).click();
  await expect(page.getByText(/must not be used for punitive action/i)).toBeVisible();
  await shot(page, "28-individual-access");
});
