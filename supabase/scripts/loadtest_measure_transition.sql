-- Đo thời gian chuyển trạng thái (Team Lead xác nhận 10 task test), rồi tự hoàn tác.
do $m$
declare
  t0 timestamptz; d numeric; s numeric := 0; m numeric := 0; n int := 0; r record;
begin
  perform set_config('request.jwt.claims', json_build_object('sub',
    (select id from public.profiles where role = 'LEAD' and status = 'ACTIVE' order by created_at limit 1), 'role', 'authenticated')::text, true);
  set local role authenticated;
  for r in select id from public.tasks where legacy_ref = 'LOADTEST' and status = 'TEST_OK' order by id limit 10 loop
    t0 := clock_timestamp();
    perform public.task_transition(r.id, 'DONE');
    d := extract(epoch from clock_timestamp() - t0) * 1000;
    s := s + d; m := greatest(m, d); n := n + 1;
  end loop;
  raise exception 'CHUYỂN TRẠNG THÁI: % task, trung bình % ms, lớn nhất % ms (đã hoàn tác)', n, round(s / greatest(n, 1), 1), round(m, 1);
end
$m$;
