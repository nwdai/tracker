const path = require('path');
const fs = require('fs');
const sqlite3 = require('sqlite3').verbose();
const bcrypt = require('bcrypt');

const DB_FILE = path.join(__dirname, 'data.sqlite3');
const exists = fs.existsSync(DB_FILE);
const db = new sqlite3.Database(DB_FILE);

function runAsync(sql, params=[]) {
  return new Promise((resolve, reject) => {
    db.run(sql, params, function(err) {
      if (err) return reject(err);
      resolve(this);
    });
  });
}
function allAsync(sql, params=[]) {
  return new Promise((resolve, reject) => {
    db.all(sql, params, (err, rows) => {
      if (err) return reject(err);
      resolve(rows);
    });
  });
}
function getAsync(sql, params=[]) {
  return new Promise((resolve, reject) => {
    db.get(sql, params, (err, row) => {
      if (err) return reject(err);
      resolve(row);
    });
  });
}

async function init() {
  await runAsync(`CREATE TABLE IF NOT EXISTS users (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    username TEXT UNIQUE,
    password_hash TEXT,
    role TEXT,
    discount REAL DEFAULT 0
  )`);

  await runAsync(`CREATE TABLE IF NOT EXISTS products (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT,
    description TEXT,
    price REAL,
    stock INTEGER,
    image TEXT
  )`);

  await runAsync(`CREATE TABLE IF NOT EXISTS orders (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    dealer_id INTEGER,
    items TEXT,
    total REAL,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP
  )`);

  // seed sample data if empty
  const admin = await getAsync('SELECT * FROM users WHERE role = ? LIMIT 1', ['admin']);
  if (!admin) {
    const adminPass = bcrypt.hashSync('admin123', 10);
    await runAsync('INSERT INTO users (username, password_hash, role) VALUES (?,?,?)', ['admin', adminPass, 'admin']);
    console.log('Seeded admin/admin123');
  }
  const dealer = await getAsync('SELECT * FROM users WHERE role = ? LIMIT 1', ['dealer']);
  if (!dealer) {
    const dpass = bcrypt.hashSync('bayi123', 10);
    await runAsync('INSERT INTO users (username, password_hash, role, discount) VALUES (?,?,?,?)', ['bayi1', dpass, 'dealer', 5]);
    console.log('Seeded dealer/bayi123');
  }

  const products = await allAsync('SELECT * FROM products LIMIT 1');
  if (!products || products.length === 0) {
    await runAsync('INSERT INTO products (name, description, price, stock, image) VALUES (?,?,?,?,?)', ['Ürün A', 'Açıklama A', 100.0, 10, null]);
    await runAsync('INSERT INTO products (name, description, price, stock, image) VALUES (?,?,?,?,?)', ['Ürün B', 'Açıklama B', 200.0, 5, null]);
    console.log('Seeded sample products');
  }
}

// helper functions
async function getUserByUsernameAndRole(username, role) {
  return await getAsync('SELECT * FROM users WHERE username = ? AND role = ? LIMIT 1', [username, role]);
}
// Dealer operations
async function getDealers() {
  return await allAsync('SELECT id, username, discount FROM users WHERE role = ?', ['dealer']);
}

async function createDealer(username, password, discount=0) {
  const hash = bcrypt.hashSync(password, 10);
  return await runAsync('INSERT INTO users (username, password_hash, role, discount) VALUES (?,?,?,?)', [username, hash, 'dealer', discount]);
}

async function deleteDealer(id) {
  // First check if dealer has any orders
  const orders = await allAsync('SELECT id FROM orders WHERE dealer_id = ? LIMIT 1', [id]);
  if (orders && orders.length > 0) {
    throw new Error('Bu bayinin siparişleri var. Önce siparişleri silmeniz gerekiyor.');
  }
  return await runAsync('DELETE FROM users WHERE id = ? AND role = ?', [id, 'dealer']);
}
async function getProducts() {
  return await allAsync('SELECT * FROM products ORDER BY id DESC');
}
async function getProduct(id) {
  return await getAsync('SELECT * FROM products WHERE id = ?', [id]);
}
async function createProduct({name, description, price, stock, image}) {
  return await runAsync('INSERT INTO products (name, description, price, stock, image) VALUES (?,?,?,?,?)', [name, description, price, stock, image]);
}
async function addStock(productId, qty) {
  return await runAsync('UPDATE products SET stock = stock + ? WHERE id = ?', [qty, productId]);
}

async function createOrder(dealerId, items) {
  // items: [{product_id, qty}]
  // compute total and deduct stock
  let total = 0;
  const details = [];
  for (const it of items) {
    const p = await getProduct(it.product_id);
    if (!p) throw new Error(`Ürün bulunamadı: ${it.product_id}`);
    if (p.stock < it.qty) throw new Error(`Yetersiz stok: ${p.name}`);
    total += p.price * it.qty;
    details.push({ product_id: p.id, name: p.name, qty: it.qty, price: p.price });
    await runAsync('UPDATE products SET stock = stock - ? WHERE id = ?', [it.qty, p.id]);
  }
  const info = JSON.stringify(details);
  const r = await runAsync('INSERT INTO orders (dealer_id, items, total) VALUES (?,?,?)', [dealerId, info, total]);
  return r.lastID;
}

// init on load
init().catch(err => {
  console.error('DB init error', err);
});

module.exports = {
  getUserByUsernameAndRole,
  getDealers,
  createDealer,
  deleteDealer,
  getProducts,
  getProduct,
  createProduct,
  addStock,
  createOrder
};
