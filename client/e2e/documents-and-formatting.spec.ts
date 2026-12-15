import { expect, test } from "@playwright/test";
import { expectAccessible, signIn, startChat, unique } from "./helpers";

/** A small valid one-page PDF with the given text. */
function pdf(text: string): Buffer {
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 300 144] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>",
    "",
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
  ];
  const stream = `BT /F1 18 Tf 20 70 Td (${text}) Tj ET`;
  objects[3] = `<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`;
  let body = "%PDF-1.4\n";
  const offsets: number[] = [];
  objects.forEach((o, i) => {
    offsets.push(body.length);
    body += `${i + 1} 0 obj\n${o}\nendobj\n`;
  });
  const xref = body.length;
  body += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${offsets.map((o) => `${String(o).padStart(10, "0")} 00000 n \n`).join("")}`;
  body += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(body, "latin1");
}

const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==", "base64");

test("send documents: scanned, previewed, and blocked types refused with a reason", async ({ page }) => {
  const id = unique();
  await signIn(page);
  await startChat(page, "Chidi Nwosu");

  await page.getByTestId("file-input").setInputFiles([
    { name: `statement-${id}.pdf`, mimeType: "application/pdf", buffer: pdf(`Statement ${id}`) },
    { name: `chart-${id}.png`, mimeType: "image/png", buffer: png },
    { name: `setup-${id}.exe`, mimeType: "application/octet-stream", buffer: Buffer.from("MZ") },
  ]);
  const attachments = page.getByRole("list", { name: "Attachments" });
  await expect(attachments.getByRole("alert")).toBeVisible();
  await expect(attachments.getByText(/^Uploaded/)).toHaveCount(2, { timeout: 30_000 });

  const composer = page.getByRole("textbox", { name: "Message Chidi Nwosu" });
  await composer.fill(`Statements for ${id}`);
  await composer.press("Enter");

  const message = page.locator("article", { hasText: `Statements for ${id}` });
  await expect(message.getByRole("button", { name: `Download statement-${id}.pdf` })).toBeEnabled({ timeout: 90_000 });
  await expect(message.getByRole("button", { name: `Download chart-${id}.png` })).toBeEnabled({ timeout: 90_000 });
  await expect(message.getByText(`setup-${id}.exe`)).toHaveCount(0);
  // The PDF gets a page preview once the processor has rendered it.
  await expect(message.getByRole("button", { name: `Preview statement-${id}.pdf` })).toBeVisible({ timeout: 90_000 });

  await page.getByRole("region", { name: "Chidi Nwosu" }).getByRole("button", { name: "Files", exact: true }).click();
  await expect(page.getByRole("complementary", { name: "Details" }).getByText(`statement-${id}.pdf`)).toBeVisible();
  await expectAccessible(page);
});

test("rich text: bold, italic, strikethrough, code, code block, lists, quote and links survive sending", async ({ page }) => {
  const id = unique();
  await signIn(page);
  await startChat(page, "Grace Johnson");
  const composer = page.getByRole("textbox", { name: "Message Grace Johnson" });

  await composer.pressSequentially(`Notes ${id}: **bold** *italic* ~~gone~~ \`inline\` `);
  await composer.press("Shift+Enter");
  await composer.pressSequentially("[the policy](https://uba.example/policy) ");
  await composer.press("Shift+Enter");
  // In a list or quote Enter adds the next line, and Enter on an empty line leaves it.
  await composer.pressSequentially("- first");
  await composer.press("Enter");
  await composer.pressSequentially("second");
  await composer.press("Enter");
  await composer.press("Enter");
  await composer.pressSequentially("> quoted line");
  await composer.press("Enter");
  await composer.press("Enter");
  await page.getByRole("toolbar", { name: "Formatting" }).getByRole("button", { name: "Code block" }).click();
  await composer.pressSequentially("const rate = 0.05;");
  // Enter adds a line inside a code block, so send with the button.
  await page.getByRole("button", { name: "Send" }).click();

  const message = page.locator("article", { hasText: `Notes ${id}` });
  await expect(message.locator("strong", { hasText: "bold" })).toBeVisible();
  await expect(message.locator("em", { hasText: "italic" })).toBeVisible();
  await expect(message.locator("del", { hasText: "gone" })).toBeVisible();
  await expect(message.locator("code", { hasText: "inline" })).toBeVisible();
  await expect(message.locator("ul li")).toHaveText(["first", "second"]);
  await expect(message.locator("blockquote", { hasText: "quoted line" })).toBeVisible();
  await expect(message.getByRole("link", { name: "the policy" })).toHaveAttribute("href", "https://uba.example/policy");
  await expect(message.locator("pre code", { hasText: "const rate = 0.05;" })).toBeVisible();

  // Formatting survives editing too.
  await message.focus();
  await message.getByRole("button", { name: "Edit" }).click();
  const edit = page.getByRole("textbox", { name: "Edit message" });
  await expect(edit.locator("strong", { hasText: "bold" })).toBeVisible();
  await edit.press("Escape");
});
