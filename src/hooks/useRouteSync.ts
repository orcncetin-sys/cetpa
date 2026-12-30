/**
 * useRouteSync — App.tsx sekme durumu ile adres çubuğu arasındaki ÇİFT YÖNLÜ eşitleme.
 *
 * App.tsx tüm gezinmeyi `activeTab` (üst sekme) + alt sekme durumlarıyla tutar; bu kanca onları adrese yansıtır (derin bağlantı,
 * tarayıcının Geri / İleri düğmeleri). Adres biçimi (YY-1.3, K1; haritası `src/lib/altSekmeler.ts`):
 *
 *   /                     →  pano            /crm              →  CRM, Müşteri Adayları (varsayılan alt sekme: ek parça YOK)
 *   /crm/musteriler       →  CRM, Müşteriler /muhasebe/mizan   →  Muhasebe, Mizan (ek parça = kimlik ya da Türkçe adres adı)
 *
 * Bağlayıcı kurallar (şartname K3):
 *  1. DURUM KAYNAKTIR: kenar menü / düğmelerin `setActiveTab` + alt sekme çağrıları değişmez.
 *  2. Açılış: sekme durumlarının İLK değeri adresten okunur (App'te tembel başlangıç; `yoldanSekme`). Adres kurallı biçimde değilse
 *     açılışta TEK `replace` yazılır.
 *  3. Kullanıcı kaynaklı değişim (menü, düğme): hedef yol tarayıcının GERÇEK adresinden farklıysa tarihçeye YENİ kayıt.
 *  4. Kendiliğinden değişim (rol kapısının panoya düşürmesi, indirgeme): `replace`. Kanca bunun için `kendiliginden({ ust, alt? })`
 *     döndürür; kendiliğinden sekme değiştiren HER etki, durumu değiştirmeden hemen ÖNCE HEDEFİNİ vererek onu çağırır → yetkisiz adrese
 *     Geri ile dönüp tuzağa düşülmez. İşaret HEDEF YOLU taşır: hedef durumun o anki yoluna eşitse (durum değişmeyecek) kurulmaz; yalnız
 *     durumun yolu hedefe eşit olan turda geçerlidir ve o turda tüketilir (öteki turlar ona dokunmaz → etki sırası önemsiz);
 *     hedefe eşit olmayan yola kullanıcı kaynaklı yazım işareti siler.
 *  5. Adres kaynaklı değişim (Geri / İleri): kurallı yol durumunkinden farklıysa üst ve alt sekme durumu adrese uydurulur
 *     (`setActiveTab` + `altSekme.uygula`, aynı olay turunda → React tek toplu güncelleme yapar) ve `navigate` ÇAĞRILMAZ; yalnız adres
 *     kurallı değilse tek `replace`. Alt parça yoksa alt sekme VARSAYILANDIR.
 *  6. Kendi yazdığını geri okumaz: yazımdan sonra router konumu gelince durum kurallı yol karşılaştırmasında EŞİT çıkar → dokunulmaz
 *     (Muhasebe'de menüde olmayan durum `/muhasebe` yazar; geri okunsa Faturalar'a sıfırlanırdı). Router konumu gecikmişse
 *     (`location.pathname` ≠ `window.location.pathname`) adres kaynaklı sayılmaz: art arda iki hızlı geçiş durumu geri SARMAZ.
 *     Böyle bir turda durum da değişmediyse adrese hiçbir şey yazılmaz (tur yalnız yönlendiricinin yetişmesidir).
 *  7. Sorgu dizesi: aynı üst sekmenin içindeki yazımlarda tarayıcının GERÇEK adresinden korunur (router kopyası bayat olabilir);
 *     ÜST sekme değişiminde atılır. Parça (`#…`) taşınmaz.
 *     Tarihçe gezintisinde (`popstate`) yönlendirici konumu gecikse bile durum, tarayıcının gerçek adresine ayrıca uydurulur (5. kural).
 *  8. Bir geçiş en çok BİR adres yazımı üretir (`StrictMode` dâhil); bütün yazım `adresYaz` yardımcısından geçer.
 *     Genel sayfalar ve `/magaza-*` yolları bugünkü sırayla, yazımdan ÖNCE denetlenir.
 *  9. Kaydırma: kullanıcı kaynaklı (`replace` olmayan) yazım ÜST sekmeyi değiştiriyorsa pencere başa döner. `replace` yazımları, alt
 *     sekme değişimi ve Geri / İleri kaydırmaya dokunmaz.
 *
 * `altSekme` verilmezse kanca yalnız ÜST sekmeyi eşitler (ek parça kurallı olmayan adres sayılır ve silinir).
 */

