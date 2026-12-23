# Student leaderboard

Authenticated students can call `GET /api/leaderboard?page=1&pageSize=20` and `GET /api/leaderboard/me`. Pagination defaults to page 1 and 20 entries, with a maximum page size of 100 and maximum page of 1,000,000. Invalid values return HTTP 400.

The list returns `entries` and `pagination` with page, pageSize, total and totalPages. The current student endpoint returns `entry`. Entries contain name, rank, solved, accepted, attempts and acceptanceRate. The rate is a fraction from 0 to 1. Students without eligible attempts have a null rank and zero statistics in their own response and do not appear in the list.

Only completed AC, WA, CE, TLE and RE submissions count. Pending, failed and IE submissions are excluded. Solved counts distinct problems with an AC. Dense ranking orders by solved descending, acceptance rate descending and attempts ascending. Equal values share a rank. User ID provides stable ordering within ties for pagination and is never returned. Each request reads current persisted data.

List entries also include `isCurrent`, a boolean computed from the authenticated session for accessible highlighting. No user identifier is returned.
