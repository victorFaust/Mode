# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

Mode is a self-hosted, Teams-style chat module for UBA (up to 1,000 users). It is mounted inside a host web application that owns sign-in and the user accounts. Mode validates the host's JWT and reads people from the host's SQL Server users table. It never creates or copies user accounts. Start with [README.md](README.md) and [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md). The reasons behind most non-obvious choices are in [docs/DECISIONS.md](docs/DECISIONS.md) (D1–D49).

## Commands

The dev machine is Windows/PowerShell; CI ([Jenkinsfile](Jenkinsfile)) runs the same steps on Linux.

```powershell
# One-time local setup (.env with random secrets, ModeHostMock SQL Server database, user secrets)
./scripts/dev-setup.ps1
docker compose up -d postgres clamav file-processor mock-issuer
dotnet tool restore
dotnet tool run dotnet-ef database update --project src/Mode.Infrastructure

# Run
dotnet run --project src/Mode.Api --urls http://localhost:5080   # Swagger at /swagger, /health/ready
cd client; npm ci; npm run dev                                    # http://localhost:5173 dev shell (pick a seeded user)

# API tests (xUnit + Testcontainers: Docker must be running; one PostgreSQL container per run)
dotnet test Mode.sln
dotnet test tests/Mode.Api.Tests --filter "FullyQualifiedName~ConversationApiTests"
dotnet test tests/Mode.Api.Tests --filter "FullyQualifiedName~ConversationApiTests.SomeTestName"

# Client (from client/)
npx tsc --noEmit
npx vitest run                                  # add --maxWorkers=1 on low-memory machines
npx vitest run src/views/components.test.tsx -t "part of a test name"
npm run build                                   # tsc + vite build to dist/
npm run build -- --mode lib                     # embeddable module: dist-lib/mode.js + mode.css
npx playwright test                             # e2e; needs the Docker services + SQL Server; starts/reuses API and dev server
npx playwright test e2e/group-chat.spec.ts

# File processor (from services/file-processor/)
pip install -r requirements-dev.txt; pytest -q
pytest tests/test_processing.py -k some_name

# After changing any API endpoint or DTO: regenerate and commit client/openapi.json + client/src/api/schema.d.ts (D41)
./scripts/export-openapi.ps1

# New EF migration (the design-time factory reads the API's user secrets)
dotnet tool run dotnet-ef migrations add <Name> --project src/Mode.Infrastructure --output-dir Data/Migrations
```

`Directory.Build.props` sets `TreatWarningsAsErrors`, so a compiler warning fails the build. Package versions are central in `Directory.Packages.props`.

## Architecture

**Projects.** `Mode.Domain` (entities, enums, `IUserDirectory`, `IFileStore`; no infrastructure dependencies) ← `Mode.Infrastructure` (`ModeDbContext`, EF configurations and migrations, `SqlServerUserDirectory`, `LocalFileStore`) ← `Mode.Api` (everything else). The API is one ASP.NET Core process with minimal APIs under `/api/v1`, the SignalR hub `/hubs/mode`, an in-process PostgreSQL-backed job queue, and background services. The only separate service is the Python `file-processor` (previews and text extraction). It has no credentials: the API's job worker calls it with signed `/internal/files` links (D27). Do not move the chat hot path out of the .NET process.

**Authorization.** Every endpoint and hub method goes through `AccessPolicy` ([src/Mode.Api/Authorization/AccessPolicy.cs](src/Mode.Api/Authorization/AccessPolicy.cs)). The caller is `CurrentUser`, built from the validated token; never take a user id or role from the request. If the caller may not read a resource, return 404 (`Problems.NotFound()`), not 403, so ids can't be probed (D15). Shared error and input helpers are in `Endpoints/EndpointHelpers.cs` (`Problems`, `Input`, and `DlpGateAsync` for the data-loss check on message text).

**Rooms and sequences.** A message belongs to exactly one room: a `Channel` or a `Conversation` (direct or group chat). Every change in a room takes the next room sequence and sets the message's `UpdatedSequence`: a new message or reply, an edit, a delete, a reaction change, a pin. Clients detect gaps and catch up with hub `JoinRooms(lastSequence)`, which replays changed messages (D6, D20). Messages are sent over REST and are idempotent through a client-generated id; the hub only delivers events (D21). Edits and deletes are soft: the old text moves to `MessageEdit` (D7). Group events such as "Ada added Bola" are ordinary messages from author `system:chat` (D48, `Messaging/SystemEvents.cs`). Group membership changes re-check realtime access and can send `roomAccessRevoked` (D22).

