import { hatayiBildir } from '../services/errorLogger';

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

/** Hatanın HTTP durumu: `dbClient` hatası `status` taşır (`DbIstekHatasi`); yoksa iletideki `→ <durum>` okunur. */
function hataDurumu(error: unknown): number | null {
  if (typeof error === 'object' && error !== null) {
    const durum = (error as { status?: unknown }).status;
    if (typeof durum === 'number') return durum;
  }
  const m = /→ (\d{3})\b/.exec(error instanceof Error ? error.message : String(error));
  return m ? Number(m[1]) : null;
}

/** Ağ hatası: tarayıcı `fetch` reddi (Chromium «Failed to fetch», Firefox «NetworkError…», Safari «Load failed»). */
const agHatasiMi = (error: unknown): boolean =>
  error instanceof TypeError || /Failed to fetch|NetworkError|Load failed/i.test(error instanceof Error ? error.message : String(error));

export function logFirestoreError(error: unknown, operationType: OperationType, path: string | null, userId?: string) {
  const ileti = error instanceof Error ? error.message : String(error);
  console.error('Firestore Listener Error:', {
    error: ileti,
    operationType,
    path,
    userId
  });
  // YY-1.1 (K4): YALNIZ sunucu hatası (durum ≥ 500) ya da ağ hatası bildirilir; 4xx (beklenen ret: yetki, kayıt yok) bildirilmez.
  // 118 çağrı yeri değişmedi: tek nokta bu işlevin gövdesi.
  const durum = hataDurumu(error);
  if ((durum !== null && durum >= 500) || (durum === null && agHatasiMi(error))) {
    hatayiBildir({
      tur: 'sessiz', ileti, yigin: error instanceof Error ? error.stack : undefined,
      kaynak: `sessiz:firestore-hata:${operationType}:${path ?? ''}`,
    });
  }
}
