// Target chain — Ethereum mainnet.
export const MAINNET_CHAIN_ID = 1n;
export const MAINNET_CHAIN_HEX = "0x1";

// ----------------------------------------------------------------------
// Contract addresses. Placeholder zero addresses until the mainnet deploy
// completes. After running:
//   forge script script/DeployUnicoreSystem.s.sol:DeployUnicoreSystem \
//     --rpc-url $RPC_URL --broadcast -vv
// drop the three logged addresses (UnicoreToken, UnicoreHook,
// UnicoreMarketplace) into `token` / `hook` / `marketplace` below and the
// dashboard / market will flip from preview mode to live data.
//
// `controller`, `distributor`, `slotRegistry`, `weth`, `universalRouter` are
// kept as zero-address aliases so any code still importing them from older
// builds compiles. They map onto the unified token where applicable.
// ----------------------------------------------------------------------
export const CONTRACTS = {
  // Mainnet deployment, broadcast 2026-05-02. Owner / fee wallet / lpWallet are all
  // 0x7Efe2F945f25AF47a00675e3e387DB335bCbB3a7. Pool not yet initialized at the time of write.
  token: "0xd4e43C86334940A246Daae8908c9b3cfb97c6817",
  hook: "0x80a26a3650d03b6332f0d88450D5c396a2C880Cc",
  marketplace: "0xfaaffC9D8316fEB2F55709fEA564161506dc1ee2",
  // ERC-721 wrapper for OpenSea / Seaport listing. Standalone, immutable, no admin.
  // Deployed 2026-05-03 from 0x7Efe...B3a7 (royalty receiver + metadataController).
  wrappedUnicore: "0xa84B5d0435F75Cd99d7128cf6fcA473b591d40Df",

  // Card-game arena. Two-player escrow + ante matches with rarity-based scoring and
  // multiplier mechanics. Standalone, immutable. Zero address until first deploy; the
  // /arena page will show a "Coming soon to mainnet" preview state when arena == 0x0.
  arena: "0x0000000000000000000000000000000000000000",

  // DEPRECATED. v2 architecture folded these into the token. Keep as zero so
  // legacy reads short-circuit instead of hitting a wrong-shape contract.
  controller: "0x0000000000000000000000000000000000000000",
  distributor: "0x0000000000000000000000000000000000000000",
  slotRegistry: "0x0000000000000000000000000000000000000000",
  weth: "0x0000000000000000000000000000000000000000",
  universalRouter: "0x0000000000000000000000000000000000000000",
};

// Block to start scanning Transfer events on the wrapper. Set just before the actual
// deploy block (0x17dc059 = 25,018,201) so log queries don't scan all of mainnet history.
export const WRAPPED_UNICORE_DEPLOY_BLOCK = 25_018_000;

