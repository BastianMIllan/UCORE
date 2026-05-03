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

// ---- on-chain constants (single source of truth: contracts.ts) -------------

const POOL_MANAGER = "0x000000000004444c5dc75cB358380D2e3dE08A90";
// poolId = keccak(abi.encode(PoolKey)) for our ETH/UCORE/1%/200/hook pool.
// Recomputed once at deploy and pasted here so we don't pay an extra RPC each visit.
const POOL_ID = "0xd7548773775d7d8c65bec6b615e907a06784e43b263a5db06d89e5dc665a1ed5";
// Block where UnicoreToken was deployed — start of all relevant history.
const DEPLOY_BLOCK = 25011725n;

// v4 PoolManager Swap event:
// event Swap(PoolId indexed id, address indexed sender, int128 amount0, int128 amount1,
//            uint160 sqrtPriceX96, uint128 liquidity, int24 tick, uint24 fee)
const SWAP_TOPIC = ethers.id("Swap(bytes32,address,int128,int128,uint160,uint128,int24,uint24)");

// Read-only RPC fallback used when a user lands on /stats without a wallet
// connected. Same payload either way — we only call eth_call / eth_getLogs.
const PUBLIC_RPC = "https://ethereum-rpc.publicnode.com";

// Max blocks per getLogs request. Public RPCs typically cap at 10k; we go a bit
// under to be safe. The page chunks history into N parallel calls.
const LOGS_CHUNK = 9000n;

// ---- data shapes -----------------------------------------------------------

type StatsData = {
  volumeEth: bigint;          // sum of |amount0| across all our pool's Swap events
  swapCount: number;          // how many swaps ever
  burnedObjects: number;      // closed slots (transferred / sold), still accounted for
  totalMinted: number;        // every slot ever born
  activeObjects: number;      // currently held by non-LP wallets
  rewardsTotal: bigint;       // totalDepositedRewards + hook ETH + hook ERC-6909 claims
  rewardsDeposited: bigint;   // already pushed via normalize()
  rewardsPending: bigint;     // sitting in hook waiting for next normalize
  totalSupply: bigint;
  loaded: boolean;
};

const EMPTY: StatsData = {
  volumeEth: 0n,
  swapCount: 0,
  burnedObjects: 0,
  totalMinted: 0,
  activeObjects: 0,
  rewardsTotal: 0n,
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

// ---- volume scanner --------------------------------------------------------

/**
 * Walk all Swap events on the PoolManager filtered by our poolId, sum |amount0|.
 * Chunks into LOGS_CHUNK windows because most public RPCs cap getLogs at ~10k blocks.
 */
async function fetchVolume(provider: ethers.Provider): Promise<{ volume: bigint; count: number }> {
  const head = BigInt(await provider.getBlockNumber());
  const ranges: Array<[bigint, bigint]> = [];
  for (let from = DEPLOY_BLOCK; from <= head; from += LOGS_CHUNK + 1n) {
    const to = from + LOGS_CHUNK > head ? head : from + LOGS_CHUNK;
    ranges.push([from, to]);
  }

  // Run chunks sequentially — keeps memory and rate-limit pressure low.
  let volume = 0n;
  let count = 0;
  for (const [from, to] of ranges) {
    let logs: ethers.Log[];
    try {
      logs = await provider.getLogs({
        address: POOL_MANAGER,
        topics: [SWAP_TOPIC, POOL_ID],
        fromBlock: Number(from),
        toBlock: Number(to),
      });
    } catch {
      continue; // RPC hiccup — skip this window; total will be slightly under-reported but page still loads
    }
    for (const log of logs) {
      try {
        const decoded = ethers.AbiCoder.defaultAbiCoder().decode(
          ["int128", "int128", "uint160", "uint128", "int24", "uint24"],
          log.data,
        );
        const amount0 = decoded[0] as bigint;
        volume += amount0 < 0n ? -amount0 : amount0;
        count += 1;
      } catch {
        // malformed log; skip
      }
    }
  }
  return { volume, count };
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
          volumeEth: 0n,
          swapCount: 0,
          burnedObjects: burned,
          totalMinted,
          activeObjects: active,
          rewardsTotal: rewardsDeposited + rewardsPending,
          rewardsDeposited,
          rewardsPending,
          totalSupply: totalSupplyRaw as bigint,
          loaded: true,
        });
        setError("");

        // ----- Phase 2: heavy historical Swap event scan (background) -----
        const { volume, count } = await fetchVolume(provider);
        if (cancelled) return;
        setData((prev) => ({ ...prev, volumeEth: volume, swapCount: count }));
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
                        ? `${fmtNum(data.swapCount)} swaps tracked`
                        : data.loaded
                          ? "Scanning swap history…"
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
            label="Total volume"
            value={volumeLoaded ? `${fmtEth(data.volumeEth)} ETH` : "—"}
            note={
              volumeLoaded
                ? `${fmtNum(data.swapCount)} swaps since launch`
                : "Scanning swap history…"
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
            label="ETH → rewards"
            value={data.loaded ? `${fmtEth(data.rewardsTotal)} ETH` : "—"}
            note={
              data.loaded
                ? `${fmtEth(data.rewardsDeposited)} distributed · ${fmtEth(data.rewardsPending)} pending`
                : "Adding hook + distributor balances…"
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
