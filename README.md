# MeetFlow

A full-stack meeting workspace built with Next.js, TypeScript, and Supabase. Organize meetings, keep notes and plans together, and review evidence-backed discussion excerpts and candidate action items without external model calls.

## Repository layout

| Path | Responsibility |
| --- | --- |
| [Meeting workspaces](app/%28app%29/meetings) | Meeting list and individual workspace views |
| [Notes](app/%28app%29/notes) and [planner](app/%28app%29/planner) | Notes and task planning |
| [AI routes](app/api/ai) | Summarize, extract, suggest, and chat endpoints |
| [Supabase migration](supabase/migrations/0001_init.sql) | Initial database schema |
| [tests](tests) | Vitest unit and integration suites |

## Run locally

Install Node.js and pnpm, configure a development Supabase project, and apply the [initial migration](supabase/migrations/0001_init.sql). Copy [`.env.example`](.env.example) to `.env.local` and set the Supabase URL and keys. The reviewed meeting routes use local extractive evidence and do not require AI provider keys. Keep service-role and provider keys out of browser code and version control.

```bash
pnpm install --frozen-lockfile
pnpm dev
```

Open `http://localhost:3000`. Run `pnpm typecheck` and `pnpm test` from the repository root to check the code. Use sample meeting content to try the AI features.

## Evidence review checkpoint
Open a meeting, save notes or transcript, then select **Build evidence review**. Explicit action notes such as `Action: Send report | Owner: Alice | Due: 2027-01-10` and clear first-person commitments can become candidates. The UI displays the exact source quote, location, owner as stated (never automatically assigned), and absolute ISO due date if valid. The heuristic rejects conditional/negative commitments and matching cancellation text; it cannot resolve every ambiguous or contradictory statement. Confirm only reviewed candidates; saved actions are replay-safe by deterministic ID and a changed source revision requires re-review. No decisions or tasks are automatically inserted, and video call summaries never invent a transcript.

API: POST /api/ai/review with meetingId and optional summary style; POST /api/ai/review/commit with meetingId, preview revision and candidateId. Legacy summarize/extract/suggest routes now return local previews of saved meeting sources only; chat accepts meetingId and question, returning exact matching snippets. Raw client-supplied meeting text is rejected by these routes: save it to the meeting first. Team membership and existing RLS restrict access. This conservative local extractive baseline does not guarantee semantic completeness or prove source truth, and it does not record or transcribe live audio, resolve relative dates, identity-match owners, or send emails/calendar invitations.


The saved-source revision check runs immediately before writing, not in a database transaction with source updates. Real Supabase RLS, concurrent source edits/commit, long-term action deduplication, browser behavior and realistic traffic are separate release gates. Video conferencing remains a separate integration; this checkpoint does not establish room access control, transcription or calendar/email behavior.
