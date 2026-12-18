#!/usr/bin/env node
/**
 * Example deterministic PreToolUse guardrail hook.
 *
 * Reads a JSON payload from stdin:
 *   { "tool_name": "bash", "tool_input": { "command": "rm -rf /" } }
 *   { "tool_name": "write_file", "tool_input": { "path": "docs/adr/0003-x.md" } }
 *
 * Prints { "decision": "allow" | "deny", "reason": "..." } to stdout.
 * Exits 0 on allow, 2 on deny.
 */
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const BLOCKED_COMMAND_PATTERNS = [
  { re: /\brm\s+-[a-z]*r[a-z]*f\b/i, reason: 'Recursive forced deletion (rm -rf) is blocked.' },
  { re: /\bgit\s+push\s+[^\n]*(--force|-f)\b/i, reason: 'Force-pushing git history is blocked.' },
  { re: /\bdrop\s+(table|database)\b/i, reason: 'Destructive SQL DROP statement is blocked.' },
  { re: /\bcurl\b[^\n]*\|\s*(sh|bash)\b/i, reason: 'Piping remote scripts to a shell is blocked.' },
];

const BLOCKED_WRITE_PATTERNS = [
  { re: /(^|[\\/])\.env(\.|$)/i, reason: 'Direct writes to .env files are blocked.' },
  { re: /(^|[\\/])\.git([\\/]|$)/i, reason: 'Direct writes inside .git/ are blocked.' },
  { re: /(^|[\\/])docs[\\/]adr[\\/]/i, reason: 'Edit ADRs via the create_adr MCP tool, not raw file writes.' },
];

export function evaluateToolCall(payload) {
  const toolName = String(payload?.tool_name ?? '').toLowerCase();
  const input = payload?.tool_input ?? {};

  if (['bash', 'shell', 'run_command', 'terminal'].includes(toolName)) {
    const command = String(input.command ?? input.CommandLine ?? '');
    for (const rule of BLOCKED_COMMAND_PATTERNS) {
      if (rule.re.test(command)) return { decision: 'deny', reason: rule.reason };
    }
  }

  if (['write_file', 'edit_file', 'create_file'].includes(toolName)) {
    const targetPath = String(input.path ?? input.file_path ?? input.Path ?? '');
    for (const rule of BLOCKED_WRITE_PATTERNS) {
      if (rule.re.test(targetPath)) return { decision: 'deny', reason: rule.reason };
    }
  }

  return { decision: 'allow', reason: 'No guardrail rule matched.' };
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  const raw = fs.readFileSync(0, 'utf8').trim();
  const payload = raw ? JSON.parse(raw) : {};
  const result = evaluateToolCall(payload);
  process.stdout.write(`${JSON.stringify(result)}\n`);
  process.exit(result.decision === 'deny' ? 2 : 0);
}
