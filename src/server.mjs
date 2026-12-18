#!/usr/bin/env node
import readline from 'node:readline';
import path from 'node:path';
import { AdrStore, ALLOWED_STATUSES } from './adr-store.mjs';

const PROTOCOL_VERSION = '2025-03-26';
const SERVER_INFO = { name: 'adr-mcp-server', version: '1.0.0' };

const adrDir = process.env.ADR_DIR || path.resolve(process.cwd(), 'docs', 'adr');
const store = new AdrStore(adrDir);

const TOOLS = [
  {
    name: 'list_adrs',
    description: 'List ADR metadata (id, title, status, date) without loading full files into context.',
    annotations: { readOnlyHint: true, destructiveHint: false },
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
  },
  {
    name: 'search_adrs',
    description: 'Search ADRs deterministically by keyword and optional status filter.',
    annotations: { readOnlyHint: true, destructiveHint: false },
    inputSchema: {
      type: 'object',
      properties: {
        query: { type: 'string', description: 'Case-insensitive substring to search for.' },
        status: { type: 'string', enum: ALLOWED_STATUSES, description: 'Optional status filter.' },
      },
      required: ['query'],
      additionalProperties: false,
    },
  },
  {
    name: 'get_adr',
    description: 'Read the full Markdown content of a single ADR by its 4-digit id (e.g. "0001").',
    annotations: { readOnlyHint: true, destructiveHint: false },
    inputSchema: {
      type: 'object',
      properties: {
        id: { type: 'string', description: '4-digit ADR identifier (e.g. "0001").' },
      },
      required: ['id'],
      additionalProperties: false,
    },
  },
  {
    name: 'create_adr',
    description: 'Create a new sequentially numbered Markdown ADR enforcing required sections and status.',
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false },
    inputSchema: {
      type: 'object',
      properties: {
        title: { type: 'string' },
        status: { type: 'string', enum: ALLOWED_STATUSES, default: 'Proposed' },
        context: { type: 'string' },
        decision: { type: 'string' },
        consequences: { type: 'string' },
        date: { type: 'string', description: 'Optional YYYY-MM-DD override.' },
      },
      required: ['title', 'context', 'decision', 'consequences'],
      additionalProperties: false,
    },
  },
];

function send(message) {
  process.stdout.write(`${JSON.stringify(message)}\n`);
}

function sendError(id, code, message) {
  send({ jsonrpc: '2.0', id, error: { code, message } });
}

function textResult(payload, isError = false) {
  const text = typeof payload === 'string' ? payload : JSON.stringify(payload, null, 2);
  return { content: [{ type: 'text', text }], isError };
}

async function handleToolCall(name, args = {}) {
  try {
    switch (name) {
      case 'list_adrs':
        return textResult(await store.listAdrs());
      case 'search_adrs':
        return textResult(await store.searchAdrs(args.query, { status: args.status }));
      case 'get_adr': {
        const adr = await store.getAdr(args.id);
        return textResult(adr.content);
      }
      case 'create_adr':
        return textResult(await store.createAdr(args));
      default:
        return textResult(`Unknown tool: ${name}`, true);
    }
  } catch (err) {
    return textResult(err instanceof Error ? err.message : String(err), true);
  }
}

async function handleRequest(msg) {
  const { id, method, params = {} } = msg;

  // Notifications carry no id and expect no response.
  if (id === undefined || id === null) return;

  try {
    switch (method) {
      case 'initialize':
        return send({
          jsonrpc: '2.0',
          id,
          result: {
            protocolVersion: PROTOCOL_VERSION,
            capabilities: { tools: {}, resources: {} },
            serverInfo: SERVER_INFO,
          },
        });
      case 'ping':
        return send({ jsonrpc: '2.0', id, result: {} });
      case 'tools/list':
        return send({ jsonrpc: '2.0', id, result: { tools: TOOLS } });
      case 'tools/call':
        return send({
          jsonrpc: '2.0',
          id,
          result: await handleToolCall(params.name, params.arguments),
        });
      case 'resources/list': {
        const adrs = await store.listAdrs();
        const resources = adrs.map((a) => ({
          uri: `adr://${a.id}`,
          name: `${a.id} - ${a.title}`,
          description: `Status: ${a.status} (${a.date})`,
          mimeType: 'text/markdown',
        }));
        return send({ jsonrpc: '2.0', id, result: { resources } });
      }
      case 'resources/read': {
        const uri = String(params.uri ?? '');
        const match = uri.match(/^adr:\/\/(\d{1,4})$/);
        if (!match) return sendError(id, -32602, `Unsupported resource URI: ${uri}`);
        const adr = await store.getAdr(match[1]);
        return send({
          jsonrpc: '2.0',
          id,
          result: { contents: [{ uri: `adr://${adr.id}`, mimeType: 'text/markdown', text: adr.content }] },
        });
      }
      default:
        return sendError(id, -32601, `Method not found: ${method}`);
    }
  } catch (err) {
    return sendError(id, -32603, err instanceof Error ? err.message : String(err));
  }
}

const rl = readline.createInterface({ input: process.stdin, crlfDelay: Infinity });
rl.on('line', (line) => {
  const trimmed = line.trim();
  if (!trimmed) return;
  try {
    const parsed = JSON.parse(trimmed);
    void handleRequest(parsed);
  } catch {
    sendError(null, -32700, 'Parse error: expected newline-delimited JSON-RPC 2.0.');
  }
});
