// Talking to a TapeOut processor on X Layer — read-only.
// The dry run places Rulesmith's helper code (contracts/DryRun.sol) at a scratch address through an
// eth_call state override, gives that address the tape-out fee and the transistor tokens the burn
// needs, and lets the real processor tape out and evaluate the rule inside one simulated call.
// Nothing is signed, nothing is broadcast, nothing is spent.

export const RPC = 'https://rpc.xlayer.tech';
export const PROCESSORS = [
  { name: 'FAB-Genisis', number: 323, address: '0x87bfca3494aa228ff589ab9b642143a5e8c8f9a6' },
  { name: 'TAPELIQUID', number: 265, address: '0x69f663931209096037474d7c20402232e5c762ca' },
  { name: '9898', number: 222, address: '0x60918c204f3c94630d3d793738fc36293c8405d6' },
];
// RulesmithDryRun runtime bytecode, solc 0.8.28 (optimizer 200 runs, evm paris) — source in contracts/DryRun.sol
export const HELPER_CODE = '0x6080604052600436106100295760003560e01c8063150b7a021461002e578063e7cbf06b14610078575b600080fd5b34801561003a57600080fd5b5061005a610049366004610326565b630a85bd0160e11b95945050505050565b6040516001600160e01b031990911681526020015b60405180910390f35b61008b6100863660046103a9565b61009b565b60405161006f94939291906104e6565b60008060608060005a90508b6001600160a01b0316637bd3ac1d348d8d8d8d6040518663ffffffff1660e01b81526004016100d994939291906105b0565b60206040518083038185885af11580156100f7573d6000803e3d6000fd5b50505050506040513d601f19601f8201168201806040525081019061011c91906105e2565b94505a61012990826105fb565b93508567ffffffffffffffff81111561014457610144610622565b60405190808252806020026020018201604052801561017757816020015b60608152602001906001900390816101625790505b5092508567ffffffffffffffff81111561019357610193610622565b6040519080825280602002602001820160405280156101bc578160200160208202803683370190505b50915060005b868110156102b1575a91508c6001600160a01b031663934d06ea878a8a858181106101ef576101ef610638565b9050602002810190610201919061064e565b6040518463ffffffff1660e01b815260040161021f93929190610695565b600060405180830381865afa15801561023c573d6000803e3d6000fd5b505050506040513d6000823e601f3d908101601f1916820160405261026491908101906106b8565b84828151811061027657610276610638565b60200260200101819052505a61028c90836105fb565b83828151811061029e5761029e610638565b60209081029190910101526001016101c2565b5050975097509750979350505050565b80356001600160a01b03811681146102d857600080fd5b919050565b60008083601f8401126102ef57600080fd5b50813567ffffffffffffffff81111561030757600080fd5b60208301915083602082850101111561031f57600080fd5b9250929050565b60008060008060006080868803121561033e57600080fd5b610347866102c1565b9450610355602087016102c1565b935060408601359250606086013567ffffffffffffffff81111561037857600080fd5b610384888289016102dd565b969995985093965092949392505050565b803563ffffffff811681146102d857600080fd5b600080600080600080600060a0888a0312156103c457600080fd5b6103cd886102c1565b9650602088013567ffffffffffffffff8111156103e957600080fd5b6103f58a828b016102dd565b9097509550610408905060408901610395565b935061041660608901610395565b9250608088013567ffffffffffffffff81111561043257600080fd5b8801601f81018a1361044357600080fd5b803567ffffffffffffffff81111561045a57600080fd5b8a60208260051b840101111561046f57600080fd5b602082019350809250505092959891949750929550565b60005b838110156104a1578181015183820152602001610489565b50506000910152565b600081518084526020840193506020830160005b828110156104dc5781518652602095860195909101906001016104be565b5093949350505050565b6000608082018683528560208401526080604084015280855180835260a08501915060a08160051b86010192506020870160005b8281101561056657609f1987860301845281518051808752610543816020890160208501610486565b601f01601f1916959095016020908101955093840193919091019060010161051a565b50505050828103606084015261057c81856104aa565b979650505050505050565b81835281816020850137506000828201602090810191909152601f909101601f19169091010190565b6060815260006105c4606083018688610587565b63ffffffff9485166020840152929093166040909101529392505050565b6000602082840312156105f457600080fd5b5051919050565b8181038181111561061c57634e487b7160e01b600052601160045260246000fd5b92915050565b634e487b7160e01b600052604160045260246000fd5b634e487b7160e01b600052603260045260246000fd5b6000808335601e1984360301811261066557600080fd5b83018035915067ffffffffffffffff82111561068057600080fd5b60200191503681900382131561031f57600080fd5b8381526040602082015260006106af604083018486610587565b95945050505050565b6000602082840312156106ca57600080fd5b815167ffffffffffffffff8111156106e157600080fd5b8201601f810184136106f257600080fd5b805167ffffffffffffffff81111561070c5761070c610622565b604051601f8201601f19908116603f0116810167ffffffffffffffff8111828210171561073b5761073b610622565b60405281815282820160200186101561075357600080fd5b6106af82602083016020860161048656fea2646970667358221220a5771a509283ca4da6cb0c9f95db89ae65a9007f49a46fccb424c82afbe7b5fe64736f6c634300081c0033';
const SCRATCH = '0x00000000000000000000000000000000d7a1d7a1';
const PAYER = '0x000000000000000000000000000000000000c0de';
// OpenZeppelin ERC1155Upgradeable namespaced storage (ERC-7201 "openzeppelin.storage.ERC1155"): _balances
const ERC1155_SLOT = '88be536d5240c274a3b1d3a1be54482fd9caa294f08c62a7cde569f49a3c4500';
const SEL = { fee: 'adfb2b69', transistors: '6fbd1719', nextId: '61b8ce8c', name: '06fdde03', run: 'e7cbf06b', tapeout: '7bd3ac1d' };

