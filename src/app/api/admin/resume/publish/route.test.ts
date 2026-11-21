import { NextRequest } from "next/server";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { createSession } from "../../../../../lib/admin/session";
import { ReplacementError } from "../../../../../lib/resume/replacement";
import { POST } from "./route";
vi.mock("server-only",()=>({}));

const { publish } = vi.hoisted(()=>({publish:vi.fn()}));
vi.mock("../../../../../lib/resume/replacement",()=>({
  publishResumeReplacement:publish,
  ReplacementError:class extends Error { constructor(readonly status:number,message:string){super(message);} },
}));
const id="11111111-1111-4111-8111-111111111111",hash="a".repeat(64);
const send=vi.fn();
const body={ingestionId:id,revision:1,reviewHash:hash};
function request(value:unknown=body,authorized=true,origin="https://portfolio.test") {
  const secret="test-session-secret-with-over-32-bytes";vi.stubEnv("ADMIN_SESSION_SECRET",secret);
  return new NextRequest("https://portfolio.test/api/admin/resume/publish",{method:"POST",headers:{origin,...(authorized&&{cookie:`admin_session=${createSession(secret)}`})},body:JSON.stringify(value)});
}
beforeEach(()=>{
  vi.stubEnv("NODE_ENV","development");vi.stubEnv("VERCEL",undefined);vi.stubEnv("CHAT_TRUSTED_IP_HEADER",undefined);
  vi.stubEnv("IP_HASH_SALT","test-hashing-secret-at-least-32-bytes");vi.stubEnv("SUPABASE_URL","https://database.test");vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY","sb_secret_fake");
  vi.stubGlobal("fetch",send.mockReset().mockResolvedValue(Response.json(true)));publish.mockReset();
});
afterEach(()=>{vi.unstubAllEnvs();vi.unstubAllGlobals();});

it("requires a session and same origin before complete publication",async()=>{
  expect((await POST(request(body,false))).status).toBe(401);
  expect((await POST(request(body,true,"https://other.test"))).status).toBe(403);
  expect(publish).not.toHaveBeenCalled();expect(send).not.toHaveBeenCalled();
});
it.each([{ingestionId:id,contents:["old CV-only payload"]},{...body,revision:0},{...body,reviewHash:"bad"},{...body,ingestionId:"bad"}])("rejects incomplete or invalid replacement identity before provider work",async value=>{
  expect((await POST(request(value))).status).toBe(400);expect(publish).not.toHaveBeenCalled();expect(send).not.toHaveBeenCalled();
});
it("publishes only the exact saved review through the complete service",async()=>{
  const result={...body,chunkCount:12,profileStatus:"published",downloadApproved:true,isCurrent:true};publish.mockResolvedValue(result);
  const response=await POST(request());expect(response.status).toBe(200);expect(await response.json()).toEqual(result);
  expect(publish).toHaveBeenCalledWith(id,1,hash,expect.any(AbortSignal));expect(send).toHaveBeenCalledTimes(1);
});
it("returns in-progress status without dispatching another publication",async()=>{
  publish.mockResolvedValue({status:"publishing"});const response=await POST(request());
  expect(response.status).toBe(202);expect(await response.json()).toEqual({status:"publishing"});
});
it("preserves known conflicts and withholds unexpected implementation details",async()=>{
  publish.mockRejectedValueOnce(new ReplacementError(409,"Reload the review.")).mockRejectedValueOnce(new Error("private credentials"));
  expect((await POST(request())).status).toBe(409);
  const response=await POST(request());expect(response.status).toBe(503);expect(await response.text()).not.toContain("private credentials");
});
