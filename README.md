# shared-apps

A workspace of small apps shared with a small group of collaborators. The apps share one design system, one sign-in and one database.

The first app is **What's for dinner**, a family meal planner. See its [brief](docs/apps/whats-for-dinner/brief.md).

## Layout

```
apps/                Deployed apps
  api/               Node API: Fastify 5 + tRPC at /trpc
  whats-for-dinner/  Qwik 2 frontend for What's for dinner; its server code calls the API
packages/            Shared code
  api-core/          Shared tRPC setup
  db/                PostgreSQL connection, the one migration history, test databases
  design-system/     Tokens, icons, logo and base Qwik components
docs/                Briefs, issue plans and design files per app
```

Each collaborator app has its own frontend in `apps/<app>`, and they all share `apps/api` ([ADR 0003](docs/adr/0003-one-frontend-per-app.md)). Business logic will live in `modules/` (one package per domain area), wired together by `apps/api`.

## Getting started

You need [pnpm](https://pnpm.io/installation) 12 and Docker. pnpm downloads the Node version pinned in `package.json` (`devEngines`), so you don't install Node yourself. Docker runs the local PostgreSQL and the database tests.

```sh
pnpm install
docker compose up -d --wait                  # PostgreSQL on 127.0.0.1:5433, SeaweedFS (S3) on :8333
cp apps/api/.env.example apps/api/.env       # points DATABASE_URL at it; fill in the sign-in values
pnpm db:migrate
pnpm dev:wfdinner  # API on http://127.0.0.1:3000 and What's for dinner on http://localhost:5173
pnpm test          # every package in one Vitest run; pnpm test:ui opens the Vitest UI
```

Each app has a root `dev:<short-name>` script that starts the API and that app's frontend ([ADR 0003](docs/adr/0003-one-frontend-per-app.md)). The API needs PostgreSQL, so run `docker compose up -d --wait` first. `pnpm dev` starts every app at once.

| App | Script |
|---|---|
| What's for dinner | `pnpm dev:wfdinner` |

Every page except sign-in needs a signed-in collaborator. To sign in locally, fill in the Google OAuth client, `BETTER_AUTH_SECRET` and your email in `AUTH_ALLOWED_EMAILS` in `apps/api/.env`. Then open the app at `http://localhost:5173`, not `127.0.0.1`: the session cookie is set for `localhost` ([ADR 0005](docs/adr/0005-sign-in-across-the-api-and-frontends.md)).

The home page shows whether the frontend can reach the API. `/design-system/` shows every base component, with a light and dark switch.

Check that the API is up:

```sh
curl http://127.0.0.1:3000/health
# {"status":"ok"}

curl http://127.0.0.1:3000/trpc/health.ping
# {"result":{"data":{"ok":true}}}
```

The API reads `PORT`, `HOST`, `LOG_LEVEL` and `DATABASE_URL` (required) from the environment and refuses to start if any of them is invalid. Dish photos need the `S3_*` object storage settings, also required: see [docs/object-storage.md](docs/object-storage.md). See [`apps/api/.env.example`](apps/api/.env.example). The frontend reads `API_URL` (see [`apps/whats-for-dinner/.env.example`](apps/whats-for-dinner/.env.example)). In dev it defaults to the local API, and the production server refuses to start without it. Only its server code reads it: the browser never calls the API.

See [`packages/db`](packages/db/README.md) for the migration workflow.

Before opening a PR, run:

```sh
pnpm typecheck && pnpm lint && pnpm test
```

## Tests

| Script | Runs | Needs Docker |
|---|---|---|
| `pnpm test` | Every test. CI runs this one. | Yes |
| `pnpm test:unit` | Every test except `*.db.test.ts` | No |

A test file that needs Docker ends in `.db.test.ts`. These tests start their own disposable PostgreSQL, and SeaweedFS for object storage, through Testcontainers ([`packages/db/src/testing.ts`](packages/db/src/testing.ts), [`packages/storage/src/testing.ts`](packages/storage/src/testing.ts)), so they don't touch the compose services. Repositories and migrations are tested against real PostgreSQL, not mocks (playbook ADR 0013). Use `pnpm test:unit` for a quick run without Docker, and `pnpm test` before opening a PR.

## Engineering decisions

This repository follows a private engineering playbook. Its architecture decision records cover the main choices: a pnpm workspace with Node pinned through `devEngines`, TypeScript run natively by Node, a modular-monolith API on Fastify and tRPC, PostgreSQL with Drizzle, Better Auth sessions, and Vitest. Decisions specific to this repository go in `docs/adr/`.

## License

[MIT](LICENSE)
