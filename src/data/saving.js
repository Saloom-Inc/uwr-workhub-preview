// How many saves are on their way to the server, so the page never reloads in the middle of one.
let open = 0, last = 0
export const saving = () => open > 0
export const savedAt = () => last

export async function countedFetch(input, init) {
  const method = (init?.method || input?.method || 'GET').toUpperCase()
  if (method === 'GET' || method === 'HEAD') return fetch(input, init)
  open++
  try { return await fetch(input, init) } finally { open--; last = Date.now() }
}
