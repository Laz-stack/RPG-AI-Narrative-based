/** Browser stand-in for node:url's fileURLToPath. */
export function fileURLToPath(url: string | URL): string {
  return new URL(String(url)).pathname;
}
export default { fileURLToPath };
