-- PostgreSQL 种子数据
-- 依赖 01-schema.sql 建好的表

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

INSERT INTO products (name, price, category, stock, is_active, tags) VALUES
  ('机械键盘 K1', 299.00, '外设', 120, true, '["机械","RGB","热插拔"]'),
  ('无线鼠标 M2', 129.00, '外设', 300, true, '["无线","静音","办公"]'),
  ('4K显示器 27寸', 2499.00, '显示器', 45, true, '["4K","IPS","Type-C"]'),
  ('USB-C扩展坞', 199.00, '配件', 200, true, '["Type-C","HDMI","PD"]'),
  ('降噪耳机 Pro', 899.00, '音频', 80, true, '["降噪","蓝牙","Hi-Res"]'),
  ('机械键盘 K2', 459.00, '外设', 60, true, '["机械","无线","矮轴"]'),
  ('电竞鼠标 G5', 349.00, '外设', 150, true, '["电竞","有线","轻量"]'),
  ('便携显示器 15寸', 1299.00, '显示器', 30, false, '["便携","触控","USB-C"]'),
  ('桌面音箱', 399.00, '音频', 90, true, '["2.0","蓝牙","木质"]'),
  ('人体工学椅', 1899.00, '家具', 25, true, '["腰托","头枕","网布"]');

INSERT INTO product_reviews (product_id, user_id, rating, content, helpful_count) VALUES
  (1, 1, 5, '手感非常好，RGB灯效也很赞', 12),
  (1, 2, 4, '键帽材质一般，其他都不错', 3),
  (2, 3, 5, '静音效果很好，办公神器', 8),
  (3, 1, 4, '色彩准确，Type-C直连很方便', 15),
  (3, 4, 3, '亮度稍微有点不够', 2),
  (5, 2, 5, '降噪效果一流，音质也很棒', 20),
  (5, 5, 4, '佩戴舒适，续航给力', 6),
  (4, 3, 4, '接口丰富，发热控制不错', 4),
  (6, 1, 5, '矮轴手感独特，无线很稳', 9),
  (10, 4, 5, '坐一天也不累，强烈推荐', 25);

INSERT INTO user_addresses (user_id, label, province, city, district, address, zip_code, phone, is_default) VALUES
  (1, '家', '浙江省', '杭州市', '西湖区', '文三路 123 号 xx 小区 5-301', '310000', '13800001111', true),
  (1, '公司', '浙江省', '杭州市', '余杭区', '未来科技城 xxx 产业园 A栋', '311100', '13800001111', false),
  (2, '家', '上海市', '上海市', '浦东新区', '张江高科 xxx 路 88 号', '200120', '13900002222', true),
  (3, '家', '北京市', '北京市', '海淀区', '中关村大街 xx 号 xx 大厦', '100080', '13700003333', true),
  (4, '家', '广东省', '深圳市', '南山区', '科技园南区 xx 路 66 号', '518000', '13600004444', true),
  (5, '家', '江苏省', '南京市', '鼓楼区', 'xx路 xx 号 xx 小区 12-201', '210000', '13500005555', true);
