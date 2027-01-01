// Keep drafts for this browser tab only, separated by account and problem.
const key = (userId, problemId) => `judgebox:draft:${userId}:${problemId}`;
export function readDraft(userId, problemId, fallback) {
  if (!userId || !problemId) return fallback;
  try { return sessionStorage.getItem(key(userId, problemId)) ?? fallback; }
  catch { return fallback; }
}
export function writeDraft(userId, problemId, code) {
  if (!userId || !problemId) return false;
  try { sessionStorage.setItem(key(userId, problemId), code); return true; }
  catch { return false; }
}
