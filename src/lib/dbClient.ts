/**
 * dbClient.ts — Firestore-compatible client over our own Express + PostgreSQL.
 *
 * Drop-in replacement for the 'firebase/firestore' client API surface this app
 * uses: collection, doc, addDoc, setDoc, updateDoc, deleteDoc, getDoc, getDocs,
 * onSnapshot, query, where, orderBy, limit, serverTimestamp, Timestamp,
 * writeBatch, runTransaction.
 *
 * Realtime: a single multiplexed SSE connection to /api/db/stream carries every
 * subscribed collection (one connection total — avoids the 6-connection
 * HTTP/1.1 limit). The set of collections changes → debounced reconnect.
 *
 * Timestamps are stored as {_seconds,_nanoseconds} JSON (same shape the
 * firebase-admin backup script produces) and revived into Timestamp instances
 * with .toDate()/.toMillis() on read.
 *
 * Not supported (unused in this codebase): increment, arrayUnion/Remove,
 * deleteField, collectionGroup, startAfter, getCountFromServer.
 * runTransaction/writeBatch are emulated as sequential writes (NOT atomic).
 */
import { auth } from '../firebase';
import { reportSilentError } from './errorSink';
import { PUBLIC_WRITE_COLLECTIONS } from './rbac';

/* eslint-disable @typescript-eslint/no-explicit-any */
/** Loose document payload — interfaces without index signatures must be accepted, like Firestore does. */
type DocData = Record<string, any>;

// ── Timestamp ───────────────────────────────────────────────────────────────

export class Timestamp {
  constructor(public seconds: number, public nanoseconds: number) {}
  toDate(): Date { return new Date(this.seconds * 1000 + Math.floor(this.nanoseconds / 1e6)); }
  toMillis(): number { return this.seconds * 1000 + Math.floor(this.nanoseconds / 1e6); }
  isEqual(other: Timestamp): boolean { return this.seconds === other.seconds && this.nanoseconds === other.nanoseconds; }
  toJSON(): { _seconds: number; _nanoseconds: number } { return { _seconds: this.seconds, _nanoseconds: this.nanoseconds }; }
  static now(): Timestamp { const ms = Date.now(); return new Timestamp(Math.floor(ms / 1000), (ms % 1000) * 1e6); }
  static fromDate(d: Date): Timestamp { const ms = d.getTime(); return new Timestamp(Math.floor(ms / 1000), (ms % 1000) * 1e6); }
  static fromMillis(ms: number): Timestamp { return new Timestamp(Math.floor(ms / 1000), (ms % 1000) * 1e6); }
}

/** Revive {_seconds,_nanoseconds} (admin SDK) or {seconds,nanoseconds} (client SDK) into Timestamp. */
export function reviveTimestamps(v: unknown): unknown {
  if (Array.isArray(v)) return v.map(reviveTimestamps);
  if (v && typeof v === 'object') {
    const o = v as Record<string, unknown>;
    const keys = Object.keys(o);
    if (keys.length === 2 && typeof o._seconds === 'number' && typeof o._nanoseconds === 'number') {
      return new Timestamp(o._seconds as number, o._nanoseconds as number);
    }
    if (keys.length === 2 && typeof o.seconds === 'number' && typeof o.nanoseconds === 'number') {
      return new Timestamp(o.seconds as number, o.nanoseconds as number);
    }
    const out: Record<string, unknown> = {};
    for (const [k, val] of Object.entries(o)) out[k] = reviveTimestamps(val);
    return out;
  }
  return v;
}

// ── Sentinels ───────────────────────────────────────────────────────────────

export function serverTimestamp(): unknown { return { __op: 'serverTimestamp' }; }

// ── Refs & queries ──────────────────────────────────────────────────────────

export interface CollectionReference { type: 'collection'; path: string; id: string }
export interface DocumentReference { type: 'doc'; coll: string; id: string; path: string }
interface QueryConstraintWhere { kind: 'where'; field: string; op: string; value: unknown }
interface QueryConstraintOrderBy { kind: 'orderBy'; field: string; dir: 'asc' | 'desc' }
interface QueryConstraintLimit { kind: 'limit'; n: number }
export type QueryConstraint = QueryConstraintWhere | QueryConstraintOrderBy | QueryConstraintLimit;
export interface Query { type: 'query'; coll: string; constraints: QueryConstraint[] }

const ID_CHARS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
function genId(): string {
  let s = '';
  const a = new Uint8Array(20);
  crypto.getRandomValues(a);
  for (let i = 0; i < 20; i++) s += ID_CHARS[a[i] % ID_CHARS.length];
  return s;
}

export function collection(_db: unknown, path: string): CollectionReference {
  return { type: 'collection', path, id: path };
}

