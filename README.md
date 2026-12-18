<p align="center">
  <img src=".github/assets/hero.svg" width="100%" alt="UNICORE ($UCORE) on Ethereum: all-time-high market cap $2.0M">
</p>

<p align="center">
  <a href="https://gmgn.ai/eth/token/0xd4e43c86334940a246daae8908c9b3cfb97c6817"><img src=".github/assets/btn-chart.svg" height="34" alt="UNICORE chart on GMGN"></a>&nbsp;
  <a href="https://x.com/unicorev4"><img src=".github/assets/btn-x.svg" height="34" alt="UNICORE on X"></a>
</p>

**UNICORE** is a collectible reward economy built on a Uniswap v4 hook. The supply is fixed at 10,000 tokens, and every whole token you hold is a live on-chain object with its own rarity. A flat 3% tax on every swap is paid back to holders in ETH, weighted by the rarity of what they hold. It launched on Ethereum and peaked at a **$2M** market cap.

This repository is the web app: the landing page, swap, dashboard, peer-to-peer market, arena, live stats and docs.

> [!NOTE]
> The hosted site is offline. The app still runs locally against Ethereum mainnet: see [Run locally](#run-locally).

## How it works

<img src=".github/assets/how.svg" width="100%" alt="How UNICORE works: buy on Uniswap v4, an object is minted, every swap pays 3%, holders earn ETH">

Each object is rolled into a rarity tier when it is minted. The odds and weights are set in the contract:

| Rarity | Mint odds | Reward weight | Share of rewards |
| :-- | --: | --: | --: |
| Common | 65% | 100 | 1x |
| Uncommon | 20% | 200 | 2x |
| Rare | 10% | 300 | 3x |
| Mythic | 5% | 500 | 5x |

- **Buy** across a whole-token threshold and a new object is minted to you with a fresh roll. Entropy is restamped on every swap, so two buys in the same block can roll differently.
- **Sell** below a threshold and your lowest-indexed object closes for good. Fractional balances trade normally but activate nothing.
- **Rewards** accumulate as ETH in the hook. Anyone can call `normalize()` to push them to the distributor, which pays each holder their rarity weight's share of the total.
- **Trade objects** peer to peer on the built-in market (3% fee), which moves an object intact instead of closing it.

## Screens

<img src=".github/assets/screens.svg" width="100%" alt="UNICORE screens: dashboard, market, arena and stats">

## Contracts

Ethereum mainnet.

| Contract | Address |
| :-- | :-- |
| UNICORE: the token and object registry | [`0xd4e43c86334940a246daae8908c9b3cfb97c6817`](https://etherscan.io/token/0xd4e43c86334940a246daae8908c9b3cfb97c6817) |
| UnicoreHook: the 3% Uniswap v4 hook | [`0x80a26a3650d03b6332f0d88450D5c396a2C880Cc`](https://etherscan.io/address/0x80a26a3650d03b6332f0d88450D5c396a2C880Cc) |
| UnicoreMarketplace: peer-to-peer objects | [`0xfaaffC9D8316fEB2F55709fEA564161506dc1ee2`](https://etherscan.io/address/0xfaaffC9D8316fEB2F55709fEA564161506dc1ee2) |
| WrappedUnicore: ERC-721 wrapper for OpenSea | [`0xa84B5d0435F75Cd99d7128cf6fcA473b591d40Df`](https://etherscan.io/address/0xa84B5d0435F75Cd99d7128cf6fcA473b591d40Df) |

Addresses and ABIs live in [`src/contracts.ts`](src/contracts.ts).

## Stack

React 19 · TypeScript 5.9 · Vite 7 · ethers 6 · three.js · WalletConnect v2 · OpenSea SDK + Seaport

## Run locally

Requires Node 20 or later.

```bash
npm install
npm run dev
```

Then open <http://127.0.0.1:5173>. Data comes straight from mainnet through a public RPC, with prices from DexScreener and CoinGecko, so no backend is needed.

Both keys are optional. To enable them, copy [`.env.example`](.env.example) to `.env.local`:

| Variable | What it enables |
| :-- | :-- |
| `VITE_WC_PROJECT_ID` | The WalletConnect picker for mobile and non-injected wallets. Without it, wallets fall back to MetaMask deep links. |
| `VITE_OPENSEA_API_KEY` | OpenSea listing from the dashboard |

`npm run build` type-checks and writes a static build to `dist/`.

## Project layout

```text
src/
  Landing.tsx     landing page and protocol overview
  Swap.tsx        buy page that hands off to Uniswap
  Dashboard.tsx   wallet slots, objects and ETH rewards
  Market.tsx      peer-to-peer object market
  Arena.tsx       rarity card game (Card3D, Dice3D)
  Stats.tsx       live protocol telemetry
  Docs.tsx        how the protocol works
  contracts.ts    addresses and ABIs
  useWallet.ts    injected and WalletConnect wallets
public/landing/   art, hero video, rarity references
```

## License

MIT. See [LICENSE](LICENSE).

---

<sub>Built by <a href="https://github.com/BastianMIllan">Bastian Milan</a> · <a href="https://x.com/Kvothe_Web3">@Kvothe_Web3</a></sub>
