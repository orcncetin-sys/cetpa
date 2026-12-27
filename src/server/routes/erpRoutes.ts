/**
 * erpRoutes.ts - Mikro DISI ERP koprulerinin uclari (13 rota).
 *
 *   Parasut  (4) - bulut on muhasebe; Mikro'ya alternatif, GERCEK entegrasyon
 *   Logo     (4) - Tiger/Go; su an STUB (gercek REST spec bekliyor)
 *   SAP      (5) - Business One Service Layer; status GERCEK, digerleri stub
 *
 * NEDEN TEK DOSYA: ucu de ayni isi yapar (dis ERP'den stok/cari cek, siparis/
 * fatura gonder), ayni ara katman zincirini ve ayni baglam alanlarini
 * paylasir. Dynamics ayri dosyada cunku o gercek bir OAuth2 akisi ve kendi
 * token onbellegi var; bu ucunun boyle bir yuku yok.
 *
 * server.ts'ten AYRILDI (2026-08-26). Onceki rota gruplariyla AYNI desen:
 * bagimliliklar ACIK baglam nesnesiyle gecer, `import` DEGIL - server.ts bu
 * modulu import ettigi icin ters yonde import DONGU olurdu.
 *
 * ARA KATMAN ZINCIRI: cagri server.ts'te digerleriyle AYNI noktada
 * (express.json + apiLimiter'dan SONRA). Yukari alinirsa bu 13 rotanin TUM
 * POST'lari req.body'siz kalir - 2026-08-24'te mikroRoutes'ta tam bu oldu.
 */
import type { Express, Request, RequestHandler, Response } from 'express';
import type { AdminDbLike, AdminDocRef, AdminQuerySnapshot, DocDaralt } from '../adminDbTypes.js';
import { isimAnahtari, firmaAnahtari } from '../../lib/isimAnahtari.js';
import { yaziciyiIstegeBagla } from '../bakimKilidi.js';
import { guvenliIstek, DisIstekHatasi } from '../guvenliDisIstek.js';
import { disIstekIletisi } from '../disIstekIletisi.js';

/** Parasut API kok adresi. Kod icinde SABIT - istemciden gelmez, dolayisiyla
 *  SSRF yuzeyi yok (2026-08-25 denetiminde bu ACIKCA dogrulandi). */
const PARASUT_BASE = 'https://api.parasut.com';

/** server.ts'ten ihtiyac duyulan HER SEY - acik liste. */
export interface ErpRouteCtx {
  /** Bakım kilidi / yazıcı kaydı (bakimKilidi.ts). server.ts'te sonradan atanan `let` — GETTER; lokal Firestore fallback'ta yok. */
  getPgPool?: () => any;
  getAdminDb: () => AdminDbLike;
  requireAuth: any;
  /** Yalnız iç personel (server.ts requireStaff) — entegrasyon durum uçları için (2026-10-02). */
  requireStaff: any;
  /** Koleksiyon kuralı kapısı (server.ts requireCollectionAccess) — Paraşüt fatura ucu (2026-10-17, iç rol daraltma P1).
   *  Kapı ortak tablodan sorulur (src/lib/entegrasyonUcKapilari.ts). */
  requireCollectionAccess: (coll: string, op: 'read' | 'write') => RequestHandler;
  requireMfaVerified: any;
  requireAdmin: any;
  reqActor: (req: Request) => { uid: string; email: string };
  reqCompanyId: (req: Request) => Promise<string>;
  writeAuditLog: (...a: any[]) => Promise<unknown>;
  writeSyncLog: (...a: any[]) => Promise<unknown>;
  pgServerTimestamp: () => any;
  tenantSnap: (coll: string, cid: string, daralt?: DocDaralt) => Promise<AdminQuerySnapshot>;
  /** Parasut kimlik bilgileri - env ya da settings/parasut. */
  getParasutCreds: () => Promise<any>;
  getParasutToken: (creds: any) => Promise<string>;
  parasutGetAll: (creds: any, resource: string, params?: string) => Promise<Record<string, unknown>[]>;
  getLogoCreds: () => Promise<any>;
  getSAPSession: () => Promise<string | null>;
  getSAPCredsFromFirestore: () => Promise<any>;
}