import { useCallback, useEffect, useRef } from 'react';
import { useNavigate, useLocation } from 'react-router-dom';
import { publicPageKey } from '../lib/publicPaths';
import { MAGAZA_PANEL_BAGLAN_YOLU } from '../lib/magazaPanelBaglan';
import { MAGAZA_BAYI_BAGLAN_YOLU } from '../lib/magazaPanelBaglan';
import { TOP_LEVEL_TABS } from '../lib/topLevelTabs';
import { sayfaGoruntulendi } from '../lib/trafik';
import { kanonikYol, sekmedenYol, yoldanSekme } from '../lib/altSekmeler';

// TOP_LEVEL_TABS artık paylaşılan modülde (nedeni: src/lib/topLevelTabs.ts
// başlığı). Buradan re-export — mevcut import'lar kırılmasın.
export { TOP_LEVEL_TABS } from '../lib/topLevelTabs';

/** Kancaya bağlanan alt sekme durumu. `kimlik`: etkin üst sekmenin alt sekme kimliği (menüde karşılığı yoksa ya da alt sekmesi
 *  olmayan üst sekmede ''); `uygula`: adres kaynaklı değişimde üst + alt durumu (ve kenar menü tıklamasının yan etkilerini) uygular. */
export interface AltSekmeBaglantisi {
  kimlik: string;
  uygula: (ust: string, alt: string) => void;
}

interface RouteState {
  activeTab: string;
  setActiveTab: (tab: string) => void;
  altSekme?: AltSekmeBaglantisi;
}

/** Kendiliğinden değişimin hedefi: durumun varacağı üst sekme (+ alt sekme kimliği; verilmezse varsayılan). */
export interface KendiligindenHedef {
  ust: string;
  alt?: string;
}

export interface RouteSyncSonucu {
  /** Kendiliğinden (kullanıcı eylemi olmayan) sekme değişiminden hemen ÖNCE, HEDEFİYLE çağrılır: durum hedefe geçince adres `replace` olur. */
  kendiliginden: (hedef: KendiligindenHedef) => void;
}

/** Yolun üst sekme kimliği (`/` ve `/dashboard` = pano); tanınmayan ilk parça olduğu gibi. */
function ustKimligi(yol: string): string {
  return yoldanSekme(yol).ust ?? (yol.split('/')[1] ?? '');
}

