// Formatted text for journal notes and book summaries: bold, italic, underline and highlight colours.
// Stored as data (runs), never HTML: [{ text: "A storm", b: true }, { text: " at sea", hl: "#ffe08a" }].
//  - <RichText> shows runs as React elements (text is always text).
//  - <RichTextEditor> is a small editor: select text, then Bold / Italic / Underline / Highlight.
//    Its content is built with createElement/textContent and read back into runs on every change;
//    pasted text arrives as plain text only, so no outside markup ever gets in.
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import type { RichRun } from "../api/types";
import { HIGHLIGHT_COUNT, pickHighlightColour } from "../store/store";
import { useStore } from "../store/useStore";

export type { RichRun };
export type RichValue = { runs: RichRun[] | null; plain: string };

// ---------- Colours ----------

export const HIGHLIGHTS: { name: string; value: string }[] = [
    { name: "Yellow", value: "#fff1a6" },
    { name: "Pink", value: "#ffd3e0" },
    { name: "Green", value: "#d5f0c4" },
    { name: "Blue", value: "#cfe5ff" },
    { name: "Lavender", value: "#e6dbff" },
    { name: "Peach", value: "#ffdcbc" }
];

// Dark or light text, whichever reads better on the highlight (it may be any colour the reader picked).
export function textOn(hex: string): string {
    const [r, g, b] = [1, 3, 5].map((i) => {
        const c = parseInt(hex.slice(i, i + 2), 16) / 255;
        return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
    });
    const lum = 0.2126 * r + 0.7152 * g + 0.0722 * b;
    return lum > 0.4 ? "#2b2020" : "#ffffff";
}

function toHex(color: string): string | null {
    const m = color.match(/rgba?\((\d+),\s*(\d+),\s*(\d+)(?:,\s*([\d.]+))?\)/i);
    if (m) {
        if (m[4] !== undefined && Number(m[4]) === 0) return null; // transparent
        return `#${m.slice(1, 4).map((n) => Number(n).toString(16).padStart(2, "0")).join("")}`;
    }
    const hex = color.trim().toLowerCase();
    return /^#[0-9a-f]{6}$/.test(hex) ? hex : null;
}

// ---------- Display ----------

export function RichText({ runs, text }: { runs?: RichRun[] | null; text: string }) {
    if (!runs?.length) return <>{text}</>;
    return (
        <>
            {runs.map((r, i) => {
                let node: ReactNode = r.text;
                if (r.u) node = <u>{node}</u>;
                if (r.i) node = <em>{node}</em>;
                if (r.b) node = <strong>{node}</strong>;
                if (r.hl) node = <mark className="rt-mark" style={{ background: r.hl, color: textOn(r.hl) }}>{node}</mark>;
                return <span key={i}>{node}</span>;
            })}
        </>
    );
}

// ---------- Editor: runs <-> DOM ----------

function fill(root: HTMLElement, runs: RichRun[] | null, text: string) {
    root.replaceChildren();
    for (const r of runs?.length ? runs : text ? [{ text }] : []) {
        let node: Node = document.createTextNode(r.text);
        const wrap = (tag: string) => {
            const el = document.createElement(tag);
            el.append(node);
            node = el;
        };
        if (r.u) wrap("u");
        if (r.i) wrap("i");
        if (r.b) wrap("b");
        if (r.hl) {
            const span = document.createElement("span");
            span.style.backgroundColor = r.hl;
            span.style.color = textOn(r.hl);
            span.append(node);
            node = span;
        }
        root.append(node);
    }
}

type Fmt = { b?: boolean; i?: boolean; u?: boolean; hl?: string | null };
const BLOCKS = new Set(["DIV", "P", "LI"]);

function read(root: HTMLElement, allowItalic: boolean): RichValue {
    const runs: RichRun[] = [];
    const push = (text: string, f: Fmt) => {
        if (!text) return;
        const run: RichRun = { text };
        if (f.b) run.b = true;
        if (f.i && allowItalic) run.i = true;
        if (f.u) run.u = true;
        if (f.hl) run.hl = f.hl;
        const prev = runs[runs.length - 1];
        if (prev && prev.b === run.b && prev.i === run.i && prev.u === run.u && prev.hl === run.hl) prev.text += run.text;
        else runs.push(run);
    };
    const endsWithNewline = () => runs.length > 0 && runs[runs.length - 1].text.endsWith("\n");

    const walk = (node: Node, f: Fmt) => {
        if (node.nodeType === Node.TEXT_NODE) return push(node.textContent || "", f);
        if (!(node instanceof HTMLElement)) return;
        const tag = node.tagName;
        if (tag === "BR") {
            // A <br> that only holds an empty line open at the end of a block isn't a line of its own.
            if (!(node.nextSibling === null && node.parentElement !== root && BLOCKS.has(node.parentElement?.tagName || ""))) push("\n", f);
            return;
        }
        const next: Fmt = { ...f };
        if (tag === "B" || tag === "STRONG") next.b = true;
        if (tag === "I" || tag === "EM") next.i = true;
        if (tag === "U") next.u = true;
        const st = node.style;
        if (st.fontWeight) next.b = st.fontWeight === "bold" || st.fontWeight === "bolder" || Number(st.fontWeight) >= 600;
        if (st.fontStyle) next.i = st.fontStyle === "italic";
        const deco = `${st.textDecorationLine || ""} ${st.textDecoration || ""}`;
        if (deco.trim()) next.u = deco.includes("underline");
        if (st.backgroundColor) next.hl = toHex(st.backgroundColor);
        if (BLOCKS.has(tag) && runs.length && !endsWithNewline()) push("\n", f);
        node.childNodes.forEach((child) => walk(child, next));
    };
    root.childNodes.forEach((child) => walk(child, {}));
    const plain = runs.map((r) => r.text).join("");
    const formatted = runs.some((r) => r.b || r.i || r.u || r.hl);
    return { runs: formatted ? runs : null, plain };
}

