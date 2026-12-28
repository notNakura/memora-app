// Test double of expo-file-system over a real folder of the computer (tests only). Use it as
// jest.mock('expo-file-system', () => require('…/cardImages/__fixtures__/phoneFiles')).
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, join } from 'node:path';

const root = mkdtempSync(join(tmpdir(), 'memora-files-'));
process.on('exit', () => rmSync(root, { recursive: true, force: true }));

type Part = string | { uri: string };
const pathOf = (parts: Part[]) => join(...parts.map((p) => (typeof p === 'string' ? p : p.uri).replace(/^file:\/\//, '')));

class Entry {
  protected path: string;
  constructor(...parts: Part[]) {
    this.path = pathOf(parts);
  }
  get uri() {
    return `file://${this.path}`;
  }
  get name() {
    return basename(this.path);
  }
  /** As the phone does: it fails when there is nothing to delete. */
  delete() {
    if (!existsSync(this.path)) throw new Error('does not exist');
    rmSync(this.path, { recursive: true });
  }
}
export class File extends Entry {
  get exists() {
    return existsSync(this.path) && statSync(this.path).isFile();
  }
  get size() {
    return this.exists ? statSync(this.path).size : 0;
  }
  async write(content: string | Uint8Array) {
    writeFileSync(this.path, content);
  }
  async bytes() {
    return new Uint8Array(readFileSync(this.path));
  }
  async move(to: File, options?: { overwrite?: boolean }) {
    if (to.exists && !options?.overwrite) throw new Error('already exists');
    renameSync(this.path, to.path);
    this.path = to.path;
  }
}
export class Directory extends Entry {
  get exists() {
    return existsSync(this.path) && statSync(this.path).isDirectory();
  }
  create(options?: { intermediates?: boolean; idempotent?: boolean }) {
    if (this.exists && !options?.idempotent) throw new Error('already exists');
    if (!options?.intermediates && !existsSync(dirname(this.path))) throw new Error('its folder does not exist');
    mkdirSync(this.path, { recursive: true });
  }
  list(): (File | Directory)[] {
    return readdirSync(this.path, { withFileTypes: true }).map((e) => new (e.isDirectory() ? Directory : File)(this.path, e.name));
  }
}
const folder = (name: string) => {
  mkdirSync(join(root, name), { recursive: true });
  return new Directory(root, name);
};
export const Paths = { document: folder('document'), cache: folder('cache') };

/** Every file of the phone, as 'document/card-images/3/a.jpg'. */
export const allFiles = (): string[] =>
  readdirSync(root, { recursive: true, withFileTypes: true })
    .filter((e) => e.isFile())
    .map((e) => join(e.parentPath, e.name).slice(root.length + 1))
    .sort();
export function emptyPhone() {
  for (const name of ['document', 'cache']) {
    rmSync(join(root, name), { recursive: true, force: true });
    folder(name);
  }
}
