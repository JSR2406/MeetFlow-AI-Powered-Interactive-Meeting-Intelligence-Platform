import { NextResponse } from "next/server";
import { meetingSource, ReviewRequest, errorResponse } from "@/lib/ai/meeting-review-api";
import { buildReview } from "@/lib/ai/grounded-review";

export async function POST(request: Request) {
  try {
    const { input, notes, transcript } = await meetingSource(request, ReviewRequest);
    const review = buildReview(input.meetingId, notes, transcript, input.style);
    return NextResponse.json({ items: [], extracted: review.candidates, revision: review.revision, mode: review.mode, notice: review.notice });
  } catch (error) { return errorResponse(error); }
}
