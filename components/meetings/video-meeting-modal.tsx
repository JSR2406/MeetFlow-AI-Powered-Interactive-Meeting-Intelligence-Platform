"use client";

import { useState, useEffect, useCallback } from "react";
import { Video, X, Mic, MicOff, VideoOff, Maximize2, Minimize2, ExternalLink, Sparkles, Loader2 } from "lucide-react";
import { toast } from "sonner";

interface VideoMeetingModalProps {
  meetingId: string;
  meetingTitle: string;
  onClose: () => void;
}

export function VideoMeetingModal({
  meetingId,
  meetingTitle,
  onClose,
}: VideoMeetingModalProps) {
  const [phase, setPhase] = useState<"lobby" | "meeting" | "ended">("lobby");
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [elapsed, setElapsed] = useState(0);
  const [summarizing, setSummarizing] = useState(false);
  const [summary, setSummary] = useState<string | null>(null);

  // Room name: stable per meeting
  const roomName = `meetflow-${meetingId.replace(/[^a-zA-Z0-9]/g, "").slice(0, 20)}`;
  const jitsiUrl = `https://meet.jit.si/${roomName}#config.prejoinPageEnabled=false&config.startWithAudioMuted=false&config.startWithVideoMuted=false&interfaceConfig.SHOW_JITSI_WATERMARK=false&interfaceConfig.TOOLBAR_BUTTONS=["microphone","camera","closedcaptions","desktop","fullscreen","fodeviceselection","hangup","chat","recording","shortcuts","tileview","videobackgroundblur","download","help","mute-everyone"]`;

  // Timer
  useEffect(() => {
    if (phase !== "meeting") return;
    const t = setInterval(() => setElapsed((p) => p + 1), 1000);
    return () => clearInterval(t);
  }, [phase]);

  const formatTime = (s: number) => {
    const m = Math.floor(s / 60).toString().padStart(2, "0");
    const sec = (s % 60).toString().padStart(2, "0");
    return `${m}:${sec}`;
  };

  const handleEndMeeting = useCallback(async () => {
    setPhase("ended");
    setSummarizing(true);
    try {
      const res = await fetch("/api/ai/summarize", {
        method:"POST", headers:{"Content-Type":"application/json"},
        body:JSON.stringify({meetingId, style:"concise"}),
      });
      const result = await res.json();
      if (!res.ok) throw new Error("Saved meeting evidence unavailable");
      const summary = result.summary;
      const sections = [summary.tl_dr,
        ...summary.key_points.map((e: {source:string;line:number;quote:string}) => `[${e.source} line ${e.line}] ${e.quote}`),
        result.notice];
      setSummary(sections.join("\n\n"));
    } catch {
      setSummary("No summary was generated. Save a transcript or notes in the workspace, then build an evidence review.");
      toast.error("Saved meeting evidence unavailable.");
    } finally { setSummarizing(false); }
  }, [meetingId]);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 backdrop-blur-sm p-4">
      <div className={`bg-background border border-border rounded-2xl flex flex-col overflow-hidden transition-all ${
        isFullscreen ? "w-full h-full rounded-none" : "w-full max-w-5xl h-[80vh]"
      }`}>

        {/* Header */}
        <div className="flex items-center justify-between px-4 py-3 border-b border-border bg-card/50">
          <div className="flex items-center gap-3">
            <div className="w-2 h-2 rounded-full bg-brand animate-pulse" />
            <span className="text-sm font-semibold">{meetingTitle}</span>
            {phase === "meeting" && (
              <span className="text-xs text-muted-foreground bg-secondary px-2 py-0.5 rounded-full font-mono">
                {formatTime(elapsed)}
              </span>
            )}
          </div>
          <div className="flex items-center gap-2">
            <button
              onClick={() => setIsFullscreen(!isFullscreen)}
              className="p-1.5 rounded-lg hover:bg-secondary transition-colors text-muted-foreground hover:text-foreground"
            >
              {isFullscreen ? <Minimize2 className="w-4 h-4" /> : <Maximize2 className="w-4 h-4" />}
            </button>
            <button
              onClick={onClose}
              className="p-1.5 rounded-lg hover:bg-destructive/10 hover:text-destructive transition-colors text-muted-foreground"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Content */}
        {phase === "lobby" && (
          <div className="flex-1 flex items-center justify-center">
            <div className="text-center space-y-6 p-8 max-w-md">
              <div className="w-16 h-16 rounded-2xl bg-brand/10 flex items-center justify-center mx-auto">
                <Video className="w-8 h-8 text-brand" />
              </div>
              <div>
                <h2 className="text-xl font-bold mb-2">Start Video Meeting</h2>
                <p className="text-sm text-muted-foreground leading-relaxed">
                  Launch a video call for <strong>{meetingTitle}</strong> powered by Jitsi Meet.
                  After the call, review the notes and transcript you have saved. The call is not automatically transcribed.
                </p>
              </div>

              <div className="space-y-2 text-left">
                {[
                  "🎥 HD video with up to 50 participants",
                  "📝 Review saved meeting evidence",
                  "📝 Notes sync in real-time during call",
                  "🔗 Share room link with your team",
                ].map((f) => (
                  <div key={f} className="flex items-center gap-2 text-sm text-muted-foreground">
                    <span>{f}</span>
                  </div>
                ))}
              </div>

              <div className="space-y-3">
                <button
                  onClick={() => setPhase("meeting")}
                  className="w-full flex items-center justify-center gap-2 py-3 rounded-xl bg-brand text-white font-medium hover:bg-brand/90 transition-colors"
                >
                  <Video className="w-4 h-4" />
                  Join Meeting Room
                </button>
                <a
                  href={`https://meet.jit.si/${roomName}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="w-full flex items-center justify-center gap-2 py-2.5 rounded-xl border border-border text-sm font-medium hover:bg-secondary transition-colors"
                >
                  <ExternalLink className="w-3.5 h-3.5" />
                  Open in new tab
                </a>
              </div>

              <p className="text-xs text-muted-foreground">
                Room ID: <code className="bg-secondary px-1.5 py-0.5 rounded">{roomName}</code> — Share with participants
              </p>
            </div>
          </div>
        )}

        {phase === "meeting" && (
          <div className="flex-1 flex flex-col">
            <iframe
              src={jitsiUrl}
              allow="camera; microphone; fullscreen; display-capture; autoplay"
              className="flex-1 w-full border-0"
              title={`Video meeting: ${meetingTitle}`}
            />
            <div className="px-4 py-3 border-t border-border bg-card/50 flex items-center justify-between">
              <div className="flex items-center gap-2 text-xs text-muted-foreground">
                <div className="w-1.5 h-1.5 rounded-full bg-brand animate-pulse" />
                Meeting in progress · {formatTime(elapsed)}
              </div>
              <button
                onClick={handleEndMeeting}
                className="flex items-center gap-2 px-4 py-2 rounded-xl bg-red-500 text-white text-sm font-medium hover:bg-red-600 transition-colors"
              >
                End Meeting & Summarize
              </button>
            </div>
          </div>
        )}

        {phase === "ended" && (
          <div className="flex-1 overflow-y-auto p-6 space-y-6">
            <div className="text-center">
              <div className="w-12 h-12 rounded-2xl bg-green-500/10 flex items-center justify-center mx-auto mb-3">
                <Sparkles className="w-6 h-6 text-green-500" />
              </div>
              <h2 className="text-lg font-bold">Meeting ended</h2>
              <p className="text-sm text-muted-foreground mt-1">Duration: {formatTime(elapsed)}</p>
            </div>

            {summarizing ? (
              <div className="flex flex-col items-center gap-3 py-8">
                <Loader2 className="w-6 h-6 animate-spin text-brand" />
                <p className="text-sm text-muted-foreground">Reviewing saved notes and transcript...</p>
              </div>
            ) : summary ? (
              <div className="rounded-2xl border border-brand/20 bg-brand/5 p-5 space-y-3">
                <div className="flex items-center gap-2 text-brand font-semibold text-sm">
                  <Sparkles className="w-4 h-4" />
                  Saved-source evidence review
                </div>
                <div className="text-sm text-foreground leading-relaxed whitespace-pre-wrap">{summary}</div>
              </div>
            ) : null}

            <div className="flex gap-3">
              <button
                onClick={onClose}
                className="flex-1 py-2.5 rounded-xl border border-border text-sm font-medium hover:bg-secondary transition-colors"
              >
                Close
              </button>
              <button
                onClick={() => {
                  if (summary) {
                    navigator.clipboard.writeText(summary);
                    toast.success("Summary copied to clipboard!");
                  }
                }}
                className="flex-1 py-2.5 rounded-xl bg-brand text-white text-sm font-medium hover:bg-brand/90 transition-colors"
              >
                Copy Summary
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
