/** /items/{id}, /items/:id and /items/[id] are the same route. */
export function routeKey(method: string, path: string): string {
  const p = path.trim().replace(/\/+$/, "").replace(/\{[^}]+\}|:[A-Za-z_]\w*|\[\.{0,3}[^\]]+\]|<[^>]+>/g, ":p").toLowerCase() || "/";
  return `${method.trim().toUpperCase()} ${p}`;
}
