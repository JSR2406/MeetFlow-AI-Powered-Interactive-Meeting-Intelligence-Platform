import { NextResponse } from "next/server";
import { meetingSource, ReviewRequest, errorResponse } from "@/lib/ai/meeting-review-api";
import { buildReview } from "@/lib/ai/grounded-review";

export async function POST(request: Request) {
  try {
    const { input, notes, transcript } = await meetingSource(request, ReviewRequest);
    const review = buildReview(input.meetingId, notes, transcript, input.style);
    return NextResponse.json({ mode: review.mode, plan: {
      next_steps: review.candidates.length ? ["Review each quoted commitment; explicitly save only confirmed actions."] : ["Save or clarify relevant meeting notes before creating tasks."],
      risks: review.summary.risks, alternatives: [], candidates: review.candidates,
    }, notice: review.notice });
  } catch (error) { return errorResponse(error); }
}
