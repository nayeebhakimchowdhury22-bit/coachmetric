# Working in this repo

## Code map: use Graphify first
This repo is mapped with [Graphify](https://github.com/safishamsi/graphify) (PyPI package `graphifyy`). Use it
before reading files to find where things are defined, who calls them and what a change affects.

```sh
pip install "graphifyy[sql]"      # once per machine (the [sql] extra maps the migrations too)
graphify update .                 # build or refresh graphify-out/ from the code (no LLM, a few seconds)
graphify hook install             # optional: rebuild after every commit
```

Useful lookups (they read graphify-out/graph.json only):
- `graphify def NAME`, `graphify callers NAME`, `graphify callees NAME`
- `graphify affected NAME`: what a change to NAME can break (check these before editing access rules or RPCs)
- `graphify importers FILE`, `graphify outline FILE`, `graphify tests NAME`
- `graphify query "how does a check-in reach the review page?"`
- `graphify god-nodes`: the most connected hubs (userClient, loadCoach, client_profiles, ...)

`graphify-out/` is ignored by git; rebuild it rather than committing it. GRAPH_REPORT.md there summarises
the communities and hubs.

## Other rules
See README.md: synthetic data only, `npm test`, `npm run db:test` and the browser suites in
supabase/tests/e2e before any pull request; new migrations ship as a paste file the founder runs.
