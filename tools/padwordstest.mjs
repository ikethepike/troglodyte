// Every line of text in the game's source that names a key, put in a gamepad's terms: any that still names one is a stray.
//   node tools/padwordstest.mjs   (no browser; V=1 prints each line)
import fs from 'node:fs'; import { parseAst } from 'vite';
globalThis.document = { body: { classList: { toggle() {} } }, querySelectorAll: () => [] };
const { words, inHand, keyName } = await import('../src/game/padwords.js');
// (drawn for the keyboard alone, or with its own twin for the pad)
const SKIP = new Set(['src/game/data.js:CONTROLS']), OWN = [/^drag to move · wheel/, /forkeys|^<span><kbd>/, /^Headphones recommended/, /^To walk you need|^On a phone you fly/];
const KEYED = /\((E|Q|F|L|B|J|M|N|C|V|W)\b|\b[Hh]old (E|W|C|Space|the click)\b|\b[Pp]ress [A-Z]\b(?!-pad)|\b(E|Q|F|L|V) (to|again|at the)\b|WASD|\bShift\b|\bSpace\b|\b[Cc]lick\b(?! it to go faster)|\bwheel\b(?= |:)(?=: power| changes)|right button|\bW poles/;
const files = ['src/main.js', ...fs.readdirSync('src/game').filter((f) => f.endsWith('.js') && !/^(padwords|gamepad|debug)/.test(f)).map((f) => 'src/game/' + f)];
let bad = 0, n = 0;
inHand(true, 'Pro Controller (STANDARD GAMEPAD Vendor: 057e Product: 2009)');
if (keyName('E') !== 'Y' || keyName('CLICK') !== 'ZR') { bad++; console.log('FAIL Nintendo names'); }
for (const f of files) {
  const src = fs.readFileSync(f, 'utf8'), at = (i) => src.slice(0, i).split('\n').length;
  const see = (q) => {
    if (!q || typeof q !== 'object') return; if (Array.isArray(q)) { q.forEach(see); return; }
    if (q.type === 'VariableDeclarator' && SKIP.has(`${f}:${q.id.name}`)) return;
    const t = q.type === 'Literal' && typeof q.value === 'string' ? q.value : q.type === 'TemplateElement' ? q.value.cooked : null;
    if (t && t.includes(' ') && KEYED.test(t) && !OWN.some((r) => r.test(t))) { const w = words(t); n++; const stray = KEYED.test(w.replace(/stick click/g, '')) || /[{}]/.test(w); if (stray) bad++; if (stray || process.env.V) console.log(`${stray ? 'FAIL' : '  ok'} ${f}:${at(q.start)} ${w.slice(0, 260)}`); }
    for (const k in q) if (k !== 'start' && k !== 'end') see(q[k]);
  };
  see(parseAst(src));
}
console.log(`${n} lines that name a key, ${bad} strays`); process.exit(bad ? 1 : 0);
