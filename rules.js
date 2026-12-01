// Rulesmith rule sheet -> TapeOut netlist (TAP-02).
//
//   input amount 0..4095          number input; width = bits needed for the upper bound
//   input member yes/no           one-bit input
//   output allow = amount <= 500 and member and not hour in 1..5
//   output tier 0..3 = 3 if volume >= 500, 2 if volume >= 100, else 0
//
// Netlists are NAND-only, every reference points backwards, and the outputs are the last nOut
// signals in order (TAP-02 §2–§3), so the bytes can be taped out as they are.

export class RuleError extends Error {
  constructor(line, msg) { super(`Line ${line}: ${msg}`); this.line = line; }
}

const bitsFor = (max) => Math.max(1, Math.ceil(Math.log2(max + 1)));

// ---------------------------------------------------------------- parsing
export function parseSheet(text) {
  const inputs = [], outputs = [], names = new Set();
  text.split('\n').forEach((raw, k) => {
    const line = raw.replace(/#.*$/, '').trim();
    const n = k + 1;
    if (!line) return;
    let m;
    if ((m = line.match(/^input\s+([A-Za-z_]\w*)\s+(yes\/no|0\s*\.\.\s*(\d+))$/i))) {
      if (names.has(m[1])) throw new RuleError(n, `“${m[1]}” is defined twice.`);
      names.add(m[1]);
      const max = m[3] === undefined ? 1 : Number(m[3]);
      if (max < 1 || max > 16777215) throw new RuleError(n, 'Number inputs go from 0 up to at most 16,777,215.');
      inputs.push({ name: m[1], kind: m[3] === undefined ? 'bool' : 'num', max, bits: bitsFor(max), line: n });
    } else if ((m = line.match(/^output\s+([A-Za-z_]\w*)(?:\s+0\s*\.\.\s*(\d+))?\s*=\s*(.+)$/i))) {
      if (names.has(m[1])) throw new RuleError(n, `“${m[1]}” is defined twice.`);
      names.add(m[1]);
      if (m[2] !== undefined) {
        const max = Number(m[2]);
        if (max < 1 || max > 65535) throw new RuleError(n, 'Number outputs go from 0 up to at most 65,535.');
        outputs.push({ name: m[1], kind: 'num', max, bits: bitsFor(max), cases: parseCases(m[3], n, max), line: n, source: m[3] });
      } else {
        outputs.push({ name: m[1], kind: 'bool', bits: 1, expr: parseExpr(m[3], n), line: n, source: m[3] });
      }
    } else {
      throw new RuleError(n, 'Start the line with “input …” or “output … =”.');
    }
  });
  if (!outputs.length) throw new RuleError(1, 'Add at least one “output … =” line.');
  const byName = new Map(inputs.map((x) => [x.name, x]));
  const check = (e, n) => {
    if (!e) return;
    if (e.t === 'ref') {
      const f = byName.get(e.name);
      if (!f) throw new RuleError(n, `“${e.name}” is not an input.`);
      e.field = f;
    }
    for (const c of [e.a, e.b, e.x]) check(c, n);
    if (e.t === 'bool' && e.x.t === 'ref' && e.x.field.kind !== 'bool') throw new RuleError(n, `“${e.x.name}” is a number — compare it with something, e.g. ${e.x.name} >= 10.`);
    if ((e.t === 'cmp' || e.t === 'in') && [e.a, e.b, e.x].some((o) => o && o.t === 'ref' && o.field.kind === 'bool') && e.t !== 'cmp') throw new RuleError(n, 'Ranges need a number input.');
  };
  for (const o of outputs) {
    if (o.kind === 'bool') check(o.expr, o.line);
    else for (const c of o.cases) check(c.when, o.line);
  }
  return { inputs, outputs };
}

function tokenize(s, line) {
  const out = [];
  const re = /\s*(\d+\s*\.\.\s*\d+|\d+|[A-Za-z_]\w*|<=|>=|==|!=|<|>|\(|\)|,)/y;
  let i = 0;
  while (i < s.length) {
    if (/\s/.test(s[i])) { i++; continue; }
    re.lastIndex = i;
    const m = re.exec(s);
    if (!m) throw new RuleError(line, `I don't understand “${s.slice(i, i + 12)}”.`);
    out.push(m[1].replace(/\s+/g, ''));
    i = re.lastIndex;
  }
  return out;
}

function parseExpr(src, line) {
  const t = tokenize(src, line);
  let p = 0;
  const peek = () => (t[p] || '').toLowerCase();
  const take = (w) => { if (peek() !== w) throw new RuleError(line, `Expected “${w}” near “${t[p] || 'the end'}”.`); p++; };
  const operand = () => {
    const v = t[p++];
    if (v === undefined) throw new RuleError(line, 'The rule ends too early.');
    if (/^\d+$/.test(v)) return { t: 'num', v: Number(v) };
    if (/^[A-Za-z_]\w*$/.test(v) && !['and', 'or', 'not', 'in', 'if', 'else'].includes(v.toLowerCase())) return { t: 'ref', name: v };
    throw new RuleError(line, `Unexpected “${v}”.`);
  };
  const atom = () => {
    const w = peek();
    if (w === '(') { p++; const e = or(); take(')'); return e; }
    if (w === 'true' || w === 'false') { p++; return { t: 'const', v: w === 'true' }; }
    const a = operand();
    const op = t[p];
    if (['<', '<=', '>', '>=', '==', '!='].includes(op)) { p++; return { t: 'cmp', op, a, b: operand() }; }
    if ((op || '').toLowerCase() === 'in') {
      p++;
      const r = t[p++] || '';
      const m = r.match(/^(\d+)\.\.(\d+)$/);
      if (!m) throw new RuleError(line, 'Write ranges like “hour in 9..17”.');
      return { t: 'in', x: a, lo: Number(m[1]), hi: Number(m[2]) };
    }
    if (a.t === 'num') throw new RuleError(line, `A number on its own (${a.v}) is not a condition.`);
    return { t: 'bool', x: a };
  };
  const not = () => (peek() === 'not' ? (p++, { t: 'not', x: not() }) : atom());
  const and = () => { let e = not(); while (peek() === 'and') { p++; e = { t: 'and', a: e, b: not() }; } return e; };
  const or = () => { let e = and(); while (peek() === 'or') { p++; e = { t: 'or', a: e, b: and() }; } return e; };
  const e = or();
  if (p < t.length) throw new RuleError(line, `Unexpected “${t[p]}”.`);
  return e;
}

function parseCases(src, line, max) {
  const parts = src.split(',').map((s) => s.trim()).filter(Boolean);
  const cases = [];
  let otherwise = null;
  for (const part of parts) {
    let m;
    if ((m = part.match(/^(\d+)\s+if\s+(.+)$/i))) cases.push({ value: Number(m[1]), when: parseExpr(m[2], line) });
    else if ((m = part.match(/^else\s+(\d+)$/i))) otherwise = Number(m[1]);
    else throw new RuleError(line, 'Write choices as “3 if volume >= 500, 2 if volume >= 100, else 0”.');
  }
  if (otherwise === null) throw new RuleError(line, 'End the list with “else <value>”.');
  for (const v of [...cases.map((c) => c.value), otherwise]) if (v > max) throw new RuleError(line, `${v} is above the output's maximum ${max}.`);
  return [...cases, { value: otherwise, when: { t: 'const', v: true } }];
}

// ---------------------------------------------------------------- reference meaning
export function evaluate(sheet, values) {
  const val = (o) => (o.t === 'num' ? o.v : values[o.name]);
  const ev = (e) => {
    switch (e.t) {
      case 'const': return e.v;
      case 'bool': return !!values[e.x.name];
      case 'not': return !ev(e.x);
      case 'and': return ev(e.a) && ev(e.b);
      case 'or': return ev(e.a) || ev(e.b);
      case 'in': { const v = val(e.x); return v >= e.lo && v <= e.hi; }
      case 'cmp': {
        const a = val(e.a), b = val(e.b);
        return { '<': a < b, '<=': a <= b, '>': a > b, '>=': a >= b, '==': a === b, '!=': a !== b }[e.op];
      }
    }
    throw new Error('bad node');
  };
  const out = {};
  for (const o of sheet.outputs) out[o.name] = o.kind === 'bool' ? (ev(o.expr) ? 1 : 0) : o.cases.find((c) => ev(c.when)).value;
  return out;
}

// ---------------------------------------------------------------- gate building
// Signals: 0 = constant 0, 1 = constant 1, 2.. = input bits, then gates. Structural hashing merges
// identical gates, constants fold away and NOT(NOT x) collapses back to x.
class Builder {
  constructor(nIn) { this.nIn = nIn; this.gates = []; this.memo = new Map(); this.inv = new Map(); }
  nand(a, b) {
    if (a === 0 || b === 0) return 1;
    if (a === 1) return this.not(b);
    if (b === 1) return this.not(a);
    if (a > b) [a, b] = [b, a];
    if (a === b) return this.not(a);
    const k = a + ':' + b;
    if (this.memo.has(k)) return this.memo.get(k);
    if (this.inv.has(a) && this.inv.get(a) === b) return 1; // x NAND (NOT x) = 1
    const s = 2 + this.nIn + this.gates.length;
    this.gates.push([a, b]);
    this.memo.set(k, s);
    return s;
  }
  not(x) {
    if (x === 0) return 1;
    if (x === 1) return 0;
    if (this.inv.has(x)) return this.inv.get(x);
    const k = x + ':' + x;
    let s = this.memo.get(k);
    if (s === undefined) {
      s = 2 + this.nIn + this.gates.length;
      this.gates.push([x, x]);
      this.memo.set(k, s);
    }
    this.inv.set(x, s); this.inv.set(s, x);
    return s;
  }
  and(a, b) { return this.not(this.nand(a, b)); }
  or(a, b) { return this.nand(this.not(a), this.not(b)); }
  xnor(a, b) { return this.or(this.and(a, b), this.and(this.not(a), this.not(b))); }
}

export function compile(sheet) {
  const layout = [];
  let pos = 0;
  for (const f of sheet.inputs) { layout.push({ name: f.name, from: pos, bits: f.bits, kind: f.kind, max: f.max }); f.from = pos; pos += f.bits; }
  const nIn = pos;
  const g = new Builder(nIn);
  const bit = (f, i) => (i < f.bits ? 2 + f.from + i : 0);
  // x >= c, x an input of `bits` bits and c a constant: walk from the top bit down.
  const geConst = (f, c) => {
    if (c <= 0) return 1;
    if (c > 2 ** f.bits - 1) return 0;
    let acc = 1;
    for (let i = 0; i < f.bits; i++) acc = (c >> i) & 1 ? g.and(bit(f, i), acc) : g.or(bit(f, i), acc);
    return acc;
  };
  const eqConst = (f, c) => {
    if (c < 0 || c > 2 ** f.bits - 1) return 0;
    let acc = 1;
    for (let i = 0; i < f.bits; i++) acc = g.and(acc, (c >> i) & 1 ? bit(f, i) : g.not(bit(f, i)));
    return acc;
  };
  const geVar = (a, b) => {
    const w = Math.max(a.bits, b.bits);
    let acc = 1;
    for (let i = 0; i < w; i++) acc = g.or(g.and(bit(a, i), g.not(bit(b, i))), g.and(g.xnor(bit(a, i), bit(b, i)), acc));
    return acc;
  };
  const eqVar = (a, b) => {
    let acc = 1;
    for (let i = 0; i < Math.max(a.bits, b.bits); i++) acc = g.and(acc, g.xnor(bit(a, i), bit(b, i)));
    return acc;
  };
  const cmp = (op, A, B) => {
    if (A.t === 'num' && B.t === 'num') return ({ '<': A.v < B.v, '<=': A.v <= B.v, '>': A.v > B.v, '>=': A.v >= B.v, '==': A.v === B.v, '!=': A.v !== B.v }[op]) ? 1 : 0;
    if (A.t === 'num') return cmp({ '<': '>', '<=': '>=', '>': '<', '>=': '<=', '==': '==', '!=': '!=' }[op], B, A);
    const f = A.field;
    if (B.t === 'num') {
      const c = B.v;
      switch (op) {
        case '>=': return geConst(f, c);
        case '>': return geConst(f, c + 1);
        case '<': return g.not(geConst(f, c));
        case '<=': return g.not(geConst(f, c + 1));
        case '==': return eqConst(f, c);
        case '!=': return g.not(eqConst(f, c));
      }
    }
    const h = B.field;
    switch (op) {
      case '>=': return geVar(f, h);
      case '<=': return geVar(h, f);
      case '>': return g.not(geVar(h, f));
      case '<': return g.not(geVar(f, h));
      case '==': return eqVar(f, h);
      case '!=': return g.not(eqVar(f, h));
    }
    throw new Error('bad comparison');
  };
  const build = (e) => {
    switch (e.t) {
      case 'const': return e.v ? 1 : 0;
      case 'bool': return bit(e.x.field, 0);
      case 'not': return g.not(build(e.x));
      case 'and': return g.and(build(e.a), build(e.b));
      case 'or': return g.or(build(e.a), build(e.b));
      case 'cmp': return cmp(e.op, e.a, e.b);
      case 'in': {
        if (e.x.t === 'num') return e.x.v >= e.lo && e.x.v <= e.hi ? 1 : 0;
        return g.and(geConst(e.x.field, e.lo), g.not(geConst(e.x.field, e.hi + 1)));
      }
    }
    throw new Error('bad node');
  };
  // root signal of every output bit
  const roots = [], outLayout = [];
  let opos = 0;
  for (const o of sheet.outputs) {
    outLayout.push({ name: o.name, from: opos, bits: o.bits, kind: o.kind, max: o.max });
    opos += o.bits;
    if (o.kind === 'bool') { roots.push(build(o.expr)); continue; }
    // priority choice: the first case whose condition holds decides the value
    const picks = [];
    let none = 1;
    for (const c of o.cases) { const w = build(c.when); picks.push([g.and(none, w), c.value]); none = g.and(none, g.not(w)); }
    for (let j = 0; j < o.bits; j++) {
      let acc = 0;
      for (const [sel, v] of picks) if ((v >> j) & 1) acc = g.or(acc, sel);
      roots.push(acc);
    }
  }
  return finish(g, nIn, roots, layout, outLayout);
}

// Keep only gates the outputs need, then append one gate per output bit so that the outputs are the
// last signals in order (TAP-02: outputs are never inputs or constants).
function finish(g, nIn, roots, layout, outLayout) {
  const base = 2 + nIn;
  // the final gate for a root re-uses its definition; constants and input bits need an inverter
  const tails = roots.map((r) => {
    if (r === 0) return [1, 1];
    if (r === 1) return [0, 0];
    if (r < base) { const t = g.not(r); return [t, t]; }
    return g.gates[r - base];
  });
  const need = new Uint8Array(g.gates.length);
  const mark = (s) => {
    const stack = [s];
    while (stack.length) {
      const x = stack.pop();
      if (x < base || need[x - base]) continue;
      need[x - base] = 1;
      stack.push(...g.gates[x - base]);
    }
  };
  tails.forEach(([a, b]) => { mark(a); mark(b); });
  const map = new Map([[0, 0], [1, 1]]);
  for (let i = 0; i < nIn; i++) map.set(2 + i, 2 + i);
  const out = [];
  g.gates.forEach(([a, b], i) => {
    if (!need[i]) return;
    map.set(base + i, base + out.length);
    out.push([map.get(a), map.get(b)]);
  });
  for (const [a, b] of tails) out.push([map.get(a), map.get(b)]);
  const bytes = new Uint8Array(out.length * 7);
  out.forEach(([a, b], i) => {
    bytes[i * 7] = 0x00;
    bytes.set([(a >> 16) & 255, (a >> 8) & 255, a & 255, (b >> 16) & 255, (b >> 8) & 255, b & 255], i * 7 + 1);
  });
  // logic depth (longest NAND chain), the figure Proof-of-Design review limits
  const depth = new Int32Array(base + out.length);
  out.forEach(([a, b], i) => (depth[base + i] = 1 + Math.max(depth[a], depth[b])));
  const nOut = roots.length;
  let maxDepth = 0;
  for (let i = out.length - nOut; i < out.length; i++) maxDepth = Math.max(maxDepth, depth[base + i]);
  return { netlist: bytes, gates: out, nIn, nOut, layout, outLayout, depth: maxDepth };
}

// ---------------------------------------------------------------- TAP-02 evaluation (NAND only)
export function simulate(c, inBits) {
  const s = new Uint8Array(2 + c.nIn + c.gates.length);
  s[1] = 1;
  for (let i = 0; i < c.nIn; i++) s[2 + i] = inBits[i] ? 1 : 0;
  const base = 2 + c.nIn;
  for (let i = 0; i < c.gates.length; i++) { const [a, b] = c.gates[i]; s[base + i] = s[a] & s[b] ? 0 : 1; }
  return s.slice(s.length - c.nOut);
}

// values {name: number} <-> bit vectors <-> LSB-first packed bytes (TAP-02 §5)
export function toBits(layout, values, n) {
  const bits = new Uint8Array(n);
  for (const f of layout) { const v = Number(values[f.name] || 0); for (let i = 0; i < f.bits; i++) bits[f.from + i] = (v >> i) & 1; }
  return bits;
}
export function fromBits(layout, bits) {
  const out = {};
  for (const f of layout) { let v = 0; for (let i = 0; i < f.bits; i++) v |= (bits[f.from + i] ? 1 : 0) << i; out[f.name] = v; }
  return out;
}
export function pack(bits) {
  const bytes = new Uint8Array(Math.ceil(bits.length / 8));
  bits.forEach((b, i) => { if (b) bytes[i >> 3] |= 1 << (i & 7); });
  return bytes;
}
export function unpack(bytes, n) {
  const bits = new Uint8Array(n);
  for (let i = 0; i < n; i++) bits[i] = (bytes[i >> 3] >> (i & 7)) & 1;
  return bits;
}

/** Compare the netlist with the rule's own meaning: every input combination when the inputs are
 *  narrow enough, otherwise boundary values of every constant plus random rows. */
export function selfCheck(sheet, c, limitBits = 18) {
  const exhaustive = c.nIn <= limitBits;
  const r = new Uint8Array(c.nIn);
  let bad = null, checked = 0;
  const one = (values) => {
    checked++;
    const want = evaluate(sheet, values);
    const got = fromBits(c.outLayout, simulate(c, toBits(c.layout, values, c.nIn)));
    if (sheet.outputs.some((o) => want[o.name] !== got[o.name])) bad = { values, want, got };
  };
  if (exhaustive) {
    for (let x = 0; x < 2 ** c.nIn && !bad; x++) {
      for (let i = 0; i < c.nIn; i++) r[i] = Math.floor(x / 2 ** i) % 2;
      const values = fromBits(c.layout, r);
      if (sheet.inputs.some((f) => values[f.name] > f.max)) continue; // outside the declared range
      one(values);
    }
  } else {
    // wider sheets: 20,000 rows, every value drawn inside its declared range
    for (let k = 0; k < 20000 && !bad; k++) one(Object.fromEntries(sheet.inputs.map((f) => [f.name, Math.floor(Math.random() * (f.max + 1))])));
  }
  return { checked, exhaustive, bad };
}

/** Rows worth testing: each constant in the rules, one below and one above, plus the ends. */
export function suggestRows(sheet, count = 12) {
  const pts = new Map(sheet.inputs.map((f) => [f.name, new Set([0, f.max])]));
  const walk = (e) => {
    if (!e) return;
    if (e.t === 'cmp') {
      const [f, c] = e.a.t === 'ref' && e.b.t === 'num' ? [e.a.name, e.b.v] : e.b.t === 'ref' && e.a.t === 'num' ? [e.b.name, e.a.v] : [null];
      if (f) for (const v of [c - 1, c, c + 1]) pts.get(f)?.add(v);
    }
    if (e.t === 'in' && e.x.t === 'ref') for (const v of [e.lo - 1, e.lo, e.hi, e.hi + 1]) pts.get(e.x.name)?.add(v);
    walk(e.a); walk(e.b); walk(e.x);
  };
  for (const o of sheet.outputs) o.kind === 'bool' ? walk(o.expr) : o.cases.forEach((c) => walk(c.when));
  const lists = sheet.inputs.map((f) => [...pts.get(f.name)].filter((v) => v >= 0 && v <= f.max).sort((a, b) => a - b));
  let seed = 7;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const pickRow = () => Object.fromEntries(sheet.inputs.map((f, i) => [f.name, lists[i][Math.floor(rnd() * lists[i].length)]]));
  // Draw many candidates, then keep one row for every different combination of answers first,
  // so the test covers each output both ways before it repeats a case.
  const groups = new Map();
  for (let k = 0; k < 1500; k++) {
    const r = pickRow();
    const key = JSON.stringify(evaluate(sheet, r));
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(r);
  }
  const rows = [];
  const pools = [...groups.values()];
  for (let round = 0; rows.length < count && pools.some((p) => p.length); round++) {
    for (const pool of pools) if (pool.length && rows.length < count) rows.push(pool.shift());
  }
  return rows;
}
