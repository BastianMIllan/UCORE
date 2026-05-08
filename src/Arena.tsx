import {
  type CSSProperties,
  type DragEvent,
  type MouseEvent as ReactMouseEvent,
  type PointerEvent as ReactPointerEvent,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { ethers } from "ethers";
import { ArrowLeft, ArrowRight, Crown, Dices, Flame, Hourglass, Plus, Shield, Skull, Sparkles, Swords, Trophy, X, Zap } from "lucide-react";
import { ARENA_ABI, CONTRACTS, MAINNET_CHAIN_HEX, MAINNET_CHAIN_ID, TOKEN_ABI } from "./contracts";
import { formatUnits, rarityName, useWallet } from "./useWallet";
import { WalletNavButton } from "./WalletNavButton";
import {
  type BattleResult,
  type DemoCard,
  ACTIVE_SLOTS,
  ATTACK_BONUS,
  DECK_SLOTS,
  HAND_SIZE,
  attackBonusForRarity,
  dieSizeForRarity,
  generateAiHand,
  generateDemoHand,
  shortDemoAddr,
  simulateBattle,
} from "./arenaDemo";
import { Dice3D } from "./Dice3D";
import { Card3D } from "./Card3D";
import "./arena.css";

// =============================================================================================
// Asset URLs (mirror Market.tsx — same Pinata IPFS gateway as everywhere else)
// =============================================================================================

const ASSET_BASE_URI =
  "https://gateway.pinata.cloud/ipfs/bafybeid7cxw5ir4gupesxg7on2o4gmedxfnea7sidpsbrj4gwh4i5nwuim/";
const RARITY_SLUG: Record<number, string> = { 1: "common", 2: "uncommon", 3: "rare", 4: "mythic" };
const RARITY_OFFSET: Record<number, number> = { 1: 0, 2: 6500, 3: 8500, 4: 9500 };
const DEAD_CARD_URL = "/arena/dead.png";
const WON_CARD_URL = "/arena/won2.png";

function assetUrl(rarity: number, assetId: number): string {
  const slug = RARITY_SLUG[rarity];
  if (!slug || !assetId) {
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

// Curated pool of LOCAL card art used in demo mode. The Pinata IPFS gateway is unreliable
// (rate-limits + arbitrary file availability) so we route demo cards through these
// guaranteed-good files. Real on-chain holders see their actual cores via Market.tsx,
// which uses `assetUrl` against the full IPFS bucket.
const LOCAL_DEMO_ART: Record<number, string[]> = {
  1: [ // Common
    "/landing/background-tokens/common-1676.webp",
    "/landing/background-tokens/common-2210.webp",
    "/landing/background-tokens/common-3337.webp",
    "/landing/background-tokens/common-3761.webp",
    "/landing/background-tokens/common-5029.webp",
    "/landing/background-tokens/common-5360.webp",
    "/landing/background-tokens/common-5766.webp",
    "/landing/background-tokens/common-6314.webp",
    "/landing/background-tokens/common-711.webp",
    "/landing/collection-tokens/common-01.webp",
  ],
  2: [ // Uncommon
    "/landing/background-tokens/uncommon-1968.webp",
    "/landing/collection-tokens/uncommon-01.webp",
  ],
  3: [ // Rare
    "/landing/collection-tokens/rare-01.webp",
    "/landing/ref-rare.png",
  ],
  4: [ // Mythic
    "/landing/mythic-cosmic.png",
    "/landing/mythic-royal.png",
    "/landing/mythic-slime.png",
    "/landing/collection-tokens/mythic-01.webp",
    "/landing/ref-mythic.png",
  ],
};

function demoAssetUrl(rarity: number, salt: bigint): string {
  const pool = LOCAL_DEMO_ART[rarity] ?? LOCAL_DEMO_ART[1];
  // Stable index from salt — same card always gets the same art.
  const idx = Number(salt % BigInt(pool.length));
  return pool[idx];
}

type RarityKey = "Common" | "Uncommon" | "Rare" | "Mythic";

type OwnedCard = DemoCard;

type LoadoutDragState = {
  card: DemoCard;
  artUrl: string;
  x: number;
  y: number;
  startX: number;
  startY: number;
  active: boolean;
};

type MatchSummary = {
  id: bigint;
  state: number;
  cardsPerSide: number;
  createdAt: bigint;
  joinedAt: bigint;
  joinDeadline: bigint;
  anteWei: bigint;
  creator: string;
  opponent: string;
};

const STATE_LABELS: Record<number, string> = {
  0: "—",
  1: "Open",
  2: "Live",
  3: "Settled",
  4: "Cancelled",
};

const RARITY_GLOW_CLASS: Record<number, string> = {
  1: "glow-common",
  2: "glow-uncommon",
  3: "glow-rare",
  4: "glow-mythic",
};

const DEMO_OPPONENT_NAME = "Aether";
const DEMO_OPPONENT_ADDR = shortDemoAddr(0xa37e);
const ZERO_ADDR = "0x0000000000000000000000000000000000000000";

function shortAddr(addr?: string) {
  if (!addr || addr === ethers.ZeroAddress) return "—";
  if (addr.includes("…")) return addr;
  return `${addr.slice(0, 6)}…${addr.slice(-4)}`;
}

// =============================================================================================
// Card visual
// =============================================================================================

// Image fallback handler — when an asset URL 404s, swap to a rarity-tinted gradient
// background so the card still reads as a real card and not as a broken image.
function handleArtError(e: React.SyntheticEvent<HTMLImageElement>) {
  e.currentTarget.style.display = "none";
}

function Card({
  card,
  selected,
  onToggle,
  faceDown,
  size = "md",
  index = 0,
  selectionOrder,
  fighting,
  destroying,
  victorious,
  rollValue,
  rolling,
  showDieBadge,
  useDemoArt,
}: {
  card: OwnedCard;
  selected?: boolean;
  onToggle?: () => void;
  faceDown?: boolean;
  size?: "sm" | "md" | "lg";
  index?: number;
  selectionOrder?: number; // 1..5 — order user picked the card
  fighting?: boolean;
  destroying?: boolean;
  victorious?: boolean;
  rollValue?: number;
  rolling?: boolean;
  showDieBadge?: boolean;
  useDemoArt?: boolean;
}) {
  const rarity = rarityName(card.rarity) as RarityKey;
  // Demo cards route through the local /landing/ pool because the Pinata gateway is
  // unreliable for arbitrary IDs. Real on-chain cards use the IPFS URL via assetUrl.
  const url = useDemoArt ? demoAssetUrl(card.rarity, card.id) : assetUrl(card.rarity, card.assetId);
  const glow = RARITY_GLOW_CLASS[card.rarity] ?? "";
  const die = dieSizeForRarity(card.rarity);
  const bonus = attackBonusForRarity(card.rarity);
  const isHolo = card.rarity >= 3; // Rare + Mythic get the holographic shimmer
  const cls = [
    "arena-card",
    "arena-card-tcg",
    glow,
    `size-${size}`,
    isHolo ? "is-holo" : "",
    selected ? "is-selected" : "",
    faceDown ? "is-back" : "",
    fighting ? "is-fighting" : "",
    destroying ? "is-destroying" : "",
    victorious ? "is-victor" : "",
  ]
    .filter(Boolean)
    .join(" ");
  // Star count = rarity tier (1..4)
  const stars = Array.from({ length: card.rarity }, (_, i) => i);
  return (
    <button
      type="button"
      onClick={onToggle}
      className={cls}
      style={{ ["--deal-delay" as never]: `${index * 80}ms` }}
      aria-pressed={selected}
      aria-label={`${rarity} Unicore #${card.id.toString()}`}
      disabled={!onToggle}
    >
      <div className="arena-card-inner">
        <div className="arena-card-face arena-card-front">
          {/* Holo shimmer overlay — animated rainbow gradient for Rare/Mythic */}
          {isHolo ? <div className="arena-card-holo" aria-hidden="true" /> : null}
          <div className="arena-card-shine" aria-hidden="true" />

          {/* Top bar: card name + attack bonus pill */}
          <div className="arena-card-namebar">
            <span className="arena-card-name">UNICORE</span>
            <span className={`arena-card-hp${bonus > 0 ? " is-bonus" : ""}`}>
              {bonus > 0 ? `+${bonus}` : "—"}
            </span>
          </div>

          {/* Art window — the "photo" portion of a real TCG card. Takes the bulk of
              vertical space. Falls back to a rarity-tinted gradient if the IPFS image fails. */}
          <div className="arena-card-photo">
            <img
              src={url}
              alt=""
              loading="lazy"
              decoding="async"
              draggable={false}
              onError={handleArtError}
            />
            <div className="arena-card-photo-fallback" aria-hidden="true">
              <span>{rarity[0]}</span>
            </div>
            {(rolling || typeof rollValue === "number") ? (
              <div className={`arena-card-roll-overlay${rolling ? " is-rolling" : ""}`}>
                <DieFace size={die} value={rollValue} rolling={rolling} />
              </div>
            ) : null}
          </div>

          {/* Bottom bar: rarity stars + small id (TCG card number) */}
          <div className="arena-card-footer">
            <span className="arena-card-stars" aria-label={`${rarity} rarity (${card.rarity} stars)`}>
              {stars.map((i) => (
                <svg key={i} viewBox="0 0 12 12" width="9" height="9" aria-hidden="true">
                  <path
                    d="M6 0.5l1.7 3.5 3.8.5-2.8 2.7.7 3.8L6 9.2 2.6 11l.7-3.8L.5 4.5l3.8-.5z"
                    fill="currentColor"
                  />
                </svg>
              ))}
            </span>
            <span className="arena-card-num">#{card.id.toString().slice(-4)}</span>
          </div>

          {/* Top-left die-bonus chip (only on builder hand for clarity) */}
          {showDieBadge ? (
            <div className="arena-card-die-badge" aria-label={`Attack bonus +${bonus}`}>
              d{die}
              {bonus > 0 ? <span className="arena-card-bonus">+{bonus}</span> : null}
            </div>
          ) : null}

          {/* Selection-order pill in the top-right (builder only) */}
          {typeof selectionOrder === "number" ? (
            <div
              className={`arena-card-pos ${selectionOrder <= ACTIVE_SLOTS ? "is-active" : "is-deck"}`}
              aria-label={selectionOrder <= ACTIVE_SLOTS ? "Active" : "Deck"}
            >
              {selectionOrder <= ACTIVE_SLOTS ? `A${selectionOrder}` : `D${selectionOrder - ACTIVE_SLOTS}`}
            </div>
          ) : null}
        </div>
        <div className="arena-card-face arena-card-back">
          <div className="arena-card-back-pattern" aria-hidden="true" />
          <div className="arena-card-back-mark">U</div>
        </div>
      </div>
    </button>
  );
}

// =============================================================================================
// DieFace — rolling number ticker. While `rolling`, cycles random values. Once `value` is
// passed without `rolling`, locks to the resolved value.
// =============================================================================================

function DieFace({ size, value, rolling }: { size: number; value?: number; rolling?: boolean }) {
  const [shuffleVal, setShuffleVal] = useState<number>(value ?? 1);
  useEffect(() => {
    if (!rolling) return;
    const id = setInterval(() => setShuffleVal(Math.floor(Math.random() * size) + 1), 70);
    return () => clearInterval(id);
  }, [rolling, size]);
  const display = rolling ? shuffleVal : (value ?? "");
  return (
    <div className={`arena-die${rolling ? " is-rolling" : ""}`} data-size={`d${size}`}>
      <span className="arena-die-value">{display}</span>
      <span className="arena-die-label">d{size}</span>
    </div>
  );
}

// =============================================================================================
// Match tile (chain lobby)
// =============================================================================================

function MatchTile({
  m,
  onJoin,
  account,
  onCancel,
}: {
  m: MatchSummary;
  onJoin: () => void;
  account?: string;
  onCancel?: () => void;
}) {
  const isMine = account && m.creator.toLowerCase() === account.toLowerCase();
  const expiresIn = Math.max(0, Number(m.joinDeadline) - Math.floor(Date.now() / 1000));
  const expHrs = Math.floor(expiresIn / 3600);
  const expMin = Math.floor((expiresIn % 3600) / 60);
  return (
    <div className="arena-match-tile">
      <div className="arena-match-tile-head">
        <div className="arena-match-id">Match #{m.id.toString()}</div>
        <div className="arena-match-state state-open">{STATE_LABELS[m.state]}</div>
      </div>
      <div className="arena-match-stats">
        <div>
          <small>Ante</small>
          <strong>{formatUnits(m.anteWei)} ETH</strong>
        </div>
        <div>
          <small>Cards</small>
          <strong>{m.cardsPerSide}</strong>
        </div>
        <div>
          <small>Pot</small>
          <strong className="arena-pot">{formatUnits(m.anteWei * 2n)} ETH</strong>
        </div>
      </div>
      <div className="arena-match-meta">
        <span>By {shortAddr(m.creator)}</span>
        <span>
          <Hourglass size={11} strokeWidth={2.2} />
          {expHrs > 0 ? `${expHrs}h ${expMin}m` : `${expMin}m`}
        </span>
      </div>
      <div className="arena-match-tile-actions">
        {isMine ? (
          <button type="button" className="arena-button ghost" onClick={onCancel}>
            <X size={13} strokeWidth={2.4} />
            Cancel
          </button>
        ) : (
          <button type="button" className="arena-button primary" onClick={onJoin}>
            <Swords size={13} strokeWidth={2.4} />
            Join
          </button>
        )}
      </div>
    </div>
  );
}

// =============================================================================================
// Demo state — fully client-side battle simulator. Battle plays out one round at a time
// driven by a useEffect timer chain. The whole BattleResult is computed up front so the
// playback animation is pure presentation; the on-chain version will work the same way
// (one tx → all rolls derived from the match seed → outcome events emitted).
// =============================================================================================

type DemoLiveMatch = {
  id: bigint;
  createdAt: bigint;
  creatorAddress: string;
  opponentAddress: string;
  // 5-card fighter squads. Each side also designates one separate wager card that
  // never enters combat and transfers only if its holder loses the match.
  creatorCards: DemoCard[];
  opponentCards: DemoCard[];
  creatorBetId: bigint;
  opponentBetId: bigint;
  joinedAt: number;
};

// Manual roll-driven phases:
//   awaiting-roll    : active cards are lined up, player's "Roll" button is armed
//   player-rolling   : user's die is tumbling
//   opponent-waiting : user's die has settled; Aether is about to roll
//   opponent-rolling : Aether's die is tumbling
//   resolved         : both dice settled, round winner shown, loser removed
//   done             : battle over — one side has no cards left
type PlaybackPhase =
  | "awaiting-roll"
  | "player-rolling"
  | "opponent-waiting"
  | "opponent-rolling"
  | "resolved"
  | "done";

type Playback = {
  result: BattleResult;
  currentRound: number; // 0..rounds.length-1
  phase: PlaybackPhase;
  // Current state of each side's queue (active+deck combined; first 5 are visually active).
  // Mutated as rounds resolve so the UI can render destruction + deck refill correctly.
  cQueue: DemoCard[];
  oQueue: DemoCard[];
};

type DemoState = {
  // Career stats now track card wins/losses (since the wager is the card itself, not ETH).
  career: { wins: bigint; losses: bigint; draws: bigint; cardsWon: bigint; cardsLost: bigint };
  hand: DemoCard[];
  openMatches: MatchSummary[];
  liveMatch: DemoLiveMatch | null;
  playback: Playback | null;
  revealUnlockAt: number | null; // perf.now() target after which the battle button is armed
};

// 12 cards in the demo collection — gives the user real choice when picking 5 of them.
const DEMO_HAND_POOL = 12;
const REVEAL_COUNTDOWN_MS = 3_000;

function newDemoState(): DemoState {
  return {
    career: { wins: 0n, losses: 0n, draws: 0n, cardsWon: 0n, cardsLost: 0n },
    hand: generateDemoHand(DEMO_HAND_POOL, Math.floor(Math.random() * 1_000_000) + 1),
    openMatches: [],
    liveMatch: null,
    playback: null,
    revealUnlockAt: null,
  };
}

// The player's roll is click-driven. Opponent roll and next-round arming use short timers
// inside Battlefield so the loop feels like a turn-based duel instead of a dashboard form.

// =============================================================================================
// Arena
// =============================================================================================

function Arena() {
  const wallet = useWallet();
  const { account, chainId, connect, disconnect, switchChain, metaMask, getBrowserProvider, getSigner } = wallet;
  const correctNetwork = chainId === MAINNET_CHAIN_ID;
  const arenaDeployed = CONTRACTS.arena !== ZERO_ADDR;
  const isDemoMode = !arenaDeployed;

  // Chain reads (kept for future on-chain build). Currently unused while CONTRACTS.arena is 0x0.
  const [career, setCareer] = useState<{ wins: bigint; losses: bigint; draws: bigint; cardsWon: bigint; cardsLost: bigint } | null>(null);
  const [openMatches, setOpenMatches] = useState<MatchSummary[]>([]);
  const [hand, setHand] = useState<OwnedCard[]>([]);
  const [tab, setTab] = useState<"lobby" | "create" | "live">("lobby");
  // Selection is ORDERED — the first card picked is fighter 1, last is fighter 5.
  const [selectedOrder, setSelectedOrder] = useState<bigint[]>([]);
  // Once 5 fighters are picked, the user designates ONE extra card as the wager.
  // The wager never fights; it is the only card that transfers if its owner loses.
  const [betCardId, setBetCardId] = useState<bigint | null>(null);
  const [loadoutDrag, setLoadoutDrag] = useState<LoadoutDragState | null>(null);
  const [loadoutDragOverBet, setLoadoutDragOverBet] = useState(false);
  const [liveMatchId, setLiveMatchId] = useState<bigint | null>(null);
  const [liveMatch, setLiveMatch] = useState<MatchSummary | null>(null);
  const [resolveBlock, setResolveBlock] = useState<bigint | null>(null);
  const [currentBlock, setCurrentBlock] = useState<bigint | null>(null);
  const [busy, setBusy] = useState(false);
  const [statusMsg, setStatusMsg] = useState("");
  const [isOperator, setIsOperator] = useState(false);

  // Demo state.
  const [demo, setDemo] = useState<DemoState>(() => newDemoState());
  // Re-render trigger for the absolute-time countdown (we don't store the value, we recompute
  // it from `revealUnlockAt - performance.now()` every render).
  const [, setNowTick] = useState(0);
  const refreshTick = useRef(0);
  const loadoutDragRef = useRef<LoadoutDragState | null>(null);
  const suppressLoadoutClickRef = useRef(false);

  // Countdown re-render driver while waiting for "Begin battle" to arm.
  useEffect(() => {
    if (!isDemoMode || !demo.liveMatch || demo.playback || !demo.revealUnlockAt) return;
    const id = setInterval(() => setNowTick((t) => t + 1), 250);
    return () => clearInterval(id);
  }, [isDemoMode, demo.liveMatch, demo.playback, demo.revealUnlockAt]);

  // Battle playback is mostly click-driven, with short Battlefield timers for Aether's
  // response roll and the automatic next-round arming.

  // Chain refresh — left intact for the future arena contract (skipped while demo).
  const refreshAll = useCallback(async () => {
    if (isDemoMode) return;
    if (!arenaDeployed || !account || !correctNetwork) return;
    try {
      const provider = await getBrowserProvider();
      const arena = new ethers.Contract(CONTRACTS.arena, ARENA_ABI, provider);
      const tok = new ethers.Contract(CONTRACTS.token, TOKEN_ABI, provider);

      const [w, l, d, openIds, ops, blk] = await Promise.all([
        arena.wins(account),
        arena.losses(account),
        arena.draws(account),
        arena.getOpenMatches(0n, 50n),
        tok.unicoreOperators(account, CONTRACTS.arena),
        provider.getBlockNumber(),
      ]);

      // cardsWon / cardsLost will come from the new contract once deployed; placeholder 0n.
      setCareer({ wins: w, losses: l, draws: d, cardsWon: 0n, cardsLost: 0n });
      setIsOperator(Boolean(ops));
      setCurrentBlock(BigInt(blk));

      const summaries: MatchSummary[] = [];
      for (const id of openIds as bigint[]) {
        const raw = await arena.matches(id);
        summaries.push({
          id,
          state: Number(raw[0]),
          cardsPerSide: Number(raw[1]),
          createdAt: raw[2] as bigint,
          joinedAt: raw[3] as bigint,
          joinDeadline: raw[4] as bigint,
          anteWei: raw[5] as bigint,
          creator: raw[6] as string,
          opponent: raw[7] as string,
        });
      }
      setOpenMatches(summaries);

      const count = await tok.OwnerUnicoresCount(account);
      const owned: OwnedCard[] = [];
      const pageSize = 50n;
      let page = 0n;
      while (BigInt(owned.length) < count) {
        const res = await tok.OwnerUnicoresPage(account, page, pageSize);
        for (const item of res as Array<{
          id: bigint;
          seed: bigint;
          assetId: bigint;
          rarity: number;
          weight: number;
        }>) {
          owned.push({
            id: item.id,
            seed: item.seed,
            assetId: Number(item.assetId),
            rarity: Number(item.rarity),
            weight: Number(item.weight),
          });
        }
        page += 1n;
      }
      owned.sort((a, b) => b.rarity - a.rarity || (a.id < b.id ? 1 : -1));
      setHand(owned);
    } catch (err) {
      console.error("[arena] refresh failed:", err);
    }
  }, [account, arenaDeployed, correctNetwork, getBrowserProvider, isDemoMode]);

  useEffect(() => {
    if (isDemoMode) return;
    refreshAll();
    const t = setInterval(() => {
      refreshTick.current += 1;
      refreshAll();
    }, 12_000);
    return () => clearInterval(t);
  }, [refreshAll, isDemoMode]);

  // -------- unified data the UI reads from --------
  const uiHand = isDemoMode ? demo.hand : hand;
  const uiOpenMatches = isDemoMode ? demo.openMatches : openMatches;
  const uiCareer = isDemoMode ? demo.career : career;

  // Resolve selectedOrder → ordered fighter cards. The wager is selected separately.
  const orderedSelected = useMemo(() => {
    const byId = new Map(uiHand.map((c) => [c.id.toString(), c]));
    return selectedOrder
      .map((id) => byId.get(id.toString()))
      .filter((x): x is DemoCard => Boolean(x));
  }, [uiHand, selectedOrder]);
  const availableWagerCards = useMemo(
    () => uiHand.filter((card) => !selectedOrder.some((id) => id === card.id)),
    [selectedOrder, uiHand],
  );
  const previewActive = orderedSelected.slice(0, ACTIVE_SLOTS);
  const previewDeck = orderedSelected.slice(ACTIVE_SLOTS, HAND_SIZE);
  const selectionFull = selectedOrder.length >= HAND_SIZE;
  const selectionRemaining = HAND_SIZE - selectedOrder.length;
  const displayHand = selectionFull ? availableWagerCards.concat(orderedSelected) : uiHand;
  const viewportSize = useViewportSize();
  const loadoutCardSize =
    viewportSize.width < 520
      ? 118
      : viewportSize.width < 900
        ? 136
        : Math.round(Math.max(142, Math.min(184, viewportSize.width / 9, viewportSize.height / 5.2)));
  const loadoutCardHeight = Math.round(loadoutCardSize * 1.4);
  const loadoutSlots = Array.from({ length: HAND_SIZE }, (_, i) => orderedSelected[i] ?? null);

  const isSelected = (id: bigint) => selectedOrder.some((s) => s === id);
  const toggleCard = (id: bigint) => {
    setSelectedOrder((prev) => {
      if (prev.includes(id)) {
        // If the user deselected the card they marked as the bet, clear the bet too.
        if (betCardId === id) setBetCardId(null);
        return prev.filter((p) => p !== id);
      }
      if (prev.length >= HAND_SIZE) return prev;
      if (betCardId === id) setBetCardId(null);
      return [...prev, id];
    });
  };

  const startLoadoutDrag = (
    card: DemoCard,
    artUrl: string,
    event: ReactPointerEvent<HTMLElement>,
    canDragWager: boolean,
  ) => {
    if (!canDragWager) return;
    if (event.pointerType === "mouse" && event.button !== 0) return;

    const next: LoadoutDragState = {
      card,
      artUrl,
      x: event.clientX,
      y: event.clientY,
      startX: event.clientX,
      startY: event.clientY,
      active: false,
    };
    loadoutDragRef.current = next;
    setLoadoutDrag(next);
    setLoadoutDragOverBet(false);
  };

  const handleLoadoutCardClick = (id: bigint, event: ReactMouseEvent<HTMLElement>) => {
    if (suppressLoadoutClickRef.current) {
      event.preventDefault();
      event.stopPropagation();
      return;
    }
    if (!isSelected(id) && selectionFull) {
      setBetCardId(id);
      return;
    }
    toggleCard(id);
  };

  const finishLoadoutDrag = useCallback(
    (clientX: number, clientY: number) => {
      const drag = loadoutDragRef.current;
      if (!drag) return;

      const moved = drag.active || Math.hypot(clientX - drag.startX, clientY - drag.startY) > 6;
      const dropTarget = document
        .elementFromPoint(clientX, clientY)
        ?.closest("[data-arena-bet-drop-slot='true']");
      const canWager =
        moved &&
        selectionFull &&
        Boolean(dropTarget) &&
        !orderedSelected.some((card) => card.id === drag.card.id) &&
        availableWagerCards.some((card) => card.id === drag.card.id);

      if (moved) {
        suppressLoadoutClickRef.current = true;
        window.setTimeout(() => {
          suppressLoadoutClickRef.current = false;
        }, 0);
      }

      if (canWager) {
        setBetCardId(drag.card.id);
      }

      loadoutDragRef.current = null;
      setLoadoutDrag(null);
      setLoadoutDragOverBet(false);
    },
    [availableWagerCards, orderedSelected, selectionFull],
  );

  useEffect(() => {
    if (!loadoutDrag) return;

    const handlePointerMove = (event: PointerEvent) => {
      const drag = loadoutDragRef.current;
      if (!drag) return;

      const active = drag.active || Math.hypot(event.clientX - drag.startX, event.clientY - drag.startY) > 6;
      const next = { ...drag, x: event.clientX, y: event.clientY, active };
      loadoutDragRef.current = next;
      setLoadoutDrag(next);

      if (active) {
        event.preventDefault();
        const overBetSlot = Boolean(
          document.elementFromPoint(event.clientX, event.clientY)?.closest("[data-arena-bet-drop-slot='true']"),
        );
        setLoadoutDragOverBet(overBetSlot);
      }
    };

    const handlePointerUp = (event: PointerEvent) => {
      if (loadoutDragRef.current?.active) event.preventDefault();
      finishLoadoutDrag(event.clientX, event.clientY);
    };

    const handlePointerCancel = () => {
      loadoutDragRef.current = null;
      setLoadoutDrag(null);
      setLoadoutDragOverBet(false);
    };

    window.addEventListener("pointermove", handlePointerMove, { passive: false });
    window.addEventListener("pointerup", handlePointerUp);
    window.addEventListener("pointercancel", handlePointerCancel);

    return () => {
      window.removeEventListener("pointermove", handlePointerMove);
      window.removeEventListener("pointerup", handlePointerUp);
      window.removeEventListener("pointercancel", handlePointerCancel);
    };
  }, [finishLoadoutDrag, loadoutDrag?.card.id]);

  // -------- handlers (demo path is what's exercised today) --------

  const handleApproveOperator = async () => {
    if (isDemoMode) {
      setIsOperator(true);
      setStatusMsg("Demo: approval skipped (no contract).");
      return;
    }
    if (!account || !correctNetwork) return;
    setBusy(true);
    setStatusMsg("Approving arena to move your cards…");
    try {
      const signer = await getSigner();
      const tok = new ethers.Contract(CONTRACTS.token, TOKEN_ABI, signer);
      const tx = await tok.setUnicoreOperator(CONTRACTS.arena, true);
      await tx.wait();
      setIsOperator(true);
      setStatusMsg("Approved. You're ready to play.");
    } catch (err) {
      const m = err instanceof Error ? err.message : String(err);
      setStatusMsg(m.length > 140 ? m.slice(0, 140) + "…" : m);
    } finally {
      setBusy(false);
    }
  };

  const handleCreate = async () => {
    if (orderedSelected.length !== HAND_SIZE) {
      setStatusMsg(`Pick exactly ${HAND_SIZE} fighters (you have ${orderedSelected.length}).`);
      return;
    }
    if (!betCardId) {
      setStatusMsg("Pick one extra card as the wager. Your 5 fighters stay in the fight roster.");
      return;
    }
    if (orderedSelected.some((card) => card.id === betCardId)) {
      setStatusMsg("Your wager must be separate from your 5 fighters. Pick a card that is not in the squad.");
      setBetCardId(null);
      return;
    }
    if (isDemoMode) {
      const matchId = BigInt(Date.now());
      const aiPool = generateAiHand(HAND_SIZE + 1, Number(matchId % 1_000_000n));
      // AI stakes its best card, then fights with the other 5.
      const aiBet = [...aiPool].sort((a, b) => b.rarity - a.rarity || b.weight - a.weight)[0];
      const aiCards = aiPool.filter((card) => card.id !== aiBet.id).slice(0, HAND_SIZE);
      const lm: DemoLiveMatch = {
        id: matchId,
        createdAt: BigInt(Math.floor(Date.now() / 1000)),
        creatorAddress: account ?? "0xYou",
        opponentAddress: DEMO_OPPONENT_ADDR,
        creatorCards: orderedSelected.slice(),
        opponentCards: aiCards,
        creatorBetId: betCardId,
        opponentBetId: aiBet.id,
        joinedAt: performance.now(),
      };
      // Pre-compute the entire battle outcome and seed round 1 ready to roll.
      const matchSeed = Number(lm.id % 1_000_000n) ^ 0xb47713;
      const result = simulateBattle(lm.creatorCards, lm.opponentCards, matchSeed);
      setDemo((d) => ({
        ...d,
        liveMatch: lm,
        playback: {
          result,
          currentRound: 0,
          phase: "awaiting-roll",
          cQueue: lm.creatorCards.slice(),
          oQueue: lm.opponentCards.slice(),
        },
        revealUnlockAt: null,
      }));
      setSelectedOrder([]);
      setBetCardId(null);
      setTab("live");
      setStatusMsg(`${DEMO_OPPONENT_NAME} matched your stake. Roll the dice when you're ready.`);
      return;
    }
    setStatusMsg("On-chain battles aren't deployed yet. The contract will be rewritten to match the new card-bet design.");
  };

  // Begin the battle: simulate the full result up front, set up the first round in
  // 'awaiting-roll' state. The user clicks "Roll" to spin the dice.
  const handleBeginBattle = () => {
    if (!isDemoMode || !demo.liveMatch) return;
    const lm = demo.liveMatch;
    const matchSeed = Number(lm.id % 1_000_000n) ^ 0xb47713;
    const result = simulateBattle(lm.creatorCards, lm.opponentCards, matchSeed);
    setDemo((d) => ({
      ...d,
      playback: {
        result,
        currentRound: 0,
        phase: "awaiting-roll",
        cQueue: lm.creatorCards.slice(),
        oQueue: lm.opponentCards.slice(),
      },
    }));
  };

  // Click "Roll" — the player rolls first. Aether rolls after this die settles.
  const handleRollDice = () => {
    setStatusMsg("Your die is rolling.");
    setDemo((d) => {
      if (!d.playback || d.playback.phase !== "awaiting-roll") return d;
      return { ...d, playback: { ...d.playback, phase: "player-rolling" } };
    });
  };

  const handleCreatorDiceSettled = () => {
    setStatusMsg(`Waiting for ${DEMO_OPPONENT_NAME} to roll.`);
    setDemo((d) => {
      if (!d.playback || d.playback.phase !== "player-rolling") return d;
      return { ...d, playback: { ...d.playback, phase: "opponent-waiting" } };
    });
  };

  const handleOpponentRollDice = () => {
    setStatusMsg(`${DEMO_OPPONENT_NAME} is rolling.`);
    setDemo((d) => {
      if (!d.playback || d.playback.phase !== "opponent-waiting") return d;
      return { ...d, playback: { ...d.playback, phase: "opponent-rolling" } };
    });
  };

  // Opponent die settled — apply the round outcome. The loser is the side that eventually
  // has no cards left; until then the next player roll is armed automatically.
  const handleOpponentDiceSettled = () => {
    const cur = demo.playback;
    const round = cur?.phase === "opponent-rolling" ? cur.result.rounds[cur.currentRound] : undefined;
    if (cur && round) {
      const isLast = cur.currentRound + 1 >= cur.result.rounds.length;
      const youWinRound = round.outcome === "creator-wins";
      const theyWinRound = round.outcome === "opponent-wins";
      const verdict = youWinRound
        ? `You hit: ${round.creatorAttack} beats ${round.opponentAttack}.`
        : theyWinRound
          ? `${DEMO_OPPONENT_NAME} hits: ${round.opponentAttack} beats ${round.creatorAttack}.`
          : `Double KO: both attacks landed at ${round.creatorAttack}.`;
      const next = isLast
        ? cur.result.winner === "creator"
          ? " Match won."
          : cur.result.winner === "opponent"
            ? " Match lost."
            : " Match ended in a draw."
        : " Next roll is arming.";
      setStatusMsg(`${verdict}${next}`);
    }
    setDemo((d) => {
      if (!d.playback || d.playback.phase !== "opponent-rolling") return d;
      const cur = d.playback;
      const round = cur.result.rounds[cur.currentRound];
      if (!round) return d;
      return { ...d, playback: { ...cur, phase: "resolved" } };
    });
  };

  const handleAutoNextRound = () => {
    const currentPlayback = demo.playback;
    const isLastResolvedRound = Boolean(
      currentPlayback &&
        currentPlayback.phase === "resolved" &&
        currentPlayback.currentRound + 1 >= currentPlayback.result.rounds.length,
    );
    setDemo((d) => {
      if (!d.playback || d.playback.phase !== "resolved") return d;
      const cur = d.playback;
      const round = cur.result.rounds[cur.currentRound];
      if (!round) return d;

      let cQueue = cur.cQueue;
      let oQueue = cur.oQueue;
      if (round.outcome === "creator-wins") {
        oQueue = oQueue.slice(1);
      } else if (round.outcome === "opponent-wins") {
        cQueue = cQueue.slice(1);
      } else {
        cQueue = cQueue.slice(1);
        oQueue = oQueue.slice(1);
      }

      const isLast = cur.currentRound + 1 >= cur.result.rounds.length;
      if (isLast) {
        const wonCreator = cur.result.winner === "creator";
        const drew = cur.result.winner === "draw";
        // Bet-card transfer: winner gains opponent's bet card; loser loses theirs.
        // Tie = no transfer, both keep their bets.
        return {
          ...d,
          playback: { ...cur, phase: "done", cQueue, oQueue },
          career: {
            wins: d.career.wins + (wonCreator ? 1n : 0n),
            losses: d.career.losses + (!wonCreator && !drew ? 1n : 0n),
            draws: d.career.draws + (drew ? 1n : 0n),
            cardsWon: d.career.cardsWon + (wonCreator ? 1n : 0n),
            cardsLost: d.career.cardsLost + (!wonCreator && !drew ? 1n : 0n),
          },
        };
      }

      return {
        ...d,
        playback: { ...cur, cQueue, oQueue, currentRound: cur.currentRound + 1, phase: "awaiting-roll" },
      };
    });
    setStatusMsg(isLastResolvedRound ? "Match complete." : "Your roll is ready.");
  };

  const handleDemoReset = () => {
    setDemo(newDemoState());
    setSelectedOrder([]);
    setTab("lobby");
    setStatusMsg(`Fresh run ready - press Play Now when you're ready.`);
  };

  const handleDemoExitMatch = () => {
    setDemo((d) => ({ ...d, liveMatch: null, playback: null, revealUnlockAt: null }));
    setTab("lobby");
  };

  // Demo countdown — derived from absolute timestamp so it never desyncs.
  const demoMsRemaining =
    isDemoMode && demo.liveMatch && !demo.playback && demo.revealUnlockAt
      ? Math.max(0, demo.revealUnlockAt - performance.now())
      : null;
  const canBeginBattle = Boolean(isDemoMode && demo.liveMatch && !demo.playback && (demoMsRemaining ?? 1) <= 0);

  // -------- render --------

  return (
    <main className={`arena-page arena-page-${tab}${loadoutDrag?.active ? " is-card-dragging" : ""}`}>
      <header className="arena-topbar">
        <a className="arena-brand" href="/">
          <Swords size={16} strokeWidth={2.4} />
          <span>UNICORE · ARENA</span>
        </a>
        <nav className="arena-nav" aria-label="Primary">
          <a href="/dashboard">Dashboard</a>
          <a href="/market">Market</a>
          <a className="is-active" href="/arena">Arena</a>
          <a href="/swap">Swap</a>
        </nav>
        <div className="arena-wallet">
          <WalletNavButton
            variant="market"
            account={account ?? ""}
            correctNetwork={correctNetwork}
            onConnect={() => {
              if (metaMask) void connect(metaMask);
            }}
            onSwitchChain={() => {
              void switchChain(MAINNET_CHAIN_HEX);
            }}
            onDisconnect={() => disconnect()}
          />
        </div>
      </header>

      {tab === "lobby" ? (
        <section className="arena-start-menu" aria-label="Arena start menu">
          <div className="arena-start-scanline" aria-hidden="true" />
          <div className="arena-start-shell">
            <div className="arena-start-copy">
              <div className="arena-start-kicker">
                <Dices size={14} strokeWidth={2.5} />
                5v5 dice combat
              </div>
              <h1 className="arena-start-title">
                <span>UNICORE</span>
                <em>ARENA</em>
              </h1>
              <p className="arena-start-sub">
                Draft five fighters. Stake one extra card. Roll higher, break their front line, and run {DEMO_OPPONENT_NAME}
                {" "}out of cards.
              </p>

              <div className="arena-start-options" role="menu" aria-label="Arena actions">
                <button type="button" className="arena-start-choice is-primary" onClick={() => setTab("create")}>
                  <span>
                    <Swords size={18} strokeWidth={2.5} />
                    Play now
                  </span>
                  <ArrowRight size={18} strokeWidth={2.5} />
                </button>
                <button
                  type="button"
                  className="arena-start-choice"
                  onClick={() => {
                    if ((isDemoMode && demo.liveMatch) || (!isDemoMode && liveMatch)) {
                      setTab("live");
                    } else {
                      setStatusMsg(`No match yet - choose ${HAND_SIZE} fighters and 1 wager first.`);
                    }
                  }}
                >
                  <span>
                    <Crown size={18} strokeWidth={2.5} />
                    Continue match
                  </span>
                  <span className="arena-start-choice-meta">{demo.playback || liveMatch ? "Ready" : "Locked"}</span>
                </button>
                <button
                  type="button"
                  className="arena-start-choice"
                  onClick={() =>
                    setStatusMsg(
                      `Win condition: roll higher, destroy the lead card, and empty ${DEMO_OPPONENT_NAME}'s side first.`,
                    )
                  }
                >
                  <span>
                    <Trophy size={18} strokeWidth={2.5} />
                    How to win
                  </span>
                  <span className="arena-start-choice-meta">Quick rules</span>
                </button>
                {isDemoMode ? (
                  <button type="button" className="arena-start-choice" onClick={handleDemoReset}>
                    <span>
                      <Sparkles size={18} strokeWidth={2.5} />
                      New run
                    </span>
                    <span className="arena-start-choice-meta">Shuffle hand</span>
                  </button>
                ) : null}
              </div>
            </div>

            <div className="arena-start-art" aria-hidden="true">
              <div className="arena-start-card-stack">
                <img className="arena-start-card is-left" src="/landing/mythic-cosmic.png" alt="" />
                <img className="arena-start-card is-main" src="/landing/mythic-royal.png" alt="" />
                <img className="arena-start-card is-right" src="/landing/ref-rare.png" alt="" />
              </div>
            </div>

            <aside className="arena-start-panel" aria-label="Match briefing">
              <div className="arena-start-panel-head">
                <span>Match briefing</span>
                <strong>Winner takes stake</strong>
              </div>
              <ol className="arena-start-rules">
                <li>
                  <span>01</span>
                  Pick exactly {HAND_SIZE} fighters.
                </li>
                <li>
                  <span>02</span>
                  Choose 1 more card as the wager.
                </li>
                <li>
                  <span>03</span>
                  Roll head-to-head. Rarity adds attack.
                </li>
                <li>
                  <span>04</span>
                  No cards left means defeat.
                </li>
              </ol>
              <dl className="arena-start-record">
                <div>
                  <dt>Wins</dt>
                  <dd>{uiCareer ? uiCareer.wins.toString() : "0"}</dd>
                </div>
                <div>
                  <dt>Losses</dt>
                  <dd>{uiCareer ? uiCareer.losses.toString() : "0"}</dd>
                </div>
                <div>
                  <dt>Won</dt>
                  <dd>{uiCareer ? uiCareer.cardsWon.toString() : "0"}</dd>
                </div>
                <div>
                  <dt>Lost</dt>
                  <dd>{uiCareer ? uiCareer.cardsLost.toString() : "0"}</dd>
                </div>
              </dl>
            </aside>
          </div>
        </section>
      ) : null}

      {!isDemoMode && !account ? (
        <section className="arena-soon">
          <div className="arena-soon-card">
            <Shield size={22} strokeWidth={2.2} />
            <h2>Connect a wallet to step in</h2>
            <p>You'll need a wallet that holds at least 10 Unicore cores to play.</p>
          </div>
        </section>
      ) : !isDemoMode && !correctNetwork ? (
        <section className="arena-soon">
          <div className="arena-soon-card">
            <Shield size={22} strokeWidth={2.2} />
            <h2>Switch to Ethereum mainnet</h2>
            <button type="button" className="arena-button primary" onClick={() => switchChain(MAINNET_CHAIN_HEX)}>
              Switch network
            </button>
          </div>
        </section>
      ) : (
        <>
          {tab !== "live" && tab !== "lobby" ? (
          <nav className="arena-tabs" role="tablist" aria-label="Arena views">
            {[
              { key: "lobby", label: "Menu", icon: Trophy },
              { key: "create", label: "Loadout", icon: Plus },
              { key: "live", label: demo.playback ? "Battle" : "Match", icon: Crown },
            ].map((t) => {
              const Icon = t.icon;
              const active = tab === (t.key as typeof tab);
              return (
                <button
                  key={t.key}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  className={active ? "is-active" : ""}
                  onClick={() => setTab(t.key as typeof tab)}
                >
                  <Icon size={14} strokeWidth={2.4} />
                  {t.label}
                </button>
              );
            })}
          </nav>
          ) : null}

          {!isOperator && !isDemoMode ? (
            <section className="arena-approve">
              <div className="arena-approve-card">
                <p>Authorize the arena once to escrow your cards during a battle. Cards always return to you afterward.</p>
                <button
                  type="button"
                  className="arena-button primary"
                  onClick={handleApproveOperator}
                  disabled={busy}
                >
                  {busy ? "Approving…" : "Approve arena"}
                  <ArrowRight size={14} strokeWidth={2.4} />
                </button>
              </div>
            </section>
          ) : null}

          {tab === "create" ? (
            <section className="arena-builder arena-loadout-screen">
              <div className="arena-loadout-scanline" aria-hidden="true" />
              <div className="arena-loadout-hud">
                <button type="button" className="arena-loadout-back" onClick={() => setTab("lobby")}>
                  <ArrowLeft size={24} strokeWidth={2.5} />
                  <span className="sr-only">Back to arena menu</span>
                </button>
                <div className="arena-loadout-title">
                  <span>Pre-battle loadout</span>
                  <h2>Choose Your Five</h2>
                </div>
                <div className="arena-loadout-status" aria-label="Loadout status">
                  <span>{selectedOrder.length}/{HAND_SIZE}</span>
                  <strong>{selectionFull ? "Squad ready" : `${selectionRemaining} slots open`}</strong>
                </div>
              </div>
              <div className="arena-builder-shell">
                <div className="arena-builder-pane">
                  <div className="arena-section-head arena-loadout-section-head">
                    <div>
                      <span className="arena-loadout-overline">Fighter roster</span>
                      <h2>Roster Deck</h2>
                    </div>
                    <span className="arena-builder-count">
                      {selectionFull ? "Ready to wager" : `Pick ${selectionRemaining} more`}
                    </span>
                  </div>

                  <div className="arena-squad-tray" aria-label="Selected fighters">
                    <div className="arena-squad-tray-head">
                      <span>Your squad</span>
                      <strong>{selectedOrder.length}/{HAND_SIZE}</strong>
                    </div>
                    <div className="arena-squad-slots">
                      {loadoutSlots.map((card, i) => {
                        const url = card ? (isDemoMode ? demoAssetUrl(card.rarity, card.id) : assetUrl(card.rarity, card.assetId)) : "";
                        return (
                          <button
                            key={`loadout-slot-${i}`}
                            type="button"
                            className={`arena-squad-slot ${card ? (RARITY_GLOW_CLASS[card.rarity] ?? "") : "is-empty"}`}
                            onClick={card ? (event) => handleLoadoutCardClick(card.id, event) : undefined}
                            draggable={false}
                            onDragStart={(event) => event.preventDefault()}
                            onPointerDownCapture={card ? (event) => startLoadoutDrag(card, url, event, false) : undefined}
                            disabled={!card}
                            title={card ? `Remove ${rarityName(card.rarity)} fighter` : `Open squad slot ${i + 1}`}
                          >
                            {card ? <img src={url} alt="" loading="lazy" draggable={false} /> : <span>{i + 1}</span>}
                            <small>{card ? rarityName(card.rarity) : "Empty"}</small>
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {uiHand.length === 0 ? (
                    <div className="arena-empty">
                      <Shield size={20} strokeWidth={2.2} />
                      <p>You need at least {HAND_SIZE + 1} Unicore cores: {HAND_SIZE} fighters and 1 wager.</p>
                    </div>
                  ) : (
                    <div
                      className="arena-hand-grid"
                      style={{ "--loadout-card-size": `${loadoutCardSize}px` } as CSSProperties}
                    >
                      {displayHand.map((c, i) => {
                        const url = isDemoMode ? demoAssetUrl(c.rarity, c.id) : assetUrl(c.rarity, c.assetId);
                        const selectedIndex = selectedOrder.findIndex((id) => id === c.id);
                        const selected = selectedIndex >= 0;
                        const isBetCard = betCardId === c.id;
                        const canDragWager = selectionFull && !selected;
                        return (
                        <div
                            key={c.id.toString()}
                            className={`arena-loadout-card-slot ${selected ? "is-selected" : ""}${isBetCard ? " is-wager" : ""}${canDragWager ? " is-wager-candidate" : ""}`}
                            data-card-id={c.id.toString()}
                            draggable={false}
                            onDragStart={(event) => event.preventDefault()}
                            onPointerDownCapture={(event) => startLoadoutDrag(c, url, event, canDragWager)}
                            onClick={(event) => handleLoadoutCardClick(c.id, event)}
                            style={
                              {
                                "--deal-i": i,
                                "--loadout-card-size": `${loadoutCardSize}px`,
                                "--loadout-card-height": `${loadoutCardHeight}px`,
                              } as CSSProperties
                            }
                          >
                            <Card3D
                              artUrl={url}
                              rarity={c.rarity}
                              bonus={attackBonusForRarity(c.rarity)}
                              cardId={c.id}
                              selected={selected}
                              size={loadoutCardSize}
                            />
                            <span className="arena-loadout-card-tag">
                              {selected ? `Fighter ${selectedIndex + 1}` : isBetCard ? "Wager" : selectionFull ? "Bet candidate" : rarityName(c.rarity)}
                            </span>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>

                <aside className="arena-builder-side">
                  <BetPicker
                    wagerCards={availableWagerCards}
                    fighterCount={orderedSelected.length}
                    betCardId={betCardId}
                    onPick={setBetCardId}
                    isDemoMode={isDemoMode}
                    forceDragActive={loadoutDragOverBet}
                  />

                  <div className="arena-loadout-briefing">
                    <h3>Battle plan</h3>
                    <div>
                      <Dices size={14} strokeWidth={2.5} />
                      <span>Every fighter rolls a d6.</span>
                    </div>
                    <div>
                      <Zap size={14} strokeWidth={2.5} />
                      <span>Rarity adds the attack bonus.</span>
                    </div>
                    <div>
                      <Skull size={14} strokeWidth={2.5} />
                      <span>No cards left means defeat.</span>
                    </div>
                  </div>

                  <button
                    type="button"
                    className="arena-button primary arena-create-btn"
                    onClick={handleCreate}
                    disabled={busy || orderedSelected.length !== HAND_SIZE || !betCardId || orderedSelected.some((card) => card.id === betCardId)}
                  >
                    {busy
                      ? "Working…"
                        : orderedSelected.length !== HAND_SIZE
                          ? `Pick ${selectionRemaining} more fighter${selectionRemaining === 1 ? "" : "s"}`
                        : !betCardId
                          ? "Choose your wager"
                          : isDemoMode
                            ? `Enter arena vs ${DEMO_OPPONENT_NAME}`
                            : `Stake bet & open match`}
                    <ArrowRight size={14} strokeWidth={2.4} />
                  </button>
                </aside>
              </div>
            </section>
          ) : null}

          {tab === "live" ? (
            <section className="arena-live">
              {(!isDemoMode && !liveMatch) || (isDemoMode && !demo.liveMatch) ? (
                <div className="arena-empty">
                  <Hourglass size={20} strokeWidth={2.2} />
                  <p>No active match. Press Play Now to choose your squad.</p>
                  <button type="button" className="arena-button primary" onClick={() => setTab("create")}>
                    Play now
                    <ArrowRight size={14} strokeWidth={2.4} />
                  </button>
                </div>
              ) : (
                <Battlefield
                  isDemoMode={isDemoMode}
                  demo={demo}
                  liveMatch={liveMatch}
                  account={account}
                  canBeginBattle={canBeginBattle}
                  msRemaining={demoMsRemaining}
                  onBegin={handleBeginBattle}
                  onRoll={handleRollDice}
                  onCreatorDiceSettled={handleCreatorDiceSettled}
                  onOpponentRoll={handleOpponentRollDice}
                  onOpponentDiceSettled={handleOpponentDiceSettled}
                  onAutoNextRound={handleAutoNextRound}
                  onExit={handleDemoExitMatch}
                  onPlayAgain={handleDemoReset}
                />
              )}
            </section>
          ) : null}

          {statusMsg ? (
            <div className="arena-toast" role="status" aria-live="polite">
              {statusMsg}
            </div>
          ) : null}

          {loadoutDrag?.active ? (
            <div
              className={`arena-card-drag-ghost ${RARITY_GLOW_CLASS[loadoutDrag.card.rarity] ?? ""}`}
              style={
                {
                  "--drag-x": `${loadoutDrag.x}px`,
                  "--drag-y": `${loadoutDrag.y}px`,
                  "--drag-w": `${Math.round(loadoutCardSize * 0.84)}px`,
                } as CSSProperties
              }
              aria-hidden="true"
            >
              <img src={loadoutDrag.artUrl} alt="" draggable={false} />
              <span>{rarityName(loadoutDrag.card.rarity)}</span>
            </div>
          ) : null}
        </>
      )}
    </main>
  );
}

// =============================================================================================
// BetPicker — shown in the builder sidebar. After the user has picked 5 fighters, this
// becomes a drop slot. The wager must be dragged in from the roster, which makes the
// commitment feel like a game action instead of another form control.
// =============================================================================================
function BetPicker({
  wagerCards,
  fighterCount,
  betCardId,
  onPick,
  isDemoMode,
  forceDragActive = false,
}: {
  wagerCards: DemoCard[];
  fighterCount: number;
  betCardId: bigint | null;
  onPick: (id: bigint) => void;
  isDemoMode: boolean;
  forceDragActive?: boolean;
}) {
  const [dragActive, setDragActive] = useState(false);
  const ready = fighterCount === HAND_SIZE;
  const betCard = wagerCards.find((c) => c.id === betCardId);
  const betCardUrl = betCard ? (isDemoMode ? demoAssetUrl(betCard.rarity, betCard.id) : assetUrl(betCard.rarity, betCard.assetId)) : "";

  const handleDragOver = (event: DragEvent<HTMLDivElement>) => {
    if (!ready) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = "copy";
    setDragActive(true);
  };

  const handleDragLeave = (event: DragEvent<HTMLDivElement>) => {
    if (!event.currentTarget.contains(event.relatedTarget as Node | null)) {
      setDragActive(false);
    }
  };

  const handleDrop = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    setDragActive(false);
    if (!ready) return;
    const rawId =
      event.dataTransfer.getData("application/x-unicore-card-id") ||
      event.dataTransfer.getData("text/plain");
    const wager = wagerCards.find((c) => c.id.toString() === rawId);
    if (wager) {
      onPick(wager.id);
    }
  };

  return (
    <div className="arena-builder-card arena-betpicker">
      <h3>Your bet</h3>
      {!ready ? (
        <p className="arena-betpicker-note">
          Pick all {HAND_SIZE} fighters first. Then choose one extra card as the wager.
        </p>
      ) : wagerCards.length === 0 ? (
        <p className="arena-betpicker-note">
          You need 1 more card outside your fighter squad to place a wager.
        </p>
      ) : (
        <>
          <p className="arena-betpicker-note">
            Drag an unselected card from your roster into the slot. That wager transfers only if you lose;
            your 5 fighters stay in the battle roster.
          </p>
          <div
            className={`arena-bet-drop-slot ${ready ? "is-ready" : "is-locked"}${dragActive || forceDragActive ? " is-dragging" : ""}${betCard ? ` is-filled ${RARITY_GLOW_CLASS[betCard.rarity] ?? ""}` : ""}`}
            data-arena-bet-drop-slot="true"
            onDragEnter={handleDragOver}
            onDragOver={handleDragOver}
            onDragLeave={handleDragLeave}
            onDrop={handleDrop}
            role="button"
            tabIndex={0}
            aria-label={betCard ? `Wager ${rarityName(betCard.rarity)} card` : "Drop wager card"}
          >
            {betCard ? (
              <>
                <img src={betCardUrl} alt="" loading="lazy" />
                <span className="arena-bet-drop-badge">Wager</span>
              </>
            ) : (
              <div className="arena-bet-empty-card">
                <Plus size={20} strokeWidth={2.8} />
                <strong>Drop card</strong>
                <span>Not a fighter</span>
              </div>
            )}
          </div>
          {betCard ? (
            <div className="arena-betpicker-summary">
              Wagering <strong>{rarityName(betCard.rarity)}</strong> · #{betCard.id.toString().slice(-4)}
              {" "}({attackBonusForRarity(betCard.rarity) > 0 ? `+${attackBonusForRarity(betCard.rarity)}` : "+0"} bonus)
            </div>
          ) : null}
        </>
      )}
    </div>
  );
}

function HowToCard({ n, title, body }: { n: number; title: string; body: string }) {
  return (
    <div className="arena-howto">
      <div className="arena-howto-num">{n}</div>
      <h4>{title}</h4>
      <p>{body}</p>
    </div>
  );
}

function DeckPreview({ active, deck }: { active: DemoCard[]; deck: DemoCard[] }) {
  const totalCards = active.length + deck.length;
  // Every card rolls a d6, so the average roll is just 3.5 regardless of composition.
  const dieAvg = totalCards === 0 ? 0 : DIE_SIZE_AVG;
  const totalBonus = active.concat(deck).reduce((acc, c) => acc + attackBonusForRarity(c.rarity), 0);
  const lead = active[0];
  return (
    <div className="arena-builder-card arena-deck-preview">
      <h3>Lineup</h3>
      <div className="arena-deck-stats">
        <div>
          <small>Picked</small>
          <strong>{active.length}/{ACTIVE_SLOTS}</strong>
        </div>
        <div>
          <small>Total bonus</small>
          <strong>+{totalBonus}</strong>
        </div>
        <div>
          <small>Avg roll</small>
          <strong>{dieAvg.toFixed(1)}</strong>
        </div>
      </div>
      {active.length > 0 ? (
        <div className="arena-deck-rows">
          <DeckPreviewRow label="Fighters" cards={active} slots={ACTIVE_SLOTS} />
        </div>
      ) : null}
      {lead ? (
        <div className="arena-deck-lead">
          Lead fighter: <strong>{rarityName(lead.rarity)}</strong> · +{attackBonusForRarity(lead.rarity)} bonus
        </div>
      ) : null}
    </div>
  );
}

// d6 average is fixed at 3.5; the helper used to compute average die-size by rarity but
// every card now rolls a d6 so the average roll is constant.
const DIE_SIZE_AVG = 3.5;

function useViewportSize() {
  const [size, setSize] = useState(() =>
    typeof window === "undefined"
      ? { width: 1280, height: 800 }
      : { width: window.innerWidth, height: window.innerHeight },
  );
  useEffect(() => {
    if (typeof window === "undefined") return;
    let raf = 0;
    const onResize = () => {
      window.cancelAnimationFrame(raf);
      raf = window.requestAnimationFrame(() =>
        setSize({ width: window.innerWidth, height: window.innerHeight }),
      );
    };
    window.addEventListener("resize", onResize);
    return () => {
      window.cancelAnimationFrame(raf);
      window.removeEventListener("resize", onResize);
    };
  }, []);
  return size;
}

function useViewportWidth() {
  return useViewportSize().width;
}

function DeckPreviewRow({
  label,
  cards,
  slots,
  faceDown,
}: {
  label: string;
  cards: DemoCard[];
  slots: number;
  faceDown?: boolean;
}) {
  return (
    <div className="arena-deck-row">
      <span className="arena-deck-row-label">{label}</span>
      <div className="arena-deck-row-cards">
        {Array.from({ length: slots }, (_, i) => {
          const c = cards[i];
          if (!c) return <div key={i} className="arena-deck-slot is-empty" aria-hidden="true" />;
          return (
            <div
              key={c.id.toString()}
              className={`arena-deck-slot ${RARITY_GLOW_CLASS[c.rarity] ?? ""}${faceDown ? " is-back" : ""}`}
            >
              <span className="arena-deck-slot-die">d{dieSizeForRarity(c.rarity)}</span>
            </div>
          );
        })}
      </div>
    </div>
  );
}

// =============================================================================================
// Battlefield — the live stage with both armies, dice rolls, and round-by-round playback.
// =============================================================================================

function Battlefield({
  isDemoMode,
  demo,
  liveMatch,
  account,
  canBeginBattle,
  msRemaining,
  onBegin,
  onRoll,
  onCreatorDiceSettled,
  onOpponentRoll,
  onOpponentDiceSettled,
  onAutoNextRound,
  onExit,
  onPlayAgain,
}: {
  isDemoMode: boolean;
  demo: DemoState;
  liveMatch: MatchSummary | null;
  account?: string;
  canBeginBattle: boolean;
  msRemaining: number | null;
  onBegin: () => void;
  onRoll: () => void;
  onCreatorDiceSettled: () => void;
  onOpponentRoll: () => void;
  onOpponentDiceSettled: () => void;
  onAutoNextRound: () => void;
  onExit: () => void;
  onPlayAgain: () => void;
}) {
  const lm = isDemoMode ? demo.liveMatch : null;

  // Aether rolls automatically after the player's die lands. The next round also arms
  // automatically after the crown/result beat, so no Next Round button is needed.
  useEffect(() => {
    if (demo.playback?.phase !== "opponent-waiting") return;
    const id = window.setTimeout(onOpponentRoll, 900);
    return () => window.clearTimeout(id);
  }, [demo.playback?.phase, demo.playback?.currentRound, onOpponentRoll]);

  useEffect(() => {
    if (demo.playback?.phase !== "resolved") return;
    const id = window.setTimeout(onAutoNextRound, 1450);
    return () => window.clearTimeout(id);
  }, [demo.playback?.phase, demo.playback?.currentRound, onAutoNextRound]);

  if (!isDemoMode || !lm) {
    return (
      <div className="arena-empty">
        <p>On-chain battles aren't deployed yet — try the demo mode for the full experience.</p>
      </div>
    );
  }
  const pb = demo.playback;
  const cQueue = pb ? pb.cQueue : lm.creatorCards;
  const oQueue = pb ? pb.oQueue : lm.opponentCards;
  const round = pb ? pb.result.rounds[pb.currentRound] : null;
  const phase = pb?.phase;
  const isAwaitingRoll = phase === "awaiting-roll";
  const isPlayerRolling = phase === "player-rolling";
  const isOpponentWaiting = phase === "opponent-waiting";
  const isOpponentRolling = phase === "opponent-rolling";
  const isResolved = phase === "resolved";
  const isDone = phase === "done";
  const isBeforeResolve = isAwaitingRoll || isPlayerRolling || isOpponentWaiting || isOpponentRolling;
  const showDice = Boolean(round && phase);

  // The leftmost active card on each side is the current fighter.
  // During 'resolved' phase the loser is already removed from the queue, so we look at the
  // round metadata to know who fought (and who won).
  const fightingCard = {
    creator: isBeforeResolve ? cQueue[0] : isResolved || isDone ? round?.creatorCard : undefined,
    opponent: isBeforeResolve ? oQueue[0] : isResolved || isDone ? round?.opponentCard : undefined,
  };

  const winnerSide: "creator" | "opponent" | "draw" | null = isDone ? pb!.result.winner : null;
  const youAreWinner = isDone && winnerSide === "creator";
  const youLost = isDone && winnerSide === "opponent";
  const drew = isDone && winnerSide === "draw";
  const victoryName = youAreWinner ? "YOU WON" : youLost ? `${DEMO_OPPONENT_NAME} WON` : "DRAW";
  const victoryLine = youAreWinner
    ? "Pot secured."
    : youLost
      ? `${DEMO_OPPONENT_NAME} took the pot.`
      : "No winner this time.";
  const completedRoundCount = !pb ? 0 : isDone ? pb.result.rounds.length : isResolved ? pb.currentRound + 1 : pb.currentRound;
  const completedRounds = pb ? pb.result.rounds.slice(0, completedRoundCount) : [];
  const creatorCrowns = completedRounds.filter((r) => r.outcome === "creator-wins").length;
  const opponentCrowns = completedRounds.filter((r) => r.outcome === "opponent-wins").length;
  const roundLabel = pb ? `Round ${Math.min(pb.currentRound + 1, pb.result.rounds.length)} of ${pb.result.rounds.length}` : "Ready room";
  const combatTitle = !pb
    ? canBeginBattle
      ? "Both squads are locked. Start the fight."
      : "Aether is entering the arena."
    : isAwaitingRoll
      ? "Your move: throw the dice."
      : isPlayerRolling
        ? "Your die is in motion."
        : isOpponentWaiting
          ? `Waiting for ${DEMO_OPPONENT_NAME} to roll.`
          : isOpponentRolling
            ? `${DEMO_OPPONENT_NAME} is rolling.`
            : isResolved && round
          ? round.outcome === "creator-wins"
            ? "Your fighter landed the hit."
            : round.outcome === "opponent-wins"
              ? "Aether landed the hit."
              : "Double knockout."
          : isDone
            ? youAreWinner
              ? "Victory. Pot secured."
              : drew
                ? "Draw. No one takes the pot."
                : "Aether took the pot."
            : "Battle live.";
  const combatDetail = !pb
    ? canBeginBattle
      ? "Begin when ready."
      : `${Math.ceil((msRemaining ?? 0) / 1000)} seconds until the first roll.`
    : isAwaitingRoll
      ? "The lead cards are highlighted. Roll first; Aether answers after your die lands."
      : isPlayerRolling
        ? "Your attack value locks in first."
        : isOpponentWaiting
          ? "Aether is choosing the counter-roll."
          : isOpponentRolling
            ? "When Aether's die lands, the higher attack destroys the losing card."
            : isResolved && round
          ? `${round.creatorAttack} vs ${round.opponentAttack}. ${round.outcome === "creator-wins" ? "You remove their lead card." : round.outcome === "opponent-wins" ? "Your lead card is removed." : "Both lead cards are removed."}`
          : isDone
            ? `Final count: you ${pb?.result.creatorFinalCount ?? 0}, Aether ${pb?.result.opponentFinalCount ?? 0}. The side with no cards loses.`
            : "";

  return (
    <div className="arena-live-shell">
      <div className="arena-live-head">
        <div>
          <small>Match</small>
          <strong>#{lm.id.toString().slice(-8)}</strong>
        </div>
        <div>
          <small>At stake</small>
          <strong className="arena-pot">2 cards</strong>
        </div>
        <div>
          <small>{pb ? "Round" : "Begins in"}</small>
          <strong>
            {pb
              ? `${Math.min(pb.currentRound + 1, pb.result.rounds.length)} / ${pb.result.rounds.length}`
              : canBeginBattle
                ? "Ready"
                : `${Math.ceil((msRemaining ?? 0) / 1000)}s`}
          </strong>
        </div>
      </div>

      <div className={`arena-combat-status ${phase ? `is-${phase}` : "is-pending"}`}>
        <span className="arena-combat-kicker">
          <Dices size={15} strokeWidth={2.5} />
          {roundLabel}
        </span>
        <strong>{combatTitle}</strong>
        <span>{combatDetail}</span>
      </div>

      <div className={`arena-battle${isResolved && round?.outcome !== "tie" ? " is-impact" : ""}`}>
        <SideStage
          side="opponent"
          name={DEMO_OPPONENT_NAME}
          cards={oQueue}
          fightingIndex={pb && (isBeforeResolve || isResolved) ? 0 : -1}
          totalCount={lm.opponentCards.length}
          remaining={pb ? (isDone ? pb.result.opponentFinalCount : oQueue.length) : lm.opponentCards.length}
          isDone={isDone}
          isOverallWinner={isDone && winnerSide === "opponent"}
          wonRound={Boolean(isResolved && round?.outcome === "opponent-wins")}
          roundWins={opponentCrowns}
          phase={phase}
          roundOutcome={round?.outcome}
          useDemoArt={isDemoMode}
        />

        {/* DICE STAGE — between the two armies. Visible whenever a round is in progress. */}
        {showDice && fightingCard.creator && fightingCard.opponent && round ? (
          <DiceStage
            opponentCard={fightingCard.opponent}
            creatorCard={fightingCard.creator}
            opponentRoll={round.opponentRoll}
            creatorRoll={round.creatorRoll}
            opponentBonus={round.opponentBonus}
            creatorBonus={round.creatorBonus}
            opponentAttack={round.opponentAttack}
            creatorAttack={round.creatorAttack}
            outcome={round.outcome}
            phase={phase!}
            onOpponentSettled={onOpponentDiceSettled}
            onCreatorSettled={onCreatorDiceSettled}
          />
        ) : (
          <div className="arena-battle-divider">
            <span className="arena-live-vs">VS</span>
          </div>
        )}

        <SideStage
          side="creator"
          name="You"
          cards={cQueue}
          fightingIndex={pb && (isBeforeResolve || isResolved) ? 0 : -1}
          totalCount={lm.creatorCards.length}
          remaining={pb ? (isDone ? pb.result.creatorFinalCount : cQueue.length) : lm.creatorCards.length}
          isDone={isDone}
          isOverallWinner={isDone && winnerSide === "creator"}
          wonRound={Boolean(isResolved && round?.outcome === "creator-wins")}
          roundWins={creatorCrowns}
          phase={phase}
          roundOutcome={round?.outcome}
          useDemoArt={isDemoMode}
        />
      </div>

      <div className="arena-live-actions">
        {!pb ? (
          <button
            type="button"
            className="arena-button primary arena-command-btn"
            disabled={!canBeginBattle}
            onClick={onBegin}
          >
            {canBeginBattle ? "Begin battle" : `Tension · ${Math.ceil((msRemaining ?? 0) / 1000)}s`}
            <Crown size={13} strokeWidth={2.4} />
          </button>
        ) : isAwaitingRoll ? (
          <button type="button" className="arena-button primary arena-roll-btn arena-command-btn" onClick={onRoll}>
            <Dices size={16} strokeWidth={2.4} />
            Roll
          </button>
        ) : isPlayerRolling ? (
          <button type="button" className="arena-button primary arena-command-btn is-rolling" disabled>
            <Dices size={16} strokeWidth={2.4} />
            Rolling…
          </button>
        ) : isOpponentWaiting || isOpponentRolling ? (
          <button type="button" className="arena-button primary arena-command-btn is-waiting" disabled>
            <Dices size={16} strokeWidth={2.4} />
            Waiting for Aether
          </button>
        ) : isResolved ? (
          <button type="button" className="arena-button primary arena-command-btn is-waiting" disabled>
            <Crown size={16} strokeWidth={2.4} />
            Next roll arming
          </button>
        ) : isDone ? (
          <>
            <button type="button" className="arena-button ghost" onClick={onExit}>
              Back to lobby
            </button>
            <button type="button" className="arena-button primary" onClick={onPlayAgain}>
              Play again
              <ArrowRight size={14} strokeWidth={2.4} />
            </button>
          </>
        ) : null}
      </div>

      {isDone ? (
        <div className={`arena-reveal ${youLost ? "is-opponent" : drew ? "is-draw" : "is-creator"}`} role="status" aria-live="polite">
          <div className="arena-reveal-burst" aria-hidden="true" />
          <div className="arena-reveal-rings" aria-hidden="true" />
          <div className="arena-reveal-sparks" aria-hidden="true">
            {Array.from({ length: 16 }, (_, i) => (
              <span key={i} />
            ))}
          </div>
          <div className="arena-reveal-panel">
            <div className="arena-reveal-copy">
              <span className="arena-reveal-kicker">
                <Trophy size={15} strokeWidth={2.6} />
                Match over
              </span>
              <h2><span>{victoryName}</span></h2>
              <h3>
                {youAreWinner
                  ? "Victory — you took their bet card"
                  : drew
                    ? "Stalemate — both keep their bet cards"
                    : `${DEMO_OPPONENT_NAME} won — your bet card is theirs`}
              </h3>
              <strong className="arena-reveal-line">{victoryLine}</strong>
              <div className="arena-reveal-stats" aria-label="Final match result">
                <span><small>You</small><strong>{pb!.result.creatorFinalCount}</strong></span>
                <span><small>{DEMO_OPPONENT_NAME}</small><strong>{pb!.result.opponentFinalCount}</strong></span>
                <span><small>Rounds</small><strong>{pb!.result.rounds.length}</strong></span>
              </div>
              <p>
                {youAreWinner
                  ? `Their staked card is now yours. Your 5 fighters return.`
                  : null}
                {youLost
                  ? `Your staked card transfers to ${DEMO_OPPONENT_NAME}. Your 5 fighters return.`
                  : null}
                {drew ? `Equal cards remaining — no transfer. Both sides keep their full hand.` : null}
              </p>
            </div>
            <div className="arena-reveal-art-stage" aria-hidden="true">
              <span className="arena-reveal-art-glint" />
              <img className="arena-reveal-winner-art" src={WON_CARD_URL} alt="" draggable={false} />
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}

// =============================================================================================
// DiceStage — the central reveal area. Two 3D dice (one per side) flank a small attack
// readout. The player rolls first, then Aether rolls, then the round resolves.
// =============================================================================================

function DiceStage({
  creatorCard,
  opponentCard,
  creatorRoll,
  opponentRoll,
  creatorBonus,
  opponentBonus,
  creatorAttack,
  opponentAttack,
  outcome,
  phase,
  onCreatorSettled,
  onOpponentSettled,
}: {
  creatorCard: DemoCard;
  opponentCard: DemoCard;
  creatorRoll: number;
  opponentRoll: number;
  creatorBonus: number;
  opponentBonus: number;
  creatorAttack: number;
  opponentAttack: number;
  outcome: "creator-wins" | "opponent-wins" | "tie";
  phase: PlaybackPhase;
  onCreatorSettled: () => void;
  onOpponentSettled: () => void;
}) {
  const creatorHasRolled = phase === "opponent-waiting" || phase === "opponent-rolling" || phase === "resolved" || phase === "done";
  const opponentHasRolled = phase === "resolved" || phase === "done";
  const showVerdict = phase === "resolved" || phase === "done";
  const viewportWidth = useViewportWidth();
  const diceSize = viewportWidth < 520 ? 58 : viewportWidth < 900 ? 70 : 88;
  return (
    <div className="arena-dice-stage">
      <div className="arena-dice-side arena-dice-side-creator">
        <Dice3D
          key={`creator-${diceSize}`}
          value={creatorRoll}
          rolling={phase === "player-rolling"}
          onSettled={onCreatorSettled}
          side="creator"
          size={diceSize}
        />
        {creatorHasRolled ? (
          <AttackReadout
            roll={creatorRoll}
            bonus={creatorBonus}
            attack={creatorAttack}
            rarity={creatorCard.rarity}
            isWinner={showVerdict && outcome === "creator-wins"}
            isLoser={showVerdict && outcome === "opponent-wins"}
            showVerdict={showVerdict}
          />
        ) : phase === "player-rolling" ? (
          <span className="arena-dice-card-tag is-waiting">You rolling</span>
        ) : (
          <span className="arena-dice-card-tag">
            {rarityName(creatorCard.rarity)} · +{ATTACK_BONUS[creatorCard.rarity] ?? 0}
          </span>
        )}
      </div>

      <div className="arena-dice-vs">
        <span className="arena-live-vs">VS</span>
        {/* Crown materializes at the VS spot when dice settle, then flies to the winner's
            side. Pure CSS keyframes — direction + landing slot are decided by data-attrs. */}
        {showVerdict && outcome !== "tie" ? (
          <span
            className={`arena-crown arena-crown-${outcome === "creator-wins" ? "to-creator" : "to-opponent"}`}
            aria-hidden="true"
          >
            <svg viewBox="0 0 24 18" width="28" height="22">
              <path
                d="M2 16 L2 7 L7 11 L12 3 L17 11 L22 7 L22 16 Z"
                fill="url(#crownGrad)"
                stroke="rgba(0,0,0,0.4)"
                strokeWidth="0.6"
              />
              <circle cx="2" cy="6" r="1.6" fill="#ffd95a" stroke="rgba(0,0,0,0.3)" strokeWidth="0.4" />
              <circle cx="22" cy="6" r="1.6" fill="#ffd95a" stroke="rgba(0,0,0,0.3)" strokeWidth="0.4" />
              <circle cx="12" cy="2" r="1.6" fill="#ffd95a" stroke="rgba(0,0,0,0.3)" strokeWidth="0.4" />
              <defs>
                <linearGradient id="crownGrad" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="#fff0a8" />
                  <stop offset="50%" stopColor="#ffd95a" />
                  <stop offset="100%" stopColor="#a8780f" />
                </linearGradient>
              </defs>
            </svg>
          </span>
        ) : null}
      </div>

      <div className="arena-dice-side arena-dice-side-opponent">
        <Dice3D
          key={`opponent-${diceSize}`}
          value={opponentRoll}
          rolling={phase === "opponent-rolling"}
          onSettled={onOpponentSettled}
          side="opponent"
          size={diceSize}
        />
        {opponentHasRolled ? (
          <AttackReadout
            roll={opponentRoll}
            bonus={opponentBonus}
            attack={opponentAttack}
            rarity={opponentCard.rarity}
            isWinner={showVerdict && outcome === "opponent-wins"}
            isLoser={showVerdict && outcome === "creator-wins"}
            showVerdict={showVerdict}
          />
        ) : phase === "opponent-waiting" ? (
          <span className="arena-dice-card-tag is-waiting">Waiting to roll</span>
        ) : phase === "opponent-rolling" ? (
          <span className="arena-dice-card-tag is-waiting">Aether rolling</span>
        ) : (
          <span className="arena-dice-card-tag">
            {rarityName(opponentCard.rarity)} · +{ATTACK_BONUS[opponentCard.rarity] ?? 0}
          </span>
        )}
      </div>
    </div>
  );
}

function AttackReadout({
  roll,
  bonus,
  attack,
  rarity,
  isWinner,
  isLoser,
  showVerdict = true,
}: {
  roll: number;
  bonus: number;
  attack: number;
  rarity: number;
  isWinner: boolean;
  isLoser: boolean;
  showVerdict?: boolean;
}) {
  const cls = `arena-attack-readout${isWinner ? " is-winner" : ""}${isLoser ? " is-loser" : ""}`;
  return (
    <div className={cls} role="status">
      <div className="arena-attack-math">
        <span className="arena-attack-num">{roll}</span>
        <span className="arena-attack-op">+</span>
        <span className="arena-attack-bonus">
          {bonus} <small>{rarityName(rarity).toLowerCase()}</small>
        </span>
        <span className="arena-attack-op">=</span>
        <span className="arena-attack-final">{attack}</span>
      </div>
      {showVerdict && isWinner ? <span className="arena-attack-verdict win">Hit!</span> : null}
      {showVerdict && isLoser ? <span className="arena-attack-verdict loss">Defeated</span> : null}
      {showVerdict && !isWinner && !isLoser ? <span className="arena-attack-verdict tie">Tied</span> : null}
    </div>
  );
}

function SideStage({
  side,
  name,
  cards,
  fightingIndex,
  totalCount,
  remaining,
  isDone,
  isOverallWinner,
  wonRound,
  roundWins,
  phase,
  roundOutcome,
  useDemoArt,
}: {
  side: "creator" | "opponent";
  name: string;
  cards: DemoCard[];
  fightingIndex: number;
  totalCount: number;
  remaining: number;
  isDone: boolean;
  isOverallWinner: boolean;
  wonRound: boolean;
  roundWins: number;
  phase?: PlaybackPhase;
  roundOutcome?: "creator-wins" | "opponent-wins" | "tie";
  useDemoArt: boolean;
}) {
  const active = cards.slice(0, ACTIVE_SLOTS);
  const deck = cards.slice(ACTIVE_SLOTS);
  const lostCount = Math.max(0, totalCount - remaining);
  return (
    <div className={`arena-side-stage arena-side-${side}${isOverallWinner ? " is-overall-winner" : ""}${wonRound ? " is-round-winner" : ""}`}>
      <div className="arena-side-head">
        <span className="arena-side-name">
          {name}
          {roundWins > 0 ? (
            <span className={`arena-crown-count${wonRound ? " is-hot" : ""}`} aria-label={`${roundWins} round wins`}>
              <Crown size={13} strokeWidth={2.6} />
              <strong>×{roundWins}</strong>
            </span>
          ) : null}
          {/* Crown badge that lands here after the dice settle (animates in from the VS area). */}
          {wonRound ? (
            <span className="arena-side-crown" aria-label="Round winner">
              <svg viewBox="0 0 24 18" width="14" height="11" aria-hidden="true">
                <path d="M2 16 L2 7 L7 11 L12 3 L17 11 L22 7 L22 16 Z" fill="#ffd95a" stroke="rgba(0,0,0,0.3)" strokeWidth="0.6" />
              </svg>
            </span>
          ) : null}
          {isOverallWinner ? <span className="arena-live-winner-pill">Winner</span> : null}
        </span>
        <span className="arena-side-meta">
          {deck.length > 0 ? (
            <span className="arena-side-deckcount" title={`${deck.length} cards in deck`}>
              <span className="arena-deck-icon" aria-hidden="true">
                <span /><span /><span />
              </span>
              {deck.length}
            </span>
          ) : null}
          <span className="arena-side-count">
            <Skull size={11} strokeWidth={2.4} />
            {remaining} / {totalCount}
          </span>
        </span>
      </div>
      <ActiveRow
        cards={active}
        side={side}
        fightingIndex={fightingIndex}
        isDone={isDone}
        lostCount={lostCount}
        phase={phase}
        roundOutcome={roundOutcome}
        useDemoArt={useDemoArt}
      />
    </div>
  );
}

function ActiveRow({
  cards,
  side,
  fightingIndex,
  isDone,
  lostCount,
  phase,
  roundOutcome,
  useDemoArt,
}: {
  cards: DemoCard[];
  side: "creator" | "opponent";
  fightingIndex: number;
  isDone: boolean;
  lostCount: number;
  phase?: PlaybackPhase;
  roundOutcome?: "creator-wins" | "opponent-wins" | "tie";
  useDemoArt: boolean;
}) {
  // Mark unused param so lint stays clean — kept for future use (winner highlight after settle).
  void isDone;
  const viewportWidth = useViewportWidth();
  const cardSize = viewportWidth < 440 ? 52 : viewportWidth < 720 ? 72 : viewportWidth < 1100 ? 116 : 142;
  const emptyHeight = Math.round(cardSize * 1.4);
  return (
    <div className={`arena-active-row arena-active-row-${side}`} aria-label={`${side} active row`}>
      {Array.from({ length: ACTIVE_SLOTS }, (_, i) => {
        const card = cards[i];
        if (!card) {
          const deadSlotIndex = i - cards.length;
          if (deadSlotIndex >= 0 && deadSlotIndex < lostCount) {
            return <DeadCardSlot key={`dead-${side}-${i}`} size={cardSize} />;
          }
          return (
            <div
              key={`empty-${i}`}
              className="arena-card3d-empty-slot"
              style={{ width: cardSize, height: emptyHeight }}
              aria-hidden="true"
            />
          );
        }
        const isFighter = i === fightingIndex;
        const isRollingDuel =
          isFighter && (phase === "player-rolling" || phase === "opponent-waiting" || phase === "opponent-rolling");
        const isImpact = isFighter && phase === "resolved";
        const isWinner =
          isImpact &&
          ((side === "creator" && roundOutcome === "creator-wins") ||
            (side === "opponent" && roundOutcome === "opponent-wins"));
        const isLoser =
          isImpact &&
          ((side === "creator" && roundOutcome === "opponent-wins") ||
            (side === "opponent" && roundOutcome === "creator-wins"));
        const isTie = isImpact && roundOutcome === "tie";
        const url = useDemoArt ? demoAssetUrl(card.rarity, card.id) : assetUrl(card.rarity, card.assetId);
        return (
          <div
            key={card.id.toString()}
            className={`arena-battle-slot${isFighter ? " is-fighter" : ""}${isRollingDuel ? " is-dueling" : ""}${isWinner ? " is-impact-winner" : ""}${isLoser ? " is-impact-loser" : ""}${isTie ? " is-impact-tie" : ""}`}
            style={{ ["--deal-delay" as never]: `${i * 70}ms` }}
          >
            <Card3D
              key={`${card.id.toString()}-${cardSize}`}
              artUrl={url}
              rarity={card.rarity}
              bonus={attackBonusForRarity(card.rarity)}
              cardId={card.id}
              selected={isFighter}
              size={cardSize}
            />
            {isWinner || isLoser ? (
              <span className="arena-impact-sparks" aria-hidden="true">
                {Array.from({ length: 10 }, (_, sparkIndex) => (
                  <i key={sparkIndex} />
                ))}
              </span>
            ) : null}
          </div>
        );
      })}
    </div>
  );
}

function DeadCardSlot({ size }: { size: number }) {
  const height = Math.round(size * 1.4);
  return (
    <div
      className="arena-dead-card-slot"
      style={{ width: size, height }}
      aria-label="Defeated card"
      role="img"
    >
      <img src={DEAD_CARD_URL} alt="" draggable={false} />
      <span>Defeated</span>
    </div>
  );
}

function DeckRow({ cards, side }: { cards: DemoCard[]; side: "creator" | "opponent" }) {
  // Deck always renders 5 face-down slots, even if fewer cards remain (empty slots are just invisible).
  return (
    <div className={`arena-deck-stack arena-deck-stack-${side}`} aria-label={`${side} deck`}>
      {Array.from({ length: DECK_SLOTS }, (_, i) => {
        const card = cards[i];
        if (!card) {
          return <div key={`d-empty-${i}`} className="arena-deck-stack-slot is-empty" aria-hidden="true" />;
        }
        return (
          <div
            key={card.id.toString()}
            className="arena-deck-stack-slot"
            style={{ ["--deal-delay" as never]: `${i * 60}ms` }}
            aria-hidden="true"
          >
            <div className="arena-card size-md is-back arena-deck-stack-card">
              <div className="arena-card-inner">
                <div className="arena-card-face arena-card-back">
                  <div className="arena-card-back-pattern" />
                  <div className="arena-card-back-mark">U</div>
                </div>
              </div>
            </div>
          </div>
        );
      })}
    </div>
  );
}

export default Arena;