**Message content.** Bodies are stored as a sanitized Markdown subset (Markdig on the server, D23). Mentions are stored as `@{userId}`, `@channel` and `@workspace`. The client renders Markdown as React elements with react-markdown and never injects HTML (D39). The Lexical editor in `client/src/editor` reads and writes the same subset (D44). If you change formatting, keep the server sanitizer, `editor/markdown.ts` and the renderer in agreement.

**Files.** Upload is a three-step session: create, PUT bytes, complete. Bytes go to local disk behind `IFileStore`. A queued job sniffs the type, scans the file with ClamAV and sends it for preview processing. Files are unavailable until `Clean`, and unsafe files fail closed (D28). Downloads use 5-minute signed links, and those tokens are redacted from logs (D31).

**Governance.** The audit log is append-only, enforced by a DB trigger, and HMAC-chained by a background sealer (`Auditing/`, D47). Retention, legal holds, compliance export, DLP rules and incoming webhooks are in `Governance/`. Rate limits and hardening headers are in `Security/ApiProtection.cs`.

**Notifications.** One path in `NotificationService` decides between the activity feed, in-app banner, Web Push and email digest (D32). Presence is kept in memory (D35).

**Client** (`client/src`, React 18 + zustand). There is one store, one SignalR connection and one `ModeController` ([client/src/store/controller.ts](client/src/store/controller.ts)) (D38). Components read the store through selectors and call controller methods. All REST results and realtime events become state changes only inside the controller, with pure state changes in `store/mutations.ts`. Sends are optimistic and retry with the same client id. The typed API client is `api/client.ts` over the generated `schema.d.ts`; don't hand-edit that file. The public entry point is `mountMode()` in `src/index.tsx`, and `src/dev/` is the standalone dev shell that signs in through `tools/Mode.MockIssuer`. All styles are scoped under `[data-mode-root]`.

**Chats-only release.** Channels, workspaces and the activity feed still exist and are tested on the server, but the client switches them off in [client/src/app/features.ts](client/src/app/features.ts) (D43, D48). Don't remove the channel server code.

## Tests

- **API tests** share one `ApiFixture` (`[Collection(ApiCollection.Name)]`): one PostgreSQL container plus a `WebApplicationFactory` host.
  - Every test makes fresh users with `api.NewUser()` in a `FakeUserDirectory`. Call `api.ClientFor(userId, roles...)` to get an authenticated `HttpClient`.
  - The background job worker is off; call `api.RunJobsAsync()` to process scans and previews.
  - Push, email and the preview processor are fakes (`Infrastructure/*TestDoubles.cs`). Use `Infrastructure/RealtimeClient.cs` for SignalR assertions.
- **Client tests** use `src/test/harness.tsx`: a `fakeApi()` with vi mocks for `GET`/`POST`/…, seeded users `ada`, `bola` and `chidi`, and builders for messages.
- **Playwright e2e** runs serially (`workers: 1`) because every flow shares the seeded users' chats. Each flow also runs an axe accessibility check.

## Working rules for this repo

These come from the project's build prompts and the README:

- Work on `dev` and open pull requests to `main`. Every change comes with tests.
- Before writing code, post a short plan. Get approval before any data-model change.
- Before adding a dependency, ask. Every dependency must be open source and free for internal use, and gets an entry with its licence in [docs/DEPENDENCIES.md](docs/DEPENDENCIES.md).
- Record each non-obvious decision as the next `D<n>` entry in [docs/DECISIONS.md](docs/DECISIONS.md).
- Configuration comes from environment variables or user secrets, and every new setting is documented in `.env.example` (and `deploy/.env.production.example` if production needs it). Don't hard-code secrets or write placeholder or TODO-only code.
- After each step, run the build and tests and report the real output.
- Out of scope; don't build or stub: shared channels across organizations, whiteboard, live events, phone or voicemail, an app store, AI features.
- In production, migrations run as a separate EF bundle step, never at API startup ([docs/DEPLOYMENT.md](docs/DEPLOYMENT.md)).
