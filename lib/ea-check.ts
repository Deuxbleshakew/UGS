// Read-only connectivity check for EA's unofficial Pro Clubs endpoint.
// One fixed club, one request, nothing saved. It identifies itself honestly: if EA
// refuses this server, that refusal is the answer and must not be worked around.
export const EA_CHECK_CLUB = {id:'483712',name:'RB Tiquicia'} as const;
export const EA_CHECK_URL = `https://proclubs.ea.com/api/fc/clubs/info?platform=common-gen5&clubIds=${EA_CHECK_CLUB.id}`;
export const EA_CHECK_TIMEOUT_MS = 10_000;
export const EA_CHECK_COOLDOWN_MS = 30_000;
const MAX_BYTES = 256 * 1024;

export type EaCheckOutcome = 'success' | 'http_error' | 'timeout' | 'unreachable' | 'bad_response';
export type EaCheckResult = {
  outcome: EaCheckOutcome; httpStatus: number | null; clubId: string; clubName: string | null;
  durationMs: number; checkedAt: string; message: string;
};

async function readLimited(response: Response) {
  const reader = response.body?.getReader();
  if (!reader) return '';
  const decoder = new TextDecoder();
  let text = '', length = 0;
  for (;;) {
    const {done, value} = await reader.read();
    if (done) return text + decoder.decode();
    length += value.byteLength;
    if (length > MAX_BYTES) {await reader.cancel(); return null;}
    text += decoder.decode(value, {stream: true});
  }
}

/** Never throws: every failure is a result the organizer can read. */
export async function checkEa(fetcher: typeof fetch = fetch, timeoutMs = EA_CHECK_TIMEOUT_MS): Promise<EaCheckResult> {
  const started = Date.now(), signal = AbortSignal.timeout(timeoutMs);
  const result = (outcome: EaCheckOutcome, httpStatus: number | null, message: string, clubName: string | null = null): EaCheckResult =>
    ({outcome, httpStatus, clubId: EA_CHECK_CLUB.id, clubName, durationMs: Date.now() - started, checkedAt: new Date().toISOString(), message});
  let status: number | null = null;
  try {
    const response = await fetcher(EA_CHECK_URL, {
      method: 'GET', redirect: 'manual', cache: 'no-store', signal,
      headers: {Accept: 'application/json', 'User-Agent': 'UGS-Matchroom-Connectivity-Check/1.0'},
    });
    status = response.status;
    if (status !== 200) {
      void response.body?.cancel().catch(() => undefined);
      return result('http_error', status, status === 403 ? 'EA refused this server (HTTP 403).' : `EA answered with HTTP ${status}.`);
    }
    const text = await readLimited(response);
    let name: unknown;
    try {name = text === null ? undefined : JSON.parse(text)?.[EA_CHECK_CLUB.id]?.name;} catch {/* reported below */}
    if (typeof name !== 'string' || !name.trim()) return result('bad_response', status, 'EA answered, but did not send the expected club data.');
    return result('success', status, 'EA sent the club data to this server.', name.trim().slice(0, 80));
  } catch {
    if (signal.aborted) return result('timeout', status, `EA did not finish answering within ${timeoutMs / 1000} seconds.`);
    return result('unreachable', status, 'This server could not complete a connection to EA.');
  }
}