export function erpRoutes(app: Express, C: ErpRouteCtx): void {
  // ── Parasut - bulut on muhasebe (GERCEK entegrasyon) (4 rota) 
  app.get('/api/parasut/status', C.requireAuth, C.requireStaff, async (_req: Request, res: Response) => {
    const creds = await C.getParasutCreds();
    if (!creds) return res.json({ configured: false, connected: false, message: 'Paraşüt yapılandırılmamış.' });
    try {
      await C.getParasutToken(creds);
      res.json({ configured: true, connected: true, message: 'Paraşüt bağlantısı başarılı.' });
    } catch (e) {
      res.json({ configured: true, connected: false, error: (e as Error).message });
    }
  });

  app.post('/api/parasut/import/cari', C.requireAuth, C.requireMfaVerified, C.requireAdmin, async (req: Request, res: Response) => {
    { const kilit = await yaziciyiIstegeBagla(C.getPgPool?.(), `parasut-import-cari:${Date.now().toString(36)}`, res); if (kilit) return res.status(423).json({ success: false, error: `Bakım kilidi: ${kilit.aciklama} (${kilit.baslangic}) — veri bakımı bitince tekrar deneyin.` }); }   // lead yazıcısı: bakım scripti bunun bitmesini bekler (bakimKilidi.ts)
    const creds = await C.getParasutCreds();
    if (!creds) return res.status(503).json({ success: false, notConfigured: true });
    if (!C.getAdminDb()) return res.status(503).json({ success: false, error: 'DB yok.' });
    // Kiracı = reqCompanyId, ham uid DEĞİL (gerekçe: reqCompanyId tanımı).
    const companyId = await C.reqCompanyId(req);
    const t0 = Date.now();
    try {
      const contacts = await C.parasutGetAll(creds, 'contacts');
      // KİRACI SINIRI: Mikro cari import'unda bulunan sınıfın aynısı.
      const leadSnap = await C.tenantSnap('leads', companyId);
      const byParasutId = new Map<string, AdminDocRef>();
      const byVkn = new Map<string, AdminDocRef>();
      const byName = new Map<string, AdminDocRef>();
      const normalizeVknP = (v?: string) => (v || '').replace(/\D/g, '');
      for (const d of leadSnap.docs) {
        const data = d.data();
        const dc = (data.companyId as string | undefined) || '';
        if (dc && dc !== companyId) continue;
        const pid = (data.parasutId as string) || '';
        if (pid) byParasutId.set(pid, d.ref);
        const vkn = normalizeVknP((data.taxId as string) || (data.taxNo as string));
        if (vkn && !byVkn.has(vkn)) byVkn.set(vkn, d.ref);
        const nameKey = firmaAnahtari(data);
        if (nameKey && !byName.has(nameKey)) byName.set(nameKey, d.ref);
      }
      let created = 0, updated = 0;
      let batch = C.getAdminDb().batch(); let ops = 0;
      const flush = async () => { if (ops > 0) { await batch.commit(); batch = C.getAdminDb()!.batch(); ops = 0; } };
      for (const c of contacts) {
        const a = (c.attributes as Record<string, unknown>) || {};
        const pid = String(c.id);
        const fields = {
          name: (a.name as string) || pid,
          company: (a.name as string) || '',
          email: (a.email as string) || '',
          phone: (a.phone as string) || '',
          taxId: (a.tax_number as string) || '',
          taxOffice: (a.tax_office as string) || '',
          address: (a.address as string) || '',
          city: (a.city as string) || '',
          balance: Number(a.balance ?? 0),
          type: a.account_type === 'supplier' ? 'Supplier' : 'Customer',
          parasutId: pid, source: 'parasut', mikroSynced: false,
          updatedAt: C.pgServerTimestamp(),
          companyId, // güncellemede de etiketle (self-heal, Mikro ile aynı desen)
        };
        // Oncelik: parasutId -> VKN -> case-insensitive isim (ayni mikro/import/cari
        // fix'i - manuel olusturulmus leads'in parasutId'si olmaz).
        const vkn = normalizeVknP(fields.taxId);
        const nameKey = isimAnahtari(fields.name);
        const ref = byParasutId.get(pid)
          || (vkn ? byVkn.get(vkn) : undefined)
          || (nameKey ? byName.get(nameKey) : undefined);
        if (ref) { const { source: _kokeniKoru, ...guncelle } = fields; void _kokeniKoru; batch.update(ref, guncelle); updated++; }   // kökeni (source) ezme — bkz. mikroRoutes cari import notu
        else {
          const newRef = C.getAdminDb().collection('leads').doc();
          batch.set(newRef, { ...fields, status: 'Active', createdAt: C.pgServerTimestamp() });
          byParasutId.set(pid, newRef);
          created++;
        }
        if (++ops >= 400) await flush();
      }
      await flush();
      await C.writeAuditLog(C.reqActor(req), 'Paraşüt Cari İçe Aktarma', `${created} yeni / ${updated} güncel`);
      res.json({ success: true, created, updated, total: contacts.length, duration: Date.now() - t0 });
    } catch (e) { res.status(500).json({ success: false, error: (e as Error).message }); }
  });

  app.post('/api/parasut/import/stok', C.requireAuth, C.requireMfaVerified, C.requireAdmin, async (req: Request, res: Response) => {
    const creds = await C.getParasutCreds();
    if (!creds) return res.status(503).json({ success: false, notConfigured: true });
    if (!C.getAdminDb()) return res.status(503).json({ success: false, error: 'DB yok.' });
    // Kiracı = reqCompanyId, ham uid DEĞİL (gerekçe: reqCompanyId tanımı).
    const companyId = await C.reqCompanyId(req);
    const t0 = Date.now();
    try {
      const products = await C.parasutGetAll(creds, 'products');
      // KİRACI SINIRI: fiyat/barkod/BOM import'unda bulunan sınıfın aynısı —
      // filtre yoktu. EAN barkod gibi SKU'lar farklı kiracılar arasında DOĞAL
      // olarak çakışabilir (aynı fiziksel ürünü satan iki toptancı); bu uç ise
      // name/unit/vatRate/stockLevel/price/prices'ın HEPSİNİ güncelliyordu —
      // barkod/fiyattan daha geniş bir etki alanı.
      const invSnap = await C.tenantSnap('inventory', companyId);
      const bySku = new Map<string, AdminDocRef>();
      for (const d of invSnap.docs) {
        const veri = d.data() as Record<string, unknown>;
        const dc = (veri.companyId as string | undefined) || '';
        if (dc && dc !== companyId) continue;
        const sku = ((veri.sku as string) || '').trim();
        if (sku && !bySku.has(sku)) bySku.set(sku, d.ref);
      }
      let created = 0, updated = 0;
      let batch = C.getAdminDb().batch(); let ops = 0;
      const flush = async () => { if (ops > 0) { await batch.commit(); batch = C.getAdminDb()!.batch(); ops = 0; } };
      for (const p of products) {
        const a = (p.attributes as Record<string, unknown>) || {};
        const sku = ((a.code as string) || String(p.id)).trim();
        // ALAN YOKSA DOKUNMA (2026-09-04 denetimi) — crons.ts'teki Mikro senkronunda
        // çözülmüş desenin aynısı. Eskiden `?? 0` / `?? 20` vardı: Paraşüt yanıtında
        // fiyat/stok/KDV alanı gelmediğinde `batch.update` MEVCUT envanter kaydını
        // 0 TL fiyat ve 0 stokla eziyordu. Dış sistemde alan yoksa değer 0 değil,
        // BİLİNMİYOR'dur (CLAUDE.md: "sayısal alanda ?? 0 YASAK").
        const sayiVeya = (v: unknown): number | null => {
          if (v == null || v === '') return null;
          const n = Number(v);
          return Number.isFinite(n) ? n : null;
        };
        const listPrice = sayiVeya(a.list_price);
        const stokAdet  = sayiVeya(a.stock_count ?? a.inventory_level);
        const kdv       = sayiVeya(a.vat_rate);
        const fields = {
          name: (a.name as string) || sku,
          unit: (a.unit as string) || 'ADET',
          ...(kdv !== null ? { vatRate: kdv } : {}),
          ...(stokAdet !== null ? { stockLevel: stokAdet } : {}),
          ...(listPrice !== null ? {
            price: listPrice,
            prices: { 'Retail': listPrice, 'B2B Standard': listPrice, 'B2B Premium': listPrice, 'Dealer': listPrice },
          } : {}),
          parasutId: String(p.id), source: 'parasut',
          updatedAt: C.pgServerTimestamp(),
          companyId, // güncellemede de etiketle (self-heal)
        };
        const ref = bySku.get(sku);
        if (ref) { const { source: _kokeniKoru, ...guncelle } = fields; void _kokeniKoru; batch.update(ref, guncelle); updated++; }   // kökeni (source) ezme — bkz. mikroRoutes cari import notu
        else { batch.set(C.getAdminDb().collection('inventory').doc(), { ...fields, sku, category: 'Genel', lowStockThreshold: 5, costPrice: 0, createdAt: C.pgServerTimestamp() }); created++; }
        if (++ops >= 400) await flush();
      }
      await flush();
      await C.writeAuditLog(C.reqActor(req), 'Paraşüt Stok İçe Aktarma', `${created} yeni / ${updated} güncel (fiyat dahil)`);
      res.json({ success: true, created, updated, total: products.length, duration: Date.now() - t0 });
    } catch (e) { res.status(500).json({ success: false, error: (e as Error).message }); }
  });

  // requireStaff (2026-10-02): sipariş gövdesi İSTEMCİDEN gelir — dış rol (B2B / Bayi) bu uçla firmanın Paraşüt hesabında
  // keyfi müşteri / tutarla satış faturası açabiliyordu (Mikro ve Luca fatura uçlarıyla aynı kapı).
  // Rol kapısı (2026-10-17, iç rol daraltma P1 / K3): `requireStaff`'ın yerine `invoices` yazma — resmî belge muhasebenindir
  // (İ5; LUCA fatura ucunun kardeşi). Kural dış rolü içermez. İstemcide çağıranı yok (ölçüldü: ParasutSyncPanel yalnız durum +
  // iki içe aktarma ucunu çağırır).
  app.post('/api/parasut/fatura', C.requireAuth, C.requireMfaVerified, C.requireCollectionAccess('invoices', 'write'), async (req: Request, res: Response) => {
    const creds = await C.getParasutCreds();
    if (!creds) return res.status(503).json({ success: false, notConfigured: true });
    const { order } = req.body as { order: Record<string, unknown> };
    if (!order) return res.status(400).json({ success: false, error: 'order zorunlu.' });
    const t0 = Date.now();
    try {
      const token = await C.getParasutToken(creds);
      const payload = {
        data: {
          type: 'sales_invoices',
          attributes: {
            item_type: 'invoice',
            description: (order.customerName as string) || '',
            issue_date: new Date().toISOString().slice(0, 10),
            currency: 'TRL',
          },
          ...(order.parasutContactId ? { relationships: { contact: { data: { id: String(order.parasutContactId), type: 'contacts' } } } } : {}),
        },
      };
      const r = await fetch(`${PARASUT_BASE}/v4/${creds.companyId}/sales_invoices`, {
        method: 'POST', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = await r.json().catch(() => ({}));
      const success = r.ok;
      await C.writeSyncLog('ParasutFatura', 'order', String(order.id ?? 'unknown'), success, null, success ? null : `HTTP ${r.status}`, Date.now() - t0, C.reqActor(req));
      res.json({ success, data, duration: Date.now() - t0 });
    } catch (e) { res.status(500).json({ success: false, error: (e as Error).message }); }
  });

  // ── Logo Tiger/Go - STUB (gercek REST spec bekliyor) (4 rota) 
  // requireAuth + requireStaff (2026-10-02): durum uçları kimliksizdi — internetteki herkes saklı kimlik bilgisiyle dış çağrı tetikleyip ayar türevi bilgi alıyordu.
  app.get('/api/logo/status', C.requireAuth, C.requireStaff, async (_req: Request, res: Response) => {
    const creds = await C.getLogoCreds();
    const configured = !!creds;
    if (!configured) return res.json({ configured: false, connected: false });
    try {
      // TODO: implement real Logo Tiger auth check (e.g. GET /api/v1/firms)
      // const r = await fetch(`${process.env.LOGO_API_URL}/api/v1/firms`, {
      //   headers: { 'X-Logo-ApiKey': process.env.LOGO_API_KEY },
      // });
      // const ok = r.ok;
      // return res.json({ configured: true, connected: ok, error: ok ? undefined : `HTTP ${r.status}` });
      return res.json({ configured: true, connected: false, error: 'Logo adapter not yet implemented — set LOGO_API_URL, LOGO_API_KEY, LOGO_FIRM_NO and build the adapter.' });
    } catch (err) {
      return res.json({ configured: true, connected: false, error: String(err) });
    }
  });

  app.post('/api/logo/import/stok', C.requireAuth, C.requireMfaVerified, async (_req: Request, res: Response) => {
    if (!(await C.getLogoCreds())) return res.json({ success: false, notConfigured: true, created: 0, updated: 0, errors: 0 });
    // TODO: Logo REST'ten stok çek, inventory'ye upsert.
    // ⚠️ TENANT: her yazıma companyId ekle (reqCompanyId(req), create+update). Mikro/Paraşüt deseni.
    return res.json({ success: false, notImplemented: true, created: 0, updated: 0, errors: 0, error: 'Logo stok import not yet implemented.' });
  });

  app.post('/api/logo/import/cari', C.requireAuth, C.requireMfaVerified, async (_req: Request, res: Response) => {
    if (!(await C.getLogoCreds())) return res.json({ success: false, notConfigured: true, created: 0, updated: 0, errors: 0 });
    // TODO: Logo REST'ten cari çek, leads'e upsert.
    // ⚠️ TENANT: her yazıma companyId ekle (reqCompanyId(req), create+update). Mikro/Paraşüt deseni.
    return res.json({ success: false, notImplemented: true, created: 0, updated: 0, errors: 0, error: 'Logo cari import not yet implemented.' });
  });

  app.post('/api/logo/export/siparis', C.requireAuth, C.requireMfaVerified, async (req: Request, res: Response) => {
    const { orderId } = req.body as { orderId?: string };
    if (!orderId) return res.status(400).json({ success: false, error: 'orderId required' });
    if (!(await C.getLogoCreds())) return res.json({ success: false, notConfigured: true });
    return res.json({ success: false, notImplemented: true, error: 'Logo sipariş export not yet implemented.' });
  });

  // ── SAP Business One - status GERCEK, digerleri stub (5 rota) 
  // requireAuth + requireStaff (2026-10-02): durum uçları kimliksizdi — internetteki herkes saklı kimlik bilgisiyle dış çağrı tetikleyip ayar türevi bilgi alıyordu.
  app.get('/api/sap/status', C.requireAuth, C.requireStaff, async (_req: Request, res: Response) => {
    const hasEnvCreds = !!(process.env.SAP_SERVICE_LAYER_URL && process.env.SAP_USERNAME && process.env.SAP_PASSWORD && process.env.SAP_COMPANY_DB);
    try {
      // try İÇİNDE: ayardaki adres kuralı çiğnenmişse (TabanAdresHatasi) 'bağlı değil + neden' döner, parola hiçbir yere gitmez.
      const fsCreds = hasEnvCreds ? null : await C.getSAPCredsFromFirestore();
      const configured = hasEnvCreds || !!fsCreds;
      if (!configured) return res.json({ configured: false, connected: false });
      const session = await C.getSAPSession();
      if (!session) return res.json({ configured: true, connected: false, error: 'SAP B1 Login failed — check SAP_USERNAME, SAP_PASSWORD, SAP_COMPANY_DB' });
      // Quick version check — oturum HANGİ adresten alındıysa o adrese (kimlik ayardan geliyorsa ortam değişkeni boştur;
      // eskiden burada hep ortam değişkeni okunuyor, ayarla kurulan bağlantı `undefined/CompanyInfo`'ya gidiyordu).
      const taban = hasEnvCreds ? process.env.SAP_SERVICE_LAYER_URL : fsCreds?.serviceLayerUrl;
      const basliklar = { Cookie: `B1SESSION=${session}`, Accept: 'application/json' };
      let info: { CompanyName?: string; Version?: string };
      if (hasEnvCreds) {
        const r = await fetch(`${taban}/CompanyInfo`, {
          headers: basliklar,
          redirect: 'manual',   // oturum çerezi doğrulanmamış bir adrese taşınmasın (bkz. server.ts getSAPSession)
        });
        if (!r.ok) return res.json({ configured: true, connected: false, error: `SAP Service Layer returned HTTP ${r.status}` });
        info = await r.json() as typeof info;
      } else {
        // Ayardan gelen adres: dış istek göndericisi (yönlendirme izlemez, bağlanılan IP denetlenir).
        const r = await guvenliIstek(`${taban}/CompanyInfo`, { yontem: 'GET', basliklar, sureSiniriMs: 15_000, enCokYanitBayt: 65_536 });
        if (r.durum < 200 || r.durum > 299) return res.json({ configured: true, connected: false, error: `SAP Service Layer returned HTTP ${r.durum}` });
        // Ayrıştırma iletisi dönmez: hedefin gövdesinden parça taşır.
        let cozulen: unknown;
        try { cozulen = JSON.parse(r.govde.toString('utf8')); } catch { cozulen = null; }
        if (!cozulen || typeof cozulen !== 'object') return res.json({ configured: true, connected: false, error: 'SAP yanıtı okunamadı.' });
        info = cozulen as typeof info;
      }
      return res.json({
        configured:  true,
        connected:   true,
        companyDb:   hasEnvCreds ? process.env.SAP_COMPANY_DB : fsCreds?.companyDb,
        sapVersion:  info.Version,
        companyName: info.CompanyName,
      });
    } catch (err) {
      if (err instanceof DisIstekHatasi) return res.json({ configured: true, connected: false, error: disIstekIletisi(err.neden) });
      return res.json({ configured: true, connected: false, error: err instanceof Error ? err.message : String(err) });
    }
  });

  app.post('/api/sap/import/stok', C.requireAuth, C.requireMfaVerified, async (_req: Request, res: Response) => {
    const session = await C.getSAPSession();
    if (!session) return res.json({ success: false, notConfigured: true, created: 0, updated: 0, errors: 0 });
    // TODO: paginate GET /Items?$select=ItemCode,ItemName,OnHand,Price, upsert to Firebase
    // ⚠️ TENANT: her yazıma companyId ekle (reqCompanyId(req), create+update). Mikro/Paraşüt deseni.
    return res.json({ success: false, notImplemented: true, created: 0, updated: 0, errors: 0, error: 'SAP items import not yet implemented.' });
  });

  app.post('/api/sap/import/cari', C.requireAuth, C.requireMfaVerified, async (_req: Request, res: Response) => {
    const session = await C.getSAPSession();
    if (!session) return res.json({ success: false, notConfigured: true, created: 0, updated: 0, errors: 0 });
    // TODO: paginate GET /BusinessPartners?$filter=CardType eq 'cCustomer', upsert to Firebase leads
    // ⚠️ TENANT: her yazıma companyId ekle (reqCompanyId(req), create+update). Mikro/Paraşüt deseni.
    return res.json({ success: false, notImplemented: true, created: 0, updated: 0, errors: 0, error: 'SAP business partner import not yet implemented.' });
  });

  app.post('/api/sap/export/siparis', C.requireAuth, C.requireMfaVerified, async (req: Request, res: Response) => {
    const { orderId } = req.body as { orderId?: string };
    if (!orderId) return res.status(400).json({ success: false, error: 'orderId required' });
    const session = await C.getSAPSession();
    if (!session) return res.json({ success: false, notConfigured: true });
    // TODO: fetch order from Firebase, POST /Orders to SAP Service Layer
    return res.json({ success: false, notImplemented: true, error: 'SAP order export not yet implemented.' });
  });

  app.post('/api/sap/export/fatura', C.requireAuth, C.requireMfaVerified, async (req: Request, res: Response) => {
    const { orderId } = req.body as { orderId?: string };
    if (!orderId) return res.status(400).json({ success: false, error: 'orderId required' });
    const session = await C.getSAPSession();
    if (!session) return res.json({ success: false, notConfigured: true });
    // TODO: fetch order from Firebase, POST /Invoices to SAP Service Layer
    return res.json({ success: false, notImplemented: true, error: 'SAP invoice export not yet implemented.' });
  });
}
