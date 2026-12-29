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

The services are `postgres`, `migrate`, `judge`, `backend` and `frontend`. The migration container is expected to exit successfully. The frontend is available on `FRONTEND_PORT` (8080 by default). Check `/api/health` and `/api/health/judge` through the frontend. A 503 from the latter indicates that the judge is not ready.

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

This is a proposed procedure. No cloud deployment was performed for this report. Provision a Linux host with Compose v2, persistent storage and a reachable frontend port. Transfer the selected revision and supply the environment settings described above. Run the Compose commands, check health and follow the demo guide. Arrange persistent backups and monitor service health, logs, disk use and database availability.

For rollback, stop writes, identify the previous known-good revision and check its migration compatibility before rebuilding. Back up the database first. Restore a compatible backup to a fresh database if required, then verify health and the sample workflow before resuming traffic. Review deployment-specific controls with the responsible operations team before exposing a service publicly.

## Troubleshooting

If startup stalls, inspect `docker compose ps` and the logs of the first unhealthy or failed dependency. Check migration completion, available disk space, database connectivity and the configured socket path. If the browser cannot reach the API, check the published port and configured browser origin. Runtime Compose and cloud recovery were not exercised in this environment.
