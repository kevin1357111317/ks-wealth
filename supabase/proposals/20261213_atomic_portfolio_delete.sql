-- Review only. Apply after migration history reconciliation.
-- Keep existing user permissions. A missing or changed link aborts both deletes.
create function public.delete_portfolio_position(p_item uuid, p_stock text, p_expected_ids bigint[])
returns void language plpgsql security invoker set search_path = ''
as $$
declare
  family uuid;
  actual_ids bigint[];
begin
  select household_id into strict family from public.klfan_stocks
    where key = p_stock for update;
  select coalesce(array_agg(id order by id), '{}'::bigint[]) into actual_ids
    from (select id from public.klfan_transactions where stock_key = p_stock
          order by id for update) locked;
  if actual_ids is distinct from p_expected_ids then
    raise exception '交易已更新，請重新整理後再確認';
  end if;
  delete from public.financial_items where id = p_item and household_id = family
    and portfolio_stock_key = p_stock;
  if not found then raise exception '找不到連動資產'; end if;
  delete from public.klfan_stocks where key = p_stock and household_id = family;
  if not found then raise exception '無法刪除標的'; end if;
end;
$$;
revoke all on function public.delete_portfolio_position(uuid,text,bigint[]) from public, anon;
grant execute on function public.delete_portfolio_position(uuid,text,bigint[]) to authenticated;
