const startedAt = Date.now()
let requestsTotal = 0
const requestsByEndpoint = new Map<string, number>()

/** Process-local counters. Vercel may run more than one function process. */
export function recordRequest(endpoint: string): void {
  if (endpoint === "/health" || endpoint === "/healthz" || endpoint === "/readyz") return
  requestsTotal += 1
  requestsByEndpoint.set(endpoint, (requestsByEndpoint.get(endpoint) ?? 0) + 1)
}

export function requestMetrics() {
  return {
    startedAt,
    requestsTotal,
    requestsByEndpoint: Object.fromEntries(requestsByEndpoint),
  }
}
