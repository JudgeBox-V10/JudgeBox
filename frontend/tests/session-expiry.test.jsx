import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { expect, it, vi } from "vitest";
import { AuthProvider } from "../src/context/AuthContext.jsx";
import { AppRoutes } from "../src/App.jsx";

it("returns a user to sign-in when a protected API reports an expired session", async () => {
  vi.stubGlobal("fetch", vi.fn(async url => ({
    status: url === "/api/auth/me" ? 200 : 401,
    ok: url === "/api/auth/me",
    json: async () => url === "/api/auth/me"
      ? {user:{id:"u1",role:"student",name:"Student"}}
      : {error:{message:"Expired"}},
  })));
  render(<AuthProvider><MemoryRouter initialEntries={["/history"]}><AppRoutes /></MemoryRouter></AuthProvider>);
  expect(await screen.findByRole("heading",{name:"Welcome back."})).toBeTruthy();
  expect(screen.getByRole("alert").textContent).toContain("Your session expired");
});