export function doc(dbOrColl: unknown, pathOrId?: string, id?: string): DocumentReference {
  const asColl = dbOrColl as CollectionReference;
  if (asColl && asColl.type === 'collection') {
    const docId = pathOrId ?? genId();
    return { type: 'doc', coll: asColl.path, id: docId, path: `${asColl.path}/${docId}` };
  }
  // doc(db, 'coll', 'id') or doc(db, 'coll/id')
  if (id !== undefined) return { type: 'doc', coll: pathOrId as string, id, path: `${pathOrId}/${id}` };
  const parts = (pathOrId as string).split('/');
  const docId = parts.length > 1 ? parts.pop() as string : genId();
  const coll = parts.join('/');
  return { type: 'doc', coll, id: docId, path: `${coll}/${docId}` };
}

export function query(target: CollectionReference | Query, ...constraints: QueryConstraint[]): Query {
  if ((target as Query).type === 'query') {
    const q = target as Query;
    return { type: 'query', coll: q.coll, constraints: [...q.constraints, ...constraints] };
  }
  return { type: 'query', coll: (target as CollectionReference).path, constraints };
}

export function where(field: string, op: string, value: unknown): QueryConstraintWhere {
  return { kind: 'where', field, op, value };
}
export function orderBy(field: string, dir: 'asc' | 'desc' = 'asc'): QueryConstraintOrderBy {
  return { kind: 'orderBy', field, dir };
}
export function limit(n: number): QueryConstraintLimit { return { kind: 'limit', n }; }

// ── Snapshots ───────────────────────────────────────────────────────────────

export interface DocumentSnapshot {
  id: string;
  ref: DocumentReference;
  exists: () => boolean;
  data: () => DocData | undefined;
}
export interface QueryDocumentSnapshot extends DocumentSnapshot {
  data: () => DocData;
}
export interface QuerySnapshot {
  docs: QueryDocumentSnapshot[];
  size: number;
  empty: boolean;
  forEach: (cb: (d: QueryDocumentSnapshot) => void) => void;
}

function makeDocSnap(coll: string, id: string, data: DocData | undefined): DocumentSnapshot {
  return {
    id,
    ref: { type: 'doc', coll, id, path: `${coll}/${id}` },
    exists: () => data !== undefined,
    data: () => data,
  };
}

function fieldValue(data: Record<string, unknown>, field: string): unknown {
  if (!field.includes('.')) return data[field];
  let v: unknown = data;
  for (const part of field.split('.')) {
    if (v == null || typeof v !== 'object') return undefined;
    v = (v as Record<string, unknown>)[part];
  }
  return v;
}

export function cmpValues(a: unknown, b: unknown): number {
  const norm = (x: unknown): number | string => {
    if (x instanceof Timestamp) return x.toMillis();
    if (x instanceof Date) return x.getTime();
    if (typeof x === 'number') return x;
    if (typeof x === 'boolean') return x ? 1 : 0;
    return String(x ?? '');
  };
  const na = norm(a), nb = norm(b);
  if (typeof na === 'number' && typeof nb === 'number') return na - nb;
  return String(na) < String(nb) ? -1 : String(na) > String(nb) ? 1 : 0;
}

export function applyConstraints(
  docs: Array<{ id: string; data: Record<string, unknown> }>,
  constraints: QueryConstraint[],
): Array<{ id: string; data: Record<string, unknown> }> {
  let out = docs;
  for (const c of constraints) {
    if (c.kind === 'where') {
      out = out.filter(d => {
        const v = fieldValue(d.data, c.field);
        switch (c.op) {
          case '==': return v === c.value || cmpValues(v, c.value) === 0 && typeof v === typeof c.value;
          case '!=': return v !== c.value;
          case '<': return cmpValues(v, c.value) < 0;
          case '<=': return cmpValues(v, c.value) <= 0;
          case '>': return cmpValues(v, c.value) > 0;
          case '>=': return cmpValues(v, c.value) >= 0;
          case 'in': return Array.isArray(c.value) && (c.value as unknown[]).includes(v);
          case 'not-in': return Array.isArray(c.value) && !(c.value as unknown[]).includes(v);
          case 'array-contains': return Array.isArray(v) && (v as unknown[]).includes(c.value);
          case 'array-contains-any': return Array.isArray(v) && Array.isArray(c.value) && (v as unknown[]).some(x => (c.value as unknown[]).includes(x));
          default: return true;
        }
      });
    }
  }
  for (const c of constraints) {
    if (c.kind === 'orderBy') {
      out = [...out].sort((a, b) => {
        const r = cmpValues(fieldValue(a.data, c.field), fieldValue(b.data, c.field));
        return c.dir === 'desc' ? -r : r;
      });
    }
  }
  for (const c of constraints) {
    if (c.kind === 'limit') out = out.slice(0, c.n);
  }
  return out;
}

function makeQuerySnap(coll: string, docs: Array<{ id: string; data: Record<string, unknown> }>): QuerySnapshot {
  const snaps = docs.map(d => makeDocSnap(coll, d.id, d.data) as QueryDocumentSnapshot);
  return { docs: snaps, size: snaps.length, empty: snaps.length === 0, forEach: cb => snaps.forEach(cb) };
}

