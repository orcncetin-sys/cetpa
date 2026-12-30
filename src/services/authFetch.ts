/**
 * authFetch.ts — drop-in fetch replacement that attaches the Firebase ID token.
 *
 * Use for every /api/* call that hits a requireAuth server route.
 * Falls back to a plain fetch when no user is signed in (server returns 401).
 */

import { getAuth } from 'firebase/auth';

// ── Sunucu yeniden başlarken düşen OKUMA istekleri (30.12.2026) ──────────────
// Yayın sırasında sunucu bir süre yanıt vermez: `fetch` reddeder ya da öndeki
// katman kendi HTML / gövdesiz 502-504 sayfasını döner. Yalnız GET yenilenir
// (yazan istek ASLA); JSON yanıt uygulamanın kendi yanıtıdır, hemen döner.
const YENIDEN_DENEME_MS = [2000, 5000, 10000, 15000];

const sunucuyaUlasilamadi = (yanit: Response) =>
  [502, 503, 504].includes(yanit.status) && !(yanit.headers.get('content-type') ?? '').includes('application/json');

export async function authFetch(input: RequestInfo | URL, init: RequestInit = {}): Promise<Response> {
  const yontem = init.method ?? (input instanceof Request ? input.method : 'GET');
  const beklemeler = yontem.toUpperCase() === 'GET' ? YENIDEN_DENEME_MS : [];
  for (let deneme = 0; ; deneme++) {
    let sonuc: { yanit: Response } | { hata: unknown };
    try {
      const yanit = await tekIstek(input, init);
      if (!sunucuyaUlasilamadi(yanit)) return yanit;
      sonuc = { yanit };
    } catch (hata) {
      if ((hata as { name?: string } | null)?.name === 'AbortError') throw hata;
      sonuc = { hata };
    }
    if (deneme < beklemeler.length && !init.signal?.aborted) {
      await new Promise(coz => setTimeout(coz, beklemeler[deneme]));
      if (!init.signal?.aborted) continue;
    }
    if ('hata' in sonuc) throw sonuc.hata;
    return sonuc.yanit;
  }
}

async function tekIstek(input: RequestInfo | URL, init: RequestInit): Promise<Response> {
  let token: string | null = null;
  try {
    token = (await getAuth().currentUser?.getIdToken()) ?? null;
  } catch {
    token = null;
  }

  const headers: Record<string, string> = {
    ...(init.headers as Record<string, string> | undefined),
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
  };

  // ── GOVDESIZ POST/PUT/PATCH'e BOS GOVDE EKLE (2026-08-18) ──────────────────
  //
  // Uretimde uygulama IIS arkasinda duruyor ve IIS, govdesi olmayan bir
  // POST'u (yani Content-Length basligi bulunmayan istegi) Node'a HIC
  // iletmeden `411 Length Required` ile reddediyor. Istemci tarafinda bu,
  // dugmenin sessizce olmesi olarak goruluyor: yanit bir IIS HTML hata
  // sayfasi oldugu icin `res.json()` patliyor ve hata catch'e dusuyor.
  //
  // Canlida olculdu (2026-08-18):
  //   POST /api/mikro/import/stok-miktar  govdesiz -> 411 (IIS)
  //   ayni uc                             govdeli  -> 401 (Node'a ulasti)
  //   /api/mikro/pull/personel, /api/inventory/auto-reorder,
  //   /api/sku-mapping/auto-match, /api/luca/sync/stok -> ayni sonuc
  //
  // Duzeltme burada, cagri noktalarinda DEGIL: boylece ileride yazilacak
  // govdesiz POST'lar da ayni tuzaga dusmez. FormData/Blob gonderen cagrilar
  // etkilenmez (body zaten dolu).
  const method = (init.method ?? 'GET').toUpperCase();
  let body = init.body;
  if (body == null && (method === 'POST' || method === 'PUT' || method === 'PATCH')) {
    body = '{}';
    if (!Object.keys(headers).some(k => k.toLowerCase() === 'content-type')) {
      headers['Content-Type'] = 'application/json';
    }
  }

  return fetch(input, { ...init, headers, body });
}