// ----------------------------------------------------------------------
// UnicoreToken: ERC-20 + on-chain object registry + reward distributor in
// one contract. All previously-separate controller/distributor/registry
// reads happen here.
// ----------------------------------------------------------------------
export const TOKEN_ABI = [
  // ERC-20 surface
  "function name() view returns (string)",
  "function symbol() view returns (string)",
  "function decimals() view returns (uint8)",
  "function totalSupply() view returns (uint256)",
  "function balanceOf(address) view returns (uint256)",
  "function approve(address,uint256) returns (bool)",
  "function allowance(address,address) view returns (uint256)",
  "function transfer(address,uint256) returns (bool)",
  "function transferFrom(address,address,uint256) returns (bool)",

  // Constants / wiring
  "function INITIAL_SUPPLY() view returns (uint256)",
  "function UNIT_PER_UNICORE() view returns (uint256)",
  "function MAX_SUPPLY() view returns (uint256)",
  "function poolManager() view returns (address)",
  "function lpWallet() view returns (address)",
  "function hook() view returns (address)",
  "function owner() view returns (address)",
  "function pendingOwner() view returns (address)",

  // Object registry views
  "function activeSlotCount(address) view returns (uint256)",
  "function activeWeight(address) view returns (uint256)",
  "function totalWeight() view returns (uint256)",
  "function totalMinted() view returns (uint256)",
  "function activeObjectCount() view returns (uint256)",
  "function UnicoresTotalCount() view returns (uint256)",
  "function OwnerUnicoresCount(address) view returns (uint256)",
  "function OwnerUnicore(address,uint256) view returns (uint256 id, uint256 seed)",
  "function OwnerUnicoresPage(address,uint256,uint256) view returns (tuple(uint256 id, uint256 seed, uint256 assetId, uint8 rarity, uint16 weight)[])",
  "function OwnerOwns(address,uint256) view returns (bool)",
  "function OwnerUnicoreIndex(address,uint256) view returns (uint256)",
  "function ownerOf(uint256) view returns (address)",
  "function tokenURI(uint256) view returns (string)",
  "function slotOf(address,uint256) view returns (tuple(uint8 rarity,uint16 weight,uint32 generation,uint64 mintedAtBlock,uint256 tokenId,uint256 seed,uint256 assetId,bool active))",
  "function tokenRecord(uint256) view returns (address user,uint256 slotIndex,uint8 rarity,uint16 weight,uint32 generation,uint64 mintedAtBlock,uint256 seed,uint256 assetId,bool active)",

  // Rewards (native ETH)
  "function pendingRewards(address) view returns (uint256)",
  "function totalDepositedRewards() view returns (uint256)",
  "function totalWithdrawnRewards() view returns (uint256)",
  "function rewardCredit(address) view returns (uint256)",
  "function rewardDebt(address) view returns (uint256)",
  "function withdrawRewards() returns (uint256)",
  "function withdrawRewardsTo(address) returns (uint256)",

  // Object-aware transfers + approvals
  "function transferUnicore(address,uint256) returns (bool)",
  "function transferUnicoresList(address,uint256[]) returns (bool)",
  "function transferUnicoreFrom(address,address,uint256) returns (bool)",
  "function approveUnicore(address,uint256)",
  "function setUnicoreOperator(address,bool)",
  "function unicoreApprovals(uint256) view returns (address)",
  "function unicoreOperators(address,address) view returns (bool)",

  // Events the UI watches
  "event Transfer(address indexed from, address indexed to, uint256 amount)",
  "event SlotMinted(address indexed user, uint256 indexed slotIndex, uint256 indexed tokenId, uint32 generation, uint8 rarity, uint16 weight)",
  "event SlotClosed(address indexed user, uint256 indexed slotIndex, uint32 generation)",
  "event SlotMoved(address indexed from, address indexed to, uint256 indexed tokenId)",
  "event RewardsDeposited(uint256 amount, uint256 distributed, uint256 carried)",
  "event RewardWithdrawn(address indexed user, address indexed to, uint256 amount)",
  "event RewardCredited(address indexed user, uint256 amount)",
  "event UnicoreApproval(address indexed owner_, address indexed approved, uint256 indexed tokenId)",
  "event UnicoreOperatorSet(address indexed owner_, address indexed operator, bool approved)",
];

// ----------------------------------------------------------------------
// UnicoreHook: v4 hook. Flat 3% tax. normalize() pushes accumulated tax
// from ERC-6909 claims and physical ETH balance into the token's reward
// distributor. Anyone can call normalize() — no privileged keeper.
// ----------------------------------------------------------------------
export const HOOK_ABI = [
  "function token() view returns (address)",
  "function poolManager() view returns (address)",
  "function owner() view returns (address)",
  "function pendingOwner() view returns (address)",
  "function TAX_BIPS() view returns (uint24)",
  "function currentTaxBips() view returns (uint24)",
  "function swapEntropy() view returns (bytes32)",
  "function randomSeed(bytes32) view returns (bytes32)",
  "function normalize() returns (uint256)",

  "event RewardsPushedToToken(uint256 amount)",
  "event SwapEntropyAdvanced(bytes32 newEntropy)",
];

