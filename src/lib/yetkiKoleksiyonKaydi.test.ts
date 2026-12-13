// @vitest-environment node
/**
 * Yetki kaydı: koleksiyon. Her koleksiyon için sınıf ve `isAllowed` kararı (okur / yazar / siler) gerçek işlevden okunur.
 * Kayıt: `kayit/yetki-koleksiyon.json`; yazma `YETKI_KAYIT_YAZ=1` ile.
 */
import { describe, it, expect } from 'vitest';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  isAllowed, APP_ROLES, KURALLI_KOLEKSIYONLAR, ADMIN_ONLY_COLLECTIONS, APPEND_ONLY_COLLECTIONS,
  PUBLIC_WRITE_COLLECTIONS, SUNUCU_YAZAR_COLLECTIONS, type DbOp,
} from './rbac';
import { TENANT_COLLECTIONS, USER_SCOPED_COLLECTIONS, SERVER_ONLY_COLLECTIONS, DELIBERATELY_UNSCOPED_COLLECTIONS } from './collections';
import { kayitDogrula, dilBilgisiniSina, kodSirasi } from '../test/yetkiKaydi.testDuzenegi';

const KAYIT = join(dirname(fileURLToPath(import.meta.url)), 'kayit', 'yetki-koleksiyon.json');
const ACIKLAMA = '# isAllowed(rol, koleksiyon, işlem) dökümü: okur / yazar / siler. SERVER_ONLY sınıfındaki koleksiyonlar genel veri ucuna ayrıca kapalıdır.';
const OLMAYAN = 'olmayan_koleksiyon';

const SINIFLAR: ReadonlyArray<readonly [string, (ad: string) => boolean]> = [
  ['KURALLI', ad => KURALLI_KOLEKSIYONLAR.includes(ad)],
  ['ADMIN_ONLY', ad => ADMIN_ONLY_COLLECTIONS.has(ad)],
  ['APPEND_ONLY', ad => APPEND_ONLY_COLLECTIONS.has(ad)],
  ['PUBLIC_WRITE', ad => PUBLIC_WRITE_COLLECTIONS.has(ad)],
  ['SUNUCU_YAZAR', ad => SUNUCU_YAZAR_COLLECTIONS.has(ad)],
  ['USER_SCOPED', ad => USER_SCOPED_COLLECTIONS.includes(ad)],
  ['SERVER_ONLY', ad => SERVER_ONLY_COLLECTIONS.includes(ad)],
  ['TENANT', ad => TENANT_COLLECTIONS.includes(ad)],
  ['UNSCOPED', ad => DELIBERATELY_UNSCOPED_COLLECTIONS.includes(ad)],
];

const evren = (): string[] => [...new Set<string>([
  ...KURALLI_KOLEKSIYONLAR, ...ADMIN_ONLY_COLLECTIONS, ...APPEND_ONLY_COLLECTIONS, ...PUBLIC_WRITE_COLLECTIONS,
  ...SUNUCU_YAZAR_COLLECTIONS, ...TENANT_COLLECTIONS, ...USER_SCOPED_COLLECTIONS, ...SERVER_ONLY_COLLECTIONS,
  ...DELIBERATELY_UNSCOPED_COLLECTIONS, OLMAYAN,
])].sort(kodSirasi);

const sinif = (ad: string): string => {
  const adlar = SINIFLAR.filter(([, uye]) => uye(ad)).map(([k]) => k);
  return adlar.length ? adlar.join('+') : 'kuralsız';
};

/** Rol listesi `APP_ROLES` sırasıyla; sonda varsa `rolsüz`; boşsa `-`. */
function roller(ad: string, islem: DbOp): string {
  const l: string[] = APP_ROLES.filter(r => isAllowed(r, ad, islem));
  if (isAllowed(null, ad, islem)) l.push('rolsüz');
  return l.length ? l.join(',') : '-';
}

const satir = (ad: string): string => `${ad} :: ${sinif(ad)} :: okur=${roller(ad, 'read')} :: yazar=${roller(ad, 'write')} :: siler=${roller(ad, 'delete')}`;

const ROL = `(?:${[...APP_ROLES, 'rolsüz'].join('|')})`;
const LISTE = `(?:-|${ROL}(?:,${ROL})*)`;
const SINIF_AD = `(?:${SINIFLAR.map(([k]) => k).join('|')})`;
const DIL_BILGISI = new RegExp(`^[A-Za-z0-9_]+ :: (?:kuralsız|${SINIF_AD}(?:\\+${SINIF_AD})*) :: okur=${LISTE} :: yazar=${LISTE} :: siler=${LISTE}$`);

describe('yetki kaydı: koleksiyon', () => {
  it('evren, sınıf ve dil bilgisi iddiaları; kayıt bugünkü kararı taşır', () => {
    const adlar = evren();
    const satirlar = [ACIKLAMA, ...adlar.map(satir)];
    expect(adlar).toHaveLength(208);
    expect(new Set(adlar).size).toBe(adlar.length);
    for (const k of KURALLI_KOLEKSIYONLAR) expect(adlar, k).toContain(k);
    expect(satir(OLMAYAN).split(' :: ')[1]).toBe('kuralsız');
    dilBilgisiniSina(satirlar, ACIKLAMA, DIL_BILGISI);
    kayitDogrula(KAYIT, satirlar);
  });
});
