import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { publishResumeReplacement, saveResumeReplacementChunks, type ReplacementDraft } from "./replacement";
import { ProviderQuotaError, ProviderUnavailableError } from "../ai/usage-limits";

vi.mock("server-only", () => ({}));
const { embed } = vi.hoisted(() => ({ embed: vi.fn() }));
vi.mock("../ai/embeddings", () => ({ embedResumeChunks: embed }));
const id = "11111111-1111-4111-8111-111111111111";
const oldId = "22222222-2222-4222-8222-222222222222";
const token = "33333333-3333-4333-8333-333333333333";
const hash = "a".repeat(64);
const send = vi.fn();
let draft: ReplacementDraft;
const signal = () => AbortSignal.timeout(5000);
const receipt = () => ({ ingestionId:id, revision:1, reviewHash:hash, chunkCount:1, profileStatus:"published" as const, downloadApproved:true, isCurrent:true });

beforeEach(() => {
  vi.stubEnv("SUPABASE_URL","https://database.test");
  vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY","sb_secret_test");
  vi.stubGlobal("fetch",send.mockReset());
  embed.mockReset().mockResolvedValue([Array<number>(768).fill(0.1)]);
  draft = {ingestionId:id,filename:"source.pdf",expectedActiveIngestionId:oldId,revision:1,reviewHash:hash,
    workflowStage:"profile_approved",profile:{name:"Alex Example",title:"Engineer",experience:[],projects:[],skills:["TypeScript"]},
    contactApproved:false,portraitChoice:{mode:"none"},sourcePortrait:null,downloadApproved:true,status:"draft",receipt:null,
    chunks:[{content:"Built reporting systems.",metadata:{page:1,slug:"experience-1",section:"Experience"}}]};
  send.mockImplementation(async (url:URL, options:RequestInit) => {
    if (url.pathname.endsWith("read_resume_replacement")) return Response.json(draft);
    if (url.pathname.endsWith("claim_resume_replacement")) return Response.json({status:"claimed",leaseToken:token});
    if (url.pathname.endsWith("publish_resume_replacement")) return Response.json(receipt());
    if (url.pathname.endsWith("release_resume_replacement_claim")) return Response.json(true);
    if (url.pathname.endsWith("ingestion_attempts")) return Response.json([{storage_path:`${id}.pdf`}]);
    if (options.method==="HEAD") return new Response(null,{headers:{"Content-Type":"application/pdf","Content-Length":"100"}});
    throw new Error("Unexpected fixture request");
  });
});
afterEach(() => { vi.unstubAllEnvs();vi.unstubAllGlobals(); });
const calls = (suffix:string) => send.mock.calls.filter(([url])=>new URL(url).pathname.endsWith(suffix));

it("publishes the exact saved review through one claimed atomic operation",async()=>{
  expect(await publishResumeReplacement(id,1,hash,signal())).toEqual(receipt());
  expect(embed).toHaveBeenCalledWith(["Built reporting systems."],expect.any(AbortSignal));
  expect(calls("publish_resume_replacement")).toHaveLength(1);
  const payload=JSON.parse(calls("publish_resume_replacement")[0][1].body);
  expect(payload).toMatchObject({p_ingestion_id:id,p_revision:1,p_review_hash:hash,p_lease_token:token,p_portrait_path:null});
});

it("denies stale, changed or unsafe reviews before provider work",async()=>{
  for (const change of [{status:"stale"},{revision:2},{reviewHash:"b".repeat(64)},{chunks:[{content:"Contact alex@example.test",metadata:{}}]}]) {
    Object.assign(draft,change);
    await expect(publishResumeReplacement(id,1,hash,signal())).rejects.toThrow();
    expect(embed).not.toHaveBeenCalled();
    Object.assign(draft,{status:"draft",revision:1,reviewHash:hash,chunks:[{content:"Built reporting systems.",metadata:{page:1,slug:"experience-1"}}]});
  }
});

it("returns a matching historical receipt without claiming or embedding again",async()=>{
  draft.status="published";draft.workflowStage="published";draft.chunks=[];draft.receipt={...receipt(),isCurrent:false};
  expect(await publishResumeReplacement(id,1,hash,signal())).toEqual(draft.receipt);
  expect(embed).not.toHaveBeenCalled();expect(calls("claim_resume_replacement")).toHaveLength(0);
});

