// Run node sync-campaign.mjs after editing campaign.js. Use --check to detect drift.
import { readFileSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
const read = path => readFileSync(new URL(path, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const digest = code => 'sha256-' + createHash('sha256').update(code).digest('base64');
const code = '\n' + read('campaign.js');
if (/<\/script/i.test(code)) throw Error('Unexpected closing script tag');
for (const path of ['index.html', 'help.html', 'compare.html']) {
  const html = read(path);
  const block = /<script id="campaign">([\s\S]*?)<\/script>/;
  const old = html.match(block);
  if (!old) throw Error('Missing campaign block in ' + path);
  let next = html.replace(block, () => '<script id="campaign">' + code + '</script>');
  if (path === 'compare.html') {
    const pin = "'" + digest(old[1]) + "'";
    if (!html.includes(pin)) throw Error('Unexpected campaign hash in ' + path);
    next = next.replace(pin, "'" + digest(code) + "'");
  }
  if (next === html) continue;
  if (process.argv.includes('--check')) throw Error('Stale campaign block in ' + path);
  writeFileSync(new URL(path, import.meta.url), next);
}