// ── HTTP helpers ────────────────────────────────────────────────────────────

// IIS/WebDAV: öndeki reverse-proxy PUT/PATCH/DELETE fiillerini uygulamaya
// ulaşmadan 403 ile kesiyor (POST/GET geçiyor). Bu metotları POST + ÖZEL
// X-Cetpa-Method başlığıyla tünelliyoruz; sunucu (server.ts erken middleware)
// gerçek metoda geri yazıyor. Standart X-HTTP-Method-Override KULLANILMAZ —
// IIS onu kendisi tanıyıp isteği yine PATCH sayıp 403'ler. GET/POST olduğu gibi geçer.
export function methodTunnel(method: string): { method: string; header?: Record<string, string> } {
  if (method === 'PATCH' || method === 'PUT' || method === 'DELETE') {
    return { method: 'POST', header: { 'X-Cetpa-Method': method } };
  }
  return { method };
}

async function getToken(): Promise<string> {
  let u = auth.currentUser;
  if (!u) {
    u = await new Promise(resolve => {
      const off = auth.onAuthStateChanged(usr => { off(); resolve(usr); });
    });
  }
  if (!u) throw new Error('dbClient: not authenticated');
  return u.getIdToken();
}

/** Kimlik doğrulamalı genel fetch — /api/* uç noktaları için (Bearer token ekler). */
export async function authedFetch(path: string, init?: RequestInit): Promise<Response> {
  const token = await getToken();
  return fetch(path, {
    ...init,
    headers: {
      Authorization: `Bearer ${token}`,
      ...(init?.body ? { 'Content-Type': 'application/json' } : {}),
      ...(init?.headers || {}),
    },
  });
}

/** Atomik sayısal artırma — stok hareketlerinde yarış koşulunu önler.
 *  data[field] = max(min ?? -∞, (data[field] ?? 0) + delta), tek SQL UPDATE. */
export async function incrementField(
  coll: string, id: string, field: string, delta: number, min?: number,
): Promise<void> {
  const token = await getToken();
  const res = await fetch(`/api/db/${coll}/${encodeURIComponent(id)}/increment`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json', 'X-Cetpa-Method': 'PATCH' },
    body: JSON.stringify({ field, delta, ...(min !== undefined ? { min } : {}) }),
  });
  if (!res.ok) throw new Error(`incrementField ${coll}/${id} → ${res.status}`);
}

/** Atomik compare-and-set — yarış koşulsuz "claim". data[field] === expect ise set
 *  uygulanır. true (claim alındı) / false (başkası aldı) döner. Tek SQL UPDATE. */
export async function compareAndSet(
  coll: string, id: string, field: string, expect: unknown, set: Record<string, unknown>,
): Promise<boolean> {
  const token = await getToken();
  const res = await fetch(`/api/db/${coll}/${encodeURIComponent(id)}/cas`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json', 'X-Cetpa-Method': 'PATCH' },
    body: JSON.stringify({ field, expect, set }),
  });
  if (!res.ok) throw new Error(`compareAndSet ${coll}/${id} → ${res.status}`);
  const json = await res.json().catch(() => ({ claimed: false }));
  return !!(json as { claimed?: boolean }).claimed;
}

/**
 * `/api/db` isteğinin sunucu reddi (2026-10-17, şartname «kayıt kapanışı» R2 / R2′): durum kodunu ve ayrıştırılmış gövdeyi TAŞIR.
 * Oturum açılışı reddi bunlarla sınıflandırır (App.tsx; `src/lib/rolCozumu.ts` `profilHatasiSinifi`): 403 + `mfaRequired` → iki
 * adımlı doğrulama; diğer her ret → yeniden deneme. `getDoc` «kayıt yok»u DURUM KODUNDAN (`status === 404`) tanır — eskiden ileti
 * alt dizisinden (`'404'`) tanınıyordu: uid'si ya da gövdesi «404» içeren 500 «kayıt yok» sayılıp oturum açılışının kayıtsız hesap
 * dalına (oturum kapatma, hesap silme) düşüyordu.
 * İLETİ METNİ ESKİSİYLE AYNI (`dbClient <yöntem> /<yol> → <durum> <gövdenin ilk 200 karakteri>`) ve `name` değiştirilmedi
 * (`String(e)` önekiyle birlikte aynı): iletiyi ayrıştıran mevcut okuyucular (`utils/siparisler/siparisIslemleri.ts`
 * `\b403\b` / `mfaRequired`) bozulmaz.
 */
export class DbIstekHatasi extends Error {
  /** HTTP durum kodu. */
  readonly status: number;
  /** Yanıt gövdesi: JSON ise ayrıştırılmış değer, değilse ham metin, okunamadıysa `null`. */
  readonly govde: unknown;
  constructor(ileti: string, status: number, govde: unknown) {
    super(ileti);
    this.status = status;
    this.govde = govde;
  }
}