it("does not repeat work for a publishing review or a competing publication claim",async()=>{
  draft.status="publishing";
  expect(await publishResumeReplacement(id,1,hash,signal())).toEqual({status:"publishing"});
  draft.status="draft";
  send.mockImplementationOnce(async()=>Response.json(draft)).mockImplementationOnce(async()=>Response.json({status:"publishing"}));
  expect(await publishResumeReplacement(id,1,hash,signal())).toEqual({status:"publishing"});
  expect(embed).not.toHaveBeenCalled();
});

it("withholds private candidate text before any draft write",async()=>{
  const edit={expectedRevision:1,contents:["alex@example.test"]};
  await expect(saveResumeReplacementChunks(id,edit)).rejects.toThrow();
  expect(send).not.toHaveBeenCalled();
});

it("keeps the live release untouched when copied-photo storage fails",async()=>{
  draft.portraitChoice={mode:"keep"};draft.sourcePortrait=`portraits/${oldId}/${token}.jpg`;
  const normal=send.getMockImplementation()!;
  send.mockImplementation((url:URL,options:RequestInit)=>url.pathname.includes("/files/")?Promise.resolve(new Response(null,{status:503})):normal(url,options));
  await expect(publishResumeReplacement(id,1,hash,signal())).rejects.toThrow();
  expect(embed).not.toHaveBeenCalled();expect(calls("publish_resume_replacement")).toHaveLength(0);
  expect(calls("release_resume_replacement_claim")).toHaveLength(1);
});

it("releases known failed provider work without exposing details or switching the live version",async()=>{
  embed.mockRejectedValue(new Error("private provider details"));
  await expect(publishResumeReplacement(id,1,hash,signal())).rejects.not.toThrow("private provider details");
  expect(calls("publish_resume_replacement")).toHaveLength(0);expect(calls("release_resume_replacement_claim")).toHaveLength(1);
});

it("preserves an uncertain final claim for status checking instead of silently repeating work",async()=>{
  const normal=send.getMockImplementation()!;
  send.mockImplementation((url:URL,options:RequestInit)=>url.pathname.endsWith("publish_resume_replacement")?Promise.reject(new Error("response lost")):normal(url,options));
  await expect(publishResumeReplacement(id,1,hash,signal())).rejects.toThrow(/status/i);
  expect(embed).toHaveBeenCalledTimes(1);expect(calls("release_resume_replacement_claim")).toHaveLength(0);
});

it("does not dispatch provider work after an aborted publication",async()=>{
  const controller=new AbortController();controller.abort();
  await expect(publishResumeReplacement(id,1,hash,controller.signal)).rejects.toThrow();
  expect(embed).not.toHaveBeenCalled();
});

it("copies a kept portrait when storage reports a missing destination as HTTP 400",async()=>{
  draft.portraitChoice={mode:"keep"};draft.sourcePortrait=`portraits/${oldId}/${token}.jpg`;
  const normal=send.getMockImplementation()!;
  let copied=false;
  send.mockImplementation((url:URL,options:RequestInit)=>{
    if(url.pathname.includes("/object/info/files/")) return Promise.resolve(Response.json({statusCode:"404",code:"NoSuchKey"},{status:400}));
    if(url.pathname.includes("/files/")) {
      if(options.method==="HEAD") return Promise.resolve(copied?new Response(null,{headers:{"Content-Type":"image/jpeg","Content-Length":"4"}}):new Response(null,{status:400}));
      if(options.method==="POST") {copied=true;return Promise.resolve(new Response(null,{status:201}));}
      return Promise.resolve(new Response(new Uint8Array([255,216,255,217]),{headers:{"Content-Type":"image/jpeg"}}));
    }
    return normal(url,options);
  });
  expect(await publishResumeReplacement(id,1,hash,signal())).toEqual(receipt());
  expect(copied).toBe(true);
  expect(JSON.parse(calls("publish_resume_replacement")[0][1].body).p_portrait_path).toMatch(new RegExp(`^portraits/${id}/`));
});

it("reports a clear local setup message when shared embedding budgets are missing",async()=>{
  embed.mockRejectedValue(new ProviderUnavailableError("Configure explicit model request budgets."));
  await expect(publishResumeReplacement(id,1,hash,signal())).rejects.toThrow(/embedding RPM and RPD limits/);
  expect(calls("publish_resume_replacement")).toHaveLength(0);
});
it("reports the embedding quota cooldown without leaking provider details",async()=>{
  embed.mockRejectedValue(new ProviderQuotaError(60));
  await expect(publishResumeReplacement(id,1,hash,signal())).rejects.toThrow(/shared embedding allowance.*cooldown/i);
  expect(calls("publish_resume_replacement")).toHaveLength(0);
});
