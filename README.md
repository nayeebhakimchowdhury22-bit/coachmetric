# CoachMetric

Private production build for the CoachMetric UK adult coaching pilot. Invite-only. Not released.

- `docs/architecture.md`: stack decision and pilot scope
- `docs/p00-gap-analysis.md`: read-only review of the original demo export
- `docs/schema.md`: database model, ER diagram and access rules
- `docs/release/`: dated evidence for each stage

## Local checks

Needs Node 22 and a disposable PostgreSQL 16.

```sh
npm ci
npm test            # unit tests
npm run typecheck
npm run db:test     # rebuilds a throwaway database and runs the policy suite
npm run check:secrets
```

`db:test` connects with `PGHOST`, `PGPORT` and `PGUSER` (defaults: `/tmp/pg`, `54329`, `postgres`). Point it only at a throwaway server.

## Rules

Synthetic data only. No real client data, live keys, deployments, emails or payments without the founder's written approval. Copy `.env.example` to `.env.local` and fill it with local values; never commit it.
