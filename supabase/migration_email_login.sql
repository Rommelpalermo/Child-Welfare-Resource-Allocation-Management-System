-- Before running: assign valid, unique email addresses to every active user.
-- Existing inactive users may have no email, but must have one before activation.
begin;

lock table users in access exclusive mode;

update users set email = nullif(lower(btrim(email)), '') where email is not null;

do $$
begin
  if exists (select 1 from users where email is not null and email !~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$') then
    raise exception 'Every provided account email must be valid; correct invalid emails before retrying.';
  end if;
  if exists (select 1 from users where status = 'active' and email is null) then
    raise exception 'Every active account needs an email before migrating to email login.';
  end if;
  if not exists (select 1 from users where role = 'admin' and status = 'active' and email is not null) then
    raise exception 'At least one active administrator needs an email before migrating to email login.';
  end if;
  if exists (select email from users where email is not null group by email having count(*) > 1) then
    raise exception 'Account email addresses must be unique, ignoring case and surrounding spaces.';
  end if;
end;
$$;

alter table users add constraint users_email_format_check check (
  email is null or (email = lower(btrim(email)) and email ~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$')
);
alter table users add constraint users_active_email_check check (status <> 'active' or email is not null);
create unique index users_email_unique on users (email) where email is not null;

commit;
