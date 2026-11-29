create table public.recipes (
    id text primary key check (id ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
    name text not null check (btrim(name) <> ''),
    ingredients text[] not null default '{}'
);

create table public.recipe_steps (
    recipe_id text not null references public.recipes(id) on delete cascade,
    position integer not null check (position > 0),
    id text not null check (id ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
    name text not null check (btrim(name) <> ''),
    duration_seconds integer not null check (duration_seconds > 0),
    active boolean not null,
    temperature_celsius smallint check (temperature_celsius > 0),
    primary key (recipe_id, position),
    unique (recipe_id, id)
);

create table public.recipe_step_equipment (
    recipe_id text not null,
    step_position integer not null,
    kind text not null check (kind in ('burner', 'pot', 'pan', 'oven')),
    quantity integer not null check (quantity > 0),
    primary key (recipe_id, step_position, kind),
    foreign key (recipe_id, step_position)
        references public.recipe_steps(recipe_id, position) on delete cascade
);

-- A prerequisite must be an earlier step of the same recipe, so cycles are impossible.
create table public.recipe_step_dependencies (
    recipe_id text not null,
    step_position integer not null,
    prerequisite_position integer not null check (prerequisite_position < step_position),
    primary key (recipe_id, step_position, prerequisite_position),
    foreign key (recipe_id, step_position)
        references public.recipe_steps(recipe_id, position) on delete cascade,
    foreign key (recipe_id, prerequisite_position)
        references public.recipe_steps(recipe_id, position) deferrable initially deferred
);

create index recipe_step_dependencies_prerequisite_idx
    on public.recipe_step_dependencies (recipe_id, prerequisite_position);

create view public.recipe_catalog with (security_invoker = true) as
select
    recipe.id,
    recipe.name,
    recipe.ingredients,
    coalesce((
        select jsonb_agg(jsonb_build_object(
            'id', step.id,
            'name', step.name,
            'duration_seconds', step.duration_seconds,
            'active', step.active,
            'temperature_celsius', step.temperature_celsius,
            'equipment', coalesce((
                select jsonb_object_agg(equipment.kind, equipment.quantity)
                from public.recipe_step_equipment as equipment
                where equipment.recipe_id = step.recipe_id
                    and equipment.step_position = step.position
            ), '{}'::jsonb),
            'depends_on', coalesce((
                select jsonb_agg(prerequisite.id order by prerequisite.position)
                from public.recipe_step_dependencies as dependency
                join public.recipe_steps as prerequisite
                    on prerequisite.recipe_id = dependency.recipe_id
                    and prerequisite.position = dependency.prerequisite_position
                where dependency.recipe_id = step.recipe_id
                    and dependency.step_position = step.position
            ), '[]'::jsonb)
        ) order by step.position)
        from public.recipe_steps as step
        where step.recipe_id = recipe.id
    ), '[]'::jsonb) as steps
from public.recipes as recipe;

alter table public.recipes enable row level security;
alter table public.recipe_steps enable row level security;
alter table public.recipe_step_equipment enable row level security;
alter table public.recipe_step_dependencies enable row level security;

create policy catalog_read on public.recipes
    for select to anon, authenticated using (true);
create policy catalog_read on public.recipe_steps
    for select to anon, authenticated using (true);
create policy catalog_read on public.recipe_step_equipment
    for select to anon, authenticated using (true);
create policy catalog_read on public.recipe_step_dependencies
    for select to anon, authenticated using (true);

revoke all on table public.recipes, public.recipe_steps, public.recipe_step_equipment,
    public.recipe_step_dependencies, public.recipe_catalog from public, anon, authenticated;
grant select on table public.recipes, public.recipe_steps, public.recipe_step_equipment,
    public.recipe_step_dependencies, public.recipe_catalog to anon, authenticated;

create schema k_stolu_private;
revoke all on schema k_stolu_private from public, anon, authenticated;

create table k_stolu_private.cooking_feedback (
    id uuid primary key default gen_random_uuid(),
    dishes_hot text not null check (dishes_hot in ('all', 'some', 'none')),
    created_at timestamptz not null default now()
);

revoke all on table k_stolu_private.cooking_feedback from public, anon, authenticated;
alter table k_stolu_private.cooking_feedback enable row level security;
