"use client";
import { useState, useRef } from "react";
import { Sparkles, Check, Loader2, Send } from "lucide-react";
import { toast } from "sonner";
import type { GroundedReview, Evidence } from "@/lib/ai/grounded-review";
import type { Database } from "@/types/database";

interface AIChatSidebarProps {
  meetingId: string;
  meetingTitle: string;
  transcript?: string;
  notesContent?: Database["public"]["Tables"]["notes"]["Row"]["content"];
  preferredStyle: string;
  userId: string;
}

function Quote({ evidence }: { evidence: Evidence }) {
  return <blockquote className="border-l-2 border-brand/50 pl-2 text-xs">
    <span className="text-muted-foreground">{evidence.source} · line {evidence.line}</span>
    <p className="whitespace-pre-wrap break-words">{evidence.quote}</p>
  </blockquote>;
}

export function AIChatSidebar({ meetingId, meetingTitle, preferredStyle }: AIChatSidebarProps) {
  const [review, setReview] = useState<GroundedReview | null>(null);
  const [saved, setSaved] = useState<string[]>([]);
  const [answer, setAnswer] = useState<{answer:string; evidence:Evidence[]} | null>(null);
  const [question, setQuestion] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const inFlight = useRef(false);
  const style = ["concise", "detailed", "executive", "technical"].includes(preferredStyle) ? preferredStyle : "concise";

  async function run(path: string, payload: object, apply: (result: any) => void) {
    if (inFlight.current) return;
    inFlight.current = true;
    setBusy(true); setError("");
    try {
      const res = await fetch(path, { method: "POST", headers: {"Content-Type":"application/json"}, body: JSON.stringify(payload) });
      const result = await res.json();
      if (!res.ok) throw new Error(typeof result.error === "string" ? result.error : "Request failed");
      apply(result);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Meeting review failed");
    } finally { setBusy(false); inFlight.current = false; }
  }

  const build = () => run("/api/ai/review", { meetingId, style }, result => {
    setReview(result); setAnswer(null); setSaved([]);
  });
  const ask = () => question.trim() && run("/api/ai/chat", {meetingId, question:question.trim()}, result => {
    setAnswer(result); setQuestion("");
  });
  const save = (candidateId: string) => {
    if (!review) return;
    run("/api/ai/review/commit", {meetingId, revision:review.revision, candidateId}, result => {
      setSaved(previous => [...previous, candidateId]);
      toast.success(result.created ? "Reviewed action saved" : "Action was already saved");
    });
  };

  return <div className="flex flex-col h-full">
    <div className="p-3 border-b border-border/50 space-y-2">
      <h3 className="text-sm font-semibold">{meetingTitle}</h3>
      <p className="text-xs text-muted-foreground">Local evidence review. Save notes and the transcript first. No recording is inferred, nothing is sent to an AI provider, and no tasks are created automatically.</p>
      <button onClick={build} disabled={busy} className="flex items-center gap-1 px-3 py-2 bg-brand text-white rounded-lg text-xs disabled:opacity-50">
        {busy ? <Loader2 className="w-3 h-3 animate-spin" /> : <Sparkles className="w-3 h-3" />} Build evidence review
      </button>
      {error && <p role="alert" className="text-xs text-red-600">{error}</p>}
    </div>
    <div className="flex-1 overflow-y-auto p-3 space-y-4">
      {review && <>
        <section className="space-y-2">
          <h4 className="text-sm font-semibold">Summary from saved sources</h4>
          <p className="text-xs">{review.summary.tl_dr}</p>
          <p className="text-xs text-muted-foreground">Selected excerpts, not a complete transcript.{review.truncated ? " Preview limits applied; review the full saved sources." : ""}</p>
          {review.summary.key_points.map(e => <Quote key={e.source+e.line} evidence={e}/>)}
        </section>
        <section className="space-y-2"><h4 className="text-sm font-semibold">Explicit decisions</h4>
          {review.summary.decisions.length ? review.summary.decisions.map(e=><Quote key={e.source+e.line} evidence={e}/>) : <p className="text-xs text-muted-foreground">No explicit decision found.</p>}
        </section>
        <section className="space-y-2"><h4 className="text-sm font-semibold">Risks and blockers</h4>
          {review.summary.risks.length ? review.summary.risks.map(e=><Quote key={e.source+e.line} evidence={e}/>) : <p className="text-xs text-muted-foreground">No explicitly labeled risks found; this does not establish there are none.</p>}
        </section>
        <section className="space-y-2"><h4 className="text-sm font-semibold">Candidate actions — review before saving</h4>
          {review.candidates.length ? review.candidates.map(item => <article key={item.id} className="space-y-2 p-3 rounded-xl border border-border">
            <p className="text-xs font-semibold">{item.task}</p>
            <p className="text-xs">Owner stated: {item.ownerAsStated ?? "Unknown"} (not assigned)</p>
            <p className="text-xs">Absolute due date: {item.dueDate ?? "Not established"}</p>
            <Quote evidence={item.evidence}/>
            <button onClick={() => save(item.id)} disabled={busy || saved.includes(item.id)} className="flex gap-1 items-center text-xs text-brand disabled:opacity-50">
              <Check className="w-3 h-3"/> {saved.includes(item.id) ? "Saved" : "Confirm and save action"}
            </button>
          </article>) : <p className="text-xs text-muted-foreground">No supported explicit commitments. Add clear action notes or save tasks manually.</p>}
          <p className="text-[11px] text-muted-foreground">{review.notice}</p>
        </section>
      </>}
      {answer && <section className="space-y-2"><h4 className="text-sm font-semibold">Source search</h4><p className="text-xs">{answer.answer}</p>
        {answer.evidence.map(e=><Quote key={e.source+e.line} evidence={e}/>)}</section>}
    </div>
    <form className="p-3 border-t border-border flex gap-2" onSubmit={e => {e.preventDefault(); ask();}}>
      <input aria-label="Search saved meeting evidence" placeholder="Ask about a topic..." className="min-w-0 flex-1 rounded border p-2 text-xs bg-background"
        value={question} maxLength={500} onChange={e=>setQuestion(e.target.value)} />
      <button aria-label="Search" disabled={busy || !question.trim()} className="p-2 rounded-lg bg-brand text-white disabled:opacity-50"><Send className="w-4 h-4"/></button>
    </form>
  </div>;
}
