// Render the held-out paired-pulse chart from the checked-in refinement CSV.
// Run from the repository root: node docs/presentation/paired-order-chart.mjs
import { readFileSync, writeFileSync } from 'node:fs';
const input = 'results/paired-refinement.csv';
const output = 'docs/presentation/paired-order.svg';
const csv = readFileSync(input, 'utf8');

const lines = csv.trim().split(/\r?\n/);
const names = lines.shift().split(',');
const rows = lines.map(line => Object.fromEntries(line.split(',').map((value, i) => [names[i], value])));
if (rows.length !== 12 || rows.some(r => !['lif','hh'].includes(r.model) || !['0','1','2'].includes(r.phasePairIndex) || !['positive_then_negative','negative_then_positive'].includes(r.order) || r.status !== 'stable' || !Number.isFinite(Number(r.fineAdvanceMs)))) {
  throw new Error('Unexpected paired-refinement.csv schema or results');
}
const esc = s => String(s).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;');
const phasePairs = ['0.23 / 0.59', '0.31 / 0.77', '0.15 / 0.69'];
const left = 90, right = 910, top = 106, bottom = 358;
const y = value => bottom - (value + 0.06) / 0.17 * (bottom - top);
const x = (model, pair, order) => (model === 'lif' ? 140 : 550) + pair * 110 + (order === 'positive_then_negative' ? -15 : 15);
const color = model => model === 'lif' ? '#087e83' : '#bc5d2d';
let marks = '';
for (const r of rows) {
  const yy = y(Number(r.fineAdvanceMs)), xx = x(r.model, Number(r.phasePairIndex), r.order);
  const shape = r.order === 'positive_then_negative'
    ? `<circle cx="${xx}" cy="${yy}" r="6" fill="${color(r.model)}"/>`
    : `<rect x="${xx-5.5}" y="${yy-5.5}" width="11" height="11" fill="${color(r.model)}"/>`;
  marks += `<g><title>${esc(r.model.toUpperCase())}; phases ${phasePairs[Number(r.phasePairIndex)]}; ${r.order.replaceAll('_',' ')}; fine advance ${Number(r.fineAdvanceMs).toFixed(6)} ms</title>${shape}</g>`;
}
const ticks = [-0.05, 0, 0.05, 0.10].map(v => `<line x1="${left}" x2="${right}" y1="${y(v)}" y2="${y(v)}" stroke="${v===0?'#53646b':'#d7dedd'}" stroke-dasharray="${v===0?'':'4 5'}"/><text x="79" y="${y(v)+4}" text-anchor="end" font-size="12" fill="#30424b">${v.toFixed(2)}</text>`).join('');
const labels = ['lif','hh'].flatMap(model => phasePairs.map((p,i) => `<text x="${x(model,i,'positive_then_negative')+15}" y="380" text-anchor="middle" font-size="12" fill="#30424b">${p}</text>`)).join('');
const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="1000" height="450" viewBox="0 0 1000 450" role="img" aria-labelledby="title desc">
<title id="title">Held-out paired-pulse next-spike advances at 0.025 ms solver step</title>
<desc id="desc">Twelve measured points: two models, three phase pairs, and both pulse orders. Circles mean positive then negative; squares mean negative then positive. Horizontal zero line. HH advances range from minus 0.05 to plus 0.10 ms; LIF advances are near zero. Read paired-refinement.csv for exact values.</desc>
<rect width="1000" height="450" fill="#f7f7f2"/>
<g font-family="system-ui, sans-serif">
<text x="42" y="42" font-size="24" font-weight="700" fill="#142e36">Held-out pulse order</text>
<text x="42" y="65" font-size="13" fill="#435962">Fine grid · dt 0.025 ms · next-spike advance relative to sham</text>
<text x="318" y="94" text-anchor="middle" font-size="16" font-weight="700" fill="#087e83">LIF</text>
<text x="728" y="94" text-anchor="middle" font-size="16" font-weight="700" fill="#bc5d2d">HH</text>
${ticks}
<line x1="500" y1="96" x2="500" y2="389" stroke="#c5cfce"/>
${marks}
${labels}
<text x="500" y="405" text-anchor="middle" font-size="12" fill="#30424b">Requested phase pair (fraction of sham interval)</text>
<text x="20" y="243" transform="rotate(-90 20 243)" text-anchor="middle" font-size="12" fill="#30424b">Advance (ms)</text>
<circle cx="320" cy="426" r="5" fill="#30424b"/><text x="335" y="430" font-size="12" fill="#30424b">+0.2 then −0.1 μA·ms/cm²</text>
<rect x="575" y="421" width="10" height="10" fill="#30424b"/><text x="595" y="430" font-size="12" fill="#30424b">−0.1 then +0.2 μA·ms/cm²</text>
</g></svg>\n`;
writeFileSync(output, svg, {flag:'w'});
