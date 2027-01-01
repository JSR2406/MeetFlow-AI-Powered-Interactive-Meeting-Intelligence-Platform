import { NextResponse } from "next/server";
import { meetingSource, ReviewRequest, errorResponse } from "@/lib/ai/meeting-review-api";
import { buildReview } from "@/lib/ai/grounded-review";

export async function POST(request: Request) {
  try {
    const { input, notes, transcript } = await meetingSource(request, ReviewRequest);
    return NextResponse.json(buildReview(input.meetingId, notes, transcript, input.style));
  } catch (error) { return errorResponse(error); }
}
