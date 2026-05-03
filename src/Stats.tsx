// Stats page — public read-only protocol metrics. Mirrors Dashboard's nav + hero +
// stat-strip shell so the entire page styling comes from dashboard-world.css with
// zero new CSS. Three top-line numbers (volume, burned objects, ETH to rewards)
// plus a small "since launch" line and a couple of supporting figures.
//
// Data sources (all read-only, no wallet required):
//   - Volume: Swap events on PoolManager filtered by our poolId, sum |amount0|.
//   - Burned objects: token.totalMinted() - token.activeObjectCount().
//   - Rewards: token.totalDepositedRewards() + hook physical ETH + hook ERC-6909
//     claims (so the figure is "all tax routed since launch", not just what's
//     been normalize()'d so far).

import { useEffect, useMemo, useRef, useState } from "react";
import { ethers } from "ethers";
import { Activity, ExternalLink, Flame, Gem, Layers3, Zap } from "lucide-react";
import { CONTRACTS, MAINNET_CHAIN_HEX, MAINNET_CHAIN_ID, TOKEN_ABI } from "./contracts";
import { formatUnits, shortAddress, useWallet } from "./useWallet";
import { WalletNavButton } from "./WalletNavButton";

// ---- on-chain constants ----------------------------------------------------

// v4 PoolManager — used for reading hook ERC-6909 claims (unredeemed tax that
// bumps "pending" rewards) AND for the on-chain Swap-event volume fallback
// when the Dexscreener API is blocked client-side (e.g. Brave Shields).
const POOL_MANAGER = "0x000000000004444c5dc75cB358380D2e3dE08A90";
// poolId for our ETH/UCORE/1%/200/hook v4 pool. Used by the fallback scanner.
const POOL_ID = "0xd7548773775d7d8c65bec6b615e907a06784e43b263a5db06d89e5dc665a1ed5";
const SWAP_TOPIC = ethers.id("Swap(bytes32,address,int128,int128,uint160,uint128,int24,uint24)");
// Block where UnicoreToken was deployed — start of all swap history.
const DEPLOY_BLOCK = 25011725n;

// Read-only RPC fallback used when a user lands on /stats without a wallet
// connected. Single eth_call workload (token + PoolManager view reads).
const PUBLIC_RPC = "https://ethereum-rpc.publicnode.com";

// ---- data shapes -----------------------------------------------------------

type StatsData = {
  // Volume across ALL pools / all DEXes that trade UCORE (aggregated by
  // Dexscreener). USD-denominated since pools can be paired with ETH, USDC,
  // etc. — single token-level figure that captures the full market activity.
  volumeUsd: number;
  pairCount: number;          // how many pools trade UCORE
  burnedObjects: number;      // closed slots (transferred / sold), still accounted for
  totalMinted: number;        // every slot ever born
  activeObjects: number;      // currently held by non-LP wallets
  rewardsDeposited: bigint;   // already pushed to holders via normalize() — the headline
  rewardsPending: bigint;     // sitting in hook waiting for next normalize
  totalSupply: bigint;
  loaded: boolean;
};

const EMPTY: StatsData = {
  volumeUsd: 0,
  pairCount: 0,
  burnedObjects: 0,
  totalMinted: 0,
  activeObjects: 0,
  rewardsDeposited: 0n,
  rewardsPending: 0n,
  totalSupply: 0n,
  loaded: false,
};

// ---- read-only provider helper --------------------------------------------

function useReadProvider() {
  const wallet = useWallet();
  const cached = useRef<ethers.Provider | null>(null);

  return useMemo(() => {
    return async (): Promise<ethers.Provider> => {
      if (cached.current) return cached.current;
      // Prefer the wallet's provider if connected (zero extra RPC config) but fall
      // back to a public node so the page works for cold visitors.
      try {
        if (wallet.account) {
          const browser = await wallet.getBrowserProvider();
          cached.current = browser;
          return browser;
        }
      } catch {
        // ignore — fall through to public RPC
      }
      const fallback = new ethers.JsonRpcProvider(PUBLIC_RPC, {
        chainId: Number(MAINNET_CHAIN_ID),
        name: "mainnet",
      });
      cached.current = fallback;
      return fallback;
    };
  }, [wallet]);
}

