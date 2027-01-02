# Deployment and recovery

## Compose operations

Use Docker Compose v2 from the repository root. Follow [the deployment guide](deployment-docker-compose.md) and [configuration reference](release-configuration.md) first.

```sh
docker compose config --quiet
docker compose build
docker compose up -d
docker compose ps
docker compose logs -f
```

The services are `postgres`, `migrate`, `judge`, `backend` and `frontend`. The migration container is expected to exit successfully. The frontend is available on `FRONTEND_PORT` (8080 by default), bound to loopback. Check `/api/health` and `/api/health/judge` through the frontend. A 503 from the latter indicates that the judge is not ready. Follow-up PR #139 adds a combined database/daemon readiness endpoint and a persistence-after-restart check.

```sh
docker compose logs --tail=100 postgres migrate judge backend frontend
docker compose restart backend
docker compose down
```

`down` retains named volumes. Avoid `down -v` when data must be preserved. After a source update, use `docker compose up -d --build` and check service health again.

## Database backup and recovery

Create a PostgreSQL custom-format backup from the running service:

```sh
docker compose exec -T postgres sh -c 'pg_dump -Fc -U "$POSTGRES_USER" "$POSTGRES_DB"' > judgebox.dump
```

Keep the backup outside the repository. To test recovery, restore into a new, empty database on a separate instance or under a new name:

```sh
docker compose exec -T postgres sh -c 'createdb -U "$POSTGRES_USER" judgebox_restore'
docker compose exec -T postgres sh -c 'pg_restore -U "$POSTGRES_USER" -d judgebox_restore' < judgebox.dump
```

Confirm the restored data before changing any application connection. For recovery, stop application writes, restore the intended backup to a fresh database, point the backend at it and verify migrations and application health before reopening access. Retain the previous database until recovery is confirmed.

## Provider-neutral cloud deployment

This is a proposed procedure. No cloud deployment was performed for this report. The team must first confirm an approved provider/account, host size, cost, access and instructor approval. Until the [security model](security-model.md) and TECH-54/55 checks are independently signed off, use only a trusted private VM.

After sign-off, provision an Ubuntu Linux host with Compose v2 and persistent storage; restrict SSH to authorized operators and expose only the HTTPS reverse proxy. Keep the application entry point bound to loopback behind the host proxy, configure the HTTPS browser origin, disable demo access, use unique secrets and never publish PostgreSQL, the backend or the judge socket. Configure TLS certificates and host firewall rules according to the approved provider. Deploy the selected revision, verify health and guest-independent registered workflows, record the actual URL and restart/recovery evidence, and monitor disk use, logs and backup restoration. Do not treat a provider-neutral plan as proof of deployment.

For rollback, stop writes, identify the previous known-good revision and check its migration compatibility before rebuilding. Back up the database first. Restore a compatible backup to a fresh database if required, then verify health and the sample workflow before resuming traffic. Review deployment-specific controls with the responsible operations team before exposing a service publicly.

## Troubleshooting

If startup stalls, inspect `docker compose ps` and the logs of the first unhealthy or failed dependency. Check migration completion, available disk space, database connectivity and the configured socket path. If the browser cannot reach the API, check the published port and configured browser origin. Current full-stack Compose startup and five real submissions passed in GitHub Actions; a cloud deployment, actual restore drill and independent security test remain unverified. If migration authentication fails with 28P01, check that the URI and PostgreSQL settings agree and remember that existing volumes retain their original role password. Recover or rotate credentials as an authenticated administrator rather than deleting the volume.
