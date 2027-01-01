import { request } from "./client.js";

const collection = problemId => `/api/problems/${encodeURIComponent(problemId)}/testcases`;
const item = id => `/api/testcases/${encodeURIComponent(id)}`;
export const testCasesApi = {
  list: (problemId, { signal } = {}) => request(collection(problemId), { signal }),
  create: (problemId, data) => request(collection(problemId), { method: "POST", json: data }),
  update: (id, data) => request(item(id), { method: "PATCH", json: data }),
  remove: id => request(item(id), { method: "DELETE" }),
};
