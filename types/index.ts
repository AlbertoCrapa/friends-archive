// ============================================
// THE FRIENDS ARCHIVE — Type Definitions
// ============================================

// ── Media ──────────────────────────────────────────────────────────────────

/**
 * The four supported media categories.
 * IMPORTANT: 'movie' is canonical for cinema. Never use 'film' or 'films'.
 */
export type MediaType = 'movie' | 'tv_series' | 'book' | 'video_game';

/**
 * A member's personal progress on a media item. Stored per (item, user) in the
 * item_statuses table — NEVER on the shared media_items row. A missing row
 * means 'plan_to_consume'. The four values map to one uniform UI vocabulary
 * via getStatusLabel(): Planned / In progress / Completed / Not interested,
 * for every type.
 *
 * 'not_interested' is a personal OPT-OUT, not a progress step: the item reads
 * greyed out and semi-transparent for that member alone, and they are skipped
 * when deciding whether the whole group finished an item.
 */
export type ItemStatus = 'plan_to_consume' | 'consuming' | 'completed' | 'not_interested';

/**
 * Type-specific metadata stored in the media_items.metadata JSONB column.
 *
 * PEOPLE (director / creator / author / developer) can be several: the names
 * live in one comma-separated string ("Joel Coen, Ethan Coen") and the matching
 * `*_urls` array holds one external page per name, in the same order ('' when
 * that person has none). The singular `*_url` is the legacy shape, still read as
 * the first name's page. Always go through getPeople()/peopleFields() in
 * lib/utils rather than touching these keys directly.
 */
export interface MovieMetadata {
  /** Director(s) — comma-separated when there are several. */
  director?: string;
  /** Legacy single link, read as the first director's page. */
  director_url?: string;
  /** External page per director (e.g. TMDB person), aligned with `director`. */
  director_urls?: string[];
  release_year?: number;
  duration_minutes?: number;
}

export interface TvSeriesMetadata {
  /** Creator(s) — comma-separated when there are several. */
  creator?: string;
  /** Legacy single link, read as the first creator's page. */
  creator_url?: string;
  /** External page per creator (e.g. TMDB person), aligned with `creator`. */
  creator_urls?: string[];
  release_year?: number;
  seasons?: number;
  platform?: string;
}

export interface BookMetadata {
  /** Author(s) — comma-separated when there are several. */
  author?: string;
  /** Legacy single link, read as the first author's page. */
  author_url?: string;
  /** External page per author (e.g. Open Library author), aligned with `author`. */
  author_urls?: string[];
  publication_year?: number;
  publisher?: string;
}

export interface VideoGameMetadata {
  /** Developer(s) — comma-separated when there are several. */
  developer?: string;
  /** Legacy single link, read as the first developer's page. */
  developer_url?: string;
  /** External page per developer (e.g. RAWG developer), aligned with `developer`. */
  developer_urls?: string[];
  publisher?: string;
  release_year?: number;
  platforms?: string[];
}

export type MediaMetadata =
  | MovieMetadata
  | TvSeriesMetadata
  | BookMetadata
  | VideoGameMetadata;

// ── External Identification Layer ────────────────────────────────────────────

/**
 * Trusted external providers whose stable ids we normalize into media_items.
 * One provider per media category — see lib/providers/.
 */
export type ExternalSource = 'tmdb' | 'openlibrary' | 'rawg';

/**
 * A single normalized search result from any external provider.
 * Every provider adapter maps its heterogeneous payload into THIS shape, so the
 * UI, the stored columns, and any future analytics speak one language regardless
 * of origin.
 */
export interface ExternalWork {
  /** Namespaced, provider-stable id, e.g. "tmdb:movie:693134". Identical across groups. */
  external_id: string;
  external_source: ExternalSource;
  /** External detail page to visit (cached so the UI never needs a live call). */
  external_url: string;
  type: MediaType;
  title: string;
  year?: number;
  /** Genre hint (maps to the media_items.genre column, not metadata). */
  genre?: string;
  /** Director / author / developer — shown to disambiguate suggestions. */
  subtitle?: string;
  /**
   * Artwork we STORE on the item (poster / cover / key art), at a size meant
   * for list thumbnails. Always a provider-hosted https URL — we never copy the
   * bytes into our own storage, see DATA_MODEL § 6.10.
   */
  image_url?: string;
  /** Tiny variant of the same artwork, only for the suggestion row. Falls back to image_url. */
  thumb_url?: string;
  /** Pre-mapped into our existing per-type JSONB shape, ready to store. */
  metadata: MediaMetadata;
}

