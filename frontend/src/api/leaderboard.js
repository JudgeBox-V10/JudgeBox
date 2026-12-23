import { request } from "./client.js";

export const leaderboardApi = {
  list: (page, { signal } = {}) => request(`/api/leaderboard?page=${page}&pageSize=20`, { signal }),
  me: ({ signal } = {}) => request("/api/leaderboard/me", { signal }),
};
