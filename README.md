# Rulesmith

**A short, readable rule sheet in. A TapeOut circuit out — taped out and tested by the real X Layer processor before you spend anything.**

Live: https://er-42255.github.io/rulesmith/

![Rulesmith](docs/rulesmith.png)

A rule taped out on TapeOut can never be edited. That is the point — and the risk. Projects on X Layer already lean on it: Fengce seals wallet limits in circuits, Payproof payout rules, Sworn fund rules, TapeLock escrow release, Nandout fee tiers and launch gates. Each of those circuits is a netlist of NAND gates, and a single wrong gate is permanent. Rulesmith is the workbench I wanted while reading those projects.

## ① What you do

```
input amount 0..4095
input hour 0..23
input knownRecipient yes/no
input paymentsThisHour 0..15
output allow = amount <= 500 and knownRecipient and paymentsThisHour < 6 and not hour in 1..5
output needsSecondSigner = amount > 500 and amount <= 2000 and knownRecipient
```

1. Write the rule sheet — numbers with ranges, yes/no switches, comparisons, `and` / `or` / `not`, ranges like `hour in 9..17`, and multi-way outputs like `tier 0..3 = 3 if volume >= 500, 2 if volume >= 100, else 0`. Four templates to start from: agent wallet guard, fee tier, escrow release, grant eligibility.
2. Read it back. Rulesmith rewrites every output as a sentence, so a reviewer who never reads code can say "yes, that is the rule".
3. Look at the circuit. NAND count (= transistor tokens burned at tape-out), logic depth, netlist size, and which bits carry which input.
4. Test it on X Layer. Pick a processor, press one button, and the real processor tapes out the rule and evaluates every test row — inside one simulated call.
5. Take it with you: the netlist bytes, a Solidity caller that packs the inputs, and a rule card (JSON) with the sheet, the netlist and the dry-run receipt.

## ② What happens on the chain

The dry run is what makes the difference. Rulesmith sends one `eth_call` to X Layer with a state override:

- a small helper contract (`contracts/DryRun.sol`, compiled with solc 0.8.28) is placed at a scratch address — it is never deployed;
- that address is given the tape-out fee and the transistor tokens the burn needs (ERC-1155 balance slot of the processor's `transistors()` contract);
- the helper calls the processor's real `tapeout(netlist, nIn, nOut)`, then its real `eval(id, inputs)` for every row, measuring gas.

What comes back:

- ✓ whether the processor accepts the netlist — a malformed one fails with the contract's own reason, e.g. `NAND: future signal`;
- ✓ the circuit id it would get if taped out now;
- ✓ the outputs of every row, computed by the processor itself, next to what the sheet says;
- ✓ tape-out gas (`eth_estimateGas` with the same override), the processor's `TAPEOUT_FEE`, and the gas of each later `eval()`.

Example from the wallet guard above, in the run shown in the demo video (block 77,314,289): FAB-Genisis accepted the 75-gate netlist, 10 of 10 rows matched, and the rule would have become circuit #7180 at that block; tape-out ≈ 445,396 gas + 0.0013 OKB fee + 75 transistor tokens, then about 186,000 gas per later check — a cost worth knowing before a rule is called on every payment, which is exactly why the dry run reports it.

Before any of that, a compiler self-check compares the netlist with the sheet's own meaning — on every possible input when the inputs fit in 18 bits, otherwise on 20,000 inputs drawn inside every declared range.

**Already have a netlist?** The same dry run accepts any TAP-02 bytes — hand-built, compiled elsewhere or optimised. Paste the hex, give the pin counts, and the processor tapes it out and evaluates every row; a netlist it would refuse is refused with the contract's own reason ("Load a broken example" shows `NAND: future signal`).

## ③ What I tried, what broke, what changed

| Tried | Blocked by | Changed to |
|---|---|---|
| Testing only in a local simulator | A simulator that agrees with itself proves little; the processor is the judge | Dry-run tape-out + `eval()` on the real contract |
| A plain `eth_call` to `tapeout` | It stops at the fee check, then at the transistor burn (`ERC1155InsufficientBalance`) | State override: fee balance + transistor balance for the scratch address |
| Calling `tapeout` then `eval` | Two calls cannot share simulated state | One helper contract that does both in a single call |
| Outputs anywhere in the netlist | TAP-02: outputs are the last `nOut` signals and never inputs or constants | The compiler re-emits each output gate at the end, adding an inverter only when an output is a bare input |
| Random test rows | Most random rows say "no" to everything | Edge cases around every constant, picked so each output is seen both ways |

## ④ Where it sits next to Forgeout

Forgeout (6.2.272.tape) compiles and optimises TapeOut circuits and proves the cheaper circuit identical to the original. Rulesmith starts one step earlier and ends one step later: the input is a rule sheet the people who approve a rule can read, and the output is checked by the processor that will run it, before anything is taped out. A netlist from any compiler or optimiser can be pasted into the dry run.

## ⑤ TapeOut pieces used

X Layer mainnet, chain 196, `https://rpc.xlayer.tech`.

| Piece | Address / reference | Used for |
|---|---|---|
| Processor contracts | FAB-Genisis `0x87bfca3494aa228ff589ab9b642143a5e8c8f9a6`, TAPELIQUID `0x69f663931209096037474d7c20402232e5c762ca`, 9898 `0x60918c204f3c94630d3d793738fc36293c8405d6`, or any processor address | `tapeout`, `eval`, `TAPEOUT_FEE`, `nextId`, `name`, `transistors` |
| Transistor token (ERC-1155) | `0xbe6f94115d32f3ac3252bc4626573e739beeb714` (from `transistors()`) | balance slot overridden in simulation only |
| Netlist format | TAP-02 (NAND records, backward references, LSB-first packing) | compiler output and input packing |

Circuit IDs: a rule gets its ID when its owner tapes it out; the dry run reports the ID it would receive.

## ⑥ Who it is for, and how they find it

- **Teams that encode rules in circuits** — agent-wallet limits, fee tiers, escrow and payout rules, launch gates. Reach: the X Layer and TapeOut builder channels where those projects ship, with a rule card for their own published rule as the opening message.
- **People who must approve a rule but do not read gates** — DAO members, finance and compliance staff. Reach: the read-back sentence and the rule card get shared in governance threads; every card links back.
- **Web2 operators** who want a rule nobody can quietly change — grant programs, loyalty tiers, refund policies. Reach: the templates double as landing pages for each use case.

## ⑦ Revenue model (built: free workbench and dry runs; planned: paid tiers and prices)

- Free: the workbench, the dry run, the exports — live today.
- Tape-out service for teams without a wallet setup: planned at **5 USDT per rule**, plus the processor's own fee.
- Team workspace — versioned rule sheets, review sign-off, and a re-run of every saved test against each new processor version: planned at **15 USDT per team per month**.
- Template marketplace for audited rule templates: authors keep 80% of each sale.

## ⑧ Why users pay and keep using it

A taped-out rule is permanent, and fixing a mistake means a new circuit, a new integration and a public explanation. One dry run that catches an off-by-one costs nothing; the tape-out service and workspace are cheaper than one wrong rule. Teams come back because rules change — every new tier, limit or policy is a new circuit, and the workspace keeps the history and the tests.

## ⑨ Built for this event

Rulesmith is a new project, written during X Layer TapeOut Accelerate (Oct–Dec 2026).

## Run it locally

```
python -m http.server 8000          # then open http://localhost:8000
node test/test_rules.mjs            # compiler self-checks
node test/test_chain.mjs            # dry run against X Layer mainnet
```

## License

MIT — see `LICENSE`.
