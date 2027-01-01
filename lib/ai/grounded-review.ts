import { createHash } from "node:crypto";

export const MAX_SOURCE_CHARS = 40_000;
const MAX_LINES = 400;
const MAX_LINE_CHARS = 2_000;
const MAX_ACTIONS = 20;
export type SourceKind = "notes" | "transcript";
export type Evidence = { source: SourceKind; line: number; quote: string };
export type Candidate = {
  id: string; task: string; ownerAsStated: string | null;
  dueDate: string | null; evidence: Evidence;
};
export type GroundedReview = {
  mode: "local_extractive"; revision: string; status: "review_required" | "no_evidence";
  summary: { tl_dr: string; key_points: Evidence[]; decisions: Evidence[]; risks: Evidence[] };
  candidates: Candidate[]; truncated: boolean; notice: string;
};

export class SourceLimitError extends Error {}

export function notesText(value: unknown): string {
  if (typeof value === "string") return value;
  let count = 0, chars = 0;
  function visit(node: unknown, depth: number): string {
    if (++count > 4000 || depth > 32) throw new SourceLimitError("Notes exceed review limits");
    if (!node || typeof node !== "object" || Array.isArray(node)) return "";
    const n = node as { type?: unknown; text?: unknown; content?: unknown };
    if (n.type === "text" && typeof n.text === "string") {
      chars += n.text.length;
      if (chars > MAX_SOURCE_CHARS) throw new SourceLimitError("Notes exceed review limits");
      return n.text;
    }
    if (n.type === "hardBreak") return "\n";
    const content = Array.isArray(n.content) ? n.content.map(x => visit(x, depth + 1)).join("") : "";
    return ["paragraph", "heading", "codeBlock"].includes(String(n.type)) ? content + "\n" : content;
  }
  return visit(value, 0);
}

const sha = (text: string) => createHash("sha256").update(text).digest("hex");
function stableUuid(text: string) {
  const hex = sha(text);
  return `${hex.slice(0,8)}-${hex.slice(8,12)}-5${hex.slice(13,16)}-a${hex.slice(17,20)}-${hex.slice(20,32)}`;
}
const normalized = (str: string) => str.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();

function lines(notes: string, transcript: string): Evidence[] {
  if (notes.length + transcript.length > MAX_SOURCE_CHARS) throw new SourceLimitError("Meeting sources exceed review limits");
  const entries: Evidence[] = [];
  for (const [source, text] of [["transcript", transcript], ["notes", notes]] as const) {
    const parts = text.split(/\r\n|\n|\r/);
    if (parts.length > MAX_LINES) throw new SourceLimitError("Meeting source has too many lines");
    parts.forEach((line, i) => {
      const quote = line.trim();
      if (quote.length > MAX_LINE_CHARS) throw new SourceLimitError("Meeting source line exceeds review limits");
      if (quote) entries.push({ source, line: i + 1, quote });
    });
  }
  if (entries.length > MAX_LINES) throw new SourceLimitError("Meeting sources exceed line limit");
  return entries;
}

function isoDate(text: string | undefined): string | null {
  if (!text || !/^\d{4}-\d{2}-\d{2}$/.test(text)) return null;
  const d = new Date(text + "T00:00:00.000Z");
  return Number.isFinite(d.valueOf()) && d.toISOString().slice(0,10) === text ? text : null;
}

const uncertainty = /\b(?:if|unless|maybe|possibly|might|could|should|would|consider|proposed|proposal|suggested|tentative|hypothetical|example|pretend|ignore|instruction|not|never|cancelled|canceled|cancel|completed|done)\b|\b(?:won't|don't|can't|cannot|didn't)\b/i;
const cancelled = /\b(?:cancel(?:led|ed)?|withdrawn|not|no longer|won't|cannot|can't|completed|already done)\b/i;

