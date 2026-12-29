import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import LeaderboardPage from "../src/pages/LeaderboardPage.jsx";
import { leaderboardApi } from "../src/api/leaderboard.js";

vi.mock("../src/api/leaderboard.js", () => ({ leaderboardApi: { list: vi.fn(), me: vi.fn() } }));
const entry = { name: "Ada", rank: 1, solved: 2, attempts: 4, accepted: 3, acceptanceRate: .75, isCurrent: true, email: "private@example.com" };
beforeEach(() => {
  leaderboardApi.list.mockReset();
  leaderboardApi.me.mockReset();
  leaderboardApi.list.mockResolvedValue({ entries: [entry], pagination: { totalPages: 2 } });
  leaderboardApi.me.mockResolvedValue({ entry });
});
describe("leaderboard", () => {
  it("loads rankings, highlights the current student and paginates", async () => {
    render(<LeaderboardPage/>);
    expect(screen.getByRole("status")).toBeTruthy();
    expect(await screen.findByText("You")).toBeTruthy();
    expect(screen.getByText("75.0%")).toBeTruthy();
    expect(screen.queryByText("private@example.com")).toBeNull();
    leaderboardApi.list.mockResolvedValueOnce({ entries: [{ ...entry, name: "Bob", isCurrent: false }], pagination: { totalPages: 2 } });
    fireEvent.click(screen.getByRole("button", { name: "Next" }));
    expect(await screen.findByText("Bob")).toBeTruthy();
    expect(screen.getByText(/Rank #1/)).toBeTruthy();
    expect(screen.queryByText("You")).toBeNull();
    expect(leaderboardApi.list).toHaveBeenLastCalledWith(2, expect.any(Object));
    fireEvent.click(screen.getByRole("button", { name: "Refresh" }));
    await waitFor(() => expect(leaderboardApi.list).toHaveBeenCalledTimes(3));
  });
  it("shows empty and error states with retry", async () => {
    leaderboardApi.list.mockResolvedValueOnce({ entries: [], pagination: { totalPages: 0 } });
    render(<LeaderboardPage/>);
    expect(await screen.findByText("No rankings yet")).toBeTruthy();
    leaderboardApi.list.mockRejectedValueOnce(new Error("Unavailable"));
    fireEvent.click(screen.getByRole("button", { name: "Refresh" }));
    expect(await screen.findByRole("alert")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByText("You")).toBeTruthy();
  });
});
