# Mode

Mode is a lightweight, self-hosted chat for UBA, in the spirit of Microsoft Teams chat. It is embedded in the bank's existing web application (the host): the host signs people in, and Mode handles conversations, documents and their governance.

## What it does

- **Chats:** one-to-one chats and group chats (up to 250 people). Name or rename a group, add and remove people, leave; changes appear in the chat as "Ada added Bola" lines. Adding someone to a one-to-one chat starts a new group.
- **Messages:** rich text (bold, italic, strikethrough, inline code, code blocks, lists, quotes, links) with Markdown shortcuts and a toolbar, @mentions, emoji reactions, replies in threads, edit with history, delete with undo, pin, forward, copy link, unread markers, typing indicators, presence.
- **Documents:** drag and drop, paste or attach up to 10 files per message (PDF, Office, images, text, CSV; 100 MB each by default). Every file is virus-scanned (ClamAV) before anyone can open it; PDFs and images get previews and searchable text.
- **Search** across messages, files (including the text inside documents) and people.
- **Notifications:** in-app banners, browser push and email digests, with per-chat mute.
- **Administration** (host admin role): tamper-evident audit log with CSV export and integrity check, legal holds, signed compliance exports, data-loss rules (warn or block), incoming webhooks into group chats.
- **Security:** rate limits, hardening headers, and the threat model and review in [docs/SECURITY.md](docs/SECURITY.md).

Channels and the activity feed exist in the server but are switched off in the client (`client/src/app/features.ts`); this release is chats only.

## How it fits together

```mermaid
flowchart LR
  Host[Host web app] -->|mountMode + JWT| Client[Mode client - React]
  Client -->|REST + SignalR| API[Mode API - .NET 10]
  API --> PG[(PostgreSQL 16)]
  API --> AV[ClamAV]
  API <--> FP[File processor - Python]
  API -->|read-only| HostDB[(Host SQL Server: people)]
```

| Part | Where | Stack |
| --- | --- | --- |
| API and realtime | [src/Mode.Api](src/Mode.Api) | ASP.NET Core minimal APIs, SignalR, EF Core 10 (Npgsql) |
| Domain and data | [src/Mode.Domain](src/Mode.Domain), [src/Mode.Infrastructure](src/Mode.Infrastructure) | Entities, migrations, host directory reader |
| Web client | [client](client) | React 18, TypeScript, Vite, zustand, Lexical editor |
| File previews | [services/file-processor](services/file-processor) | FastAPI, pdfium, Pillow |
| Tests | [tests/Mode.Api.Tests](tests/Mode.Api.Tests), `client/src/**/*.test.tsx`, [client/e2e](client/e2e) | xUnit + Testcontainers, Vitest, Playwright |
| Tools | [tools](tools) | Mock token issuer, load test |

## Run it locally

Prerequisites: .NET 10 SDK, Docker Desktop, Node 22, Python 3.11, and SQL Server (default instance `.`) for the mock host users table.

```powershell
./scripts/dev-setup.ps1                     # .env with random secrets, mock users database, user secrets
docker compose up -d postgres clamav file-processor mock-issuer
dotnet tool restore
dotnet tool run dotnet-ef database update --project src/Mode.Infrastructure
dotnet run --project src/Mode.Api --urls http://localhost:5080
cd client; npm ci; npm run dev                # http://localhost:5173
```

Open http://localhost:5173, pick a seeded person (tick **Mode admin** for the admin pages) and sign in. More detail, including push and email setup: [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md#8-local-development).

## Tests

```powershell
dotnet test Mode.sln                         # API: needs Docker (Testcontainers starts PostgreSQL)
cd client
npx tsc --noEmit
npx vitest run                                # add --maxWorkers=1 on machines with little free memory
npx playwright test                           # end to end; needs the Docker services and SQL Server running
```

Load test (connections, group chats, messages and document uploads): see [docs/MONITORING.md](docs/MONITORING.md#load-test).

## Documentation

| Document | What's in it |
| --- | --- |
| [ARCHITECTURE.md](docs/ARCHITECTURE.md) | Components, data model, REST and SignalR contracts, permissions |
| [DECISIONS.md](docs/DECISIONS.md) | Why things are the way they are (D1 to D49) |
| [AUTH.md](docs/AUTH.md) | Token contract, validation, roles |
| [HOST-INTEGRATION.md](docs/HOST-INTEGRATION.md) | What the host application must do, with sample code |
| [SECURITY.md](docs/SECURITY.md) | Threat model, review findings, accepted risks, go/no-go checklist |
| [DEPLOYMENT.md](docs/DEPLOYMENT.md) | One Linux server with Docker Compose and Caddy; upgrades and rollback |
| [RUNBOOK-backup-restore.md](docs/RUNBOOK-backup-restore.md) | Backups, restore and drills |
| [MONITORING.md](docs/MONITORING.md) | Health checks, alerts, load test results |
| [DEPENDENCIES.md](docs/DEPENDENCIES.md) | Every package and image with its licence |

## Contributing

Work on `dev`, open a pull request to `main`. Every change comes with tests; new packages and data model changes are agreed first and recorded in DEPENDENCIES.md and DECISIONS.md.