// ----------------------------------------------------------------------
// UnicoreMarketplace: peer-to-peer fixed-price listings, 3% protocol fee,
// slippage-protected buy(tokenId, maxPrice), on-chain pagination.
// ----------------------------------------------------------------------
export const MARKETPLACE_ABI = [
  "function token() view returns (address)",
  "function feeAddress() view returns (address)",
  "function feeBips() view returns (uint96)",
  "function FEE_DENOMINATOR() view returns (uint96)",
  "function MAX_FEE_BIPS() view returns (uint96)",
  "function listings(uint256) view returns (address seller, uint96 priceWei)",
  "function listingOf(uint256) view returns (address seller, uint96 priceWei)",
  "function isListed(uint256) view returns (bool)",
  "function activeListingsCount() view returns (uint256)",
  "function activeListingAt(uint256) view returns (uint256)",
  "function getActiveListings(uint256,uint256) view returns (uint256[] tokenIds, address[] sellers, uint96[] prices)",
  "function list(uint256,uint96)",
  "function updatePrice(uint256,uint96)",
  "function cancel(uint256)",
  "function buy(uint256,uint96) payable",

  "event Listed(uint256 indexed tokenId, address indexed seller, uint96 priceWei)",
  "event PriceUpdated(uint256 indexed tokenId, address indexed seller, uint96 priceWei)",
  "event Cancelled(uint256 indexed tokenId, address indexed seller)",
  "event Sold(uint256 indexed tokenId, address indexed seller, address indexed buyer, uint96 priceWei, uint96 feeWei)",
];

// ----------------------------------------------------------------------
// WrappedUnicore: ERC-721 wrapper for OpenSea/Seaport. Each wrapped token
// holds 1 Ucore + the underlying slot 1:1 with the same tokenId. Per-token
// reward snapshots forward yield to whoever currently holds the wrapped NFT
// (settled on every transfer, including OpenSea sales).
// ----------------------------------------------------------------------
export const WRAPPED_UNICORE_ABI = [
  // ERC-721 surface
  "function name() view returns (string)",
  "function symbol() view returns (string)",
  "function balanceOf(address) view returns (uint256)",
  "function ownerOf(uint256) view returns (address)",
  "function tokenURI(uint256) view returns (string)",
  "function totalSupply() view returns (uint256)",
  "function approve(address,uint256)",
  "function getApproved(uint256) view returns (address)",
  "function setApprovalForAll(address,bool)",
  "function isApprovedForAll(address,address) view returns (bool)",
  "function transferFrom(address,address,uint256)",
  "function safeTransferFrom(address,address,uint256)",

  // Wrapper-specific
  "function unicore() view returns (address)",
  "function royaltyReceiver() view returns (address)",
  "function royaltyBps() view returns (uint96)",
  "function metadataController() view returns (address)",
  "function contractURI() view returns (string)",
  "function lastAccSnapshot(uint256) view returns (uint256)",
  "function weightOf(uint256) view returns (uint16)",
  "function unclaimedEth(address) view returns (uint256)",
  "function pendingForToken(uint256) view returns (uint256)",
  "function pendingForUser(address,uint256[]) view returns (uint256)",
  "function wrap(uint256)",
  "function wrapBatch(uint256[])",
  "function unwrap(uint256)",
  "function unwrapBatch(uint256[])",
  "function claim(uint256[])",
  "function claimAccrued()",
  "function setContractURI(string)",
  "function royaltyInfo(uint256,uint256) view returns (address,uint256)",
  "function supportsInterface(bytes4) view returns (bool)",

  // Events
  "event Transfer(address indexed from, address indexed to, uint256 indexed tokenId)",
  "event Approval(address indexed owner, address indexed approved, uint256 indexed tokenId)",
  "event ApprovalForAll(address indexed owner, address indexed operator, bool approved)",
  "event Wrapped(address indexed user, uint256 indexed tokenId, uint16 weight)",
  "event Unwrapped(address indexed user, uint256 indexed tokenId)",
  "event RewardSettled(address indexed user, uint256 indexed tokenId, uint256 amount)",
  "event RewardClaimed(address indexed user, uint256 amount)",
  "event ContractURIUpdated()",
];

