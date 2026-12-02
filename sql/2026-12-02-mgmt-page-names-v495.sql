-- v4.95 (2026-12-02): the database names the front office's pages as the Season 2 site does (built as v4.96 and folded
-- into v4.95 before it shipped). FAQ rewrite audit, item 25 (docs/audits/2026-12-01-faq-rewrite-gaps.md): one Owner
-- permission had three names. The site's settings row said "Waivers" (the site part of v4.95 renames it "Waivers and
-- bidding", since it gates the Bidding tab, live bids and waiver claims), while
-- the database's refusals said "Free agents moves" (market_claim, market_bid) and every other refusal named a page by its
-- Season 1 name through mgmt_page_label ("Lineup builder", "Schedule", "Trade Hub", "Free agents", "Management"). Since
-- the v5.00 flip chelgamingleague.com serves only the Season 2 site (tools/site-build.cjs ROOT "s2"), whose Team HQ calls
-- them Lineups, Game nights, Trades, Waivers and bidding and Front office (src/s2/js/pages/hq.js MGMT_PAGES), so a
-- manager read a refusal naming a page they cannot find.
--
-- 1. mgmt_page_label returns the Season 2 names. Its callers are refusals only (mgmt_gate, mgmt_request_move,
--    _market_ctx, set_team_mgmt_policy): nothing stores the label or compares against it (read 2026-12-02).
-- 2. market_claim and market_bid: the refusal to a seat whose Owner approves its waiver and bidding moves says so in those
--    words. Patched by text: each anchor is the full exact string and must match exactly once.
-- CREATE OR REPLACE keeps each function's grants, owner, SECURITY DEFINER and search_path; the self-checks below raise if
-- a name, a message or a grant is not what this record means.
--
-- Rehearsal, 2026-12-02: this file, then a probe, in one transaction on the live database, rolled back by a closing raise.
--   T1 the labels read Waivers and bidding, Lineups and Front office; T2 and T3 the claim and bid refusals read "this
--   seat's waiver and bidding moves"; T4 the only function left saying "Free agents moves" is save_market_board, in a
--   comment no member reads; the self-checks passed (grants, SECURITY DEFINER and search_path kept).
--   Result: REHEARSAL OK: T1 labels [Waivers and bidding|Lineups|Front office] T2 claim [Your Owner approves this
--   seat''s waiver and bidding moves, and the fir] T3 bid [Your Owner approves this seat''s waiver and bidding moves, and
--   a live ] T4 still saying Free agents moves: [save_market_board]
--   Afterwards mgmt_page_label('freeagents') still read Free agents and market_claim the old words: nothing stuck.
-- Applied as migration v495_mgmt_page_names; tools/sql/grant-audit.sql returned zero rows.

-- 1. the page names
create or replace function public.mgmt_page_label(p_page text)
 returns text
 language sql
 immutable
as $function$
  /* v4.95: the Season 2 site's names (src/s2/js/pages/hq.js MGMT_PAGES and HQ_TABS); was Lineup builder, Schedule, Trade
     Hub, Free agents and Management. One permission, freeagents, gates waiver claims and Saturday bids */
  select case p_page when 'roster' then 'Roster' when 'lines' then 'Lineups' when 'schedule' then 'Game nights'
                     when 'gamestats' then 'Game stats' when 'tradehub' then 'Trades' when 'freeagents' then 'Waivers and bidding'
                     when 'draft' then 'Draft' when 'management' then 'Front office' else coalesce(p_page,'?') end
$function$;

-- 2. the claim and bid refusals
do $patch$
declare r record; d text; n int;
begin
  for r in select * from (values
      ('public.market_claim(uuid,uuid)'::regprocedure,
       $o$'Your Owner approves this seat''s Free agents moves, and the first claim on a waiver wins at once, so ask your Owner to make the claim.'$o$,
       $n$'Your Owner approves this seat''s waiver and bidding moves, and the first claim on a waiver wins at once, so ask your Owner to make the claim.'$n$),
      ('public.market_bid(uuid,uuid,bigint)'::regprocedure,
       $o$'Your Owner approves this seat''s Free agents moves, and a live bid cannot wait for approval, so ask your Owner to bid.'$o$,
       $n$'Your Owner approves this seat''s waiver and bidding moves, and a live bid cannot wait for approval, so ask your Owner to bid.'$n$)
    ) v(f, o, nw)
  loop
    d := pg_get_functiondef(r.f);
    n := (length(d) - length(replace(d, r.o, ''))) / length(r.o);
    if n <> 1 then raise exception 'v4.95: the anchor in % matched % times', r.f, n; end if;
    execute replace(d, r.o, r.nw);
  end loop;
end $patch$;

-- 3. self-checks
do $chk$
declare f text;
begin
  if public.mgmt_page_label('freeagents') <> 'Waivers and bidding' or public.mgmt_page_label('lines') <> 'Lineups'
     or public.mgmt_page_label('schedule') <> 'Game nights' or public.mgmt_page_label('tradehub') <> 'Trades'
     or public.mgmt_page_label('management') <> 'Front office' or public.mgmt_page_label('roster') <> 'Roster'
     or public.mgmt_page_label('draft') <> 'Draft' or public.mgmt_page_label(null) <> '?' then
    raise exception 'v4.95 check: mgmt_page_label does not return the Season 2 names';
  end if;
  foreach f in array array['public.market_claim(uuid,uuid)', 'public.market_bid(uuid,uuid,bigint)'] loop
    if position('Free agents' in pg_get_functiondef(f::regprocedure)) > 0
       or position('this seat''''s waiver and bidding moves' in pg_get_functiondef(f::regprocedure)) = 0 then
      raise exception 'v4.95 check: % still says Free agents, or lacks the new refusal', f;
    end if;
    if not (select prosecdef from pg_proc where oid = f::regprocedure)
       or (select proconfig from pg_proc where oid = f::regprocedure) is distinct from array['search_path=""']
       or has_function_privilege('anon', f, 'execute') or not has_function_privilege('authenticated', f, 'execute') then
      raise exception 'v4.95 check: % lost its SECURITY DEFINER, search_path or grants', f;
    end if;
  end loop;
end $chk$;
