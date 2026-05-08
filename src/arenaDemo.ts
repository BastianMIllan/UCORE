// Client-side demo for the Arena page. Generates mock cards, runs an AI opponent, and
// computes hand scores using the EXACT same multiplier rules the on-chain UnicoreArena
// applies (mirror of UnicoreArena._multiplierX100). Lets users feel the gameplay loop
// before any contract is deployed. No wallet, no gas, no chain reads.
//
// IMPORTANT: this module is purely a UX preview. Once CONTRACTS.arena is non-zero, the
// real on-chain code path is used and this file is bypassed.

export type DemoCard = {
  id: bigint;
  rarity: number; // 1=Common, 2=Uncommon, 3=Rare, 4=Mythic
  weight: number;
  assetId: number;
  seed: bigint;
};

export type DemoScore = {
  base: number;
  multX100: number;
  final: number;
  rolls: number[]; // per-card 1..8
  tags: string[];
};

const RARITY_WEIGHTS: Record<number, number> = { 1: 100, 2: 200, 3: 300, 4: 500 };
const RARITY_OFFSETS: Record<number, number> = { 1: 0, 2: 6500, 3: 8500, 4: 9500 };
// Per-rarity max index. The on-chain contract uses 6500/2000/1000/500 buckets, but only
// the first ~30 indices per bucket reliably exist on the Pinata gateway right now.
// Capping the demo to those low indices so most cards show real art instead of the
// fallback gradient. (Real on-chain holders see their actual cores via Market.tsx, which
// uses the full ranges — this cap is demo-only.)
const RARITY_RANGES: Record<number, number> = { 1: 30, 2: 24, 3: 20, 4: 12 };

// Mainnet odds (Rarity.sol cutoffs) — Common 65%, Uncommon 20%, Rare 10%, Mythic 5%.
function rollRarity(rng: () => number): number {
  const r = Math.floor(rng() * 10000);
  if (r < 6500) return 1;
  if (r < 8500) return 2;
  if (r < 9500) return 3;
  return 4;
}

// Mulberry32 — small deterministic PRNG so a given seed always produces the same hand.
// Useful for the demo so the same "match" replays consistently if needed.
export function makeRng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function generateDemoHand(count: number, seedSalt: number): DemoCard[] {
  const rng = makeRng(seedSalt);
  const cards: DemoCard[] = [];
  for (let i = 0; i < count; i++) {
    const rarity = rollRarity(rng);
    const range = RARITY_RANGES[rarity];
    const offset = RARITY_OFFSETS[rarity];
    const localIdx = Math.max(1, Math.floor(rng() * range));
    cards.push({
      id: BigInt(seedSalt) * 1000n + BigInt(i),
      rarity,
      weight: RARITY_WEIGHTS[rarity],
      assetId: offset + localIdx,
      seed: BigInt(Math.floor(rng() * 1e15)),
    });
  }
  return cards;
}

// Mirror of UnicoreArena._multiplierX100 — keep these in sync if you ever change the
// on-chain rules. Returns the multiplier (×100) plus the human-readable tags that fired.
export function computeMultiplier(rarities: number[]): { multX100: number; tags: string[] } {
  const counts = { 1: 0, 2: 0, 3: 0, 4: 0 } as Record<number, number>;
  rarities.forEach((r) => {
    if (counts[r] !== undefined) counts[r] += 1;
  });
  const n = rarities.length;
  let mult = 100;
  const tags: string[] = [];

  const threeOfKind = counts[1] >= 3 || counts[2] >= 3 || counts[3] >= 3 || counts[4] >= 3;
  const pair = counts[1] === 2 || counts[2] === 2 || counts[3] === 2 || counts[4] === 2;
  if (n >= 3 && threeOfKind) {
    mult = (mult * 200) / 100;
    tags.push("Three of a kind ×2.00");
  } else if (n >= 2 && pair) {
    mult = (mult * 120) / 100;
    tags.push("Pair ×1.20");
  }

  const distinct =
    (counts[1] > 0 ? 1 : 0) + (counts[2] > 0 ? 1 : 0) + (counts[3] > 0 ? 1 : 0) + (counts[4] > 0 ? 1 : 0);
  if (n >= 4 && distinct === 4) {
    mult = (mult * 150) / 100;
    tags.push("Full rainbow ×1.50");
  } else if (n >= 3 && distinct === n) {
    mult = (mult * 130) / 100;
    tags.push("Rainbow ×1.30");
  }

  if (counts[4] >= 1) {
    mult = (mult * 125) / 100;
    tags.push("Mythic kicker ×1.25");
  }

  if (mult > 400) mult = 400;
  return { multX100: mult, tags };
}

// Mirror of UnicoreArena._scoreHand — per-card roll is 1..8 derived from a seed.
export function scoreHand(cards: DemoCard[], matchSeed: number, isOpponent: boolean): DemoScore {
  const rng = makeRng(matchSeed ^ (isOpponent ? 0xdeadbeef : 0x1337));
  let base = 0;
  const rolls: number[] = [];
  for (const c of cards) {
    const roll = (Math.floor(rng() * 8) + 1);
    rolls.push(roll);
    base += c.weight * roll;
  }
  const { multX100, tags } = computeMultiplier(cards.map((c) => c.rarity));
  return {
    base,
    multX100,
    final: Math.floor((base * multX100) / 100),
    rolls,
    tags,
  };
}

