import { expect, test } from "@playwright/test";
import { ACCOUNTS, expectNoSeriousAccessibilityIssues, navigateTo, shot, signIn } from "./helpers";

const scenarioKey = `TST-${String(Math.floor(Math.random() * 900) + 100)}`;
const scenarioTitle = `Browser-test scenario ${scenarioKey}`;

test.describe.configure({ mode: "serial" });

test("author creates a scenario from the template, edits it and previews it", async ({ page }) => {
  await signIn(page, ACCOUNTS.author);
  await navigateTo(page, "Scenario studio");
  await expect(page.getByRole("heading", { name: "Scenario studio" })).toBeVisible();
  await shot(page, "30-studio-list");
  await expectNoSeriousAccessibilityIssues(page, "studio list");

  await page.getByLabel("New scenario key").fill(scenarioKey);
  await page.getByRole("button", { name: "Create from template" }).click();
  await expect(page.getByRole("heading", { name: "New scenario" })).toBeVisible();
  await expect(page.getByText("✓ No errors")).toBeVisible();
  await shot(page, "31-studio-editor");
  await expectNoSeriousAccessibilityIssues(page, "studio editor");

  await page.getByLabel("Title").fill(scenarioTitle);
  await page.getByRole("button", { name: "Save draft" }).click();
  await expect(page.getByRole("button", { name: "Saved" })).toBeVisible();

  await page.getByRole("tab", { name: "Steps & decisions" }).click();
  await expect(page.getByRole("button", { name: /message/ }).first()).toBeVisible();
  await shot(page, "32-studio-steps");

  await page.getByRole("tab", { name: "Preview" }).click();
  await page.getByRole("button", { name: "Start preview" }).click();
  await expect(page.getByText("What do you do?")).toBeVisible();
  await page.getByRole("button", { name: "Report the message" }).click();
  await expect(page.getByText("Safe choice")).toBeVisible();
  await shot(page, "33-studio-preview");
});

test("validation blocks an invalid scenario from review", async ({ page }) => {
  await signIn(page, ACCOUNTS.author);
  await navigateTo(page, "Scenario studio");
  await page.getByRole("link", { name: scenarioTitle }).click();
  await page.getByRole("tab", { name: "Overview" }).click();
  await page.getByLabel("Summary").fill("");
  await expect(page.getByText(/error\(s\)/)).toBeVisible();
  await shot(page, "34-studio-validation");
  await page.getByLabel("Summary").fill("A scenario created by the Stage 2 browser test.");
  await expect(page.getByText("✓ No errors")).toBeVisible();
  await page.getByRole("button", { name: "Save draft" }).click();
  await expect(page.getByRole("button", { name: "Saved" })).toBeVisible();
});

test("review and publish workflow enforces separation of duties", async ({ page }) => {
  await signIn(page, ACCOUNTS.author);
  await navigateTo(page, "Scenario studio");
  await page.getByRole("link", { name: scenarioTitle }).click();
  await page.getByRole("button", { name: "Submit for review" }).click();
  await expect(page.getByText("In review").first()).toBeVisible();
  await expect(page.getByRole("button", { name: "Approve" })).toHaveCount(0);
  await shot(page, "35-studio-in-review");

  await page.getByRole("button", { name: "Sign out" }).click();
  await signIn(page, ACCOUNTS.reviewer);
  await navigateTo(page, "Scenario studio");
  await page.getByRole("link", { name: scenarioTitle }).click();
  await page.getByRole("button", { name: "Approve" }).click();
  await expect(page.getByText("Approved").first()).toBeVisible();
  await expect(page.getByRole("button", { name: "Publish" })).toHaveCount(0);

  await page.getByRole("button", { name: "Sign out" }).click();
  await signIn(page, ACCOUNTS.admin);
  await navigateTo(page, "Scenario studio");
  await page.getByRole("link", { name: scenarioTitle }).click();
  await page.getByRole("button", { name: "Publish" }).click();
  await expect(page.getByText("Published").first()).toBeVisible();
  await expect(page.getByText(/read-only/i)).toBeVisible();
  await shot(page, "36-studio-published");
});

test("a published scenario becomes playable for learners", async ({ page }) => {
  await signIn(page, ACCOUNTS.newLearner);
  await navigateTo(page, "Scenario library");
  const card = page.locator("section.card", { hasText: scenarioTitle });
  await expect(card).toBeVisible();
  await card.getByRole("button", { name: "Start" }).click();
  await expect(page.getByRole("heading", { name: scenarioTitle })).toBeVisible();
  await expect(page.getByText("What do you do?")).toBeVisible();
  await shot(page, "37-published-scenario-play");
  await page.getByRole("button", { name: "Exit" }).click();
});

test("the published test scenario is retired again to keep the library clean", async ({ page }) => {
  page.on("dialog", (dialog) => dialog.accept());
  await signIn(page, ACCOUNTS.admin);
  await navigateTo(page, "Scenario studio");
  await page.getByRole("link", { name: scenarioTitle }).click();
  await page.getByRole("button", { name: "Retire" }).click();
  await expect(page.getByText("Retired").first()).toBeVisible();
});
