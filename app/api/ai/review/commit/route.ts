import { NextResponse } from "next/server";
import { meetingSource, CommitRequest, ApiError, errorResponse } from "@/lib/ai/meeting-review-api";
import { buildReview } from "@/lib/ai/grounded-review";

export async function POST(request: Request) {
  try {
    const { supabase, input, notes, transcript } = await meetingSource(request, CommitRequest);
    const review = buildReview(input.meetingId, notes, transcript);
    if (input.revision !== review.revision) throw new ApiError(409, "Saved evidence changed; rebuild the preview");
    const item = review.candidates.find(x => x.id === input.candidateId);
    if (!item) throw new ApiError(404, "Candidate unavailable");
    const description = [
      "Reviewed source excerpt (not independently verified): " + item.evidence.quote,
      `Source: ${item.evidence.source}, line ${item.evidence.line}; revision ${review.revision}`,
      item.ownerAsStated ? "Owner as stated, not assigned: " + item.ownerAsStated : "Owner not stated",
      item.dueDate ? "Explicit ISO due date: " + item.dueDate : "No verified absolute due date",
    ].join("\n");
    // Unique deterministic UUID in the existing action table. Conflict never
    // overwrites manually edited, assigned or completed items.
    const { data, error } = await supabase.from("action_items").upsert({
      id: item.id, meeting_id: input.meetingId, title: item.task,
      description, assignee_id: null, due_date: item.dueDate, priority: null, status: "todo",
    }, { onConflict: "id", ignoreDuplicates: true }).select("id,meeting_id");
    if (error) throw new ApiError(503, "Unable to save reviewed action");
    if (data?.length) return NextResponse.json({ id: item.id, created: true });
    const existing = await supabase.from("action_items").select("id,meeting_id").eq("id", item.id).eq("meeting_id", input.meetingId).maybeSingle();
    if (existing.error || !existing.data) throw new ApiError(503, "Unable to verify saved action");
    return NextResponse.json({ id: item.id, created: false });
  } catch (error) { return errorResponse(error); }
}
