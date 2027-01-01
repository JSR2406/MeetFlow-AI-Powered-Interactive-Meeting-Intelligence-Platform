// @vitest-environment node
import { describe, it, expect, vi, beforeEach } from "vitest";
vi.setConfig({ testTimeout: 20_000 });
const MEETING="aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const TEAM="bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const USER="cccccccc-cccc-4ccc-8ccc-cccccccccccc";

const state = vi.hoisted(() => ({
  user: { id:"cccccccc-cccc-4ccc-8ccc-cccccccccccc" } as {id:string}|null,
  member:true, transcript:"Action: Ship prototype | Owner: Alice | Due: 2027-01-10",
  notes:{type:"doc",content:[{type:"paragraph",content:[{type:"text",text:"Decision: Review prototype."}]}]} as unknown,
  rows:new Map<string,any>(), calls:[] as string[], writes:0,
}));
vi.mock("@/lib/supabase/server", () => ({
  createClient: vi.fn(async () => ({
    auth: {getUser: async()=>({data:{user:state.user}})},
    from: (name:string)=>{
      state.calls.push(name);
      const conditions:Record<string,string>={};
      const chain={
        select:()=>chain,
        eq:(field:string,value:string)=>{ conditions[field]=value; return chain; },
        order:()=>chain,
        limit:()=>chain,
        maybeSingle:async()=>{
          if(name==="meetings")return {data:conditions.id==="aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa"?{id:conditions.id,team_id:"bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb"}:null,error:null};
          if(name==="team_members")return {data:state.member&&conditions.team_id==="bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb"&&conditions.user_id==="cccccccc-cccc-4ccc-8ccc-cccccccccccc"?{user_id:conditions.user_id}:null,error:null};
          if(name==="notes")return {data:{content:state.notes},error:null};
          if(name==="transcripts")return {data:{raw_text:state.transcript},error:null};
          if(name==="action_items")return {data:state.rows.get(conditions.id)?.meeting_id===conditions.meeting_id?state.rows.get(conditions.id):null,error:null};
          throw Error("Unexpected table");
        },
        upsert:(row:any, opts:any)=>({select:async()=>{
          expect(name).toBe("action_items"); expect(opts.ignoreDuplicates).toBe(true);
          if(state.rows.has(row.id)) return {data:[],error:null};
          state.writes++;state.rows.set(row.id,row);
          return {data:[{id:row.id,meeting_id:row.meeting_id}],error:null};
        }}),
      };
      return chain;
    },
  })),
}));
vi.mock("ai",()=>({generateObject:vi.fn(()=>{throw Error("External AI forbidden");}),streamText:vi.fn(()=>{throw Error("External AI forbidden");})}));

const request = (body:unknown) => new Request("http://localhost/api/ai/review",{
  method:"POST", headers:{"Content-Type":"application/json"}, body:JSON.stringify(body),
});
async function preview() {
  const { POST }=await import("@/app/api/ai/review/route");
  const response=await POST(request({meetingId:MEETING}));
  expect(response.status).toBe(200);
  return response.json();
}

beforeEach(()=>{
  state.user={id:USER}; state.member=true;
  state.transcript="Action: Ship prototype | Owner: Alice | Due: 2027-01-10";
  state.notes={type:"doc",content:[{type:"paragraph",content:[{type:"text",text:"Decision: Review prototype."}]}]};
  state.rows.clear();state.calls.length=0;state.writes=0;
});

