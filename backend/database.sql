-- CampusDrive upgrade. Run once in Supabase: SQL Editor > New query > Run.
-- Assumes the existing tables organizations, members and files.

-- Invite code so people can join a workspace
alter table organizations add column if not exists invite_code text unique
  default substr(replace(gen_random_uuid()::text, '-', ''), 1, 10);

-- Share links: only a hash of the token is stored
create table if not exists share_links (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references organizations(id) on delete cascade,
  file_id uuid not null references files(id) on delete cascade, -- deleting a file kills its links
  token_hash text not null unique,
  created_by uuid not null,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null,
  revoked_at timestamptz
);

-- Activity log: the file name is copied so history survives deletion
create table if not exists activity_logs (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references organizations(id) on delete cascade,
  user_id uuid,
  user_email text,
  action text not null,
  file_name text,
  created_at timestamptz not null default now()
);

-- Row level security: no policies, so only the backend (secret key) can read or write
alter table organizations enable row level security;
alter table members enable row level security;
alter table files enable row level security;
alter table folders enable row level security;
alter table share_links enable row level security;
alter table activity_logs enable row level security;

-- Quota check and insert in ONE transaction. The row lock makes parallel uploads wait.
create or replace function add_file(
  p_org uuid, p_folder uuid, p_name text, p_path text,
  p_size bigint, p_type text, p_user uuid, p_quota bigint
) returns jsonb language plpgsql as $$
declare
  v_used bigint;
  v_file files%rowtype;
begin
  perform 1 from organizations where id = p_org for update;
  select coalesce(sum(file_size), 0) into v_used from files where organization_id = p_org;

  if v_used + p_size > p_quota then
    return jsonb_build_object('ok', false, 'used', v_used);
  end if;

  insert into files (organization_id, folder_id, name, storage_path, file_size, mime_type, uploaded_by)
  values (p_org, p_folder, p_name, p_path, p_size, p_type, p_user)
  returning * into v_file;

  return jsonb_build_object('ok', true, 'file', to_jsonb(v_file) - 'storage_path');
end $$;

grant select, insert, update, delete on public.organizations, public.members, public.folders, public.files, public.share_links, public.activity_logs to service_role;
revoke execute on function add_file from public, anon, authenticated;
grant execute on function add_file to service_role;
