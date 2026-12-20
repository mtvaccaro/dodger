-- Accounts: one row per signed-in person, their preferences, and their cars (the current one and every past move).
-- Ids are the auth provider's user ids.

create table users (
  id text primary key,
  email text,
  created_at timestamptz not null default now(),
  -- Set when the account is deleted. The row stays, with nothing else in it, so a session token that is still valid
  -- for a few seconds after the delete can't bring the account back.
  deleted_at timestamptz
);

-- The app's preferences as one object; the last write wins, by updated_at.
create table prefs (
  user_id text primary key references users (id) on delete cascade,
  data jsonb not null,
  updated_at timestamptz not null
);

-- A car is current while left_at is null, and history once it's set. Ids come from the device, so they are only
-- unique per user.
create table cars (
  user_id text not null references users (id) on delete cascade,
  id text not null,
  data jsonb not null,
  parked_at timestamptz not null,
  left_at timestamptz,
  ticket boolean,
  primary key (user_id, id)
);

-- One current car per user.
create unique index cars_current on cars (user_id) where left_at is null;

create index cars_history on cars (user_id, left_at desc) where left_at is not null;