// AI opponent picks a hand of the requested size from a generated pool, biased toward
// "interesting" hands (~30% chance of trying for a pair / rainbow). Pure flavor — keeps
// matches feeling competitive instead of random Common-only filler.
export function generateAiHand(handSize: number, seedSalt: number): DemoCard[] {
  const pool = generateDemoHand(Math.max(handSize * 3, 8), seedSalt);
  // Prefer higher-weight cards 70% of the time
  const rng = makeRng(seedSalt + 7);
  const weighted = pool
    .map((c) => ({ c, score: c.weight + (rng() < 0.7 ? c.weight * 0.5 : 0) }))
    .sort((a, b) => b.score - a.score);
  return weighted.slice(0, handSize).map((x) => x.c);
}

export function shortDemoAddr(salt: number): string {
  const hex = (salt * 0x9e3779b1).toString(16).padStart(8, "0");
  return `0x${hex.slice(0, 4)}…${hex.slice(-4)}`;
}

// =============================================================================================
// Battle mode — 5 vs 5 dice combat. Each round: the leftmost living card from each side
// rolls a d6, then rarity adds its attack bonus. Higher attack wins; the loser is
// destroyed. Tie = both cards lost (avoids stalemate). Match ends when one side has 0
// cards total.
// =============================================================================================

// 5-card hand (no deck). Each side fights with their 5 cards in selection order; when
// a card dies it stays dead, no replacement. First side to lose all 5 loses the match.
export const HAND_SIZE = 5;
export const ACTIVE_SLOTS = 5;
export const DECK_SLOTS = 0;

/// All cards roll a d6. Rarity adds an attack bonus on top of the roll. This gives every
/// card the same visual (one rolling cube) while preserving rarity matters: a Mythic at
/// minimum (1+3=4) ties a Common at 4, a Common at 6 (max) loses to a Mythic at 4+. There
/// are no auto-wins by rarity — every round can swing either way.
export const DIE_SIZE = 6;

/// Attack bonus by rarity tier — added to the d6 roll.
export const ATTACK_BONUS: Record<number, number> = {
  1: 0, // Common
  2: 1, // Uncommon
  3: 2, // Rare
  4: 3, // Mythic
};

export function attackBonusForRarity(rarity: number): number {
  return ATTACK_BONUS[rarity] ?? 0;
}

/// Legacy: kept so the on-chain placeholder code paths still compile. Always returns d6
/// for the new game model — the rarity differentiation lives in attackBonusForRarity now.
export function dieSizeForRarity(_rarity: number): number {
  return DIE_SIZE;
}

export type RoundOutcome = "creator-wins" | "opponent-wins" | "tie";

export type BattleRound = {
  index: number;
  creatorCard: DemoCard;
  opponentCard: DemoCard;
  /// d6 roll only (1..6). The displayed result on the 3D die.
  creatorRoll: number;
  opponentRoll: number;
  /// Bonus added to the roll based on the fighting card's rarity.
  creatorBonus: number;
  opponentBonus: number;
  /// Final attack power (roll + bonus). Compared head-to-head to decide the round.
  creatorAttack: number;
  opponentAttack: number;
  outcome: RoundOutcome;
  // Card counts AFTER this round resolves (active + deck combined).
  creatorRemaining: number;
  opponentRemaining: number;
};

export type BattleResult = {
  rounds: BattleRound[];
  winner: "creator" | "opponent" | "draw";
  creatorFinalCount: number;
  opponentFinalCount: number;
};

/// Simulates a full battle deterministically from a seed. The frontend animates the rounds
/// one at a time but the entire outcome is computed up front — that mirrors how the on-chain
/// version will work (single tx that derives all rolls from the match seed).
export function simulateBattle(creator: DemoCard[], opponent: DemoCard[], seedSalt: number): BattleResult {
  const rng = makeRng(seedSalt);
  const cQueue = [...creator];
  const oQueue = [...opponent];
  const rounds: BattleRound[] = [];
  // Worst case: every round is a tie (both lose 1) → max rounds = min(c,o). Without ties it's
  // c + o - 1. 50 is a safe ceiling for future larger hands; 5v5 exits well before then.
  const MAX_ROUNDS = 50;
  let i = 0;

  while (cQueue.length > 0 && oQueue.length > 0 && i < MAX_ROUNDS) {
    const cCard = cQueue[0];
    const oCard = oQueue[0];
    const cBonus = attackBonusForRarity(cCard.rarity);
    const oBonus = attackBonusForRarity(oCard.rarity);
    const cRoll = Math.floor(rng() * DIE_SIZE) + 1;
    const oRoll = Math.floor(rng() * DIE_SIZE) + 1;
    const cAttack = cRoll + cBonus;
    const oAttack = oRoll + oBonus;

    let outcome: RoundOutcome;
    if (cAttack > oAttack) {
      outcome = "creator-wins";
      oQueue.shift();
    } else if (oAttack > cAttack) {
      outcome = "opponent-wins";
      cQueue.shift();
    } else {
      outcome = "tie";
      cQueue.shift();
      oQueue.shift();
    }

    rounds.push({
      index: i,
      creatorCard: cCard,
      opponentCard: oCard,
      creatorRoll: cRoll,
      opponentRoll: oRoll,
      creatorBonus: cBonus,
      opponentBonus: oBonus,
      creatorAttack: cAttack,
      opponentAttack: oAttack,
      outcome,
      creatorRemaining: cQueue.length,
      opponentRemaining: oQueue.length,
    });
    i++;
  }

  const winner =
    cQueue.length > oQueue.length ? "creator" : oQueue.length > cQueue.length ? "opponent" : "draw";
  return {
    rounds,
    winner,
    creatorFinalCount: cQueue.length,
    opponentFinalCount: oQueue.length,
  };
}
