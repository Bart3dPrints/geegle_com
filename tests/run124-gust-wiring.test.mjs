// Run 12.4: the bundled GUST pages carry the authorized catalogue-click
// forwarding, their checksums match, and nothing points at the dead Patcher.
import { describe, expect, test } from 'bun:test';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';

const root = 'public/apps/gust';
const files = ['GUST.html', 'everythingle.html', 'krillion.html', 'krillion-backup.html'];

describe('bundled GUST catalogue wiring (Run 12.4)', () => {
  for (const file of files) {
    test(`${file} forwards a card click with the required source`, () => {
      const html = readFileSync(`${root}/${file}`, 'utf8');
      expect(html).toContain('__geegleWireCatalogueClicks');
      expect(html).toContain("win.addEventListener('click', onCardClick, true)");
      expect(html).toContain('source: frame.contentWindow');
      expect(html).toContain("anchor.getAttribute('data-gust-href') || anchor.getAttribute('href')");
    });
  }

  test('the launcher still requires a source for navigation messages', () => {
    const html = readFileSync(`${root}/everythingle.html`, 'utf8');
    expect(html).toContain('if (ev.source == null) return;');
    expect(html).toContain("go(d.u, true, d.m, d.b, false, fromURL);");
  });

  test('every checksum in SHA256SUMS.txt matches the shipped file', () => {
    const lines = readFileSync(`${root}/SHA256SUMS.txt`, 'utf8').trim().split('\n');
    expect(lines.length).toBeGreaterThan(0);
    for (const line of lines) {
      const [digest, path] = line.trim().split(/\s+/, 2);
      const actual = createHash('sha256').update(readFileSync(path)).digest('hex');
      expect(actual).toBe(digest);
    }
  });

  test('the notice records the local modification', () => {
    const notices = readFileSync(`${root}/THIRD-PARTY-NOTICES.txt`, 'utf8');
    expect(notices).toContain('docs/final-repair/GUST-LOCAL-MODIFICATIONS.md');
    expect(notices).toContain('AGPL');
    expect(readFileSync('docs/final-repair/GUST-LOCAL-MODIFICATIONS.md', 'utf8')).toContain('__geegleWireCatalogueClicks');
    expect(readFileSync('docs/final-repair/GUST-LOCAL-MODIFICATIONS.md', 'utf8')).toContain('GNU Affero General Public License');
  });

  test('the dead GUST Patcher address is not referenced', () => {
    const proxies = readFileSync('src/data/proxies.ts', 'utf8');
    expect(proxies).not.toContain('gust-browser.vercel.app');
    expect(proxies).toContain('/apps/gust/GUST.html');
  });
});
