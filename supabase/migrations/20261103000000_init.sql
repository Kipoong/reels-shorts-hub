-- 릴스·쇼츠 저장 링크 통합 앱: 초기 스키마, 보안 규칙(RLS), 파트너 RPC

create extension if not exists pgcrypto with schema extensions;

-- ── 테이블 ───────────────────────────────────────────────

create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  share_token text not null unique,
  created_at timestamptz not null default now()
);

create table public.categories (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  name text not null,
  icon text not null default '📁',
  keywords text[] not null default '{}',
  sort_order int not null default 0,
  created_at timestamptz not null default now(),
  unique (user_id, name)
);

create table public.items (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  url text not null,
  normalized_url text not null,
  title text,
  description text,
  thumbnail_url text,
  source text not null check (source in ('instagram', 'facebook', 'threads', 'youtube', 'dm', 'other')),
  raw_text text,
  category_id uuid references public.categories (id) on delete set null,
  classified_by text not null default 'none' check (classified_by in ('keyword', 'ai', 'manual', 'none')),
  memo text,
  shared boolean not null default false,
  copied_from uuid references public.items (id) on delete set null,
  meta_status text not null default 'pending' check (meta_status in ('pending', 'done', 'failed')),
  created_at timestamptz not null default now(),
  unique (user_id, normalized_url)
);
create index items_user_created_idx on public.items (user_id, created_at desc);

create table public.partners (
  user_a uuid not null unique references auth.users (id) on delete cascade,
  user_b uuid not null unique references auth.users (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (user_a, user_b),
  check (user_a < user_b)
);

create table public.partner_invites (
  code text primary key check (code ~ '^[0-9]{6}$'),
  inviter_id uuid not null references auth.users (id) on delete cascade,
  expires_at timestamptz not null
);

create table public.hidden_shares (
  item_id uuid not null references public.items (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  primary key (item_id, user_id)
);

create table public.category_suggestions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  name text not null,
  example_item_id uuid references public.items (id) on delete set null,
  status text not null default 'pending' check (status in ('pending', 'approved', 'rejected')),
  created_at timestamptz not null default now()
);

-- ── 헬퍼 ─────────────────────────────────────────────────

create function public.partner_of(uid uuid) returns uuid
language sql stable security definer set search_path = public as $$
  select case when user_a = uid then user_b else user_a end
  from public.partners where user_a = uid or user_b = uid
$$;

-- 가입 시 프로필과 기본 카테고리 생성
create function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into public.profiles (id, share_token)
    values (new.id, encode(extensions.gen_random_bytes(24), 'hex'));
  insert into public.categories (user_id, name, icon, keywords, sort_order) values
    (new.id, '바이브코딩', '💻', array['커서','cursor','클로드','claude','gpt','프롬프트','노코드','바이브코딩','ai코딩','자동화'], 1),
    (new.id, '전자기기', '🔌', array['충전기','이어폰','노트북','태블릿','모니터','키보드','마우스','스마트워치'], 2),
    (new.id, '차량용품', '🚗', array['차량용','블랙박스','세차','타이어','방향제','거치대','카시트'], 3),
    (new.id, '생활용품', '🏠', array['수납','주방','청소','세제','욕실','정리','살림'], 4),
    (new.id, '운동기구', '🏋️', array['덤벨','요가','홈트','헬스','폼롤러','러닝','밴드'], 5);
  return new;
end $$;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- ── 보안 규칙 ────────────────────────────────────────────

alter table public.profiles enable row level security;
alter table public.categories enable row level security;
alter table public.items enable row level security;
alter table public.partners enable row level security;
alter table public.partner_invites enable row level security;
alter table public.hidden_shares enable row level security;
alter table public.category_suggestions enable row level security;

create policy "own profile" on public.profiles for select using (id = auth.uid());

create policy "own categories" on public.categories for all
  using (user_id = auth.uid()) with check (user_id = auth.uid());

create policy "own suggestions" on public.category_suggestions for all
  using (user_id = auth.uid()) with check (user_id = auth.uid());

create policy "read own or partner shared" on public.items for select using (
  user_id = auth.uid()
  or (
    shared
    and user_id = public.partner_of(auth.uid())
    and not exists (select 1 from public.hidden_shares h where h.item_id = items.id and h.user_id = auth.uid())
  )
);
create policy "insert own items" on public.items for insert with check (user_id = auth.uid());
create policy "update own items" on public.items for update using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy "delete own items" on public.items for delete using (user_id = auth.uid());

create policy "see my partnership" on public.partners for select
  using (user_a = auth.uid() or user_b = auth.uid());

create policy "see my invites" on public.partner_invites for select using (inviter_id = auth.uid());

create policy "see my hidden" on public.hidden_shares for select using (user_id = auth.uid());
create policy "hide partner shared" on public.hidden_shares for insert with check (
  user_id = auth.uid()
  and exists (
    select 1 from public.items i
    where i.id = item_id and i.shared and i.user_id = public.partner_of(auth.uid())
  )
);

-- ── RPC ──────────────────────────────────────────────────

create function public.create_partner_invite() returns text
language plpgsql security definer set search_path = public as $$
declare v_code text;
begin
  if public.partner_of(auth.uid()) is not null then
    raise exception '이미 파트너와 연결되어 있어요';
  end if;
  delete from public.partner_invites where inviter_id = auth.uid() or expires_at < now();
  loop
    v_code := lpad((floor(random() * 1000000))::int::text, 6, '0');
    exit when not exists (select 1 from public.partner_invites where code = v_code);
  end loop;
  insert into public.partner_invites (code, inviter_id, expires_at) values (v_code, auth.uid(), now() + interval '24 hours');
  return v_code;
end $$;

create function public.accept_partner_invite(p_code text) returns void
language plpgsql security definer set search_path = public as $$
declare v_inviter uuid;
begin
  select inviter_id into v_inviter from public.partner_invites where code = p_code and expires_at > now();
  if v_inviter is null then
    raise exception '초대 코드가 올바르지 않거나 만료되었어요';
  end if;
  if v_inviter = auth.uid() then
    raise exception '내 초대 코드는 입력할 수 없어요';
  end if;
  if public.partner_of(auth.uid()) is not null or public.partner_of(v_inviter) is not null then
    raise exception '이미 파트너와 연결되어 있어요';
  end if;
  insert into public.partners (user_a, user_b) values (least(v_inviter, auth.uid()), greatest(v_inviter, auth.uid()));
  delete from public.partner_invites where code = p_code;
end $$;

create function public.unlink_partner() returns void
language sql security definer set search_path = public as $$
  delete from public.partners where user_a = auth.uid() or user_b = auth.uid()
$$;

create function public.regenerate_share_token() returns text
language sql security definer set search_path = public as $$
  update public.profiles set share_token = encode(extensions.gen_random_bytes(24), 'hex')
  where id = auth.uid() returning share_token
$$;

-- 파트너 이메일 표시용 (설정 화면)
create function public.partner_email() returns text
language sql stable security definer set search_path = public as $$
  select email from auth.users where id = public.partner_of(auth.uid())
$$;

-- ── 실시간 동기화 ────────────────────────────────────────

alter publication supabase_realtime add table public.items, public.categories, public.category_suggestions;
