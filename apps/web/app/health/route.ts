/** Says only that the site is up. */
export function GET(): Response {
  return new Response("ok", { headers: { "Access-Control-Allow-Origin": "*" } })
}
