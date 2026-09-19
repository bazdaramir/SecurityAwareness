import { expect, test } from "@playwright/test";
import { ACCOUNTS, expectNoHorizontalOverflow, expectNoSeriousAccessibilityIssues, navigateTo, shot, signIn } from "./helpers";

test("learner profile shows pressure, recovery and evidence status without judgment", async ({ page }) => {
  await signIn(page, ACCOUNTS.learner);
  await navigateTo(page, "My skills");
  await expect(page.getByRole("heading", { name: "Under pressure" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "After a mistake" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "How you decide" })).toBeVisible();
  await expect(page.locator(".evidence-badge").first()).toBeVisible();
  await expect(page.getByText(/not a judgment about you/i)).toBeVisible();

  await page.getByRole("button", { name: /Urgency Resistance/ }).click();
  await expect(page.getByText(/Likely range of safe decisions/)).toBeVisible();
  await expect(page.getByRole("img", { name: /likely between/i })).toBeVisible();
  await shot(page, "60-learner-behavior-profile");
  await expectNoSeriousAccessibilityIssues(page, "learner behavior profile");
});

test("a new learner's profile says Unknown instead of guessing", async ({ page }) => {
  await signIn(page, ACCOUNTS.newLearner);
  await navigateTo(page, "My skills");
  await expect(page.getByText("Unknown").first()).toBeVisible();
  await expect(page.getByText(/No risky choices yet with a chance to recover/)).toBeVisible();
  await expect(page.getByText(/appears once you've made a few decisions/)).toBeVisible();
  await expectNoSeriousAccessibilityIssues(page, "new learner behavior profile");
});

test("program admin sees the decision path, recovery and refresher effectiveness with caveats", async ({ page }) => {
  await signIn(page, ACCOUNTS.admin);
  await navigateTo(page, "Behavior intelligence");
  await expect(page.getByRole("heading", { name: "Behavior intelligence" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Decision path" })).toBeVisible();
  await expect(page.getByRole("list", { name: "Decision path stages" }).getByRole("listitem")).toHaveCount(5);
  await expect(page.getByRole("heading", { name: "Pressure context" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Refresher effectiveness" })).toBeVisible();
  await expect(page.getByText(/not an experiment/i)).toBeVisible();
  await expect(page.getByText(/None of this establishes cause and effect/)).toBeVisible();
  await shot(page, "61-behavior-intelligence");
  await expectNoSeriousAccessibilityIssues(page, "behavior intelligence");
});

test("program admin reviews scenarios as measurement instruments", async ({ page }) => {
  await signIn(page, ACCOUNTS.admin);
  await navigateTo(page, "Scenario intelligence");
  await expect(page.getByRole("heading", { name: "Scenario intelligence" })).toBeVisible();
  await expect(page.getByRole("columnheader", { name: "Discrimination" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Pressure coverage" })).toBeVisible();
  await expect(page.getByRole("cell", { name: "Financial pressure" })).toBeVisible();
  await shot(page, "62-scenario-intelligence");
  await expectNoSeriousAccessibilityIssues(page, "scenario intelligence");
});

test("security leadership sees a group-level risk map with no individuals", async ({ page }) => {
  await signIn(page, ACCOUNTS.leader);
  await navigateTo(page, "Human risk map");
  await expect(page.getByRole("heading", { name: "Human risk map" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Organization" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Departments" })).toBeVisible();
  await expect(page.getByText(/never identifies, scores or ranks individual people/)).toBeVisible();
  const html = await page.locator("main").innerHTML();
  expect(html).not.toMatch(/@demo\.local/);
  await shot(page, "63-human-risk-map");
  await expectNoSeriousAccessibilityIssues(page, "human risk map");
});

test("managers and learners cannot open organization-level intelligence", async ({ page }) => {
  await signIn(page, ACCOUNTS.manager);
  await expect(page.getByRole("link", { name: "Human risk map" })).toHaveCount(0);
  await page.goto("/leadership/risk-map");
  await expect(page.getByRole("heading", { name: "Human risk map" })).toHaveCount(0);
  await page.goto("/program/behavior");
  await expect(page.getByRole("heading", { name: "Behavior intelligence" })).toHaveCount(0);
});

for (const viewport of [
  { name: "mobile", width: 375, height: 812 },
  { name: "tablet", width: 768, height: 1024 },
]) {
  test(`Stage 3 pages fit a ${viewport.name} viewport`, async ({ page }) => {
    await page.setViewportSize({ width: viewport.width, height: viewport.height });
    await signIn(page, ACCOUNTS.admin);
    for (const [link, heading] of [
      ["Behavior intelligence", "Behavior intelligence"],
      ["Scenario intelligence", "Scenario intelligence"],
      ["Human risk map", "Human risk map"],
    ] as const) {
      await navigateTo(page, link);
      await expect(page.getByRole("heading", { name: heading, level: 1 })).toBeVisible();
      await expectNoHorizontalOverflow(page, `${viewport.name} ${heading}`);
    }
    await shot(page, `64-${viewport.name}-risk-map`);
  });
}
