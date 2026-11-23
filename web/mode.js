export function resolveMode(search = "") {
  const query = new URLSearchParams(search.startsWith("?") ? search.slice(1) : search);
  return query.get("mode") === "doom" ? "doom" : "probe";
}

export function isDoomMode(search = "") {
  return resolveMode(search) === "doom";
}

export function resolveView(search = "") {
  const query = new URLSearchParams(search.startsWith("?") ? search.slice(1) : search);
  return query.get("view") === "screen" ? "screen" : "diagnostic";
}
