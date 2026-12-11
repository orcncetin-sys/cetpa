/**
 * adayAiPuani.cit.test.ts — «yazıldı ama bağlanmadı» çiti (onarım turu 2, O2-3; 08.12.2026).
 * `scoreLead` artık hatada fırlatır; her ÇAĞIRAN hatayı kendi karşılar: yeni aday akışı (`App.tsx`) `adayAiAlanlari` üzerinden,
 * «AI ile yeniden puanla» (`CRMPage.tsx`) kendi `try / catch`'iyle. Üçüncü, korumasız çağıran EKLENİRSE bu dosya kırmızıya döner.
 */
import { describe, expect, it } from 'vitest';
import { join } from 'node:path';
import { kaynakDosyalari, kodSatirlari, gorece, SRC_KOK } from './kaynakTarama';

describe('scoreLead çağıranları', () => {
  it('doğrudan çağıran yalnız CRMPage.tsx; App.tsx `adayAiAlanlari` üzerinden geçirir', () => {
    const cagiran = kaynakDosyalari(SRC_KOK)
      .filter(y => kodSatirlari(y).some(s => /\bscoreLead\s*\(/.test(s.kod)))
      .map(gorece)
      .sort();
    expect(cagiran).toEqual(['src/pages/CRMPage.tsx']);   // App.tsx `scoreLead`i ÇAĞIRMAZ, işlev olarak geçirir (tanım dosyası da çağrı değildir)
  });

  it('App.tsx yeni aday akışı `adayAiAlanlari(data, useAi, scoreLead)` kullanır ve hata uyarısını gösterir', () => {
    const app = kodSatirlari(join(SRC_KOK, 'App.tsx')).map(s => s.kod).join('\n');
    expect(app).toMatch(/adayAiAlanlari\(data, useAi, scoreLead\)/);
    expect(app).toMatch(/if \(ai\.puanAlinamadi\)/);
    expect(app).not.toMatch(/scoreResult/);
  });

  it('CRMPage çağrısı try bloğunun içinde', () => {
    const k = kodSatirlari(join(SRC_KOK, 'pages/CRMPage.tsx')).map(s => s.kod).join('\n');
    expect(k).toMatch(/try \{[^]*?await scoreLead\([^]*?\} catch/);
  });
});
