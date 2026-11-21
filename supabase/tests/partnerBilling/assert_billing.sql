-- Проверки после наката 0054 (partner_invoices + RPC + view просрочки).
-- Каждая — DO-блок, падающий raise exception с понятным текстом.

\echo '== 0054: первый счёт партнёра — 100 ₽, последующие — 3000 ₽ =='
do $$
declare
  v_admin uuid;
  v_result jsonb;
  v_id_1 uuid;
  v_id_2 uuid;
begin
  select id into v_admin from auth.users where email = 'admin@example.com';
  perform set_config('request.jwt.claims', jsonb_build_object('sub', v_admin)::text, true);

  select public.invoice_issue('cafe', 'shop-a', '2026-11') into v_result;
  if not (v_result ->> 'ok')::boolean then
    raise exception 'invoice_issue первого счёта отклонён: %', v_result;
  end if;
  if (v_result -> 'invoice' ->> 'amount_rubles')::integer <> 100 then
    raise exception 'первый счёт не по цене тестового месяца (100): %', v_result -> 'invoice' ->> 'amount_rubles';
  end if;
  v_id_1 := (v_result -> 'invoice' ->> 'id')::uuid;

  select public.invoice_issue('cafe', 'shop-a', '2026-12') into v_result;
  if not (v_result ->> 'ok')::boolean then
    raise exception 'invoice_issue второго счёта отклонён: %', v_result;
  end if;
  if (v_result -> 'invoice' ->> 'amount_rubles')::integer <> 3000 then
    raise exception 'второй счёт не по базовой цене (3000): %', v_result -> 'invoice' ->> 'amount_rubles';
  end if;
  v_id_2 := (v_result -> 'invoice' ->> 'id')::uuid;

  if v_id_1 = v_id_2 then
    raise exception 'два периода дали один и тот же id счёта';
  end if;
end $$;

\echo '== 0054: собственные точки (is_own) счетов не получают; период валидируется =='
do $$
declare
  v_admin uuid;
  v_result jsonb;
begin
  select id into v_admin from auth.users where email = 'admin@example.com';
  perform set_config('request.jwt.claims', jsonb_build_object('sub', v_admin)::text, true);

  select public.invoice_issue('cafe', 'shop-own', '2026-11') into v_result;
  if (v_result ->> 'ok')::boolean then
    raise exception 'собственной точке (shop-own) выставлен счёт: %', v_result;
  end if;

  -- XO — собственная точка из сида 0053.
  select public.invoice_issue('cafe', 'shop-xo-vsevolozhsk', '2026-11') into v_result;
  if (v_result ->> 'ok')::boolean then
    raise exception 'собственной точке (XO) выставлен счёт: %', v_result;
  end if;

  -- Несуществующему партнёру — отказ.
  select public.invoice_issue('cafe', 'shop-zzz', '2026-11') into v_result;
  if (v_result ->> 'ok')::boolean then
    raise exception 'несуществующей кофейне выставлен счёт: %', v_result;
  end if;

  -- Период вне YYYY-MM — отказ.
  select public.invoice_issue('cafe', 'shop-a', '2026-13') into v_result;
  if (v_result ->> 'ok')::boolean then
    raise exception 'период 2026-13 принят: %', v_result;
  end if;

  -- Партнёр (не админ) выставить не может.
  perform set_config('request.jwt.claims', jsonb_build_object('sub', (select id from auth.users where email = 'cafe-a@example.com'))::text, true);
  select public.invoice_issue('cafe', 'shop-a', '2027-05') into v_result;
  if (v_result ->> 'ok')::boolean then
    raise exception 'партнёр выставил счёт: %', v_result;
  end if;
end $$;

\echo '== 0054: повторная выставка активного счёта идемпотентна (дублей нет) =='
do $$
declare
  v_admin uuid;
  v_result jsonb;
  v_count integer;
