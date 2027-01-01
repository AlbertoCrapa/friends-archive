# Data Model — The Friends Archive

This document is the authoritative reference for the database schema of The Friends Archive. It describes every table, every column, every constraint, every relationship, every index, and every Row Level Security policy. It also explains the reasoning behind design decisions that may not be obvious.

---

## Table of Contents

1. [Entity Overview](#1-entity-overview)
2. [Enum Types](#2-enum-types)
3. [Table Definitions](#3-table-definitions)
   - [profiles](#31-profiles)
   - [subscriptions](#32-subscriptions)
   - [groups](#33-groups)
   - [group_members](#34-group_members)
   - [media_items](#35-media_items)
   - [consumption_records](#36-consumption_records)
   - [group_join_requests](#37-group_join_requests)
   - [comments](#38-comments)
   - [item_statuses](#39-item_statuses)
   - [notifications](#310-notifications)
   - [nudges](#311-nudges)
   - [favourite_people and favourite_cinemas](#312-favourite_people-and-favourite_cinemas)
   - [allowed_emails](#313-allowed_emails)
   - [api_usage](#314-api_usage)
   - [Ceilings on writing](#315-ceilings-on-writing)
4. [Relationships and Foreign Keys](#4-relationships-and-foreign-keys)
5. [Indexes](#5-indexes)
6. [Design Rationale](#6-design-rationale)
   - [Why JSONB for metadata](#61-why-jsonb-for-metadata)
   - [Why a separate consumption_records table](#62-why-a-separate-consumption_records-table)
   - [Why profiles is separate from auth.users](#63-why-profiles-is-separate-from-authusers)
   - [Why item_status is type-agnostic, not six per-type values](#64-why-item_status-is-type-agnostic-not-six-per-type-values)
   - [Why added_by is immutable](#65-why-added_by-is-immutable)
   - [Why joining requires an approved request](#66-why-joining-requires-an-approved-request)
   - [Why comments are a separate table](#68-why-comments-are-a-separate-table)
   - [Why status is per-member](#69-why-status-is-per-member)
   - [Why artwork is linked, not stored](#610-why-artwork-is-linked-not-stored)
   - [Why a move is an insert-and-delete, not an UPDATE](#613-why-a-move-is-an-insert-and-delete-not-an-update)
7. [Row Level Security Matrix](#7-row-level-security-matrix)
8. [Metadata Field Reference](#8-metadata-field-reference)

---

## 1. Entity Overview

```
auth.users (Supabase managed)
    │
    │ 1:1
    ▼
profiles ──────────────────────────────────────────────┐
    │                                                   │
    │ 1:1                           1:many              │
    ▼                               (owner)             │
subscriptions                                           │
                                    groups ◄────────────┘
                                       │
                     ┌─────────────────┼─────────────────┐
                     │                 │                 │
                  1:many            1:many            1:many
                     │                 │                 │
                     ▼                 ▼                 ▼
              group_members   group_join_requests   media_items
                                                        │
                                    ┌───────────────────┼───────────────────┐
                                 1:many              1:many              1:many
                                    │                   │                   │
                                    ▼                   ▼                   ▼
                          consumption_records     item_statuses         comments
```

The tables form five logical layers. The diagram shows the first three; the others hang off a member and are described in § 3.10–3.14:

1. **Identity layer** — `profiles`, `subscriptions`
2. **Organisation layer** — `groups`, `group_members`, `group_join_requests`
3. **Content layer** — `media_items`, `item_statuses`, `consumption_records`, `comments`
4. **Between people** — `notifications`, `nudges`, and the private lists `favourite_people`, `favourite_cinemas`
5. **Operator layer** — `allowed_emails`, `api_usage`: no member can read them

---

## 2. Enum Types

### `media_type`

The four media categories supported by the application.

```sql
CREATE TYPE media_type AS ENUM ('movie', 'tv_series', 'book', 'video_game');
```

| Value        | UI label  |
| ------------ | --------- |
| `movie`      | Movies    |
| `tv_series`  | TV Series |
| `book`       | Books     |
| `video_game` | Games     |

> **Critical:** The value `movie` is the only acceptable identifier for cinema content in the entire codebase. Never store "film" as a type; in prose it is fine.

---

### `item_status`

The **per-member** progress state for a media item. Stored in the `item_statuses` table — one row per (item, user) — **never** on the shared `media_items` row.

```sql
CREATE TYPE item_status AS ENUM ('plan_to_consume', 'consuming', 'completed', 'not_interested');
```

| Value             | UI label (every media type) |
| ----------------- | --------------------------- |
| `plan_to_consume` | Planned                     |
| `consuming`       | In progress                 |
| `completed`       | Completed                   |
| `not_interested`  | Not interested              |

The UI uses **one uniform vocabulary** — Planned / In progress / Completed / Not interested — for all four media types, in every surface: the status filter pills, the status dropdown selectors, and the read-only badges. The database stores only the four enum values (`getStatusLabel()` in `types/index.ts` maps them).

The first three are progress steps. `not_interested` is different in kind: it is a **personal opt-out** — "count me out of this one" — and it is the only status that other members' views depend on (it removes its owner from the whole-group verdict, see below).

UI behavior rules:

- Each member sees and edits **only their own** status for an item. Changing it never affects any other member.
- A missing `item_statuses` row means `plan_to_consume` — new items and new members start as "Planned" with no writes needed.
- When the current user sets status to `completed`, the app automatically creates/keeps their `consumption_records` row for that item.
- When the current user sets status to `plan_to_consume`, `consuming` or `not_interested`, the app removes their `consumption_records` row for that item — an opt-out is not a completion.
- The `Consumed By` text is derived from `consumption_records` (with the current user's status reflected immediately in UI) and is not manually edited in the table row.
- When **every current member** of the group has completed an item, the UI shows a small star next to the item's title ("Completed by everyone in the group"). Members whose status is `not_interested` are **skipped** by that check: if everyone else completed the item, the whole-group marker still appears for the whole group.
- `not_interested` renders the item **greyed out and semi-transparent — for that member only.** Everyone else sees the item exactly as before, whole-group marker included. The dimming replaces the marker's green wash for the member who opted out. The **status control is the exception**: on desktop, hovering the row wakes up that one cell (and nothing else), so changing your mind stays one move away; on touch, where there is no hover, it simply never dims.
- In the status dropdowns, `not_interested` is listed **first** (`getStatusOptions()`), but the **default selection stays `plan_to_consume`** — the meaning of a missing row is unchanged. Ordering is a reach-for-it decision, not a default.

---

### `group_visibility`

```sql
CREATE TYPE group_visibility AS ENUM ('public', 'private');
```

| Value     | Behaviour                                                                                                                                                                       |
| --------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `public`  | Listed on the Discover page. Non-members can read the content (items, members, consumption records) in read-only mode. Becoming a member requires an approved join request.       |
| `private` | Never listed on the Discover page. Non-members opening the group's link see only the group name and a blocked page with a "request access" button — the content is members-only. |

> **Joining is identical for both visibilities:** a user requests access, the owner is notified and approves or declines. Visibility controls only *discoverability* and whether non-members can *read* the content — never how membership is granted. See [§ 6.6](#66-why-joining-requires-an-approved-request).

---

### `group_role`

```sql
CREATE TYPE group_role AS ENUM ('owner', 'member');
```

| Value    | Permissions                                                 |
| -------- | ----------------------------------------------------------- |
| `owner`  | Full control: change settings, remove members, delete group |
| `member` | Add/edit items, mark consumption, write personal notes      |

There are exactly two roles. There is no moderator, admin, or co-owner role.

---

### `join_request_status`

```sql
CREATE TYPE join_request_status AS ENUM ('pending', 'approved', 'declined');
```

| Value      | Meaning                                                                                          |
| ---------- | ------------------------------------------------------------------------------------------------ |
| `pending`  | Waiting for the group owner. Shown in the owner's notification bell and on the settings page.    |
| `approved` | The owner accepted; a `group_members` row was created in the same transaction.                   |
| `declined` | The owner refused. The requester may ask again — the same row flips back to `pending`.           |

---

### `subscription_plan`

```sql
CREATE TYPE subscription_plan AS ENUM ('free', 'premium', 'enterprise');
```

| Value        | Max groups owned | Max total memberships |
| ------------ | ---------------- | --------------------- |
| `free`       | 2                | 5                     |
| `premium`    | 10               | Unlimited             |
| `enterprise` | Unlimited        | Unlimited             |

The app is free and sells nothing: there is no pricing page, and a plan is changed by hand with the service role.

---

### `subscription_status`

```sql
CREATE TYPE subscription_status AS ENUM ('active', 'cancelled', 'expired', 'trialing');
```

| Value       | Meaning                                                  |
| ----------- | -------------------------------------------------------- |
| `active`    | Plan limits are in full effect                           |
| `cancelled` | User cancelled; plan may still be active until `ends_at` |
| `expired`   | Plan period ended; user is effectively on free behaviour |
| `trialing`  | Future use — not currently assigned                      |

---

## 3. Table Definitions

### 3.1 `profiles`

Public user profile. One row per registered user, created automatically by the `handle_new_user` trigger when a new `auth.users` row is inserted.

| Column       | Type          | Nullable | Default | Description                                                |
| ------------ | ------------- | -------- | ------- | ---------------------------------------------------------- |
| `id`         | `UUID`        | NOT NULL | —       | Primary key. Equals `auth.users.id`.                       |
| `nickname`   | `TEXT`        | NOT NULL | —       | Unique public display name. 2–30 chars, `[a-zA-Z0-9_\-]+`. |
| `created_at` | `TIMESTAMPTZ` | NOT NULL | `NOW()` | Row creation time.                                         |
| `updated_at` | `TIMESTAMPTZ` | NOT NULL | `NOW()` | Last updated. Maintained by trigger.                       |

**Constraints:**

| Name                    | Type        | Expression                               |
| ----------------------- | ----------- | ---------------------------------------- |
| `profiles_pkey`         | PRIMARY KEY | `id`                                     |
| `profiles_nickname_key` | UNIQUE      | `nickname`                               |
| `nickname_length`       | CHECK       | `char_length(nickname) BETWEEN 2 AND 30` |
| `nickname_format`       | CHECK       | `nickname ~ '^[a-zA-Z0-9_\-]+$'`         |

**Foreign keys:**

| Column | References                         |
| ------ | ---------------------------------- |
| `id`   | `auth.users(id) ON DELETE CASCADE` |

---

### 3.2 `subscriptions`

One row per user. Tracks which plan they are on and the lifecycle status of that subscription. Created automatically by the `handle_new_user` trigger (plan = `free`, status = `active`).

| Column       | Type                  | Nullable | Default             | Description                                              |
| ------------ | --------------------- | -------- | ------------------- | -------------------------------------------------------- |
| `id`         | `UUID`                | NOT NULL | `gen_random_uuid()` | Primary key.                                             |
| `user_id`    | `UUID`                | NOT NULL | —                   | FK to `profiles.id`. Unique — one subscription per user. |
| `plan`       | `subscription_plan`   | NOT NULL | `'free'`            | Current plan.                                            |
| `status`     | `subscription_status` | NOT NULL | `'active'`          | Lifecycle status.                                        |
| `started_at` | `TIMESTAMPTZ`         | NOT NULL | `NOW()`             | When this plan period started.                           |
| `ends_at`    | `TIMESTAMPTZ`         | NULL     | `NULL`              | When the plan period ends. NULL = no expiry.             |
| `created_at` | `TIMESTAMPTZ`         | NOT NULL | `NOW()`             | Row creation time.                                       |
| `updated_at` | `TIMESTAMPTZ`         | NOT NULL | `NOW()`             | Last updated.                                            |

**Constraints:**

| Name                        | Type        | Expression |
| --------------------------- | ----------- | ---------- |
| `subscriptions_pkey`        | PRIMARY KEY | `id`       |
| `subscriptions_user_id_key` | UNIQUE      | `user_id`  |

**Foreign keys:**

| Column    | References                       |
| --------- | -------------------------------- |
| `user_id` | `profiles(id) ON DELETE CASCADE` |

---

### 3.3 `groups`

A collaborative media-tracking group. Has exactly one owner. The owner is also recorded in `group_members` with role = `owner` (inserted by trigger on group creation).

| Column        | Type               | Nullable | Default             | Description                                       |
| ------------- | ------------------ | -------- | ------------------- | ------------------------------------------------- |
| `id`          | `UUID`             | NOT NULL | `gen_random_uuid()` | Primary key.                                      |
| `name`        | `TEXT`             | NOT NULL | —                   | Group display name. 1–100 chars.                  |
| `description` | `TEXT`             | NULL     | `NULL`              | Optional description. Max 500 chars.              |
| `visibility`  | `group_visibility` | NOT NULL | `'private'`         | Discoverability setting.                          |
| `owner_id`    | `UUID`             | NOT NULL | —                   | FK to `profiles.id`. The user who owns the group. |
| `created_at`  | `TIMESTAMPTZ`      | NOT NULL | `NOW()`             | Row creation time.                                |
| `updated_at`  | `TIMESTAMPTZ`      | NOT NULL | `NOW()`             | Last updated.                                     |

**Constraints:**

| Name                       | Type        | Expression                                               |
| -------------------------- | ----------- | -------------------------------------------------------- |
| `groups_pkey`              | PRIMARY KEY | `id`                                                     |
| `group_name_length`        | CHECK       | `char_length(name) BETWEEN 1 AND 100`                    |
| `group_description_length` | CHECK       | `description IS NULL OR char_length(description) <= 500` |

**Foreign keys:**

| Column     | References                        |
| ---------- | --------------------------------- |
| `owner_id` | `profiles(id) ON DELETE RESTRICT` |

> `ON DELETE RESTRICT` on `owner_id` prevents deleting a profile that still owns a group. The owner must delete their groups or transfer ownership first.

---

### 3.4 `group_members`

Junction table. One row per (group, user) pair. Records the user's role and when they joined. The group owner is inserted here automatically by the `handle_new_group` trigger when the group is created.

| Column      | Type          | Nullable | Default             | Description                    |
| ----------- | ------------- | -------- | ------------------- | ------------------------------ |
| `id`        | `UUID`        | NOT NULL | `gen_random_uuid()` | Primary key.                   |
| `group_id`  | `UUID`        | NOT NULL | —                   | FK to `groups.id`.             |
| `user_id`   | `UUID`        | NOT NULL | —                   | FK to `profiles.id`.           |
| `role`      | `group_role`  | NOT NULL | `'member'`          | The user's role in this group. |
| `joined_at` | `TIMESTAMPTZ` | NOT NULL | `NOW()`             | When the user joined.          |

**Constraints:**

| Name                  | Type        | Expression            |
| --------------------- | ----------- | --------------------- |
| `group_members_pkey`  | PRIMARY KEY | `id`                  |
| `unique_group_member` | UNIQUE      | `(group_id, user_id)` |

**Foreign keys:**

| Column     | References                       |
| ---------- | -------------------------------- |
| `group_id` | `groups(id) ON DELETE CASCADE`   |
| `user_id`  | `profiles(id) ON DELETE CASCADE` |

---

### 3.5 `media_items`

A single media item within a group. The `type` field determines which keys are meaningful in the `metadata` JSONB column. See § 8 for the per-type metadata specification.

> **No status column.** Progress status is per-member and lives in `item_statuses` (§ 3.9). Everything on this row is shared by the whole group.

| Column       | Type          | Nullable | Default             | Description                                                   |
| ------------ | ------------- | -------- | ------------------- | ------------------------------------------------------------- |
| `id`         | `UUID`        | NOT NULL | `gen_random_uuid()` | Primary key.                                                  |
| `group_id`   | `UUID`        | NOT NULL | —                   | FK to `groups.id`. The group this item belongs to.            |
| `title`      | `TEXT`        | NOT NULL | —                   | Display title. 1–500 chars.                                   |
| `type`       | `media_type`  | NOT NULL | —                   | One of: `movie`, `tv_series`, `book`, `video_game`.           |
| `genre`      | `TEXT`        | NULL     | `NULL`              | Comma-separated **tag list** (genres + enrichment/user tags, e.g. `Action, Anime, Co-op`). Max 255 chars. Legacy column name; semantically the item's tag set. |
| `added_by`   | `UUID`        | NOT NULL | —                   | FK to `profiles.id`. Set server-side; immutable after insert. |
| `metadata`   | `JSONB`       | NOT NULL | `'{}'`              | Type-specific fields. Schema varies by `type`.                |
| `external_id`     | `TEXT`   | NULL     | `NULL`              | Namespaced provider-stable id (e.g. `tmdb:movie:693134`). Identical across all groups for the same work. NULL = manual entry. |
| `external_source` | `TEXT`   | NULL     | `NULL`              | Originating provider: `tmdb` \| `openlibrary` \| `rawg`. Set together with `external_id`. |
| `external_url`    | `TEXT`   | NULL     | `NULL`              | Cached external detail page for the work. NULL = manual entry. |
| `image_url`       | `TEXT`   | NULL     | `NULL`              | Poster / cover / key art, as a **link** to the provider's image CDN — the bytes are never copied into Supabase Storage. NULL when unknown, unavailable, or removed by a member. See [§ 6.10](#610-why-artwork-is-linked-not-stored). |
| `created_at` | `TIMESTAMPTZ` | NOT NULL | `NOW()`             | Row creation time.                                            |
| `updated_at` | `TIMESTAMPTZ` | NOT NULL | `NOW()`             | Last updated.                                                 |

**Constraints:**

| Name               | Type        | Expression                                   |
| ------------------ | ----------- | -------------------------------------------- |
| `media_items_pkey`       | PRIMARY KEY | `id`                                                 |
| `title_length`           | CHECK       | `char_length(title) BETWEEN 1 AND 500`               |
| `genre_length`           | CHECK       | `genre IS NULL OR char_length(genre) <= 255`         |
| `external_source_valid`  | CHECK       | `external_source IS NULL OR external_source IN ('tmdb','openlibrary','rawg')` |
| `external_id_with_source`| CHECK       | `(external_id IS NULL) = (external_source IS NULL)`   |
| `image_url_provider_host`| CHECK       | `image_url IS NULL OR (char_length(image_url) <= 500 AND image_url ~ '^https://(image\.tmdb\.org\|covers\.openlibrary\.org\|media\.rawg\.io)/')` |

**Foreign keys:**

| Column     | References                        |
| ---------- | --------------------------------- |
| `group_id` | `groups(id) ON DELETE CASCADE`    |
| `added_by` | `profiles(id) ON DELETE RESTRICT` |

> `ON DELETE RESTRICT` on `added_by` prevents deleting a profile that has added items. Items must be deleted first (or ownership transferred in a future feature).

---

### 3.6 `consumption_records`

Tracks per-user consumption of a specific item. One row per (user, item) pair. Allows each member to independently mark any item as consumed and attach a note to it.

| Column          | Type          | Nullable | Default             | Description                                         |
| --------------- | ------------- | -------- | ------------------- | --------------------------------------------------- |
| `id`            | `UUID`        | NOT NULL | `gen_random_uuid()` | Primary key.                                        |
| `media_item_id` | `UUID`        | NOT NULL | —                   | FK to `media_items.id`.                             |
| `user_id`       | `UUID`        | NOT NULL | —                   | FK to `profiles.id`.                                |
| `consumed_at`   | `TIMESTAMPTZ` | NOT NULL | `NOW()`             | When the user marked this as consumed.              |
| `note`          | `TEXT`        | NULL     | `NULL`              | What this member thought of it. Max 500 chars. Written by its owner alone, **readable by the whole group** (that is what RLS has always allowed) and shown to them on the item sheet — see [§ 6.12](#612-where-a-verdict-lives). |
| `rating`        | `SMALLINT`    | NULL     | `NULL`              | No longer read or written. The rating moved to [`item_statuses`](#39-item_statuses) with `docs/migrations/2026-12-26_personal_rating.sql`. |
| `created_at`    | `TIMESTAMPTZ` | NOT NULL | `NOW()`             | Row creation time.                                  |
| `updated_at`    | `TIMESTAMPTZ` | NOT NULL | `NOW()`             | Last updated.                                       |

**Constraints:**

| Name                       | Type        | Expression                                 |
| -------------------------- | ----------- | ------------------------------------------ |
| `consumption_records_pkey` | PRIMARY KEY | `id`                                       |
| `unique_consumption`       | UNIQUE      | `(media_item_id, user_id)`                 |
| `note_length`              | CHECK       | `note IS NULL OR char_length(note) <= 500` |

**Foreign keys:**

| Column          | References                          |
| --------------- | ----------------------------------- |
| `media_item_id` | `media_items(id) ON DELETE CASCADE` |
| `user_id`       | `profiles(id) ON DELETE CASCADE`    |

---

### 3.7 `group_join_requests`

An access request from a user to a group. One row per (group, user) pair for the whole lifecycle: the row is created as `pending`, resolved to `approved` or `declined` by the owner, and a declined row is re-opened (set back to `pending`) if the user asks again.

| Column        | Type                  | Nullable | Default             | Description                                                  |
| ------------- | --------------------- | -------- | ------------------- | ------------------------------------------------------------ |
| `id`          | `UUID`                | NOT NULL | `gen_random_uuid()` | Primary key.                                                 |
| `group_id`    | `UUID`                | NOT NULL | —                   | FK to `groups.id`. The group being requested.                |
| `user_id`     | `UUID`                | NOT NULL | —                   | FK to `profiles.id`. The requester.                          |
| `status`      | `join_request_status` | NOT NULL | `'pending'`         | Lifecycle state.                                             |
| `resolved_at` | `TIMESTAMPTZ`         | NULL     | `NULL`              | When the owner approved/declined. NULL while pending.        |
| `resolved_by` | `UUID`                | NULL     | `NULL`              | FK to `profiles.id`. The owner who resolved it.              |
| `created_at`  | `TIMESTAMPTZ`         | NOT NULL | `NOW()`             | When the request was (last) made. Reset on re-request.       |
| `updated_at`  | `TIMESTAMPTZ`         | NOT NULL | `NOW()`             | Last updated. Maintained by trigger.                         |

**Constraints:**

| Name                       | Type        | Expression            |
| -------------------------- | ----------- | --------------------- |
| `group_join_requests_pkey` | PRIMARY KEY | `id`                  |
| `unique_join_request`      | UNIQUE      | `(group_id, user_id)` |

**Foreign keys:**

| Column        | References                        |
| ------------- | --------------------------------- |
| `group_id`    | `groups(id) ON DELETE CASCADE`    |
| `user_id`     | `profiles(id) ON DELETE CASCADE`  |
| `resolved_by` | `profiles(id) ON DELETE SET NULL` |

> **All writes go through RPCs.** There are no INSERT/UPDATE/DELETE RLS policies on this table. The four `SECURITY DEFINER` functions — `request_group_access`, `cancel_join_request`, `approve_join_request`, `decline_join_request` — are the only write path. See § 6.6.

> **PostgREST note:** this table has two FKs to `profiles` (`user_id` and `resolved_by`), so embedded selects must disambiguate: `profiles!group_join_requests_user_id_fkey(nickname)`.

---

### 3.8 `comments`

Per-item discussion. One row per comment written by a group member on a single `media_items` row. Comments are deliberately **not** stored on `media_items` — an item can carry many comments from many authors, each with its own text and timestamps. The author's name is **not** stored here; it is derived by joining `author_id` → `profiles.nickname`, exactly like `media_items.added_by`.

| Column          | Type          | Nullable | Default             | Description                                                       |
| --------------- | ------------- | -------- | ------------------- | ----------------------------------------------------------------- |
| `id`            | `UUID`        | NOT NULL | `gen_random_uuid()` | Primary key.                                                      |
| `media_item_id` | `UUID`        | NOT NULL | —                   | FK to `media_items.id`. The item the comment is attached to.      |
| `author_id`     | `UUID`        | NOT NULL | —                   | FK to `profiles.id`. Who wrote it. Join for the nickname/name.    |
| `body`          | `TEXT`        | NOT NULL | —                   | Comment text. 1–2000 chars.                                       |
| `created_at`    | `TIMESTAMPTZ` | NOT NULL | `NOW()`             | Row creation time.                                                |
| `updated_at`    | `TIMESTAMPTZ` | NOT NULL | `NOW()`             | Last updated. Maintained by trigger.                              |

**Constraints:**

| Name                  | Type        | Expression                                  |
| --------------------- | ----------- | ------------------------------------------- |
| `comments_pkey`       | PRIMARY KEY | `id`                                        |
| `comment_body_length` | CHECK       | `char_length(body) BETWEEN 1 AND 2000`      |

**Foreign keys:**

| Column          | References                          |
| --------------- | ----------------------------------- |
| `media_item_id` | `media_items(id) ON DELETE CASCADE` |
| `author_id`     | `profiles(id) ON DELETE CASCADE`    |

> **Read access mirrors the item.** A comment is readable by anyone who can read the parent group's content: group members for any group, plus any authenticated user for items in a **public** group (read-only). Writing requires membership. See [§ 6.8](#68-why-comments-are-a-separate-table) and the RLS matrix in [§ 7](#comments).

> **Note vs comment.** A `consumption_records.note` is the author's *private* per-item note (one per user/item). A `comments` row is a *shared* message visible to everyone who can read the group — many per item, threaded by `created_at`.

---

### 3.9 `item_statuses`

**Per-member progress status** for a media item. One row per (item, user) pair. This is where an item's status lives — the shared `media_items` row carries no status at all, so every member of a group tracks the same shared item independently.

**A missing row means `plan_to_consume`** ("Planned"). The app therefore only writes a row when a member's status actually diverges from the default, and new members automatically see every item as "Planned" without any backfill.

| Column          | Type          | Nullable | Default             | Description                                            |
| --------------- | ------------- | -------- | ------------------- | ------------------------------------------------------ |
| `id`            | `UUID`        | NOT NULL | `gen_random_uuid()` | Primary key.                                           |
| `media_item_id` | `UUID`        | NOT NULL | —                   | FK to `media_items.id`.                                |
| `user_id`       | `UUID`        | NOT NULL | —                   | FK to `profiles.id`. Whose status this is.             |
| `status`        | `item_status` | NOT NULL | `'plan_to_consume'` | The member's own progress state.                       |
| `rating`        | `SMALLINT`    | NULL     | `NULL`              | The member's own 1–5 rating (CHECK `item_status_rating_range`). Survives every change of status — see [§ 6.12](#612-where-a-verdict-lives). |
| `created_at`    | `TIMESTAMPTZ` | NOT NULL | `NOW()`             | Row creation time.                                     |
| `updated_at`    | `TIMESTAMPTZ` | NOT NULL | `NOW()`             | Last updated. Maintained by trigger.                   |

**Constraints:**

| Name                 | Type        | Expression                 |
| -------------------- | ----------- | -------------------------- |
| `item_statuses_pkey` | PRIMARY KEY | `id`                       |
| `unique_item_status` | UNIQUE      | `(media_item_id, user_id)` |

**Foreign keys:**

| Column          | References                          |
| --------------- | ----------------------------------- |
| `media_item_id` | `media_items(id) ON DELETE CASCADE` |
| `user_id`       | `profiles(id) ON DELETE CASCADE`    |

> **Read is group-wide, write is strictly personal.** Anyone who can read the group's content can read every member's status (same visibility rule as `consumption_records` — it feeds the "everyone completed" star and mirrors what `Consumed By` already reveals). But INSERT/UPDATE/DELETE are limited to `user_id = auth.uid()`: no member, not even the group owner, can change another member's status. See the RLS matrix in [§ 7](#item_statuses).

> **Status ⇄ consumption invariant.** The app keeps a member's `completed` status and their `consumption_records` row in lockstep: setting `completed` upserts the consumption row; leaving `completed` — including for `not_interested` — deletes it. Rows of users who later leave the group are kept (like consumption records) but ignored by the "everyone completed" star, which only counts **current** members.

> **Opt-outs leave the quorum.** `not_interested` is the one status read group-wide: the group page loads every member's `not_interested` rows for its items and removes those members from the "everyone completed" check. So one member opting out no longer blocks the whole-group marker for the others, and the marker never appears when *nobody* is left to complete the item.

---

### 3.10 `notifications`

What the bell shows, apart from join requests (those are read from their own rows, § 6.6). One row per recipient.

| Column | Type | Description |
| --- | --- | --- |
| `id` | `UUID` | Primary key |
| `user_id` | `UUID` | Who receives it. FK to `profiles`, CASCADE |
| `group_id` | `UUID` NULL | FK to `groups`, CASCADE. NULL when it is about no group (nudges) |
| `actor_id` | `UUID` NULL | Who caused it. FK to `profiles`, SET NULL |
| `type` | `TEXT` | `item_deleted`, `item_added`, `comment_added`, `generic` |
| `payload` | `JSONB` | What is needed to show it even after its source is gone |
| `read_at` | `TIMESTAMPTZ` NULL | NULL = unread |

Written only by `SECURITY DEFINER` functions: the triggers `notify_item_deleted`, `notify_item_added`, `notify_comment_added`, and the nudge functions (`generic`). Titles added by one person within an hour are counted in one unread row, so an import is not a hundred notifications. Scripts: `2026-07-23_item_delete_notifications.sql`, `2026-12-10_activity_notifications.sql`.

---

### 3.11 `nudges`

One member points another at a title. Scripts: `2026-12-31_nudges.sql`, then `2026-12-31_nudges_any_title.sql`.

| Column | Type | Description |
| --- | --- | --- |
| `id` | `UUID` | Primary key |
| `sender_id`, `recipient_id` | `UUID` | FK to `profiles` |
| `kind` | `TEXT` | `for` (you would love it), `together` (pick an evening), `swap` (I take yours), `forgotten` (still on our list) |
| `status` | `TEXT` | `open` → `accepted` or `declined`; `accepted` → `done` or `declined` |
| `item_id` | `UUID` NULL | The title, when it was sent from a group. NULL when it was sent from outside one |
| `external_id` | `TEXT` NULL | Which title it is, whichever group holds it. NULL for manual entries and older rows |
| `work`, `offers` | `JSONB` | Snapshots of the title, and of what is offered in a swap: the recipient may not be in that group |
| `note` | `TEXT` NULL | The sender's line, 80 characters |
| `days`, `due` | `DATE[]`, `DATE` | Evenings proposed (none means "one of these days"); the one chosen, or how long a yes lasts: 14 days, 30 for an evening with no day |
| `trade_id`, `sender_done` | `UUID`, `BOOLEAN` | A swap's other half, and whether the sender finished it |
| `tone` | `TEXT` NULL | Background the sender picked, for `for` and `swap` |

**Access.** Nobody inserts, updates or deletes directly. The recipient reads their own rows. The sender reads a row only once it is `accepted` or `done`, so a "not now" is never shown to them.

| Function | Who calls it | What it does |
| --- | --- | --- |
| `send_nudge` | A member | About a title of one of their groups |
| `send_nudge_work` | A member | About any title. The work comes from the browser, so only its known fields are kept, each checked |
| `nudge_people` | The two above only | Every rule, once. Returns how many were sent, without saying who was left out |
| `answer_nudge` | The recipient | `accept`, `decline`, `done` |
| `close_nudges_on_finish` | Trigger on `consumption_records` | Closes the nudge when the title is finished in any group. It can never make that write fail |

**Limits**, per friend: they must share a group with the sender and not have finished or passed on the title; one of each kind waiting; three days between two of a kind, unless the answer was yes; the same title once in 30 days, wherever it is sent from; five a week without a yes; a rest after three "not now" in two weeks. And 50 a day per sender. An open nudge and a declined one count the same, so the sender cannot tell them apart.

**A yes writes nothing to a list.** A status needs a title in a group. With no group, `done` is said on the nudge itself, and closes it.

Unanswered nudges stop showing after 14 days (`current()` in `lib/nudges.ts`); nothing has to run for that.

---

### 3.12 `favourite_people` and `favourite_cinemas`

Private lists: a member reads, adds and removes only their own rows, and nobody updates one. Primary key: the member and the thing.

| Table | Holds | At most | Script |
| --- | --- | --- | --- |
| `favourite_people` | TMDB `person_id`, `name`, `photo` | 200 | `2026-12-10_favourite_people.sql` |
| `favourite_cinemas` | `cinema_id` (its position), `name`, `address`, `image`, `webtic_id` | 30 | `2026-12-26_favourite_cinemas.sql` |

The caps are triggers, not policies: a policy that reads its own table recurses.

---

### 3.13 `allowed_emails`

Who may create an account (`email`, `note`). RLS on, no policies: read only by the sign-up hook. See [SUPABASE_SETUP.md §13](SUPABASE_SETUP.md#13-migration--signup-email-allowlist).

---

### 3.14 `api_usage`

One row per call to an outside service: `provider`, `endpoint` without ids or keys, `ok`, `status`, `cached`, `duration_ms`, `created_at`. Service role only. Summed by the views `api_usage_daily` and `api_usage_endpoints_30d`, trimmed by `prune_api_usage()`. See [API_USAGE.md](API_USAGE.md).

`/admin` also calls three read-only functions, service role only: `supabase_footprint()`, `admin_overview()` and `migration_status()`. The last one knows the migrations up to 2026-12-26.

---

### 3.15 Ceilings on writing

A member can reach the database without the app, so `2026-12-31_write_limits.sql` caps what one can write: 10,000 titles in a group, 300 comments by one member under one title, 64 KB of `metadata` on a title. Only new writes are checked.

---

## 4. Relationships and Foreign Keys

```
auth.users
└── profiles (id → auth.users.id, CASCADE)
    ├── subscriptions (user_id → profiles.id, CASCADE)
    ├── groups (owner_id → profiles.id, RESTRICT)
    │   ├── group_members (group_id → groups.id, CASCADE)
    │   │   └── [profiles.id → group_members.user_id, CASCADE]
    │   └── group_join_requests (group_id → groups.id, CASCADE)
    ├── group_members (user_id → profiles.id, CASCADE)
    ├── group_join_requests (user_id → profiles.id, CASCADE; resolved_by → profiles.id, SET NULL)
    ├── media_items (added_by → profiles.id, RESTRICT)
    │   ├── item_statuses (media_item_id → media_items.id, CASCADE)
    │   ├── consumption_records (media_item_id → media_items.id, CASCADE)
    │   └── comments (media_item_id → media_items.id, CASCADE)
    ├── item_statuses (user_id → profiles.id, CASCADE)
    ├── consumption_records (user_id → profiles.id, CASCADE)
    └── comments (author_id → profiles.id, CASCADE)
```

### Deletion Cascade Summary

| If you delete...  | Effect on...                                                                                                                        |
| ----------------- | ----------------------------------------------------------------------------------------------------------------------------------- |
| `auth.users` row  | Cascade deletes `profiles` row                                                                                                      |
| `profiles` row    | Cascade deletes `subscriptions`, `group_members`, `group_join_requests`, `item_statuses`, `consumption_records`, `comments`. Blocked (RESTRICT) if user owns groups or has added items. |
| `groups` row      | Cascade deletes `group_members`, `group_join_requests`, `media_items`                                                              |
| `media_items` row | Cascade deletes `item_statuses`, `consumption_records`, `comments`                                                                 |

---

## 5. Indexes

| Index name                              | Table                 | Columns         | Purpose                               |
| --------------------------------------- | --------------------- | --------------- | ------------------------------------- |
| `idx_profiles_nickname`                 | `profiles`            | `nickname`      | Profile page lookup by nickname       |
| `idx_subscriptions_user_id`             | `subscriptions`       | `user_id`       | Subscription lookup by user           |
| `idx_groups_owner_id`                   | `groups`              | `owner_id`      | Dashboard: "my groups" query          |
| `idx_groups_visibility`                 | `groups`              | `visibility`    | Discover page: public groups filter   |
| `idx_group_members_user_id`             | `group_members`       | `user_id`       | "Which groups does user X belong to?" |
| `idx_group_members_group_id`            | `group_members`       | `group_id`      | "Who are the members of group X?"     |
| `idx_group_join_requests_group_id`      | `group_join_requests` | `group_id`      | Owner reviewing a group's requests    |
| `idx_group_join_requests_user_id`       | `group_join_requests` | `user_id`       | "What has user X requested?"          |
| `idx_group_join_requests_status`        | `group_join_requests` | `status`        | Pending-request notification badge    |
| `idx_media_items_group_id`              | `media_items`         | `group_id`      | Group detail page: all items in group |
| `idx_media_items_type`                  | `media_items`         | `type`          | Type tab filtering                    |
| `idx_media_items_added_by`              | `media_items`         | `added_by`      | "Added by" filter                     |
| `idx_item_statuses_media_item_id`       | `item_statuses`       | `media_item_id` | "Who has which status for item X?"    |
| `idx_item_statuses_user_id`             | `item_statuses`       | `user_id`       | "User X's statuses" (group page, dashboard breakdown) |
| `idx_media_items_external_id`           | `media_items`         | `external_id`   | Future cross-group rollups (most-added works) |
| `idx_media_items_genre_trgm`            | `media_items`         | `genre` (GIN trigram) | Fast tag substring matching when filtering by tag |
| `idx_consumption_records_user_id`       | `consumption_records` | `user_id`       | "What has user X consumed?"           |
| `idx_consumption_records_media_item_id` | `consumption_records` | `media_item_id` | "Who has consumed item X?"            |
| `idx_comments_media_item_id`            | `comments`            | `media_item_id` | Load the comment thread for an item   |
| `idx_comments_author_id`                | `comments`            | `author_id`     | "What has user X written?" / cascade  |

No full-text search indexes are in scope for the initial version. If title search performance becomes an issue, add a GIN index with `to_tsvector` on `media_items.title`.

---

## 6. Design Rationale

### 6.1 Why JSONB for metadata

**The decision:** Type-specific fields for movies, TV series, books, and video games are stored in a single `JSONB` column called `metadata` on `media_items`, rather than in separate nullable columns or in separate joined tables.

**The alternatives considered:**

_Option A — Nullable columns:_  
Add individual columns like `director TEXT`, `author TEXT`, `developer TEXT`, `release_year INT`, etc. directly on `media_items`. Every row has most of these columns set to NULL.

Rejected because:

- Creates a wide table with many NULLs — wasteful and semantically noisy.
- Adding new type-specific fields requires a schema migration.
- More columns = larger row header overhead on Supabase's free-tier PostgreSQL.

_Option B — Separate type-specific tables:_  
Create `movie_details`, `tv_series_details`, `book_details`, `video_game_details` tables, each with a FK to `media_items`.

Rejected because:

- Every query for an item requires a JOIN to retrieve its metadata.
- N+1 queries become very likely on list pages.
- More tables = more RLS policies = more maintenance.

_Option C — JSONB column (chosen):_  
One `metadata JSONB` column stores the type-specific fields for each item. The application layer enforces the per-type schema.

Chosen because:

- No NULL sprawl. Each row contains only the fields relevant to its type.
- No JOIN required to fetch metadata — it is part of the same row.
- New fields can be added to a type without a database migration.
- Supabase's free tier has no penalty for JSONB that wouldn't also apply to nullable columns.
- Querying specific JSONB fields (e.g. `metadata->>'director'`) is efficient for the column selectivity of our queries.

**Trade-off accepted:** The database does not enforce the shape of `metadata`. The TypeScript types and application layer are responsible for ensuring the correct keys are set. This is acceptable because the four media types are well-defined and static.

---

### 6.2 Why a separate `consumption_records` table

**The decision:** Tracking which users have consumed an item uses a dedicated `consumption_records` table rather than an array column on `media_items`.

**The alternative:** Store `consumed_by UUID[]` on `media_items` as an array of user IDs.

Rejected because:

- Arrays on PostgreSQL do not support foreign key constraints — referential integrity cannot be enforced.
- Adding a per-user note to an array entry is not possible without denormalising further.
- Querying "has user X consumed item Y?" with an array requires `= ANY(consumed_by)`, which is harder to index and optimize than a simple indexed lookup on a junction table row.
- The `consumption_records` table can be extended in future (e.g. adding a rating, a watched-on date precision) without touching the items table.

Current UI linkage:

- A member's own status (in `item_statuses`) and their consumption are intentionally linked. Setting your status to `completed` marks you consumed; setting it away from `completed` — to Planned, In progress or Not interested — removes your consumption row. Other members' rows are never touched.

---

### 6.3 Why `profiles` is separate from `auth.users`

**The decision:** User profile data (specifically the `nickname`) is stored in a public `profiles` table, not directly on `auth.users`.

**Why:** `auth.users` is managed by Supabase internally and exists in the `auth` schema, which is not directly accessible via PostgREST (the Supabase API layer). Storing public profile data in a public schema table allows:

- Other authenticated users to read nicknames for display purposes.
- RLS policies to control read access without touching Supabase internals.
- Profile data to be queried with Supabase's `.from('profiles')` syntax like any other table.

The `profiles.id` column is a foreign key to `auth.users.id`, maintaining a strict 1:1 relationship.

---

### 6.4 Why `item_status` is type-agnostic, not six per-type values

**The original system** used six string values: `Plan to Watch`, `Watching`, `Watched`, `Plan to Read`, `Reading`, `Read`.

**The problem:** These six values encode both the progress state and the media type in the same field. "Plan to Watch" and "Plan to Read" are semantically identical — the verb changes only because of the media type. This coupling makes filtering and querying awkward.

**The new design:** Three enum values (`plan_to_consume`, `consuming`, `completed`) represent the pure progress state, plus `not_interested` for opting out entirely, and the UI shows them with **one uniform vocabulary for every media type**: Planned / In progress / Completed / Not interested. The same labels appear in the filter pills, the status dropdowns and the read-only badges — no per-type verb variants anywhere.

```typescript
function getStatusLabel(status: ItemStatus): string {
  switch (status) {
    case "plan_to_consume": return "Planned";
    case "consuming":       return "In progress";
    case "completed":       return "Completed";
    case "not_interested":  return "Not interested";
  }
}
```

This makes filtering by status work correctly across all types with a single condition, and keeps the vocabulary identical everywhere in the app.

**Why `not_interested` is an enum value and not a separate table:** it answers the same question as the other three ("where does this member stand on this item?"), it is mutually exclusive with them, and it lives under the same per-member RLS. A separate "skips" table would duplicate `item_statuses` row for row and let a member be both "completed" and "skipped" at once. The one thing it does differently — removing its owner from the "everyone completed" quorum — is a UI rule, not a schema one.

---

### 6.5 Why `added_by` is immutable

**The decision:** The `added_by` column on `media_items` is set once on insert (to `auth.uid()`) and is protected by an RLS `WITH CHECK` condition that prevents any `UPDATE` from changing it.

**Why this matters:** Without this protection, a malicious or buggy client could claim ownership of an item they did not add, or strip attribution from items added by someone else. Immutability at the database level means this protection holds even if:

- A client calls the PostgREST API directly with a crafted `PATCH` request.
- A future developer forgets to exclude the `added_by` field from an edit form.
- A Supabase dashboard operator runs a manual UPDATE query as the authenticated user.

The exact RLS `WITH CHECK` clause is:

```sql
WITH CHECK (
  public.is_group_member(group_id, auth.uid())
  AND added_by = (SELECT m.added_by FROM public.media_items m WHERE m.id = media_items.id)
)
```

This compares the proposed `added_by` value against the existing value in the database — they must be equal for the update to succeed. The subquery **must be aliased** (`m`): the target table is referenced unaliased inside the policy, so `media_items.id` resolves to the row being written, while `m` scans the current (pre-update) snapshot to fetch the OLD `added_by`. Writing it as `SELECT added_by FROM public.media_items WHERE id = media_items.id` self-references the inner scan (`id = id`, always true) and does **not** compare against the old value — that was the pre-2026-07-23 bug fixed in [SUPABASE_SETUP.md §12](SUPABASE_SETUP.md#12-migration--rls-hardening). Service role operations bypass RLS entirely and can still rewrite `added_by` for administrative purposes.

---

### 6.6 Why joining requires an approved request

**The decision:** Nobody can add themselves to a group. For **both** public and private groups, a user submits an access request (`group_join_requests`), the owner is notified, and membership is created only when the owner approves. Visibility (`public`/`private`) controls discoverability and whether non-members can read content — it does not change how membership is granted.

**The flow:**

```
user clicks "Request to join"
        │
        ▼
request_group_access(group_id)          ── creates/re-opens a 'pending' row
        │
        ▼
owner sees the request (notification bell, group settings)
        │
        ├── approve_join_request(id) ──► group_members row created,
        │                                request marked 'approved'
        └── decline_join_request(id) ──► request marked 'declined'
                                          (requester may ask again)
```

**Per-visibility behaviour for a non-member:**

| Situation                          | `public` group                          | `private` group                                  |
| ---------------------------------- | ---------------------------------------- | ------------------------------------------------ |
| Listed on Discover                 | ✅                                       | ✗                                                |
| Opens the group link               | Read-only view of the content            | Blocked page: group name + "request access" only |
| Sees items / members / records     | ✅ (read-only)                           | ✗                                                |
| Becomes a member                   | Request → owner approval                 | Request → owner approval                         |

**Why all mutations are `SECURITY DEFINER` RPCs instead of RLS policies:**

- Approving a request must atomically write to **two** tables (`group_members` insert + `group_join_requests` update). RLS policies cannot express a cross-table transaction; a function can.
- The plan-limit check (`can_join_group`) must run against the **requester's** subscription at approval time, not against the caller. A `WITH CHECK` clause only sees `auth.uid()` — the owner — so the check belongs in the function.
- One row per (group, user) with a re-openable `declined` state requires upsert logic (`ON CONFLICT ... DO UPDATE ... WHERE status <> 'pending'`) that would otherwise need both an INSERT and an UPDATE policy agreeing with each other.

**Why private group metadata is readable by all authenticated users:** the `groups` SELECT policy is `USING (true)`. This is deliberate — a private group's shared link must render a blocked page showing the group's *name* and a request button. Only metadata (name, description, visibility, owner) is exposed; `group_members`, `media_items`, and `consumption_records` all keep member-only policies for private groups. Treat private group names/descriptions accordingly: they are visible to anyone with an account who has the link.

**Join-request notifications are derived, not stored** (everything else in the bell is in `notifications`, § 3.10). The owner's notification bell is simply a query for `status = 'pending'` requests on groups they own; the requester's "pending / declined" states come from their own rows. The requester's **"accepted" notification** ("X accepted you, you're now part of the group") is likewise derived — a query for the requester's own rows with `status = 'approved'` and `resolved_at` within a recent time window (14 days), with `resolved_by` joined for the approver's nickname. Because there is no read/unread bookkeeping, the time window is what keeps the accepted list from growing forever. No extra writes, nothing to get out of sync.

---

### 6.7 Why an optional external identification layer

**The decision:** Each media item may carry a nullable `external_id` (plus
`external_source` and `external_url`) referencing a stable id from a trusted
external provider — TMDB for movies/TV, Open Library for books, RAWG for video
games. The value is **namespaced** (e.g. `tmdb:movie:693134`) so it is unique
across providers and **identical across all groups** for the same real-world work.

**Why not change the ownership model:** The app stays fully group-centric. Every
item still owns its internal `id` (UUID) and belongs to exactly one group. The
external layer is purely additive and optional — it links items that refer to the
same work without merging or de-duplicating any group's local rows.

**Why namespaced columns instead of just a number:** A bare provider id (e.g.
`693134`) is not globally unique — TMDB and RAWG ids can collide. Namespacing makes
one string self-describing and collision-free, which is exactly what future global
analytics need (`GROUP BY external_id`).

**Why separate columns instead of inside `metadata` JSONB:** identity is
cross-cutting and must be indexable for future global-discovery features, so it
earns real columns and an index. `metadata` stays the per-type display bag (now
*populated from* the provider when an item is linked, instead of only by hand).

**Why nullable / manual still works:** if no external match exists (or the provider
is unreachable), the user adds a manual entry exactly as before. All three columns
stay `NULL`, no external links render, and identical manual entries in different
groups remain independent and unlinked.

**Why not part of the `added_by` immutability rule:** unlike attribution, the
external link is correctable — a member can link a previously manual item, or unlink
a mis-linked one, from the edit dialog. It is an ordinary editable field. Normalized
provider abstraction and the search/autocomplete flow live in `lib/providers/` and
`app/api/external-search/`.

---

### 6.8 Why comments are a separate table

**The decision:** Discussion on a media item lives in a dedicated `comments` table keyed by `media_item_id`, not in a column on `media_items` and not in `consumption_records`.

**Why not a column on `media_items`:** A `JSONB[]` or text column on the item would have no per-comment identity, no per-comment author FK, no per-comment timestamps, and no way to apply row-level permissions to a single comment (edit/delete your own). Threaded discussion is inherently 1:many — one item, many comments by many people — which is a child table, not a field.

**Why not reuse `consumption_records.note`:** the `note` is **private** (one per user/item, the author's own reminder). A comment is **shared** — every member, and any viewer of a public group, reads it. Different audience, different cardinality (many comments per item), different lifecycle. Overloading `note` would conflate the two.

**Why the name is not stored:** `comments` stores only `author_id` (FK to `profiles`). The display name comes from a join to `profiles.nickname`, identical to how `media_items.added_by` is resolved. Storing the nickname inline would duplicate data and go stale if a user renames. "The id and name of who made the comment" = `author_id` + the joined `nickname`.

**Read access is inherited from the item, not stored on the comment:** the RLS SELECT policy walks `comment → media_items → groups` and allows a read when the group is public **or** the reader is a member — the exact same rule as `consumption_records`. So "other members of the group, or anyone who can read the group's content" get comments for free, with no per-comment visibility flag to keep in sync.

**Writing requires membership; moderation is owner-or-author:** only group members can post (non-members viewing a public group stay read-only). A comment can be edited only by its author, and deleted by its author **or** the group owner (basic moderation) — mirroring the `media_items` delete rule.

---

### 6.9 Why status is per-member

**The decision:** An item's progress status lives in the `item_statuses` table, one row per (item, user) — not on the shared `media_items` row.

**The problem with the old design:** `media_items.status` was a single shared field that any member could update. When one member marked *Dune* as completed, it flipped to "Completed" for the entire group — even for members who hadn't started it. Status is inherently personal progress, but the schema stored it as group state, so members constantly overwrote each other.

**Why a dedicated join table (and not the alternatives):**

- *A `status` column on `consumption_records`* was rejected because a consumption row's existence **means** "completed" — the UI and the `Consumed By` list depend on that. Planned/in-progress states would force rows whose presence no longer means anything, breaking that invariant and all existing queries.
- *An array/JSONB map on `media_items`* was rejected for the same reasons as `consumed_by UUID[]` (§ 6.2): no FK integrity, no per-entry timestamps, unindexable lookups, and RLS could not restrict writes to one member's entry — any member could still clobber everyone's status in a single UPDATE.
- *A join table* gives each status its own row, FK integrity, an `updated_at` audit trail, and — decisively — **row-level security**: `user_id = auth.uid()` on writes makes "you can only change your own status" a database guarantee instead of a UI convention.

**Why a missing row means `plan_to_consume`:** every member has a status for every item in their groups; materialising all of them would mean `members × items` rows that are almost all "Planned". Treating absence as the default keeps the table proportional to actual activity and makes new items and new members correct with zero writes.

**What stayed shared:** everything else on `media_items` (title, type, tags, metadata, external link) is still one row co-edited by the whole group, and `consumption_records` still records who finished what. The "everyone completed" star is derived in the UI: an item earns it when every **current** `group_members` row has a matching completion.

---

### 6.10 Why artwork is linked, not stored

**The decision:** `media_items.image_url` holds a **URL on the provider's image CDN**. The app never downloads a poster and never writes it to Supabase Storage.

**The alternative:** copy each poster into a Storage bucket on insert and serve our own copy.

**Why linking wins here:**

| | Link (chosen) | Copy into Storage |
| --- | --- | --- |
| Cost | Zero bytes stored, zero egress — the viewer's browser fetches from TMDB/Open Library/RAWG | Every item consumes the 1 GB free bucket and its egress budget, for a catalogue that only grows |
| Work on add | None — the poster is **already in the search payload** the app fetches to fill the title and metadata | Download + upload + failure handling inside the add flow, which must never block adding an item |
| Rights | The providers publish these files precisely to be embedded, and ask for attribution rather than rehosting | Rehosting is the part their terms do not invite |
| Freshness | A re-mastered poster updates itself | Our copy is frozen at add time |
| Failure mode | A dead link degrades to the type glyph in `MediaPoster` | A failed upload leaves an item half-created |

**What it costs us:** link rot (the provider moves or removes a file) and dependence on their CDN being reachable. Both are absorbed in the UI rather than in the schema: `MediaPoster` always paints the media-type glyph underneath, so a missing, slow or broken image reads as "movie"/"book" instead of a hole, and the artwork can be re-fetched on demand from the edit dialog.

**Why the host allowlist:** any member of a group can `UPDATE media_items`, so an unconstrained URL column would let one member point every other member's browser at a server of their choosing — IP logging, tracking pixels, or simply junk. The `image_url_provider_host` CHECK restricts the column to the three provider image hosts, and `safeImageUrl()` in `lib/utils.ts` applies the same rule when writing and when rendering. **The two must be kept in sync**; adding a provider means changing both. The practical consequence is deliberate: a manual (unlinked) item cannot carry a pasted image from an arbitrary host.

**Sizes are chosen in the URL,** at the size the list actually renders — `w185` for TMDB, `-M` for Open Library covers, `resize/420/-/` for RAWG's full-bleed key art. A bigger surface later only needs the size segment swapped in the stored URL; no re-fetch and no migration.

---

### 6.11 Why the item sheet caches instead of storing

**The decision:** clicking an item opens a sheet that shows a synopsis, the world's score, the billed cast and a handful of provider facts. **None of it is written to `media_items`.** It is read on demand from the provider and cached in three places, none of which is our database.

**The alternative:** fetch it once when the item is created (or on first open) and keep it in `metadata`, the way we already keep the director and the runtime.

**Why caching wins here:**

| | Cache (chosen) | Store in `metadata` |
| --- | --- | --- |
| Cost per archive page load | Zero — the list query never carries a synopsis | A 500-word overview **per item**, in every list payload, on every visit, for a page that draws rows |
| Freshness | A re-written synopsis or a moved score arrives within a day | Frozen at whatever the provider said the day the item was added |
| Provider calls | ≈1 per title per day, **for everybody** (see below) | 1 per title ever — the only column where storing wins |
| Schema | None | A JSONB blob that has to be versioned, migrated and kept out of the list `select` |

**The three layers, cheapest first** (`hooks/useItemStory.ts`, `lib/providers/story.ts`, `app/api/item-story/route.ts`):

1. **The tab's memory** — a module-level `Map`. Re-opening the same item in the same session is free, and two components asking at the same moment share one request.
2. **`localStorage`, 7 days** — survives reloads and later visits, capped at 120 entries and pruned oldest-first, with every read and write wrapped so a browser that refuses storage simply falls back to layer 1. It was a month until availability (§ 6.11.1) joined the story; a stale synopsis is harmless, a stale "it's on Netflix" is not.
3. **Next's fetch cache, 24 hours** — on the server, and therefore **shared between users**: the first friend to open a title that day pays the provider call and the rest of the group is served from it. This is the layer that makes the feature safe on a free tier.

**The free tiers this has to live inside:**

| Provider | Free allowance | What we spend |
| --- | --- | --- |
| TMDB | No daily cap; rate-limited per second. Attribution required | 1 call per movie/series per day, worldwide |
| RAWG | **20,000 requests per month** — the binding constraint | 2 calls per game per day (game + stores) |
| Open Library | No key, no published cap; asks for a descriptive User-Agent | 2 calls per book per day (work + editions) |

A 200-title archive opened daily by six friends costs at most ~200 upstream calls a month, because the day cache collapses the six into one. The API route additionally refuses more than 40 story reads a minute from one account, so a loop cannot spend the quota on everyone's behalf.

**Artwork is never re-fetched.** The poster is the link the item already carries (§ 6.10), and the sheet asks the CDN for a *larger size of the same file* by rewriting the size segment (`w185` → `w500`, `-M` → `-L`, `resize/420` → `resize/640`) — one image, once, then the browser's own year-long cache. The blurred wash behind the sheet is the **same URL the row was already showing**, so it costs nothing at all.

**What it costs us:** an item whose provider is unreachable shows no synopsis. That is why everything above the fold — the title, the credits, the tags, who has finished it, what they said — comes from our own row and is on screen before the network is touched at all.

#### 6.11.1 Where you can actually get it

**The decision:** the story carries a `where` list — the services, rentals and stores that have the title — alongside `where_country` and `where_source`. Like the rest of the story it is **read on demand and never stored**, and for a stronger reason than the synopsis: a catalogue is the one fact about a title that changes without the title changing. A `where` written into `metadata` in March is a lie in June, and a confident one.

**Where it comes from, per medium:**

| Medium | Source | Cost | Link goes to |
| --- | --- | --- | --- |
| Film / series | TMDB's `watch/providers` (JustWatch data), country `IT` | **Zero extra calls** — it rides along on the `append_to_response` the story already sends | The service's **own search**, title pre-typed (`lib/providers/watchLinks.ts`), or the JustWatch page when that service's search URL is not one we could verify |
| Game | RAWG's `/games/{id}/stores` | One extra call, issued in parallel with the game read so it adds no latency | The **actual store product page** — Steam, PlayStation Store, Xbox, GOG, Epic |
| Book | — | — | Open Library exposes only Internet Archive lending; not wired up |

**Why a search link and not the film's page.** Nobody gives away per-service deep links: TMDB publishes none, and the APIs that do (Watchmode, Streaming Availability) are separate keys with their own quotas. The nearest honest thing is the service's own search with the title already in it — you land inside the app you were going to open anyway, one keypress from the film. `watchLinks.ts` holds those URL templates, **each one checked by hand against the live site**; a service whose search URL could not be verified (Disney+, NOW, Sky Go, Timvision, Mediaset Infinity, HBO Max — all of them 404 an unauthenticated search or drop the query on the way to their homepage) is deliberately absent from the map and falls back to the JustWatch page. `WhereEntry.via` records which of the two a chip got, and the sheet says so on hover. **A wrong link is worse than no link, because it looks like it worked.**

**The title we search for is the original one** (TMDB's `title`/`name`), not the Italian release title. TMDB can hand us both for free on the same request, but local titles carry subtitles no catalogue indexes — *Breaking Bad - Reazioni collaterali* finds nothing where *Breaking Bad* finds the show — while streaming search boxes match original titles routinely. If testing shows otherwise, `append_to_response=alternative_titles` is one word away.

**One country, not the viewer's.** `AVAILABILITY_COUNTRY` in `lib/providers/story.ts` is a constant (`IT`). An archive belongs to a group, and a group watches together; making availability per-user would fragment every cache layer by locale for people who share a sofa. Game store pages are worldwide, so the game path sets no `where_country` rather than claiming one it did not filter by.

**Absent ≠ nowhere.** When a provider says nothing the row is not rendered at all. An empty "Where to watch" heading reads as *nowhere*, which is a far stronger claim than "we were not told".

### 6.12 Where a verdict lives

**The decision:** the 1–5 `rating` is stored on the member's `item_statuses` row; the `note` (up to 500 chars) stays on their `consumption_records` row. Anything said from the popup that opens on finishing a title is an ordinary row in `comments`.

**Why the rating is on the status row:** it is one row per (item, member) that no change of status ever deletes. A completion is deleted when a title goes back to Planned, and until 2026-12-26 it took the rating with it. What you thought of a film does not change because you want to see it again. The policies were already the right ones: a member may write only their own row, and the whole group may read it.

**The consequence to know about:** un-marking something as finished still deletes the completion, and takes the note with it. The rating and the comments stay.

**Ratings degrade, they do not break.** The client asks for `rating`, and if the column is not there yet it remembers that for the session and re-reads without it, and nobody is offered stars. Running the migration turns them on with no deploy.

**What the stars are for.** Finishing a title opens `FinishedDialog`, which asks for them once and never insists. "Recommended for this group" is then drawn from them (`tasteOf` in `lib/home.ts`): the titles the group rated highest lead, disliked ones suggest nothing, and unrated ones count as they always did.

---

### 6.13 Why a move is an insert-and-delete, not an UPDATE

**The decision:** an item can be sent from one archive to another in two ways, and both land the destination the same way — as a **new** `media_items` row, `added_by` = the sender, carrying nothing but that sender's own progress.

| Verb | Writes | Origin row | Item `id` | `added_by` |
| ---- | ------ | ---------- | --------- | ---------- |
| **Copy** | `INSERT` into the destination | untouched | new | the sender |
| **Move** | `INSERT` into the destination, **then** `DELETE` the origin row | gone | new | the sender |

**Why the obvious implementation is wrong.** A move looks like one write — `UPDATE media_items SET group_id = <destination>` — and that write is even permitted: the UPDATE policy checks `is_group_member(group_id, auth.uid())` in `USING` against the old row and in `WITH CHECK` against the new one, so it succeeds exactly for someone who belongs to both archives. It is still the wrong write, for two reasons:

1. **`added_by` must become the sender.** The person who first added the title may not be a member of the destination at all; their nickname on that row would be a name nobody there can place, and the archive would be crediting an item to someone who never put it in front of that group. RLS pins `added_by` on UPDATE by design (§ 6.5), so an UPDATE-based move *cannot* reassign it — the constraint is doing its job, and it rules the approach out rather than merely inconveniencing it.
2. **The conversation would come along.** Comments, `consumption_records` notes and ratings, and every member's `item_statuses` row all hang off the item's `id`. Keeping the id means keeping all of it, so a note written by someone who is only in the *origin* group would become readable by the *destination* group and stop being readable by its own author. A comment is speech addressed to the room it was said in.

Deleting the origin row solves the second point for free: the cascade takes the old comments, notes, ratings and statuses with it.

**What the sender's own progress means.** `item_statuses` carries the personal one, and `completed` additionally needs a bare `consumption_records` row — that is what the rest of the group reads as "they finished this" (see `hooks/useItemStatus`). Both are written for the sender on arrival when they had got somewhere with it; `note` and `rating` on that row are left NULL, because those are speech and speech does not travel.

**Order is the safety.** The insert lands before the original is touched. A failed arrival therefore destroys nothing — everything is still exactly where it was. The reverse order would mean a failed arrival had already deleted the only surviving copy along with its whole history. If the *delete* fails the items exist in both archives, which the UI reports in words rather than hiding, because it is a state one press can fix.

**Undo costs nothing.** Both writes are deferred behind the toast's undo window (§ the same bargain as a delete, `hooks/useItemDelete`). Press Undo and neither write ever ran.

**Two consequences to know about:**

- **Deep links to a moved item break.** `?item=<id>` names a row that no longer exists; the archive drops the parameter rather than leaving a dead one (see `GroupMediaSection`). Copies and moves both produce a new id, so a link sent before the move points at the old entry, not the new one.
- **The origin group is told it was deleted.** The `BEFORE DELETE` trigger `notify_item_deleted()` fires on the move's second write, so the other members get an `item_deleted` notification rather than an "it moved" one. That is truthful about the effect on *their* archive but not about the cause. Distinguishing the two would need a new `notifications.type` value (`item_moved`) past the `notification_type_valid` CHECK and a flag the trigger can read — a migration, not a frontend change.

**Duplicates never travel.** Before anything is written, the destination is read and matched against the selection on `external_id` when there is one (identical across groups for the same work — § 3.5) and on the import rule (`title` + `type`, see `lib/groupArchive.ts`) when there is not. A match stays where it is under *both* verbs: copying it would put the same work twice in the destination, and moving it would do that *and* empty the origin.

---

## 7. Row Level Security Matrix

For each table and operation, this matrix shows what is permitted for each actor type.

**Actor types:**

- **Anon** — Unauthenticated request (no session)
- **Auth / Non-member** — Authenticated user, not a member of the relevant group
- **Member** — Authenticated user who is a member of the group
- **Owner** — Authenticated user who owns the group (also a member in `group_members`)
- **Item creator** — Authenticated user who created the specific `media_items` row
- **Record owner** — Authenticated user who created the specific `consumption_records` row
- **Service role** — Server-side admin operation using `SUPABASE_SERVICE_ROLE_KEY`

### `profiles`

| Operation | Anon | Auth / Non-member          | Member        | Owner         | Service role |
| --------- | ---- | -------------------------- | ------------- | ------------- | ------------ |
| SELECT    | ✗    | ✅ (any profile)           | ✅            | ✅            | ✅           |
| INSERT    | ✗    | ✅ (own only, via trigger) | ✅            | ✅            | ✅           |
| UPDATE    | ✗    | ✅ (own only)              | ✅ (own only) | ✅ (own only) | ✅           |
| DELETE    | ✗    | ✗                          | ✗             | ✗             | ✅           |

### `subscriptions`

| Operation | Anon | Auth             | Service role |
| --------- | ---- | ---------------- | ------------ |
| SELECT    | ✗    | ✅ (own only)    | ✅           |
| INSERT    | ✗    | ✗ (trigger only) | ✅           |
| UPDATE    | ✗    | ✗                | ✅           |
| DELETE    | ✗    | ✗                | ✅           |

### `groups`

| Operation | Anon | Auth / Non-member      | Member                 | Owner                  | Service role |
| --------- | ---- | ---------------------- | ---------------------- | ---------------------- | ------------ |
| SELECT    | ✗    | ✅ (metadata, any group) | ✅                   | ✅                     | ✅           |
| INSERT    | ✗    | ✅ (within plan limit) | ✅ (within plan limit) | ✅ (within plan limit) | ✅           |
| UPDATE    | ✗    | ✗                      | ✗                      | ✅                     | ✅           |
| DELETE    | ✗    | ✗                      | ✗                      | ✅                     | ✅           |

> Group **metadata** (name, description, visibility, owner) is readable by any authenticated user — even for private groups — so a shared link can render the blocked page. Group **content** stays protected by the policies on `group_members`, `media_items`, and `consumption_records`. See § 6.6.

### `group_members`

| Operation              | Anon | Auth / Non-member | Member       | Owner              | Service role |
| ---------------------- | ---- | ----------------- | ------------ | ------------------ | ------------ |
| SELECT (public group)  | ✗    | ✅                | ✅           | ✅                 | ✅           |
| SELECT (private group) | ✗    | ✗                 | ✅           | ✅                 | ✅           |
| INSERT                 | ✗    | ✗ (RPC only)      | ✗ (RPC only) | ✗ (RPC only)       | ✅           |
| UPDATE (roles)         | ✗    | ✗                 | ✗            | ✅ (own group)     | ✅           |
| DELETE (self-leave)    | ✗    | —                 | ✅ (own row) | ✗ (delete group instead) | ✅     |
| DELETE (remove member) | ✗    | ✗                 | ✗            | ✅ (others only)   | ✅           |

> There is **no INSERT policy** on `group_members`. Rows are created only by the `handle_new_group()` trigger (owner on creation) and the `approve_join_request()` function (approved requester) — both `SECURITY DEFINER`.
>
> The owner/self checks use the `is_group_owner(group_id, …)` helper so they scope to **this** group. A group owner **cannot** delete their own membership row (it would orphan the group) — the UI offers owners "Delete group", never "Leave". See [SUPABASE_SETUP.md §12](SUPABASE_SETUP.md#12-migration--rls-hardening).

### `group_join_requests`

| Operation | Anon | Auth / Non-member            | Requester               | Group owner                  | Service role |
| --------- | ---- | ---------------------------- | ----------------------- | ---------------------------- | ------------ |
| SELECT    | ✗    | ✗                            | ✅ (own requests)       | ✅ (requests for own groups) | ✅           |
| INSERT    | ✗    | via `request_group_access()` | —                       | —                            | ✅           |
| UPDATE    | ✗    | ✗                            | ✗                       | via `approve/decline` RPCs   | ✅           |
| DELETE    | ✗    | ✗                            | via `cancel_join_request()` | ✗                        | ✅           |

### `media_items`

| Operation               | Anon | Auth / Non-member | Member | Owner | Item creator | Service role |
| ----------------------- | ---- | ----------------- | ------ | ----- | ------------ | ------------ |
| SELECT (public group)   | ✗    | ✅ (read-only)    | ✅     | ✅    | ✅           | ✅           |
| SELECT (private group)  | ✗    | ✗                 | ✅     | ✅    | ✅           | ✅           |
| INSERT                  | ✗    | ✗                 | ✅     | ✅    | ✅           | ✅           |
| UPDATE (excl. added_by) | ✗    | ✗                 | ✅     | ✅    | ✅           | ✅           |
| UPDATE (added_by)       | ✗    | ✗                 | ✗      | ✗     | ✗            | ✅           |
| DELETE                  | ✗    | ✗                 | ✅     | ✅    | ✅           | ✅           |

> INSERT/UPDATE/DELETE scope to **this** group via `is_group_member(group_id, …)` / `is_group_owner(group_id, …)`. "Member" and "Owner" columns mean a member/owner **of the item's group** — a member or owner of some _other_ group has no rights here. See [SUPABASE_SETUP.md §12](SUPABASE_SETUP.md#12-migration--rls-hardening).
>
> **DELETE (2026-07-23):** any **member** of the group may delete a shared item — not only its creator or the owner. Each delete notifies the other members via the `notifications` table (a `BEFORE DELETE` trigger); see [SUPABASE_SETUP.md §14](SUPABASE_SETUP.md#14-migration--item-delete-notifications). `added_by` is still immutable on UPDATE.

### `consumption_records`

| Operation              | Anon | Auth / Non-member | Member        | Owner         | Record owner | Service role |
| ---------------------- | ---- | ----------------- | ------------- | ------------- | ------------ | ------------ |
| SELECT (public group)  | ✗    | ✅                | ✅            | ✅            | ✅           | ✅           |
| SELECT (private group) | ✗    | ✗                 | ✅            | ✅            | ✅           | ✅           |
| INSERT (own record)    | ✗    | ✗                 | ✅            | ✅            | —            | ✅           |
| UPDATE (own record)    | ✗    | ✗                 | ✅ (own only) | ✅ (own only) | ✅           | ✅           |
| DELETE (own record)    | ✗    | ✗                 | ✅ (own only) | ✅ (own only) | ✅           | ✅           |

### `item_statuses`

- **Status owner** — Authenticated user whose `user_id` is on the specific `item_statuses` row.

| Operation              | Anon | Auth / Non-member | Member        | Owner         | Status owner | Service role |
| ---------------------- | ---- | ----------------- | ------------- | ------------- | ------------ | ------------ |
| SELECT (public group)  | ✗    | ✅                | ✅            | ✅            | ✅           | ✅           |
| SELECT (private group) | ✗    | ✗                 | ✅            | ✅            | ✅           | ✅           |
| INSERT (own status)    | ✗    | ✗                 | ✅            | ✅            | —            | ✅           |
| UPDATE (own status)    | ✗    | ✗                 | ✅ (own only) | ✅ (own only) | ✅           | ✅           |
| DELETE (own status)    | ✗    | ✗                 | ✅ (own only) | ✅ (own only) | ✅           | ✅           |

> Statuses are **readable group-wide** (same rule as `consumption_records`) but **writable only by their owner** — not even the group owner can change another member's status. `user_id = auth.uid()` is enforced on every write.

### `comments`

- **Author** — Authenticated user who wrote the specific `comments` row.

| Operation              | Anon | Auth / Non-member | Member        | Owner         | Author        | Service role |
| ---------------------- | ---- | ----------------- | ------------- | ------------- | ------------- | ------------ |
| SELECT (public group)  | ✗    | ✅ (read-only)    | ✅            | ✅            | ✅            | ✅           |
| SELECT (private group) | ✗    | ✗                 | ✅            | ✅            | ✅            | ✅           |
| INSERT (own comment)   | ✗    | ✗                 | ✅            | ✅            | —             | ✅           |
| UPDATE (own comment)   | ✗    | ✗                 | ✅ (own only) | ✅ (own only) | ✅            | ✅           |
| DELETE                 | ✗    | ✗                 | ✅ (own only) | ✅ (any in group) | ✅ (own)   | ✅           |

> `author_id` is set to `auth.uid()` on insert and cannot be reassigned on update (the UPDATE `WITH CHECK` requires `author_id = auth.uid()`). Delete is allowed for the comment's author or the group owner (moderation).

### `favourite_cinemas`

Private to its owner, on the profile page too: the cinemas you go to say where you live. Read, insert and delete are limited to `user_id = auth.uid()`; nobody updates a row. At most 30 per member (trigger). Script: `docs/migrations/2026-12-26_favourite_cinemas.sql`.

### `favourite_people`

The same rules as `favourite_cinemas`, at most 200 per member.

### `nudges`

Read by the recipient, and by the sender once accepted or done. Written by nobody directly, see § 3.11.

### `allowed_emails`, `api_usage`

No policies: only the service role.

### `notifications`

- **Recipient** — Authenticated user whose `user_id` is on the specific `notifications` row.

| Operation | Anon | Auth / Non-recipient | Recipient     | Service role |
| --------- | ---- | -------------------- | ------------- | ------------ |
| SELECT    | ✗    | ✗                    | ✅ (own only) | ✅           |
| INSERT    | ✗    | ✗ (trigger only)     | ✗ (trigger only) | ✅        |
| UPDATE    | ✗    | ✗                    | ✅ (own only, mark read) | ✅ |
| DELETE    | ✗    | ✗                    | ✅ (own only, dismiss)   | ✅ |

> There is **no INSERT policy**: rows are written only by `SECURITY DEFINER` functions (§ 3.10), so notifications cannot be forged. Recipients read/mark-read/dismiss only their own. See [SUPABASE_SETUP.md §14](SUPABASE_SETUP.md#14-migration--item-delete-notifications).

---

## 8. Metadata Field Reference

The `metadata` JSONB column on `media_items` stores different fields depending on `type`. All fields are optional — the UI shows fields as empty when not provided, and the database stores `{}` as the default.

### People fields (`director`, `creator`, `author`, `developer`)

A work can credit several people (co-directed films, co-authored books, co-developed games). All of them live in **one comma-separated string** under the existing singular key — `"director": "Joel Coen, Ethan Coen"` — capped at three names. A parallel `<key>_urls` array holds each name's external page in the same order (`""` when that person has no page); the legacy singular `<key>_url` written before multi-person support is still read as the first name's page.

Why a string and not an array: export/import (§ `friend-archive-group`), tag search and every row written before the change keep working untouched, and the value is directly usable as the form field. Always read/write these keys through `getPeople()` / `peopleFields()` in `lib/utils.ts`.

People are also **hidden tags**: `getSearchTags()` includes every credited name so items are searchable and filterable by person, while `getVisibleTags()` leaves them out — the names already show under the title, so repeating them as chips would be duplication.

### `movie`

```typescript
interface MovieMetadata {
  director?: string; // e.g. "Denis Villeneuve" — or "Joel Coen, Ethan Coen"
  director_urls?: string[]; // one external page per name, same order
  release_year?: number; // e.g. 2021 (integer)
  duration_minutes?: number; // e.g. 155 (integer)
}
```

Example:

```json
{
  "director": "Denis Villeneuve",
  "release_year": 2021,
  "duration_minutes": 155
}
```

### `tv_series`

```typescript
interface TvSeriesMetadata {
  creator?: string; // e.g. "Christopher Storer" (comma-separated for several)
  creator_urls?: string[]; // one external page per name, same order
  release_year?: number; // e.g. 2022 (integer, year of first episode)
  seasons?: number; // e.g. 3 (integer)
  platform?: string; // e.g. "Hulu", "Netflix", "Apple TV+"
}
```

Example:

```json
{
  "creator": "Christopher Storer",
  "release_year": 2022,
  "seasons": 3,
  "platform": "Hulu"
}
```

### `book`

```typescript
interface BookMetadata {
  author?: string; // e.g. "Andy Weir" (comma-separated for several)
  author_urls?: string[]; // one external page per name, same order
  publication_year?: number; // e.g. 2021 (integer)
  publisher?: string; // e.g. "Ballantine Books"
}
```

Example:

```json
{
  "author": "Andy Weir",
  "publication_year": 2021,
  "publisher": "Ballantine Books"
}
```

### `video_game`

```typescript
interface VideoGameMetadata {
  developer?: string; // e.g. "FromSoftware" (comma-separated for several)
  developer_urls?: string[]; // one external page per name, same order
  publisher?: string; // e.g. "Bandai Namco"
  release_year?: number; // e.g. 2022 (integer)
  platforms?: string[]; // e.g. ["PC", "PS5", "Xbox Series X"]
}
```

Example:

```json
{
  "developer": "FromSoftware",
  "publisher": "Bandai Namco",
  "release_year": 2022,
  "platforms": ["PC", "PS5", "Xbox Series X"]
}
```

### TypeScript Union

In `types/index.ts`, the metadata types are expressed as a discriminated union:

```typescript
export type MovieMetadata = {
  director?: string;
  director_urls?: string[];
  release_year?: number;
  duration_minutes?: number;
};

export type TvSeriesMetadata = {
  creator?: string;
  creator_urls?: string[];
  release_year?: number;
  seasons?: number;
  platform?: string;
};

export type BookMetadata = {
  author?: string;
  author_urls?: string[];
  publication_year?: number;
  publisher?: string;
};

export type VideoGameMetadata = {
  developer?: string;
  developer_urls?: string[];
  publisher?: string;
  release_year?: number;
  platforms?: string[];
};

export type MediaMetadata =
  | MovieMetadata
  | TvSeriesMetadata
  | BookMetadata
  | VideoGameMetadata;
```

When reading `metadata` from Supabase, cast it to the appropriate type based on the item's `type` field.