describe("saved source review and explicit commit",()=>{
  it("authenticates and checks team membership before loading sources",async()=>{
    const {POST}=await import("@/app/api/ai/review/route");
    state.user=null;
    expect((await POST(request({meetingId:MEETING}))).status).toBe(401);
    expect(state.calls).toEqual([]);
    state.user={id:USER};state.member=false;
    expect((await POST(request({meetingId:MEETING}))).status).toBe(404);
    expect(state.calls).toEqual(["meetings","team_members"]);
  });
  it("rejects cross-meeting and caller-supplied source text",async()=>{
    const {POST}=await import("@/app/api/ai/review/route");
    expect((await POST(request({meetingId:"dddddddd-dddd-4ddd-8ddd-dddddddddddd"}))).status).toBe(404);
    expect((await POST(request({meetingId:MEETING,content:"Forged action"}))).status).toBe(400);
    expect(state.writes).toBe(0);
  });
  it("summarize and extract endpoints are previews only, no admin lookup or writes",async()=>{
    const sum=await import("@/app/api/ai/summarize/route");
    const ext=await import("@/app/api/ai/extract/route");
    expect((await (await sum.POST(request({meetingId:MEETING}))).json()).summary.decisions[0].quote).toBe("Decision: Review prototype.");
    const result=await (await ext.POST(request({meetingId:MEETING}))).json();
    expect(result.items).toEqual([]);
    expect(result.extracted[0].ownerAsStated).toBe("Alice");
    expect(state.writes).toBe(0);
  });
  it("commits confirmed source candidate once and preserves existing edits",async()=>{
    const result=await preview();
    const {POST}=await import("@/app/api/ai/review/commit/route");
    const body={meetingId:MEETING,revision:result.revision,candidateId:result.candidates[0].id};
    expect((await (await POST(request(body))).json()).created).toBe(true);
    const saved=state.rows.get(body.candidateId);
    expect(saved.title).toBe("Ship prototype");
    expect(saved.assignee_id).toBeNull();
    expect(saved.priority).toBeNull();
    expect(saved.due_date).toBe("2027-01-10");
    expect(saved.description).toContain("Owner as stated, not assigned: Alice");
    saved.status="done";saved.title="Edited by founder";
    expect((await (await POST(request(body))).json()).created).toBe(false);
    expect(state.rows.get(body.candidateId).title).toBe("Edited by founder");
    expect(state.rows.get(body.candidateId).status).toBe("done");
    expect(state.writes).toBe(1);
  });
  it("rejects stale preview, fabricated candidate and cross-team commit",async()=>{
    const result=await preview();
    const {POST}=await import("@/app/api/ai/review/commit/route");
    const body={meetingId:MEETING,revision:result.revision,candidateId:result.candidates[0].id};
    expect((await POST(request({...body,candidateId:"eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee"}))).status).toBe(404);
    state.transcript="Action: Changed task";
    expect((await POST(request(body))).status).toBe(409);
    state.member=false;
    expect((await POST(request(body))).status).toBe(404);
    expect(state.writes).toBe(0);
  });
  it("bounded JSON and source limits fail before any action writes",async()=>{
    const {POST}=await import("@/app/api/ai/review/route");
    expect((await POST(request({meetingId:MEETING,content:"x".repeat(20000)}))).status).toBe(413);
    state.transcript="x".repeat(40001);
    expect((await POST(request({meetingId:MEETING}))).status).toBe(413);
    expect(state.writes).toBe(0);
  });
  it("suggest route returns review guidance and cited source candidates, never writes",async()=>{
    const {POST}=await import("@/app/api/ai/suggest/route");
    const result=await (await POST(request({meetingId:MEETING}))).json();
    expect(result.mode).toBe("local_extractive");
    expect(result.plan.candidates[0].evidence.quote).toBe(state.transcript);
    expect(state.writes).toBe(0);
  });
  it("source chat returns only matching snippets and abstains without evidence",async()=>{
    const {POST}=await import("@/app/api/ai/chat/route");
    const relevant=await (await POST(request({meetingId:MEETING,question:"Who owns prototype?"}))).json();
    expect(relevant.evidence.length).toBeGreaterThan(0);
    expect(relevant.evidence.every((e:any)=>["notes","transcript"].includes(e.source))).toBe(true);
    const no=await (await POST(request({meetingId:MEETING,question:"zzzz qqqqq"}))).json();
    expect(no.evidence).toEqual([]);
    expect(state.writes).toBe(0);
  });
});
