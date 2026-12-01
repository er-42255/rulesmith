// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

/// Rulesmith dry-run helper. Never deployed: Rulesmith places this runtime code at a scratch
/// address through an eth_call state override, so a rule can be taped out and evaluated by the
/// real TapeOut processor contract inside one simulated call. Nothing is sent, nothing is spent.
interface IProcessor {
    function tapeout(bytes calldata netlist, uint32 nIn, uint32 nOut) external payable returns (uint256);
    function eval(uint256 id, bytes calldata inputs) external view returns (bytes memory);
}

contract RulesmithDryRun {
    /// Tapes out `netlist` on `cpu` (fee forwarded from msg.value), then evaluates every input row
    /// on the new circuit and reports the gas each evaluation used.
    function run(address cpu, bytes calldata netlist, uint32 nIn, uint32 nOut, bytes[] calldata rows)
        external
        payable
        returns (uint256 id, uint256 tapeoutGas, bytes[] memory outs, uint256[] memory evalGas)
    {
        uint256 g = gasleft();
        id = IProcessor(cpu).tapeout{value: msg.value}(netlist, nIn, nOut);
        tapeoutGas = g - gasleft();
        outs = new bytes[](rows.length);
        evalGas = new uint256[](rows.length);
        for (uint256 i = 0; i < rows.length; i++) {
            g = gasleft();
            outs[i] = IProcessor(cpu).eval(id, rows[i]);
            evalGas[i] = g - gasleft();
        }
    }

    /// The new circuit NFT is minted to this helper during the simulation.
    function onERC721Received(address, address, uint256, bytes calldata) external pure returns (bytes4) {
        return 0x150b7a02;
    }
}
