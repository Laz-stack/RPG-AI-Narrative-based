/**
 * Browser stand-in for node:fs, read-only. The engine reads its content JSON
 * with readFileSync; here the same files are bundled at build time.
 */
const files = import.meta.glob('../../../content/**/*.json', { query: '?raw', import: 'default', eager: true }) as Record<string, string>;

function find(path: string): string | undefined {
  const at = path.replace(/\\/g, '/').lastIndexOf('/content/');
  if (at < 0) return undefined;
  const rel = path.slice(at + 1); // "content/<genre>/<file>.json"
  return files[`../../../${rel}`];
}

export function existsSync(path: string): boolean {
  return find(path) !== undefined;
}

export function readFileSync(path: string): string {
  const text = find(path);
  if (text === undefined) throw new Error(`Not bundled: ${path}`);
  return text;
}

export default { existsSync, readFileSync };
