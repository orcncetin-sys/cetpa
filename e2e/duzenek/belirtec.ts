/**
 * belirtec.ts — sahte kimlik belirteci. Gerçek belirteçle AYNI biçim: üç parça, `base64url(başlık).base64url(yük).base64url(imza)`.
 * Sunucunun hız sınırı yalnız bu biçimdeki belirteci çözümler (`JWT_BICIMI`); başka biçimde bütün istekler IP kovasına düşer
 * ve üretimdeki kimlikli kova yolu sınanmaz. Yük koşu sırrını taşır; sahte doğrulayıcı (`sahteler.ts`) sırrı denetler.
 */
export interface BelirtecYuku { uid: string; email: string; email_verified: boolean; sir: string }

const b64 = (s: string): string => Buffer.from(s, 'utf8').toString('base64url');

export function belirtecUret(uid: string, email: string, sir: string, epostaDogrulandi = true): string {
  const yuk: BelirtecYuku = { uid, email, email_verified: epostaDogrulandi, sir };
  return `${b64(JSON.stringify({ alg: 'none', typ: 'JWT' }))}.${b64(JSON.stringify(yuk))}.${b64('e2e-imza')}`;
}

/** Biçim bozuksa ya da alanlar eksikse null. Sırrı DENETLEMEZ (onu doğrulayıcı yapar). */
export function belirtecCoz(belirtec: string): BelirtecYuku | null {
  const parcalar = String(belirtec).split('.');
  if (parcalar.length !== 3 || parcalar.some(p => p === '')) return null;
  try {
    const y = JSON.parse(Buffer.from(parcalar[1], 'base64url').toString('utf8')) as Partial<BelirtecYuku>;
    if (typeof y.uid !== 'string' || typeof y.email !== 'string' || typeof y.sir !== 'string' || y.uid === '' || y.sir === '') return null;
    return { uid: y.uid, email: y.email, email_verified: y.email_verified === true, sir: y.sir };
  } catch { return null; }
}