// Highlighted text keeps a readable text colour, whatever the highlight.
// Text colour is only ever set for a highlight, so once a highlight is removed ("No highlight" leaves
// the old colour behind, sometimes as <font color>), the colour goes too and the text is normal again.
function recolour(root: HTMLElement) {
    root.querySelectorAll<HTMLElement>("*").forEach((el) => {
        el.removeAttribute("color");
        const hl = el.style.backgroundColor ? toHex(el.style.backgroundColor) : null;
        if (hl) {
            el.style.color = textOn(hl);
        } else {
            el.style.removeProperty("background-color");
            el.style.removeProperty("color");
        }
        if (el.getAttribute("style") === "") el.removeAttribute("style");
    });
}

// ---------- Highlight colours: the row of six ----------
// Starts with the presets. Using a colour (a swatch, or "Custom colour" + OK) puts it first, the others
// move one place to the right and the sixth drops off. Saved on the account (store.pickHighlightColour),
// so the same row shows on every device and in every editor.

const PRESETS = HIGHLIGHTS.map((h) => h.value);

// The saved row, topped up with presets if it holds fewer than six.
function swatchRow(saved: string[] | null): string[] {
    if (!saved?.length) return PRESETS;
    return [...saved, ...PRESETS.filter((c) => !saved.includes(c))].slice(0, HIGHLIGHT_COUNT);
}

const swatchName = (colour: string) => HIGHLIGHTS.find((h) => h.value === colour)?.name || colour;

// ---------- Editor ----------

type EditorProps = {
    id: string;
    labelledBy: string;
    runs: RichRun[] | null;
    text: string;
    onChange: (value: RichValue) => void;
    allowItalic?: boolean;
    placeholder?: string;
    className?: string;
    editorRef?: { current: HTMLDivElement | null };
};