begin
  select id into v_admin from auth.users where email = 'admin@example.com';
  perform set_config('request.jwt.claims', jsonb_build_object('sub', v_admin)::text, true);

  select public.invoice_issue('cafe', 'shop-a', '2026-11') into v_result;
  if not (v_result ->> 'ok')::boolean or not (v_result ->> 'already_exists')::boolean then
    raise exception 'повторная выставка не вернула существующий счёт: %', v_result;
  end if;
  select count(*) into v_count from public.partner_invoices where partner_kind = 'cafe' and partner_ref = 'shop-a';
  if v_count <> 2 then
    raise exception 'после повторной выставки счетов shop-a: % вместо 2', v_count;
  end if;
end $$;

\echo '== 0054: cancel → перевыставление разрешено (частичный unique отпускает период) =='
do $$
declare
  v_admin uuid;
  v_result jsonb;
  v_cancelled uuid;
  v_new uuid;
begin
  select id into v_admin from auth.users where email = 'admin@example.com';
  perform set_config('request.jwt.claims', jsonb_build_object('sub', v_admin)::text, true);

  v_cancelled := (select id from public.partner_invoices where partner_ref = 'shop-a' and period = '2026-12');
  select public.invoice_cancel(v_cancelled, 'перенос на следующий месяц') into v_result;
  if not (v_result ->> 'ok')::boolean then
    raise exception 'cancel отклонён: %', v_result;
  end if;

  select public.invoice_issue('cafe', 'shop-a', '2026-12') into v_result;
  if not (v_result ->> 'ok')::boolean or (v_result ->> 'already_exists')::boolean then
    raise exception 'перевыставление после cancel не прошло: %', v_result;
  end if;
  v_new := (v_result -> 'invoice' ->> 'id')::uuid;
  if v_new = v_cancelled then
    raise exception 'перевыставление вернуло отменённый счёт';
  end if;
  -- Комментарий отменённого сохранился.
  if (select comment from public.partner_invoices where id = v_cancelled) <> 'перенос на следующий месяц' then
    raise exception 'комментарий cancel не сохранился';
  end if;
  -- Повторный cancel — идемпотентен.
  select public.invoice_cancel(v_cancelled) into v_result;
  if not (v_result ->> 'ok')::boolean or not (v_result ->> 'already_cancelled')::boolean then
    raise exception 'повторный cancel не идемпотентен: %', v_result;
  end if;
end $$;

\echo '== 0054: mark_paid — оплата с комментарием и аудитом, повторный вызов не портит paid_at =='
do $$
declare
  v_admin uuid;
  v_result jsonb;
  v_invoice uuid;
  v_paid_at timestamptz;
  v_marked uuid;
begin
  select id into v_admin from auth.users where email = 'admin@example.com';
  perform set_config('request.jwt.claims', jsonb_build_object('sub', v_admin)::text, true);

  v_invoice := (select id from public.partner_invoices where partner_ref = 'shop-a' and period = '2026-12' and status = 'issued');
  select public.invoice_mark_paid(v_invoice, 'оплата по счёту') into v_result;
  if not (v_result ->> 'ok')::boolean then
    raise exception 'mark_paid отклонён: %', v_result;
  end if;
  select paid_at, paid_marked_by into v_paid_at, v_marked
  from public.partner_invoices where id = v_invoice;
  if v_paid_at is null or v_marked <> v_admin then
    raise exception 'paid_at/paid_marked_by не проставлены';
  end if;

  -- Повторный вызов по уже paid — ок, состояние не меняется.
  perform pg_sleep(0.01);
  select public.invoice_mark_paid(v_invoice, 'еще раз') into v_result;
  if not (v_result ->> 'ok')::boolean or not (v_result ->> 'already_paid')::boolean then
    raise exception 'повторный mark_paid не идемпотентен: %', v_result;
  end if;
  if (select paid_at from public.partner_invoices where id = v_invoice) <> v_paid_at then
    raise exception 'повторный mark_paid изменил paid_at';
  end if;
  if (select comment from public.partner_invoices where id = v_invoice) <> 'оплата по счёту' then
    raise exception 'повторный mark_paid перезаписал комментарий';
  end if;

  -- Партнёр оплату отметить не может.
  perform set_config('request.jwt.claims', jsonb_build_object('sub', (select id from auth.users where email = 'cafe-a@example.com'))::text, true);
  select public.invoice_mark_paid(v_invoice) into v_result;
  if (v_result ->> 'ok')::boolean then
    raise exception 'партнёр отметил оплату: %', v_result;
  end if;

  -- Оплаченный не отменить; несуществующий не отметить.
  perform set_config('request.jwt.claims', jsonb_build_object('sub', v_admin)::text, true);
  select public.invoice_cancel(v_invoice) into v_result;
  if (v_result ->> 'ok')::boolean then
    raise exception 'оплаченный счёт отменён: %', v_result;
  end if;
  select public.invoice_mark_paid('00000000-0000-0000-0000-000000000000') into v_result;
  if (v_result ->> 'ok')::boolean then
    raise exception 'несуществующий счёт отмечен оплаченным: %', v_result;
  end if;