// ── The story (on-demand external enrichment) ────────────────────────────────

/**
 * Bump when the shape below changes in a way that makes an older cached payload
 * wrong. The number is part of every cache key, so old entries are ignored
 * rather than migrated.
 */
export const ITEM_STORY_VERSION = 3;

/**
 * ONE PLACE you can actually get the thing, right now, in one country.
 *
 * This is the only part of a story that goes stale on its own: a synopsis is
 * written once, but a film leaves Netflix on a Tuesday. Everything that reads
 * it — the caches in front of it especially — has to treat it as perishable.
 */
export interface WhereEntry {
  /** The name people know it by: "Netflix", "Steam", "PlayStation Store". */
  name: string;
  /** How you get it there: included in a subscription, rented, or bought. */
  kind: 'stream' | 'rent' | 'buy';
  /** Where the link takes you. */
  url: string;
  /** Square-ish provider logo at chip size, on the provider's own CDN. */
  logo_url?: string;
  /**
   * Where the link actually lands: inside the service itself, or on the
   * JustWatch page that lists everyone. The sheet says which, because the two
   * are a different click and pretending otherwise wastes a tap.
   */
  via?: 'service' | 'justwatch';
}

/** One labelled line in the facts table of the item sheet. */
export interface StoryFact {
  label: string;
  value: string;
  /** External page for the value, when the provider gives one. */
  url?: string;
}

/**
 * Everything the item sheet shows that is NOT ours: the synopsis, the world's
 * score, the billed names, and the handful of facts that differ per provider.
 *
 * This is deliberately NOT stored on media_items. The archive list already
 * carries `metadata` for every row, and a synopsis per item would put tens of
 * kilobytes of prose into a payload that exists to draw a list. The story is
 * fetched once, the first time somebody opens that item, and cached in three
 * places that each cost nothing: the browser's memory for the session, the
 * browser's localStorage for a month, and Next's own fetch cache on the server
 * — which is shared between users, so the second friend to open the same film
 * within the day does not reach the provider at all. See DATA_MODEL § 6.11.
 */
export interface ItemStory {
  v: number;
  source: ExternalSource;
  /** ISO timestamp of the upstream read, for the cache's own TTL. */
  fetched_at: string;
  /** Plot / description, plain text, already trimmed to a readable length. */
  synopsis?: string;
  /** The one-line promotional line, when the provider has one. */
  tagline?: string;
  /**
   * WHAT IT COSTS YOU, in minutes: a film's runtime, a series' episodes times
   * their length, a game's average playthrough, a book's pages at reading pace.
   * The one number that makes four kinds of media comparable, and the question
   * a group actually argues about.
   */
  minutes?: number;
  /** How that number was arrived at, e.g. "62 episodes x 48 min". */
  minutes_basis?: string;
  /** The world's verdict, normalised to a 0–10 scale. */
  score?: {
    value: number;
    /** How many people voted, when the provider says. */
    count?: number;
    /** Who is speaking — "TMDB members", "Metacritic", … */
    label: string;
  };
  /** Billed cast / narrators / notable names, at most six. */
  people?: string[];
  /** TMDB only: the billed cast with faces, linking to /people/[id]. */
  cast?: Array<{ id: number; name: string; character?: string; photo?: string }>;
  /** Provider-specific facts, already formatted for display. */
  facts?: StoryFact[];
  /**
   * WHERE YOU CAN ACTUALLY GET IT: the streaming services, rentals and stores
   * that carry it, in ONE country (`where_country`). Empty or absent means
   * "nobody told us", never "not available anywhere".
   */
  where?: WhereEntry[];
  /** The country `where` was looked up for, ISO 3166-1 alpha-2. */
  where_country?: string;
  /** Who says so — printed as attribution, which JustWatch's terms require. */
  where_source?: string;
}

// ── Users / Auth ────────────────────────────────────────────────────────────

export interface Profile {
  id: string;
  nickname: string;
  created_at: string;
  updated_at: string;
}

// ── Subscriptions ────────────────────────────────────────────────────────────

export type SubscriptionPlan = 'free' | 'premium' | 'enterprise';
export type SubscriptionStatus = 'active' | 'cancelled' | 'expired' | 'trialing';

