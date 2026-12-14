import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';
import path from 'path';

export default defineConfig({
  plugins: [react()],
  test: {
    environment: 'jsdom',
    globals: true,
    setupFiles: ['./src/test/setup.ts'],
    include: ['src/**/*.{test,spec}.{ts,tsx}'],
    // Süre sınırı: paylaşımlı CI koşucusu yavaşladığında bir dosyanın İLK testi (modül yükleme süresini de taşır) varsayılan
    // 5 sn'yi aşabiliyor; test düşüyor, yayın işi atlanıyor ve ana dal kırmızı kalıyor. 20 sn, gerçekten asılı kalan testi yine yakalar.
    testTimeout: 20_000,
    coverage: {
      provider: 'v8',
      reporter: ['text', 'json', 'html'],
      include: ['src/services/**', 'src/utils/**', 'src/store/**'],
    },
  },
  resolve: {
    alias: {
      '@': path.resolve(__dirname, '.'),
    },
  },
});
