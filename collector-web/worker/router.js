/** Public catalogue reads only. This bridge never forwards a credential or performs a write. */
export const CATALOGUE_BASE = 'https://api.stackrtcg.com/v1';
const UUID = '[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}';
const routes = [
  [/^\/languages$/, []],
  [/^\/sets$/, ['language', 'setCode', 'cursor', 'limit']],
  [new RegExp(`^/sets/${UUID}$`), []],
  [new RegExp(`^/sets/${UUID}/cards$`), ['language', 'cursor', 'limit', 'includeAssets']],
  [new RegExp(`^/cards/${UUID}$`), []],
  [new RegExp(`^/cards/${UUID}/variants$`), []],
  [/^\/search$/, ['q', 'language', 'setId', 'limit', 'cursor']],
];
const headers = {
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
  'Permissions-Policy': 'camera=(self), microphone=(), geolocation=()',
  'Cache-Control': 'private, no-store',
};

function json(data, status = 200) {
  return new Response(JSON.stringify(data), {status, headers: {...headers, 'Content-Type':'application/json; charset=utf-8'}});
}

export function catalogueUrl(input) {
  const route = input.pathname.slice('/api/catalogue'.length);
  const match = routes.find(([pattern]) => pattern.test(route));
  if (!match) throw new Error('Catalogue route unavailable.');
  const upstream = new URL(CATALOGUE_BASE + route);
  for (const [key, value] of input.searchParams) {
    if (!match[1].includes(key) || upstream.searchParams.has(key)) throw new Error('Unsupported catalogue filter.');
    if (value.length > (key === 'cursor' ? 2048 : 120)) throw new Error('Catalogue filter is too long.');
    if (key === 'limit' && (!/^\d+$/.test(value) || Number(value) < 1 || Number(value) > 50)) throw new Error('Page size must be between 1 and 50.');
    if (key === 'language' && !/^[a-zA-Z]{2,3}(?:-[a-zA-Z]{2,8}){0,2}$/.test(value)) throw new Error('Invalid language.');
    if (key === 'setId' && !new RegExp(`^${UUID}$`).test(value)) throw new Error('Invalid set identity.');
    if (key === 'includeAssets' && !['true', 'false'].includes(value)) throw new Error('Invalid asset option.');
    upstream.searchParams.set(key, value);
  }
  if (match[1].includes('limit') && !upstream.searchParams.has('limit')) upstream.searchParams.set('limit', '30');
  return upstream;
}

export function createHandler(assets, fetcher = fetch) {
  return async function handle(request) {
    const url = new URL(request.url);
    if (!['GET', 'HEAD'].includes(request.method)) return json({error:{message:'This collector only reads the public catalogue.'}}, 405);
    if (url.pathname === '/api/session') {
      // Sites supplies this header after its own authentication. It is not a StackR account.
      const user = request.headers.get('oai-authenticated-user-id');
      if (!user) return json({error:{message:'Open this private collector from your signed-in account.'}}, 401);
      const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode('stackr-collector-v1:' + user));
      const storageScope = [...new Uint8Array(digest)].map(x=>x.toString(16).padStart(2,'0')).join('');
      return json({storageScope, collectionMode:'browser-local', stackrAccountConnected:false});
    }
    if (url.pathname.startsWith('/api/catalogue/')) {
      let upstream;
      try { upstream = catalogueUrl(url); } catch (error) {return json({error:{message:error.message}},400);}
      const controller = new AbortController();
      const timeout = setTimeout(()=>controller.abort(), 25000);
      try {
        // No Origin, Cookie, Authorization, supplied host or user-supplied URL is forwarded.
        const response = await fetcher(upstream.href, {
          method:'GET', headers:{Accept:'application/json'}, signal:controller.signal, redirect:'error',
        });
        if (!response.ok) return json({error:{message:response.status === 429 ? 'The catalogue is busy. Try again shortly.' : 'The catalogue could not be reached. Your saved binders are still available.', upstreamStatus:response.status}}, response.status === 429 ? 429 : 502);
        const contentType = response.headers.get('content-type') ?? '';
        if (!contentType.includes('application/json')) return json({error:{message:'The catalogue returned an unexpected response.'}},502);
        const length = Number(response.headers.get('content-length') ?? 0);
        if (length > 2_000_000) throw new Error('oversized');
        // Bound the streamed response too; do not trust Content-Length alone.
        const reader = response.body?.getReader();
        if (!reader) throw new Error('empty');
        let size = 0; const chunks = [];
        while (true) {
          const {done,value} = await reader.read(); if (done) break;
          size += value.byteLength;
          if (size > 2_000_000) {await reader.cancel(); throw new Error('oversized');}
          chunks.push(value);
        }
        const bytes = new Uint8Array(size); let offset = 0;
        for (const chunk of chunks) {bytes.set(chunk,offset);offset += chunk.byteLength;}
        const body = JSON.parse(new TextDecoder().decode(bytes));
        if (!body || typeof body !== 'object' || !body.data || body.error) throw new Error('invalid');
        return json(body);
      } catch {
        return json({error:{message:controller.signal.aborted ? 'Catalogue request timed out. Please try again.' : 'The catalogue is unavailable. Your saved binders are still available.'}}, controller.signal.aborted ? 504 : 502);
      } finally {clearTimeout(timeout);}
    }
    const asset = assets[url.pathname === '/' ? '/index.html' : url.pathname];
    if (!asset) return new Response('Not found',{status:404,headers});
    const content = asset.encoding === 'base64' ? Uint8Array.from(atob(asset.content), c=>c.charCodeAt(0)) : asset.content;
    return new Response(request.method === 'HEAD' ? null : content,{headers:{...headers,'Content-Type':asset.type}});
  };
}