// ---- token-level volume (aggregated across ALL pools / DEXes) -------------

/**
 * Sum 24h USD volume across every pair on every DEX that trades UCORE,
 * via Dexscreener's public aggregator. This gives a true "token volume"
 * figure rather than just our v4 pool — third parties may have spun up
 * additional pools (different fee tiers, USDC pairs, secondary DEXes)
 * and they all contribute to the token's true trading activity.
 *
 * Dexscreener returns multiple pairs; we filter to the ones where UCORE
 * is the BASE token (so we don't accidentally count a pool where UCORE
 * is the QUOTE in some weird inverse pairing).
 */
async function fetchTokenVolume(): Promise<{ volumeUsd: number; pairCount: number; failed: boolean }> {
  // Hard 8-second timeout. If Dexscreener / the user's network / Brave shields
  // block the request, we give up and fall back rather than leaving the card
  // stuck in "Aggregating…" forever.
  const ctrl = new AbortController();
  const timeoutId = setTimeout(() => ctrl.abort(), 8_000);
  try {
    const res = await fetch(
      `https://api.dexscreener.com/latest/dex/tokens/${CONTRACTS.token}`,
      { headers: { Accept: "application/json" }, signal: ctrl.signal },
    );
    clearTimeout(timeoutId);
    if (!res.ok) return { volumeUsd: 0, pairCount: 0, failed: true };
    const data = (await res.json()) as { pairs?: DexscreenerPair[] };
    const pairs = data.pairs ?? [];
    const tokenLower = CONTRACTS.token.toLowerCase();
    let volumeUsd = 0;
    let pairCount = 0;
    for (const pair of pairs) {
      if (pair.baseToken?.address?.toLowerCase() !== tokenLower) continue;
      const v = Number(pair.volume?.h24 ?? 0);
      if (Number.isFinite(v) && v > 0) {
        volumeUsd += v;
        pairCount += 1;
      }
    }
    return { volumeUsd, pairCount, failed: false };
  } catch (err) {
    clearTimeout(timeoutId);
    console.warn("[stats] Dexscreener volume fetch failed:", err);
    return { volumeUsd: 0, pairCount: 0, failed: true };
  }
}

type DexscreenerPair = {
  baseToken?: { address?: string };
  volume?: { h24?: number };
};

/**
 * On-chain fallback: scan v4 PoolManager Swap events for our poolId, sum
 * |amount0| (ETH side). Single-pool only (no cross-DEX aggregation), but
 * always works because it goes through the user's existing RPC connection
 * — no third-party API to block.
 *
 * Returns volume in ETH wei. Caller converts to USD if it has an ETH price.
 */
async function fetchPoolVolumeFromChain(provider: ethers.Provider): Promise<bigint> {
  let volume = 0n;
  let head: bigint;
  try {
    head = BigInt(await provider.getBlockNumber());
  } catch {
    return 0n;
  }
  // Walk in 5000-block windows — any public RPC handles this.
  const CHUNK = 5000n;
  for (let from = DEPLOY_BLOCK; from <= head; from += CHUNK + 1n) {
    const to = from + CHUNK > head ? head : from + CHUNK;
    let logs: ethers.Log[];
    try {
      logs = await provider.getLogs({
        address: POOL_MANAGER,
        topics: [SWAP_TOPIC, POOL_ID],
        fromBlock: Number(from),
        toBlock: Number(to),
      });
    } catch {
      continue; // skip flaky window
    }
    for (const log of logs) {
      try {
        const decoded = ethers.AbiCoder.defaultAbiCoder().decode(
          ["int128", "int128", "uint160", "uint128", "int24", "uint24"],
          log.data,
        );
        const amount0 = decoded[0] as bigint;
        volume += amount0 < 0n ? -amount0 : amount0;
      } catch {
        // malformed log; skip
      }
    }
  }
  return volume;
}

