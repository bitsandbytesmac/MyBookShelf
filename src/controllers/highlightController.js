import pool from "../config/db.js";

// The reader's row of highlight colours (users.highlight_colours): up to six "#rrggbb" strings, most
// recently used first. NULL means "not changed yet", and the app shows its presets.
const MAX = 6;
const HEX = /^#[0-9a-f]{6}$/;

export function cleanColours(value) {
    if (!Array.isArray(value)) return null;
    const list = [...new Set(value.filter((c) => typeof c === "string").map((c) => c.toLowerCase()).filter((c) => HEX.test(c)))].slice(0, MAX);
    return list.length ? list : null;
}

// GET /api/highlight-colours -> ["#fff1a6", ...] or null
export async function getHighlightColours(req, res) {
    try {
        const result = await pool.query("SELECT highlight_colours FROM users WHERE id = $1", [req.user.id]);
        if (result.rows.length === 0) return res.status(404).json({ message: "User not found.", status: "error" });
        res.json({ status: "success", data: cleanColours(result.rows[0].highlight_colours) });
    } catch (error) {
        console.error("Error retrieving highlight colours:", error);
        res.status(500).json({ message: "Failed to load your highlight colours.", status: "error" });
    }
}

// PUT /api/highlight-colours { colours: ["#rrggbb", ...] }
export async function updateHighlightColours(req, res) {
    const colours = req.body?.colours;
    if (!Array.isArray(colours) || colours.length === 0 || colours.length > MAX
        || colours.some((c) => typeof c !== "string" || !HEX.test(c.toLowerCase()))) {
        return res.status(400).json({ message: "Send up to six colours like #ffeeaa.", status: "error" });
    }
    const list = cleanColours(colours);
    try {
        await pool.query("UPDATE users SET highlight_colours = $1 WHERE id = $2", [JSON.stringify(list), req.user.id]);
        res.json({ status: "success", data: list });
    } catch (error) {
        console.error("Error saving highlight colours:", error);
        res.status(500).json({ message: "Failed to save your highlight colours.", status: "error" });
    }
}
