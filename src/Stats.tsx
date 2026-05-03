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

// v4 PoolManager — only used now for reading the hook's ERC-6909 claim balance
// (the unredeemed-tax pile that bumps the "pending" portion of rewards).
const POOL_MANAGER = "0x000000000004444c5dc75cB358380D2e3dE08A90";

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

        // ----- Phase 2: token-level volume (Dexscreener aggregate) -----
        // Independent of the on-chain provider — uses Dexscreener's HTTP API.
        // Returns total 24h USD volume across every UCORE pool / DEX.
        // Always flips volumeLoaded=true so the card never gets stuck on
        // "Aggregating…" — even on network failure / shield block / timeout.
        const { volumeUsd, pairCount, failed } = await fetchTokenVolume();
        if (cancelled) return;
        setData((prev) => ({ ...prev, volumeUsd, pairCount }));
        setVolumeLoaded(true);
        if (failed) setVolumeError(true);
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
            label="Total volume (24h)"
            value={
              !volumeLoaded
                ? "—"
                : volumeError || data.volumeUsd === 0
                  ? "View on Dexscreener →"
                  : `$${data.volumeUsd.toLocaleString(undefined, { maximumFractionDigits: 0 })}`
            }
            note={
              !volumeLoaded
                ? "Aggregating pool volume…"
                : volumeError
                  ? "Browser shield blocked the volume API — click value to open Dexscreener"
                  : data.volumeUsd === 0
                    ? "No 24h volume reported yet"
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
