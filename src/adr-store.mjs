import fs from 'node:fs/promises';
import path from 'node:path';

export const ALLOWED_STATUSES = ['Proposed', 'Accepted', 'Deprecated', 'Superseded'];

const ADR_FILE_RE = /^(\d{4})-[a-z0-9-]+\.md$/;

export function slugify(title) {
  return String(title)
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 64);
}

export function parseAdrSummary(filename, content) {
  const match = filename.match(ADR_FILE_RE);
  const id = match ? match[1] : filename.replace(/\.md$/i, '');
  const titleMatch = content.match(/^#\s+(?:\d{4}\s*[-:]\s*)?(.+)$/m);
  const statusMatch = content.match(/^##\s+Status\s*\r?\n+([^\r\n]+)/m);
  const dateMatch = content.match(/^##\s+Date\s*\r?\n+([^\r\n]+)/m);

  return {
    id,
    filename,
    title: titleMatch ? titleMatch[1].trim() : filename,
    status: statusMatch ? statusMatch[1].trim() : 'Unknown',
    date: dateMatch ? dateMatch[1].trim() : 'Unknown',
  };
}

export class AdrStore {
  constructor(rootDir) {
    this.rootDir = path.resolve(rootDir);
  }

  async ensureDir() {
    await fs.mkdir(this.rootDir, { recursive: true });
  }

  resolveSafePath(filename) {
    const resolved = path.resolve(this.rootDir, filename);
    const relative = path.relative(this.rootDir, resolved);
    if (relative.startsWith('..') || path.isAbsolute(relative)) {
      throw new Error('Invalid ADR path: directory traversal is not allowed.');
    }
    return resolved;
  }

  async listFiles() {
    await this.ensureDir();
    const entries = await fs.readdir(this.rootDir, { withFileTypes: true });
    return entries
      .filter((e) => e.isFile() && ADR_FILE_RE.test(e.name))
      .map((e) => e.name)
      .sort();
  }

  async listAdrs() {
    const files = await this.listFiles();
    const summaries = [];
    for (const filename of files) {
      const content = await fs.readFile(this.resolveSafePath(filename), 'utf8');
      summaries.push(parseAdrSummary(filename, content));
    }
    return summaries;
  }

  async getAdr(idOrNumber) {
    const normalizedId = String(idOrNumber).trim().padStart(4, '0');
    if (!/^\d{4}$/.test(normalizedId)) {
      throw new Error(`Invalid ADR id "${idOrNumber}". Expected a 4-digit number like "0001".`);
    }
    const files = await this.listFiles();
    const match = files.find((f) => f.startsWith(`${normalizedId}-`));
    if (!match) {
      throw new Error(`ADR ${normalizedId} not found.`);
    }
    const content = await fs.readFile(this.resolveSafePath(match), 'utf8');
    return { ...parseAdrSummary(match, content), content };
  }

  async searchAdrs(query, { status } = {}) {
    const term = String(query ?? '').trim().toLowerCase();
    if (!term) {
      throw new Error('Search query must be a non-empty string.');
    }
    if (status && !ALLOWED_STATUSES.includes(status)) {
      throw new Error(`Invalid status "${status}". Allowed: ${ALLOWED_STATUSES.join(', ')}.`);
    }

    const files = await this.listFiles();
    const results = [];
    for (const filename of files) {
      const content = await fs.readFile(this.resolveSafePath(filename), 'utf8');
      const summary = parseAdrSummary(filename, content);
      if (status && summary.status.toLowerCase() !== status.toLowerCase()) continue;

      const lines = content.split(/\r?\n/);
      const matches = lines
        .map((line, index) => ({ line: index + 1, text: line.trim() }))
        .filter((entry) => entry.text.toLowerCase().includes(term))
        .slice(0, 5);

      if (matches.length > 0 || summary.title.toLowerCase().includes(term)) {
        results.push({ ...summary, matches });
      }
    }
    return results;
  }

  async createAdr({ title, status = 'Proposed', context, decision, consequences, date }) {
    const cleanTitle = String(title ?? '').trim();
    const cleanContext = String(context ?? '').trim();
    const cleanDecision = String(decision ?? '').trim();
    const cleanConsequences = String(consequences ?? '').trim();

    if (cleanTitle.length < 4) throw new Error('Title must have at least 4 characters.');
    if (!ALLOWED_STATUSES.includes(status)) {
      throw new Error(`Invalid status "${status}". Allowed: ${ALLOWED_STATUSES.join(', ')}.`);
    }
    if (!cleanContext) throw new Error('Field "context" is required.');
    if (!cleanDecision) throw new Error('Field "decision" is required.');
    if (!cleanConsequences) throw new Error('Field "consequences" is required.');

    const slug = slugify(cleanTitle);
    if (!slug) throw new Error('Title must contain alphanumeric characters.');

    const isoDate = date ? String(date).trim() : new Date().toISOString().slice(0, 10);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(isoDate)) {
      throw new Error('Field "date" must follow YYYY-MM-DD format.');
    }

    const files = await this.listFiles();
    const lastId = files.length > 0 ? Number(files[files.length - 1].slice(0, 4)) : 0;
    const nextId = String(lastId + 1).padStart(4, '0');
    const filename = `${nextId}-${slug}.md`;
    const filePath = this.resolveSafePath(filename);

    const markdown = [
      `# ${nextId} - ${cleanTitle}`,
      '',
      '## Date',
      isoDate,
      '',
      '## Status',
      status,
      '',
      '## Context',
      cleanContext,
      '',
      '## Decision',
      cleanDecision,
      '',
      '## Consequences',
      cleanConsequences,
      '',
    ].join('\n');

    await fs.writeFile(filePath, markdown, { encoding: 'utf8', flag: 'wx' });
    return { id: nextId, filename, title: cleanTitle, status, date: isoDate, path: filePath };
  }
}
