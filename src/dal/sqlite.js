const IDataAccess = require('./interface');
const sqlite3 = require('sqlite3').verbose();
const bcrypt = require('bcrypt');
const path = require('path');

class SQLiteDataAccess extends IDataAccess {
  constructor(dbPath) {
    super();
    this.db = new sqlite3.Database(dbPath);
    this.initDb();
  }

  // Helper methods
  runAsync(sql, params=[]) {
    return new Promise((resolve, reject) => {
      this.db.run(sql, params, function(err) {
        if (err) return reject(err);
        resolve(this);
      });
    });
  }

  allAsync(sql, params=[]) {
    return new Promise((resolve, reject) => {
      this.db.all(sql, params, (err, rows) => {
        if (err) return reject(err);
        resolve(rows);
      });
    });
  }

  getAsync(sql, params=[]) {
    return new Promise((resolve, reject) => {
      this.db.get(sql, params, (err, row) => {
        if (err) return reject(err);
        resolve(row);
      });
    });
  }

  // Initialize database
  async initDb() {
    await this.runAsync(`CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      username TEXT UNIQUE,
      password_hash TEXT,
      role TEXT,
      discount REAL DEFAULT 0
    )`);

    await this.runAsync(`CREATE TABLE IF NOT EXISTS products (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT,
      description TEXT,
      price REAL,
      stock INTEGER,
      image TEXT
    )`);

    await this.runAsync(`CREATE TABLE IF NOT EXISTS orders (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      dealer_id INTEGER,
      items TEXT,
      total REAL,
      status TEXT DEFAULT 'pending',
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    )`);

    // Add reserved_stock table for pending orders
    await this.runAsync(`CREATE TABLE IF NOT EXISTS reserved_stock (
      product_id INTEGER,
      order_id INTEGER,
      qty INTEGER,
      FOREIGN KEY(product_id) REFERENCES products(id),
      FOREIGN KEY(order_id) REFERENCES orders(id)
    )`);

    // Seed initial data if needed
    const admin = await this.getAsync('SELECT * FROM users WHERE role = ? LIMIT 1', ['admin']);
    if (!admin) {
      const adminPass = bcrypt.hashSync('admin123', 10);
      await this.runAsync('INSERT INTO users (username, password_hash, role) VALUES (?,?,?)', 
        ['admin', adminPass, 'admin']);
      console.log('Seeded admin/admin123');
    }
  }

  // Interface implementations
  async getUserByUsernameAndRole(username, role) {
    return await this.getAsync(
      'SELECT * FROM users WHERE username = ? AND role = ? LIMIT 1', 
      [username, role]
    );
  }

  async getDealers() {
    return await this.allAsync(
      'SELECT id, username, discount FROM users WHERE role = ?', 
      ['dealer']
    );
  }

  async createDealer(username, password, discount=0) {
    const hash = bcrypt.hashSync(password, 10);
    return await this.runAsync(
      'INSERT INTO users (username, password_hash, role, discount) VALUES (?,?,?,?)',
      [username, hash, 'dealer', discount]
    );
  }

  async deleteDealer(id) {
    // Delete all orders first
    await this.runAsync('DELETE FROM orders WHERE dealer_id = ?', [id]);
    // Then delete the dealer
    return await this.runAsync('DELETE FROM users WHERE id = ? AND role = ?', [id, 'dealer']);
  }

  async getProducts() {
    return await this.allAsync('SELECT * FROM products ORDER BY id DESC');
  }

  async getProduct(id) {
    return await this.getAsync('SELECT * FROM products WHERE id = ?', [id]);
  }

  async createProduct({name, description, price, stock, image}) {
    return await this.runAsync(
      'INSERT INTO products (name, description, price, stock, image) VALUES (?,?,?,?,?)',
      [name, description, price, stock, image]
    );
  }

  async addStock(productId, qty) {
    return await this.runAsync(
      'UPDATE products SET stock = stock + ? WHERE id = ?',
      [qty, productId]
    );
  }

  async createOrder(dealerId, items) {
    // First check if enough stock is available
    let total = 0;
    const details = [];
    
    for (const it of items) {
      const p = await this.getProduct(it.product_id);
      if (!p) throw new Error(`Ürün bulunamadı: ${it.product_id}`);
      
      // Get total reserved quantity for this product
      const reserved = await this.getAsync(
        'SELECT SUM(qty) as total FROM reserved_stock r JOIN orders o ON r.order_id = o.id WHERE r.product_id = ? AND o.status = ?',
        [p.id, 'pending']
      );
      
      const availableStock = p.stock - (reserved?.total || 0);
      if (availableStock < it.qty) throw new Error(`Yetersiz stok: ${p.name} (Mevcut: ${availableStock})`);
      
      total += p.price * it.qty;
      details.push({ product_id: p.id, name: p.name, qty: it.qty, price: p.price });
    }

    const info = JSON.stringify(details);
    const r = await this.runAsync(
      'INSERT INTO orders (dealer_id, items, total, status) VALUES (?,?,?,?)',
      [dealerId, info, total, 'pending']
    );
    
    // Add reserved stock entries
    for (const it of details) {
      await this.runAsync(
        'INSERT INTO reserved_stock (product_id, order_id, qty) VALUES (?,?,?)',
        [it.product_id, r.lastID, it.qty]
      );
    }
    
    return r.lastID;
  }

