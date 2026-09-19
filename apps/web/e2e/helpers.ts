import { AxeBuilder } from "@axe-core/playwright";
import { expect, type Page } from "@playwright/test";

export const DEMO_PASSWORD = process.env.DEMO_PASSWORD ?? "";

export const ACCOUNTS = {
  learner: "alex@demo.local",
  newLearner: "learner@demo.local",
  manager: "manager@demo.local",
  admin: "admin@demo.local",
  leader: "ciso@demo.local",
  executive: "exec@demo.local",
  author: "author@demo.local",
  reviewer: "reviewer@demo.local",
  auditor: "auditor@demo.local",
} as const;

export async function signIn(page: Page, email: string) {
  if (!DEMO_PASSWORD) throw new Error("DEMO_PASSWORD must be set (see .env) to run browser tests.");
  await page.goto("/");
  await page.getByLabel("Work email").fill(email);
  await page.getByLabel("Password").fill(DEMO_PASSWORD);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.locator("main")).toBeVisible();
}

/** Below 860px the sidebar is behind a Menu button. */
export async function openNavigation(page: Page) {
  const menu = page.getByRole("button", { name: "Menu" });
  if (await menu.isVisible()) await menu.click();
  await expect(page.getByRole("navigation", { name: "Main" })).toBeVisible();
}

export async function navigateTo(page: Page, link: string) {
  await openNavigation(page);
  await page.getByRole("link", { name: link, exact: true }).click();
}

export async function expectNoSeriousAccessibilityIssues(page: Page, label: string) {
  const results = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"]).analyze();
  const blocking = results.violations.filter((v) => v.impact === "serious" || v.impact === "critical");
  const summary = blocking.map((v) => `${v.id} (${v.impact}) x${v.nodes.length}: ${v.nodes[0]?.target.join(" ")}`).join("\n");
  expect(blocking, `${label} accessibility violations:\n${summary}`).toEqual([]);
}

export async function expectNoHorizontalOverflow(page: Page, label: string) {
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow, `${label} overflows horizontally by ${overflow}px`).toBeLessThanOrEqual(1);
}

export async function shot(page: Page, name: string) {
  await page.screenshot({ path: `e2e/screens/${name}.png`, fullPage: true });
}
