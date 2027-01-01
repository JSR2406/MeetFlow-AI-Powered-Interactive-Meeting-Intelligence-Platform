import { z } from "zod";
import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { notesText, SourceLimitError } from "@/lib/ai/grounded-review";

const style = z.enum(["concise", "detailed", "executive", "technical"]);
export const ReviewRequest = z.strictObject({ meetingId: z.string().uuid(), style: style.optional() });
export const CommitRequest = z.strictObject({ meetingId: z.string().uuid(), revision: z.string().regex(/^[a-f0-9]{64}$/), candidateId: z.string().uuid() });
export const QuestionRequest = z.strictObject({ meetingId: z.string().uuid(), question: z.string().trim().min(1).max(500) });

export class ApiError extends Error {
  constructor(readonly status: number, message: string) { super(message); }
}
const MAX_BODY_BYTES = 16_384;
export async function readBoundedJson(request: Request): Promise<unknown> {
  const length = request.headers.get("content-length");
  if (length !== null && Number(length) > MAX_BODY_BYTES) throw new ApiError(413, "Request too large");
  if (!request.body) throw new ApiError(400, "Invalid JSON");
  const reader = request.body.getReader();
  const decoder = new TextDecoder("utf-8", { fatal: true });
  let lengthRead = 0, text = "";
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      lengthRead += value.byteLength;
      if (lengthRead > MAX_BODY_BYTES) {
        await reader.cancel().catch(() => {});
        throw new ApiError(413, "Request too large");
      }
      text += decoder.decode(value, { stream: true });
    }
    return JSON.parse(text + decoder.decode());
  } catch (error) {
    if (error instanceof ApiError) throw error;
    throw new ApiError(400, "Invalid JSON");
  } finally { reader.releaseLock(); }
}

export async function meetingSource<T extends {meetingId: string}>(request: Request, schema: z.ZodType<T>) {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) throw new ApiError(401, "Unauthorized");
  const parsed = schema.safeParse(await readBoundedJson(request));
  if (!parsed.success) throw new ApiError(400, "Invalid request; review uses saved meeting evidence only");
  const input = parsed.data;
  const { data: meeting, error } = await supabase.from("meetings").select("id,team_id").eq("id", input.meetingId).maybeSingle();
  if (error || !meeting) throw new ApiError(404, "Meeting unavailable");
  const member = await supabase.from("team_members").select("user_id").eq("team_id", meeting.team_id).eq("user_id", user.id).maybeSingle();
  if (member.error || !member.data) throw new ApiError(404, "Meeting unavailable");
  const [notes, transcript] = await Promise.all([
    supabase.from("notes").select("content").eq("meeting_id", meeting.id).maybeSingle(),
    supabase.from("transcripts").select("raw_text").eq("meeting_id", meeting.id).order("created_at", {ascending:false}).order("id", {ascending:false}).limit(1).maybeSingle(),
  ]);
  if (notes.error || transcript.error) throw new ApiError(503, "Saved evidence unavailable");
  return { supabase, input, notes: notesText(notes.data?.content ?? ""), transcript: transcript.data?.raw_text ?? "" };
}
export function errorResponse(error: unknown) {
  if (error instanceof ApiError) return NextResponse.json({ error: error.message }, { status: error.status });
  if (error instanceof SourceLimitError) return NextResponse.json({ error: error.message }, { status: 413 });
  return NextResponse.json({ error: "Meeting review failed" }, { status: 500 });
}