/** Ret gövdesi: JSON ise ayrıştırılır, değilse metin olarak kalır (boş → `null`). */
function retGovdesi(metin: string): unknown {
  if (metin === '') return null;
  try { return JSON.parse(metin) as unknown; } catch { return metin; }
}

async function api(method: string, path: string, body?: unknown): Promise<Record<string, unknown>> {
  const isPublicWrite = method === 'POST' && PUBLIC_WRITE_COLLECTIONS.has(decodeURIComponent(path));
  const token = isPublicWrite ? '' : await getToken();
  const t = methodTunnel(method);
  const res = await fetch(`/api/db/${path}`, {
    method: t.method,
    headers: {
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
      ...(t.header || {}),
    },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });
  if (!res.ok) {
    const text = await res.text().catch(() => '');
    throw new DbIstekHatasi(`dbClient ${method} /${path} → ${res.status} ${text.slice(0, 200)}`, res.status, retGovdesi(text));
  }
  return res.json().catch(() => ({}));
}

// ── Realtime: single multiplexed SSE connection ─────────────────────────────

type CollListener = () => void;

class StreamManager {
  private cache = new Map<string, Map<string, Record<string, unknown>>>();
  private ready = new Set<string>();
  private listeners = new Map<string, Set<CollListener>>();
  private es: EventSource | null = null;
  /** Ust uste SSE kopma sayisi — basarili baglantida sifirlanir. */
  private ardArdaHata = 0;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private retryDelay = 1000;
  private connectedColls = '';
  // ── İlk yükleme koruması ───────────────────────────────────────────────────
  // connect() yeni bağlantı açarken mevcut EventSource'u KAPATIR. İlk init
  // büyüdükçe (2367 stok + 946 barkod + 905 cari hareket ≈ 3,5 MB / ~27 sn) bu
  // ölümcül hale geldi: indirme sürerken tembel yüklenen bir sayfa yeni bir
  // koleksiyona abone olunca o ana kadar inen her şey ÇÖPE gidip baştan
  // başlıyordu (kullanıcının Network sekmesinde 3 bağlantı, sonuncusu 3,5 MB).
  // Çözüm: init uçuştayken zorunlu olmayan yeniden bağlanmayı ERTELE; init
  // bitince tek seferde bağlan — o zaman yalnız YENİ koleksiyonlar istenir.
  private initPending = new Set<string>();
  private pendingReconnect = false;
  private initGuardTimer: ReturnType<typeof setTimeout> | null = null;
  /** init olayı hiç gelmezse ertelemeyi sonsuza kilitlemeyecek emniyet süresi. */
  private static readonly INIT_GUARD_MS = 60_000;

  getDocs(coll: string): Array<{ id: string; data: Record<string, unknown> }> {
    const m = this.cache.get(coll);
    if (!m) return [];
    return Array.from(m.entries()).map(([id, data]) => ({ id, data }));
  }

  /** Tek dokümanın önbellek kopyası (yoksa undefined) — iyimser yazma geri
   *  alması (P4) yazmadan ÖNCEKİ hali saklamak için kullanır. */
  getDoc(coll: string, id: string): Record<string, unknown> | undefined {
    const d = this.cache.get(coll)?.get(id);
    return d ? { ...d } : undefined;
  }

  isReady(coll: string): boolean { return this.ready.has(coll); }

  subscribe(coll: string, listener: CollListener): () => void {
    let set = this.listeners.get(coll);
    if (!set) { set = new Set(); this.listeners.set(coll, set); }
    set.add(listener);
    if (this.ready.has(coll)) queueMicrotask(listener);
    this.scheduleReconnect(false);
    return () => {
      set?.delete(listener);
      if (set && set.size === 0) this.listeners.delete(coll);
      // Keep cache; lazily reconnect with the smaller set later.
      this.scheduleReconnect(false);
    };
  }

  /** Reconnect the SSE channel when the subscribed-collection set changed. */
  private scheduleReconnect(force: boolean): void {
    // İlk yükleme uçuştaysa bağlantıyı YIKMA — inen veriyi çöpe atar (bkz.
    // initPending). Yeni abonelikler init bitince tek seferde eklenir.
    // force (hata sonrası kurtarma) bu korumayı aşar: orada zaten bağlantı ölü.
    if (!force && this.initPending.size > 0) { this.pendingReconnect = true; return; }
    if (this.reconnectTimer) clearTimeout(this.reconnectTimer);
    // 400ms debounce: uygulama açılışında ~33 koleksiyon dinleyicisi kademeli
    // kaydoluyor; kısa debounce SSE'yi 2-3 kez açıp kapatıp geçici 503'lere
    // yol açıyordu. Daha uzun debounce ilk patlamayı TEK bağlantıda toplar.
    this.reconnectTimer = setTimeout(() => void this.connect(force), 400);
  }

