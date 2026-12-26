import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

// The default pdf.js build calls functions only the newest browsers have
// (Map.getOrInsertComputed, Math.sumPrecise, ...), so in one a few versions
// behind no PDF renders. The legacy build brings them along; library and
// worker must come from the same build, so both are checked.
describe('pdf.js build', () => {
  it.each(['components/files/pdf-mobile-viewer.tsx', 'lib/attachment-text/pdf.ts'])('%s loads the legacy build', (file) => {
    const source = readFileSync(join(process.cwd(), file), 'utf8');
    expect(source).toMatch(/import\(["']pdfjs-dist\/legacy\/build\/pdf\.mjs["']\)/);
    expect(source).toMatch(/["']pdfjs-dist\/legacy\/build\/pdf\.worker\.min\.mjs["']/);
    expect(source).not.toMatch(/await import\(["']pdfjs-dist["']\)|["']pdfjs-dist\/build\//);
  });
});
