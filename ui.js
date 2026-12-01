import { parseSheet, compile, selfCheck, suggestRows, evaluate, toBits, pack, unpack, fromBits } from './rules.js';
import { PROCESSORS, processorFacts, dryRun, tapeoutGas } from './processor.js';

const TEMPLATES = {
  'Agent wallet guard': `# Limits an agent's wallet keeps, checked on chain before every payment
input amount 0..4095            # USDT
input hour 0..23                # UTC
input knownRecipient yes/no
input paymentsThisHour 0..15
output allow = amount <= 500 and knownRecipient and paymentsThisHour < 6 and not hour in 1..5
output needsSecondSigner = amount > 500 and amount <= 2000 and knownRecipient`,
  'Fee tier': `# Trading fee tier from 30-day volume (thousands of USDT)
input volume 0..1023
input maker yes/no
output tier 0..3 = 3 if volume >= 500, 2 if volume >= 100, 1 if volume >= 20, else 0
output rebate = maker and volume >= 100`,
  'Escrow release': `# When an escrow pays the seller, and when it refunds the buyer
input daysSinceDelivery 0..63
input buyerApproved yes/no
input disputeOpen yes/no
output release = buyerApproved or (daysSinceDelivery >= 14 and not disputeOpen)
output refund = disputeOpen and daysSinceDelivery >= 30 and not buyerApproved`,
  'Grant eligibility': `# Who qualifies for a small community grant
input age 0..127
input incomeBand 0..15          # 0 = lowest
input resident yes/no
input priorGrants 0..7
output eligible = resident and age in 18..34 and incomeBand <= 5 and priorGrants == 0
output priority = resident and age in 18..34 and incomeBand <= 2 and priorGrants == 0`,
};

const $ = (s) => document.querySelector(s);
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const hex = (u8) => [...u8].map((x) => x.toString(16).padStart(2, '0')).join('');
const okb = (wei) => (Number(wei) / 1e18).toLocaleString('en', { maximumSignificantDigits: 4 });
let cur = null; // { sheet, c, check }
let rows = [];
let last = null; // last dry-run report

// ---------------------------------------------------------------- reading the rule back
function say(e) {
  const v = (o) => (o.t === 'num' ? o.v.toLocaleString('en') : `<b>${esc(o.name)}</b>`);
  switch (e.t) {
    case 'const': return e.v ? 'always' : 'never';
    case 'bool': return `<b>${esc(e.x.name)}</b> is yes`;
    case 'not': return e.x.t === 'bool' ? `<b>${esc(e.x.x.name)}</b> is no` : e.x.t === 'in' ? `${v(e.x.x)} is outside ${e.x.lo}–${e.x.hi}` : `not (${say(e.x)})`;
    case 'and': return `${say(e.a)} <i>and</i> ${say(e.b)}`;
    case 'or': return `(${say(e.a)} <i>or</i> ${say(e.b)})`;
    case 'in': return `${v(e.x)} is between ${e.lo} and ${e.hi}`;
    case 'cmp': return `${v(e.a)} ${{ '<': 'is below', '<=': 'is at most', '>': 'is above', '>=': 'is at least', '==': 'equals', '!=': 'is not' }[e.op]} ${v(e.b)}`;
  }
  return '';
}
function readBack(sheet) {
  return sheet.outputs.map((o) => {
    if (o.kind === 'bool') return `<li><b>${esc(o.name)}</b> is <span class="yes">yes</span> when ${say(o.expr)}; otherwise no.</li>`;
    const parts = o.cases.map((c, i) => (c.when.t === 'const' ? `otherwise <span class="yes">${c.value}</span>` : `<span class="yes">${c.value}</span> when ${say(c.when)}`));
    return `<li><b>${esc(o.name)}</b> is ${parts.join('; ')} — the first matching line wins.</li>`;
  }).join('');
}

