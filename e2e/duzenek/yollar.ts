/** yollar.ts — depo kökü: dosyanın KENDİ konumuna göre çözülür (çalışma dizinine bağlı değil). */
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const KOK = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
