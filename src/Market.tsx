import { useCallback, useEffect, useMemo, useState } from "react";
import { ethers } from "ethers";
import {
  ArrowRight,
  ChevronDown,
  ExternalLink,
  Grid3X3,
  Heart,
  LayoutList,
  ListFilter,
  Search,
  SlidersHorizontal,
} from "lucide-react";
import { CONTRACTS, MARKETPLACE_ABI, MAINNET_CHAIN_HEX, MAINNET_CHAIN_ID, TOKEN_ABI } from "./contracts";
import { formatUnits, shortAddress, useWallet } from "./useWallet";
import { WalletNavButton } from "./WalletNavButton";

type RarityKey = "Mythic" | "Rare" | "Uncommon" | "Common";

const rarityOrder: Record<RarityKey, number> = {
  Mythic: 0,
  Rare: 1,
  Uncommon: 2,
  Common: 3,
};

// On-chain asset image base URI (matches the contract's assetBaseURI() — see deploy .env).
// Each slot's image is `${ASSET_BASE_URI}{rarity}-{idx}.webp` where idx is the per-rarity index
// computed below by `assetSlug(rarity, assetId)`. Fallback PNGs (used when Pinata is slow / a
// tokenRecord lookup fails) live under /landing/ref-*.png.
const ASSET_BASE_URI =
  "https://gateway.pinata.cloud/ipfs/bafybeid7cxw5ir4gupesxg7on2o4gmedxfnea7sidpsbrj4gwh4i5nwuim/";

const RARITY_SLUG: Record<number, string> = { 1: "common", 2: "uncommon", 3: "rare", 4: "mythic" };
const RARITY_OFFSET: Record<number, number> = { 1: 0, 2: 6500, 3: 8500, 4: 9500 };

// Replicates UnicoreSlotMetadata._assetSlug on-chain: "<slug>-<pad2(idx)>.webp"
function assetUrl(rarity: number, assetId: number): string {
  const slug = RARITY_SLUG[rarity];
  if (!slug || !assetId) {
    // Fallback to the rarity placeholder if we can't compute (covers stale listings whose slot
    // got moved out and tokenRecord now returns rarity=0 / active=false).
    return rarity === 4
      ? "/landing/ref-mythic.png"
      : rarity === 3 || rarity === 2
        ? "/landing/ref-rare.png"
        : "/landing/ref-common.png";
  }
  const idx = assetId - RARITY_OFFSET[rarity];
  const idxStr = idx < 10 ? `0${idx}` : String(idx);
  return `${ASSET_BASE_URI}${slug}-${idxStr}.webp`;
}

// Stat cards — values populated live from chain when available; "—" placeholder until then.
const marketStats = [
  { label: "Floor", value: "—", suffix: "ETH", trend: "" },
  { label: "24h volume", value: "—", suffix: "ETH", trend: "" },
  { label: "Listed", value: "—", suffix: "of 10,000", trend: "" },
  { label: "Owners", value: "—", suffix: "", trend: "" },
];

// Empty by default — populated by `liveListings` when wallet is connected and on-chain
// listings are fetched. The `sortedListings` memo below picks `liveListings ?? listings`,
// so an empty `listings` here means a disconnected user sees an empty grid (no mock cards).
const listings: Array<{
  id: string;
  name: string;
  image: string;
  price: string;
  rarity: RarityKey;
  seller: string;
}> = [];

// Empty by default — populated by event-log scan when we wire activity feed to chain.
const activityRows: Array<{ event: string; item: string; id: string; price: string; user: string; time: string }> = [];

// Filter labels stay; counts default to 0 until populated from live listing data.
const rarityFilters: Array<{ label: RarityKey; count: number }> = [
  { label: "Mythic", count: 0 },
  { label: "Rare", count: 0 },
  { label: "Uncommon", count: 0 },
  { label: "Common", count: 0 },
];