export function RichTextEditor({ id, labelledBy, runs, text, onChange, allowItalic = true, placeholder, className = "", editorRef }: EditorProps) {
    const box = useRef<HTMLDivElement | null>(null);
    const saved = useRef<Range | null>(null);
    const [active, setActive] = useState({ bold: false, italic: false, underline: false });
    const [empty, setEmpty] = useState(!(text || runs?.length));
    const [palette, setPalette] = useState(false);
    const savedColours = useStore((s) => s.highlightColours);
    const swatches = useMemo(() => swatchRow(savedColours), [savedColours]);
    // "Custom colour": the browser's picker plus OK. While the picker is open every click or drag in it
    // fires "input", so nothing happens until OK.
    const [custom, setCustom] = useState<string | null>(null);
    const customInput = useRef<HTMLInputElement>(null);

    // The starting content, once (the editor then owns its DOM; React never re-renders inside it).
    useLayoutEffect(() => {
        if (box.current) fill(box.current, runs, text);
        // eslint-free: intentionally only on mount
    }, []); // eslint-disable-line react-hooks/exhaustive-deps

    // Remember the selection inside the editor (picking a colour moves focus away from it).
    useEffect(() => {
        const onSelection = () => {
            const sel = document.getSelection();
            if (!sel || !sel.rangeCount || !box.current) return;
            const range = sel.getRangeAt(0);
            if (!box.current.contains(range.commonAncestorContainer)) return;
            saved.current = range.cloneRange();
            setActive({
                bold: document.queryCommandState("bold"),
                italic: document.queryCommandState("italic"),
                underline: document.queryCommandState("underline")
            });
        };
        document.addEventListener("selectionchange", onSelection);
        return () => document.removeEventListener("selectionchange", onSelection);
    }, []);

    const changed = () => {
        if (!box.current) return;
        recolour(box.current);
        const value = read(box.current, allowItalic);
        setEmpty(!value.plain);
        onChange(value);
    };

    const restore = () => {
        box.current?.focus();
        const sel = document.getSelection();
        if (saved.current && sel) {
            sel.removeAllRanges();
            sel.addRange(saved.current);
        }
    };

    const command = (name: string, value?: string) => {
        restore();
        // Highlights need CSS (a span with a background); bold/italic/underline use plain tags.
        document.execCommand("styleWithCSS", false, name === "hiliteColor" ? "true" : "false");
        document.execCommand(name, false, value);
        document.execCommand("styleWithCSS", false, "false");
        changed();
    };

    const highlight = (colour: string | null) => {
        setPalette(false);
        setCustom(null);
        command("hiliteColor", colour || "transparent");
        if (colour) pickHighlightColour(colour, swatches); // the colour used moves to the front
    };

    const openCustom = () => {
        setCustom(swatches[0]);
        // Open the browser's picker straight away (the OK button stays in the palette).
        requestAnimationFrame(() => { try { customInput.current?.showPicker?.(); } catch { /* the reader taps the swatch instead */ } });
    };

    const confirmCustom = () => {
        if (custom) highlight(custom);
    };

    const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
        if (!allowItalic && (event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "i") event.preventDefault();
    };

    // Toolbar buttons keep the editor's selection: they act on mousedown and never take focus.
    const keep = (event: { preventDefault: () => void }) => event.preventDefault();

    return (
        <div className={`rte ${className}`.trim()}>
            <div className="rte-toolbar" role="toolbar" aria-label="Formatting" aria-controls={id}>
                <button type="button" className="rte-btn" aria-label="Bold" aria-pressed={active.bold} title="Bold (Ctrl+B)"
                    onMouseDown={keep} onClick={() => command("bold")}><b>B</b></button>
                {allowItalic
                    ? <button type="button" className="rte-btn" aria-label="Italic" aria-pressed={active.italic} title="Italic (Ctrl+I)"
                        onMouseDown={keep} onClick={() => command("italic")}><i>I</i></button>
                    : null}
                <button type="button" className="rte-btn" aria-label="Underline" aria-pressed={active.underline} title="Underline (Ctrl+U)"
                    onMouseDown={keep} onClick={() => command("underline")}><u>U</u></button>
                <span className="rte-sep" aria-hidden="true" />
                <button type="button" className="rte-btn rte-hl-btn" aria-label="Highlight" aria-expanded={palette} title="Highlight"
                    onMouseDown={keep} onClick={() => { setPalette((p) => !p); setCustom(null); }}>
                    <span className="rte-hl-icon" aria-hidden="true">A</span>Highlight
                </button>
                {palette
                    ? (
                        <div className="rte-palette" role="group" aria-label="Highlight colour"
                            onKeyDown={(e) => {
                                if (e.key !== "Escape") return;
                                e.stopPropagation(); e.preventDefault();
                                if (custom) setCustom(null); else setPalette(false);
                            }}>
                            {swatches.map((c) => (
                                <button key={c} type="button" className="rte-swatch" style={{ background: c }} aria-label={`${swatchName(c)} highlight`} title={swatchName(c)}
                                    onMouseDown={keep} onClick={() => highlight(c)} />
                            ))}
                            <button type="button" className="rte-swatch rte-any" aria-label="Custom colour" title="Custom colour" aria-expanded={custom !== null}
                                onMouseDown={keep} onClick={() => (custom === null ? openCustom() : setCustom(null))} />
                            <button type="button" className="rte-clear" onMouseDown={keep} onClick={() => highlight(null)}>No highlight</button>
                            {custom !== null
                                ? (
                                    <div className="rte-custom">
                                        <input ref={customInput} type="color" className="rte-custom-input" aria-label="Pick a colour" value={custom}
                                            onChange={(e) => setCustom(e.target.value.toLowerCase())} />
                                        <span className="rte-custom-sample" style={{ background: custom, color: textOn(custom) }}>Sample</span>
                                        <button type="button" className="btn btn-sm btn-primary" onMouseDown={keep} onClick={confirmCustom}>OK</button>
                                        <button type="button" className="link-btn" onMouseDown={keep} onClick={() => setCustom(null)}>Cancel</button>
                                    </div>
                                )
                                : null}
                        </div>
                    )
                    : null}
            </div>
            <div ref={(el) => { box.current = el; if (editorRef) editorRef.current = el; }}
                id={id} className={`rte-box textarea${empty ? " is-empty" : ""}`} contentEditable suppressContentEditableWarning
                role="textbox" aria-multiline="true" aria-labelledby={labelledBy} data-placeholder={placeholder}
                onInput={changed} onKeyDown={onKeyDown} onBlur={changed}
                onPaste={(e) => {
                    e.preventDefault(); // plain text only: no outside markup ever gets in
                    document.execCommand("insertText", false, e.clipboardData.getData("text/plain"));
                }}
                onDrop={(e) => e.preventDefault()} />
        </div>
    );
}
