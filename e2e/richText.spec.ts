import { test, expect, expectToast, dialog } from "./fixtures";
import type { Locator } from "@playwright/test";

// Formatted text: journal notes (bold, underline, highlight in any colour; notes stay italic) and book
// summaries (bold, italic, underline, highlight). Stored as runs of text, never HTML.
// Also: the Next Up picker's search box.

// Selects the first occurrence of `word` inside an editor, as a reader would by dragging over it.
async function select(editor: Locator, word: string) {
    await editor.evaluate((el, w) => {
        const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
        for (let node = walker.nextNode(); node; node = walker.nextNode()) {
            const at = (node.textContent || "").indexOf(w);
            if (at < 0) continue;
            const range = document.createRange();
            range.setStart(node, at);
            range.setEnd(node, at + w.length);
            (el as HTMLElement).focus();
            const sel = document.getSelection()!;
            sel.removeAllRanges();
            sel.addRange(range);
            return;
        }
        throw new Error(`"${w}" not found`);
    }, word);
}

test.describe("Formatted notes and summaries", () => {
    test("a journal note can be bold, underlined and highlighted in any colour, and stays italic", async ({ page, api }) => {
        const book = await api.createBook({ title: "Storm Harbour", status: "Reading", totalPages: 100, currentPage: 10 });
        await page.goto(`/index.html?v=${Date.now()}#/book/${book.id}`);
        await page.locator(".session-log").click();

        const log = dialog(page, "Log your reading");
        const note = log.getByLabel("Notes");
        await expect(note).toBeFocused();
        // Notes are shown in italics anyway, so there's no Italic button.
        await expect(log.getByRole("button", { name: "Bold" })).toBeVisible();
        await expect(log.getByRole("button", { name: "Underline" })).toBeVisible();
        await expect(log.getByRole("button", { name: "Italic" })).toHaveCount(0);

        await note.fill("The storm hit the harbour at night.");
        await select(note, "storm");
        await log.getByRole("button", { name: "Bold" }).click();
        await expect(log.getByRole("button", { name: "Bold" })).toHaveAttribute("aria-pressed", "true");
        await select(note, "harbour");
        await log.getByRole("button", { name: "Underline" }).click();
        await log.getByRole("button", { name: "Highlight", exact: true }).click();
        await log.getByRole("button", { name: "Yellow highlight" }).click();
        await select(note, "night");
        await log.getByRole("button", { name: "Highlight", exact: true }).click();
        // Custom colour: picking in the browser's picker applies nothing (it used to close at the first
        // click); OK applies it and closes the palette.
        await log.getByRole("button", { name: "Custom colour" }).click();
        const picker = log.getByLabel("Pick a colour");
        await picker.fill("#88aa00");
        await picker.fill("#3355cc");
        await expect(log.getByRole("button", { name: "OK" })).toBeVisible();
        const styles = () => note.evaluate((el) => [...el.querySelectorAll<HTMLElement>("[style]")].map((s) => s.style.backgroundColor).join(" "));
        expect(await styles()).not.toMatch(/136, 170, 0|51, 85, 204/); // nothing applied while picking
        await picker.fill("#1f3a93"); // a dark colour: the text turns light
        await log.getByRole("button", { name: "OK" }).click();
        await expect(picker).toHaveCount(0);
        await expect(log.locator(".rte-palette")).toHaveCount(0);
        await log.getByRole("button", { name: "Save to journal" }).click();
        await expectToast(page, "Saved to your journal");

        // Shown with its formatting, still in italics.
        const shown = page.locator("ul.sessions .session-note").first();
        await expect(shown).toHaveText("The storm hit the harbour at night.");
        await expect(shown.locator("strong")).toHaveText("storm");
        await expect(shown.locator("u")).toHaveText("harbour");
        await expect(shown.locator("mark")).toHaveText(["harbour", "night"]);
        await expect(shown.locator("mark").nth(0)).toHaveCSS("background-color", "rgb(255, 241, 166)");
        await expect(shown.locator("mark").nth(1)).toHaveCSS("background-color", "rgb(31, 58, 147)");
        await expect(shown.locator("mark").nth(1)).toHaveCSS("color", "rgb(255, 255, 255)");
        await expect(shown).toHaveCSS("font-style", "italic");

        // Stored as runs; the plain note is kept for everything else.
        const activities = await (await page.request.get("/api/activities")).json();
        expect(activities.data[0].note).toBe("The storm hit the harbour at night.");
        expect(activities.data[0].note_rich).toEqual([
            { text: "The " }, { text: "storm", b: true }, { text: " hit the " },
            { text: "harbour", u: true, hl: "#fff1a6" }, { text: " at " }, { text: "night", hl: "#1f3a93" }, { text: "." }
        ]);

        // Editing keeps the formatting, and can change it.
        await shown.click();
        await page.locator("ul.sessions").getByRole("button", { name: "Edit" }).click();
        const edit = dialog(page, "Edit note");
        const text = edit.getByLabel("Note");
        await expect(text.locator("b")).toHaveText("storm");
        await select(text, "storm");
        await edit.getByRole("button", { name: "Bold" }).click();
        await select(text, "harbour");
        await edit.getByRole("button", { name: "Highlight", exact: true }).click();
        await edit.getByRole("button", { name: "No highlight" }).click();
        await edit.getByRole("button", { name: "Save note" }).click();
        await expectToast(page, "Note updated");
        await expect(shown.locator("strong")).toHaveCount(0);
        await expect(shown.locator("mark")).toHaveText(["night"]);
        await expect(shown.locator("u")).toHaveText("harbour");

        // The dashboard and the Recap show it formatted too.
        await page.goto(`/index.html?v=${Date.now()}#/dashboard`);
        await expect(page.locator(".dash-entries .entry-note mark").first()).toHaveText("night");
    });

    test("a custom colour goes first in the row of six; the oldest drops off", async ({ page, api }) => {
        const book = await api.createBook({ title: "Colour Test", status: "Reading", totalPages: 100, currentPage: 10 });
        await page.goto(`/index.html?v=${Date.now()}#/book/${book.id}`);
        await page.locator(".session-log").click();
        const log = dialog(page, "Log your reading");
        const note = log.getByLabel("Notes");
        await note.fill("one two three");
        const swatches = () => log.locator(".rte-palette .rte-swatch:not(.rte-any)");
        const pickCustom = async (word: string, colour: string) => {
            await select(note, word);
            await log.getByRole("button", { name: "Highlight", exact: true }).click();
            await log.getByRole("button", { name: "Custom colour" }).click();
            await log.getByLabel("Pick a colour").fill(colour);
            await log.getByRole("button", { name: "OK" }).click();
        };

        await log.getByRole("button", { name: "Highlight", exact: true }).click();
        const presets = ["Yellow highlight", "Pink highlight", "Green highlight", "Blue highlight", "Lavender highlight", "Peach highlight"];
        expect(await swatches().evaluateAll((els) => els.map((e) => e.getAttribute("aria-label")))).toEqual(presets);
        // Cancel leaves the row as it was.
        await log.getByRole("button", { name: "Custom colour" }).click();
        await log.getByLabel("Pick a colour").fill("#000000");
        await log.getByRole("button", { name: "Cancel", exact: true }).first().click();
        await expect(log.getByLabel("Pick a colour")).toHaveCount(0);
        await expect(swatches()).toHaveCount(6);
        await log.getByRole("button", { name: "Highlight", exact: true }).click(); // close

        await pickCustom("one", "#123456");
        await pickCustom("two", "#abcdef");
        await log.getByRole("button", { name: "Highlight", exact: true }).click();
        const labels = () => swatches().evaluateAll((els) => els.map((e) => e.getAttribute("aria-label")));
        expect(await labels()).toEqual(["#abcdef highlight", "#123456 highlight", ...presets.slice(0, 4)]);
        await log.getByRole("button", { name: "Highlight", exact: true }).click(); // close

        // A colour already in the row moves to the front instead of appearing twice.
        await pickCustom("three", "#123456");
        await log.getByRole("button", { name: "Highlight", exact: true }).click();
        expect(await labels()).toEqual(["#123456 highlight", "#abcdef highlight", ...presets.slice(0, 4)]);

        // Tapping a colour already in the row (the 3rd here) moves it to the front too.
        await select(note, "two");
        await log.getByRole("button", { name: "Pink highlight" }).click(); // 3rd: #123456, #abcdef, Yellow, Pink...
        await expect(note.locator("span[style*='background']").filter({ hasText: "two" })).toHaveCount(1);
        await log.getByRole("button", { name: "Highlight", exact: true }).click();
        const afterPink = ["Pink highlight", "#123456 highlight", "#abcdef highlight", "Yellow highlight", "Green highlight", "Blue highlight"];
        expect(await labels()).toEqual(afterPink);

        // Saved on the account, so another device (no local storage at all) gets the same row.
        await expect.poll(async () => (await (await page.request.get("/api/highlight-colours")).json()).data)
            .toEqual(["#ffd3e0", "#123456", "#abcdef", "#fff1a6", "#d5f0c4", "#cfe5ff"]);
        await page.evaluate(() => localStorage.removeItem("highlightColours"));
        await page.reload();
        await page.getByRole("button", { name: "Edit details" }).click(); // a different editor: the summary
        const edit = dialog(page, "Edit details");
        await edit.getByRole("button", { name: "Highlight", exact: true }).click();
        expect(await edit.locator(".rte-palette .rte-swatch:not(.rte-any)").evaluateAll((els) => els.map((e) => e.getAttribute("aria-label"))))
            .toEqual(afterPink);

        // The server only keeps up to six real colours.
        expect((await page.request.put("/api/highlight-colours", { data: { colours: ["red"] } })).status()).toBe(400);
        expect((await page.request.put("/api/highlight-colours", { data: { colours: Array(7).fill("#ffffff") } })).status()).toBe(400);
    });

    test("No highlight brings the text back to its normal colour, even after a dark highlight", async ({ page, api }) => {
        const book = await api.createBook({ title: "Unhighlight", status: "Reading", totalPages: 100, currentPage: 10 });
        await page.goto(`/index.html?v=${Date.now()}#/book/${book.id}`);
        await page.locator(".session-log").click();
        const log = dialog(page, "Log your reading");
        const note = log.getByLabel("Notes");
        await note.fill("one two three");
        const normal = await note.evaluate((el) => getComputedStyle(el).color);
        const colourOf = (word: string) => note.evaluate((el, w) => {
            const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
            for (let n = walker.nextNode(); n; n = walker.nextNode()) if (n.textContent!.includes(w)) return getComputedStyle(n.parentElement!).color;
            return "";
        }, word);

        await select(note, "one two three"); // a dark highlight makes the text white
        await log.getByRole("button", { name: "Highlight", exact: true }).click();
        await log.getByRole("button", { name: "Custom colour" }).click();
        await log.getByLabel("Pick a colour").fill("#1f3a93");
        await log.getByRole("button", { name: "OK" }).click();
        expect(await colourOf("two")).toBe("rgb(255, 255, 255)");

        await select(note, "two");          // part of it
        await log.getByRole("button", { name: "Highlight", exact: true }).click();
        await log.getByRole("button", { name: "No highlight" }).click();
        expect(await colourOf("two")).toBe(normal);
        expect(await colourOf("one")).toBe("rgb(255, 255, 255)"); // still highlighted

        await note.evaluate((el) => {        // all of it (now split over several pieces)
            const range = document.createRange();
            range.selectNodeContents(el);
            (el as HTMLElement).focus();
            getSelection()!.removeAllRanges();
            getSelection()!.addRange(range);
        });
        await log.getByRole("button", { name: "Highlight", exact: true }).click();
        await log.getByRole("button", { name: "No highlight" }).click();
        for (const w of ["one", "two", "three"]) expect(await colourOf(w)).toBe(normal);
        await expect(note.locator("[style], font")).toHaveCount(0);
    });

    test("pasted text arrives as plain text, and the server never takes markup or bad colours", async ({ page, api }) => {
        const book = await api.createBook({ title: "Paste Test", status: "Reading", totalPages: 100, currentPage: 10 });
        const put = (extra: object) => page.request.put(`/api/books/${book.id}`, {
            data: { title: "Paste Test", author: "Test Author", status: "Reading", totalPages: 100, currentPage: 10, genres: [], subgenres: [], quotes: [], ...extra }
        });
        expect((await put({ sessionNoteRich: [{ text: "hi", hl: "red;background:url(x)" }] })).status()).toBe(400);
        expect((await put({ summaryRich: "<b>hi</b>" })).status()).toBe(400);
        expect((await put({ summaryRich: [{ text: "<img src=x onerror=alert(1)>", b: true }] })).ok()).toBeTruthy();

        await page.goto(`/index.html?v=${Date.now()}#/book/${book.id}`);
        await expect(page.locator(".summary-text strong")).toHaveText("<img src=x onerror=alert(1)>");
        await expect(page.locator(".summary-text img")).toHaveCount(0);

        await page.locator(".session-log").click();
        const log = dialog(page, "Log your reading");
        const note = log.getByLabel("Notes");
        await note.focus();
        await note.evaluate((el) => {
            const data = new DataTransfer();
            data.setData("text/html", "<b>Bold</b> <img src=x>");
            data.setData("text/plain", "Bold pasted");
            el.dispatchEvent(new ClipboardEvent("paste", { clipboardData: data, bubbles: true, cancelable: true }));
        });
        await expect(note).toHaveText("Bold pasted");
        await expect(note.locator("b, img")).toHaveCount(0);
    });

    test("a summary can be bold, italic, underlined and highlighted in Edit details", async ({ page, api }) => {
        const book = await api.createBook({ title: "Island Tale", summary: "A lighthouse keeper finds a letter." });
        await page.goto(`/index.html?v=${Date.now()}#/book/${book.id}`);
        await page.getByRole("button", { name: "Edit details" }).click();
        const edit = dialog(page, "Edit details");
        const summary = edit.getByLabel("Summary");
        await expect(summary).toHaveText("A lighthouse keeper finds a letter.");

        await select(summary, "lighthouse");
        await edit.getByRole("button", { name: "Italic" }).click();
        await select(summary, "keeper");
        await edit.getByRole("button", { name: "Bold" }).click();
        await select(summary, "letter");
        await edit.getByRole("button", { name: "Underline" }).click();
        await edit.getByRole("button", { name: "Highlight", exact: true }).click();
        await edit.getByRole("button", { name: "Pink highlight" }).click();
        await edit.getByRole("button", { name: "Save changes" }).click();
        await expectToast(page, "Details saved");

        const shown = page.locator(".summary-text");
        await expect(shown).toHaveText("A lighthouse keeper finds a letter.");
        await expect(shown.locator("em")).toHaveText("lighthouse");
        await expect(shown.locator("strong")).toHaveText("keeper");
        await expect(shown.locator("u")).toHaveText("letter");
        await expect(shown.locator("mark")).toHaveCSS("background-color", "rgb(255, 211, 224)");

        // Saved on the account, and the editor opens with it.
        await page.reload();
        await expect(page.locator(".summary-text em")).toHaveText("lighthouse");
        await page.getByRole("button", { name: "Edit details" }).click();
        await expect(dialog(page, "Edit details").getByLabel("Summary").locator("i")).toHaveText("lighthouse");
        await dialog(page, "Edit details").getByRole("button", { name: "Cancel" }).click();

        // Saving other details keeps the summary's formatting.
        const books = await (await page.request.get("/api/books")).json();
        expect(books.data[0].summary).toBe("A lighthouse keeper finds a letter.");
        expect(books.data[0].summary_rich).toEqual([
            { text: "A " }, { text: "lighthouse", i: true }, { text: " " }, { text: "keeper", b: true },
            { text: " finds a " }, { text: "letter", u: true, hl: "#ffd3e0" }, { text: "." }
        ]);
    });

    test("Next Up: search the TBR by title or author", async ({ page, api }) => {
        await api.createBook({ title: "Fourth Wing", author: "Rebecca Yarros" });
        await api.createBook({ title: "The Hobbit", author: "J. R. R. Tolkien" });
        await api.createBook({ title: "Émile", author: "Rousseau" });

        await page.goto("/index.html#/dashboard");
        await page.getByRole("button", { name: "Add a book to Next Up" }).first().click();
        const picker = dialog(page, "Add to Next Up");
        const search = picker.getByLabel("Search your TBR");
        await expect(search).toBeFocused();
        await expect(picker.locator(".picker-row")).toHaveCount(3);

        await search.fill("tolkien");
        await expect(picker.locator(".picker-row strong")).toHaveText(["The Hobbit"]);
        await expect(picker).toContainText("1 book found");
        await search.fill("emile");          // accents don't matter
        await expect(picker.locator(".picker-row strong")).toHaveText(["Émile"]);
        await search.fill("wing yarros");    // every word must match
        await expect(picker.locator(".picker-row strong")).toHaveText(["Fourth Wing"]);
        await search.press("Enter");         // Enter doesn't close or pick
        await expect(picker).toBeVisible();
        await search.fill("dune");
        await expect(picker.locator(".picker-row")).toHaveCount(0);
        await expect(picker).toContainText(`No book in your TBR matches "dune".`);

        await search.fill("hobbit");
        await picker.getByRole("button", { name: /The Hobbit/ }).click();
        await expectToast(page, `"The Hobbit" is up next`);
        await expect(page.locator(".next-title")).toHaveText(["The Hobbit"]);
    });
});
