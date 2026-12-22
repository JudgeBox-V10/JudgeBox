import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it, vi } from "vitest";
import { AuthProvider } from "../src/context/AuthContext.jsx";
import { AppRoutes } from "../src/App.jsx";

function mount(url) {
  vi.stubGlobal("fetch", vi.fn().mockResolvedValue({ ok: false, status: 401, json: async () => ({ error: { message: "Please sign in." } }) }));
  return render(<AuthProvider><MemoryRouter initialEntries={[url]}><AppRoutes /></MemoryRouter></AuthProvider>);
}

describe("application routes", () => {
  it("shows the sign-in page for guests", async () => { mount("/login"); expect(await screen.findByRole("heading", { name: /welcome back/i })).toBeTruthy(); });
  it("protects the workspace and redirects guests to sign in", async () => { mount("/"); expect(await screen.findByRole("heading", { name: /welcome back/i })).toBeTruthy(); });
  it("offers account creation", async () => { mount("/register"); expect(await screen.findByRole("heading", { name: /start with a solution/i })).toBeTruthy(); });
});
