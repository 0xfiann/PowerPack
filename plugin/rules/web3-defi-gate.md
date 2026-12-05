---
trigger: glob
globs: "**/*.sol, **/foundry.toml, **/hardhat.config.*, **/Anchor.toml, **/programs/**/*.rs"
---

# Web3 & DeFi Safety Gate

When creating, editing, or auditing smart contracts, DeFi interactions, or trading/on-chain scripts:
1. **Load `web3-defi-engineering`**: Read the `web3-defi-engineering` skill before modifying token math, swap/bridge paths, signer logic, or contract state.
2. **Exact Arithmetic Only**: Use integer base units (`BigInt` / `uint256` / `u64` / `Decimal`) for balances, prices, fees, and slippage — never IEEE-754 floats.
3. **Pre-Broadcast & Invariant Bounds**: Enforce explicit `amountOutMin` / slippage caps, deadlines, allowance bounds, checks-effects-interactions (reentrancy guard), and dry-run simulation (`eth_call` / `forge test` / `anchor test`) before broadcast.
4. **Zero Secret Leaks**: Never write raw private keys, mnemonics, or live RPC API keys into tracked files; always load via env vars or untracked credential stores.
5. **Security Audit**: Before finalizing non-trivial contract or signer changes, verify with `security-auditor` and `code-reviewer`.