end $$;

\echo '== 0054: RLS — партнёр читает только свои счета (read-only), бариста/гость — ничего =='
do $$
declare
  v_cafe uuid;
  v_barista uuid;
  v_guest uuid;
  v_admin uuid;
  v_seen integer;
begin
  select id into v_cafe from auth.users where email = 'cafe-a@example.com';
  select id into v_barista from auth.users where email = 'barista-a@example.com';
  select id into v_guest from auth.users where email = 'guest@example.com';
  select id into v_admin from auth.users where email = 'admin@example.com';

  -- У shop-b появится счёт ниже; сейчас у shop-a три строки (2026-11, 2026-12 paid, 2026-12 cancelled).
  set role authenticated;
  perform set_config('request.jwt.claims', jsonb_build_object('sub', v_cafe)::text, true);
  select count(*) into v_seen from public.partner_invoices where partner_kind = 'cafe' and partner_ref = 'shop-a';
  if v_seen <> 3 then raise exception 'партнёр видит % своих счетов вместо 3', v_seen; end if;
  select count(*) into v_seen from public.partner_invoices where partner_ref = 'shop-own';
  if v_seen <> 0 then raise exception 'партнёр видит чужие счета: %', v_seen; end if;

  -- Прямые записи отозваны: insert/update/delete.
  begin
    insert into public.partner_invoices (partner_kind, partner_ref, period, amount_rubles)
    values ('cafe', 'shop-a', '2027-09', 3000);
    raise exception 'партнёр вставил счёт напрямую';
  exception when insufficient_privilege then null; end;
  begin
    update public.partner_invoices set status = 'paid' where partner_ref = 'shop-a';
    raise exception 'партнёр обновил счёт напрямую';
  exception when insufficient_privilege then null; end;
  begin
    delete from public.partner_invoices where partner_ref = 'shop-a';
    raise exception 'партнёр удалил счёт напрямую';
  exception when insufficient_privilege then null; end;

  -- Бариста и гость — пусто.
  perform set_config('request.jwt.claims', jsonb_build_object('sub', v_barista)::text, true);
  select count(*) into v_seen from public.partner_invoices;
  if v_seen <> 0 then raise exception 'бариста увидел счета: %', v_seen; end if;
  perform set_config('request.jwt.claims', jsonb_build_object('sub', v_guest)::text, true);
  select count(*) into v_seen from public.partner_invoices;
  if v_seen <> 0 then raise exception 'гость увидел счета: %', v_seen; end if;

  -- Админ видит всё.
  perform set_config('request.jwt.claims', jsonb_build_object('sub', v_admin)::text, true);
  select count(*) into v_seen from public.partner_invoices where partner_ref = 'shop-a';
  if v_seen <> 3 then raise exception 'админ видит % счетов shop-a вместо 3', v_seen; end if;
  set role none;
end $$;

\echo '== 0054: просрочка на чтении — «вчера ещё issued — сегодня overdue» =='
do $$
declare
  v_shop_b_recent uuid;
  v_shop_b_old uuid;
  v_status_recent text;
  v_status_old text;
  v_boundary_young text;
  v_boundary_old text;
