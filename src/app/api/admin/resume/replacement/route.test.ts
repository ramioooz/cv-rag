import { NextRequest } from "next/server";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { createSession } from "../../../../../lib/admin/session";
import { GET, POST } from "./route";
vi.mock("server-only",()=>({}));

const { read, saveChunks, approveChunks, saveProfile, approveProfile }=vi.hoisted(()=>({read:vi.fn(),saveChunks:vi.fn(),approveChunks:vi.fn(),saveProfile:vi.fn(),approveProfile:vi.fn()}));
vi.mock("../../../../../lib/resume/replacement",()=>({readResumeReplacement:read,saveResumeReplacementChunks:saveChunks,approveResumeReplacementChunks:approveChunks,saveResumeReplacementProfile:saveProfile,approveResumeReplacementProfile:approveProfile,ReplacementError:class extends Error{constructor(readonly status:number,message:string){super(message);}}}));
const id="11111111-1111-4111-8111-111111111111";
function request(method="GET",authorized=true,extra:object={}) {
  const secret="test-session-secret-with-over-32-bytes";vi.stubEnv("ADMIN_SESSION_SECRET",secret);
  return new NextRequest(`https://portfolio.test/api/admin/resume/replacement?ingestionId=${id}`,{method,headers:{origin:"https://portfolio.test",...(authorized&&{cookie:`admin_session=${createSession(secret)}`})},...(method==="POST"&&{body:JSON.stringify({ingestionId:id,...extra})})});
}
beforeEach(()=>{
  vi.stubEnv("NODE_ENV","development");vi.stubEnv("VERCEL",undefined);vi.stubEnv("CHAT_TRUSTED_IP_HEADER",undefined);
  vi.stubEnv("IP_HASH_SALT","test-hashing-secret-at-least-32-bytes");vi.stubEnv("SUPABASE_URL","https://database.test");vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY","sb_secret_test");
  vi.stubGlobal("fetch",vi.fn(async()=>Response.json(true)));read.mockReset();saveChunks.mockReset();approveChunks.mockReset();saveProfile.mockReset();approveProfile.mockReset();
});
afterEach(()=>{vi.unstubAllEnvs();vi.unstubAllGlobals();});
it("requires authentication before exposing or saving a private draft",async()=>{
  expect((await GET(request("GET",false))).status).toBe(401);expect((await POST(request("POST",false))).status).toBe(401);
  expect(read).not.toHaveBeenCalled();expect(saveChunks).not.toHaveBeenCalled();expect(saveProfile).not.toHaveBeenCalled();
});
it("returns a private saved draft with no-store caching",async()=>{
  read.mockResolvedValue({ingestionId:id,revision:2,status:"draft"});const response=await GET(request());
  expect(response.status).toBe(200);expect(response.headers.get("cache-control")).toBe("no-store");expect(read).toHaveBeenCalledWith(id,expect.any(AbortSignal));
});
it("saves candidate chunks as a separate stage before profile fields are sent",async()=>{
  const edit={action:"saveChunks",expectedRevision:2,contents:["Built reporting systems."]};
  saveChunks.mockResolvedValue({ingestionId:id,revision:3});const response=await POST(request("POST",true,edit));
  expect(response.status).toBe(200);expect(saveChunks).toHaveBeenCalledWith(id,expect.objectContaining({expectedRevision:2,contents:edit.contents}),expect.any(AbortSignal));expect(saveProfile).not.toHaveBeenCalled();
});
it("dispatches explicit chunk and profile approval actions",async()=>{
  approveChunks.mockResolvedValue({workflowStage:"chunks_approved"});approveProfile.mockResolvedValue({workflowStage:"profile_approved"});
  expect(await (await POST(request("POST",true,{action:"approveChunks",expectedRevision:2}))).json()).toMatchObject({workflowStage:"chunks_approved"});
  expect(await (await POST(request("POST",true,{action:"approveProfile",expectedRevision:4}))).json()).toMatchObject({workflowStage:"profile_approved"});
  expect(approveChunks).toHaveBeenCalledWith(id,2,expect.any(AbortSignal));expect(approveProfile).toHaveBeenCalledWith(id,4,expect.any(AbortSignal));
});