function Market() {
  const [tab, setTab] = useState<"listings" | "activity" | "offers">("listings");
  const [view, setView] = useState<"grid" | "list">("grid");
  const [sort, setSort] = useState<"recent" | "price-asc" | "price-desc" | "rarity">("recent");
  const [rarityFilter, setRarityFilter] = useState<Set<RarityKey>>(new Set());

  // ---- chain wiring (data-only; no JSX changes below) ----
  const wallet = useWallet();
  const { account, chainId, connect, disconnect, switchChain, metaMask, getBrowserProvider, getSigner } = wallet;
  const correctNetwork = chainId === MAINNET_CHAIN_ID;

  // Live listings from chain. `null` means we haven't fetched yet (preview/mockup mode).
  const [liveListings, setLiveListings] = useState<typeof listings | null>(null);
  // Map id -> priceWei so the buy handler can quote the exact wei amount the user saw.
  const [livePriceMap, setLivePriceMap] = useState<Record<string, bigint>>({});
  const [, setTxState] = useState("");

  const liveMode =
    Boolean(account) && chainId === MAINNET_CHAIN_ID && CONTRACTS.token !== ethers.ZeroAddress;

  // Fetch active listings whenever wallet/chain/contracts are ready.
  useEffect(() => {
    if (!liveMode) {
      setLiveListings(null);
      setLivePriceMap({});
      return;
    }
    let cancelled = false;
    (async () => {
      try {
        const provider = await getBrowserProvider();
        const market = new ethers.Contract(CONTRACTS.marketplace, MARKETPLACE_ABI, provider);
        const token = new ethers.Contract(CONTRACTS.token, TOKEN_ABI, provider);
        const total = Number(await market.activeListingsCount());
        if (cancelled) return;
        if (total === 0) {
          setLiveListings([]);
          setLivePriceMap({});
          return;
        }
        const [tokenIds, sellers, prices] = (await market.getActiveListings(0, total)) as [
          bigint[],
          string[],
          bigint[],
        ];
        const items: typeof listings = [];
        const priceMap: Record<string, bigint> = {};
        for (let i = 0; i < tokenIds.length; i++) {
          const tokenId = tokenIds[i];
          const idStr = String(tokenId).padStart(4, "0");
          let rarityNum = 1;
          let assetId = 0;
          let active = false;
          try {
            const record = await token.tokenRecord(tokenId);
            rarityNum = Number(record.rarity);
            assetId = Number(record.assetId);
            active = Boolean(record.active);
          } catch {
            // default Common, no assetId — assetUrl() falls back to the rarity placeholder
          }
          // Skip stale listings: if the slot has been moved out of the seller's wallet
          // (active=false / rarity=None) the marketplace's buy() will revert. Hiding
          // these from the grid prevents users from wasting gas on dead listings.
          if (!active || rarityNum === 0) continue;
          const rarityKey: RarityKey =
            rarityNum === 4 ? "Mythic" : rarityNum === 3 ? "Rare" : rarityNum === 2 ? "Uncommon" : "Common";
          items.push({
            id: idStr,
            name: `${rarityKey} Core`,
            image: assetUrl(rarityNum, assetId),
            price: formatUnits(prices[i], 18, 4),
            rarity: rarityKey,
            seller: shortAddress(sellers[i]),
          });
          priceMap[idStr] = prices[i];
        }
        if (cancelled) return;
        setLiveListings(items);
        setLivePriceMap(priceMap);
      } catch {
        if (!cancelled) {
          setLiveListings(null);
          setLivePriceMap({});
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [liveMode, account, chainId, getBrowserProvider]);

  const sortedListings = useMemo(() => {
    const source = liveListings ?? listings;
    const filtered = source.filter((l) => rarityFilter.size === 0 || rarityFilter.has(l.rarity));
    const sorted = [...filtered];
    if (sort === "recent") return sorted;
    if (sort === "price-asc") sorted.sort((a, b) => parseFloat(a.price) - parseFloat(b.price));
    if (sort === "price-desc") sorted.sort((a, b) => parseFloat(b.price) - parseFloat(a.price));
    if (sort === "rarity") sorted.sort((a, b) => rarityOrder[a.rarity] - rarityOrder[b.rarity]);
    return sorted;
  }, [rarityFilter, sort, liveListings]);

  const toggleRarity = (key: RarityKey) => {
    setRarityFilter((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  // Connect handler wired to the existing nav button (no JSX visual change).
  // Passes MAINNET_CHAIN_HEX so connect() also auto-prompts the chain switch if the
  // user is on the wrong network — single click does both connect + switch.
  const handleConnect = useCallback(async () => {
    try {
      await connect(metaMask, MAINNET_CHAIN_HEX);
    } catch {
      // user cancelled / wallet missing; silent
    }
  }, [connect, metaMask]);

  const handleDisconnect = useCallback(() => {
    disconnect();
  }, [disconnect]);

  // Buy handler wired to the existing "Buy" button on each listing card. Uses the
  // listed price as maxPrice for slippage protection (reverts cleanly if seller bumped
  // the price between view and tx).
  const handleBuy = useCallback(
    async (listingId: string) => {
      if (!liveMode) return;
      const priceWei = livePriceMap[listingId];
      if (!priceWei) return;
      setTxState(`buy-${listingId}`);
      try {
        const signer = await getSigner();
        const market = new ethers.Contract(CONTRACTS.marketplace, MARKETPLACE_ABI, signer);
        const tokenId = BigInt(listingId.replace(/^0+/, "") || "0");
        const tx = await market.buy(tokenId, priceWei, { value: priceWei });
        await tx.wait();
      } catch {
        // surface via UI later if we ever expose tx state in JSX
      } finally {
        setTxState("");
      }
    },
    [liveMode, livePriceMap, getSigner],
  );

  return (
    <main className="market">
      <header className="market-nav" aria-label="UNICORE market navigation">
        <div className="market-nav-shell">
          <a className="market-brand" href="/" aria-label="UNICORE home">
            <img src="/landing/logo-cutout.png" alt="" aria-hidden="true" />
            <span>UNICORE</span>
          </a>
          <nav className="market-nav-links" aria-label="Market sections">
            <a href="/">Home</a>
            <a href="/dashboard">Dashboard</a>
            <a href="/swap">Swap</a>
            <a className="is-active" href="/market" aria-current="page">
              Market
            </a>
            <a href="/stats">Stats</a>
            <a href="/docs">Docs</a>
          </nav>
          <div className="market-nav-actions">
            <WalletNavButton
              variant="market"
              account={account}
              correctNetwork={correctNetwork}
              onConnect={handleConnect}
              onDisconnect={handleDisconnect}
              onSwitchChain={() => {
                void switchChain(MAINNET_CHAIN_HEX);
              }}
            />
          </div>
        </div>
      </header>

      <section className="market-hero" aria-label="Collection overview">
        <div className="market-hero-cover">
          <img src="/landing/Xbanner.png" alt="" aria-hidden="true" />
        </div>

        <div className="market-hero-inner">
          <div className="market-hero-main">
            <div className="market-hero-copy">
              <div className="market-hero-identity">
                <div className="market-hero-avatar">
                  <img src="/landing/X-PFP.png" alt="" aria-hidden="true" />
                </div>
                <div className="market-hero-meta">
                  <h1>
                    UNICORE <span className="market-verified">✓</span>
                  </h1>
                  <p>
                    <span>by Unicore Team</span>
                    <span>0x44b2...5505</span>
                    <span>10,000 items</span>
                    <a href="https://x.com/unicorev4" target="_blank" rel="noreferrer">
                      @unicorev4 <ExternalLink size={11} strokeWidth={2.3} />
                    </a>
                  </p>
                </div>
              </div>

              <dl className="market-hero-stats">
                {marketStats.slice(0, 2).map((stat) => (
                  <div key={stat.label}>
                    <dt>{stat.label}</dt>
                    <dd>
                      <strong>{stat.value}</strong>
                      {stat.suffix ? <span>{stat.suffix}</span> : null}
                    </dd>
                  </div>
                ))}
              </dl>
            </div>

            <div className="market-hero-actions">
              <a className="market-button primary market-new-trade" href="/dashboard">
                New trade
                <ArrowRight size={14} strokeWidth={2.3} />
              </a>
            </div>
          </div>
        </div>
      </section>

      <section className="market-shell" aria-label="Marketplace">
        <div className="market-browse-head">
          <div className="market-tabs" role="tablist" aria-label="Market views">
            {(["listings", "activity", "offers"] as const).map((key) => (
              <button
                key={key}
                type="button"
                role="tab"
                aria-selected={tab === key}
                className={tab === key ? "is-active" : ""}
                onClick={() => setTab(key)}
              >
                {key === "listings" ? "All trades" : key === "activity" ? "Activity" : "Portfolio"}
              </button>
            ))}
          </div>

          {tab === "listings" ? (
            <div className="market-toolbar">
              <label className="market-search">
                <Search size={15} strokeWidth={2.2} />
                <input type="search" placeholder="ID or address" />
              </label>
              <div className="market-toolbar-actions">
                <div className="market-sort">
                  <select
                    value={sort}
                    onChange={(event) => setSort(event.target.value as typeof sort)}
                    aria-label="Sort listings"
                  >
                    <option value="recent">Recently listed</option>
                    <option value="price-asc">Price: low to high</option>
                    <option value="price-desc">Price: high to low</option>
                    <option value="rarity">Rarity</option>
                  </select>
                  <ChevronDown size={14} strokeWidth={2.2} />
                </div>
              </div>
            </div>
          ) : null}
        </div>

        {tab === "listings" ? (
          <div className="market-layout">
            <aside className="market-filters" aria-label="Filters">
              <div className="market-filters-head">
                <SlidersHorizontal size={14} strokeWidth={2.2} />
                <span>Filters</span>
                {rarityFilter.size > 0 ? (
                  <button type="button" onClick={() => setRarityFilter(new Set())}>
                    Clear
                  </button>
                ) : null}
              </div>

              <FilterGroup title="Status">
                <FilterRow label="Buy now" count={84} />
                <FilterRow label="Has offers" count={31} />
                <FilterRow label="Exact transfer" count={184} />
              </FilterGroup>

              <FilterGroup title="Rarity">
                {rarityFilters.map((row) => (
                  <FilterRow
                    key={row.label}
                    label={row.label}
                    count={row.count}
                    checked={rarityFilter.has(row.label)}
                    onChange={() => toggleRarity(row.label)}
                  />
                ))}
              </FilterGroup>

              <FilterGroup title="Price">
                <FilterRow label="Under 1 ETH" count={92} />
                <FilterRow label="1 — 2 ETH" count={56} />
                <FilterRow label="2 ETH +" count={36} />
              </FilterGroup>
            </aside>

            <div className="market-grid-area">
              <div className="market-utility-row">
                <button type="button" className="market-toolbar-button">
                  <ListFilter size={14} strokeWidth={2.2} />
                  All filters
                </button>
                <div className="market-view-toggle" role="group" aria-label="Layout">
                  <button
                    type="button"
                    aria-label="Grid view"
                    className={view === "grid" ? "is-active" : ""}
                    onClick={() => setView("grid")}
                  >
                    <Grid3X3 size={14} strokeWidth={2.2} />
                  </button>
                  <button
                    type="button"
                    aria-label="List view"
                    className={view === "list" ? "is-active" : ""}
                    onClick={() => setView("list")}
                  >
                    <LayoutList size={14} strokeWidth={2.2} />
                  </button>
                </div>
              </div>

              <div className={`listing-grid${view === "list" ? " is-list" : ""}`}>
                {sortedListings.map((listing) => (
                  <article className="listing-card" key={listing.id}>
                    <div className="listing-art">
                      <img src={listing.image} alt={`${listing.name} ${listing.id}`} loading="lazy" />
                      <button type="button" className="listing-watch" aria-label="Watch listing">
                        <Heart size={13} strokeWidth={2.2} />
                      </button>
                    </div>
                    <div className="listing-meta">
                      <div className="listing-meta-row">
                        <strong>{listing.name}</strong>
                        <span className="listing-id">#{listing.id}</span>
                      </div>
                      <small>{listing.seller}</small>
                    </div>
                    <div className="listing-foot">
                      <div className="listing-price">
                        <small>Price</small>
                        <strong>
                          {listing.price} <span>ETH</span>
                        </strong>
                      </div>
                      <button type="button" className="listing-buy" onClick={() => handleBuy(listing.id)}>
                        Buy
                      </button>
                    </div>
                  </article>
                ))}
              </div>
            </div>
          </div>
        ) : null}

        {tab === "activity" || tab === "offers" ? (
          <div className="activity-table" role="table" aria-label="Recent activity">
            <div className="activity-table-head" role="row">
              <span role="columnheader">Event</span>
              <span role="columnheader">Item</span>
              <span role="columnheader">Price</span>
              <span role="columnheader">From</span>
              <span role="columnheader">Time</span>
              <span role="columnheader" />
            </div>
            {activityRows.map((row, idx) => (
              <a className="activity-table-row" href="/market" key={`${row.event}-${idx}`} role="row">
                <span role="cell">
                  <em className={`activity-tag activity-tag-${row.event.toLowerCase()}`}>{row.event}</em>
                </span>
                <span role="cell">
                  <strong>{row.item}</strong>
                  <small>{row.id}</small>
                </span>
                <span role="cell">{row.price}</span>
                <span role="cell">{row.user}</span>
                <span role="cell">{row.time} ago</span>
                <span role="cell" aria-hidden="true">
                  <ExternalLink size={13} strokeWidth={2.2} />
                </span>
              </a>
            ))}
          </div>
        ) : null}
      </section>
    </main>
  );
}

function FilterGroup({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="filter-group">
      <h3>{title}</h3>
      <div className="filter-group-rows">{children}</div>
    </div>
  );
}

function FilterRow({
  label,
  count,
  checked,
  onChange,
}: {
  label: string;
  count: number;
  checked?: boolean;
  onChange?: () => void;
}) {
  const isChecked = !!checked;
  return (
    <label className={`filter-row${isChecked ? " is-checked" : ""}`}>
      <input type="checkbox" checked={isChecked} onChange={onChange ?? (() => undefined)} />
      <span>{label}</span>
      <small>{count}</small>
    </label>
  );
}

export default Market;
