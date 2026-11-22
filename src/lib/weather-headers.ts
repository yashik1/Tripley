/**
 * Headers for MET Norway's forecast. In a browser, none: the browser names
 * itself and the web app's address goes along as the Origin, and an extra
 * header would need a CORS preflight that MET Norway doesn't answer.
 * (The app's own version is weather-headers.native.ts.)
 */
export function weatherHeaders(): Record<string, string> {
  return {};
}