export interface Subscription {
  id: string;
  user_id: string;
  plan: SubscriptionPlan;
  status: SubscriptionStatus;
  started_at: string;
  ends_at: string | null;
  created_at: string;
  updated_at: string;
}

// ── Groups ───────────────────────────────────────────────────────────────────

export type GroupVisibility = 'public' | 'private';
export type GroupRole = 'owner' | 'member';

export interface Group {
  id: string;
  name: string;
  description: string | null;
  visibility: GroupVisibility;
  owner_id: string;
  created_at: string;
  updated_at: string;
}

export interface GroupMember {
  id: string;
  group_id: string;
  user_id: string;
  role: GroupRole;
  joined_at: string;
}

/** Group with computed counts — used on dashboard and discover page */
export interface GroupWithCounts extends Group {
  member_count: number;
  item_count: number;
  owner_nickname?: string;
}

/** Current user's membership context within a group */
export interface GroupMembership {
  isMember: boolean;
  role: GroupRole | null;
}

// ── Join Requests ────────────────────────────────────────────────────────────

/**
 * Lifecycle of a join request. Both public and private groups require an
 * approved request before a user becomes a member.
 */
export type JoinRequestStatus = 'pending' | 'approved' | 'declined';

export interface GroupJoinRequest {
  id: string;
  group_id: string;
  user_id: string;
  status: JoinRequestStatus;
  resolved_at: string | null;
  resolved_by: string | null;
  created_at: string;
  updated_at: string;
}

/** Pending request enriched for the owner's notification UI */
export interface PendingJoinRequest {
  id: string;
  group_id: string;
  group_name: string;
  requester_nickname: string;
  created_at: string;
}

/**
 * A recently-approved request, enriched for the *requester's* notification UI.
 * Tells the requester that an owner accepted them into a group. Derived (not
 * stored) the same way pending requests are — see DATA_MODEL § 6.6.
 */
export interface AcceptedJoinRequest {
  id: string;
  group_id: string;
  group_name: string;
  approver_nickname: string;
  resolved_at: string;
}

/**
 * A stored notification (public.notifications), for the bell. Written only by
 * database triggers; `payload` carries what the row needs to be shown even
 * after its source is gone — see docs/migrations/2026-12-10_activity_notifications.sql.
 */
export interface ActivityNotification {
  id: string;
  type: 'item_deleted' | 'item_added' | 'comment_added' | 'generic';
  group_id: string | null;
  actor_nickname: string | null;
  payload: {
    item_id?: string;
    item_title?: string;
    group_name?: string;
    count?: number;
    excerpt?: string;
    title?: string;
    body?: string;
    href?: string;
  };
  read_at: string | null;
  created_at: string;
}

// ── Media Items ──────────────────────────────────────────────────────────────

export interface MediaItem {
  id: string;
  group_id: string;
  title: string;
  type: MediaType;
  genre: string | null;
  added_by: string;
  metadata: MediaMetadata;
  /** Namespaced external id (e.g. "tmdb:movie:693134"). NULL for manual entries. */
  external_id: string | null;
  external_source: ExternalSource | null;
  external_url: string | null;
  /**
   * Provider-hosted artwork (poster / cover / key art) for the item — a LINK,
   * never a copy: the bytes stay on the provider's CDN. NULL when unknown or
   * when the member removed it. Only the provider hosts are accepted (see
   * safeImageUrl in lib/utils and the DB CHECK constraint).
   */
  image_url: string | null;
  created_at: string;
  updated_at: string;
}

/**
 * MediaItem enriched for display: the VIEWER'S OWN status (from item_statuses;
 * missing row = 'plan_to_consume'), consumption records, comments and the
 * adder's nickname. `status` is personal — never shared across members.
 */
export interface MediaItemWithDetails extends MediaItem {
  status: ItemStatus;
  /** The VIEWER'S OWN 1–5, like `status`. Everyone's are read when the item opens. */
  rating?: number | null;
  added_by_profile?: Pick<Profile, 'nickname'>;
  consumption_records?: ConsumptionRecord[];
  comments?: Comment[];
}

// ── Item Statuses (per member) ───────────────────────────────────────────────

/**
 * A member's personal status for one media item. One row per (item, user);
 * absence of a row means 'plan_to_consume'. Everything else about the item
 * stays shared — only this progress state is per-member.
 */
export interface ItemStatusRecord {
  id: string;
  media_item_id: string;
  user_id: string;
  status: ItemStatus;
  /** The member's own 1–5, or null. Kept when the status changes. */
  rating: number | null;
  created_at: string;
  updated_at: string;
}

