# 0001 - Route ADR reads and writes through an MCP server

## Date
2026-10-01

## Status
Accepted

## Context
Dumping every Architecture Decision Record (ADR) into an AI agent's system prompt wastes context window and causes drift. Letting an agent write Markdown files directly also risks missing sections, invalid statuses, or broken numbering.

## Decision
Expose ADRs through a local stdio MCP server. Agents list or search ADRs deterministically first (`list_adrs`, `search_adrs`), fetch only the exact record needed (`get_adr` or `adr://<id>`), and create new records exclusively through `create_adr` with code-level validation. Pair this with a `PreToolUse` hook that blocks raw file writes inside `docs/adr/`.

## Consequences
- Smaller, cleaner agent contexts (progressive disclosure).
- Consistent numbering, status values, and required sections enforced in code rather than prompt instructions.
- Slightly more setup than reading flat files directly, and `create_adr` should still be reviewed via pull request (HITL).
