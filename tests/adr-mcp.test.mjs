import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import readline from 'node:readline';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { evaluateToolCall } from '../hooks/pretool-guard.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const SERVER_PATH = path.resolve(__dirname, '..', 'src', 'server.mjs');
const HOOK_PATH = path.resolve(__dirname, '..', 'hooks', 'pretool-guard.mjs');

function startServer(adrDir) {
  const child = spawn(process.execPath, [SERVER_PATH], {
    env: { ...process.env, ADR_DIR: adrDir },
    stdio: ['pipe', 'pipe', 'pipe'],
  });
  const rl = readline.createInterface({ input: child.stdout });
  const pending = new Map();
  let seq = 1;

  rl.on('line', (line) => {
    const msg = JSON.parse(line);
    const resolver = pending.get(msg.id);
    if (resolver) {
      pending.delete(msg.id);
      resolver(msg);
    }
  });

  function call(method, params = {}) {
    const id = seq++;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error(`Timeout waiting for ${method}`)), 3000);
      pending.set(id, (msg) => {
        clearTimeout(timer);
        resolve(msg);
      });
      child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id, method, params })}\n`);
    });
  }

  return {
    call,
    close: () => {
      rl.close();
      child.kill();
    },
  };
}

test('MCP stdio lifecycle, tools, validation, and resources', async () => {
  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'adr-mcp-test-'));
  const server = startServer(tmpDir);

  try {
    const init = await server.call('initialize', { protocolVersion: '2025-03-26', capabilities: {}, clientInfo: { name: 'test', version: '1.0' } });
    assert.equal(init.result.serverInfo.name, 'adr-mcp-server');

    const toolsRes = await server.call('tools/list');
    assert.deepEqual(
      toolsRes.result.tools.map((t) => t.name),
      ['list_adrs', 'search_adrs', 'get_adr', 'create_adr'],
    );

    // Reject invalid status
    const bad = await server.call('tools/call', {
      name: 'create_adr',
      arguments: {
        title: 'Invalid status test',
        status: 'Shipped',
        context: 'ctx',
        decision: 'dec',
        consequences: 'cons',
      },
    });
    assert.equal(bad.result.isError, true);

    // Create valid ADR
    const created = await server.call('tools/call', {
      name: 'create_adr',
      arguments: {
        title: 'Use RabbitMQ with DLQ',
        status: 'Accepted',
        context: 'Need reliable async delivery.',
        decision: 'Use retry + DLQ for poison messages.',
        consequences: 'Requires replay tooling.',
        date: '2026-12-01',
      },
    });
    assert.equal(created.result.isError, false);
    const meta = JSON.parse(created.result.content[0].text);
    assert.equal(meta.id, '0001');
    assert.equal(meta.filename, '0001-use-rabbitmq-with-dlq.md');

    // Search ADR deterministically
    const search = await server.call('tools/call', {
      name: 'search_adrs',
      arguments: { query: 'poison messages', status: 'Accepted' },
    });
    const hits = JSON.parse(search.result.content[0].text);
    assert.equal(hits.length, 1);
    assert.equal(hits[0].id, '0001');

    // Read via MCP resource URI
    const resList = await server.call('resources/list');
    assert.equal(resList.result.resources[0].uri, 'adr://0001');
    const resRead = await server.call('resources/read', { uri: 'adr://0001' });
    assert.match(resRead.result.contents[0].text, /# 0001 - Use RabbitMQ with DLQ/);
  } finally {
    server.close();
    await fs.rm(tmpDir, { recursive: true, force: true });
  }
});

test('PreToolUse guardrail blocks destructive commands and raw ADR writes', async () => {
  assert.equal(evaluateToolCall({ tool_name: 'bash', tool_input: { command: 'rm -rf ./dist' } }).decision, 'deny');
  assert.equal(evaluateToolCall({ tool_name: 'bash', tool_input: { command: 'git push --force origin main' } }).decision, 'deny');
  assert.equal(evaluateToolCall({ tool_name: 'write_file', tool_input: { path: 'docs/adr/0009-x.md' } }).decision, 'deny');
  assert.equal(evaluateToolCall({ tool_name: 'write_file', tool_input: { path: '.env.local' } }).decision, 'deny');
  assert.equal(evaluateToolCall({ tool_name: 'bash', tool_input: { command: 'npm test' } }).decision, 'allow');

  // Verify CLI exit code 2 on deny
  const exitCode = await new Promise((resolve) => {
    const child = spawn(process.execPath, [HOOK_PATH], { stdio: ['pipe', 'pipe', 'pipe'] });
    child.on('close', resolve);
    child.stdin.end(JSON.stringify({ tool_name: 'bash', tool_input: { command: 'DROP TABLE payments;' } }));
  });
  assert.equal(exitCode, 2);
});
