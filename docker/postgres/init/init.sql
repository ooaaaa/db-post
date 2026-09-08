-- PostgreSQL 初始化脚本

CREATE TABLE users (
  id SERIAL PRIMARY KEY,
  username VARCHAR(50) NOT NULL UNIQUE,
  email VARCHAR(100) NOT NULL UNIQUE,
  status VARCHAR(20) DEFAULT 'active',
  created_at TIMESTAMPTZ DEFAULT now()
);

COMMENT ON TABLE users IS '用户表';
COMMENT ON COLUMN users.id IS '用户ID';
COMMENT ON COLUMN users.username IS '用户名';
COMMENT ON COLUMN users.email IS '邮箱';
COMMENT ON COLUMN users.status IS '状态';
COMMENT ON COLUMN users.created_at IS '创建时间';

CREATE TABLE orders (
  id SERIAL PRIMARY KEY,
  user_id INT NOT NULL REFERENCES users(id),
  amount DECIMAL(10,2) NOT NULL,
  status VARCHAR(20) DEFAULT 'pending',
  created_at TIMESTAMPTZ DEFAULT now()
);

COMMENT ON TABLE orders IS '订单表';

INSERT INTO users (username, email, status) VALUES
  ('zhangsan', 'zhangsan@example.com', 'active'),
  ('lisi', 'lisi@example.com', 'active'),
  ('wangwu', 'wangwu@example.com', 'inactive'),
  ('zhaoliu', 'zhaoliu@example.com', 'active'),
  ('sunqi', 'sunqi@example.com', 'active');

INSERT INTO orders (user_id, amount, status) VALUES
  (1, 299.00, 'paid'),
  (1, 158.50, 'paid'),
  (2, 1024.00, 'pending'),
  (3, 88.00, 'cancelled'),
  (4, 520.00, 'paid'),
  (4, 66.60, 'paid'),
  (5, 199.90, 'pending');
