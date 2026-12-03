-- v5.08 (2026-12-03): ruling R11, what a trade request's notices say about who can read it (review of v4.97 to v5.03,
-- v503-trade-appeals 4, site-book-tests 4, guides-vs-site 0).
--
-- Commissioner, 2026-12-03, asked "Send the fixes, with the EA ID lock and the two re-posted guides?": "Yes, send all". The
-- ruling: the commissioners can read every trade request (the routing ruling: ar_read, Rule 2.6), so nothing may promise
-- the player that it is private to the front office. Rule 2.3 paragraph 4, the case card, Team HQ and the filer's
-- confirmation change in the site part of this change; here, the two database notices:
--   notify_action_request, the seats' direct message: "It is private to your front office." becomes "The commissioners
--     can also read it; league staff never see it (Rule 2.3)."
--   notify_action_request, the filer's receipt: it said the request went to the club's management "not the league office",
--     and said so even where the club has no front office (the commissioners are told instead); it now says which.
-- Nothing else in the function changes (the abandonment branch is the dormant Rule 7.8 work, left alone).
--
-- Rehearsal: sql/2026-12-03-trade-request-privacy-v508.rehearsal.sql.
-- REHEARSAL (2026-12-03, main session, one execute_sql transaction, rolled back): raised "REHEARSAL OK (rolled back):
-- R0 before: DM says private true, DM says the commissioners can read it false, receipt says not the league office true,
-- receipt says the commissioners can read it false; with no front office the receipt says it went to the commissioners
-- false, the commissioner is told true; a complaint rings the commissioner true; R1 record ran; R2 DM says private false, DM
-- says the commissioners can read it true, receipt says not the league office false, receipt says the commissioners can
-- read it true; with no front office the receipt says it went to the commissioners true, the commissioner is told true; a
-- complaint rings the commissioner true". A first run stopped at the record's own self-check: the new comment quoted the
-- old receipt's words, which the check looks for; the comment was reworded.
-- Applied as migration v508_trade_request_privacy (2026-12-03), the patch block and self-checks below; its self-checks passed.

do $patch$
declare
  v_fn text[] := array['public.notify_action_request()', 'public.notify_action_request()'];
  v_old text[] := array[
    $o$'It is private to your front office. Read it and reply here: '||$o$,
    $o$'It went to '||coalesce(v_tn,'your club')||'''s management, not the league office. '||$o$];
  v_new text[] := array[
    $n$'The commissioners can also read it; league staff never see it (Rule 2.3). Read it and reply here: '||$n$,
    $n$/* v5.08 (commissioner, 2026-12-03, ruling R11): who has it, truly: the club's front office, which the commissioners may also
         read; or, where the club has no front office, the commissioners (the old receipt said the league office had no part, either way) */
      case when v_n = 0 then 'It went to the commissioners, because '||coalesce(v_tn,'your club')||' has no Owner, GM or AGM to receive it (Rule 2.3). '
           else 'It went to '||coalesce(v_tn,'your club')||'''s front office; the commissioners can also read it, and league staff never see it (Rule 2.3). ' end||$n$];
  i int; d text; n int;
begin
  if array_length(v_fn, 1) <> array_length(v_old, 1) or array_length(v_old, 1) <> array_length(v_new, 1) then
    raise exception 'v5.08: the patch arrays differ in length';
  end if;
  for i in 1 .. array_length(v_fn, 1) loop
    d := pg_get_functiondef(v_fn[i]::regprocedure);
    n := (length(d) - length(replace(d, v_old[i], ''))) / length(v_old[i]);
    if n <> 1 then raise exception 'v5.08: anchor % in % matched % times', i, v_fn[i], n; end if;
    d := replace(d, v_old[i], v_new[i]);
    if position(v_new[i] in d) = 0 then raise exception 'v5.08: patch % in % did not take', i, v_fn[i]; end if;
    execute d;
  end loop;
end $patch$;

-- self-checks: each must hold, or the migration fails and nothing is applied
do $check$
begin
  if position('private to your front office' in pg_get_functiondef('public.notify_action_request()'::regprocedure)) > 0
     or position('not the league office' in pg_get_functiondef('public.notify_action_request()'::regprocedure)) > 0 then
    raise exception 'v5.08 check: a notice still promises privacy';
  end if;
  if position('The commissioners can also read it; league staff never see it (Rule 2.3).' in pg_get_functiondef('public.notify_action_request()'::regprocedure)) = 0 then
    raise exception 'v5.08 check: the seats'' message';
  end if;
end $check$;
