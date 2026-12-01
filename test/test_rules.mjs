import { parseSheet, compile, selfCheck, suggestRows, evaluate, simulate, toBits, fromBits } from '../rules.js';
const sheets = {
 guard: `input amount 0..4095\ninput hour 0..23\ninput knownRecipient yes/no\ninput tradesThisHour 0..15\noutput allow = amount <= 500 and knownRecipient and tradesThisHour < 6 and not hour in 1..5\noutput secondSignature = amount > 500 and amount <= 2000 and knownRecipient`,
 tier: `input volume 0..1023\ninput maker yes/no\noutput tier 0..3 = 3 if volume >= 500, 2 if volume >= 100, 1 if volume >= 20, else 0\noutput rebate = maker and volume >= 100`,
 vs: `input bid 0..255\ninput ask 0..255\ninput open yes/no\noutput fill = open and bid >= ask\noutput same = bid == ask\noutput gap = bid != ask and bid < ask`,
 consts: `input a yes/no\noutput yes = true\noutput no = false\noutput passthru = a\noutput inv = not a`,
};
for (const [k, src] of Object.entries(sheets)) {
  const sh = parseSheet(src); const c = compile(sh); const r = selfCheck(sh, c, 18);
  console.log(k, 'nIn', c.nIn, 'nOut', c.nOut, 'gates', c.gates.length, 'depth', c.depth, 'bytes', c.netlist.length, 'checked', r.checked, r.exhaustive ? 'exhaustive' : 'sampled', r.bad ? 'BAD ' + JSON.stringify(r.bad) : 'ok');
  // backward refs + outputs-last checks
  const base = 2 + c.nIn; let ok = true; c.gates.forEach(([a, b], i) => { if (a >= base + i || b >= base + i) ok = false; }); console.log('   backward-only', ok);
}
for (const bad of ['input x 0..9\noutput y = x', 'input x 0..9\noutput y = x >= ', 'output y = z > 1', 'input x yes/no\noutput t 0..3 = 5 if x, else 0']) { try { parseSheet(bad); console.log('no error?!', bad); } catch (e) { console.log('error ok:', e.message); } }
