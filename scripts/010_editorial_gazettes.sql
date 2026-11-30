-- À appliquer dans Supabase après revue, avant de déployer l'interface de publication.
-- Les articles existants et les résultats sportifs ne sont pas modifiés.

create table if not exists public.editorial_gazettes (
  id uuid primary key default gen_random_uuid(),
  league_id uuid not null references public.leagues(id) on delete cascade,
  season_id uuid references public.seasons(id) on delete restrict,
  matchday_number integer check (matchday_number is null or matchday_number >= 1),
  headline text not null check (char_length(headline) between 1 and 220),
  excerpt text not null check (char_length(excerpt) between 1 and 1800),
  image_path text,
  status text not null default 'draft' check (status in ('draft', 'published')),
  published_at timestamptz,
  created_by uuid not null references auth.users(id),
  updated_by uuid not null references auth.users(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint editorial_gazette_day_has_season check (matchday_number is null or season_id is not null),
  constraint editorial_gazette_league_id_unique unique (league_id, id)
);

create unique index if not exists editorial_gazette_one_per_day
  on public.editorial_gazettes (league_id, season_id, matchday_number)
  where matchday_number is not null;
create index if not exists editorial_gazette_history
  on public.editorial_gazettes (league_id, created_at desc);

create table if not exists public.editorial_league_features (
  league_id uuid primary key references public.leagues(id) on delete cascade,
  mode text not null check (mode in ('automatic', 'gazette')),
  gazette_id uuid,
  updated_by uuid not null references auth.users(id),
  updated_at timestamptz not null default now(),
  constraint editorial_feature_mode_check check (
    (mode = 'automatic' and gazette_id is null) or
    (mode = 'gazette' and gazette_id is not null)
  ),
  constraint editorial_feature_same_league foreign key (league_id, gazette_id)
    references public.editorial_gazettes (league_id, id)
);

alter table public.editorial_gazettes enable row level security;
alter table public.editorial_league_features enable row level security;
-- Aucune politique de lecture/écriture navigateur : les actions serveur vérifient
-- l'utilisateur Auth, puis utilisent la clé service role uniquement côté serveur.

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'gazette-covers', 'gazette-covers', true, 5242880,
  array['image/jpeg', 'image/png', 'image/webp']
)
on conflict (id) do update set
  public = excluded.public,
  file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;
-- Aucun droit d'upload général au navigateur. Une action serveur autorisée
-- crée un jeton temporaire pour un chemin précis, puis vérifie le fichier.
