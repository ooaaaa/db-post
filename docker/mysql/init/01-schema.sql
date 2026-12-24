-- MySQL 初始化脚本

CREATE TABLE users (
  id INT AUTO_INCREMENT PRIMARY KEY,
  username VARCHAR(50) NOT NULL UNIQUE,
  email VARCHAR(100) NOT NULL UNIQUE,
  status VARCHAR(20) DEFAULT 'active',
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP
) COMMENT='用户表';

CREATE TABLE products (
  id INT AUTO_INCREMENT PRIMARY KEY,
  name VARCHAR(100) NOT NULL,
  price DECIMAL(10,2) NOT NULL,
  stock INT DEFAULT 0,
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP
) COMMENT='商品表';

INSERT INTO users (username, email, status) VALUES
  ('zhangsan', 'zhangsan@example.com', 'active'),
  ('lisi', 'lisi@example.com', 'active'),
  ('wangwu', 'wangwu@example.com', 'inactive');

INSERT INTO products (name, price, stock) VALUES
  ('机械键盘', 399.00, 50),
  ('无线鼠标', 129.00, 200),
  ('显示器', 1999.00, 30),
  ('USB-C 扩展坞', 259.00, 80);
