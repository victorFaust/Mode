import { expect, test, type Page } from "@playwright/test";
import { expectAccessible, signIn, unique } from "./helpers";

async function startGroup(page: Page, people: string[], name: string): Promise<void> {
  await page.getByRole("button", { name: "Chat", exact: true }).click();
  await page.getByRole("button", { name: "New chat" }).click();
  const dialog = page.getByRole("dialog");
  for (const person of people) {
    await dialog.getByRole("combobox", { name: "To" }).fill(person.split(" ")[0]);
    await dialog.getByRole("option", { name: new RegExp(person) }).click();
  }
  await dialog.getByLabel("Group name").fill(name);
  await dialog.getByRole("button", { name: "Start chat" }).click();
  await expect(page.getByRole("heading", { level: 2, name })).toBeVisible();
}

test("group chat: create, add, rename, remove and leave, seen live by another member", async ({ page, browser }) => {
  const name = `Desk ${unique()}`;
  await signIn(page, "Ada Okafor");
  await startGroup(page, ["Bola Adeyemi", "Chidi Nwosu"], name);
  const log = page.getByRole("log").first();

  const bolaContext = await browser.newContext();
  const bola = await bolaContext.newPage();
  await signIn(bola, "Bola Adeyemi");
  await bola.getByRole("button", { name: new RegExp(name) }).first().click();
  await expect(bola.getByRole("heading", { level: 2, name })).toBeVisible();

  const composer = page.getByRole("textbox", { name: `Message ${name}` });
  await composer.fill(`Kick-off for ${name}`);
  await composer.press("Enter");
  await expect(bola.getByText(`Kick-off for ${name}`)).toBeVisible();

  await page.getByRole("button", { name: "Members" }).click();
  await page.getByRole("button", { name: "Add people" }).click();
  const add = page.getByRole("dialog", { name: "Add people" });
  await add.getByRole("combobox").fill("Deborah");
  await add.getByRole("option", { name: /Deborah Eze/ }).click();
  await add.getByRole("button", { name: "Add" }).click();
  await expect(log.getByText("Ada Okafor added Deborah Eze")).toBeVisible();
  await expect(bola.getByText("Ada Okafor added Deborah Eze")).toBeVisible();
  await expect(page.getByRole("list", { name: "4 members" })).toBeVisible();

  const renamed = `${name} v2`;
  await page.getByRole("button", { name: "Rename group" }).click();
  await page.getByRole("dialog", { name: "Rename group chat" }).getByLabel("Group name").fill(renamed);
  await page.getByRole("dialog", { name: "Rename group chat" }).getByRole("button", { name: "Save" }).click();
  await expect(page.getByRole("heading", { level: 2, name: renamed })).toBeVisible();
  await expect(bola.getByRole("heading", { level: 2, name: renamed })).toBeVisible();

  await page.getByRole("button", { name: "Remove Deborah Eze from the chat" }).click();
  await page.getByRole("dialog", { name: "Remove Deborah Eze?" }).getByRole("button", { name: "Remove" }).click();
  await expect(log.getByText("Ada Okafor removed Deborah Eze")).toBeVisible();

  // Only the person who started the group can remove others; anyone can leave.
  await bola.getByRole("button", { name: "Members" }).click();
  await expect(bola.getByRole("button", { name: /^Remove / })).toHaveCount(0);
  await bola.getByRole("button", { name: "Leave chat" }).click();
  await bola.getByRole("dialog", { name: "Leave this chat?" }).getByRole("button", { name: "Leave" }).click();
  await expect(bola.getByRole("heading", { level: 2, name: renamed })).toHaveCount(0);
  await expect(log.getByText("Bola Adeyemi left the chat")).toBeVisible();
  await expectAccessible(page);
  await bolaContext.close();
});

test("adding people to a direct chat starts a new group", async ({ page }) => {
  await signIn(page, "Ada Okafor");
  await page.getByRole("button", { name: "Chat", exact: true }).click();
  await page.getByRole("button", { name: "New chat" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("combobox", { name: "To" }).fill("Emeka");
  await dialog.getByRole("option", { name: /Emeka Obi/ }).click();
  await dialog.getByRole("button", { name: "Start chat" }).click();
  await expect(page.getByRole("heading", { level: 2, name: "Emeka Obi" })).toBeVisible();

  await page.getByRole("button", { name: "Members" }).click();
  await page.getByRole("button", { name: "Add people" }).click();
  const add = page.getByRole("dialog", { name: "Add people" });
  await expect(add).toContainText("This starts a new group chat with Emeka Obi");
  await add.getByRole("combobox").fill("Funke");
  await add.getByRole("option", { name: /Funke Bello/ }).click();
  await add.getByRole("button", { name: "Start group" }).click();
  await expect(page.getByRole("heading", { level: 2, name: /Emeka Obi, Funke Bello|Funke Bello, Emeka Obi/ })).toBeVisible();
});
