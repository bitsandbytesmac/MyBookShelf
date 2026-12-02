// Formatted text (journal notes, book summaries) is stored as data, never as HTML: a list of runs
//   [{ text: "A storm", b: true }, { text: " at sea", hl: "#ffe08a" }]
// with optional b (bold), i (italic), u (underline) and hl (highlight colour, #rrggbb). The page renders
// each run as React elements, so nothing a reader types or pastes is ever treated as markup.

const HEX = /^#[0-9a-f]{6}$/;
const MAX_RUNS = 2000;

// Checks and tidies runs sent by the app. Returns:
//   { plain, runs }  runs is null when nothing is formatted (store the plain text only)
//   { plain: null, runs: null } when no runs were sent (undefined/null): the caller uses its plain field
//   { error }
// allowItalic: false drops italic (journal notes are shown in italics anyway).
export function parseRichText(value, { maxLength, label, allowItalic = true }) {
    if (value === undefined || value === null) return { plain: null, runs: null };
    if (!Array.isArray(value) || value.length > MAX_RUNS) return { error: `${label} formatting isn't valid.` };

    const runs = [];
    for (const raw of value) {
        if (!raw || typeof raw !== "object" || Array.isArray(raw) || typeof raw.text !== "string") {
            return { error: `${label} formatting isn't valid.` };
        }
        if (raw.hl !== undefined && raw.hl !== null && !(typeof raw.hl === "string" && HEX.test(raw.hl.toLowerCase()))) {
            return { error: `${label} has a highlight colour that isn't valid.` };
        }
        if (!raw.text) continue;
        const run = { text: raw.text.replace(/\r\n?/g, "\n") };
        if (raw.b === true) run.b = true;
        if (raw.i === true && allowItalic) run.i = true;
        if (raw.u === true) run.u = true;
        if (raw.hl) run.hl = raw.hl.toLowerCase();
        // Merge with the previous run when the formatting is the same.
        const prev = runs[runs.length - 1];
        if (prev && prev.b === run.b && prev.i === run.i && prev.u === run.u && prev.hl === run.hl) prev.text += run.text;
        else runs.push(run);
    }

    // Leading/trailing whitespace is trimmed, like the plain-text fields.
    while (runs.length && !runs[0].text.trimStart()) runs.shift();
    while (runs.length && !runs[runs.length - 1].text.trimEnd()) runs.pop();
    if (runs.length) {
        runs[0].text = runs[0].text.trimStart();
        runs[runs.length - 1].text = runs[runs.length - 1].text.trimEnd();
    }

    const plain = runs.map((r) => r.text).join("");
    if (plain.length > maxLength) return { error: `${label} is too long (max ${maxLength} characters).` };
    const formatted = runs.some((r) => r.b || r.i || r.u || r.hl);
    return { plain, runs: formatted ? runs : null };
}
