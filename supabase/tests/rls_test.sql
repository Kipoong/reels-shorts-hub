-- 보안 규칙 테스트. 트랜잭션 안에서 실행하고 마지막에 rollback 하므로 데이터가 남지 않는다.
begin;

-- 테스트 사용자 A(본인), B(파트너), C(제3자)
insert into auth.users (id, email, aud, role) values
  ('00000000-0000-0000-0000-00000000000a', 'a@test.local', 'authenticated', 'authenticated'),
  ('00000000-0000-0000-0000-00000000000b', 'b@test.local', 'authenticated', 'authenticated'),
  ('00000000-0000-0000-0000-00000000000c', 'c@test.local', 'authenticated', 'authenticated');

do $$ begin
  assert (select count(*) from public.categories where user_id = '00000000-0000-0000-0000-00000000000a') = 5,
    '가입 트리거가 카테고리 5개를 만들어야 함';
  assert (select length(share_token) from public.profiles where id = '00000000-0000-0000-0000-00000000000a') = 48,
    '가입 트리거가 share_token을 만들어야 함';
end $$;

insert into public.partners (user_a, user_b)
  values ('00000000-0000-0000-0000-00000000000a', '00000000-0000-0000-0000-00000000000b');

insert into public.items (id, user_id, url, normalized_url, source, shared, category_id) values
  ('10000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-00000000000a', 'https://a.com/s', 'https://a.com/s', 'other', true,
    (select id from public.categories where user_id = '00000000-0000-0000-0000-00000000000a' and name = '생활용품')),
  ('10000000-0000-0000-0000-000000000002', '00000000-0000-0000-0000-00000000000a', 'https://a.com/p', 'https://a.com/p', 'other', false, null),
  ('10000000-0000-0000-0000-000000000003', '00000000-0000-0000-0000-00000000000c', 'https://c.com/s', 'https://c.com/s', 'other', true, null);

insert into public.partner_invites (code, inviter_id, expires_at) values
  ('111111', '00000000-0000-0000-0000-00000000000b', now() + interval '1 day'),
  ('222222', '00000000-0000-0000-0000-00000000000c', now() - interval '1 minute');

-- B로 전환
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-00000000000b","role":"authenticated"}', true);

do $$
declare n int;
begin
  assert exists (select 1 from public.items where id = '10000000-0000-0000-0000-000000000001'), 'B는 A의 공유 항목을 봐야 함';
  assert not exists (select 1 from public.items where id = '10000000-0000-0000-0000-000000000002'), 'B는 A의 비공유 항목을 못 봐야 함';
  assert not exists (select 1 from public.items where id = '10000000-0000-0000-0000-000000000003'), 'B는 파트너가 아닌 C의 항목을 못 봐야 함';

  update public.items set memo = 'hack' where id = '10000000-0000-0000-0000-000000000001';
  get diagnostics n = row_count;
  assert n = 0, 'B는 A의 항목을 수정할 수 없어야 함';
  delete from public.items where id = '10000000-0000-0000-0000-000000000001';
  get diagnostics n = row_count;
  assert n = 0, 'B는 A의 항목을 삭제할 수 없어야 함';

  begin
    insert into public.hidden_shares (item_id, user_id) values ('10000000-0000-0000-0000-000000000002', '00000000-0000-0000-0000-00000000000b');
    assert false, 'B는 A의 비공유 항목을 숨길 수 없어야 함';
  exception when insufficient_privilege then null;
  end;
  begin
    insert into public.hidden_shares (item_id, user_id) values ('10000000-0000-0000-0000-000000000003', '00000000-0000-0000-0000-00000000000b');
    assert false, 'B는 C의 항목을 숨길 수 없어야 함';
  exception when insufficient_privilege then null;
  end;

  insert into public.hidden_shares (item_id, user_id) values ('10000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-00000000000b');
  assert not exists (select 1 from public.items where id = '10000000-0000-0000-0000-000000000001'), '숨긴 항목은 B에게서 사라져야 함';

  begin
    perform public.accept_partner_invite('111111');
    assert false, '자기 초대 코드는 실패해야 함';
  exception when others then
    assert sqlerrm in ('내 초대 코드는 입력할 수 없어요', '이미 파트너와 연결되어 있어요'), sqlerrm;
  end;
end $$;

-- C로 전환
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-00000000000c","role":"authenticated"}', true);

do $$ begin
  assert not exists (select 1 from public.items where user_id = '00000000-0000-0000-0000-00000000000a'), 'C는 A의 항목을 하나도 못 봐야 함';
  begin
    perform public.accept_partner_invite('222222');
    assert false, '만료된 코드는 실패해야 함';
  exception when others then
    assert sqlerrm = '초대 코드가 올바르지 않거나 만료되었어요', sqlerrm;
  end;
  begin
    perform public.accept_partner_invite('111111');
    assert false, '이미 연결된 사람의 코드는 실패해야 함';
  exception when others then
    assert sqlerrm = '이미 파트너와 연결되어 있어요', sqlerrm;
  end;
end $$;

-- A로 전환
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-00000000000a","role":"authenticated"}', true);

do $$ begin
  assert exists (select 1 from public.items where id = '10000000-0000-0000-0000-000000000001'), 'B가 숨겨도 A에게는 보여야 함';
  delete from public.categories where user_id = '00000000-0000-0000-0000-00000000000a' and name = '생활용품';
  assert (select category_id from public.items where id = '10000000-0000-0000-0000-000000000001') is null,
    '카테고리를 지우면 항목은 미분류가 되어야 함';
  assert public.partner_of('00000000-0000-0000-0000-00000000000a') = '00000000-0000-0000-0000-00000000000b', 'partner_of';
end $$;

rollback;
