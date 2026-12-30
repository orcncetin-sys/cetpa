/** Onaylar sekmesi ve planı (Onay Yönetimi C1b, SP1): talep açan her iç rol sekmeyi görür. */
import { describe, it, expect } from 'vitest';
import { STAFF_ROLES } from './rbac';
import { TAB_PERMISSIONS } from './sekmeYetkileri';
import { PLANS } from '../types/subscription';

describe('SP1 — onaylar sekmesi', () => {
  it('on iç rolün her biri tam yetkiyle açar; dış rol satırda yok', () => {
    expect(STAFF_ROLES).toHaveLength(10);
    expect([...(TAB_PERMISSIONS.onaylar?.full ?? [])].map(String).sort()).toEqual([...STAFF_ROLES].sort());
    expect(TAB_PERMISSIONS.onaylar?.readonly).toEqual([]);
  });
  it('professional, business ve enterprise planında var; starter planında yok', () => {
    expect(PLANS.filter(p => p.modulesAllowed.includes('onaylar')).map(p => p.id)).toEqual(['professional', 'business', 'enterprise']);
  });
});