// ---------------------------------------------------------------- keccak-256 (for storage keys)
const RC = [1n, 0x8082n, 0x800000000000808an, 0x8000000080008000n, 0x808bn, 0x80000001n, 0x8000000080008081n, 0x8000000000008009n, 0x8an, 0x88n, 0x80008009n, 0x8000000an,
  0x8000808bn, 0x800000000000008bn, 0x8000000000008089n, 0x8000000000008003n, 0x8000000000008002n, 0x8000000000000080n, 0x800an, 0x800000008000000an, 0x8000000080008081n,
  0x8000000000008080n, 0x80000001n, 0x8000000080008008n];
const ROT = [0, 1, 62, 28, 27, 36, 44, 6, 55, 20, 3, 10, 43, 25, 39, 41, 45, 15, 21, 8, 18, 2, 61, 56, 14];
const M64 = (1n << 64n) - 1n;
const rotl = (x, n) => (n ? ((x << BigInt(n)) | (x >> BigInt(64 - n))) & M64 : x);
export function keccak256(bytes) {
  const rate = 136, A = new Array(25).fill(0n);
  const msg = new Uint8Array(Math.ceil((bytes.length + 1) / rate) * rate);
  msg.set(bytes); msg[bytes.length] ^= 0x01; msg[msg.length - 1] ^= 0x80;
  for (let off = 0; off < msg.length; off += rate) {
    for (let i = 0; i < rate / 8; i++) { let v = 0n; for (let b = 7; b >= 0; b--) v = (v << 8n) | BigInt(msg[off + i * 8 + b]); A[i] ^= v; }
    for (let r = 0; r < 24; r++) {
      const C = [0, 1, 2, 3, 4].map((x) => A[x] ^ A[x + 5] ^ A[x + 10] ^ A[x + 15] ^ A[x + 20]);
      for (let x = 0; x < 5; x++) { const d = C[(x + 4) % 5] ^ rotl(C[(x + 1) % 5], 1); for (let y = 0; y < 25; y += 5) A[y + x] ^= d; }
      const B = new Array(25);
      for (let x = 0; x < 5; x++) for (let y = 0; y < 5; y++) B[y + 5 * ((2 * x + 3 * y) % 5)] = rotl(A[x + 5 * y], ROT[x + 5 * y]);
      for (let x = 0; x < 5; x++) for (let y = 0; y < 25; y += 5) A[y + x] = B[y + x] ^ (~B[y + ((x + 1) % 5)] & B[y + ((x + 2) % 5)] & M64);
      A[0] ^= RC[r];
    }
  }
  let out = '';
  for (let i = 0; i < 4; i++) for (let b = 0; b < 8; b++) out += Number((A[i] >> BigInt(8 * b)) & 255n).toString(16).padStart(2, '0');
  return out;
}
const hexBytes = (h) => Uint8Array.from(h.replace(/^0x/, '').match(/../g) || [], (x) => parseInt(x, 16));
const w = (v) => BigInt(v).toString(16).padStart(64, '0');
const a = (x) => x.toLowerCase().replace(/^0x/, '').padStart(64, '0');
const hx = (u8) => [...u8].map((x) => x.toString(16).padStart(2, '0')).join('');
const dyn = (u8) => w(u8.length) + hx(u8).padEnd(Math.ceil(u8.length / 32) * 64, '0');

function balanceKey(holder, id) {
  const inner = keccak256(hexBytes(w(id) + ERC1155_SLOT));
  return '0x' + keccak256(hexBytes(a(holder) + inner));
}

// ---------------------------------------------------------------- JSON-RPC
let seq = 1;
async function rpc(method, params) {
  for (let t = 0; t < 3; t++) {
    try {
      const r = await fetch(RPC, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: seq++, method, params }) });
      const j = await r.json();
      if (j.error) { const e = new Error(j.error.message || 'node error'); e.data = j.error.data; throw e; }
      return j.result;
    } catch (e) {
      if (e.data !== undefined || t === 2) throw e;
      await new Promise((res) => setTimeout(res, 700 * (t + 1)));
    }
  }
}
const ethCall = (to, data, block = 'latest', extra = {}, overrides) => rpc('eth_call', overrides ? [{ to, data, ...extra }, block, overrides] : [{ to, data, ...extra }, block]);