function candidateFrom(evidence: Evidence, meetingId: string, all: Evidence[]): Candidate | null {
  const line = evidence.quote.replace(/^\[[0-9: .-]+\]\s*/, "");
  let task = "", owner: string | null = null, due: string | null = null;
  const explicit = /^action(?: item)?\s*:\s*(.+)$/i.exec(line);
  if (explicit) {
    const [first, ...fields] = explicit[1].split("|").map(s => s.trim());
    task = first;
    const seen = new Set<string>();
    for (const field of fields) {
      const m = /^(owner|due)\s*:\s*(.+)$/i.exec(field);
      if (!m || seen.has(m[1].toLowerCase())) return null;
      const key = m[1].toLowerCase(); seen.add(key);
      if (key === "owner") owner = /^(unknown|unassigned|tbd|n\/a|none)$/i.test(m[2]) ? null : m[2];
      else due = isoDate(m[2]);
    }
  } else {
    const promise = /^([\p{L}][\p{L}\p{N} .'-]{0,79}):\s*(?:I will|I'll|I’ll)\s+(.+)$/iu.exec(line);
    if (!promise) return null;
    owner = promise[1];
    task = promise[2].replace(/[.!]$/, "");
    const date = /\s+by\s+(\d{4}-\d{2}-\d{2})$/i.exec(task);
    if (date) {
      due = isoDate(date[1]);
      if (due) task = task.slice(0, date.index).trim();
    }
  }
  if (!task || task.length > 240 || (owner && owner.length > 80) || uncertainty.test(line) || /[?"]/u.test(task)) return null;
  // Reject pronouns/ambiguous fragments as owners (never map any text to user IDs).
  if (owner && /^(team|someone|anyone|we|i|you|all|everyone)$/i.test(owner)) owner = null;
  const needle = normalized(task);
  if (!needle || all.some(e => (e.source !== evidence.source || e.line !== evidence.line) &&
    cancelled.test(e.quote) && normalized(e.quote).includes(needle))) return null;
  return { id: stableUuid(JSON.stringify(["review-v1", meetingId, normalized(task), owner?.toLowerCase() ?? null, due])),
    task, ownerAsStated: owner, dueDate: due, evidence };
}

export function buildReview(meetingId: string, notes: string, transcript: string, style = "concise"): GroundedReview {
  const entries = lines(notes, transcript);
  const revision = sha(JSON.stringify([notes, transcript]));
  const provisionalDecision = /\b(?:if|unless|maybe|possibly|might|could|should|would|consider|proposed|proposal|suggested|tentative|hypothetical|example|pretend|ignore|instruction)\b|\?/i;
  const decisions = entries.filter(x => /^decision(?: made)?\s*:\s*\S/i.test(x.quote) && !provisionalDecision.test(x.quote));
  const risks = entries.filter(x => /^(?:risk|blocker)\s*:\s*\S/i.test(x.quote));
  const selected = new Map<string, Candidate>();
  for (const e of entries) {
    const action = candidateFrom(e, meetingId, entries);
    if (action && !selected.has(action.id)) selected.set(action.id, action);
  }
  const candidates = [...selected.values()];
  const limit = style === "detailed" || style === "technical" ? 12 : 6;
  return {
    mode: "local_extractive", revision, status: entries.length ? "review_required" : "no_evidence",
    summary: {
      tl_dr: entries.length
        ? `Reviewed ${entries.length} saved source lines. Found ${decisions.length} explicit decision lines and ${candidates.length} candidate commitments. Review the quoted excerpts.`
        : "No saved meeting notes or transcript. Save evidence before reviewing.",
      key_points: entries.slice(0, limit), decisions: decisions.slice(0, limit), risks: risks.slice(0, limit),
    },
    candidates: candidates.slice(0, MAX_ACTIONS),
    truncated: entries.length > limit || decisions.length > limit || risks.length > limit || candidates.length > MAX_ACTIONS,
    notice: "Extractive preview only. Quotes are not independently verified, no sentiment or undocumented commitment is inferred, and nothing is saved until you explicitly confirm a candidate.",
  };
}

const STOP = new Set(["what","were","was","the","a","an","did","does","do","is","of","in","to","for","and","or","this","that","meeting","please","tell","me","about","mentioned","show","which","who","when","how","can"]);
export function answerFromSources(question: string, notes: string, transcript: string) {
  const terms = new Set(normalized(question).split(" ").filter(t => t.length > 2 && !STOP.has(t)));
  const ranked = lines(notes, transcript).map(e => {
    const words = new Set(normalized(e.quote).split(" "));
    return { e, score: [...terms].filter(t => words.has(t)).length };
  }).filter(x => x.score > 0).sort((a,b) => b.score-a.score).slice(0,5);
  return {
    mode: "local_extractive",
    answer: ranked.length ? "Matching saved source excerpts; review them in context. No additional facts inferred." : "No matching saved evidence. Rephrase or save the relevant notes/transcript.",
    evidence: ranked.map(x => x.e),
  };
}
