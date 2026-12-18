-- Optional. Apply only in the intended environment after approving data reuse.
create table if not exists public.bin_verified_snapshots (
  gss_code text not null references public.bin_councils(gss_code),
  postcode text not null,
  payload jsonb not null,
  verified_at timestamptz not null,
  primary key (gss_code, postcode),
  check (payload->>'gss_code' = gss_code and payload->>'postcode' = postcode)
);
alter table public.bin_verified_snapshots enable row level security;
revoke all on public.bin_verified_snapshots from public, anon, authenticated;
grant select, insert, update on public.bin_verified_snapshots to service_role;
