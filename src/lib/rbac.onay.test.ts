/**
 * `approvalRequests` genel veri yolunda yalnız OKUNUR (Onay Yönetimi C1b, GY1): talep ve karar `/api/onay/*` uçlarından
 * yazılır. Gerçek zincir karşılığı: `src/server/onay.zincir.test.ts`.
 */
import { describe, it, expect } from 'vitest';
import { APP_ROLES, SUNUCU_YAZAR_COLLECTIONS, isAllowed, kuralRolleri } from './rbac';

describe('GY1 — onay talebi sunucu-yazar koleksiyondur', () => {
  it('yazma ve silme HER rolde (Yönetici dâhil) ve rolsüzde kapalı', () => {
    expect(SUNUCU_YAZAR_COLLECTIONS.has('approvalRequests')).toBe(true);
    for (const rol of [...APP_ROLES, null]) {
      expect(isAllowed(rol, 'approvalRequests', 'write'), String(rol)).toBe(false);
      expect(isAllowed(rol, 'approvalRequests', 'delete'), String(rol)).toBe(false);
    }
  });
  it('okuma yalnız Yönetici ve Müdür; rol satırı da bunu söyler', () => {
    expect([...APP_ROLES, null].filter(rol => isAllowed(rol, 'approvalRequests', 'read'))).toEqual(['Admin', 'Manager']);
    expect(kuralRolleri('approvalRequests')).toEqual({ read: ['Admin', 'Manager'], write: [] });
  });
});
