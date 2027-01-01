# Instructor analytics API

The current endpoint contract, filter behavior, response schemas and metric definitions are documented in [TECH-42 Instructor Analytics API](tech-42-instructor-analytics.md).

All six endpoints are registered under `/api/analytics` and require an authenticated instructor session. Submission aggregates are scoped to problems created by that instructor. Filters are validated before querying PostgreSQL; aggregation uses parameterized SQL and persisted submission/evaluation data only.

The analytics database suite includes fixtures for empty and mixed-result datasets, filtering, per-test measurements, instructor ownership isolation and a 3,000-submission aggregation check. Run the suite with `npm run test:db` and a dedicated `TEST_DATABASE_URL`.