begin
  -- Директ-вставки под владельцем (postgres), минуя RPC: проверяем view.
  insert into public.partner_invoices (partner_kind, partner_ref, period, amount_rubles, issued_at)
  values ('cafe', 'shop-b', '2026-01', 3000, now() - interval '11 days')
  returning id into v_shop_b_old;
  insert into public.partner_invoices (partner_kind, partner_ref, period, amount_rubles, issued_at)
  values ('cafe', 'shop-b', '2026-02', 3000, now() - interval '1 day')
  returning id into v_shop_b_recent;

  select effective_status into v_status_old from public.partner_invoices_status_view where id = v_shop_b_old;
  if v_status_old <> 'overdue' then
    raise exception 'счёт 11-дневной давности не просрочен: %', v_status_old;
  end if;
  select effective_status into v_status_recent from public.partner_invoices_status_view where id = v_shop_b_recent;
  if v_status_recent <> 'issued' then
    raise exception 'вчерашний счёт просрочен: %', v_status_recent;
  end if;

  -- Граница ровно в 10 днях: младше льготы — issued, старше — overdue.
  insert into public.partner_invoices (partner_kind, partner_ref, period, amount_rubles, issued_at)
  values ('cafe', 'shop-b', '2026-03', 3000, now() - interval '10 days' + interval '1 minute');
  insert into public.partner_invoices (partner_kind, partner_ref, period, amount_rubles, issued_at)
  values ('cafe', 'shop-b', '2026-04', 3000, now() - interval '10 days' - interval '1 minute');
  select effective_status into v_boundary_young from public.partner_invoices_status_view
  where partner_kind = 'cafe' and partner_ref = 'shop-b' and period = '2026-03';
  select effective_status into v_boundary_old from public.partner_invoices_status_view
  where partner_kind = 'cafe' and partner_ref = 'shop-b' and period = '2026-04';
  if v_boundary_young <> 'issued' then raise exception 'граница: младше льготы должен оставаться issued: %', v_boundary_young; end if;
  if v_boundary_old <> 'overdue' then raise exception 'граница: старше льготы должен быть overdue: %', v_boundary_old; end if;

  -- Хранимый статус при этом не тронут — в таблице остаётся 'issued'.
  if (select status from public.partner_invoices where id = v_shop_b_old) <> 'issued' then
    raise exception 'просрочка записалась в таблицу — вычисляемый статус убит';
  end if;
end $$;

\echo '== 0054: invoice_issue_all — массовая выставка с пропуском is_own и неактивных =='
do $$
declare
  v_admin uuid;
  v_result jsonb;
begin
  select id into v_admin from auth.users where email = 'admin@example.com';
  perform set_config('request.jwt.claims', jsonb_build_object('sub', v_admin)::text, true);

  -- Активные: shop-a, shop-b, roaster-a → 3 новых; собственные: shop-own, XO → 2 пропуска.
  -- shop-paused / roaster-paused неактивны в каталоге — не участвуют вовсе.
  select public.invoice_issue_all('2027-01') into v_result;
  if not (v_result ->> 'ok')::boolean then
    raise exception 'invoice_issue_all отклонён: %', v_result;
  end if;
  if (v_result ->> 'issued')::integer <> 3
     or (v_result ->> 'skipped_own')::integer <> 2
     or (v_result ->> 'skipped_existing')::integer <> 0 then
    raise exception 'invoice_issue_all счётчики не сходятся: %', v_result;
  end if;
  -- Первый счёт ростерии — по цене тестового месяца.
  if (select amount_rubles from public.partner_invoices where partner_kind = 'roastery' and partner_ref = 'roaster-a' and period = '2027-01') <> 100 then
    raise exception 'первый счёт ростерии не по цене тестового месяца';
  end if;

  -- Повторный прогон — всё уже выставлено.
  select public.invoice_issue_all('2027-01') into v_result;
  if (v_result ->> 'issued')::integer <> 0 or (v_result ->> 'skipped_existing')::integer <> 3 then
    raise exception 'invoice_issue_all повторный прогон плодит дубли: %', v_result;
  end if;
end $$;

\echo '0054 ASSERTIONS PASSED'
