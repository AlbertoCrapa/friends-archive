# Supabase Setup Guide

This document is the complete, authoritative guide to configuring Supabase for The Friends Archive from scratch. A developer who has never seen this project before should be able to follow this guide and arrive at a fully configured, production-ready backend.

---

## Table of Contents

1. [Create the Supabase Project](#1-create-the-supabase-project)
2. [Environment Variables](#2-environment-variables)
3. [Database Migrations](#3-database-migrations)
   - [Step 1 — Enum Types](#step-1--enum-types)
   - [Step 2 — Core Tables](#step-2--core-tables)
   - [Step 3 — Indexes](#step-3--indexes)
   - [Step 4 — Functions and Triggers](#step-4--functions-and-triggers)
   - [Step 5 — Row Level Security](#step-5--row-level-security)
4. [Auth Configuration](#4-auth-configuration)
5. [Free Tier Optimisation](#5-free-tier-optimisation)
6. [Verifying the Setup](#6-verifying-the-setup)
7. [Migration — Request-to-Join Flow](#7-migration--request-to-join-flow)
8. [Migration — External Identification Layer](#8-migration--external-identification-layer)
9. [Migration — Comments](#9-migration--comments)
10. [Migration — Tags](#10-migration--tags)
11. [Migration — Per-Member Item Status](#11-migration--per-member-item-status)
12. [Migration — RLS Hardening](#12-migration--rls-hardening)
13. [Migration — Signup Email Allowlist](#13-migration--signup-email-allowlist)
14. [Migration — Item-Delete Notifications](#14-migration--item-delete-notifications)
15. [Migration — "Not Interested" Status](#15-migration--not-interested-status)
16. [Migration — Item Artwork](#16-migration--item-artwork)
17. [Later migrations, in order](#17-later-migrations-in-order)

---

## 1. Create the Supabase Project

1. Go to [https://supabase.com](https://supabase.com) and sign in or create an account.
2. Click **New project**.
3. Select your organisation (or create one).
4. Set **Name** to `friends-archive` (or any name you prefer — this is internal).
5. Set a strong **Database password** and save it in your password manager. You will not need it in code but you may need it for direct database access.
6. Select the **Region** closest to your primary user base.
7. Choose the **Free** plan unless you are setting up production.
8. Click **Create new project** and wait for provisioning (typically 1–2 minutes).

---

## 2. Environment Variables

Once the project is provisioned, navigate to **Project Settings → API** in the Supabase dashboard.

Create a `.env.local` file in the root of the Next.js project. This file must **never** be committed to version control — it is already in `.gitignore`.

```env
# .env.local

# ── Supabase ─────────────────────────────────────────────────────────────────

# Your Supabase project URL. Found in Project Settings → API → Project URL.
# This value is safe to expose to the browser.
NEXT_PUBLIC_SUPABASE_URL=https://xxxxxxxxxxxxxxxxxxxx.supabase.co

# The anon/public API key. Found in Project Settings → API → Project API keys → anon public.
# This value is safe to expose to the browser. It is restricted by RLS policies.
NEXT_PUBLIC_SUPABASE_ANON_KEY=eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9...

# The service role key. Found in Project Settings → API → Project API keys → service_role.
# THIS KEY BYPASSES ROW LEVEL SECURITY. Never expose it in client-side code or commit it.
# Used only in server-side scripts and administrative operations.
SUPABASE_SERVICE_ROLE_KEY=eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9...
```

### Variable Reference

| Variable                        | Where used                                                          | Exposed to browser        |
| ------------------------------- | ------------------------------------------------------------------- | ------------------------- |
| `NEXT_PUBLIC_SUPABASE_URL`      | `lib/supabase/client.ts`, `lib/supabase/server.ts`, `middleware.ts` | Yes (safe)                |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | `lib/supabase/client.ts`, `lib/supabase/server.ts`, `middleware.ts` | Yes (safe — RLS enforced) |
| `SUPABASE_SERVICE_ROLE_KEY`     | `/admin` and the API meter (`lib/supabase/service.ts`, `lib/usage/`) | **Never**                 |
| `ADMIN_EMAILS`                  | Who can open `/admin`, separated by commas                          | **Never**                 |
| `TMDB_API_KEY`, `RAWG_API_KEY`, `OMDB_API_KEY`, `GEMINI_API_KEY` | Optional outside services, see [API_USAGE.md](API_USAGE.md) | **Never** |
| `NEXT_PUBLIC_MAPBOX_TOKEN`      | Optional: maps and cinema search                                    | Yes (restrict it to your domains) |

---

## 3. Database Migrations

Run all SQL blocks below in order using the **Supabase SQL Editor** (Dashboard → SQL Editor → New query). Each block is idempotent where possible. Run them in the numbered sequence — later steps depend on types and tables created in earlier ones.

### How to Use the SQL Editor

If you have never used the Supabase SQL Editor before, here is exactly what to do for each step:

1. Open your project on [https://supabase.com/dashboard](https://supabase.com/dashboard) and click your project name.
2. In the left sidebar, click **SQL Editor** (it looks like a code icon `</>`).
3. Click **New query** in the top-left of the editor panel. A blank editor tab opens.
4. Copy the entire SQL block from the step below (including all comments — they are harmless).
5. Paste it into the editor.
6. Click the green **Run** button (or press `Cmd+Enter` on Mac / `Ctrl+Enter` on Windows).
7. Look at the bottom panel:
   - **"Success. No rows returned"** → the statement ran correctly. Move to the next step.
   - **"ERROR: ..."** → read the error message. The most common causes are listed below.
8. Repeat for each SQL block in order.

> **Tip:** You do not need to clear the editor between steps. You can open a fresh tab for each step by clicking **New query** again. This keeps a history of what you ran.

### Common Errors and How to Fix Them

| Error message                                                                       | Cause                                                                                   | Fix                                                      |
| ----------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------- | -------------------------------------------------------- |
| `type "media_type" already exists`                                                  | You ran Step 1 twice.                                                                   | Safe to ignore — the types already exist. Continue.      |
| `relation "profiles" already exists`                                                | You ran Step 2a twice.                                                                  | Safe to ignore. Continue.                                |
| `there is no unique constraint matching given keys for referenced table "profiles"` | You are running Step 2b (subscriptions) before Step 2a (profiles).                      | Run the steps in order.                                  |
| `syntax error at or near ...`                                                       | A copy-paste issue cut off part of the SQL.                                             | Re-copy the full block from this document and try again. |
| `permission denied for table auth.users`                                            | You are not using the SQL Editor — you may be trying to run this via the PostgREST API. | Use the Supabase dashboard SQL Editor, not the API.      |

---

### Step 1 — Enum Types

```sql
-- Media type: the four supported content categories.
-- IMPORTANT: 'movie' is the canonical value for cinema content.
-- The word 'film' or 'films' must never appear here or anywhere in the codebase.
CREATE TYPE media_type AS ENUM ('movie', 'tv_series', 'book', 'video_game');

-- Item status: PER-MEMBER progress state. Lives in the item_statuses table
-- (one row per item + user) — never on the shared media_items row. The UI
-- shows one uniform vocabulary for every media type:
-- Planned / In progress / Completed / Not interested.
-- 'not_interested' is a personal opt-out: the item reads greyed out for that
-- member alone, and they are skipped by the "everyone completed" marker.
CREATE TYPE item_status AS ENUM ('plan_to_consume', 'consuming', 'completed', 'not_interested');

-- Group visibility: determines discoverability.
CREATE TYPE group_visibility AS ENUM ('public', 'private');

-- Group member role: exactly two roles, no intermediate moderator level.
CREATE TYPE group_role AS ENUM ('owner', 'member');

-- Join request lifecycle: membership in any group (public or private) is
-- granted only when the owner approves a pending request.
CREATE TYPE join_request_status AS ENUM ('pending', 'approved', 'declined');

-- Subscription plan: the three tiers of the application.
CREATE TYPE subscription_plan AS ENUM ('free', 'premium', 'enterprise');

-- Subscription status: lifecycle state of a subscription record.
CREATE TYPE subscription_status AS ENUM ('active', 'cancelled', 'expired', 'trialing');
```

**Expected result:** `Success. No rows returned` — 7 times, once per `CREATE TYPE` statement. You can verify by going to **Database → Types** in the left sidebar and confirming all seven types are listed.

---

### Step 2 — Core Tables

Run each `CREATE TABLE` statement separately to make errors easier to diagnose.

#### 2a — profiles

```sql
-- Public user profiles. One row per user, linked to auth.users by UUID.
-- This table is readable by any authenticated user so nicknames can be displayed.
CREATE TABLE public.profiles (
  id          UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  nickname    TEXT NOT NULL UNIQUE,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),

  CONSTRAINT nickname_length CHECK (char_length(nickname) BETWEEN 2 AND 30),
  CONSTRAINT nickname_format CHECK (nickname ~ '^[a-zA-Z0-9_\-]+$')
);

COMMENT ON TABLE public.profiles IS
  'Public user profiles. Linked to auth.users. Readable by all authenticated users.';
COMMENT ON COLUMN public.profiles.nickname IS
  'Unique public display name. 2–30 chars, alphanumeric plus underscores and hyphens.';
```

**Expected result:** `Success. No rows returned` — the `profiles` table now appears under **Database → Tables**.

#### 2b — subscriptions

```sql
-- One subscription record per user. Tracks their current plan and limits.
-- Inserted automatically by trigger on new user registration (plan = free).
CREATE TABLE public.subscriptions (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id     UUID NOT NULL UNIQUE REFERENCES public.profiles(id) ON DELETE CASCADE,
  plan        subscription_plan NOT NULL DEFAULT 'free',
  status      subscription_status NOT NULL DEFAULT 'active',
  started_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  ends_at     TIMESTAMPTZ,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

COMMENT ON TABLE public.subscriptions IS
  'Tracks the current subscription plan for each user. Managed server-side only.';
COMMENT ON COLUMN public.subscriptions.ends_at IS
  'NULL for active subscriptions. Set when a subscription is cancelled or expires.';
```

**Expected result:** `Success. No rows returned` — `subscriptions` table appears in **Database → Tables**.

#### 2c — groups

```sql
-- A media-tracking group created and owned by one user.
CREATE TABLE public.groups (
  id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name         TEXT NOT NULL,
  description  TEXT,
  visibility   group_visibility NOT NULL DEFAULT 'private',
  owner_id     UUID NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at   TIMESTAMPTZ NOT NULL DEFAULT NOW(),

  CONSTRAINT group_name_length CHECK (char_length(name) BETWEEN 1 AND 100),
  CONSTRAINT group_description_length CHECK (description IS NULL OR char_length(description) <= 500)
);

COMMENT ON TABLE public.groups IS
  'A collaborative media-tracking group. Has an owner who controls settings and membership.';
COMMENT ON COLUMN public.groups.owner_id IS
  'The user who created this group. Cannot be transferred (future feature).';
```

**Expected result:** `Success. No rows returned` — `groups` table appears in **Database → Tables**.

#### 2d — group_members

```sql
-- Junction table: records which users belong to which groups and in what role.
-- The owner is also inserted here as role = owner when they create the group.
CREATE TABLE public.group_members (
  id         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  group_id   UUID NOT NULL REFERENCES public.groups(id) ON DELETE CASCADE,
  user_id    UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  role       group_role NOT NULL DEFAULT 'member',
  joined_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),

  CONSTRAINT unique_group_member UNIQUE (group_id, user_id)
);

COMMENT ON TABLE public.group_members IS
  'Membership junction table. A user can belong to multiple groups in different roles.';
COMMENT ON COLUMN public.group_members.role IS
  'owner = full control; member = can add/edit items and mark consumption.';
```

**Expected result:** `Success. No rows returned` — `group_members` table appears in **Database → Tables**.

#### 2e — media_items

```sql
-- A single media item (movie, TV series, book, or video game) within a group.
-- Type-specific metadata is stored in the JSONB `metadata` column.
-- NOTE: there is NO status column here — progress status is per-member and
-- lives in item_statuses (step 2f-ter).
-- See DATA_MODEL.md for the full rationale and per-type field specification.
CREATE TABLE public.media_items (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  group_id    UUID NOT NULL REFERENCES public.groups(id) ON DELETE CASCADE,
  title       TEXT NOT NULL,
  type        media_type NOT NULL,
  genre       TEXT,
  added_by    UUID NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  metadata    JSONB NOT NULL DEFAULT '{}',
  created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),

  CONSTRAINT title_length CHECK (char_length(title) BETWEEN 1 AND 500),
  -- genre stores a comma-separated TAG list (genres + enrichment/user tags such
  -- as "Anime", "RPG", "Co-op"). The column name is legacy.
  CONSTRAINT genre_length CHECK (genre IS NULL OR char_length(genre) <= 255)
);

COMMENT ON TABLE public.media_items IS
  'A media item in a group. added_by is immutable after insert (enforced by RLS).';
COMMENT ON COLUMN public.media_items.added_by IS
  'UUID of the user who created this item. Set server-side; immutable after insert.';
COMMENT ON COLUMN public.media_items.metadata IS
  'JSONB bag of type-specific fields. Schema varies by type — see DATA_MODEL.md.';
```

**Expected result:** `Success. No rows returned` — `media_items` table appears in **Database → Tables**.

#### 2f — consumption_records

```sql
-- Tracks which users have consumed which items, with an optional personal note.
-- One row per (user, item) pair. Notes are per-user, not shared.
CREATE TABLE public.consumption_records (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  media_item_id   UUID NOT NULL REFERENCES public.media_items(id) ON DELETE CASCADE,
  user_id         UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  consumed_at     TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  note            TEXT,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),

  CONSTRAINT unique_consumption UNIQUE (media_item_id, user_id),
  CONSTRAINT note_length CHECK (note IS NULL OR char_length(note) <= 500)
);

COMMENT ON TABLE public.consumption_records IS
  'Per-user consumption tracking. Each member independently records whether they consumed an item.';
COMMENT ON COLUMN public.consumption_records.note IS
  'Optional personal note (max 500 chars). Private to the user who wrote it until displayed in group context.';
```

Application behavior note:

- The UI auto-syncs personal consumption from the member's OWN status changes
  (in `item_statuses`):
  - `completed` => create/keep current user's `consumption_records` row.
  - `plan_to_consume`, `consuming` or `not_interested` => remove current user's row.
- `Consumed By` in the table is display-only and derived from `consumption_records`.

**Expected result:** `Success. No rows returned` — `consumption_records` table appears in **Database → Tables**.

#### 2f-ter — item_statuses

```sql
-- PER-MEMBER progress status for a media item. One row per (item, user);
-- a MISSING row means 'plan_to_consume' ("Planned"), so rows exist only when
-- a member's status diverges from the default. The shared media_items row
-- carries no status at all — each member tracks the same item independently.
CREATE TABLE public.item_statuses (
  id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  media_item_id  UUID NOT NULL REFERENCES public.media_items(id) ON DELETE CASCADE,
  user_id        UUID NOT NULL REFERENCES public.profiles(id)    ON DELETE CASCADE,
  status         item_status NOT NULL DEFAULT 'plan_to_consume',
  created_at     TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at     TIMESTAMPTZ NOT NULL DEFAULT NOW(),

  CONSTRAINT unique_item_status UNIQUE (media_item_id, user_id)
);

COMMENT ON TABLE public.item_statuses IS
  'Per-member progress status for a media item. One row per (item, user); a missing row means plan_to_consume. Status is personal — the shared media_items row carries no status.';
COMMENT ON COLUMN public.item_statuses.status IS
  'The member''s own progress: plan_to_consume (Planned) | consuming (In progress) | completed (Completed) | not_interested (Not interested — personal opt-out, greyed out for that member only).';
```

**Expected result:** `Success. No rows returned` — `item_statuses` table appears in **Database → Tables**.

#### 2g — group_join_requests

```sql
-- Access requests. Joining any group — public or private — requires a request
-- that the group owner explicitly approves or declines. One row per
-- (group, user) pair; a declined request can be re-opened (status flips back
-- to 'pending' via the request_group_access() function).
CREATE TABLE public.group_join_requests (
  id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  group_id     UUID NOT NULL REFERENCES public.groups(id) ON DELETE CASCADE,
  user_id      UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  status       join_request_status NOT NULL DEFAULT 'pending',
  resolved_at  TIMESTAMPTZ,
  resolved_by  UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at   TIMESTAMPTZ NOT NULL DEFAULT NOW(),

  CONSTRAINT unique_join_request UNIQUE (group_id, user_id)
);

COMMENT ON TABLE public.group_join_requests IS
  'Access requests for groups. All writes go through SECURITY DEFINER functions — there are no INSERT/UPDATE/DELETE RLS policies.';
COMMENT ON COLUMN public.group_join_requests.resolved_by IS
  'The owner who approved/declined the request. NULL while pending.';
```

**Expected result:** `Success. No rows returned` — `group_join_requests` table appears in **Database → Tables**.

#### 2h-bis — comments

```sql
-- Per-item discussion. One row per comment written by a group member on a
-- single media item. Comments are NOT stored on media_items — an item can carry
-- many comments from many authors. The author's name is NOT stored here; it is
-- derived by joining author_id -> profiles.nickname (same rule as added_by).
CREATE TABLE public.comments (
  id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  media_item_id  UUID NOT NULL REFERENCES public.media_items(id) ON DELETE CASCADE,
  author_id      UUID NOT NULL REFERENCES public.profiles(id)    ON DELETE CASCADE,
  body           TEXT NOT NULL,
  created_at     TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at     TIMESTAMPTZ NOT NULL DEFAULT NOW(),

  CONSTRAINT comment_body_length CHECK (char_length(body) BETWEEN 1 AND 2000)
);

COMMENT ON TABLE public.comments IS
  'Per-item shared discussion. Readable by anyone who can read the parent group content (members, or anyone for a public group). Author name is derived from author_id -> profiles.nickname.';
COMMENT ON COLUMN public.comments.author_id IS
  'UUID of the profile who wrote the comment. Join to profiles for the nickname/name.';
COMMENT ON COLUMN public.comments.body IS
  'Comment text. 1-2000 chars (CHECK constraint).';
```

**Expected result:** `Success. No rows returned` — `comments` table appears in **Database → Tables**.

At this point all 9 tables should be visible under **Database → Tables**: `profiles`, `subscriptions`, `groups`, `group_members`, `group_join_requests`, `media_items`, `item_statuses`, `consumption_records`, `comments`.

#### 2h — Grant table access to Supabase API roles

RLS policies do **not** replace normal PostgreSQL privileges. If you skip the grants below, Supabase can still fail with plain errors such as `permission denied for table groups` even when your policies are correct.

```sql
-- Allow Supabase API roles to use the public schema.
GRANT USAGE ON SCHEMA public TO anon, authenticated;

-- Authenticated users can read and mutate tables, but RLS still decides which
-- rows they are actually allowed to access.
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO authenticated;

-- Future tables in the public schema should inherit the same authenticated grants.
ALTER DEFAULT PRIVILEGES IN SCHEMA public
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO authenticated;
```

**Expected result:** `Success. No rows returned` — authenticated API calls can now reach your RLS policies instead of failing early with plain permission errors.

---

### Step 3 — Indexes

```sql
-- profiles: lookup by nickname (for profile pages and uniqueness checks)
CREATE INDEX idx_profiles_nickname ON public.profiles (nickname);

-- subscriptions: lookup by user_id
CREATE INDEX idx_subscriptions_user_id ON public.subscriptions (user_id);

-- groups: lookup by owner, by visibility for discovery page
CREATE INDEX idx_groups_owner_id ON public.groups (owner_id);
CREATE INDEX idx_groups_visibility ON public.groups (visibility);

-- group_members: lookup by user (all groups a user belongs to) and by group (all members)
CREATE INDEX idx_group_members_user_id ON public.group_members (user_id);
CREATE INDEX idx_group_members_group_id ON public.group_members (group_id);

-- group_join_requests: lookup by group (owner reviewing requests), by user
-- (my requests on discover/group pages), and by status (pending-request badge)
CREATE INDEX idx_group_join_requests_group_id ON public.group_join_requests (group_id);
CREATE INDEX idx_group_join_requests_user_id ON public.group_join_requests (user_id);
CREATE INDEX idx_group_join_requests_status ON public.group_join_requests (status);

-- media_items: lookup by group, by type, and by added_by
CREATE INDEX idx_media_items_group_id ON public.media_items (group_id);
CREATE INDEX idx_media_items_type ON public.media_items (type);
CREATE INDEX idx_media_items_added_by ON public.media_items (added_by);

-- item_statuses: lookup by item (all members' statuses for the star) and by
-- user (my statuses on the group page / dashboard breakdown)
CREATE INDEX idx_item_statuses_media_item_id ON public.item_statuses (media_item_id);
CREATE INDEX idx_item_statuses_user_id ON public.item_statuses (user_id);

-- consumption_records: lookup by user (all items a user consumed) and by item (all consumers)
CREATE INDEX idx_consumption_records_user_id ON public.consumption_records (user_id);
CREATE INDEX idx_consumption_records_media_item_id ON public.consumption_records (media_item_id);

-- comments: load the thread for an item, and "what has user X written?" / cascade
CREATE INDEX idx_comments_media_item_id ON public.comments (media_item_id);
CREATE INDEX idx_comments_author_id ON public.comments (author_id);
```

**Expected result:** `Success. No rows returned` — all index creation statements succeed. You can verify under **Database → Indexes** in the sidebar.

---

### Step 4 — Functions and Triggers

#### 4a — updated_at auto-update

```sql
-- Generic trigger function to keep updated_at current on any table.
CREATE OR REPLACE FUNCTION public.handle_updated_at()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  NEW.updated_at = NOW();
  RETURN NEW;
END;
$$;

-- Apply to all tables that have an updated_at column.
CREATE TRIGGER trg_profiles_updated_at
  BEFORE UPDATE ON public.profiles
  FOR EACH ROW EXECUTE FUNCTION public.handle_updated_at();

CREATE TRIGGER trg_subscriptions_updated_at
  BEFORE UPDATE ON public.subscriptions
  FOR EACH ROW EXECUTE FUNCTION public.handle_updated_at();

CREATE TRIGGER trg_groups_updated_at
  BEFORE UPDATE ON public.groups
  FOR EACH ROW EXECUTE FUNCTION public.handle_updated_at();

CREATE TRIGGER trg_media_items_updated_at
  BEFORE UPDATE ON public.media_items
  FOR EACH ROW EXECUTE FUNCTION public.handle_updated_at();

CREATE TRIGGER trg_item_statuses_updated_at
  BEFORE UPDATE ON public.item_statuses
  FOR EACH ROW EXECUTE FUNCTION public.handle_updated_at();

CREATE TRIGGER trg_consumption_records_updated_at
  BEFORE UPDATE ON public.consumption_records
  FOR EACH ROW EXECUTE FUNCTION public.handle_updated_at();

CREATE TRIGGER trg_group_join_requests_updated_at
  BEFORE UPDATE ON public.group_join_requests
  FOR EACH ROW EXECUTE FUNCTION public.handle_updated_at();

CREATE TRIGGER trg_comments_updated_at
  BEFORE UPDATE ON public.comments
  FOR EACH ROW EXECUTE FUNCTION public.handle_updated_at();
```

**Expected result:** `Success. No rows returned` — the function and all eight triggers are created. You can verify under **Database → Functions** (look for `handle_updated_at`) and **Database → Triggers**.

#### 4b — Auto-create profile and subscription on registration

```sql
-- Called after a new row is inserted into auth.users.
-- Creates the public profile and a default free subscription.
-- The nickname is passed via user_metadata during registration.
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS TRIGGER
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  INSERT INTO public.profiles (id, nickname)
  VALUES (
    NEW.id,
    NEW.raw_user_meta_data ->> 'nickname'
  );

  INSERT INTO public.subscriptions (user_id, plan, status)
  VALUES (NEW.id, 'free', 'active');

  RETURN NEW;
END;
$$;

CREATE TRIGGER trg_on_auth_user_created
  AFTER INSERT ON auth.users
  FOR EACH ROW EXECUTE FUNCTION public.handle_new_user();
```

> **Note:** The `nickname` value must be passed as `options.data.nickname` in the `supabase.auth.signUp()` call. The trigger reads it from `raw_user_meta_data`.

**Expected result:** `Success. No rows returned` — `handle_new_user` appears in **Database → Functions** and `trg_on_auth_user_created` appears in **Database → Triggers**. This is the most important trigger — it is what automatically creates a user’s profile and subscription when they register.

#### 4c — Subscription limit helper functions

```sql
-- Returns the maximum number of groups a user can own based on their plan.
CREATE OR REPLACE FUNCTION public.get_max_groups_owned(p_user_id UUID)
RETURNS INTEGER
LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_plan subscription_plan;
BEGIN
  SELECT plan INTO v_plan
  FROM public.subscriptions
  WHERE user_id = p_user_id AND status = 'active'
  LIMIT 1;

  RETURN CASE v_plan
    WHEN 'free'       THEN 2
    WHEN 'premium'    THEN 10
    WHEN 'enterprise' THEN 2147483647  -- effectively unlimited
    ELSE 2
  END;
END;
$$;

-- Returns the maximum total group memberships (owned + joined) for a user.
-- NULL means unlimited.
CREATE OR REPLACE FUNCTION public.get_max_groups_total(p_user_id UUID)
RETURNS INTEGER
LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_plan subscription_plan;
BEGIN
  SELECT plan INTO v_plan
  FROM public.subscriptions
  WHERE user_id = p_user_id AND status = 'active'
  LIMIT 1;

  RETURN CASE v_plan
    WHEN 'free'       THEN 5
    WHEN 'premium'    THEN 2147483647  -- effectively unlimited
    WHEN 'enterprise' THEN 2147483647
    ELSE 5
  END;
END;
$$;

-- Returns true if the user is currently within their plan's group-creation limit.
CREATE OR REPLACE FUNCTION public.can_create_group(p_user_id UUID)
RETURNS BOOLEAN
LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_owned_count INTEGER;
  v_max_owned   INTEGER;
BEGIN
  SELECT COUNT(*) INTO v_owned_count
  FROM public.groups
  WHERE owner_id = p_user_id;

  v_max_owned := public.get_max_groups_owned(p_user_id);

  RETURN v_owned_count < v_max_owned;
END;
$$;

-- Returns true if the user can join one more group without exceeding their plan's total limit.
CREATE OR REPLACE FUNCTION public.can_join_group(p_user_id UUID)
RETURNS BOOLEAN
LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_total_count INTEGER;
  v_max_total   INTEGER;
BEGIN
  SELECT COUNT(*) INTO v_total_count
  FROM public.group_members
  WHERE user_id = p_user_id;

  v_max_total := public.get_max_groups_total(p_user_id);

  RETURN v_total_count < v_max_total;
END;
$$;
```

**Expected result:** `Success. No rows returned` — four functions (`get_max_groups_owned`, `get_max_groups_total`, `can_create_group`, `can_join_group`) appear in **Database → Functions**.

#### 4d — Auto-insert owner as group member on group creation

```sql
-- When a group is created, automatically insert the owner into group_members.
CREATE OR REPLACE FUNCTION public.handle_new_group()
RETURNS TRIGGER
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  INSERT INTO public.group_members (group_id, user_id, role)
  VALUES (NEW.id, NEW.owner_id, 'owner');
  RETURN NEW;
END;
$$;

CREATE TRIGGER trg_on_group_created
  AFTER INSERT ON public.groups
  FOR EACH ROW EXECUTE FUNCTION public.handle_new_group();
```

**Expected result:** `Success. No rows returned` — `handle_new_group` and `trg_on_group_created` appear in **Database → Functions** and **Database → Triggers** respectively.

#### 4e — Revoke public execute on internal functions

All `SECURITY DEFINER` functions are callable via the PostgREST API by default. Revoke that access — none of these should be callable directly by API clients.

```sql
-- Revoke from unauthenticated (anon) callers — none of these are public API.
REVOKE EXECUTE ON FUNCTION public.can_create_group(uuid)       FROM anon;
REVOKE EXECUTE ON FUNCTION public.can_join_group(uuid)         FROM anon;
REVOKE EXECUTE ON FUNCTION public.get_max_groups_owned(uuid)   FROM anon;
REVOKE EXECUTE ON FUNCTION public.get_max_groups_total(uuid)   FROM anon;
REVOKE EXECUTE ON FUNCTION public.handle_new_user()            FROM anon;
REVOKE EXECUTE ON FUNCTION public.handle_new_group()           FROM anon;
REVOKE EXECUTE ON FUNCTION public.is_group_member(uuid, uuid)  FROM anon;
REVOKE EXECUTE ON FUNCTION public.is_group_public(uuid)        FROM anon;

-- Revoke from authenticated callers for functions that are only ever called
-- internally by the DB engine (triggers) or by other SECURITY DEFINER functions.
-- can_create_group / can_join_group / is_group_member / is_group_public are
-- intentionally left callable by authenticated because RLS policies invoke them.
REVOKE EXECUTE ON FUNCTION public.get_max_groups_owned(uuid) FROM authenticated;
REVOKE EXECUTE ON FUNCTION public.get_max_groups_total(uuid) FROM authenticated;
REVOKE EXECUTE ON FUNCTION public.handle_new_user()          FROM authenticated;
REVOKE EXECUTE ON FUNCTION public.handle_new_group()         FROM authenticated;
```

**Expected result:** `Success. No rows returned` — all REVOKE statements succeed. The functions still work (RLS policies and triggers call them internally) but they can no longer be invoked via `/rest/v1/rpc/...`.

#### 4f — Join request flow functions

Membership is granted exclusively through this request → approve flow. There are **no INSERT/UPDATE/DELETE RLS policies** on `group_join_requests`, and no self-join INSERT policy on `group_members` — these four `SECURITY DEFINER` functions are the only write path, so the ownership and plan-limit checks live in exactly one place.

```sql
-- Checks whether a user owns a group. SECURITY DEFINER so it can be used
-- inside RLS policies without triggering the groups policies recursively.
CREATE OR REPLACE FUNCTION public.is_group_owner(p_group_id UUID, p_user_id UUID)
RETURNS BOOLEAN
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.groups
    WHERE id = p_group_id AND owner_id = p_user_id
  );
$$;

-- The current user asks to join a group (public or private).
-- Creates a pending request, or re-opens a previously declined one.
-- Calling it again while a request is already pending is a harmless no-op.
CREATE OR REPLACE FUNCTION public.request_group_access(p_group_id UUID)
RETURNS void
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_user UUID := auth.uid();
BEGIN
  IF v_user IS NULL THEN
    RAISE EXCEPTION 'not_authenticated';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.groups WHERE id = p_group_id) THEN
    RAISE EXCEPTION 'group_not_found';
  END IF;
  IF public.is_group_member(p_group_id, v_user) THEN
    RAISE EXCEPTION 'already_member';
  END IF;

  INSERT INTO public.group_join_requests (group_id, user_id)
  VALUES (p_group_id, v_user)
  ON CONFLICT (group_id, user_id) DO UPDATE
    SET status      = 'pending',
        resolved_at = NULL,
        resolved_by = NULL,
        created_at  = NOW()
    WHERE group_join_requests.status <> 'pending';
END;
$$;

-- The current user withdraws their own pending request.
CREATE OR REPLACE FUNCTION public.cancel_join_request(p_group_id UUID)
RETURNS void
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  DELETE FROM public.group_join_requests
  WHERE group_id = p_group_id
    AND user_id = auth.uid()
    AND status = 'pending';
END;
$$;

-- The group owner approves a pending request: the requester becomes a member
-- and the request is marked approved. Fails if the requester has reached
-- their plan's total membership limit.
CREATE OR REPLACE FUNCTION public.approve_join_request(p_request_id UUID)
RETURNS void
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_request public.group_join_requests%ROWTYPE;
BEGIN
  SELECT * INTO v_request
  FROM public.group_join_requests
  WHERE id = p_request_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'request_not_found';
  END IF;
  IF NOT public.is_group_owner(v_request.group_id, auth.uid()) THEN
    RAISE EXCEPTION 'not_owner';
  END IF;
  IF v_request.status <> 'pending' THEN
    RAISE EXCEPTION 'not_pending';
  END IF;
  IF NOT public.can_join_group(v_request.user_id) THEN
    RAISE EXCEPTION 'plan_limit_reached';
  END IF;

  INSERT INTO public.group_members (group_id, user_id, role)
  VALUES (v_request.group_id, v_request.user_id, 'member')
  ON CONFLICT (group_id, user_id) DO NOTHING;

  UPDATE public.group_join_requests
  SET status = 'approved', resolved_at = NOW(), resolved_by = auth.uid()
  WHERE id = p_request_id;
END;
$$;

-- The group owner declines a pending request. The requester can ask again
-- later (request_group_access re-opens a declined row).
CREATE OR REPLACE FUNCTION public.decline_join_request(p_request_id UUID)
RETURNS void
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_request public.group_join_requests%ROWTYPE;
BEGIN
  SELECT * INTO v_request
  FROM public.group_join_requests
  WHERE id = p_request_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'request_not_found';
  END IF;
  IF NOT public.is_group_owner(v_request.group_id, auth.uid()) THEN
    RAISE EXCEPTION 'not_owner';
  END IF;
  IF v_request.status <> 'pending' THEN
    RAISE EXCEPTION 'not_pending';
  END IF;

  UPDATE public.group_join_requests
  SET status = 'declined', resolved_at = NOW(), resolved_by = auth.uid()
  WHERE id = p_request_id;
END;
$$;

-- These are user-facing RPCs: authenticated users call them via
-- supabase.rpc(...). Only anonymous access is revoked.
REVOKE EXECUTE ON FUNCTION public.is_group_owner(uuid, uuid)      FROM anon;
REVOKE EXECUTE ON FUNCTION public.request_group_access(uuid)      FROM anon;
REVOKE EXECUTE ON FUNCTION public.cancel_join_request(uuid)       FROM anon;
REVOKE EXECUTE ON FUNCTION public.approve_join_request(uuid)      FROM anon;
REVOKE EXECUTE ON FUNCTION public.decline_join_request(uuid)      FROM anon;
```

**Expected result:** `Success. No rows returned` — five functions (`is_group_owner`, `request_group_access`, `cancel_join_request`, `approve_join_request`, `decline_join_request`) appear in **Database → Functions**.

---

### Step 5 — Row Level Security

> **Important — RLS recursion:** The `groups` SELECT policy needs to check `group_members` to see if the current user is a member, and the `group_members` SELECT policy needs to check `groups` to see if a group is public. This creates a circular reference that PostgreSQL will reject with _"infinite recursion detected in policy"_. The fix is two `SECURITY DEFINER` helper functions that bypass RLS for those inner lookups. Run these **before** enabling RLS.

#### 5-pre — Anti-recursion helpers

```sql
-- Checks whether a user is a member of a group.
-- SECURITY DEFINER bypasses group_members RLS, breaking the circular reference.
CREATE OR REPLACE FUNCTION public.is_group_member(p_group_id UUID, p_user_id UUID)
RETURNS BOOLEAN
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.group_members
    WHERE group_id = p_group_id AND user_id = p_user_id
  );
$$;

-- Checks whether a group is public.
-- SECURITY DEFINER bypasses groups RLS, breaking the circular reference.
CREATE OR REPLACE FUNCTION public.is_group_public(p_group_id UUID)
RETURNS BOOLEAN
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.groups
    WHERE id = p_group_id AND visibility = 'public'
  );
$$;
```

**Expected result:** `Success. No rows returned` — both functions appear in **Database → Functions**.

Enable RLS on all tables first, then add policies.

```sql
ALTER TABLE public.profiles          ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.subscriptions     ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.groups            ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.group_members     ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.group_join_requests ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.media_items       ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.item_statuses     ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.consumption_records ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.comments          ENABLE ROW LEVEL SECURITY;
```

**Expected result:** `Success. No rows returned` — all nine `ALTER TABLE` statements succeed. You can verify by going to **Database → Tables**, clicking any table, then checking **RLS enabled** in the table’s settings panel.

#### 5a — profiles policies

```sql
-- Any authenticated user can read any profile.
-- Rationale: nicknames must be visible to display "added by" and member lists.
CREATE POLICY "Authenticated users can read all profiles"
  ON public.profiles FOR SELECT
  TO authenticated
  USING (true);

-- A user can only insert their own profile row.
-- Rationale: the trigger handle_new_user() creates this automatically, but this
-- policy prevents manual INSERT of someone else's profile via the API.
CREATE POLICY "Users can insert their own profile"
  ON public.profiles FOR INSERT
  TO authenticated
  WITH CHECK (id = auth.uid());

-- A user can only update their own profile.
CREATE POLICY "Users can update their own profile"
  ON public.profiles FOR UPDATE
  TO authenticated
  USING (id = auth.uid())
  WITH CHECK (id = auth.uid());
```

**Expected result:** `Success. No rows returned` — three policies appear under **Authentication → Policies → profiles**.

#### 5b — subscriptions policies

```sql
-- A user can only read their own subscription.
CREATE POLICY "Users can read their own subscription"
  ON public.subscriptions FOR SELECT
  TO authenticated
  USING (user_id = auth.uid());

-- No INSERT, UPDATE, or DELETE via the API — all subscription mutations go through
-- service-role operations or database triggers only.
-- (No permissive policies = all mutations blocked for authenticated role.)
```

**Expected result:** `Success. No rows returned` — one policy appears under **Authentication → Policies → subscriptions**. No INSERT/UPDATE/DELETE policies exist on this table by design.

#### 5c — groups policies

```sql
-- Any authenticated user can read group METADATA (name, description,
-- visibility, owner). This is intentional: a private group's link must
-- resolve to a blocked page that shows the group's name and a
-- "request access" button. The group's CONTENT (items, members,
-- consumption records) stays protected by the policies on those tables.
CREATE POLICY "Authenticated users can read group metadata"
  ON public.groups FOR SELECT
  TO authenticated
  USING (true);

-- Any authenticated user can create a group, subject to their plan's limit.
CREATE POLICY "Authenticated users can create groups within plan limits"
  ON public.groups FOR INSERT
  TO authenticated
  WITH CHECK (
    owner_id = auth.uid()
    AND public.can_create_group(auth.uid())
  );

-- Only the group owner can update group settings.
CREATE POLICY "Only the owner can update group settings"
  ON public.groups FOR UPDATE
  TO authenticated
  USING (owner_id = auth.uid())
  WITH CHECK (owner_id = auth.uid());

-- Only the group owner can delete the group.
CREATE POLICY "Only the owner can delete the group"
  ON public.groups FOR DELETE
  TO authenticated
  USING (owner_id = auth.uid());
```

**Expected result:** `Success. No rows returned` — four policies appear under **Authentication → Policies → groups**.

#### 5d — group_members policies

```sql
-- Members can see the member list of their own groups.
-- Non-members can see the member list of public groups.
-- Uses is_group_public() and is_group_member() (both SECURITY DEFINER) to avoid
-- the circular reference: group_members policy → groups → group_members → …
CREATE POLICY "Members see group_members for their groups; anyone sees public group members"
  ON public.group_members FOR SELECT
  TO authenticated
  USING (
    public.is_group_public(group_id)
    OR public.is_group_member(group_id, auth.uid())
  );

-- There is intentionally NO INSERT policy on group_members for authenticated
-- users. Membership rows are created only by:
--   1. handle_new_group() — inserts the owner on group creation (trigger).
--   2. approve_join_request() — inserts the requester when the owner approves.
-- Both are SECURITY DEFINER and bypass RLS. Self-joining is impossible.

-- A group owner can update member roles within THEIR group.
-- NOTE: the group ownership check is passed as a FUNCTION ARGUMENT
-- (`is_group_owner(group_id, ...)`) rather than a bare `group_id` inside a
-- subquery over group_members. A bare `group_id` there would bind to the
-- subquery's own gm.group_id (name shadowing) and degrade the check to
-- "owner of ANY group". See §12 — RLS Hardening.
CREATE POLICY "Group owner can update member roles"
  ON public.group_members FOR UPDATE
  TO authenticated
  USING      (public.is_group_owner(group_id, auth.uid()))
  WITH CHECK (public.is_group_owner(group_id, auth.uid()));

-- Removals:
--   * a NON-OWNER member removes their own row (leave the group)
--   * the owner removes SOMEONE ELSE (never themselves — an owner who wants out
--     deletes the whole group; leaving would orphan it). This mirrors the UI,
--     which shows owners "Delete group" and members "Leave".
CREATE POLICY "Owner can remove members; users can leave"
  ON public.group_members FOR DELETE
  TO authenticated
  USING (
    (user_id = auth.uid() AND NOT public.is_group_owner(group_id, auth.uid()))
    OR (public.is_group_owner(group_id, auth.uid()) AND user_id <> auth.uid())
  );
```

**Expected result:** `Success. No rows returned` — three policies appear under **Authentication → Policies → group_members** (SELECT, UPDATE, DELETE — deliberately no INSERT).

#### 5e — media_items policies

```sql
-- Group members can see items in their groups.
-- Non-members can see items in public groups (read-only — no insert/update/delete policy follows).
CREATE POLICY "Members see their group items; non-members see public group items"
  ON public.media_items FOR SELECT
  TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.groups g
      WHERE g.id = group_id
      AND (
        g.visibility = 'public'
        OR EXISTS (
          SELECT 1 FROM public.group_members gm
          WHERE gm.group_id = g.id AND gm.user_id = auth.uid()
        )
      )
    )
  );

-- Only members of THIS group (any role) can add items, and only as themselves.
-- The membership check goes through is_group_member(group_id, ...) — passing
-- group_id as a FUNCTION ARGUMENT so the bare column binds to the NEW row, not
-- to a shadowing gm.group_id inside a subquery. See §12 — RLS Hardening.
CREATE POLICY "Group members can add items"
  ON public.media_items FOR INSERT
  TO authenticated
  WITH CHECK (
    added_by = auth.uid()
    AND public.is_group_member(group_id, auth.uid())
  );

-- Any member of THIS group can update item metadata, title, genre — but NOT
-- added_by. (Status is NOT here: it is per-member and lives in item_statuses.)
CREATE POLICY "Group members can update items"
  ON public.media_items FOR UPDATE
  TO authenticated
  USING (public.is_group_member(group_id, auth.uid()))
  WITH CHECK (
    public.is_group_member(group_id, auth.uid())
    -- Enforce added_by immutability: NEW.added_by must equal OLD.added_by.
    -- The subquery is ALIASED (m) so `media_items.id` resolves to the row being
    -- written and the read returns the OLD added_by from the statement snapshot.
    -- (Writing it unaliased as `... WHERE id = media_items.id` self-references
    -- the inner scan and does NOT compare against the old value.)
    AND added_by = (SELECT m.added_by FROM public.media_items m WHERE m.id = media_items.id)
  );

-- ANY member of THIS group can delete a shared item. The other members are
-- told via a notification (see §14 — Item-Delete Notifications). Non-members
-- and public-group viewers stay blocked (no membership row).
CREATE POLICY "Group members can delete items"
  ON public.media_items FOR DELETE
  TO authenticated
  USING (public.is_group_member(group_id, auth.uid()));
```

**Expected result:** `Success. No rows returned` — four policies appear under **Authentication → Policies → media_items**.

#### 5f — consumption_records policies

```sql
-- Group members can read all consumption records for items in their groups.
-- Non-members can read consumption records for items in public groups.
CREATE POLICY "Members see consumption records in their groups"
  ON public.consumption_records FOR SELECT
  TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.media_items mi
      JOIN public.groups g ON g.id = mi.group_id
      WHERE mi.id = media_item_id
      AND (
        g.visibility = 'public'
        OR EXISTS (
          SELECT 1 FROM public.group_members gm
          WHERE gm.group_id = g.id AND gm.user_id = auth.uid()
        )
      )
    )
  );

-- A user can only insert their own consumption record, and only for items in groups they belong to.
CREATE POLICY "Users can mark items as consumed"
  ON public.consumption_records FOR INSERT
  TO authenticated
  WITH CHECK (
    user_id = auth.uid()
    AND EXISTS (
      SELECT 1 FROM public.media_items mi
      JOIN public.group_members gm ON gm.group_id = mi.group_id
      WHERE mi.id = media_item_id AND gm.user_id = auth.uid()
    )
  );

-- A user can only update their own consumption record (e.g., editing the note).
CREATE POLICY "Users can update their own consumption records"
  ON public.consumption_records FOR UPDATE
  TO authenticated
  USING (user_id = auth.uid())
  WITH CHECK (user_id = auth.uid());

-- A user can only delete their own consumption record (un-mark as consumed).
CREATE POLICY "Users can delete their own consumption records"
  ON public.consumption_records FOR DELETE
  TO authenticated
  USING (user_id = auth.uid());
```

**Expected result:** `Success. No rows returned` — four policies appear under **Authentication → Policies → consumption_records**.

#### 5f-bis — item_statuses policies

Read access mirrors `consumption_records` (group-wide, plus public groups read-only). Writes are **strictly personal** — a member can only ever create, change or delete **their own** status row. Not even the group owner can touch another member's status.

```sql
-- Group members can read all statuses for items in their groups (feeds the
-- "everyone completed" star). Non-members can read them in public groups.
CREATE POLICY "Members see item statuses in their groups"
  ON public.item_statuses FOR SELECT
  TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.media_items mi
      JOIN public.groups g ON g.id = mi.group_id
      WHERE mi.id = media_item_id
      AND (
        g.visibility = 'public'
        OR EXISTS (
          SELECT 1 FROM public.group_members gm
          WHERE gm.group_id = g.id AND gm.user_id = auth.uid()
        )
      )
    )
  );

-- A user can only insert their own status, and only for items in groups they belong to.
CREATE POLICY "Users can set their own item status"
  ON public.item_statuses FOR INSERT
  TO authenticated
  WITH CHECK (
    user_id = auth.uid()
    AND EXISTS (
      SELECT 1 FROM public.media_items mi
      JOIN public.group_members gm ON gm.group_id = mi.group_id
      WHERE mi.id = media_item_id AND gm.user_id = auth.uid()
    )
  );

-- A user can only update their own status row.
CREATE POLICY "Users can update their own item status"
  ON public.item_statuses FOR UPDATE
  TO authenticated
  USING (user_id = auth.uid())
  WITH CHECK (user_id = auth.uid());

-- A user can only delete their own status row (falls back to "Planned").
CREATE POLICY "Users can delete their own item status"
  ON public.item_statuses FOR DELETE
  TO authenticated
  USING (user_id = auth.uid());
```

**Expected result:** `Success. No rows returned` — four policies appear under **Authentication → Policies → item_statuses**.

#### 5g — group_join_requests policies

```sql
-- A user can see their own requests (to render "pending"/"declined" states).
-- A group owner can see all requests for their groups (notification bell,
-- settings page).
CREATE POLICY "Requesters and group owners can read join requests"
  ON public.group_join_requests FOR SELECT
  TO authenticated
  USING (
    user_id = auth.uid()
    OR public.is_group_owner(group_id, auth.uid())
  );

-- No INSERT, UPDATE, or DELETE policies: every mutation goes through the
-- SECURITY DEFINER functions from Step 4f (request_group_access,
-- cancel_join_request, approve_join_request, decline_join_request).
```

**Expected result:** `Success. No rows returned` — one policy appears under **Authentication → Policies → group_join_requests**.

#### 5h — comments policies

```sql
-- SELECT: same visibility as the parent item. Group members see comments in
-- their groups; any authenticated user sees comments on items in a PUBLIC group
-- (read access to the group's content). Mirrors the consumption_records rule.
CREATE POLICY "Members and public viewers can read comments"
  ON public.comments FOR SELECT
  TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.media_items mi
      JOIN public.groups g ON g.id = mi.group_id
      WHERE mi.id = media_item_id
      AND (
        g.visibility = 'public'
        OR EXISTS (
          SELECT 1 FROM public.group_members gm
          WHERE gm.group_id = g.id AND gm.user_id = auth.uid()
        )
      )
    )
  );

-- INSERT: only a group member can comment, and only as themselves. Non-members
-- viewing a public group stay read-only.
CREATE POLICY "Group members can add comments"
  ON public.comments FOR INSERT
  TO authenticated
  WITH CHECK (
    author_id = auth.uid()
    AND EXISTS (
      SELECT 1 FROM public.media_items mi
      JOIN public.group_members gm ON gm.group_id = mi.group_id
      WHERE mi.id = media_item_id AND gm.user_id = auth.uid()
    )
  );

-- UPDATE: a user may edit only their own comment, and may not reassign authorship.
CREATE POLICY "Authors can edit their own comments"
  ON public.comments FOR UPDATE
  TO authenticated
  USING (author_id = auth.uid())
  WITH CHECK (author_id = auth.uid());

-- DELETE: the comment's author OR the group owner (moderation) can delete it.
CREATE POLICY "Author or group owner can delete comments"
  ON public.comments FOR DELETE
  TO authenticated
  USING (
    author_id = auth.uid()
    OR EXISTS (
      SELECT 1 FROM public.media_items mi
      JOIN public.group_members gm ON gm.group_id = mi.group_id
      WHERE mi.id = media_item_id AND gm.user_id = auth.uid() AND gm.role = 'owner'
    )
  );
```

**Expected result:** `Success. No rows returned` — four policies appear under **Authentication → Policies → comments**.

All steps are now complete. Proceed to [Section 4 — Auth Configuration](#4-auth-configuration) to finish the setup, then run the verification queries in [Section 6](#6-verifying-the-setup) to confirm everything is correct before starting development.

---

## 4. Auth Configuration

### Enable Email Provider

1. In the Supabase dashboard, go to **Authentication → Providers**.
2. Ensure **Email** is enabled (it is on by default).
3. Disable **Confirm email** during development if you want to skip the verification step. Re-enable it for production.

### Password Security

1. Go to **Authentication → Settings → Password and security**.
2. Enable **Check for leaked passwords** — this checks passwords against HaveIBeenPwned.org on signup and login.
3. Set **Minimum password length** to at least `8`.

### Restricting who can sign up (email allowlist)

By default anyone with any email can create an account. To gate registration to a
pre-approved list of emails, run [Migration 13 — Signup Email Allowlist](#13-migration--signup-email-allowlist)
and enable its **Before User Created** hook. This is enforced inside the database,
so it cannot be bypassed by calling the API directly.

### Redirect URLs

1. Go to **Authentication → URL Configuration**.
2. Set **Site URL** to `http://localhost:3000` for development (`https://thefriendsarchive.com` for prod).
3. Add the following to **Redirect URLs**:
   - `http://localhost:3000/update-password`
   - `https://thefriendsarchive.com/update-password` (password reset)
   - `https://www.thefriendsarchive.com/update-password` (same, while `www` serves the app)

### Registration: Passing the Nickname

The nickname must be included in the `signUp` call's `options.data` object so the database trigger can read it:

```typescript
// In the registration server action or component:
const { error } = await supabase.auth.signUp({
  email,
  password,
  options: {
    data: {
      nickname, // This is stored in auth.users.raw_user_meta_data
    },
  },
});
```

The trigger `handle_new_user()` reads `raw_user_meta_data ->> 'nickname'` and inserts the profile row automatically.

### Nickname Uniqueness Pre-check

Before calling `signUp`, check that the requested nickname is available:

```typescript
const { data, error } = await supabase
  .from("profiles")
  .select("id")
  .eq("nickname", nickname)
  .maybeSingle();

if (data) {
  // Nickname is already taken — return an error to the user
}
```

### Password Reset Flow

Supabase handles the reset email automatically. Call `resetPasswordForEmail` from the client:

```typescript
await supabase.auth.resetPasswordForEmail(email, {
  redirectTo: `${window.location.origin}/update-password`,
});
```

In **Authentication → Email Templates → Reset Password**, point the link at the app instead of `{{ .ConfirmationURL }}`:

```html
<a href="{{ .RedirectTo }}?token_hash={{ .TokenHash }}">Reset password</a>
```

`{{ .ConfirmationURL }}` spends the one-time token on the first GET, so mail scanners that open links leave the user with `otp_expired`. With `token_hash`, `/update-password` spends it only when the new password is submitted, then calls `updateUser`.

---

## 5. Free Tier Optimisation

### Supabase Free Tier Limits (as of 2025)

| Resource                   | Free limit                  |
| -------------------------- | --------------------------- |
| Database size              | 500 MB                      |
| Monthly active users (MAU) | 50,000                      |
| API requests               | 500,000 / month             |
| Realtime connections       | 200 concurrent              |
| Storage                    | 1 GB                        |
| Edge Functions             | 500,000 invocations / month |

### How This Codebase Minimises Consumption

**Explicit column selection.** Every Supabase query must list exact columns rather than using `select('*')`. This reduces payload size and the bandwidth counted toward the API quota. Example:

```typescript
// ✅ Correct
const { data } = await supabase
  .from("groups")
  .select("id, name, visibility, created_at");

// ❌ Wrong — fetches unused columns, wastes bandwidth
const { data } = await supabase.from("groups").select("*");
```

**Nested selects over multiple round-trips.** Supabase supports embedding related tables in a single query. Use this instead of fetching parent and child records separately:

```typescript
// ✅ One query fetches group + member count + item count
const { data } = await supabase
  .from("groups")
  .select("id, name, visibility, group_members(count), media_items(count)");
```

**No polling.** The application never uses `setInterval` to re-fetch data. Updates are triggered by user actions (optimistic updates) or explicit manual refresh.

**No Realtime subscriptions.** Realtime connections consume resources continuously. None are used in the initial version. If added in future, document the reason explicitly in code comments and this file.

**Server Components for initial data load.** Pages that display data use Next.js Server Components to fetch on the server, avoiding a client-side fetch on page load.

**Pages stay on the device.** Going back to a page opened minutes ago asks nothing (`staleTimes` in `next.config.ts`); your own changes mark it old (`lib/freshness.ts`).

### Watching for Growth

As usage grows, the first limits to watch are:

1. **API requests** — Monitor in Dashboard → Reports → API. The biggest contributor will be media item fetches on group detail pages.
2. **Database size** — The JSONB `metadata` column is the most variable-size column. Monitor table sizes in Dashboard → Database → Tables.
3. **Realtime connections** — Currently zero, but any future addition must be carefully considered.

---

## 6. Verifying the Setup

After running all migrations, verify the setup is correct by running these checks in the SQL Editor:

```sql
-- 1. All enum types exist
SELECT typname FROM pg_type WHERE typname IN (
  'media_type', 'item_status', 'group_visibility', 'group_role',
  'join_request_status', 'subscription_plan', 'subscription_status'
);

-- 2. All tables exist with correct column counts
SELECT table_name, COUNT(column_name) AS col_count
FROM information_schema.columns
WHERE table_schema = 'public'
  AND table_name IN ('profiles', 'subscriptions', 'groups', 'group_members', 'group_join_requests', 'media_items', 'item_statuses', 'consumption_records', 'comments')
GROUP BY table_name
ORDER BY table_name;

-- 3. RLS is enabled on all tables
SELECT tablename, rowsecurity
FROM pg_tables
WHERE schemaname = 'public'
  AND tablename IN ('profiles', 'subscriptions', 'groups', 'group_members', 'group_join_requests', 'media_items', 'item_statuses', 'consumption_records', 'comments');

-- 4. All triggers exist
SELECT trigger_name, event_object_table
FROM information_schema.triggers
WHERE trigger_schema = 'public'
ORDER BY event_object_table;

-- 5. Test the can_create_group function with a dummy UUID (should return false since no subscription exists)
-- SELECT public.can_create_group('00000000-0000-0000-0000-000000000000');
```

All checks should pass before proceeding with application development.

---

## 7. Migration — Request-to-Join Flow

If your database was created **before** the request-to-join flow (i.e. it still has the "Users can join public groups within plan limits" policy), run this single migration block in the SQL Editor. Fresh setups that followed the steps above already include everything here — skip this section.

What it changes:

- Joining a group — public or private — now requires a request the owner approves or declines.
- Private groups: metadata (name/description) becomes readable by any authenticated user so a shared link can render a blocked page with a "request access" button. Content stays members-only.
- Direct self-insert into `group_members` is removed.

```sql
-- 1. New enum + table
CREATE TYPE join_request_status AS ENUM ('pending', 'approved', 'declined');

CREATE TABLE public.group_join_requests (
  id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  group_id     UUID NOT NULL REFERENCES public.groups(id) ON DELETE CASCADE,
  user_id      UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  status       join_request_status NOT NULL DEFAULT 'pending',
  resolved_at  TIMESTAMPTZ,
  resolved_by  UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT unique_join_request UNIQUE (group_id, user_id)
);

CREATE TRIGGER trg_group_join_requests_updated_at
  BEFORE UPDATE ON public.group_join_requests
  FOR EACH ROW EXECUTE FUNCTION public.handle_updated_at();

CREATE INDEX idx_group_join_requests_group_id ON public.group_join_requests (group_id);
CREATE INDEX idx_group_join_requests_user_id ON public.group_join_requests (user_id);
CREATE INDEX idx_group_join_requests_status ON public.group_join_requests (status);

-- 2. Functions: copy the full Step 4f block from this document
--    (is_group_owner, request_group_access, cancel_join_request,
--     approve_join_request, decline_join_request + the REVOKE statements).

-- 3. RLS changes
ALTER TABLE public.group_join_requests ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Requesters and group owners can read join requests"
  ON public.group_join_requests FOR SELECT
  TO authenticated
  USING (
    user_id = auth.uid()
    OR public.is_group_owner(group_id, auth.uid())
  );

-- Self-joining public groups is no longer allowed.
DROP POLICY "Users can join public groups within plan limits" ON public.group_members;

-- Group metadata becomes readable by all authenticated users (blocked page
-- for private links). Content tables keep their member-only policies.
DROP POLICY "Members see their groups; anyone sees public groups" ON public.groups;
CREATE POLICY "Authenticated users can read group metadata"
  ON public.groups FOR SELECT
  TO authenticated
  USING (true);
```

Existing memberships are untouched — current members stay members. Only the path INTO a group changes.

---

## 8. Migration — External Identification Layer

This migration adds an **optional, globally consistent external reference** to every
media item without changing the group-centric philosophy. Each item still owns its
internal `id` (UUID) and still belongs to exactly one group. Three new **nullable**
columns let an item point at a stable identifier from a trusted external provider
(TMDB for movies/TV, Open Library for books, RAWG for video games). Manual entries
leave all three columns `NULL` and behave exactly as before — identical manual
entries in different groups stay independent and unlinked.

Run this single block in the SQL Editor. It is additive and safe to run once; there
is no data backfill (existing rows simply keep `NULL`).

```sql
-- External identity layer for media_items.
-- external_id is a namespaced, provider-stable key that is IDENTICAL across all
-- groups for the same real-world work, e.g.:
--   tmdb:movie:693134      tmdb:tv:1396
--   openlibrary:book:OL45804W
--   rawg:game:3498
-- This makes future cross-group analytics (most-added works, popularity rankings)
-- a simple GROUP BY external_id, with no change to the per-group ownership model.
ALTER TABLE public.media_items
  ADD COLUMN IF NOT EXISTS external_id     TEXT,
  ADD COLUMN IF NOT EXISTS external_source TEXT,
  ADD COLUMN IF NOT EXISTS external_url    TEXT;

-- external_source is constrained to the providers we normalize. NULL = manual entry.
ALTER TABLE public.media_items
  ADD CONSTRAINT external_source_valid
    CHECK (external_source IS NULL OR external_source IN ('tmdb', 'openlibrary', 'rawg'));

-- external_id and external_source are set together or not at all.
ALTER TABLE public.media_items
  ADD CONSTRAINT external_id_with_source
    CHECK ((external_id IS NULL) = (external_source IS NULL));

COMMENT ON COLUMN public.media_items.external_id IS
  'Namespaced provider-stable id (e.g. tmdb:movie:693134). NULL for manual entries. Identical across all groups for the same work.';
COMMENT ON COLUMN public.media_items.external_source IS
  'Originating provider: tmdb | openlibrary | rawg. NULL for manual entries.';
COMMENT ON COLUMN public.media_items.external_url IS
  'Cached external page for the work (provider detail page). NULL for manual entries.';

-- Index for the future global-discovery / most-added rollups.
CREATE INDEX IF NOT EXISTS idx_media_items_external_id
  ON public.media_items (external_id);
```

**RLS / privileges:** nothing changes. The new columns ride the existing
`media_items` policies (§5e). `external_id` is intentionally **not** part of the
`added_by` immutability rule — re-linking a previously manual item to its external
work is a supported edit (any group member can do it, same as editing title/genre).

**Example future analytics query** (not built yet — the column makes it possible):

```sql
SELECT external_id, external_source, COUNT(*) AS times_added
FROM public.media_items
WHERE external_id IS NOT NULL
GROUP BY external_id, external_source
ORDER BY times_added DESC;
```

### External provider environment variables

The app reaches the providers from a **server-side** route handler
(`app/api/external-search/route.ts`) so API keys are never exposed to the browser.
Add these to `.env.local` (Open Library needs no key):

```env
# Movies + TV — https://www.themoviedb.org/settings/api  (v3 API key, free)
TMDB_API_KEY=

# Video games — https://rawg.io/apidocs  (free key, 20k requests/month)
RAWG_API_KEY=
```

If a key is missing or a provider is unreachable, search degrades gracefully to
manual entry — it never blocks adding an item.

---

## 9. Migration — Comments

If your database was created **before** the comments feature, run this single
block in the SQL Editor to add the `comments` table, its indexes, its
`updated_at` trigger and its four RLS policies. Fresh setups that followed the
steps above already include everything here — skip this section.

What it adds:

- A `comments` table: shared, per-item discussion. One row per comment, keyed by
  `media_item_id`, authored by `author_id` (FK to `profiles`).
- Read access that mirrors the parent item — group members for any group, plus
  any authenticated user for items in a **public** group (read-only). This is
  exactly the `consumption_records` visibility rule.
- Write = members only; edit your own; delete your own or (as group owner) any
  comment in your group.

It depends on `media_items`, `profiles`, `group_members`, `groups` and the
generic `handle_updated_at()` function (Step 4a). The full ready-to-paste script
also lives at `docs/migrations/2026-06-27_comments.sql`.

```sql
-- 1. Table
CREATE TABLE IF NOT EXISTS public.comments (
  id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  media_item_id  UUID NOT NULL REFERENCES public.media_items(id) ON DELETE CASCADE,
  author_id      UUID NOT NULL REFERENCES public.profiles(id)    ON DELETE CASCADE,
  body           TEXT NOT NULL,
  created_at     TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at     TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT comment_body_length CHECK (char_length(body) BETWEEN 1 AND 2000)
);

-- 2. Indexes
CREATE INDEX IF NOT EXISTS idx_comments_media_item_id ON public.comments (media_item_id);
CREATE INDEX IF NOT EXISTS idx_comments_author_id     ON public.comments (author_id);

-- 3. updated_at trigger (reuses handle_updated_at from Step 4a)
DROP TRIGGER IF EXISTS trg_comments_updated_at ON public.comments;
CREATE TRIGGER trg_comments_updated_at
  BEFORE UPDATE ON public.comments
  FOR EACH ROW EXECUTE FUNCTION public.handle_updated_at();

-- 4. RLS
ALTER TABLE public.comments ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Members and public viewers can read comments"
  ON public.comments FOR SELECT
  TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.media_items mi
      JOIN public.groups g ON g.id = mi.group_id
      WHERE mi.id = media_item_id
      AND (
        g.visibility = 'public'
        OR EXISTS (
          SELECT 1 FROM public.group_members gm
          WHERE gm.group_id = g.id AND gm.user_id = auth.uid()
        )
      )
    )
  );

CREATE POLICY "Group members can add comments"
  ON public.comments FOR INSERT
  TO authenticated
  WITH CHECK (
    author_id = auth.uid()
    AND EXISTS (
      SELECT 1 FROM public.media_items mi
      JOIN public.group_members gm ON gm.group_id = mi.group_id
      WHERE mi.id = media_item_id AND gm.user_id = auth.uid()
    )
  );

CREATE POLICY "Authors can edit their own comments"
  ON public.comments FOR UPDATE
  TO authenticated
  USING (author_id = auth.uid())
  WITH CHECK (author_id = auth.uid());

CREATE POLICY "Author or group owner can delete comments"
  ON public.comments FOR DELETE
  TO authenticated
  USING (
    author_id = auth.uid()
    OR EXISTS (
      SELECT 1 FROM public.media_items mi
      JOIN public.group_members gm ON gm.group_id = mi.group_id
      WHERE mi.id = media_item_id AND gm.user_id = auth.uid() AND gm.role = 'owner'
    )
  );

-- 5. Privileges (covered by the Step 2h ALTER DEFAULT PRIVILEGES; safe to repeat)
GRANT SELECT, INSERT, UPDATE, DELETE ON public.comments TO authenticated;
```

### Reading and writing comments from the app

The author's name is **not** stored on the comment — join to `profiles` for it
(disambiguating the FK like everywhere else):

```typescript
// Load a thread for one item, oldest first, with each author's nickname.
const { data } = await supabase
  .from("comments")
  .select("id, body, author_id, created_at, profile:profiles!comments_author_id_fkey(nickname)")
  .eq("media_item_id", itemId)
  .order("created_at", { ascending: true });

// Post a comment (author_id is enforced = auth.uid() by RLS).
await supabase
  .from("comments")
  .insert({ media_item_id: itemId, author_id: user.id, body });
```

---

## 10. Migration — Tags

Tags are stored in the existing `media_items.genre` column as a comma-separated
list (the column name is legacy; it holds the item's tag set — genres plus
enrichment/user tags like `Anime`, `RPG`, `Co-op`). No new table or column is
needed. This migration only **widens the length cap** from 100 to 255 chars so
several tags fit, and adds a trigram index so tag filtering stays fast. Fresh
setups that used the 255 check in §2e already have the width — they only need the
index. The full script also lives at `docs/migrations/2026-06-27_tags.sql`.

```sql
-- Widen the length check (was <= 100).
ALTER TABLE public.media_items DROP CONSTRAINT IF EXISTS genre_length;
ALTER TABLE public.media_items
  ADD CONSTRAINT genre_length CHECK (genre IS NULL OR char_length(genre) <= 255);

COMMENT ON COLUMN public.media_items.genre IS
  'Comma-separated tag list (genres + enrichment/user tags, e.g. "Action, Anime, Co-op"). Max 255 chars. Legacy column name; semantically the item tag set.';

-- Trigram index for fast tag substring matching.
CREATE EXTENSION IF NOT EXISTS pg_trgm;
CREATE INDEX IF NOT EXISTS idx_media_items_genre_trgm
  ON public.media_items USING gin (genre gin_trgm_ops);
```

**App side:** tags are edited with a chip editor (`components/ui/tag-input.tsx`)
in the Add/Edit dialogs, serialized to the comma string on save and split back on
load (`parseTags` / `serializeTags` in `lib/utils.ts`). On external link, the
provider enrichment fills the tags (TMDB/RAWG genres + a few RAWG gameplay tags
like Co-op/Anime); otherwise the user types their own. The media table renders
each tag as a toggle chip and the group page filters items by the selected tags
(`getItemTags` in `lib/utils.ts`).

---

## 11. Migration — Per-Member Item Status

If your database was created **before** statuses became per-member (i.e.
`media_items` still has a `status` column), run this migration. Fresh setups
that followed the steps above already include everything here — skip this
section.

What it changes:

- **Status moves off the shared item.** A new `item_statuses` table holds one
  row per (item, user). Each member of a group now has their **own independent**
  status for the same shared item — one member completing an item no longer
  changes anything for anyone else.
- **A missing row means `plan_to_consume`** ("Planned"), so rows exist only
  where a member's status diverges from the default, and new members see every
  item as Planned with zero writes.
- **Existing data is preserved per member:** every current member is seeded
  with `'completed'` where they personally have a `consumption_records` row,
  otherwise with the item's old shared status — i.e. exactly what they saw
  before the migration. Consumption rows of ex-members are mirrored to
  `'completed'` too, keeping the completed ⇄ consumed invariant global.
- **`media_items.status` is dropped**, together with its index. Everything else
  about the item (title, type, tags, metadata, external link) stays shared.
- **RLS:** statuses are readable by whoever can read the group's content (same
  rule as `consumption_records`; it also feeds the "everyone completed" star in
  the UI), but writable **only by their owner** (`user_id = auth.uid()`).

Deploy the matching frontend together with this migration — the old code writes
`media_items.status`, which this migration removes. The full ready-to-paste
script also lives at `docs/migrations/2026-07-08_per_member_status.sql`; the
same SQL follows here. Run it as **one** query in the SQL Editor.

```sql
-- 1. Table
CREATE TABLE IF NOT EXISTS public.item_statuses (
  id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  media_item_id  UUID NOT NULL REFERENCES public.media_items(id) ON DELETE CASCADE,
  user_id        UUID NOT NULL REFERENCES public.profiles(id)    ON DELETE CASCADE,
  status         item_status NOT NULL DEFAULT 'plan_to_consume',
  created_at     TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at     TIMESTAMPTZ NOT NULL DEFAULT NOW(),

  CONSTRAINT unique_item_status UNIQUE (media_item_id, user_id)
);

COMMENT ON TABLE public.item_statuses IS
  'Per-member progress status for a media item. One row per (item, user); a missing row means plan_to_consume. Status is personal — the shared media_items row carries no status.';
COMMENT ON COLUMN public.item_statuses.status IS
  'The member''s own progress: plan_to_consume (Planned) | consuming (In progress) | completed (Completed).';

-- 2. Indexes
CREATE INDEX IF NOT EXISTS idx_item_statuses_media_item_id ON public.item_statuses (media_item_id);
CREATE INDEX IF NOT EXISTS idx_item_statuses_user_id       ON public.item_statuses (user_id);

-- 3. updated_at trigger (reuses handle_updated_at from Step 4a)
DROP TRIGGER IF EXISTS trg_item_statuses_updated_at ON public.item_statuses;
CREATE TRIGGER trg_item_statuses_updated_at
  BEFORE UPDATE ON public.item_statuses
  FOR EACH ROW EXECUTE FUNCTION public.handle_updated_at();

-- 4. RLS (read = group-wide like consumption_records; write = own rows only)
ALTER TABLE public.item_statuses ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Members see item statuses in their groups"
  ON public.item_statuses FOR SELECT
  TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.media_items mi
      JOIN public.groups g ON g.id = mi.group_id
      WHERE mi.id = media_item_id
      AND (
        g.visibility = 'public'
        OR EXISTS (
          SELECT 1 FROM public.group_members gm
          WHERE gm.group_id = g.id AND gm.user_id = auth.uid()
        )
      )
    )
  );

CREATE POLICY "Users can set their own item status"
  ON public.item_statuses FOR INSERT
  TO authenticated
  WITH CHECK (
    user_id = auth.uid()
    AND EXISTS (
      SELECT 1 FROM public.media_items mi
      JOIN public.group_members gm ON gm.group_id = mi.group_id
      WHERE mi.id = media_item_id AND gm.user_id = auth.uid()
    )
  );

CREATE POLICY "Users can update their own item status"
  ON public.item_statuses FOR UPDATE
  TO authenticated
  USING (user_id = auth.uid())
  WITH CHECK (user_id = auth.uid());

CREATE POLICY "Users can delete their own item status"
  ON public.item_statuses FOR DELETE
  TO authenticated
  USING (user_id = auth.uid());

-- 5. Privileges (covered by the Step 2h ALTER DEFAULT PRIVILEGES; safe to repeat)
GRANT SELECT, INSERT, UPDATE, DELETE ON public.item_statuses TO authenticated;

-- 6a. Seed every CURRENT member with the status they effectively see today:
--     'completed' when they personally consumed the item, otherwise the item's
--     old shared status. Default-valued rows are skipped (no row = Planned).
INSERT INTO public.item_statuses (media_item_id, user_id, status)
SELECT
  mi.id,
  gm.user_id,
  CASE WHEN cr.id IS NOT NULL THEN 'completed'::item_status ELSE mi.status END
FROM public.media_items mi
JOIN public.group_members gm ON gm.group_id = mi.group_id
LEFT JOIN public.consumption_records cr
  ON cr.media_item_id = mi.id AND cr.user_id = gm.user_id
WHERE cr.id IS NOT NULL OR mi.status <> 'plan_to_consume'
ON CONFLICT (media_item_id, user_id) DO NOTHING;

-- 6b. Mirror any remaining consumption records (e.g. ex-members) so status
--     'completed' and a consumption row always travel together.
INSERT INTO public.item_statuses (media_item_id, user_id, status)
SELECT cr.media_item_id, cr.user_id, 'completed'::item_status
FROM public.consumption_records cr
ON CONFLICT (media_item_id, user_id) DO NOTHING;

-- 7. Drop the shared status from media_items
DROP INDEX IF EXISTS idx_media_items_status;
ALTER TABLE public.media_items DROP COLUMN IF EXISTS status;
```

### Reading and writing statuses from the app

```typescript
// The viewer's OWN statuses for a set of items (missing row = 'plan_to_consume').
const { data } = await supabase
  .from("item_statuses")
  .select("media_item_id, status")
  .eq("user_id", userId)
  .in("media_item_id", itemIds);

// Change MY status for one item (RLS guarantees user_id = auth.uid()).
await supabase
  .from("item_statuses")
  .upsert(
    { media_item_id: itemId, user_id: userId, status: nextStatus },
    { onConflict: "media_item_id,user_id" }
  );
```

The UI vocabulary for the three values is uniform across every media type and
every surface (filter pills, dropdowns, badges): **Planned / In progress /
Completed** (`getStatusLabel()` in `types/index.ts`). The "everyone completed"
star on an item row is derived in the UI: it appears when every **current**
group member has completed the item.

---

## 12. Migration — RLS Hardening

If your database was created **before 2026-07-23**, run this migration. It is a
**security fix** with no data change. Fresh setups that followed the corrected
policies in [Step 5d](#5d--group_members-policies) and
[Step 5e](#5e--media_items-policies) above already include everything here —
skip this section. The full ready-to-paste script also lives at
`docs/migrations/2026-07-23_rls_hardening.sql`.

### What was wrong

Five write policies correlated a group-membership check with the **bare column
name** `group_id`, inside a subquery that also selects from a table containing a
`group_id` column:

```sql
EXISTS (SELECT 1 FROM public.group_members gm
        WHERE gm.group_id = group_id          -- the bug
          AND gm.user_id = auth.uid() ...)
```

PostgreSQL resolves the unqualified `group_id` against the **innermost** scope
first. Because `gm` (group_members) has a `group_id` column, the bare `group_id`
binds to `gm.group_id`, **not** to the outer row being written. The predicate
becomes `gm.group_id = gm.group_id` — always true — so the whole `EXISTS`
degrades from _"is the caller a member/owner of **this** group"_ to _"is the
caller a member/owner of **any** group at all"_.

The app UI never triggers this (it always sends the correct `group_id`), which
is why it went unnoticed — but a direct PostgREST/API call could exploit it:

| Policy                              | Broken behaviour (before)                                                             |
| ----------------------------------- | ------------------------------------------------------------------------------------- |
| `media_items` INSERT                | a member of **any** group could insert an item into a group they do **not** belong to |
| `media_items` UPDATE                | a member of **any** group could edit items in a group they do **not** belong to; `added_by` immutability was also broken |
| `media_items` DELETE                | an owner of **any** group could delete items in a group they do **not** own (incl. a public group they only view) |
| `group_members` UPDATE / DELETE     | an owner of **any** group could change roles / kick members in a group they do **not** own |

### The fix

Every check is rewritten to use the `SECURITY DEFINER` helpers
`is_group_member(group_id, uid)` / `is_group_owner(group_id, uid)`. Passing
`group_id` as a **function argument** (at the top level of the policy, not inside
a `FROM group_members` subquery) makes the bare column bind to the target row,
eliminating the shadowing. Two intentional tightenings match the frontend
exactly: `added_by` stays immutable on UPDATE (fixed with an alias so it compares
NEW vs OLD), and a group **owner can no longer delete their own membership row**
(they delete the group instead; the UI never offers an owner "Leave").

```sql
-- 1. group_members — role updates: only the owner of THIS group
DROP POLICY IF EXISTS "Group owner can update member roles" ON public.group_members;
CREATE POLICY "Group owner can update member roles"
  ON public.group_members FOR UPDATE
  TO authenticated
  USING      (public.is_group_owner(group_id, auth.uid()))
  WITH CHECK (public.is_group_owner(group_id, auth.uid()));

-- 2. group_members — removals: a non-owner leaves; the owner removes someone else
DROP POLICY IF EXISTS "Owner can remove members; users can leave" ON public.group_members;
CREATE POLICY "Owner can remove members; users can leave"
  ON public.group_members FOR DELETE
  TO authenticated
  USING (
    (user_id = auth.uid() AND NOT public.is_group_owner(group_id, auth.uid()))
    OR (public.is_group_owner(group_id, auth.uid()) AND user_id <> auth.uid())
  );

-- 3. media_items — INSERT: only a member of THIS group, only as themselves
DROP POLICY IF EXISTS "Group members can add items" ON public.media_items;
CREATE POLICY "Group members can add items"
  ON public.media_items FOR INSERT
  TO authenticated
  WITH CHECK (
    added_by = auth.uid()
    AND public.is_group_member(group_id, auth.uid())
  );

-- 4. media_items — UPDATE: any member of THIS group; added_by immutable
DROP POLICY IF EXISTS "Group members can update items" ON public.media_items;
CREATE POLICY "Group members can update items"
  ON public.media_items FOR UPDATE
  TO authenticated
  USING (public.is_group_member(group_id, auth.uid()))
  WITH CHECK (
    public.is_group_member(group_id, auth.uid())
    AND added_by = (SELECT m.added_by FROM public.media_items m WHERE m.id = media_items.id)
  );

-- 5. media_items — DELETE: ANY member of THIS group (others get a notification)
DROP POLICY IF EXISTS "Item creator or group owner can delete items" ON public.media_items;
DROP POLICY IF EXISTS "Group members can delete items" ON public.media_items;
CREATE POLICY "Group members can delete items"
  ON public.media_items FOR DELETE
  TO authenticated
  USING (public.is_group_member(group_id, auth.uid()));
```

> The DELETE rule was also **loosened** on 2026-07-23: previously the item's
> creator or the group owner; now **any member** of the group may delete a shared
> item, and the other members are notified (see [§14](#14-migration--item-delete-notifications)).

**Expected result:** `Success. No rows returned`. Verify with:

```sql
SELECT tablename, policyname, cmd
  FROM pg_policies
  WHERE schemaname = 'public'
    AND tablename IN ('group_members', 'media_items')
  ORDER BY tablename, cmd, policyname;
```

---

## 13. Migration — Signup Email Allowlist

Optional hardening that gates account creation to a pre-approved list of email
addresses. Registration is otherwise fully open — `RegisterForm.tsx` calls
`supabase.auth.signUp()` in the browser with the public anon key, so any email
can register, and a browser-only check would be trivially bypassable via the API.
This migration enforces the allowlist **inside the database** using the
[Before User Created](https://supabase.com/docs/guides/auth/auth-hooks/before-user-created-hook)
auth hook, which Supabase runs before it writes any `auth.users` row. The full
ready-to-paste script also lives at `docs/migrations/2026-07-23_signup_allowlist.sql`.

### How it works

Supabase calls `hook_restrict_signup_to_allowlist(event)` before creating each
user. The function returns `'{}'` to allow the signup or an `{ error }` object to
deny it, after checking the (lowercased) signup email against `public.allowed_emails`.
Because it runs **before** user creation, a disallowed email is rejected
immediately: no `auth.users` / `profiles` / `subscriptions` rows are created and
no confirmation email is sent. `RegisterForm.tsx` maps the rejection to a friendly
"not on the invite list" message.

### Step 1 — Run the SQL

```sql
-- 1. The allowlist table
CREATE TABLE IF NOT EXISTS public.allowed_emails (
  email      TEXT PRIMARY KEY,            -- store lowercased
  note       TEXT,                        -- optional: whose email
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- No client access. RLS on + zero policies => anon/authenticated cannot read or
-- write it. The signup hook reads it via a SECURITY DEFINER function; the
-- dashboard Table Editor (service role) can still manage rows.
ALTER TABLE public.allowed_emails ENABLE ROW LEVEL SECURITY;

-- 2. The Before-User-Created hook function
CREATE OR REPLACE FUNCTION public.hook_restrict_signup_to_allowlist(event jsonb)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_email text;
BEGIN
  v_email := lower(event -> 'user' ->> 'email');

  IF v_email IS NOT NULL AND EXISTS (
    SELECT 1 FROM public.allowed_emails WHERE email = v_email
  ) THEN
    RETURN '{}'::jsonb;                   -- allow
  END IF;

  RETURN jsonb_build_object(              -- deny
    'error', jsonb_build_object(
      'http_code', 403,
      'message', 'This email is not on the invite list. Ask an admin to add you.'
    )
  );
END;
$$;

GRANT EXECUTE ON FUNCTION public.hook_restrict_signup_to_allowlist(jsonb) TO supabase_auth_admin;
REVOKE EXECUTE ON FUNCTION public.hook_restrict_signup_to_allowlist(jsonb) FROM authenticated, anon, public;

-- 3. Seed the allowlist (EDIT THESE — use lowercase)
INSERT INTO public.allowed_emails (email, note) VALUES
  ('you@example.com',   'me'),
  ('friend1@gmail.com', 'friend one')
ON CONFLICT (email) DO NOTHING;
```

**Expected result:** `Success. No rows returned`.

### Step 2 — Enable the hook (Dashboard)

1. Go to **Authentication → Hooks → "Before User Created"**.
2. **Enable** the hook.
3. Type = **Postgres**, Schema = **public**, Function = **`hook_restrict_signup_to_allowlist`**.
4. **Save**.

### Managing the list

- **Table Editor → `allowed_emails`** → add/remove rows (email must be lowercase), or
- **SQL Editor:**
  ```sql
  INSERT INTO public.allowed_emails (email, note)
    VALUES ('newfriend@gmail.com', 'someone') ON CONFLICT DO NOTHING;
  DELETE FROM public.allowed_emails WHERE email = 'someone@gmail.com';
  ```

The allowlist blocks **new** registrations only; it does not affect anyone who
already has an account, nor login.

---

## 14. Migration — Item-Delete Notifications

Paired with the [RLS Hardening](#12-migration--rls-hardening) change that lets
**any group member** delete a shared item: when a member deletes an item, the
**other** members are told. Join-request notifications are *derived* (the request
row still exists — DATA_MODEL §6.6), but a deleted item leaves nothing to query,
so this is the app's one **stored** notification channel. The full ready-to-paste
script lives at `docs/migrations/2026-07-23_item_delete_notifications.sql`.

### What it adds

- A `public.notifications` table (one row per recipient), written **only** by a
  `SECURITY DEFINER` trigger — nobody can forge a notification via the API.
- RLS so a user reads, marks-read, and dismisses **only their own** rows.
- A `BEFORE DELETE` trigger on `media_items` that inserts one `item_deleted`
  notification for every **other** current member of the group (never the
  deleter). The item's title/type and the group name are copied into `payload`
  so the notification still renders after the item is gone.

```sql
-- 1. Table
CREATE TABLE IF NOT EXISTS public.notifications (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id     UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,  -- recipient
  group_id    UUID REFERENCES public.groups(id)   ON DELETE CASCADE,
  actor_id    UUID REFERENCES public.profiles(id) ON DELETE SET NULL,          -- who acted
  type        TEXT NOT NULL,
  payload     JSONB NOT NULL DEFAULT '{}',
  read_at     TIMESTAMPTZ,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT notification_type_valid CHECK (type IN ('item_deleted'))
);

CREATE INDEX IF NOT EXISTS idx_notifications_user_unread
  ON public.notifications (user_id, created_at DESC) WHERE read_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_notifications_user
  ON public.notifications (user_id, created_at DESC);

-- 2. RLS — recipients manage only their own rows; NO insert policy (trigger only)
ALTER TABLE public.notifications ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Users read their own notifications"
  ON public.notifications FOR SELECT TO authenticated
  USING (user_id = auth.uid());

CREATE POLICY "Users update their own notifications"
  ON public.notifications FOR UPDATE TO authenticated
  USING (user_id = auth.uid()) WITH CHECK (user_id = auth.uid());

CREATE POLICY "Users delete their own notifications"
  ON public.notifications FOR DELETE TO authenticated
  USING (user_id = auth.uid());

GRANT SELECT, UPDATE, DELETE ON public.notifications TO authenticated;

-- 3. Trigger: notify the OTHER members on delete
CREATE OR REPLACE FUNCTION public.notify_item_deleted()
RETURNS TRIGGER
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_actor      UUID := auth.uid();
  v_group_name TEXT;
BEGIN
  SELECT name INTO v_group_name FROM public.groups WHERE id = OLD.group_id;
  INSERT INTO public.notifications (user_id, group_id, actor_id, type, payload)
  SELECT gm.user_id, OLD.group_id, v_actor, 'item_deleted',
         jsonb_build_object('item_title', OLD.title, 'item_type', OLD.type, 'group_name', v_group_name)
  FROM public.group_members gm
  WHERE gm.group_id = OLD.group_id
    AND gm.user_id IS DISTINCT FROM v_actor;   -- never notify the deleter
  RETURN OLD;
END;
$$;

DROP TRIGGER IF EXISTS trg_notify_item_deleted ON public.media_items;
CREATE TRIGGER trg_notify_item_deleted
  BEFORE DELETE ON public.media_items
  FOR EACH ROW EXECUTE FUNCTION public.notify_item_deleted();

REVOKE EXECUTE ON FUNCTION public.notify_item_deleted() FROM anon, authenticated;
```

**Expected result:** `Success. No rows returned`.

**Frontend follow-up (not SQL):** a bell/list that reads `notifications` for
`auth.uid()`, shows the unread count (`read_at IS NULL`), and stamps `read_at`
when opened — the same derived-vs-stored bell pattern already used for join
requests, but backed by this table. Deleting a whole group cascades its
`media_items` (and any rows this trigger writes) away, so group deletion produces
no "item deleted" spam.

---

## 15. Migration — "Not Interested" Status

Adds a **fourth** value to the per-member `item_status` enum: `not_interested`.
Fresh setups that followed Step 1 above already include it — skip this section.

What it changes:

- **A personal opt-out, not a progress step.** `not_interested` means "count me
  out of this one". It lives in `item_statuses` like every other status: one row
  per (item, user), writable only by its owner.
- **It is never a completion.** Setting it removes the member's
  `consumption_records` row, exactly like Planned or In progress.
- **It leaves the quorum (UI rule, no SQL).** The "everyone completed" marker
  skips members whose status is `not_interested`. If everybody else completed an
  item, the whole group still sees the marker — one member opting out no longer
  blocks it. The marker never appears when nobody is left to complete the item.
- **It only greys out the opting-out member's own view.** That member sees the
  row desaturated and semi-transparent, except the status control: on desktop
  hovering the row wakes up that one cell, on touch it never dims. Every other
  member's view is untouched.

The ready-to-paste script also lives at
`docs/migrations/2026-07-27_not_interested_status.sql`.

> ⚠️ **Run the two steps as two separate queries.** PostgreSQL will not let a new
> enum value be *used* in the same transaction that added it, so step 2 must run
> after step 1 has committed.

**Step 1 — run alone, first:**

```sql
ALTER TYPE public.item_status ADD VALUE IF NOT EXISTS 'not_interested';
```

**Step 2 — run after step 1 succeeded:**

```sql
COMMENT ON COLUMN public.item_statuses.status IS
  'The member''s own progress: plan_to_consume (Planned) | consuming (In progress) | completed (Completed) | not_interested (Not interested — personal opt-out, greyed out for that member only).';

-- Invariant repair: "not interested" is never a completion, so it must never
-- travel with a consumption record. A no-op on a clean database — kept so the
-- script stays safe to re-run.
DELETE FROM public.consumption_records cr
USING public.item_statuses s
WHERE s.media_item_id = cr.media_item_id
  AND s.user_id       = cr.user_id
  AND s.status        = 'not_interested';
```

**Expected result:** `Success. No rows returned` for both steps. Verify with:

```sql
SELECT unnest(enum_range(NULL::item_status));
-- plan_to_consume, consuming, completed, not_interested
```

**No RLS changes.** The existing `item_statuses` policies already cover the new
value: readable by whoever can read the group's content (which is what lets the
group page skip opted-out members in the "everyone completed" check), writable
only by `user_id = auth.uid()`.

---

## 16. Migration — Item Artwork

Adds **one nullable column** to `media_items` so an item can carry its poster,
cover or key art:

```sql
image_url TEXT NULL
```

**We store the link, not the file.** The image stays on the provider's CDN
(`image.tmdb.org`, `covers.openlibrary.org`, `media.rawg.io`) and is fetched by
the viewer's browser, so the feature costs **zero Supabase Storage and zero
egress** — which matters on the free tier (§ 5). The full trade-off, including
what link rot costs us and how the UI absorbs it, is in
[DATA_MODEL § 6.10](DATA_MODEL.md#610-why-artwork-is-linked-not-stored).

Run the script in `docs/migrations/2026-09-19_item_artwork.sql`, or this block
in the SQL Editor:

```sql
ALTER TABLE public.media_items
  ADD COLUMN IF NOT EXISTS image_url TEXT;

-- https only, provider image hosts only, length-capped.
ALTER TABLE public.media_items
  DROP CONSTRAINT IF EXISTS image_url_provider_host;
ALTER TABLE public.media_items
  ADD CONSTRAINT image_url_provider_host
    CHECK (
      image_url IS NULL
      OR (
        char_length(image_url) <= 500
        AND image_url ~ '^https://(image\.tmdb\.org|covers\.openlibrary\.org|media\.rawg\.io)/'
      )
    );

COMMENT ON COLUMN public.media_items.image_url IS
  'Poster/cover/key art for the item, as a LINK to the provider image CDN (never copied into Supabase Storage). NULL when unknown, unavailable, or removed by a member. Restricted by CHECK to image.tmdb.org | covers.openlibrary.org | media.rawg.io.';
```

**Expected result:** `Success. No rows returned`.

**Why the host allowlist:** any group member can `UPDATE media_items`, so an
unconstrained URL column would let one member point every other member's browser
at a server of their choosing. The CHECK is the authoritative guard;
`safeImageUrl()` in `lib/utils.ts` applies the identical rule in the app, when
writing **and** when rendering. Adding a provider means changing **both**.

**No RLS changes.** The column rides the existing `media_items` policies (§ 5e):
members of the item's group may write it exactly like `title`/`genre`/`metadata`,
and it is not part of the `added_by` immutability rule.

**No backfill.** Existing rows keep `NULL`. New items get their artwork from the
provider search payload at add time (no extra call). An item linked **before**
this migration gets one when a member opens **Edit → Fetch artwork**, which
spends a single provider call on demand — deliberately not a mass job, since the
free RAWG quota is shared by the whole app (§ 8).

---

## 17. Later migrations, in order

From here on the SQL lives only in `docs/migrations/`. Each file explains itself at the top and is
safe to run twice. Paste them one at a time, in this order.

| File | What it adds |
| --- | --- |
| `2026-09-19_item_artwork_backfill.sql` | Optional, only for the original database: artwork for 32 titles it already had |
| `2026-09-20_item_ratings.sql` | A 1–5 rating (moved by `2026-12-26_personal_rating`) |
| `2026-09-22_api_usage.sql` | The meter behind `/admin` |
| `2026-09-22_supabase_footprint.sql` | How much of the free plan is used |
| `2026-12-10_activity_notifications.sql` | Notifications for added titles and comments |
| `2026-12-10_favourite_people.sql` | Following people |
| `2026-12-25_admin_overview.sql` | The admin overview, and `migration_status()` |
| `2026-12-25_security_hardening.sql` | Closes functions to visitors. **Do not skip it** |
| `2026-12-26_favourite_cinemas.sql` | Favourite cinemas |
| `2026-12-26_personal_rating.sql` | The rating survives a change of status |
| `2026-12-31_nudges.sql` | Nudges between friends |
| `2026-12-31_write_limits.sql` | Ceilings on what one member can write |
| `2026-12-31_nudges_any_title.sql` | Nudges about a title that is in no group. Needs `2026-12-31_nudges.sql` |

`SELECT * FROM public.migration_status();` says which ones a database has had, up to 2026-12-26.
Tables and functions are described in [DATA_MODEL.md](DATA_MODEL.md) § 3.10–3.15.
