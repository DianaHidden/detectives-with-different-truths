// Three players play a whole game of each mode against the stub (spec 003, T037). The stub shares its state through
// the browser's storage, so the three players are three tabs of one browser context, each logged in as its own
// development account; a fourth tab (an outsider) checks that the chat stays closed to non-players.
import { expect, test, type BrowserContext, type Page } from "@playwright/test";

async function as(context: BrowserContext, name: string, url = "/"): Promise<Page> {
  const page = await context.newPage();
  await page.goto(url);
  await page.getByTestId("dev-account").selectOption(name);
  return page;
}

async function createTable(page: Page, mode: "Mole" | "Competition"): Promise<{ links: string[]; url: string }> {
  // Design 09: one Create Table call; the player is already signed in, so the setup opens with its confirmation.
  await page.getByRole("button", { name: "Create Table", exact: true }).click();
  const setup = page.getByRole("dialog");
  await setup.getByRole("button", { name: mode, exact: true }).click();
  await setup.getByRole("button", { name: "Create table", exact: true }).click();
  await page.waitForURL(/\/table\/\d+$/);
  const links = [
    await page.getByLabel("Invite link for seat 2").inputValue(),
    await page.getByLabel("Invite link for seat 3").inputValue(),
  ];
  return { links, url: page.url() };
}

async function join(context: BrowserContext, name: string, link: string, seat: number): Promise<Page> {
  const page = await context.newPage();
  await page.goto(link);
  await expect(page).toHaveURL(/\/join\/\d+\/\d$/); // the fragment is gone at once
  await page.getByTestId("dev-account").selectOption(name);
  await page.getByRole("button", { name: `Take seat ${seat}` }).click();
  await page.waitForURL(/\/table\/\d+$/);
  return page;
}

/** The desk keeps the chat and the theory in panels (Spotlight, owner 2026-12-17): open them the way a player does. */
const openChat = (page: Page) => page.getByRole("button", { name: /^Table chat/ }).click();
const openTheory = (page: Page) => page.getByRole("button", { name: /^Your theory\./ }).click();

/** Picks one option of the theory editor the way a player does: by its tile. */
const pick = (page: Page, name: RegExp) => page.getByRole("dialog").locator("label").filter({ hasText: name }).click();

test("Mole: three tabs seat, deal, agree on the case, see the winner, chat, and reveal", async ({ context }) => {
  const alice = await as(context, "Alice");
  const { links, url } = await createTable(alice, "Mole");
  expect(links[0]).toMatch(/\/join\/\d+\/1#0x[0-9a-f]{64}$/);
  const bob = await join(context, "Bob", links[0]!, 2);
  const carol = await join(context, "Carol", links[1]!, 3);
  const players = [alice, bob, carol];

  for (const p of players) await expect(p.getByRole("article")).toHaveCount(4, { timeout: 30_000 });

  // The mole's role card names the case; the mole and one honest detective agree on it.
  const roles = await Promise.all(players.map((p) => p.getByRole("region", { name: "Your role" }).innerText()));
  const moleIndex = roles.findIndex((r) => r.includes("You are the mole"));
  expect(moleIndex).toBeGreaterThanOrEqual(0);
  const m = /The case: (.+) with the (.+) in the (.+)\./.exec(roles[moleIndex]!)!;
  const [suspect, tool, room] = [m[1]!.replace(/^the /i, ""), m[2]!, m[3]!];
  const honest = players[(moleIndex + 1) % 3]!;
  const other = players[(moleIndex + 2) % 3]!;

  // Chat, seen by the others; the notice is always there.
  await openChat(alice);
  await alice.getByRole("textbox", { name: "Message" }).fill("I think it was the rope.");
  await alice.getByRole("button", { name: "Send" }).click();
  await openChat(bob);
  await expect(bob.getByText("I think it was the rope.")).toBeVisible();
  await expect(bob.getByText("Chat is not encrypted. Do not share anything secret.")).toBeVisible();

  const dave = await as(context, "Dave (outsider)", url);
  await openChat(dave);
  await expect(dave.getByText(/only the three players at this table/i)).toBeVisible();
  await expect(dave.getByRole("textbox", { name: "Message" })).toHaveCount(0);

  for (const p of players) await p.keyboard.press("Escape"); // close any open chat
  for (const p of players) await openTheory(p);
  await honest.getByRole("button", { name: "Open a round" }).click();
  for (const p of [players[moleIndex]!, honest]) {
    await expect(p.getByText("Round 1 is open", { exact: true })).toBeVisible(); // the panel; the narrator says so too
    await p.getByRole("button", { name: "Build theory" }).click();
    await pick(p, new RegExp(`^${suspect}$`, "i"));
    await pick(p, new RegExp(`^${tool}$`, "i"));
    await pick(p, new RegExp(`^${room}$`, "i"));
    await p.getByRole("button", { name: "Review", exact: true }).click();
    await p.getByRole("button", { name: "Submit theory" }).click();
    await expect(p.getByText(/Your choice is sealed/)).toBeVisible();
  }
  await other.getByRole("button", { name: "Pass", exact: true }).click();
  await other.getByRole("button", { name: "Confirm pass" }).click();

  for (const p of players) {
    await expect(p.getByRole("heading", { level: 1 })).toHaveText("The honest detectives win", { timeout: 30_000 });
  }
  await expect(alice.getByText(/blocks to go/)).toBeVisible();
  await alice.getByTestId("dev-skip-blocks").click();
  const reveal = alice.getByRole("region", { name: "The case" });
  await expect(reveal).toContainText(`with the ${tool} in the ${room}`, { timeout: 30_000, ignoreCase: true });
  await expect(reveal).toContainText(/was false/);
  await expect(alice.getByRole("table")).toBeVisible();
});

test("Competition: three tabs play to the end of the timer and see the reveal", async ({ context }) => {
  const alice = await as(context, "Alice");
  const { links } = await createTable(alice, "Competition");
  const bob = await join(context, "Bob", links[0]!, 2);
  const carol = await join(context, "Carol", links[1]!, 3);
  for (const p of [alice, bob, carol]) await expect(p.getByRole("article")).toHaveCount(4, { timeout: 30_000 });

  await openTheory(alice);
  await openTheory(bob);
  await alice.getByRole("button", { name: "Build theory" }).click();
  await pick(alice, /^rose$/i);
  await pick(alice, /^ladder$/i);
  await pick(alice, /^library$/i);
  await alice.getByRole("button", { name: "Review", exact: true }).click();
  await alice.getByRole("button", { name: "Accuse", exact: true }).click();
  // a wrong accusation is listed on the desk; a right one (1 in 64) ends the game at once
  await expect(
    bob.getByText(/Lea: incorrect, out of the game/).or(bob.getByRole("heading", { level: 1, name: "Lea wins" })),
  ).toBeVisible({ timeout: 30_000 });

  const won = await bob.getByRole("heading", { level: 1, name: "Lea wins" }).isVisible();
  if (!won) {
    await alice.keyboard.press("Escape"); // the open theory covers the page, the development controls included
    await alice.getByRole("button", { name: "+10 min" }).click();
    await alice.getByRole("button", { name: "+10 min" }).click();
    for (const p of [alice, bob, carol]) {
      await expect(p.getByRole("heading", { level: 1 })).toHaveText("No winner", { timeout: 30_000 });
    }
  }
  await bob.getByTestId("dev-skip-blocks").click();
  await expect(bob.getByRole("region", { name: "The case" })).toContainText(/The case: /, { timeout: 30_000 });
  await expect(carol.getByRole("region", { name: "The case" })).toContainText(/was false/, { timeout: 30_000 });
});