// ---------------------------------------------------------------- compile
function rebuild() {
  const text = $('#sheet').value;
  try {
    const sheet = parseSheet(text);
    const c = compile(sheet);
    const check = selfCheck(sheet, c);
    cur = { sheet, c, check };
    $('#status').className = 'status ok';
    $('#status').textContent = check.bad ? 'Compiler disagreement — please report this rule.' : `Compiled: ${c.gates.length} NAND gates. ${check.exhaustive ? `All ${check.checked.toLocaleString('en')} possible inputs` : `${check.checked.toLocaleString('en')} sampled inputs`} give the same answers as your rules.`;
    $('#readback').innerHTML = readBack(sheet);
    $('#stats').innerHTML = [
      [c.gates.length, 'NAND gates — transistor tokens burned at tape-out'],
      [c.depth, 'logic depth (longest gate chain)'],
      [c.netlist.length + ' B', 'netlist size'],
      [`${c.nIn} → ${c.nOut}`, 'input bits → output bits'],
    ].map(([n, l]) => `<div><b>${n}</b><span>${l}</span></div>`).join('');
    $('#layout').innerHTML = '<tr><th>Signal</th><th>Range</th><th>Bits</th></tr>' +
      c.layout.map((f) => `<tr><td>in <b>${esc(f.name)}</b></td><td>${f.kind === 'bool' ? 'yes / no' : '0 – ' + f.max.toLocaleString('en')}</td><td>${f.bits === 1 ? f.from : `${f.from}–${f.from + f.bits - 1}`}</td></tr>`).join('') +
      c.outLayout.map((f) => `<tr><td>out <b>${esc(f.name)}</b></td><td>${f.kind === 'bool' ? 'yes / no' : '0 – ' + f.max}</td><td>${f.bits === 1 ? f.from : `${f.from}–${f.from + f.bits - 1}`}</td></tr>`).join('');
    const names = new Set(sheet.inputs.map((f) => f.name));
    rows = rows.filter((r) => Object.keys(r).every((k) => names.has(k)) && sheet.inputs.every((f) => f.name in r));
    if (!rows.length) rows = suggestRows(sheet, 10);
    last = null;
    drawRows();
    $('#run').disabled = false;
  } catch (e) {
    cur = null;
    $('#status').className = 'status bad';
    $('#status').textContent = e.message;
    $('#run').disabled = true;
  }
}

// ---------------------------------------------------------------- test rows
function drawRows() {
  if (!cur) return;
  const { sheet } = cur;
  const head = sheet.inputs.map((f) => `<th>${esc(f.name)}</th>`).join('') + sheet.outputs.map((o) => `<th class="o">${esc(o.name)}<small>rules</small></th><th class="o">${esc(o.name)}<small>X Layer</small></th>`).join('') + '<th>eval gas</th><th></th>';
  const body = rows.map((r, i) => {
    const want = evaluate(sheet, r);
    const got = last?.rows?.[i];
    const cells = sheet.inputs.map((f) => f.kind === 'bool'
      ? `<td><select data-r="${i}" data-f="${f.name}"><option value="0"${r[f.name] ? '' : ' selected'}>no</option><option value="1"${r[f.name] ? ' selected' : ''}>yes</option></select></td>`
      : `<td><input type="number" min="0" max="${f.max}" value="${r[f.name]}" data-r="${i}" data-f="${f.name}"></td>`).join('');
    const outs = sheet.outputs.map((o) => {
      const fmt = (x) => (o.kind === 'bool' ? (x ? 'yes' : 'no') : x);
      const g = got ? got.values[o.name] : undefined;
      return `<td class="o">${fmt(want[o.name])}</td><td class="o ${got ? (g === want[o.name] ? 'same' : 'diff') : ''}">${got ? fmt(g) : '—'}</td>`;
    }).join('');
    return `<tr>${cells}${outs}<td class="gas">${got ? got.gas.toLocaleString('en') : ''}</td><td><button class="x" data-del="${i}" title="Remove row">×</button></td></tr>`;
  }).join('');
  $('#rows').innerHTML = `<thead><tr>${head}</tr></thead><tbody>${body}</tbody>`;
  $('#rows').querySelectorAll('[data-r]').forEach((el) => (el.onchange = () => {
    const f = cur.sheet.inputs.find((x) => x.name === el.dataset.f);
    rows[+el.dataset.r][f.name] = Math.max(0, Math.min(f.max, Number(el.value) || 0));
    last = null; drawRows(); $('#report').innerHTML = '';
  }));
  $('#rows').querySelectorAll('[data-del]').forEach((b) => (b.onclick = () => { rows.splice(+b.dataset.del, 1); last = null; drawRows(); }));
}

