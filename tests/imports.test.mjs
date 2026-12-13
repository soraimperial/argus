// Every name a page module imports must exist: app.js cannot be loaded here, so a wrong import would only show in a browser.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';

const folder = new URL('../site/js/', import.meta.url);

test('page modules import only names that are exported', () => {
  const read = (name) => readFileSync(new URL(name, folder), 'utf8');
  for (const file of readdirSync(folder).filter((f) => f.endsWith('.js'))) {
    for (const [, names, from] of read(file).matchAll(/^import \{([^}]+)\} from '\.\/([\w-]+\.js)';/gm)) {
      const target = read(from);
      for (const name of names.split(',').map((n) => n.trim().split(' as ')[0]).filter(Boolean)) {
        assert.match(target, new RegExp(`export (async )?(function|const|class|let) ${name}\\b`), `${file}: ${name} from ${from}`);
      }
    }
  }
});