/**
 * Spot ETH/USD price for converting on-chain volume (in ETH) to USD when the
 * Dexscreener fetch is blocked. Uses a public CoinGecko endpoint (no key,
 * permissive CORS). Falls back to ~$2300 hardcode if even this fails so the
 * card always has a number.
 */
async function fetchEthUsdPrice(): Promise<number> {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), 5_000);
  try {
    const r = await fetch(
      "https://api.coingecko.com/api/v3/simple/price?ids=ethereum&vs_currencies=usd",
      { signal: ctrl.signal },
    );
    clearTimeout(t);
    if (!r.ok) return 2300;
    const d = (await r.json()) as { ethereum?: { usd?: number } };
    return Number(d.ethereum?.usd ?? 2300);
  } catch {
    clearTimeout(t);
    return 2300;
  }
}

// ---- main page -------------------------------------------------------------

function Stats() {
  const wallet = useWallet();
  const { account, chainId, connect, disconnect, switchChain, metaMask } = wallet;
  const getProvider = useReadProvider();

  const [data, setData] = useState<StatsData>(EMPTY);
  // `volumeLoaded` tracks the slow Swap-event scan separately from the cheap
  // view reads. Lets the page render most cards in ~1s instead of blocking
  // everything on the 10–15s scan.
  const [volumeLoaded, setVolumeLoaded] = useState(false);
  // Tracks whether the Dexscreener fetch returned a usable value. If it
  // errored / timed out / was blocked, we surface a fallback link so the
  // card has a route forward instead of just sitting on $0.
  const [volumeError, setVolumeError] = useState(false);
  const [error, setError] = useState<string>("");

  const correctNetwork = chainId === null || chainId === MAINNET_CHAIN_ID;

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const provider = await getProvider();
        const token = new ethers.Contract(CONTRACTS.token, TOKEN_ABI, provider);

        // ----- Phase 1: cheap on-chain view reads (parallel, ~500ms) -----
        const [
          totalSupplyRaw,
          totalMintedRaw,
          activeRaw,
          rewardsDepositedRaw,
          hookEthBalRaw,
        ] = await Promise.all([
          token.totalSupply(),
          token.totalMinted(),
          token.activeObjectCount(),
          token.totalDepositedRewards(),
          provider.getBalance(CONTRACTS.hook),
        ]);

        // ERC-6909 claim balance for ETH (id=0) on PoolManager keyed to hook.
        // Tax that's been pulled as a claim but not yet redeemed → physical ETH
        // → forwarded to token. Reading it lets us show the TRUE accumulated
        // tax, not just the already-normalize()'d portion.
        let hookClaimsRaw = 0n;
        try {
          const pm = new ethers.Contract(
            POOL_MANAGER,
            ["function balanceOf(address,uint256) view returns (uint256)"],
            provider,
          );
          hookClaimsRaw = (await pm.balanceOf(CONTRACTS.hook, 0n)) as bigint;
        } catch {
          // optional — falls through with 0
        }

        if (cancelled) return;

        const totalMinted = Number(totalMintedRaw);
        const active = Number(activeRaw);
        const burned = Math.max(0, totalMinted - active);
        const rewardsDeposited = rewardsDepositedRaw as bigint;
        const rewardsPending = (hookEthBalRaw as bigint) + hookClaimsRaw;

        // First state push — every card except Volume can render now.
        setData({
          volumeUsd: 0,
          pairCount: 0,
          burnedObjects: burned,
          totalMinted,
          activeObjects: active,
          rewardsDeposited,
          rewardsPending,
          totalSupply: totalSupplyRaw as bigint,
          loaded: true,
        });
        setError("");

        // ----- Phase 2: volume — Dexscreener primary, on-chain fallback -----
        // Always flips volumeLoaded=true so the card never sits stuck.
        const ds = await fetchTokenVolume();
        if (cancelled) return;
        if (!ds.failed && ds.volumeUsd > 0) {
          // Dexscreener succeeded — show the all-DEX aggregated USD figure.
          setData((prev) => ({ ...prev, volumeUsd: ds.volumeUsd, pairCount: ds.pairCount }));
        } else {
          // Dexscreener blocked / timed out / returned 0 → on-chain fallback.
          // Single-pool ETH-side volume × spot ETH price → USD figure that
          // always works because it uses the user's existing RPC connection.
          const [poolVolWei, ethUsd] = await Promise.all([
            fetchPoolVolumeFromChain(provider),
            fetchEthUsdPrice(),
          ]);
          if (cancelled) return;
          const volumeUsd = (Number(poolVolWei) / 1e18) * ethUsd;
          setData((prev) => ({ ...prev, volumeUsd, pairCount: 1 }));
          setVolumeError(true); // signals "we used the on-chain fallback"
        }
        setVolumeLoaded(true);
      } catch (e) {
        if (!cancelled) {
          setError(e instanceof Error ? e.message : "Failed to load stats.");
          setData((prev) => ({ ...prev, loaded: true }));
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [getProvider]);

  // ETH amounts: trim trailing zeros, keep up to 4 decimals, ALWAYS comma-group
  // the integer part (so 10000 reads as 10,000). Plain `formatUnits` skips the
  // grouping which made the supply card look like a bug.
  const fmtEth = (wei: bigint) => {
    const raw = formatUnits(wei, 18, 4);
    const [whole, frac] = raw.split(".");
    const grouped = Number(whole).toLocaleString();
    return frac ? `${grouped}.${frac}` : grouped;
  };
  const fmtNum = (n: number) => n.toLocaleString();

  return (
    <main className="dashboard-world">
      <div className="dashboard-grid-bg" aria-hidden="true">
        <div className="dashboard-glow dashboard-glow-a" />
        <div className="dashboard-glow dashboard-glow-b" />
        <div className="dashboard-grid-overlay" />
        <div className="dashboard-marquee">
          <span>UNICORE STATS</span>
          <span>•</span>
          <span>PROTOCOL TELEMETRY</span>
        </div>
      </div>

      <header className="topbar" aria-label="UNICORE navigation">
        <div className="topbar-shell">
          <a className="brand-mark" href="/" aria-label="UNICORE home">
            <img className="dashboard-brand-logo" src="/landing/logo-cutout.png" alt="" aria-hidden="true" />
            <span>UNICORE</span>
          </a>
          <nav className="topbar-links" aria-label="Sections">
            <a href="/">Home</a>
            <a href="/dashboard">Dashboard</a>
            <a href="/swap">Swap</a>
            <a href="/market">Market</a>
            <a className="is-active" href="/stats" aria-current="page">
              Stats
            </a>
            <a href="/docs">Docs</a>
          </nav>
          <div className="topbar-actions">
            <WalletNavButton
              variant="dashboard"
              account={account}
              correctNetwork={correctNetwork}
              onConnect={() => {
                void connect(metaMask, MAINNET_CHAIN_HEX).catch(() => undefined);
              }}
              onDisconnect={disconnect}
              onSwitchChain={() => {
                void switchChain(MAINNET_CHAIN_HEX);
              }}
            />
          </div>
        </div>
      </header>

      <section className="dashboard-hero" id="stats-overview" aria-label="Stats overview">
        <div className="dashboard-hero-cover">
          <img src="/landing/dashboard-banner.png" alt="" aria-hidden="true" />
        </div>

        <div className="dashboard-hero-inner">
          <div className="dashboard-hero-main">
            <div className="dashboard-hero-copy">
              <div className="dashboard-hero-identity">
                <div className="dashboard-hero-meta">
                  <h1>Stats</h1>
                  <p>
                    <span>Live protocol telemetry</span>
                    <span>
                      {volumeLoaded
                        ? `${fmtNum(data.pairCount)} pool${data.pairCount === 1 ? "" : "s"} tracked`
                        : data.loaded
                          ? "Aggregating pool volume…"
                          : "Loading…"}
                    </span>
                    <span>{data.loaded ? `${fmtNum(data.activeObjects)} active objects` : "—"}</span>
                    <a href={`https://etherscan.io/address/${CONTRACTS.token}`} target="_blank" rel="noreferrer">
                      Token contract <ExternalLink size={11} strokeWidth={2.3} />
                    </a>
                  </p>
                  <p style={{ marginTop: "0.4rem", fontSize: "0.78rem", opacity: 0.75, maxWidth: "62ch", lineHeight: 1.5 }}>
                    Each whole UCORE in a wallet auto-mints a reward-earning slot. When that
                    UCORE is transferred or sold, the slot closes; a fresh slot mints in the
                    next holder's wallet. Total supply stays fixed at 10,000 UCORE — but
                    lifetime slot mints climb with every trade because slots cycle as
                    tokens move between wallets.
                  </p>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      <section className="dashboard-shell" aria-label="UNICORE protocol metrics">
        <div className="dashboard-stat-strip">
          <Metric
            icon={<Activity />}
            label={volumeError ? "Volume (v4 pool)" : "Total volume (24h)"}
            value={
              !volumeLoaded
                ? "—"
                : data.volumeUsd > 0
                  ? `$${data.volumeUsd.toLocaleString(undefined, { maximumFractionDigits: 0 })}`
                  : "$0"
            }
            note={
              !volumeLoaded
                ? "Aggregating pool volume…"
                : volumeError
                  ? "On-chain volume from our v4 pool · enable Dexscreener for cross-DEX total"
                  : `Across ${fmtNum(data.pairCount)} pool${data.pairCount === 1 ? "" : "s"} on every DEX trading $UCORE`
            }
          />
          <Metric
            icon={<Flame />}
            label="Lifetime slot mints"
            value={data.loaded ? fmtNum(data.totalMinted) : "—"}
            note={
              data.loaded
                ? `${fmtNum(data.activeObjects)} currently active · ${fmtNum(data.burnedObjects)} closed (token was transferred away)`
                : "Reading on-chain registry…"
            }
          />
          <Metric
            icon={<Zap />}
            label="ETH pushed to holders"
            value={data.loaded ? `${fmtEth(data.rewardsDeposited)} ETH` : "—"}
            note={
              data.loaded
                ? `Cumulative tax distributed · ${fmtEth(data.rewardsPending)} ETH pending next push`
                : "Reading reward distributor…"
            }
          />
        </div>

        <div className="dashboard-stat-strip" style={{ marginTop: "0.75rem" }}>
          <Metric
            icon={<Layers3 />}
            label="Total supply"
            value={data.loaded ? `${fmtEth(data.totalSupply)} UCORE` : "—"}
            note="Fixed cap · token supply never changes"
          />
          <Metric
            icon={<Gem />}
            label="Active multipliers"
            value={data.loaded ? fmtNum(data.activeObjects) : "—"}
            note={
              data.loaded
                ? "Earning ETH right now · 1 slot per whole UCORE held"
                : "Computing share…"
            }
          />
          <Metric
            icon={<Activity />}
            label="Connected"
            value={account ? shortAddress(account) : "Not connected"}
            note={
              account
                ? correctNetwork
                  ? "Mainnet"
                  : "Switch to Mainnet"
                : "Public stats — no wallet required"
            }
          />
        </div>

        {error ? (
          <p className="object-modal-status" style={{ marginTop: "1rem", textAlign: "center" }}>
            Could not refresh stats: {error}
          </p>
        ) : null}
      </section>
    </main>
  );
}

function Metric({
  icon,
  label,
  value,
  note,
}: {
  icon: React.ReactNode;
  label: string;
  value: string;
  note: string;
}) {
  return (
    <article className="metric-card">
      <div className="metric-icon">{icon}</div>
      <div>
        <span>{label}</span>
        <strong>{value}</strong>
        <small>{note}</small>
      </div>
    </article>
  );
}

export default Stats;
