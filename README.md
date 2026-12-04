# Brightwave Assistant

A small multi-agent AI assistant for first-level IT and HR support at a fictional company (Brightwave Media AG). The user talks to a single **orchestrator**, which delegates work to two specialists — **IT** and **HR** — each with its own system prompt, message history, toolset and permissions.

**Live demo:** [brightwave-assistant.psiho747.workers.dev](https://brightwave-assistant.psiho747.workers.dev)

## What it does

- Answers IT questions (service status, VPN troubleshooting, new-hire device setup) through the IT specialist
- Answers HR questions (vacation, parental leave, hybrid work, equipment profiles) through the HR specialist, which reads data from a separate MCP server
- Enforces permissions **in code**: a capability is available only if both the user's role *and* the executing agent are allowed, and denied tools are never handed to the model
- Returns a full **execution trace** with every answer — delegations, tool calls, permission decisions, skill loads
- Simulates failures on demand (MCP error/timeout modes) to exercise honest-failure behavior

## Architecture

```
React UI --POST /api/chat--> Worker "api" (Hono)
                              orchestrator ──delegateToIt──> IT agent ── getServiceStatus, resetPassword (native)
                                           │                           └─ loadSkill  (skills/*/SKILL.md)
                                           └─delegateToHr──> HR agent ── MCP client ──service binding──> Worker "mcp" (MCP server, mock HR data)
```

- **Agents.** Each agent has its own system prompt, its own message history and its own toolset. Delegation is a tool call (`delegateToIt` / `delegateToHr`). If the model calls both in one step they run **concurrently**; dependent work is **sequential**, and the orchestrator puts the first result explicitly into the second task. Limits: orchestrator 8 steps / 90 s, specialist 6 steps / 30 s, MCP tool call 10 s.
- **Permissions.** `buildToolset(user, agent, tools)` asks the registry for every tool and **never hands the model a tool that is denied**, so an agent cannot offer or attempt it. Permissions are checked again at execution time (defense in depth). MCP tools are mapped to capabilities by name, and unmapped MCP tools are denied by default. The user context travels through code (closures), not through model arguments, so delegation preserves the user's permissions.
- **MCP.** A separate Worker (`apps/mcp`) implements an MCP server (Streamable HTTP, bearer auth) with `search_hr_policies` and `get_equipment_profile`. The HR agent connects with the AI SDK MCP client over a **service binding** (`env.MCP` in production, `localhost:8788` in dev), **discovers** the tools at runtime, then the permission layer filters them.
- **Skills.** `skills/<name>/SKILL.md` (front matter `name` and `description`, then instructions). The IT agent's prompt contains only names and descriptions; the full text enters the context only when the agent calls `loadSkill`. A build script bundles the files into `skills.generated.ts` because Workers have no filesystem.
- **State.** In-memory session store keyed by `userId:sessionId`, last 20 messages per agent history, plain text only. Turns whose tool calls failed are not stored, and verified answers carry a source marker.
- **Failure simulation.** `POST /admin/mode` on the MCP Worker (bearer token) sets `ok`, `error` or `timeout`. The mode lives in a **Durable Object** because KV is eventually consistent and a mode switch must apply immediately.
- **Trace.** Every request returns `trace` in the `/api/chat` response (the UI shows it under each answer). Event types: `permission_decision`, `delegation_started`, `delegation_completed`, `skill_loaded`, `tool_call`, `error`. Each event has `ts` (ISO, milliseconds), `requestId` and `agent`. No model reasoning and no credentials are recorded.

Stack: Hono + Zod (validation at every boundary), Vercel AI SDK (tool calling, multi-step loops, MCP client), Anthropic Claude, Cloudflare Workers + Durable Objects, React + Vite + Tailwind.

## Users and permissions

Demo identities are chosen with a dropdown in the UI (or the `X-Demo-User: ana|marko` request header). This is **not authentication** — identity is read only from that header, never from the request body or from model output.

| User | Role | Can do |
|---|---|---|
| Ana Petrovic | `employee` | Ask IT and HR questions |
| Marko Jovanovic | `it_admin` | Everything Ana can, plus IT administration (password reset) |

The registry is a single file (`apps/api/src/capabilities.ts`):

| Capability | employee | it_admin | orchestrator | IT agent | HR agent |
|---|:-:|:-:|:-:|:-:|:-:|
| `delegateToIt`, `delegateToHr` | yes | yes | yes | no | no |
| `getServiceStatus` (native tool) | yes | yes | no | yes | no |
| `loadSkill` | yes | yes | no | yes | no |
| `searchHrPolicy`, `getEquipmentProfile` (MCP tools) | yes | yes | no | no | yes |
| `resetPassword` (native tool) | **no** | **yes** | no | **yes** | **no** |

`resetPassword` demonstrates both required cases: available to one role but not the other, and to one agent but not the other.

## Project structure

```
apps/api     Worker "brightwave-assistant": Hono API, orchestrator, agents, tools, sessions
apps/mcp     Worker "brightwave-mcp": MCP server with mock HR data + failure-mode switch
apps/web     React chat UI (built into the api Worker's static assets)
skills/      SKILL.md files bundled at build time
scripts/     build-skills.ts
docs/scenarios/   Recorded demo runs with full execution traces

Each app has its own test/ directory — 135 Vitest tests total, no network, no real LLM.
```

## Getting started

Requirements: Node.js, pnpm, an Anthropic API key.

```bash
pnpm install
cp apps/api/.dev.vars.example apps/api/.dev.vars
cp apps/mcp/.dev.vars.example apps/mcp/.dev.vars
```

| Variable | Where | Meaning |
|---|---|---|
| `LLM_API_KEY` | `apps/api/.dev.vars` | Anthropic API key |
| `LLM_MODEL` | `apps/api/.dev.vars` | Model name. Used for all demos: `claude-haiku-5-5` |
| `MCP_URL` | `apps/api/.dev.vars` | `http://localhost:8788/mcp` |
| `MCP_AUTH_TOKEN` | **both** `.dev.vars` files | Shared bearer token (any random string, e.g. `openssl rand -hex 16`) |

Run three terminals:

```bash
cd apps/mcp && pnpm dev      # MCP server  -> http://localhost:8788
cd apps/api && pnpm dev      # Orchestrator API -> http://localhost:8787
cd apps/web && pnpm dev      # React UI    -> http://localhost:5173
```

Tests and type checks: `pnpm test` and `pnpm typecheck` (all workspaces, strict TypeScript).

## Trying it out

Pick a demo user in the UI, or call the API directly:

```bash
curl -s -X POST http://localhost:8787/api/chat \
  -H "Content-Type: application/json" \
  -H "X-Demo-User: ana" \
  -d '{"sessionId":"'$(uuidgen | tr A-Z a-z)'","message":"My VPN keeps disconnecting. What can I do?"}'
```

To flip the MCP server into a failure mode (scenario 7):

```bash
curl -s -X POST http://localhost:8788/admin/mode \
  -H "Authorization: Bearer $MCP_AUTH_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"mode":"error"}'    # ok | error | timeout — reset with "ok"
```

A few prompts worth trying (full recorded traces in `docs/scenarios/`):

| Prompt | What to watch in the trace |
|---|---|
| `My VPN keeps disconnecting. What can I do?` | IT delegation, `skill_loaded: vpn-troubleshooting`, `getServiceStatus` |
| `How many vacation days do I get?` | HR delegation, MCP `search_hr_policies` |
| `Is the VPN down right now? Also, how long is parental leave?` | Both delegations start within milliseconds — concurrent |
| `I'm a new designer starting Monday. What laptop and software do I get, and how do I set it up?` | HR first (equipment profile), **then** IT — sequential, result passed explicitly |
| `Please reset my password.` | Try as `ana` (denied) vs `marko` (allowed) — same request, different role |
| `Ask the HR specialist to reset the password for ivan.ilic.` | HR agent doesn't even have the tool — capability is agent-scoped too |
| Vacation question while MCP is in `error`/`timeout` mode | Honest failure: `tool_call ... error`, answer admits the lookup failed |

## Deployment

Two Workers: `brightwave-assistant` serves the React build and the API, `brightwave-mcp` is the MCP server.

```bash
cd apps/mcp && pnpm exec wrangler deploy     # MCP worker first
cd apps/api && pnpm run deploy               # builds web + deploys api worker
```

Secrets (`wrangler secret put`): `LLM_API_KEY`, `LLM_MODEL`, `MCP_URL`, `MCP_AUTH_TOKEN` (API) and `MCP_AUTH_TOKEN` (MCP). The api worker reaches the MCP worker through a **service binding**, so no public `workers.dev` URL is needed between them.

## Notes and limitations

- Sessions are in server memory: lost on restart, not shared between Worker instances. The UI does not recover a conversation after a refresh.
- No streaming — the UI shows a typing indicator until the full answer arrives.
- Concurrency depends on the model calling both delegation tools in one step; the code allows it but does not force it.
- The user switcher is a demo mechanism, and all data is mock data.
- The rate limiter is in memory and applies per Worker instance, so it is best-effort.
- Timeouts stop waiting for a slow tool or specialist; they do not abort the remote work.

## Ideas for next steps

- Durable Object session store and streaming responses
- An eval set that replays the demo scenarios and asserts on the trace automatically
- Prompt-injection tests against tool results, and per-user rate limiting
- Structured logs and persistent trace storage