  private sessionReady = false;

  /** SSE öncesi httpOnly oturum çerezini kur — token URL'de taşınmaz (#8). */
  private async ensureSession(): Promise<boolean> {
    if (this.sessionReady) return true;
    try {
      const token = await getToken();
      const res = await fetch('/api/db/session', {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ idToken: token }),
        credentials: 'same-origin',
      });
      this.sessionReady = res.ok;
      return res.ok;
    } catch { return false; }
  }

  private async connect(force: boolean): Promise<void> {
    const colls = Array.from(this.listeners.keys()).sort().join(',');
    if (!colls) { this.es?.close(); this.es = null; this.connectedColls = ''; return; }
    if (!force && colls === this.connectedColls && this.es && this.es.readyState !== EventSource.CLOSED) return;
    // Önce oturum çerezini kur; başarısızsa eski token-query yoluna düş.
    const haveSession = await this.ensureSession();
    this.es?.close();
    this.connectedColls = colls;
    // Artımlı init: yalnız önbellekte OLMAYAN koleksiyonlar için tam veri iste.
    // Abone kümesi her değiştiğinde yeniden bağlanıyoruz; bu olmadan sunucu her
    // seferinde TÜM koleksiyonları baştan gönderiyordu, yani bir sekmeye geçip
    // tek koleksiyon eklemek o ana kadarki her şeyi yeniden indiriyordu.
    // force=true (hata sonrası yeniden bağlanma) durumunda hepsini iste —
    // bağlantı kopukken kaçırdığımız değişiklikler ancak böyle yakalanır.
    //
    // DİKKAT — aboneliği BIRAKILAN koleksiyon `ready`'den düşürülmeli. Abone
    // olmadığımız sürece sunucu o koleksiyonun `change` olaylarını göndermez;
    // önbellek sessizce bayatlar. `ready`'de kalırsa tekrar abone olunduğunda
    // init istenmez ve o aradaki değişiklikler KALICI OLARAK kaybolur.
    // (Sekme kapılı koleksiyonlar — bankAccounts, masraflar, timeAttendance,
    // warehouseBins, rmaRequests, vergiTakvimi, auditLog, webhookConfigs —
    // sekmeden çıkınca gerçekten abonelikten düşüyor.)
    const aktif = new Set(colls.split(','));
    for (const c of Array.from(this.ready)) if (!aktif.has(c)) this.ready.delete(c);

    const need = force
      ? colls.split(',')
      : colls.split(',').filter(c => !this.ready.has(c));
    // Tümü isteniyorsa '*' gönder. Sorgu dizesi IIS'in maxQueryString sınırına
    // (varsayılan 2048 bayt) yaklaşmasın: koleksiyon listesini iki kez taşımak
    // ilk bağlantıda dizeyi ikiye katlıyordu.
    const initParam = need.length === aktif.size ? '*' : need.join(',');
    let url = `/api/db/stream?colls=${encodeURIComponent(colls)}&init=${encodeURIComponent(initParam)}`;
    if (!haveSession) {
      let token: string;
      try { token = await getToken(); } catch { this.retryLater(); return; }
      url += `&token=${encodeURIComponent(token)}`;
    }
    // Bu bağlantıda init BEKLENEN koleksiyonlar — hepsi gelene kadar bağlantı
    // yıkılmaz (scheduleReconnect erteler). Emniyet süresi, init olayı hiç
    // gelmezse ertelemeyi kilitli bırakmasın diye.
    this.initPending = new Set(need);
    if (this.initGuardTimer) clearTimeout(this.initGuardTimer);
    if (this.initPending.size > 0) {
      this.initGuardTimer = setTimeout(() => {
        this.initPending.clear();
        this.flushPendingReconnect();
      }, StreamManager.INIT_GUARD_MS);
    }

    const es = new EventSource(url, { withCredentials: true });
    es.addEventListener('open', () => { this.ardArdaHata = 0; });
    this.es = es;
    es.addEventListener('init', ev => {
      this.retryDelay = 1000;
      const { coll, docs } = JSON.parse((ev as MessageEvent).data) as { coll: string; docs: Array<{ id: string; data: unknown }> };
      const m = new Map<string, Record<string, unknown>>();
      for (const d of docs) m.set(d.id, reviveTimestamps(d.data) as Record<string, unknown>);
      this.cache.set(coll, m);
      this.ready.add(coll);
      this.beklemedenDus(coll);
      this.notify(coll);
    });
    // Reddedilen koleksiyonlar için ilk veri gelmez: yalnız beklemeden düşülür; önbellek, `ready` ve dinleyiciler değişmez.
    es.addEventListener('yetkisiz', ev => {
      let adlar: unknown;
      try { adlar = JSON.parse((ev as MessageEvent).data); } catch { return; }
      if (!Array.isArray(adlar)) return;
      for (const ad of adlar) if (typeof ad === 'string') this.beklemedenDus(ad);
    });
    es.addEventListener('change', ev => {
      const { coll, type, id, data } = JSON.parse((ev as MessageEvent).data) as { coll: string; type: string; id: string; data?: unknown };
      let m = this.cache.get(coll);
      if (!m) { m = new Map(); this.cache.set(coll, m); }
      if (type === 'delete') m.delete(id);
      else m.set(id, reviveTimestamps(data) as Record<string, unknown>);
      this.notify(coll);
    });
    es.onerror = () => {
      es.close();
      // Oturum çerezi süresi dolmuş olabilir — yeniden bağlanmadan önce tazele.
      this.sessionReady = false;
      if (this.es === es) { this.es = null; this.connectedColls = ''; this.retryLater(); }
    };
  }

  /** Bu koleksiyon için artık ilk veri beklenmiyor. Hepsi tamamlandıysa ertelenen yeniden bağlanmayı işle. */
  private beklemedenDus(coll: string): void {
    if (this.initPending.delete(coll) && this.initPending.size === 0) {
      if (this.initGuardTimer) { clearTimeout(this.initGuardTimer); this.initGuardTimer = null; }
      this.flushPendingReconnect();
    }
  }

  /** init tamamlandı — bu sırada biriken abonelik değişimi varsa şimdi bağlan. */
  private flushPendingReconnect(): void {
    if (!this.pendingReconnect) return;
    this.pendingReconnect = false;
    this.scheduleReconnect(false);
  }

  private retryLater(): void {
    // Bağlantı öldü: bekleyen init'ler asla gelmeyecek, koruma temizlenmeli —
    // yoksa scheduleReconnect sonsuza kadar erteler ve veri hiç gelmez.
    this.initPending.clear();
    this.pendingReconnect = false;
    if (this.initGuardTimer) { clearTimeout(this.initGuardTimer); this.initGuardTimer = null; }
    if (this.reconnectTimer) clearTimeout(this.reconnectTimer);
    this.reconnectTimer = setTimeout(() => void this.connect(true), this.retryDelay);
    this.retryDelay = Math.min(this.retryDelay * 2, 30000);

    // KALICI KOPMAYI BILDIR: tek bir kopma normaldir (ag dalgalanmasi) ve
    // sessizce yeniden baglanmak dogru. Ama ust uste basarisizlik, veri
    // akisinin gercekten oldugu anlamina gelir — bu durumda uygulama sonsuza
    // kadar BAYAT veri gosterir ve eskiden bunun hicbir izi kalmazdi.
    this.ardArdaHata = (this.ardArdaHata ?? 0) + 1;
    if (this.ardArdaHata === 4) {
      reportSilentError('sse-stream-down',
        `Veri akisi ${this.ardArdaHata} kez ust uste koptu — ekrandaki veriler bayat olabilir.`,
        undefined, { retryDelayMs: this.retryDelay });
    }
  }

  /** Apply a local write immediately so UI updates without waiting for SSE. */
  applyLocal(coll: string, type: 'set' | 'merge' | 'delete', id: string, data?: Record<string, unknown>): void {
    const m = this.cache.get(coll);
    if (!m) return; // nobody is listening to this collection
    if (type === 'delete') m.delete(id);
    else if (type === 'merge') m.set(id, { ...(m.get(id) ?? {}), ...(reviveTimestamps(data) as Record<string, unknown>) });
    else m.set(id, reviveTimestamps(data) as Record<string, unknown>);
    this.notify(coll);
  }

  private notify(coll: string): void {
    this.listeners.get(coll)?.forEach(l => { try { l(); } catch (e) { console.error('[dbClient listener]', e); } });
  }

  /** Logout/kullanıcı değişiminde belleği temizle — önceki kiracının verisi kalmasın. */
  reset(): void {
    try { this.es?.close(); } catch { /* ignore */ }
    if (this.reconnectTimer) { clearTimeout(this.reconnectTimer); this.reconnectTimer = null; }
    // İlk yükleme koruması da sıfırlanmalı — kalırsa yeni oturumda
    // scheduleReconnect sonsuza kadar erteler ve hiç veri gelmez.
    if (this.initGuardTimer) { clearTimeout(this.initGuardTimer); this.initGuardTimer = null; }
    this.initPending.clear();
    this.pendingReconnect = false;
    this.es = null;
    this.connectedColls = '';
    this.sessionReady = false;
    this.cache.clear();
    this.ready.clear();
    // Dinleyicileri uyandır ki boş cache'i yansıtsınlar.
    for (const coll of this.listeners.keys()) this.notify(coll);
  }
}

