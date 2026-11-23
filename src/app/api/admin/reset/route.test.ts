import { NextRequest } from "next/server";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { createSession } from "../../../../lib/admin/session";
import { POST } from "./route";

function request(body: unknown, authorized = true) {
  const secret = "test-session-secret-with-over-32-bytes";
  vi.stubEnv("ADMIN_SESSION_SECRET", secret);
  return new NextRequest("https://portfolio.test/api/admin/reset", {
    method: "POST",
    headers: {
      origin: "https://portfolio.test",
      "content-type": "application/json",
      ...(authorized && { cookie: `admin_session=${createSession(secret)}` }),
    },
    body: JSON.stringify(body),
  });
}

beforeEach(() => {
  vi.stubEnv("NODE_ENV", "development");
  vi.stubEnv("VERCEL", undefined);
  vi.stubEnv("SUPABASE_URL", "https://database.example");
  vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "sb_secret_test");
});

afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); vi.resetAllMocks(); });

it("requires admin authentication and rejects a non-Confirm phrase", async () => {
  const fetchMock = vi.fn();
  vi.stubGlobal("fetch", fetchMock);

  expect((await POST(request({ confirmation: "Confirm" }, false))).status).toBe(401);
  expect((await POST(request({ confirmation: "reset portfolio" }))).status).toBe(400);
  expect(fetchMock).not.toHaveBeenCalled();
});

it("accepts Confirm without regard to letter case", async () => {
  vi.stubGlobal("fetch", async (input: string | URL | Request) => {
    const url = new URL(String(input));
    if (url.pathname.endsWith("/object/list/resumes") || url.pathname.endsWith("/object/list/files")) return Response.json([]);
    if (url.pathname.endsWith("/rpc/reset_portfolio_data")) return Response.json({ deletedResumeChunks: 0 });
    return Response.json({ message: "Unexpected request" }, { status: 500 });
  });

  const response = await POST(request({ confirmation: "cOnFiRm" }));

  expect(response.status).toBe(200);
  await expect(response.json()).resolves.toMatchObject({ deletedResumeChunks: 0 });
});

it("removes stored CVs and portraits before clearing résumé and profile records", async () => {
  const calls: string[] = [];
  const deletions: { bucket: string; paths: string[] }[] = [];
  vi.stubGlobal("fetch", async (input: string | URL | Request, init?: RequestInit) => {
    const url = new URL(String(input));
    const method = init?.method ?? "GET";
    const prefix = method === "POST" && url.pathname.includes("/object/list/")
      ? JSON.parse(String(init?.body)).prefix : undefined;
    calls.push(`${method} ${url.pathname}${prefix === undefined ? "" : ` prefix=${prefix}`}`);
    if (url.pathname.endsWith("/object/list/resumes") && prefix === "") return Response.json([{ name: "imports", id: null }]);
    if (url.pathname.endsWith("/object/list/resumes") && prefix === "imports/") return Response.json([{ name: "resume.pdf", id: "resume-object" }]);
    if (url.pathname.endsWith("/object/list/files") && prefix === "") return Response.json([{ name: "portraits", id: null }]);
    if (url.pathname.endsWith("/object/list/files") && prefix === "portraits/") return Response.json([{ name: "ingestion-id", id: null }]);
    if (url.pathname.endsWith("/object/list/files") && prefix === "portraits/ingestion-id/") {
      return Response.json([{ name: "portrait.jpg", id: "portrait-object" }]);
    }
    if (url.pathname.endsWith("/object/resumes") || url.pathname.endsWith("/object/files")) {
      deletions.push({ bucket: url.pathname.endsWith("/object/resumes") ? "resumes" : "files", paths: JSON.parse(String(init?.body)).prefixes });
      return Response.json({});
    }
    if (url.pathname.endsWith("/rpc/reset_portfolio_data")) {
      return Response.json({ deletedResumeChunks: 3, deletedIngestionAttempts: 2 });
    }
    return Response.json({ message: "Unexpected request" }, { status: 500 });
  });

  const response = await POST(request({ confirmation: "Confirm" }));

  expect(response.status).toBe(200);
  expect(calls).toEqual([
    "POST /storage/v1/object/list/resumes prefix=",
    "POST /storage/v1/object/list/resumes prefix=imports/",
    "POST /storage/v1/object/list/files prefix=",
    "POST /storage/v1/object/list/files prefix=portraits/",
    "POST /storage/v1/object/list/files prefix=portraits/ingestion-id/",
    "POST /rest/v1/rpc/reset_portfolio_data",
    "DELETE /storage/v1/object/resumes",
    "DELETE /storage/v1/object/files",
  ]);
  expect(deletions).toEqual([
    { bucket: "resumes", paths: ["imports/resume.pdf"] },
    { bucket: "files", paths: ["portraits/ingestion-id/portrait.jpg"] },
  ]);
  await expect(response.json()).resolves.toMatchObject({ deletedResumeChunks: 3, deletedIngestionAttempts: 2 });
});

