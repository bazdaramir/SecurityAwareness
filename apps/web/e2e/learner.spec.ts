import { expect, test } from "@playwright/test";
import { ACCOUNTS, DEMO_PASSWORD, expectNoSeriousAccessibilityIssues, navigateTo, shot, signIn } from "./helpers";

test.describe("authentication", () => {
  test("login page is accessible and rejects bad credentials", async ({ page }) => {
    await page.goto("/");
    await expect(page.getByRole("heading", { name: "Sign in" })).toBeVisible();
    await expectNoSeriousAccessibilityIssues(page, "login");
    await shot(page, "01-login");

    await page.getByLabel("Work email").fill(ACCOUNTS.newLearner);
    await page.getByLabel("Password").fill("definitely-not-the-password");
    await page.getByRole("button", { name: "Sign in" }).click();
    await expect(page.getByRole("alert")).toContainText(/invalid email or password/i);
    await shot(page, "02-login-error");
  });

  test("keyboard-only sign-in works and focus is visible", async ({ page }) => {
    await page.goto("/");
    const email = page.getByLabel("Work email");
    await email.focus();
    const focusRing = await email.evaluate((el) => {
      const style = getComputedStyle(el);
      return `${style.outlineStyle} ${style.outlineWidth}`;
    });
    expect(focusRing).not.toContain("none");
    await page.keyboard.type(ACCOUNTS.learner);
    await page.keyboard.press("Tab");
    await page.keyboard.type(DEMO_PASSWORD);
    await page.keyboard.press("Enter");
    await expect(page.locator("main")).toBeVisible();
    await expect(page.getByRole("heading", { name: /welcome back/i })).toBeVisible();
  });

  test("sign out ends the session", async ({ page }) => {
    await signIn(page, ACCOUNTS.learner);
    await page.getByRole("button", { name: "Sign out" }).click();
    await expect(page.getByRole("heading", { name: "Sign in" })).toBeVisible();
    await page.goto("/profile");
    await expect(page.getByRole("heading", { name: "Sign in" })).toBeVisible();
  });
});

test.describe("learner experience", () => {
  test("home shows an explained recommendation and the rule trace", async ({ page }) => {
    await signIn(page, ACCOUNTS.learner);
    await expect(page.getByRole("heading", { name: /welcome back/i })).toBeVisible();
    await expect(page.getByText("Why this scenario?")).toBeVisible();
    await shot(page, "03-learner-home");
    await expectNoSeriousAccessibilityIssues(page, "learner home");

    await page.getByRole("button", { name: /how was this chosen/i }).click();
    await expect(page.getByText(/rules checked in order/i)).toBeVisible();
    await expect(page.getByText(/applies/).first()).toBeVisible();
    await expect(page.getByText(/Top scenario comparisons/i)).toBeVisible();
    await shot(page, "04-why-this-scenario");
  });

  test("a new learner sees an evidence-based empty state, not a fake score", async ({ page }) => {
    await signIn(page, ACCOUNTS.newLearner);
    await navigateTo(page, "My skills");
    await expect(page.getByRole("heading", { name: "Security awareness profile" })).toBeVisible();
    await expect(page.getByText("Not enough evidence yet").first()).toBeVisible();
    await shot(page, "05-new-learner-profile");
    await expectNoSeriousAccessibilityIssues(page, "new learner profile");
  });

  test("player: inspect, decide, feedback, debrief, then targeted follow-up", async ({ page }) => {
    await signIn(page, ACCOUNTS.learner);
    await navigateTo(page, "Scenario library");
    await expect(page.getByRole("heading", { name: "Scenario library" })).toBeVisible();
    await expectNoSeriousAccessibilityIssues(page, "library");
    await shot(page, "06-library");

    await page.locator("section.card", { hasText: "Urgent Finance Request" }).getByRole("button", { name: "Start" }).click();
    await expect(page.getByRole("heading", { name: "Urgent Finance Request" })).toBeVisible();
    await expect(page.getByText("Confidential – acquisition deposit needed today")).toBeVisible();
    await shot(page, "07-player-email");
    await expectNoSeriousAccessibilityIssues(page, "scenario player");

    await page.getByRole("button", { name: /check the sender/i }).click();
    await expect(page.getByText(/lookalike/i)).toBeVisible();

    await page.getByRole("button", { name: /process the payment now/i }).click();
    await expect(page.getByText("What happened")).toBeVisible();
    await expect(page.getByText(/risky choice/i)).toBeVisible();
    await shot(page, "08-player-feedback");

    await page.getByRole("button", { name: "Continue" }).click();
    await expect(page.getByRole("heading", { name: /funds sent to attackers/i })).toBeVisible();
    await page.getByRole("link", { name: "See your debrief" }).click();

    await expect(page.getByRole("heading", { name: "Your decisions" })).toBeVisible();
    await expect(page.getByText(/safest option was/i)).toBeVisible();
    await expect(page.getByText(/short refresher/i)).toBeVisible();
    await shot(page, "09-debrief");
    await expectNoSeriousAccessibilityIssues(page, "debrief");

    await page.getByRole("link", { name: "Next practice" }).click();
    await expect(page.getByText("Follow-up practice")).toBeVisible();
    await expect(page.getByText(/Urgent Finance Request/).first()).toBeVisible();
    await shot(page, "10-followup-recommendation");

    await page.getByRole("link", { name: /refresher/i }).click();
    await expect(page.getByRole("heading", { name: /pause and verify urgent requests/i })).toBeVisible();
    await expect(page.getByText("Key actions")).toBeVisible();
    await shot(page, "11-training");
    await expectNoSeriousAccessibilityIssues(page, "training");
  });

  test("skill profile explains each level and shows history", async ({ page }) => {
    await signIn(page, ACCOUNTS.learner);
    await navigateTo(page, "My skills");
    await expect(page.getByRole("heading", { name: "Security awareness profile" })).toBeVisible();
    await page.getByRole("button", { name: /urgency resistance/i }).first().click();
    await expect(page.getByText(/Why we think this/i)).toBeVisible();
    await expect(page.getByText(/observed decision/i).first()).toBeVisible();
    await shot(page, "12-skill-profile");
    await expectNoSeriousAccessibilityIssues(page, "skill profile");

    await navigateTo(page, "History");
    await expect(page.getByRole("heading", { name: "History" })).toBeVisible();
    await shot(page, "13-history");
  });
});