const stream = new StreamManager();

/** Bir koleksiyonun İLK SSE anlık görüntüsü tam geldi mi? (StreamManager.ready).
 *  `onSnapshot` abone olur olmaz callback'i BOŞ diziyle bile tetikler — akış
 *  büyük bir koleksiyonu (yüzlerce/binlerce doküman) kademeli akıtırken bu
 *  arada okunan TOPLAM/SAYIM gibi türetilmiş değerler yanlış-ama-sessiz bir
 *  ARA DEĞER olur (2026-08-11'de Panel'deki "Toplam Gelir" kartının her
 *  bakışta farklı rakam göstermesiyle bulundu — SSE hâlâ akarken toplanıyordu).
 *  KPI/toplam gösteren bileşenler bunu kullanıp veri tam gelene kadar
 *  yükleniyor durumu göstermeli, kısmi toplamı nihai sonuç gibi sunmamalı. */
export function isCollectionReady(coll: string): boolean {
  return stream.isReady(coll);
}

/** Oturum kapanışında SSE bağlantısını kapatır ve önbelleği temizler. */
export function resetStream(): void { stream.reset(); }

// ── Public read/subscribe API ───────────────────────────────────────────────

type Unsubscribe = () => void;

export function onSnapshot(target: CollectionReference | Query, next: (snap: QuerySnapshot) => void, error?: (e: Error) => void): Unsubscribe;
export function onSnapshot(target: DocumentReference, next: (snap: DocumentSnapshot) => void, error?: (e: Error) => void): Unsubscribe;
export function onSnapshot(
  target: CollectionReference | Query | DocumentReference,
  next: ((snap: DocumentSnapshot) => void) | ((snap: QuerySnapshot) => void),
  error?: (e: Error) => void,
): Unsubscribe {
  try {
    if ((target as DocumentReference).type === 'doc') {
      const ref = target as DocumentReference;
      return stream.subscribe(ref.coll, () => {
        const found = stream.getDocs(ref.coll).find(d => d.id === ref.id);
        (next as (s: DocumentSnapshot) => void)(makeDocSnap(ref.coll, ref.id, found?.data));
      });
    }
    const coll = (target as Query).type === 'query' ? (target as Query).coll : (target as CollectionReference).path;
    const constraints = (target as Query).type === 'query' ? (target as Query).constraints : [];
    return stream.subscribe(coll, () => {
      const docs = applyConstraints(stream.getDocs(coll), constraints);
      (next as (s: QuerySnapshot) => void)(makeQuerySnap(coll, docs));
    });
  } catch (e) {
    // Geri cagri VERILMEMISSE hata eskiden tamamen yutuluyordu: ekran "kayit
    // yok" gosterir, kullanici da gelistirici de sorunu HIC gormezdi. 234
    // onSnapshot cagrisinin 87'sinde geri cagri yok (2026-08-18 taramasi).
    // Artik en kotu ihtimalle merkezi kanala dusuyor ve Operasyon Bekcisi'nin
    // client_errors kontrolune yansiyor.
    if (error) error(e as Error);
    else {
      const coll = (target as Query).type === 'query'
        ? (target as Query).coll
        : ((target as DocumentReference).coll ?? (target as CollectionReference).path);
      reportSilentError('firestore-listener', (e as Error).message, (e as Error).stack, { coll });
    }
    return () => {};
  }
}