it("paginates storage listings and removes objects in bounded batches", async () => {
  const offsets: number[] = [];
  const batchSizes: number[] = [];
  vi.stubGlobal("fetch", async (input: string | URL | Request, init?: RequestInit) => {
    const url = new URL(String(input));
    if (url.pathname.endsWith("/object/list/files")) return Response.json([]);
    if (url.pathname.endsWith("/object/list/resumes")) {
      const { offset } = JSON.parse(String(init?.body));
      offsets.push(offset);
      const firstIndex = offset;
      return Response.json(Array.from({ length: offset === 0 ? 100 : 1 }, (_, index) => ({
        name: `resume-${firstIndex + index}.pdf`, id: `object-${firstIndex + index}`,
      })));
    }
    if (url.pathname.endsWith("/object/resumes")) {
      batchSizes.push(JSON.parse(String(init?.body)).prefixes.length);
      return Response.json({});
    }
    if (url.pathname.endsWith("/rpc/reset_portfolio_data")) return Response.json({ deletedIngestionAttempts: 101 });
    return Response.json({ message: "Unexpected request" }, { status: 500 });
  });

  const response = await POST(request({ confirmation: "Confirm" }));

  expect(response.status).toBe(200);
  expect(offsets).toEqual([0, 100]);
  expect(batchSizes).toEqual([100, 1]);
  await expect(response.json()).resolves.toMatchObject({ deletedStorageObjects: 101 });
});

it("clears database records first when storage cleanup fails, so the live profile cannot point at missing files", async () => {
  const calls: string[] = [];
  vi.stubGlobal("fetch", async (input: string | URL | Request) => {
    const url = new URL(String(input));
    calls.push(url.pathname);
    if (url.pathname.endsWith("/object/list/resumes")) return Response.json([{ name: "resume.pdf", id: "resume" }]);
    if (url.pathname.endsWith("/object/list/files")) return Response.json([]);
    if (url.pathname.endsWith("/object/resumes")) return Response.json({ message: "Storage unavailable" }, { status: 503 });
    return Response.json({});
  });

  const response = await POST(request({ confirmation: "Confirm" }));

  expect(response.status).toBe(503);
  expect(calls).toContain("/rest/v1/rpc/reset_portfolio_data");
  await expect(response.json()).resolves.toMatchObject({
    error: expect.stringContaining("Database records were cleared, but some stored files may remain"),
    retryable: true,
  });
});

it("returns an actionable error when the database reset fails after file cleanup", async () => {
  vi.stubGlobal("fetch", async (input: string | URL | Request, init?: RequestInit) => {
    const url = new URL(String(input));
    if (url.pathname.endsWith("/object/list/resumes") || url.pathname.endsWith("/object/list/files")) return Response.json([]);
    if (url.pathname.endsWith("/rpc/reset_portfolio_data")) {
      return Response.json({ message: "Database is unavailable" }, { status: 503 });
    }
    return Response.json({}, { status: init?.method === "DELETE" ? 200 : 500 });
  });

  const response = await POST(request({ confirmation: "Confirm" }));

  expect(response.status).toBe(503);
  const body = await response.json();
  expect(body).toMatchObject({
    error: expect.stringContaining("Database is unavailable"),
    retryable: true,
  });
  expect(body).toMatchObject({
    error: expect.stringContaining("Stored file cleanup was not started"),
  });
});
