const path = require('path');
const express = require('express');
const session = require('express-session');
const bcrypt = require('bcrypt');
const multer = require('multer');
const SQLiteDataAccess = require('./src/dal/sqlite');
const db = new SQLiteDataAccess('data.sqlite3');

const app = express();
const PORT = process.env.PORT || 3000;

// view engine
app.set('views', path.join(__dirname, 'views'));
app.set('view engine', 'ejs');

// middlewares
app.use(express.urlencoded({ extended: true }));
app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));
app.use(session({
  secret: 'change_this_secret',
  resave: false,
  saveUninitialized: false
}));

// file upload for product images
const upload = multer({ dest: path.join(__dirname, 'public', 'uploads') });

// auth helpers
function requireLogin(req, res, next) {
  if (!req.session.user) return res.redirect('/');
  next();
}
function requireRole(role) {
  return (req, res, next) => {
    if (!req.session.user) return res.redirect('/');
    if (req.session.user.role !== role) return res.status(403).send('Forbidden');
    next();
  };
}

// routes
app.get('/', (req, res) => {
  res.render('login', { message: null });
});

app.post('/login', async (req, res) => {
  const { username, password, role } = req.body;
  const user = await db.getUserByUsernameAndRole(username, role);
  if (!user) return res.render('login', { message: 'Kullanıcı bulunamadı veya rol hatalı' });
  const ok = await bcrypt.compare(password, user.password_hash);
  if (!ok) return res.render('login', { message: 'Şifre hatalı' });
  req.session.user = { id: user.id, username: user.username, role: user.role, discount: user.discount || 0 };
  if (role === 'admin') return res.redirect('/admin');
  return res.redirect('/dealer');
});

app.get('/logout', (req, res) => {
  req.session.destroy(() => res.redirect('/'));
});

// Dealer routes
app.get('/dealer', requireRole('dealer'), async (req, res) => {
  const products = await db.getProducts();
  res.render('dealer_dashboard', { user: req.session.user, products });
});

// Dealer orders page
app.get('/dealer/orders/:id?', requireRole('dealer'), async (req, res) => {
  try {
    const orders = await db.getOrders(req.session.user.id);
    res.render('dealer/orders', { user: req.session.user, orders });
  } catch (err) {
    console.error(err);
    res.status(500).send('Siparişler yüklenemedi');
  }
});

app.get('/dealer/product/:id', requireRole('dealer'), async (req, res) => {
  const product = await db.getProduct(req.params.id);
  if (!product) return res.status(404).send('Ürün bulunamadı');
  res.render('product_detail', { user: req.session.user, product });
});

app.post('/dealer/order', requireRole('dealer'), async (req, res) => {
  // Parse the items array from form data
  const items = [];
  const formData = req.body.items || {};
  
  // Convert form data to the expected format
  Object.keys(formData).forEach(index => {
    if (formData[index].product_id && formData[index].qty) {
      items.push({
        product_id: parseInt(formData[index].product_id),
        qty: parseInt(formData[index].qty)
      });
    }
  });

  try {
    if (items.length === 0) {
      throw new Error('Sipariş detayları eksik');
    }
    
    const orderId = await db.createOrder(req.session.user.id, items);
    // Redirect to prevent form resubmission
    res.redirect(`/dealer/orders/${orderId}`);
  } catch (err) {
    console.error('Sipariş hatası:', err);
    res.status(500).send(err.message || 'Sipariş oluşturulamadı');
  }
});

// Admin routes
app.get('/admin', requireRole('admin'), async (req, res) => {
  const stats = await db.getDashboardStats();
  res.render('admin_dashboard', { 
    user: req.session.user,
    stats,
    currentDate: new Date().toLocaleDateString('tr-TR', { 
      year: 'numeric', 
      month: 'long', 
      day: 'numeric'
    })
  });
});

app.get('/admin/stock', requireRole('admin'), async (req, res) => {
  const products = await db.getProducts();
  
  // Get stock info for each product
  const productsWithStock = await Promise.all(products.map(async (p) => {
    const stockInfo = await db.getProductStock(p.id);
    return {
      ...p,
      reserved_qty: stockInfo.reserved_qty || 0,
      available_stock: stockInfo.available_stock
    };
  }));
  
  res.render('admin/stock', { user: req.session.user, products: productsWithStock });
});

// Production management route (placeholder)
app.get('/admin/production', requireRole('admin'), async (req, res) => {
  res.render('admin/production', { user: req.session.user });
});

app.get('/admin/dealers', requireRole('admin'), async (req, res) => {
  const dealers = await db.getDealers();
  res.render('dealers', { user: req.session.user, dealers });
});

app.post('/admin/dealer', requireRole('admin'), async (req, res) => {
  const { username, password, discount } = req.body;
  try {
    await db.createDealer(username, password, discount || 0);
    res.redirect('/admin/dealers');
  } catch (err) {
    console.error(err);
    res.status(500).send('Bayi oluşturulamadı');
  }
});

// Delete dealer
app.post('/admin/dealer/:id/delete', requireRole('admin'), async (req, res) => {
  try {
    await db.deleteDealer(req.params.id);
    res.redirect('/admin/dealers');
  } catch (err) {
    console.error(err);
    res.status(500).send(err.message || 'Bayi silinemedi');
  }
});

// Order management routes
app.get('/admin/orders', requireRole('admin'), async (req, res) => {
  try {
    const orders = await db.getOrders();
    res.render('admin/orders', { user: req.session.user, orders });
  } catch (err) {
    console.error(err);
    res.status(500).send('Siparişler yüklenemedi');
  }
});

app.post('/admin/orders/:id/approve', requireRole('admin'), async (req, res) => {
  try {
    await db.approveOrder(req.params.id);
    res.redirect('/admin/orders');
  } catch (err) {
    console.error(err);
    res.status(500).send(err.message || 'Sipariş onaylanamadı');
  }
});

app.post('/admin/orders/:id/reject', requireRole('admin'), async (req, res) => {
  try {
    await db.rejectOrder(req.params.id);
    res.redirect('/admin/orders');
  } catch (err) {
    console.error(err);
    res.status(500).send(err.message || 'Sipariş reddedilemedi');
  }
});

// product CRUD (simple)
app.post('/admin/product', requireRole('admin'), upload.single('image'), async (req, res) => {
  const { name, description, price, stock } = req.body;
  const image = req.file ? `/uploads/${req.file.filename}` : null;
  try {
    await db.createProduct({ name, description, price: parseFloat(price), stock: parseInt(stock, 10), image });
    res.redirect('/admin');
  } catch (err) {
    console.error(err);
    res.status(500).send('Ürün oluşturulamadı');
  }
});

app.post('/admin/product/:id/stock/add', requireRole('admin'), async (req, res) => {
  const { qty } = req.body;
  try {
    await db.addStock(req.params.id, parseInt(qty, 10));
    res.redirect('/admin/stock');
  } catch (err) {
    console.error(err);
    res.status(500).send('Stok eklenemedi');
  }
});

app.post('/admin/product/:id/stock/remove', requireRole('admin'), async (req, res) => {
  const { qty } = req.body;
  try {
    await db.addStock(req.params.id, -parseInt(qty, 10));
    res.redirect('/admin/stock');
  } catch (err) {
    console.error(err);
    res.status(500).send('Stok çıkarılamadı');
  }
});

// simple API for product list (used by dealer)
app.get('/api/products', requireLogin, async (req, res) => {
  const products = await db.getProducts();
  res.json(products);
});

// start
app.listen(PORT, () => {
  console.log(`Server listening on http://localhost:${PORT}`);
});