export async function getDoc(ref: DocumentReference): Promise<DocumentSnapshot> {
  try {
    const res = await api('GET', `${encodeURIComponent(ref.coll)}/${encodeURIComponent(ref.id)}`);
    return makeDocSnap(ref.coll, ref.id, reviveTimestamps(res.data) as Record<string, unknown>);
  } catch (e) {
    // «Kayıt yok» = sunucunun 404'ü (durum kodu); ileti alt dizisi DEĞİL — uid'si «404» içeren 500 kayıt yok sayılmasın (R2′).
    if (e instanceof DbIstekHatasi && e.status === 404) return makeDocSnap(ref.coll, ref.id, undefined);
    throw e;
  }
}

export async function getDocs(target: CollectionReference | Query): Promise<QuerySnapshot> {
  const coll = (target as Query).type === 'query' ? (target as Query).coll : (target as CollectionReference).path;
  const constraints = (target as Query).type === 'query' ? (target as Query).constraints : [];
  const res = await api('GET', encodeURIComponent(coll));
  const docs = ((res.docs as Array<{ id: string; data: unknown }>) ?? [])
    .map(d => ({ id: d.id, data: reviveTimestamps(d.data) as Record<string, unknown> }));
  return makeQuerySnap(coll, applyConstraints(docs, constraints));
}

// ── Public write API ────────────────────────────────────────────────────────

export async function addDoc(coll: CollectionReference, data: DocData): Promise<DocumentReference> {
  const res = await api('POST', encodeURIComponent(coll.path), data);
  const id = res.id as string;
  stream.applyLocal(coll.path, 'set', id, (res.data as Record<string, unknown>) ?? data);
  return { type: 'doc', coll: coll.path, id, path: `${coll.path}/${id}` };
}

