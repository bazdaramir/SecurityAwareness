import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { expect, test } from "@playwright/test";
import { ACCOUNTS, expectNoHorizontalOverflow, navigateTo, shot, signIn } from "./helpers";

const VIEWPORTS = [
  { name: "mobile", width: 390, height: 844 },
  { name: "tablet", width: 834, height: 1112 },
  { name: "desktop", width: 1360, height: 900 },
];

for (const viewport of VIEWPORTS) {
  test(`learner pages fit ${viewport.name} without horizontal scrolling`, async ({ page }) => {
    await page.setViewportSize({ width: viewport.width, height: viewport.height });
    await signIn(page, ACCOUNTS.learner);
    await expectNoHorizontalOverflow(page, `${viewport.name} home`);
    await shot(page, `40-${viewport.name}-home`);

    await navigateTo(page, "My skills");
    await expect(page.getByRole("heading", { name: "Security awareness profile" })).toBeVisible();
    await expectNoHorizontalOverflow(page, `${viewport.name} profile`);
    await shot(page, `41-${viewport.name}-profile`);
  });
}

test("program dashboard fits a tablet viewport", async ({ page }) => {
  await page.setViewportSize({ width: 834, height: 1112 });
  await signIn(page, ACCOUNTS.admin);
  await navigateTo(page, "Overview");
  await expect(page.getByRole("heading", { name: "Program overview" })).toBeVisible();
  await expectNoHorizontalOverflow(page, "tablet program overview");
  await shot(page, "42-tablet-program");
});

test("scenario player fits a mobile viewport", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await signIn(page, ACCOUNTS.learner);
  await navigateTo(page, "Scenario library");
  await page.locator("section.card", { hasText: "Mailbox Almost Full" }).getByRole("button", { name: "Start" }).click();
  await expect(page.getByText("What do you do?")).toBeVisible();
  await expectNoHorizontalOverflow(page, "mobile player");
  await shot(page, "43-mobile-player");
  await page.getByRole("button", { name: "Exit" }).click();
});

test("simulated links are inert, no credential input exists, and answers are not leaked", async ({ page }) => {
  page.on("dialog", (dialog) => dialog.accept());
  await signIn(page, ACCOUNTS.newLearner);
  await navigateTo(page, "Scenario library");
  await page.locator("section.card", { hasText: "Parcel Redelivery Fee" }).getByRole("button", { name: "Start" }).click();
  await expect(page.getByText(/ParcelSwift/).first()).toBeVisible();

  expect(await page.locator("a[href^='http']").count(), "scenario artifacts must not contain real anchors").toBe(0);
  expect(await page.locator("input, textarea").count(), "the player must not contain any input field").toBe(0);

  const markup = await page.content();
  expect(markup.includes("delivery-fee.com/HF22871"), "displayed link text is shown").toBe(true);
  expect(markup.includes("Mobile number sender"), "inspection results must stay hidden until inspected").toBe(false);
  expect(markup.toLowerCase().includes("classification"), "option classifications must not reach the browser").toBe(false);

  await page.getByRole("button", { name: /check the sender/i }).click();
  await expect(page.getByText(/not a delivery company/i)).toBeVisible();
  await page.getByRole("button", { name: "Exit" }).click();
});

test("source contains no raw HTML injection sinks", async () => {
  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../src");
  const files: string[] = [];
  const walk = (dir: string) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) walk(full);
      else if (/\.(ts|tsx)$/.test(entry.name)) files.push(full);
    }
  };
  walk(root);
  const offenders = files.filter((f) => /dangerouslySetInnerHTML|innerHTML\s*=/.test(readFileSync(f, "utf8")));
  expect(offenders, "React escaping must not be bypassed").toEqual([]);
});
