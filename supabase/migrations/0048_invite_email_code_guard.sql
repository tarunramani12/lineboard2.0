-- 0048: (1) an email invite now really sends an email; (2) a join code needs a head of department.
-- Works on top of 0035 (and later 0045): it only adds two triggers.

-- (1) New invite -> queue an email to the invited address (sent by the send-email function).
create function email_on_invite() returns trigger
language plpgsql security definer set search_path = public as $$
declare pname text; tname text; iname text;
begin
  select name into pname from projects where id = new.project_id;
  select name into tname from teams where id = new.team_id;
  select coalesce(nullif(display_name, ''), 'Someone') into iname from profiles where id = new.invited_by;
  perform queue_email(new.project_id, 'invite', new.email,
    jsonb_build_object('project', pname, 'team', tname, 'person', coalesce(iname, 'Someone'),
                       'hod', coalesce(new.is_hod, false), 'expires', new.expires_at));
  return new;
end $$;
create trigger invite_email after insert on invites for each row execute function email_on_invite();

-- (2) No join code for a department until it has a head (Acting never has one).
create function guard_join_code() returns trigger
language plpgsql security definer set search_path = public as $$
declare tag text;
begin
  select role_tag into tag from teams where id = new.team_id;
  if coalesce(tag, '') <> 'acting'
     and not exists (select 1 from member_teams where team_id = new.team_id and is_hod) then
    raise exception 'no_head_for_code' using errcode = 'P0001';
  end if;
  return new;
end $$;
create trigger join_code_needs_head before insert on join_codes for each row execute function guard_join_code();

revoke execute on function email_on_invite(), guard_join_code() from public, anon, authenticated;