/**
 * İyimser yazmanın GERİ ALINMASI (2026-08-22 denetim bulgusu P4→CONFIRMED).
 *
 * setDoc/updateDoc önce yerel önbelleğe yazar (UI anında tepki versin diye),
 * sonra API'yi çağırır. Eskiden API hatasında (403 RBAC, ağ kopması, 500)
 * iyimser değer önbellekte KALIYORDU: kullanıcı kaydedilmemiş veriyi
 * "kaydedildi" olarak görüyor, sayfa yenilenene/SSE tam kare gelene kadar
 * yalan sürüyordu. Artık hata anında yazmadan önceki hal geri konur ve hata
 * çağırana fırlatılır (çağıranların catch/toast akışı zaten var).
 */
export async function setDoc(ref: DocumentReference, data: DocData, opts?: { merge?: boolean }): Promise<void> {
  const onceki = stream.getDoc(ref.coll, ref.id);
  stream.applyLocal(ref.coll, opts?.merge ? 'merge' : 'set', ref.id, data);
  try {
    const res = await api('PUT', `${encodeURIComponent(ref.coll)}/${encodeURIComponent(ref.id)}?merge=${opts?.merge ? '1' : '0'}`, data);
    stream.applyLocal(ref.coll, opts?.merge ? 'merge' : 'set', ref.id, (res.data as Record<string, unknown>) ?? data);
  } catch (e) {
    if (onceki) stream.applyLocal(ref.coll, 'set', ref.id, onceki);
    else stream.applyLocal(ref.coll, 'delete', ref.id);
    throw e;
  }
}

export async function updateDoc(ref: DocumentReference, data: DocData): Promise<void> {
  // Optimistic: UI sunucu yanıtını beklemeden güncellenir (toggle'lar anında
  // tepki verir); yanıt gelince sunucunun birleştirdiği nihai veri yazılır.
  const onceki = stream.getDoc(ref.coll, ref.id);
  stream.applyLocal(ref.coll, 'merge', ref.id, data);
  try {
    const res = await api('PATCH', `${encodeURIComponent(ref.coll)}/${encodeURIComponent(ref.id)}`, data);
    stream.applyLocal(ref.coll, 'set', ref.id, (res.data as Record<string, unknown>) ?? data);
  } catch (e) {
    if (onceki) stream.applyLocal(ref.coll, 'set', ref.id, onceki);
    else stream.applyLocal(ref.coll, 'delete', ref.id);
    throw e;
  }
}

export async function deleteDoc(ref: DocumentReference): Promise<void> {
  await api('DELETE', `${encodeURIComponent(ref.coll)}/${encodeURIComponent(ref.id)}`);
  stream.applyLocal(ref.coll, 'delete', ref.id);
}

// ── Batch & transaction (emulated, sequential — NOT atomic) ─────────────────

interface BatchOp { kind: 'set' | 'update' | 'delete'; ref: DocumentReference; data?: DocData; opts?: { merge?: boolean } }

export function writeBatch(_db: unknown): {
  set: (ref: DocumentReference, data: DocData, opts?: { merge?: boolean }) => void;
  update: (ref: DocumentReference, data: DocData) => void;
  delete: (ref: DocumentReference) => void;
  commit: () => Promise<void>;
} {
  const ops: BatchOp[] = [];
  return {
    set: (ref, data, opts) => ops.push({ kind: 'set', ref, data, opts }),
    update: (ref, data) => ops.push({ kind: 'update', ref, data }),
    delete: ref => ops.push({ kind: 'delete', ref }),
    commit: async () => {
      for (const op of ops) {
        if (op.kind === 'set') await setDoc(op.ref, op.data as DocData, op.opts);
        else if (op.kind === 'update') await updateDoc(op.ref, op.data as DocData);
        else await deleteDoc(op.ref);
      }
    },
  };
}

export async function runTransaction<T>(
  _db: unknown,
  fn: (tx: {
    get: (ref: DocumentReference) => Promise<DocumentSnapshot>;
    set: (ref: DocumentReference, data: DocData, opts?: { merge?: boolean }) => void;
    update: (ref: DocumentReference, data: DocData) => void;
    delete: (ref: DocumentReference) => void;
  }) => Promise<T>,
): Promise<T> {
  const ops: BatchOp[] = [];
  const tx = {
    get: (ref: DocumentReference) => getDoc(ref),
    set: (ref: DocumentReference, data: DocData, opts?: { merge?: boolean }) => { ops.push({ kind: 'set', ref, data, opts }); },
    update: (ref: DocumentReference, data: DocData) => { ops.push({ kind: 'update', ref, data }); },
    delete: (ref: DocumentReference) => { ops.push({ kind: 'delete', ref }); },
  };
  const result = await fn(tx);
  for (const op of ops) {
    if (op.kind === 'set') await setDoc(op.ref, op.data as DocData, op.opts);
    else if (op.kind === 'update') await updateDoc(op.ref, op.data as DocData);
    else await deleteDoc(op.ref);
  }
  return result;
}