  async getOrders(dealerId = null) {
    let sql = `
      SELECT o.*, u.username as dealer_name
      FROM orders o
      JOIN users u ON o.dealer_id = u.id
    `;
    
    if (dealerId) {
      sql += ' WHERE o.dealer_id = ? ';
    }
    sql += ' ORDER BY o.created_at DESC';
    
    const params = dealerId ? [dealerId] : [];
    return await this.allAsync(sql, params);
  }

  async approveOrder(orderId) {
    // Get order details
    const order = await this.getAsync('SELECT * FROM orders WHERE id = ?', [orderId]);
    if (!order || order.status !== 'pending') {
      throw new Error('Geçersiz sipariş veya sipariş zaten onaylanmış');
    }

    // Get reserved items
    const reservedItems = await this.allAsync(
      'SELECT * FROM reserved_stock WHERE order_id = ?',
      [orderId]
    );

    // Update stock levels
    for (const item of reservedItems) {
      await this.runAsync(
        'UPDATE products SET stock = stock - ? WHERE id = ?',
        [item.qty, item.product_id]
      );
    }

    // Delete reservations and update order status
    await this.runAsync('DELETE FROM reserved_stock WHERE order_id = ?', [orderId]);
    await this.runAsync('UPDATE orders SET status = ? WHERE id = ?', ['approved', orderId]);
  }

  async rejectOrder(orderId) {
    const order = await this.getAsync('SELECT * FROM orders WHERE id = ?', [orderId]);
    if (!order || order.status !== 'pending') {
      throw new Error('Geçersiz sipariş veya sipariş zaten onaylanmış/reddedilmiş');
    }

    // Delete reservations and update order status
    await this.runAsync('DELETE FROM reserved_stock WHERE order_id = ?', [orderId]);
    await this.runAsync('UPDATE orders SET status = ? WHERE id = ?', ['rejected', orderId]);
  }

  async getProductStock(productId) {
    const product = await this.getProduct(productId);
    if (!product) return null;

    const reserved = await this.getAsync(
      'SELECT SUM(qty) as total FROM reserved_stock r JOIN orders o ON r.order_id = o.id WHERE r.product_id = ? AND o.status = ?',
      [productId, 'pending']
    );

    return {
      id: product.id,
      name: product.name,
      total_stock: product.stock,
      reserved_qty: reserved?.total || 0,
      available_stock: product.stock - (reserved?.total || 0)
    };
  }

  // Dashboard metodları
  async getDashboardStats() {
    // Bekleyen sipariş sayısı
    const pendingOrders = await this.getAsync(
      'SELECT COUNT(*) as count FROM orders WHERE status = ?',
      ['pending']
    );

    // Düşük stoklu ürün sayısı (stok < 10)
    const lowStockProducts = await this.getAsync(
      'SELECT COUNT(*) as count FROM products WHERE stock < 10'
    );

    // Toplam bayi sayısı
    const totalDealers = await this.getAsync(
      'SELECT COUNT(*) as count FROM users WHERE role = ?',
      ['dealer']
    );

    // Bu ayki onaylanmış siparişlerden gelir
    const currentMonth = await this.getAsync(
      "SELECT COALESCE(SUM(total), 0) as total FROM orders WHERE status = 'approved' AND strftime('%Y-%m', created_at) = strftime('%Y-%m', 'now')"
    );

    // Son 5 sipariş
    const recentOrders = await this.allAsync(
      `SELECT o.*, u.username as dealer_name 
       FROM orders o 
       JOIN users u ON o.dealer_id = u.id 
       ORDER BY o.created_at DESC LIMIT 5`
    );

    // Düşük stoklu ürünler
    const lowStockProductsList = await this.allAsync(
      'SELECT id, name, stock FROM products WHERE stock < 10'
    );

    return {
      pendingOrdersCount: pendingOrders.count,
      lowStockCount: lowStockProducts.count,
      totalDealers: totalDealers.count,
      monthlyRevenue: currentMonth.total || 0,
      recentOrders,
      lowStockProducts: lowStockProductsList
    };
  }
}

module.exports = SQLiteDataAccess;