// A journal entry's note on the book page (Reading progress). Shortened to three lines until clicked;
// opened, it shows the whole note with Edit and Delete.
import { useRef, useState } from "react";
import type { Activity, RichRun } from "../../api/types";
import { fmt } from "../../components/format";
import { Modal, confirmDialog, openDialog } from "../../components/Modal";
import { RichText, RichTextEditor } from "../../components/RichText";
import { toast } from "../../components/Toast";
import { deleteEntryNote, editEntryNote } from "../../store/store";

export const NOTE_MAX = 20000;

// "Nov 18, 2026 · +15 pages" (or just the date for a note-only entry).
const entryLabel = (a: Activity) => [fmt.date(a.session_date || a.created_at), a.pages_read > 0 ? `+${fmt.plural(a.pages_read, "page")}` : null].filter(Boolean).join(" · ");

// onChange: tells a list that keeps its own copy of the notes (the Chapters card) about an edit or a
// delete as soon as it's saved, so it never shows the old note while it reloads.
export type NoteChange = { deleted: true } | { note: string; noteRich: RichRun[] | null };

export function JournalNote({ entry, onChange }: { entry: Activity; onChange?: (change: NoteChange) => void }) {
    const [open, setOpen] = useState(false);
    const note = entry.note || "";

    const remove = async () => {
        const keepsPages = entry.pages_read > 0;
        const ok = await confirmDialog({
            title: "Delete this note?",
            text: keepsPages
                ? `The note from ${fmt.date(entry.session_date || entry.created_at)} will be deleted. The ${fmt.plural(entry.pages_read, "page")} you logged that day stay in your journal.`
                : `The note from ${fmt.date(entry.session_date || entry.created_at)} will be deleted from your journal.`
        });
        if (!ok) return;
        try {
            await deleteEntryNote(String(entry.id));
            onChange?.({ deleted: true });
            toast("Note deleted");
        } catch (error) {
            toast((error as Error).message, { error: true });
        }
    };

    return (
        <>
            <button type="button" className="session-note-btn" aria-expanded={open}
                title={open ? "Show less" : "Show the whole note"} onClick={() => setOpen((o) => !o)}>
                <span className={`session-note${open ? " is-open" : ""}`}><RichText runs={entry.note_rich} text={note} /></span>
            </button>
            {open
                ? (
                    <span className="session-actions">
                        <button type="button" className="link-btn" onClick={() => openEditNote(entry, (change) => onChange?.(change))}>Edit</button>
                        <button type="button" className="link-btn danger-link" onClick={remove}>Delete</button>
                    </span>
                )
                : null}
        </>
    );
}

export function openEditNote(entry: Activity, onSaved?: (change: { note: string; noteRich: RichRun[] | null }) => void) {
    openDialog((done) => <EditNoteDialog entry={entry} onSaved={onSaved} onClose={done} />);
}

const sameRuns = (a: RichRun[] | null | undefined, b: RichRun[] | null | undefined) => JSON.stringify(a || null) === JSON.stringify(b || null);

function EditNoteDialog({ entry, onSaved, onClose }: {
    entry: Activity; onSaved?: (change: { note: string; noteRich: RichRun[] | null }) => void; onClose: () => void;
}) {
    const [value, setValue] = useState({ plain: entry.note || "", runs: entry.note_rich || null });
    const field = useRef<HTMLDivElement | null>(null);
    return (
        <Modal title="Edit note" submitLabel="Save note" initialFocus={field} onClose={onClose}
            onSubmit={async ({ setError }) => {
                const note = value.plain.trim();
                if (!note) return setError("Write a note, or use Delete to remove it."), false;
                if (note.length > NOTE_MAX) return setError(`The note is too long (max ${NOTE_MAX} characters).`), false;
                if (note === (entry.note || "").trim() && sameRuns(value.runs, entry.note_rich)) return; // nothing changed
                await editEntryNote(String(entry.id), note, value.runs);
                onSaved?.({ note, noteRich: value.runs });
                toast("Note updated");
            }}>
            <div className="stack">
                <p className="hint">{entry.book_title} · {entryLabel(entry)}</p>
                <div className="field">
                    <label id="noteTextLabel" onClick={() => field.current?.focus()}>Note</label>
                    <RichTextEditor id="noteText" labelledBy="noteTextLabel" editorRef={field} className="rte-note" allowItalic={false}
                        runs={entry.note_rich || null} text={entry.note || ""} onChange={setValue} />
                </div>
            </div>
        </Modal>
    );
}
