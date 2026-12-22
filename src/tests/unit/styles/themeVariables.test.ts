import fs from 'fs';
import path from 'path';

// THEME_VARS_SRC lets the same check run against another checkout's src/ (used
// to confirm it fails on the code before the theme fix).
const SRC = path.resolve(process.env.THEME_VARS_SRC || path.join(__dirname, '../../..'));
const ENTRIES = ['popup/index.tsx', 'options/index.tsx'];
const EXTENSIONS = ['.ts', '.tsx', '/index.ts', '/index.tsx'];

function resolveImport(from: string, specifier: string): string | null {
  let base: string;
  if (specifier.startsWith('@/')) base = path.join(SRC, specifier.slice(2));
  else if (specifier.startsWith('.')) base = path.resolve(path.dirname(from), specifier);
  else return null; // a package, not our styles
  if (fs.existsSync(base) && fs.statSync(base).isFile()) return /\.tsx?$/.test(base) ? base : null;
  for (const ext of EXTENSIONS) if (fs.existsSync(base + ext)) return base + ext;
  return null;
}

/** Every module the popup and Settings entries load, following static, dynamic and require imports. */
function reachableModules(): string[] {
  const seen = new Set<string>();
  const queue = ENTRIES.map(entry => path.join(SRC, entry));
  while (queue.length) {
    const file = queue.pop()!;
    if (seen.has(file)) continue;
    seen.add(file);
    const source = fs.readFileSync(file, 'utf8');
    for (const [, specifier] of source.matchAll(
      /(?:from\s+|import\s*\(\s*|require\s*\(\s*|import\s+)['"]([^'"]+)['"]/g
    )) {
      const resolved = resolveImport(file, specifier);
      if (resolved) queue.push(resolved);
    }
  }
  return [...seen];
}

function themeProperties(): Set<string> {
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const theme = require(path.join(SRC, 'popup/styles/theme'));
  const css =
    theme.generateThemeVariables(theme.lightTheme) + theme.generateThemeVariables(theme.darkTheme);
  return new Set([...css.matchAll(/--([\w-]+)\s*:/g)].map(match => match[1]));
}

describe('theme variables on the live surfaces', () => {
  it('follows the popup and Settings entries into their styles', () => {
    const modules = reachableModules().map(file => path.relative(SRC, file));
    expect(modules).toEqual(
      expect.arrayContaining([
        'popup/styles/UnifiedPopup.styles.ts',
        'options/components/import-export/ImportExport.styles.ts',
        'options/components/general/GeneralSettings.styles.ts',
      ])
    );
  });

  it('uses only custom properties the theme defines, or gives a fallback', () => {
    const modules = reachableModules();
    const defined = themeProperties();
    for (const file of modules) {
      for (const [, name] of fs.readFileSync(file, 'utf8').matchAll(/(?<![\w-])--([\w-]+)\s*:/g)) {
        defined.add(name);
      }
    }
    const undefinedUses = modules.flatMap(file =>
      [...fs.readFileSync(file, 'utf8').matchAll(/var\(\s*--([\w-]+)\s*([,)])/g)]
        .filter(([, name, next]) => next === ')' && !defined.has(name))
        .map(([, name]) => `${path.relative(SRC, file)}: --${name}`)
    );
    expect([...new Set(undefinedUses)]).toEqual([]);
  });
});
