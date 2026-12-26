/**
 * kampanyaSonucu.ts — `POST /api/email/bulk-campaign` yanıtından ekran kararı (26.12.2026). Saf işlev; React ve istek YOK.
 *
 * KURAL: sonucu bilinmeyen istek (ağ hatası, okunamayan yanıt, 5xx) «gönderilemedi» SAYILMAZ — postanın bir kısmı gitmiş olabilir;
 * yeniden gönderme müşteriye ikinci kez yazar. Hiçbir posta gitmediyse başarı şeridi çizilmez ve form korunur.
 */
import { postaNedeniMetni, type KampanyaNedeni } from './postaNedeni';

export interface KampanyaSonucu {
  bildirim: { mesaj: string; tur: 'success' | 'warning' | 'error' };
  serit: { count: number; tur: 'basari' | 'uyari'; metin: string } | null;
  formuTemizle: boolean;
  /** Kampanya kaydına yazılacak durum; `null` = kayda dokunulmaz (sunucu yazdı ya da sonuç bilinmiyor). */
  kayitDurumu: 'failed' | null;
}

const bilinmiyor = (tr: boolean): string => tr
  ? 'Sonuç alınamadı; bir kısım posta gitmiş olabilir, yeniden göndermeden önce kontrol edin.'
  : 'No result received; some emails may have been sent. Check before sending again.';

const hata = (mesaj: string, kayitDurumu: 'failed' | null = null): KampanyaSonucu =>
  ({ bildirim: { mesaj, tur: 'error' }, serit: null, formuTemizle: false, kayitDurumu });

/** `httpDurumu` null = yanıt hiç gelmedi; `yanit` null = gövde okunamadı. */
export function kampanyaSonucu(httpDurumu: number | null, yanit: unknown, dil: 'tr' | 'en'): KampanyaSonucu {
  const tr = dil === 'tr';
  if (httpDurumu === null || httpDurumu >= 500 || typeof yanit !== 'object' || yanit === null) return hata(bilinmiyor(tr));
  const govde = yanit as { sent?: unknown; failed?: unknown; nedenler?: unknown; error?: unknown };
  if (httpDurumu >= 400) {
    const metin = typeof govde.error === 'string' && govde.error
      ? govde.error
      : (tr ? `Gönderilemedi (HTTP ${httpDurumu})` : `Send failed (HTTP ${httpDurumu})`);
    // 409: kayıt başka bir gönderime ait; durumunu o gönderim yazar.
    return hata(metin, httpDurumu === 409 ? null : 'failed');
  }
  const { sent, failed } = govde;
  if (httpDurumu !== 200 || typeof sent !== 'number' || typeof failed !== 'number') return hata(bilinmiyor(tr));

  const nedenler = (typeof govde.nedenler === 'object' && govde.nedenler !== null ? Object.keys(govde.nedenler) : []) as KampanyaNedeni[];
  const nedenMetni = nedenler.map(n => postaNedeniMetni(n, dil)).join(' ');
  if (sent === 0) {
    if (nedenler.includes('belirsiz')) return hata(bilinmiyor(tr));
    return hata(nedenMetni || (tr ? 'Kampanya gönderilemedi.' : 'Campaign send failed.'));
  }
  if (failed > 0) {
    const mesaj = `${tr ? `${sent} gönderildi, ${failed} gönderilemedi.` : `${sent} sent, ${failed} not sent.`} ${nedenMetni}`.trim();
    return { bildirim: { mesaj, tur: 'warning' }, serit: { count: sent, tur: 'uyari', metin: mesaj }, formuTemizle: true, kayitDurumu: null };
  }
  return {
    bildirim: { mesaj: tr ? `${sent} e-posta gönderildi ✓` : `${sent} emails sent ✓`, tur: 'success' },
    serit: {
      count: sent, tur: 'basari',
      metin: tr ? `Kampanya gönderildi! ${sent} müşteriye e-posta iletildi.` : `Campaign sent! Email dispatched to ${sent} recipients.`,
    },
    formuTemizle: true,
    kayitDurumu: null,
  };
}
