-- Row-Level Security (RLS) policies scoped by `app.current_user_id`
ALTER TABLE carts ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS carts_user_isolation ON carts;
CREATE POLICY carts_user_isolation ON carts
  USING (user_id = NULLIF(current_setting('app.current_user_id', true), '')::uuid)
  WITH CHECK (user_id = NULLIF(current_setting('app.current_user_id', true), '')::uuid);

ALTER TABLE orders ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS orders_user_isolation ON orders;
CREATE POLICY orders_user_isolation ON orders
  USING (user_id = NULLIF(current_setting('app.current_user_id', true), '')::uuid)
  WITH CHECK (user_id = NULLIF(current_setting('app.current_user_id', true), '')::uuid);

ALTER TABLE confirmations ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS confirmations_user_isolation ON confirmations;
CREATE POLICY confirmations_user_isolation ON confirmations
  USING (user_id = NULLIF(current_setting('app.current_user_id', true), '')::uuid)
  WITH CHECK (user_id = NULLIF(current_setting('app.current_user_id', true), '')::uuid);
