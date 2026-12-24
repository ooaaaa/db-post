-- PostgreSQL 结构初始化
-- 文件名以 01/02 排序，容器首次启动时按序执行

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
COMMENT ON COLUMN orders.id IS '订单ID';
COMMENT ON COLUMN orders.user_id IS '下单用户';
COMMENT ON COLUMN orders.amount IS '订单金额';
COMMENT ON COLUMN orders.status IS '订单状态';
COMMENT ON COLUMN orders.created_at IS '创建时间';

CREATE TABLE products (
  id SERIAL PRIMARY KEY,
  name VARCHAR(100) NOT NULL,
  price DECIMAL(10,2) NOT NULL,
  category VARCHAR(50),
  stock INT DEFAULT 0,
  is_active BOOLEAN DEFAULT true,
  tags JSONB DEFAULT '[]'::jsonb,
  created_at TIMESTAMPTZ DEFAULT now()
);

COMMENT ON TABLE products IS '商品表';
COMMENT ON COLUMN products.id IS '商品ID';
COMMENT ON COLUMN products.name IS '商品名称';
COMMENT ON COLUMN products.price IS '售价（元）';
COMMENT ON COLUMN products.category IS '商品分类';
COMMENT ON COLUMN products.stock IS '库存数量';
COMMENT ON COLUMN products.is_active IS '是否上架';
COMMENT ON COLUMN products.tags IS '标签（JSON数组）';
COMMENT ON COLUMN products.created_at IS '上架时间';

CREATE TABLE product_reviews (
  id SERIAL PRIMARY KEY,
  product_id INT NOT NULL REFERENCES products(id),
  user_id INT NOT NULL REFERENCES users(id),
  rating INT NOT NULL CHECK (rating BETWEEN 1 AND 5),
  content TEXT,
  helpful_count INT DEFAULT 0,
  created_at TIMESTAMPTZ DEFAULT now()
);

COMMENT ON TABLE product_reviews IS '商品评价表';
COMMENT ON COLUMN product_reviews.id IS '评价ID';
COMMENT ON COLUMN product_reviews.product_id IS '商品ID';
COMMENT ON COLUMN product_reviews.user_id IS '评价人';
COMMENT ON COLUMN product_reviews.rating IS '评分（1-5星）';
COMMENT ON COLUMN product_reviews.content IS '评价内容';
COMMENT ON COLUMN product_reviews.helpful_count IS '有用数';
COMMENT ON COLUMN product_reviews.created_at IS '评价时间';

CREATE TABLE user_addresses (
  id SERIAL PRIMARY KEY,
  user_id INT NOT NULL REFERENCES users(id),
  label VARCHAR(20),
  province VARCHAR(50),
  city VARCHAR(50),
  district VARCHAR(50),
  address TEXT,
  zip_code VARCHAR(20),
  phone VARCHAR(30),
  is_default BOOLEAN DEFAULT false,
  created_at TIMESTAMPTZ DEFAULT now()
);

COMMENT ON TABLE user_addresses IS '用户地址表';
COMMENT ON COLUMN user_addresses.id IS '地址ID';
COMMENT ON COLUMN user_addresses.user_id IS '用户ID';
COMMENT ON COLUMN user_addresses.label IS '标签（家/公司/其他）';
COMMENT ON COLUMN user_addresses.province IS '省份';
COMMENT ON COLUMN user_addresses.city IS '城市';
COMMENT ON COLUMN user_addresses.district IS '区县';
COMMENT ON COLUMN user_addresses.address IS '详细地址';
COMMENT ON COLUMN user_addresses.zip_code IS '邮编';
COMMENT ON COLUMN user_addresses.phone IS '联系电话';
COMMENT ON COLUMN user_addresses.is_default IS '是否默认地址';
COMMENT ON COLUMN user_addresses.created_at IS '创建时间';

-- 索引
CREATE INDEX IF NOT EXISTS idx_products_category ON products(category);
CREATE INDEX IF NOT EXISTS idx_products_active ON products(is_active);
CREATE INDEX IF NOT EXISTS idx_reviews_product ON product_reviews(product_id);
CREATE INDEX IF NOT EXISTS idx_reviews_user ON product_reviews(user_id);
CREATE INDEX IF NOT EXISTS idx_addresses_user ON user_addresses(user_id);
CREATE UNIQUE INDEX IF NOT EXISTS idx_addresses_default ON user_addresses(user_id) WHERE is_default = true;
