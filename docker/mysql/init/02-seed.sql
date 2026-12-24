-- MySQL 种子数据
-- 依赖 01-schema.sql 建好的表

INSERT INTO users (username, email, status) VALUES
  ('zhangsan', 'zhangsan@example.com', 'active'),
  ('lisi', 'lisi@example.com', 'active'),
  ('wangwu', 'wangwu@example.com', 'inactive');

INSERT INTO products (name, price, stock) VALUES
  ('机械键盘', 399.00, 50),
  ('无线鼠标', 129.00, 200),
  ('显示器', 1999.00, 30),
  ('USB-C 扩展坞', 259.00, 80);
