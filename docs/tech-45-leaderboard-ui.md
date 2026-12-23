# Student leaderboard interface

Students can open Leaderboard from the navigation or visit /leaderboard. The page requests the TECH-44 leaderboard and personal ranking endpoints on entry, page changes and refresh. The personal ranking remains visible on every page. Entries marked `isCurrent` receive a visible You label.

The table uses semantic headers and a keyboard-accessible scrolling region on narrow screens. Loading, empty and error states include retry or refresh where appropriate. Only the public name and ranking metrics are rendered.

Requires TECH-44 including its authenticated `isCurrent` field.
