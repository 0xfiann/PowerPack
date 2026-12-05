---
name: web3-defi-engineering
description: Auto-activate for crypto, Web3, DeFi, smart contracts (Solidity/Foundry/Hardhat, EVM viem/ethers, Solana Anchor/web3.js), DEX swaps/bridges, on-chain bots, MEV/Flashbots, and algorithmic crypto/forex trading systems.
---

# Web3, DeFi & Algorithmic Trading Engineering Playbook

Use this playbook across smart contracts, EVM/Solana clients, DEX/bridge routers, on-chain automation, and crypto/forex execution engines so precision, simulation, and fund-safety invariants are enforced from line one.

## 1. Non-Negotiable Financial & On-Chain Invariants
1. **Zero Floating-Point Token/Price Math**: Never use JS `Number` (`float64`) for token balances, wei/lamports, order sizes, or PnL accounting. Use `BigInt` + explicit token `decimals` (`parseUnits`/`formatUnits` in `viem`/`ethers` v6) or `Decimal` (`decimal.js` / Python `decimal.Decimal` with explicit rounding mode) for orderbook/forex tick math.
2. **Mandatory Pre-Broadcast Simulation**: Always simulate state-changing transactions (`simulateContract` / `eth_call` / Solana `simulateTransaction` / Foundry fork test) before broadcasting live transactions, unless racing a deterministic block trigger where simulation latency is explicitly traded off.
3. **Explicit Slippage, Deadline & Allowance Bounds**:
   - Never hardcode `amountOutMin = 0` or infinite deadlines (`type(uint256).max`) in production swaps. Compute `minAmountOut` from independent quote/oracle state with explicit `slippageBps`.
   - Prefer exact-amount ERC-20 `approve` or EIP-2612 `permit` / Permit2 with expiration over unbounded `MaxUint256` approvals unless gas amortization is explicitly requested.
4. **Nonce, Gas & Stuck-Tx Resilience**:
   - Track pending nonces (`pending` vs `latest`), guard concurrent wallet broadcasts with an in-process mutex/queue, and implement EIP-1559 replacement bumps (`>= +12.5%` `maxPriorityFeePerGas` & `maxFeePerGas`) + RPC failover (`wss://` subscriptions with auto-reconnect + HTTP fallback).
   - Use private mempool relays (`eth_sendPrivateTransaction` / Flashbots bundles / Jito bundles) when transactions carry sandwich/front-run MEV risk.

## 2. Smart Contract Security Checklist (Solidity / Anchor)
- **CEI & Reentrancy**: Enforce Checks-Effects-Interactions + `ReentrancyGuard` (`nonReentrant`), including read-only reentrancy across external vault/LP callbacks (`ERC721.onERC721Received`, ERC-777/hooks, Uniswap v4 hooks, ETH `call{value: ...}`).
- **Oracles & Pricing**: Never price collateral or mints off manipulable single-block AMM spot reserves; verify Chainlink `updatedAt` staleness, `answeredInRound`, and L2 sequencer uptime feeds.
- **Signatures & Replay**: Bind EIP-712 domain separators (`chainId`, `verifyingContract`), monotonic/bitmap nonces, and `deadline`; check `ecrecover != address(0)` or use OpenZeppelin `ECDSA`.
- **Arithmetic & Token Quirks**: Multiply before dividing; handle fee-on-transfer, rebasing, and non-boolean `USDT`-style ERC-20 transfers via `SafeERC20`.

## 3. Trading Bot Risk & Execution Guardrails
- Enforce exchange tick-size / lot-size rounding (`stepSize`, `tickSize`, `minNotional`) before order submission.
- Implement idempotent `clientOrderId`, hard max-position / max-drawdown circuit breakers, and post-fill reconciliation against live exchange/on-chain balances.
- Never print raw private keys, mnemonics, seed phrases, or exchange API secrets in logs, errors, or chat (`SOUL.md` Section 6). Query `context7` first for `viem`, `ethers` v6, `ccxt`, or `@solana/web3.js` APIs.
