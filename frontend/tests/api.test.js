import { describe, expect, it, vi } from "vitest";
import { ApiError, request } from "../src/api/client.js";

describe("backend API client", () => {
  it("sends JSON with cookie credentials", async () => {
    const fetchMock = vi.fn().mockResolvedValue({ ok: true, status: 200, json: async () => ({ user: { id: "1" } }) });
    vi.stubGlobal("fetch", fetchMock);
    await request("/api/auth/login", { method: "POST", json: { email: "a@b.test" } });
    expect(fetchMock).toHaveBeenCalledWith("/api/auth/login", expect.objectContaining({ credentials: "include", body: '{"email":"a@b.test"}', headers: expect.objectContaining({ "Content-Type": "application/json" }) }));
  });
  it("keeps safe client validation errors and hides server details", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValueOnce({ ok: false, status: 400, json: async () => ({ error: { code: "INVALID", message: "Bad input" } }) }).mockResolvedValueOnce({ ok: false, status: 500, json: async () => ({ error: { message: "secret stack" } }) }));
    await expect(request("/api/test")).rejects.toMatchObject({ message: "Bad input", code: "INVALID" });
    await expect(request("/api/test")).rejects.toMatchObject({ message: "JudgeBox is temporarily unavailable. Please try again." });
  });
  it("maps network errors and passes cancellation through", async () => {
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new TypeError("offline")));
    await expect(request("/api/test")).rejects.toBeInstanceOf(ApiError);
    const error = new DOMException("cancelled", "AbortError");
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(error));
    await expect(request("/api/test")).rejects.toBe(error);
  });
});

it("preserves response-body cancellation and the safe flat error format", async () => {
  const aborted=new DOMException("cancelled","AbortError");
  vi.stubGlobal("fetch",vi.fn().mockResolvedValueOnce({status:200,ok:true,json:async()=>{throw aborted;}})
    .mockResolvedValueOnce({status:413,ok:false,json:async()=>({message:"Request body is too large"})}));
  await expect(request("/api/test")).rejects.toBe(aborted);
  await expect(request("/api/test")).rejects.toMatchObject({status:413,message:"Request body is too large"});
});