async function runOnChain() {
  if (!cur || !rows.length) return;
  const { c, sheet } = cur;
  const cpu = $('#proc').value;
  const p = PROCESSORS.find((x) => x.address === cpu) || { name: 'custom processor', address: cpu };
  const btn = $('#run');
  btn.disabled = true; btn.textContent = 'Taping out on X Layer (simulated)…';
  $('#report').innerHTML = '';
  try {
    const facts = await processorFacts(cpu);
    const packed = rows.map((r) => pack(toBits(c.layout, r, c.nIn)));
    const [res, txGas] = await Promise.all([dryRun(cpu, facts, c.netlist, c.nIn, c.nOut, packed), tapeoutGas(cpu, facts, c.netlist, c.nIn, c.nOut)]);
    if (!res.ok) {
      last = null; drawRows();
      $('#report').innerHTML = `<div class="refused"><b>${esc(facts.name || p.name)} refused this netlist:</b> “${esc(res.reason)}”. A real tape-out would have reverted the same way.</div>`;
      return;
    }
    const outRows = res.outs.map((bytes, i) => ({ values: fromBits(c.outLayout, unpack(bytes, c.nOut)), gas: res.evalGas[i] }));
    const agree = outRows.filter((o, i) => sheet.outputs.every((x) => o.values[x.name] === evaluate(sheet, rows[i])[x.name])).length;
    last = { rows: outRows, res, facts, txGas, cpu, procName: facts.name || p.name, agree, at: new Date().toISOString() };
    drawRows();
    const avg = Math.round(res.evalGas.reduce((s, x) => s + x, 0) / res.evalGas.length);
    const net = txGas ? BigInt(txGas) * facts.gasPrice : null;
    $('#report').innerHTML = `
      <div class="${agree === rows.length ? 'pass' : 'refused'}"><b>${agree} of ${rows.length} rows:</b> the processor's own <code>eval()</code> returned exactly what your rules say.</div>
      <ul class="facts">
        <li><b>${esc(last.procName)}</b> accepted the netlist — this rule would become <b>circuit #${res.id}</b> if taped out now (block ${res.block.toLocaleString('en')}).</li>
        <li>Tape-out: fee <b>${okb(facts.fee)} OKB</b> + <b>${c.gates.length}</b> transistor tokens burned + about <b>${txGas ? txGas.toLocaleString('en') : '—'}</b> gas${net !== null ? ` (≈ ${okb(net)} OKB at the current ${(Number(facts.gasPrice) / 1e9).toFixed(3)} gwei)` : ''}.</li>
        <li>Every check afterwards: about <b>${avg.toLocaleString('en')}</b> gas when a contract calls <code>eval()</code> on it.</li>
        <li>Nothing was signed or sent. The processor ran inside one <code>eth_call</code> with a state override.</li>
      </ul>`;
  } catch (e) {
    $('#report').innerHTML = `<div class="refused">The X Layer node did not answer: ${esc(e.message)}. Try again in a moment.</div>`;
  } finally {
    btn.disabled = false; btn.textContent = 'Tape out & test on X Layer (simulated)';
  }
}

// ---------------------------------------------------------------- export
function download(name, data, type) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([data], { type }));
  a.download = name; a.click();
}
function solidity() {
  const { c } = cur;
  const nb = Math.ceil(c.nIn / 8), ob = Math.ceil(c.nOut / 8);
  const args = c.layout.map((f) => (f.kind === 'bool' ? `bool ${f.name}` : `uint256 ${f.name}`)).join(', ');
  const rets = c.outLayout.map((f) => (f.kind === 'bool' ? `bool ${f.name}` : `uint256 ${f.name}`)).join(', ');
  const packIn = c.layout.map((f) => (f.kind === 'bool' ? `(${f.name} ? uint256(1) << ${f.from} : 0)` : `(${f.name} << ${f.from})`)).join(' | ');
  const bytesIn = Array.from({ length: nb }, (_, i) => `uint8(v >> ${8 * i})`).join(', ');
  const unpackOut = c.outLayout.map((f) => `    ${f.name} = ${f.kind === 'bool' ? `(o >> ${f.from}) & 1 == 1` : `(o >> ${f.from}) & ${2 ** f.bits - 1}`};`).join('\n');
  return `// Generated by Rulesmith. Inputs are packed least-significant bit first (TAP-02 §5).
// Range checks: callers must keep every number inside the range declared in the rule sheet.
interface IProcessor { function eval(uint256 id, bytes calldata inputs) external view returns (bytes memory); }

function checkRule(IProcessor cpu, uint256 circuitId, ${args}) view returns (${rets}) {
    uint256 v = ${packIn};
    bytes memory out = cpu.eval(circuitId, abi.encodePacked(${bytesIn}));
    uint256 o;
    for (uint256 i = 0; i < ${ob}; i++) o |= uint256(uint8(out[i])) << (8 * i);
${unpackOut}
}
`;
}
function ruleCard() {
  const { c, sheet, check } = cur;
  return JSON.stringify({
    tool: 'Rulesmith', format: 'TAP-02 netlist, NAND only', source: $('#sheet').value, nIn: c.nIn, nOut: c.nOut, gates: c.gates.length, depth: c.depth,
    netlist: '0x' + hex(c.netlist), inputs: c.layout, outputs: c.outLayout,
    selfCheck: { rows: check.checked, exhaustive: check.exhaustive, agree: !check.bad },
    dryRun: last ? { processor: last.cpu, processorName: last.procName, block: last.res.block, wouldBeCircuitId: last.res.id, tapeoutGas: last.txGas, rows: rows.map((r, i) => ({ inputs: r, chain: last.rows[i].values, evalGas: last.rows[i].gas })), agree: last.agree, at: last.at } : null,
  }, null, 2);
}

