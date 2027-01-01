import { NextResponse } from "next/server";
import { meetingSource, QuestionRequest, errorResponse } from "@/lib/ai/meeting-review-api";
import { answerFromSources } from "@/lib/ai/grounded-review";

export async function POST(request: Request) {
  try {
    const { input, notes, transcript } = await meetingSource(request, QuestionRequest);
    return NextResponse.json(answerFromSources(input.question, notes, transcript));
  } catch (error) { return errorResponse(error); }
}
