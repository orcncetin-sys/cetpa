/**
 * rbac.clientErrors.test.ts — `clientErrors` (tarayıcı hata kayıtları) YETKİ değişmezleri (YY-1.1, K1, 12.12.2026).
 *
 * Yazma yalnız sunucu ucundan (`POST /api/istemci-hatasi`): genel `/api/db/clientErrors` yazımı Yönetici DÂHİL hiçbir role açık
 * değil. Okuma bugünküyle aynı: Yönetici ve Müdür. Beklenen tablo ELLE yazılıdır (kuralın kendisinden türetilmez).
 */
import { describe, it, expect } from 'vitest';
import { APP_ROLES, APPEND_ONLY_COLLECTIONS, SUNUCU_YAZAR_COLLECTIONS, hasExplicitRule, isAllowed, type AppRole, type DbOp } from './rbac';

const OKUYANLAR: readonly AppRole[] = ['Admin', 'Manager'];
const ISLEMLER: readonly DbOp[] = ['read', 'write', 'delete'];

describe('clientErrors — rol × işlem', () => {
  it('sunucu-yazar sınıfında; salt-ekleme sınıfında DEĞİL; açık kural satırı var', () => {
    expect(SUNUCU_YAZAR_COLLECTIONS.has('clientErrors')).toBe(true);
    expect(APPEND_ONLY_COLLECTIONS.has('clientErrors')).toBe(false);
    expect(hasExplicitRule('clientErrors')).toBe(true);
  });

  for (const rol of APP_ROLES) {
    for (const islem of ISLEMLER) {
      const beklenen = islem === 'read' && OKUYANLAR.includes(rol);
      it(`${rol} × ${islem} → ${beklenen ? 'izinli' : 'kapalı'}`, () => { expect(isAllowed(rol, 'clientErrors', islem)).toBe(beklenen); });
    }
  }

  it('yazma ve silme Yönetici dâhil HER rolde kapalı; okuyanlar TAM olarak Yönetici ve Müdür; rolsüz hiçbir şey yapamaz', () => {
    expect(APP_ROLES.filter(r => isAllowed(r, 'clientErrors', 'write'))).toEqual([]);
    expect(APP_ROLES.filter(r => isAllowed(r, 'clientErrors', 'delete'))).toEqual([]);
    expect(APP_ROLES.filter(r => isAllowed(r, 'clientErrors', 'read')).sort()).toEqual([...OKUYANLAR].sort());
    for (const islem of ISLEMLER) expect(isAllowed(null, 'clientErrors', islem), islem).toBe(false);
  });

  it('salt-ekleme sınıfının kalan üyeleri DEĞİŞMEDİ: auditLog ve syncLog personele yazılabilir, okuma Yönetici / Müdür', () => {
    expect([...APPEND_ONLY_COLLECTIONS].sort()).toEqual(['auditLog', 'syncLog']);
    expect(isAllowed('Sales', 'auditLog', 'write')).toBe(true);
    expect(isAllowed('Sales', 'syncLog', 'write')).toBe(true);
    expect(isAllowed('Manager', 'auditLog', 'delete')).toBe(false);
  });
});