export async function processorFacts(cpu) {
  const block = Number(await rpc('eth_blockNumber', []));
  const tag = '0x' + block.toString(16);
  const [fee, tr, next, nm, gasPrice] = await Promise.all([
    ethCall(cpu, '0x' + SEL.fee, tag), ethCall(cpu, '0x' + SEL.transistors, tag), ethCall(cpu, '0x' + SEL.nextId, tag),
    ethCall(cpu, '0x' + SEL.name, tag).catch(() => '0x'), rpc('eth_gasPrice', []),
  ]);
  return { block, fee: BigInt(fee), transistors: '0x' + tr.slice(26), nextId: Number(BigInt(next)), name: decodeString(nm), gasPrice: BigInt(gasPrice) };
}

function decodeString(h) {
  const x = (h || '').replace(/^0x/, '');
  if (x.length < 128) return '';
  const n = parseInt(x.slice(64, 128), 16);
  return new TextDecoder().decode(hexBytes(x.slice(128, 128 + n * 2)));
}

function decodeRevert(e) {
  const d = (e.data || '').replace(/^0x/, '');
  if (d.startsWith('08c379a0')) return { reason: decodeString('0x' + d.slice(8)) };
  if (d.startsWith('03dee4c5')) return { needTokenId: Number(BigInt('0x' + d.slice(8 + 192, 8 + 256))) };
  return { reason: e.message || 'reverted' };
}

/** Tape out `netlist` on `cpu` and evaluate every packed input row on the new circuit — simulated. */
export async function dryRun(cpu, facts, netlist, nIn, nOut, rows) {
  const tag = '0x' + facts.block.toString(16);
  let rowsEnc = w(rows.length);
  const encs = rows.map(dyn);
  let off = rows.length * 32;
  for (const e of encs) { rowsEnc += w(off); off += e.length / 2; }
  rowsEnc += encs.join('');
  const net = dyn(netlist);
  const data = '0x' + SEL.run + a(cpu) + w(160) + w(nIn) + w(nOut) + w(160 + net.length / 2) + net + rowsEnc;
  let tokenId = 0;
  for (let attempt = 0; attempt < 2; attempt++) {
    const overrides = {
      [PAYER]: { balance: '0x' + (10n ** 21n).toString(16) },
      [SCRATCH]: { code: HELPER_CODE },
      [facts.transistors]: { stateDiff: { [balanceKey(SCRATCH, tokenId)]: '0x' + w(2n ** 64n) } },
    };
    try {
      const out = await ethCall(SCRATCH, data, tag, { from: PAYER, value: '0x' + facts.fee.toString(16), gas: '0x1c9c380' }, overrides);
      return { ok: true, block: facts.block, ...decodeRun(out) };
    } catch (e) {
      const r = decodeRevert(e);
      if (r.needTokenId !== undefined && r.needTokenId !== tokenId) { tokenId = r.needTokenId; continue; }
      return { ok: false, block: facts.block, reason: r.reason || 'The processor refused the netlist.' };
    }
  }
  return { ok: false, block: facts.block, reason: 'Could not satisfy the transistor burn in simulation.' };
}

function decodeRun(h) {
  const x = h.replace(/^0x/, '');
  const word = (byte) => BigInt('0x' + x.slice(byte * 2, byte * 2 + 64));
  const id = Number(word(0)), tapeoutGas = Number(word(32));
  const oOuts = Number(word(64)), oGas = Number(word(96));
  const n = Number(word(oOuts));
  const outs = [];
  for (let i = 0; i < n; i++) {
    const at = oOuts + 32 + Number(word(oOuts + 32 + 32 * i));
    const len = Number(word(at));
    outs.push(hexBytes(x.slice((at + 32) * 2, (at + 32 + len) * 2)));
  }
  const gas = [];
  for (let i = 0; i < Number(word(oGas)); i++) gas.push(Number(word(oGas + 32 + 32 * i)));
  return { id, tapeoutGas, outs, evalGas: gas };
}

/** Gas a real tape-out transaction of this netlist would use (estimated with the same overrides). */
export async function tapeoutGas(cpu, facts, netlist, nIn, nOut) {
  const data = '0x' + SEL.tapeout + w(96) + w(nIn) + w(nOut) + dyn(netlist);
  for (let tokenId = 0, k = 0; k < 2; k++) {
    try {
      const g = await rpc('eth_estimateGas', [{ from: PAYER, to: cpu, data, value: '0x' + facts.fee.toString(16) }, 'latest',
        { [PAYER]: { balance: '0x' + (10n ** 21n).toString(16) }, [facts.transistors]: { stateDiff: { [balanceKey(PAYER, tokenId)]: '0x' + w(2n ** 64n) } } }]);
      return Number(BigInt(g));
    } catch (e) {
      const r = decodeRevert(e);
      if (r.needTokenId !== undefined && r.needTokenId !== tokenId) { tokenId = r.needTokenId; continue; }
      return null;
    }
  }
  return null;
}