// ----------------------------------------------------------------------
// UnicoreArena: two-player card-match escrow contract. Each side antes
// ETH and escrows 1..5 cards. After a future-blockhash seed reveal, hands
// are scored by (rarity weight × per-card roll) × hand multiplier and
// the entire pot pays out to the winner. No admin keys, no fees in v1.
// ----------------------------------------------------------------------
export const ARENA_ABI = [
  // Constants
  "function MIN_CARDS() view returns (uint8)",
  "function MAX_CARDS() view returns (uint8)",
  "function SEED_BLOCK_OFFSET() view returns (uint64)",
  "function RESOLVE_TIMEOUT_BLOCKS() view returns (uint64)",

  // Wiring
  "function token() view returns (address)",
  "function seedSource() view returns (address)",
  "function nextMatchId() view returns (uint256)",
  "function totalMatchesPlayed() view returns (uint256)",
  "function totalAnteVolume() view returns (uint256)",

  // Match state
  "function matches(uint256) view returns (uint8 state, uint8 cardsPerSide, uint64 createdAt, uint64 joinedAt, uint64 joinDeadline, uint96 anteWei, address creator, address opponent)",
  "function getMatchCards(uint256) view returns (uint256[] creatorHand, uint256[] opponentHand)",
  "function getOpenMatches(uint256,uint256) view returns (uint256[] ids)",
  "function isResolveReady(uint256) view returns (bool)",
  "function isTimeoutReady(uint256) view returns (bool)",
  "function previewHandMultiplier(uint256[]) view returns (uint16)",

  // Career stats
  "function wins(address) view returns (uint256)",
  "function losses(address) view returns (uint256)",
  "function draws(address) view returns (uint256)",
  "function ethWonTotal(address) view returns (uint256)",
  "function cardWins(uint256) view returns (uint32)",
  "function cardPlays(uint256) view returns (uint32)",

  // Actions
  "function createMatch(uint96,uint8,uint64,uint256[]) payable returns (uint256)",
  "function joinMatch(uint256,uint256[]) payable",
  "function resolve(uint256)",
  "function cancelMatch(uint256)",
  "function claimTimeout(uint256)",

  // Events
  "event MatchCreated(uint256 indexed matchId, address indexed creator, uint96 anteWei, uint8 cardsPerSide, uint64 joinDeadline, uint256[] cardIds)",
  "event MatchJoined(uint256 indexed matchId, address indexed opponent, uint64 joinedAtBlock, uint64 resolveBlock, uint256[] cardIds)",
  "event MatchResolved(uint256 indexed matchId, address indexed winner, address indexed loser, uint96 payoutWei, uint128 winnerScore, uint128 loserScore, uint16 winnerMultX100, uint16 loserMultX100, bytes32 seed)",
  "event MatchDrawn(uint256 indexed matchId, uint128 score, uint16 creatorMultX100, uint16 opponentMultX100, bytes32 seed)",
  "event MatchCancelled(uint256 indexed matchId, address indexed canceller)",
  "event MatchTimedOut(uint256 indexed matchId, address indexed caller)",
];

// ----------------------------------------------------------------------
// Bare ERC-20 ABI (used for any external tokens; the token itself is fully
// covered by TOKEN_ABI above).
// ----------------------------------------------------------------------
export const ERC20_ABI = [
  "function name() view returns (string)",
  "function symbol() view returns (string)",
  "function decimals() view returns (uint8)",
  "function balanceOf(address) view returns (uint256)",
];

// ----------------------------------------------------------------------
// Deprecated v1 ABI exports. Older imports keep resolving; calls against
// CONTRACTS.controller / .distributor / .slotRegistry will hit zero address
// and the wrappers in Dashboard.tsx now route them through the token.
// ----------------------------------------------------------------------
export const CONTROLLER_ABI: string[] = TOKEN_ABI;
export const DISTRIBUTOR_ABI: string[] = TOKEN_ABI;
export const SLOT_REGISTRY_ABI: string[] = TOKEN_ABI;