export function useRouteSync({ activeTab, setActiveTab, altSekme }: RouteState): RouteSyncSonucu {
  const navigate = useNavigate();
  const location = useLocation();
  const sonAnahtarRef = useRef<string | null>(null);     // en son görülen router konum anahtarı
  const isaretliRef = useRef<string | null>(null);        // `replace` yazılacak HEDEF yol (kendiliğinden değişim); yok = null
  const durumYoluRef = useRef<string | null>(null);       // durumun O ANKİ kurallı yolu (çizimde güncellenir; etkide okunan kapanım bayat olabilir)
  // Adres kaynaklı değişimde durum güncellemesi henüz çizilmedi: aynı çizimin yeniden koşan etkisi (StrictMode) eski durumun
  // yolunu adrese GERİ yazmasın. Yeni konum anahtarı ya da durumun değişmesiyle geçersiz olur.
  const bekleyenRef = useRef<{ yol: string; anahtar: string; activeTab: string; kimlik: string } | null>(null);
  const sonDurumYoluRef = useRef<string | null>(null);    // bir önceki etki turunda durumun yolu (etkide güncellenir)

  const kendiliginden = useCallback(({ ust, alt }: KendiligindenHedef) => {
    const hedefYolu = sekmedenYol({ ust, alt: alt ?? '' });
    // Hedef durumun yoluna eşitse durum değişmeyecek, etki koşmayacak: işaret asılı kalırdı.
    isaretliRef.current = hedefYolu === durumYoluRef.current ? null : hedefYolu;
  }, []);

  // ── Adresi değiştiren TEK yer ─────────────────────────────────────────────
  const adresYaz = (hedef: string, replace: boolean): void => {
    const gercek = window.location;
    // `navigate`ten ÖNCE ölçülür: `gercek` canlı `window.location`dır, yazımdan sonra değişir.
    const ayniUst = ustKimligi(gercek.pathname) === ustKimligi(hedef);
    // Sorgu yalnız aynı üst sekmenin içinde taşınır ve tarayıcının GERÇEK adresinden okunur; parça taşınmaz.
    const search = ayniUst ? gercek.search : '';
    navigate({ pathname: hedef, search }, { replace });
    // 9) Kullanıcı kaynaklı ÜST sekme değişiminde sayfa başa döner (kaydıran öğe penceredir).
    if (!replace && !ayniUst) window.scrollTo(0, 0);
  };

  // StrictMode'un simüle ettiği sökmede (ve gerçek sökmede) sıfırla: yeniden kurulan etki açılışı baştan, aynı biçimde görür.
  // `bekleyenRef` BİLEREK sıfırlanmaz: yeniden kurulan etki, ilk kurulumun uyguladığı (henüz çizilmemiş) durumu onunla tanır.
  useEffect(() => () => { sonAnahtarRef.current = null; }, []);

  // ── Çerezsiz trafik sayacı ────────────────────────────────────────────────
  // Burada, çünkü useRouteSync HER yol değişimini zaten görüyor ve App'te daima çağrılı — ayrı bir hook "yazıldı ama bağlanmadı"
  // riski taşırdı. Sayaca `/` + yolun İLK parçası gider: alt sekme geçişi yeni sayfa görüntülemesi DEĞİLDİR ve alt kimlik
  // sunucuya hiç gitmez (kardinalite savunması; sunucu kovası tam eşleşme arar).
  const ilkParca = `/${location.pathname.split('/')[1] ?? ''}`;
  useEffect(() => {
    sayfaGoruntulendi(ilkParca);
  }, [ilkParca]);

  // ── Tarihçe gezintisi ─────────────────────────────────────────────────────
  // `popstate` anında durum, tarayıcının gerçek adresine uydurulur: yönlendirici konumu gecikmiş olsa bile eşitleme etkisi koşmayabilir.
  // Son çizimin işlevleri ref'te tutulur (dinleyici bir kez kurulur); adrese yazılmaz, durum değişince etki durumu adresle uyumlu bulur.
  const durumUygulaRef = useRef<{ setActiveTab: (tab: string) => void; uygula?: AltSekmeBaglantisi['uygula'] }>({ setActiveTab });
  durumUygulaRef.current = { setActiveTab, uygula: altSekme?.uygula };
  const altBagliRef = useRef(false);
  altBagliRef.current = altSekme !== undefined;
  useEffect(() => {
    const gezintiyiDinle = (): void => {
      const cozum = yoldanSekme(window.location.pathname);
      if (cozum.ust === null) return;
      if (sekmedenYol({ ust: cozum.ust, alt: altBagliRef.current ? cozum.alt : '' }) === durumYoluRef.current) return;
      durumUygulaRef.current.setActiveTab(cozum.ust);
      durumUygulaRef.current.uygula?.(cozum.ust, cozum.alt);
    };
    window.addEventListener('popstate', gezintiyiDinle);
    return () => window.removeEventListener('popstate', gezintiyiDinle);
  }, []);

  // ── Tek eşitleme etkisi: adres ↔ durum ────────────────────────────────────
  const altVar = altSekme !== undefined;
  const kimlik = altSekme?.kimlik ?? '';
  durumYoluRef.current = TOP_LEVEL_TABS.has(activeTab) ? sekmedenYol({ ust: activeTab, alt: kimlik }) : null;
  useEffect(() => {
    const ilkTur = sonAnahtarRef.current === null;
    const anahtarDegisti = sonAnahtarRef.current !== location.key;
    sonAnahtarRef.current = location.key;
    const gercekYol = window.location.pathname;
    const durumYolu = TOP_LEVEL_TABS.has(activeTab) ? sekmedenYol({ ust: activeTab, alt: kimlik }) : null;
    const durumDegisti = sonDurumYoluRef.current !== durumYolu;
    sonDurumYoluRef.current = durumYolu;
    // İşaret yalnız durumun yolu HEDEFE eşit olan turda geçerlidir ve o turda tüketilir; öteki turlar ona dokunmaz.
    const isaretli = isaretliRef.current !== null && isaretliRef.current === durumYolu;
    if (isaretli) isaretliRef.current = null;

    // 5) Adres kaynaklı değişim: konum anahtarı değişti VE router yolu tarayıcının gerçek yoluna eşit (gecikmiş konum sayılmaz).
    if (anahtarDegisti && location.pathname === gercekYol) {
      const c = yoldanSekme(gercekYol);
      if (c.ust !== null) {
        const adresYolu = sekmedenYol({ ust: c.ust, alt: altVar ? c.alt : '' });
        if (adresYolu !== durumYolu) {
          bekleyenRef.current = { yol: adresYolu, anahtar: location.key, activeTab, kimlik };
          setActiveTab(c.ust);
          altSekme?.uygula(c.ust, c.alt);
          if (adresYolu !== gercekYol) adresYaz(adresYolu, true);   // kurallı olmayan adres: tek düzeltme
          return;
        }
      }
    }

    // Genel (kimliksiz) tanıtım/yasal sayfadayken URL'e DOKUNMA. Bu efektin bağımlılığı MOUNT'ta da bir kez koştuğu için: kullanıcı
    // /privacy'yi açtığında activeTab hâlâ 'dashboard' olur, hedef '/' çıkar ve efekt sayfayı anında landing'e geri fırlatırdı.
    if (publicPageKey(location.pathname)) return;
    // Mağaza paneli «ERP ile bağlan» onay sayfası (şartname § 5.3): adrese DOKUNMA. Adres değişimi `#meydan=…&tur=…` parçasını siler;
    // sayfa tembel yüklendiği için parametreleri girişten SONRA, ilk çiziminde okur — parça o ana kadar yerinde kalmalı. Sekme durumu
    // ne olursa olsun (klavye kısayolu, yetkisiz sekmeden panoya dönüş) geçerli.
    if (location.pathname === MAGAZA_PANEL_BAGLAN_YOLU) return;
    // Müşteri / bayi ekranı onay sayfası (H16): aynı neden — `#meydan=…&tur=…` girişten (ya da «Çıkış yap» + yeniden girişten, iki adımlı
    // doğrulamanın `reload`'undan) sonra da yerinde kalmalı; yoksa onay düğmesi çizilmez.
    if (location.pathname === MAGAZA_BAYI_BAGLAN_YOLU) return;
    if (durumYolu === null) return; // alt sekmeler / modallar: adres değişimi yok

    let hedef = durumYolu;
    const b = bekleyenRef.current;
    if (b) {
      if (b.anahtar === location.key && b.activeTab === activeTab && b.kimlik === kimlik) hedef = b.yol;
      else bekleyenRef.current = null;
    }
    if (hedef === gercekYol) return;
    // Yönlendirici konumu gecikmiş (tarayıcının adresi başka) ve durum bu turda değişmedi: tur yalnız yönlendiricinin yetişmesidir.
    // Durum kaynaklı yazım durumun değiştiği turda yapılmıştır; bu tur adrese yazmaz (durumu adrese `popstate` işleyicisi uydurur).
    if (anahtarDegisti && location.pathname !== gercekYol && !durumDegisti) return;
    // `replace`: kendiliğinden değişim (işaretli), açılış, ya da kurallı olmayan adresin indirgenmesi. Aksi hâlde yeni tarihçe kaydı.
    // Hedefe eşit olmayan yola KULLANICI kaynaklı yazım asılı kalmış işareti siler (sonraki tıklamaya taşınmaz).
    if (isaretliRef.current !== null && isaretliRef.current !== hedef) isaretliRef.current = null;
    adresYaz(hedef, isaretli || ilkTur || kanonikYol(gercekYol) !== gercekYol);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [location.key, activeTab, kimlik]);

  return { kendiliginden };
}