// ── Consumption Records ──────────────────────────────────────────────────────

export interface ConsumptionRecord {
  id: string;
  media_item_id: string;
  user_id: string;
  consumed_at: string;
  note: string | null;
  created_at: string;
  updated_at: string;
  profile?: Pick<Profile, 'nickname'>;
}

// ── Comments ──────────────────────────────────────────────────────────────────

/**
 * A shared comment on a media item. Stored in the `comments` table — NOT on the
 * media item and NOT in consumption_records. Many comments per item, each with
 * its own author. The author's NAME is never stored here: it is derived by
 * joining author_id -> profiles.nickname (exposed via the optional `author`).
 *
 * Read access mirrors the parent item: group members for any group, plus any
 * authenticated viewer for items in a public group (read-only). Only members can
 * write; a comment is editable by its author and deletable by its author or the
 * group owner. See DATA_MODEL § 3.8 / § 6.8.
 */
export interface Comment {
  id: string;
  media_item_id: string;
  /** UUID of the author. Join to profiles for the display name. */
  author_id: string;
  /** Comment text, 1–2000 chars (CHECK constraint in the DB). */
  body: string;
  created_at: string;
  updated_at: string;
  /** Author's nickname, joined from profiles!comments_author_id_fkey. */
  author?: Pick<Profile, 'nickname'>;
}

/** Max length of a comment body, mirrored by the DB CHECK constraint. */
export const COMMENT_MAX_LENGTH = 2000;

// ── Filters ──────────────────────────────────────────────────────────────────

export interface MediaFilters {
  search?: string;
  type?: MediaType | 'all';
  status?: ItemStatus;
  added_by?: string;
  genre?: string;
}

export interface SortConfig {
  field: string;
  direction: 'asc' | 'desc';
}

// ── Helpers ───────────────────────────────────────────────────────────────────

/**
 * Returns the UI label for a status value. One vocabulary for every media
 * type, everywhere in the app (filters, dropdowns, badges):
 * Planned / In progress / Completed / Not interested.
 */
export function getStatusLabel(status: ItemStatus): string {
  switch (status) {
    case 'plan_to_consume':
      return 'Planned';
    case 'consuming':
      return 'In progress';
    case 'completed':
      return 'Completed';
    case 'not_interested':
      return 'Not interested';
  }
}

/**
 * All status values for select menus, with the uniform label.
 *
 * ORDER IS NOT DEFAULT. 'not_interested' is listed first — opting out is the
 * one choice you make once and want within immediate reach — but the DEFAULT
 * selection is still 'plan_to_consume' ("Planned"): that is what a missing
 * item_statuses row means and what every status control starts on.
 */
export function getStatusOptions(): { value: ItemStatus; label: string }[] {
  // Life-cycle order. Opting out is last because it is the rarest choice and
  // the only one that takes an item out of the count, so it should never be the
  // row a finger lands on first.
  return [
    { value: 'plan_to_consume', label: getStatusLabel('plan_to_consume') },
    { value: 'consuming', label: getStatusLabel('consuming') },
    { value: 'completed', label: getStatusLabel('completed') },
    { value: 'not_interested', label: getStatusLabel('not_interested') },
  ];
}

/** Human-readable label for a media type */
export function getTypeLabel(type: MediaType): string {
  switch (type) {
    case 'movie': return 'Movie';
    case 'tv_series': return 'TV Series';
    case 'book': return 'Book';
    case 'video_game': return 'Game';
  }
}

/** Plural label for a media type tab */
export function getTypePluralLabel(type: MediaType): string {
  switch (type) {
    case 'movie': return 'Movies';
    case 'tv_series': return 'TV Series';
    case 'book': return 'Books';
    case 'video_game': return 'Games';
  }
}

/** Subscription plan limits */
export const PLAN_LIMITS: Record<SubscriptionPlan, { maxOwned: number; maxTotal: number | null }> = {
  free: { maxOwned: 2, maxTotal: 5 },
  premium: { maxOwned: 10, maxTotal: null },
  enterprise: { maxOwned: Infinity, maxTotal: null },
};

/** Plan display names and pricing */
export const PLAN_DISPLAY: Record<SubscriptionPlan, { name: string; price: string }> = {
  free: { name: 'Free', price: '€0' },
  premium: { name: 'Premium', price: '€3/month' },
  enterprise: { name: 'Enterprise', price: 'Custom' },
};
