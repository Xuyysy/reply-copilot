// Node-only local test transport. Never import from a product bundle.
// Only fixed synthetic credentials may leave this helper, even on loopback.
export const FIXTURE_DEVICE = '12345678-1234-4123-8123-123456789abc';
export const FIXTURE_TOKEN = 'a'.repeat(64);
export const FIXTURE_SESSION = 'b'.repeat(64);
const fail = code => Object.assign(new Error(code), {code});
const exact = (value, keys) => value !== null && typeof value === 'object' &&
  !Array.isArray(value) && Object.keys(value).length === keys.length &&
  keys.every(key => Object.hasOwn(value, key));

function wire(command) {
  if (!Number.isSafeInteger(command?.op) || command.op < 1) throw fail('INVALID_FIXTURE_COMMAND');
  const {method, path, body, bearer} = command;
  if (method === 'POST' && path === '/v1/extension/device-code' &&
      exact(command, ['op','method','path','body']) && exact(body, ['deviceId']) && body.deviceId === FIXTURE_DEVICE) {
    return {method, path, body: JSON.stringify({deviceId: FIXTURE_DEVICE})};
  }
  if (method === 'POST' && path === '/v1/extension/exchange' &&
      exact(command, ['op','method','path','body']) && exact(body, ['deviceToken']) && body.deviceToken === FIXTURE_TOKEN) {
    return {method, path, body: JSON.stringify({deviceToken: FIXTURE_TOKEN})};
  }
  if (method === 'GET' && path === '/v1/me' && exact(command, ['op','method','path','bearer']) && bearer === FIXTURE_SESSION) {
    return {method, path, bearer: FIXTURE_SESSION};
  }
  if (method === 'POST' && path === '/v1/auth/logout' && exact(command, ['op','method','path','body','bearer']) &&
      exact(body, []) && bearer === FIXTURE_SESSION) {
    return {method, path, body: '{}', bearer: FIXTURE_SESSION};
  }
  throw fail('INVALID_FIXTURE_COMMAND');
}

export function createLocalAuthTransport(origin) {
  if (typeof origin !== 'string' || !/^http:\/\/127\.0\.0\.1:[1-9]\d{0,4}$/.test(origin)) throw fail('LOCAL_ONLY');
  let parsed;
  try { parsed = new URL(origin); } catch { throw fail('LOCAL_ONLY'); }
  if (parsed.origin !== origin) throw fail('LOCAL_ONLY');
  return async command => {
    const request = wire(command);
    const url = origin + request.path;
    const headers = {'Accept':'application/json'};
    if (request.body !== undefined) headers['Content-Type'] = 'application/json';
    if (request.bearer) headers.Authorization = 'Bearer ' + request.bearer;
    let response;
    try {
      response = await fetch(url, {method:request.method, headers, body:request.body,
        redirect:'error', credentials:'omit', referrerPolicy:'no-referrer',
        cache:'no-store', signal:AbortSignal.timeout(3000)});
    } catch { throw fail('TRANSPORT_UNCERTAIN'); }
    if (response.redirected || response.url !== url || response.status !== 200 ||
        !/^application\/json(?:\s*;|$)/i.test(response.headers.get('content-type') || '')) {
      await response.body?.cancel();
      throw fail('TRANSPORT_UNCERTAIN');
    }
    try {
      const reader = response.body.getReader();
      const chunks = [];
      let total = 0;
      while (true) {
        const {done, value} = await reader.read();
        if (done) break;
        total += value.byteLength;
        if (total > 16384) { await reader.cancel(); throw fail('TRANSPORT_UNCERTAIN'); }
        chunks.push(Buffer.from(value));
      }
      const result = JSON.parse(Buffer.concat(chunks).toString('utf8'));
      if (!result || typeof result !== 'object' || Array.isArray(result)) throw fail('TRANSPORT_UNCERTAIN');
      return result;
    } catch { throw fail('TRANSPORT_UNCERTAIN'); }
  };
}