// ---------------------------------------------------------------- wiring
for (const name of Object.keys(TEMPLATES)) {
  const b = document.createElement('button');
  b.textContent = name;
  b.onclick = () => { $('#sheet').value = TEMPLATES[name]; rows = []; rebuild(); $('#report').innerHTML = ''; };
  $('#templates').append(b);
}
$('#proc').innerHTML = PROCESSORS.map((p) => `<option value="${p.address}">${p.name} (processor ${p.number})</option>`).join('');
let timer;
$('#sheet').addEventListener('input', () => { clearTimeout(timer); timer = setTimeout(() => { rebuild(); $('#report').innerHTML = ''; }, 350); });
$('#suggest').onclick = () => { if (cur) { rows = suggestRows(cur.sheet, 10); last = null; drawRows(); $('#report').innerHTML = ''; } };
$('#add').onclick = () => { if (cur) { rows.push(Object.fromEntries(cur.sheet.inputs.map((f) => [f.name, 0]))); last = null; drawRows(); } };
$('#run').onclick = runOnChain;
$('#dlNet').onclick = () => cur && download('rule.netlist.bin', cur.c.netlist, 'application/octet-stream');
$('#dlCard').onclick = () => cur && download('rule-card.json', ruleCard(), 'application/json');
$('#dlSol').onclick = () => cur && download('CheckRule.sol', solidity(), 'text/plain');
$('#copyHex').onclick = async (e) => { if (cur) { await navigator.clipboard.writeText('0x' + hex(cur.c.netlist)).catch(() => {}); e.target.textContent = 'Copied'; setTimeout(() => (e.target.textContent = 'Copy netlist hex'), 1500); } };

// ---------------------------------------------------------------- any netlist
function hexToBytes(h) {
  const x = h.trim().replace(/^0x/i, '').replace(/\s+/g, '');
  if (!/^([0-9a-f]{2})*$/i.test(x)) throw new Error('The netlist must be hexadecimal bytes.');
  return Uint8Array.from(x.match(/../g) || [], (b) => parseInt(b, 16));
}
async function runRaw() {
  const btn = $('#rawrun');
  const box = $('#rawreport');
  let bytes, nIn, nOut;
  try {
    bytes = hexToBytes($('#rawhex').value);
    nIn = Math.max(0, Math.min(12, Number($('#rawin').value) || 0));
    nOut = Math.max(1, Math.min(64, Number($('#rawout').value) || 1));
    if (!bytes.length) throw new Error('Paste a netlist first.');
  } catch (e) { box.innerHTML = `<div class="refused">${esc(e.message)}</div>`; return; }
  btn.disabled = true; btn.textContent = 'Taping out on X Layer (simulated)…';
  try {
    const cpu = $('#proc').value;
    const facts = await processorFacts(cpu);
    const rowsBits = Array.from({ length: Math.min(2 ** nIn, 64) }, (_, x) => Array.from({ length: nIn }, (_, i) => (x >> i) & 1));
    const res = await dryRun(cpu, facts, bytes, nIn, nOut, rowsBits.map((b) => pack(b)));
    if (!res.ok) {
      box.innerHTML = `<div class="refused"><b>${esc(facts.name)} refused this netlist:</b> “${esc(res.reason)}”. A real tape-out would revert the same way — nothing was spent finding out.</div>`;
      return;
    }
    const rowsHtml = rowsBits.map((b, k) => `<tr><td>${b.join('')}</td><td>${[...unpack(res.outs[k], nOut)].join('')}</td><td class="gas">${res.evalGas[k].toLocaleString('en')}</td></tr>`).join('');
    box.innerHTML = `<div class="pass"><b>${esc(facts.name)} accepted it</b> — it would become circuit #${res.id} (block ${res.block.toLocaleString('en')}). Outputs below come from the processor's own <code>eval()</code>.</div>
      <div class="scroll"><table class="rows"><thead><tr><th>inputs (bit 0 first)</th><th>outputs</th><th>eval gas</th></tr></thead><tbody>${rowsHtml}</tbody></table></div>`;
  } catch (e) {
    box.innerHTML = `<div class="refused">The X Layer node did not answer: ${esc(e.message)}.</div>`;
  } finally {
    btn.disabled = false; btn.textContent = 'Dry-run this netlist';
  }
}
$('#rawrun').onclick = runRaw;
$('#rawbad').onclick = () => {
  // gate 0 reads signal 9, which does not exist yet: TAP-02 §3 rule 4 forbids forward references
  $('#rawhex').value = '0x' + '00000009000002' + '00000003000004';
  $('#rawin').value = 2; $('#rawout').value = 1;
  $('#rawreport').innerHTML = '';
};
$('#sheet').value = TEMPLATES['Agent wallet guard'];
rebuild();
