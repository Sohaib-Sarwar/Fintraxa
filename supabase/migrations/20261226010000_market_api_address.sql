-- The market data service is now Nirkh. Its Vercel address stays the same when the
-- GitHub repository is renamed; the GitHub Pages address would not.
create or replace function market_private.request_snapshots()
 returns void
 language plpgsql
 security definer
 set search_path to ''
as $function$
declare
  v_base text := 'https://nirkh.vercel.app/api';
begin
  insert into market_private.snapshot_requests (request_id, feed) values
    (net.http_get(url := v_base || '/psx/stocks.json', timeout_milliseconds := 30000), 'psx'),
    (net.http_get(url := v_base || '/mufap/funds.json', timeout_milliseconds := 30000), 'mufap'),
    (net.http_get(url := v_base || '/psx/indices.json', timeout_milliseconds := 30000), 'psx_indices');
end;
$function$;
