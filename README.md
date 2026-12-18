# adr-mcp-server

![Node.js](https://img.shields.io/badge/Node.js-20%2B-1F2937?style=flat-square&logo=nodedotjs&logoColor=5FA04E)
![MCP](https://img.shields.io/badge/MCP-stdio%20%2F%20JSON--RPC%202.0-1F2937?style=flat-square)
![Dependencies](https://img.shields.io/badge/dependencies-0-1F2937?style=flat-square)
![License: MIT](https://img.shields.io/badge/License-MIT-1F2937?style=flat-square)

Minimal, **zero-dependency** Node.js **Model Context Protocol (MCP)** server over `stdio` for querying, reading, and creating validated **Architecture Decision Records (ADRs)** in Markdown — paired with an example deterministic `PreToolUse` guardrail hook.

## Why This Exists

- **Smaller contexts (progressive disclosure):** Instead of loading 50 ADRs into the prompt, agents call `list_adrs` or `search_adrs` (executed deterministically in Node.js) and open only the record they actually need.
- **Deterministic writes instead of "prompt-hope":** `create_adr` enforces sequential numbering (`0001-slug.md`), allowed statuses (`Proposed`, `Accepted`, `Deprecated`, `Superseded`), ISO dates, path-traversal protection, and required Markdown sections (`Context`, `Decision`, `Consequences`).
- **Clear security boundary:** Hints like `readOnlyHint` are advisory; the **MCP Host/Client** decides what to auto-approve or gate behind human confirmation (HITL). For hard blocks (like `rm -rf`, `git push --force`, `.env`, or raw writes into `docs/adr/`), `hooks/pretool-guard.mjs` runs **outside** the model before tool execution.

## MCP Capabilities

- **Transport:** newline-delimited JSON-RPC 2.0 over `stdio` (logs stay off `stdout`).
- **Tools (`tools/list`, `tools/call`):**
  - `list_adrs` *(read-only)* — returns `id`, `filename`, `title`, `status`, and `date`.
  - `search_adrs` *(read-only)* — case-insensitive keyword search with optional `status` filter (up to 5 matching lines per ADR).
  - `get_adr` *(read-only)* — returns the full Markdown of one ADR by 4-digit ID.
  - `create_adr` — creates the next sequentially numbered ADR file with strict validation (`wx` flag prevents overwriting).
- **Resources (`resources/list`, `resources/read`):** exposes each ADR at `adr://<id>` (`text/markdown`).

## Project Layout

```text
adr-mcp-server/
├── src/
│   ├── adr-store.mjs        # Filesystem store, parser, search, and deterministic validation
│   └── server.mjs           # JSON-RPC 2.0 stdio MCP server (tools + resources)
├── hooks/
│   └── pretool-guard.mjs    # Example PreToolUse hook (blocks destructive commands & raw ADR writes)
├── docs/adr/                # Sample ADRs (0001, 0002)
├── tests/
│   └── adr-mcp.test.mjs     # End-to-end stdio & hook tests (node:test)
└── .mcp.json.example        # Sample MCP client configuration
```

## Quick Start

```bash
# Run tests (Node.js 20+, no npm install required)
npm test

# Start the server over stdio
ADR_DIR=./docs/adr npm start

# Try the PreToolUse guardrail hook
echo '{"tool_name":"bash","tool_input":{"command":"git push --force"}}' | node hooks/pretool-guard.mjs
```

### Registering in an MCP Client

Copy `.mcp.json.example` and adjust the path to `src/server.mjs` and your repository's `ADR_DIR`.

## License

MIT
