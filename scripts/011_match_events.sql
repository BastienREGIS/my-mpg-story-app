-- À appliquer avant de déployer le formulaire séparant bonus et événements.
-- Cette migration copie les anciens coachings sans effacer les lignes d'origine.

create table if not exists public.match_events (
  id uuid primary key default gen_random_uuid(),
  match_id uuid not null references public.matches(id) on delete cascade,
  team_id uuid not null references public.teams(id),
  manager_id uuid not null references public.managers(id),
  event_type text not null check (event_type in (
    'coaching_goal',
    'coaching_assist',
    'coaching_scorer_out_win',
    'coaching_scorer_out_loss',
    'captain_mpg_goal'
  )),
  highlight boolean not null default false,
  is_active boolean not null default true,
  legacy_bonus_id uuid unique,
  created_at timestamptz not null default now()
);

create index if not exists match_events_match_id_idx on public.match_events(match_id);
create unique index if not exists match_events_one_active_kind_per_team
  on public.match_events (match_id, team_id, event_type) where is_active = true;
alter table public.match_events enable row level security;
drop policy if exists "public read match_events" on public.match_events;
create policy "public read match_events"
  on public.match_events for select to anon, authenticated using (true);

insert into public.match_events (
  match_id, team_id, manager_id, event_type, highlight, legacy_bonus_id, created_at
)
select
  b.match_id,
  case when home.manager_id = b.manager_id then home.id else away.id end,
  b.manager_id,
  case b.bonus_outcome
    when 'coaching_winning' then 'coaching_goal'
    when 'coaching_winning_despite_scorer_out' then 'coaching_scorer_out_win'
    when 'coaching_losing' then 'coaching_scorer_out_loss'
  end,
  coalesce(b.highlight, false),
  b.id,
  coalesce(b.created_at, now())
from public.match_bonuses b
join public.matches m on m.id = b.match_id
join public.teams home on home.id = m.home_team_id
join public.teams away on away.id = m.away_team_id
where b.bonus_type = 'coaching'
  and b.bonus_outcome in (
    'coaching_winning', 'coaching_winning_despite_scorer_out', 'coaching_losing'
  )
  and b.manager_id in (home.manager_id, away.manager_id)
on conflict do nothing;

-- Les anciens enregistrements restent consultables. Les lectures des bonus officiels
-- excluent « coaching » ; un bonus absent reste de statut inconnu.
create unique index if not exists match_bonuses_one_official_per_manager
  on public.match_bonuses (match_id, manager_id)
  where bonus_type <> 'coaching';
