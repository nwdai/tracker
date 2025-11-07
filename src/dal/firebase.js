const IDataAccess = require('./interface');
const admin = require('firebase-admin');

class FirebaseDataAccess extends IDataAccess {
  constructor(credentials) {
    super();
    // Initialize Firebase Admin SDK with credentials
    if (!admin.apps.length) {
      admin.initializeApp({
        credential: admin.credential.cert(credentials)
      });
    }
    this.db = admin.firestore();
    this.auth = admin.auth();
  }

  // Helper method to convert Firestore timestamp to Date
  toDate(timestamp) {
    return timestamp ? timestamp.toDate() : new Date();
  }

  // Interface implementations
  async getUserByUsernameAndRole(username, role) {
    const snapshot = await this.db.collection('users')
      .where('username', '==', username)
      .where('role', '==', role)
      .limit(1)
      .get();

    if (snapshot.empty) return null;
    const doc = snapshot.docs[0];
    return { id: doc.id, ...doc.data() };
  }

  async getDealers() {
    const snapshot = await this.db.collection('users')
      .where('role', '==', 'dealer')
      .get();

    return snapshot.docs.map(doc => ({
      id: doc.id,
      ...doc.data()
    }));
  }

  async createDealer(username, password, discount=0) {
    // Create auth user
    const userRecord = await this.auth.createUser({
      email: `${username}@example.com`, // You might want to handle email differently
      password: password
    });

    // Create user document
    await this.db.collection('users').doc(userRecord.uid).set({
      username,
      role: 'dealer',
      discount,
      createdAt: admin.firestore.FieldValue.serverTimestamp()
    });

    return userRecord.uid;
  }

  async deleteDealer(id) {
    // Check for orders
    const orders = await this.db.collection('orders')
      .where('dealerId', '==', id)
      .limit(1)
      .get();

    if (!orders.empty) {
      throw new Error('Bu bayinin siparişleri var. Önce siparişleri silmeniz gerekiyor.');
    }

    // Delete auth user
    await this.auth.deleteUser(id);
    
    // Delete user document
    await this.db.collection('users').doc(id).delete();
  }

  async getProducts() {
    const snapshot = await this.db.collection('products')
      .orderBy('createdAt', 'desc')
      .get();

    return snapshot.docs.map(doc => ({
      id: doc.id,
      ...doc.data()
    }));
  }

  async getProduct(id) {
    const doc = await this.db.collection('products').doc(id).get();
    if (!doc.exists) return null;
    return { id: doc.id, ...doc.data() };
  }

  async createProduct({name, description, price, stock, image}) {
    const ref = await this.db.collection('products').add({
      name,
      description,
      price,
      stock,
      image,
      createdAt: admin.firestore.FieldValue.serverTimestamp()
    });
    return ref.id;
  }

  async addStock(productId, qty) {
    return await this.db.collection('products').doc(productId).update({
      stock: admin.firestore.FieldValue.increment(qty)
    });
  }

  async createOrder(dealerId, items) {
    // Start a Firestore transaction
    return await this.db.runTransaction(async (transaction) => {
      let total = 0;
      const details = [];
      
      // Check stock and calculate total
      for (const item of items) {
        const productRef = this.db.collection('products').doc(item.product_id);
        const product = await transaction.get(productRef);
        
        if (!product.exists) {
          throw new Error(`Ürün bulunamadı: ${item.product_id}`);
        }
        
        const productData = product.data();
        if (productData.stock < item.qty) {
          throw new Error(`Yetersiz stok: ${productData.name}`);
        }

        total += productData.price * item.qty;
        details.push({
          product_id: item.product_id,
          name: productData.name,
          qty: item.qty,
          price: productData.price
        });

        // Update stock
        transaction.update(productRef, {
          stock: admin.firestore.FieldValue.increment(-item.qty)
        });
      }

      // Create order
      const orderRef = this.db.collection('orders').doc();
      transaction.set(orderRef, {
        dealerId,
        items: details,
        total,
        createdAt: admin.firestore.FieldValue.serverTimestamp()
      });

      return orderRef.id;
    });
  }

  async getOrders(dealerId = null) {
    let query = this.db.collection('orders')
      .orderBy('createdAt', 'desc');
    
    if (dealerId) {
      query = query.where('dealerId', '==', dealerId);
    }

    const snapshot = await query.get();
    return snapshot.docs.map(doc => ({
      id: doc.id,
      ...doc.data(),
      created_at: this.toDate(doc.data().createdAt)
    }));
  }
}

module.exports = FirebaseDataAccess;