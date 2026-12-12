# Uçtan uca (gerçek tarayıcı) testleri

Gerçek `server.ts` üretim kipinde, süreç içinde ve yalnız `127.0.0.1`de ayağa kalkar (sahte: Firebase doğrulayıcısı, veritabanı = PGlite,
kuyruk, zamanlayıcı); gerçek derlenmiş istemci (`dist/`) gerçek Chromium'la sürülür. Canlıya, Firebase'e, Mikro'ya istek gitmez.
Varsayılan `npx vitest run` bu testleri GÖRMEZ (`vitest.e2e.config.ts` yalnız `e2e/**/*.e2e.test.ts` toplar).

## Kurulum ve koşum

```bash
npm ci --legacy-peer-deps   # bağımlılıklar (playwright-core 1.66.0 dâhil)
npm run build               # dist kaynaktan eski olamaz; bayatsa düzenek açık iletiyle kırmızı verir
npm run test:e2e:kur        # bir kez: Chromium'u tarayıcı önbelleğine kurar (Linux / CI'da: -- --with-deps)
npm run test:e2e            # tüm takım; tek dosya: npx vitest run --config vitest.e2e.config.ts e2e/gezinti.e2e.test.ts
```

Kaynağı (`src/**`, `index.html`, `vite.config.ts`) değiştirdikten sonra testten ÖNCE yeniden derle; yoksa «dist bayat… npm run build» iletisi gelir.

## Tarayıcı önbelleği

- Projeye özel ve MUTLAK yoldur: `PLAYWRIGHT_BROWSERS_PATH`. Varsayılan `$HOME/.cache/cetpa-playwright` (tek kaynak:
  `e2e/duzenek/tarayiciYolu.ts`; kurulum betiği ve koşum aynı değeri kullanır). Göreli yol hata verir.
- Ortak `ms-playwright` önbelleğine dokunulmaz (başka araçların tarayıcılarını silmesin).
- CI'da (`.github/workflows/e2e.yml`) aynı yol `actions/cache` ile saklanır; anahtar `package-lock.json` özetidir (Playwright sürümü
  değişince önbellek yenilenir). İsabette indirme atlanır, sistem kitaplıkları (`--with-deps`) yine denetlenir.
- Tarayıcı yoksa test, kurulum komutunu söyleyen bir iletiyle kırmızı verir.

## Düzenek kuralları

- Dosya = sunucu ömrü (`duzenek/dosya.ts`): her dosya sunucuyu ve tarayıcıyı bir kez açar, test başına yeni bağlam. Dosya başına sayfa
  yüklemesi 40'ı aşmaz (hız sınırı kovaları süreç belleğindedir). Aynı dosyada rol / kiracı değişirse FARKLI kullanıcı kimliği kullan.
- Oturma: sabit bekleme yok (`waitForTimeout` yasak); `duzenek/oturma.ts` tohumlu işareti ve veri akışının `init` olayını bekler.
- Seçiciler `duzenek/secici.ts`, metinler `duzenek/metinler.ts` (çeviri modülünden alınabilenler oradan).
- Güvenlik: belirteç ve oturum çerezi sırları her koşuda rastgele üretilir; sunucu yalnız `127.0.0.1`i dinler (`duzenek.e2e.test.ts` bunu sınar).
- Depo herkese açık: bu klasöre sır, sunucu ayrıntısı, gerçek veri ya da gerçek e-posta yazılmaz (`ornek.test` kullan); test adına ve
  yoruma düzeltilmemiş bir zafiyetin tarifi yazılmaz.

## İzinli gürültü listesi nasıl güncellenir

Liste `duzenek/izinliGurultu.ts`'te, açık ve ekran başınadır; satırlar `yöntem + yol + durum` (yanıt), `tür + ileti kalıbı (+ konum)`
(konsol) ya da tam köken (dış ağ) biçimindedir ve her satırın GEREKÇESİ yazılıdır. Bir test beklenmedik konsol hatası, ≥ 400 yanıt ya da
yerel olmayan köken yüzünden kırılırsa:

1. Önce bunun ürün hatası olup olmadığına bak. Olmayan bir hatayı listeye YAZMA; düzelt.
2. Gerçekten beklenen gürültüyse ilgili ekranın bölümüne (ya da her ekranda geçerliyse `HER_EKRAN`e) bir satır ekle: dar desen, gerekçe
   cümlesi (neden oluyor, canlıda neden olmaz ya da zararsız).
3. Ürün düzelince satır gereksizleşir; `ekranDenetimi` «izinli listede olup hiç görülmeyen satır» der ve testi kırar: satırı sil.
4. Yeni satırı ölçerek yaz: ekranı hem menüden hem adresle aç, ham konsol ve ağ çıktısını al, satırı o çıktıdan türet.

## Yeni ekran eklemenin tarifi

1. `duzenek/tohum.ts`: ekranın görünür bir adlı kaydını (pozitif işaret) üretim biçimli veriyle tohumla. Eksik alanlı kayıt yalnız ürün
   kodunda korumalı olduğu doğrulanmış alan için tohumlanır.
2. `duzenek/izinliGurultu.ts`: ekran kimliğini `EkranKimligi`ne ekle; ekrana özgü gürültü varsa `EKRANA_OZEL`e gerekçeli satır yaz.
3. `ekranlar.e2e.test.ts` tablosuna bir satır: ad, kimlik, menü yolu (grup ve varsa alt öge), doğrudan adres ve açıldıktan sonraki adres,
   pozitif işaret, iki başlık (biri çeviri modülünden, biri elle yazılmış) ve bir ANA OKUMA eylemi (arama, alt sekme, kaynak değiştirme gibi;
   görünür değişiklikle doğrulanır). Senaryolar veri yazmaz.
4. Metinler `duzenek/metinler.ts`'e (kaynak satırı yorumuyla); `duzenek.e2e.test.ts` her metnin boş olmayan dize olduğunu denetler.
5. Alt sekme adresi ya da Geri / İleri davranışı gerekiyorsa `gezinti.e2e.test.ts`e senaryo ekle (içerik denetimi önce, adres sonra).
6. Dişi denemesi: yeni ekranın pozitif işaretini çizen bileşeni boş döndüren bir mutasyonla (yalnız bir kopyada) testin kırmızı verdiğini göster.

## Kabul ölçüleri (12.12.2026, yerel ölçüm)

Toplam ≤ 4 dk, dosya başına ≤ 90 sn. Ölçülen: toplam 67–120 sn (makine yüklüyken), en yavaş dosya `ekranlar` ≈ 45 sn. CI özeti adım
sürelerini yazar.
