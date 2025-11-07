// Data Access Layer Interface
class IDataAccess {
  // User/Auth operations
  async getUserByUsernameAndRole(username, role) { throw new Error('Not implemented'); }
  
  // Dealer operations
  async getDealers() { throw new Error('Not implemented'); }
  async createDealer(username, password, discount) { throw new Error('Not implemented'); }
  async deleteDealer(id) { throw new Error('Not implemented'); }
  
  // Product operations
  async getProducts() { throw new Error('Not implemented'); }
  async getProduct(id) { throw new Error('Not implemented'); }
  async createProduct(product) { throw new Error('Not implemented'); }
  async addStock(productId, qty) { throw new Error('Not implemented'); }
  
  // Order operations
  async createOrder(dealerId, items) { throw new Error('Not implemented'); }
  async getOrders(dealerId = null) { throw new Error('Not implemented'); }
}

module.exports = IDataAccess;