import db from '../db/database.js';
import { isMongoMenuConnected } from '../db/mongo.js';
import { MenuItem } from '../db/menu-model.js';
import { Order } from '../db/order-model.js';
import { calculateDiscount } from './deals.controller.js';

const ORDER_STATUSES = ['pending', 'preparing', 'ready', 'completed', 'cancelled'];

function getTierForPoints(points) {
  if (points >= 1500) return { tier: 'Whopper King', multiplier: 15 };
  if (points >= 500) return { tier: 'Flame Boss', multiplier: 12 };
  return { tier: 'Grillmaster', multiplier: 10 };
}

function parseOrder(order) {
  return {
    ...order,
    items: JSON.parse(order.items || '[]'),
  };
}

function getActiveDealByCode(promoCode) {
  if (!promoCode) return null;
  return db.prepare(`
    SELECT * FROM deals
    WHERE promo_code = ? AND is_active = 1 AND expires_at > ?
  `).get(promoCode.trim().toUpperCase(), new Date().toISOString());
}

function recalculateUserTier(userId, newPoints) {
  const tierInfo = getTierForPoints(newPoints);
  db.prepare('UPDATE users SET points = ?, tier = ? WHERE id = ?').run(newPoints, tierInfo.tier, userId);
  return tierInfo;
}

function getValidatedItems(inputItems) {
  const stmt = db.prepare('SELECT id, name, price, is_available FROM menu_items WHERE id = ?');
  const items = [];

  for (const requested of inputItems) {
    const menuItem = stmt.get(requested.menu_item_id);
    if (!menuItem || !menuItem.is_available) {
      const error = new Error(`Menu item ${requested.menu_item_id} not found or unavailable`);
      error.status = 400;
      throw error;
    }
    items.push({
      menu_item_id: menuItem.id,
      name: menuItem.name,
      price: Number(menuItem.price),
      qty: requested.qty,
    });
  }

  return items;
}

function estimateReady(orderType) {
  return orderType === 'delivery' ? '25–35 mins' : '15–20 mins';
}

export function createOrder(req, res) {
  if (req.body.id) return createMongoOrder(req, res);
  return createLegacySqliteOrder(req, res);
}

async function createMongoOrder(req, res) {
  if (!isMongoMenuConnected()) {
    return res.status(503).json({ error: 'Order storage is unavailable. Configure MongoDB and try again.' });
  }

  const { id, customer, items: requestedItems, totals, payment, storeId, orderType, promoCode, lang } = req.body;
  const existing = await Order.findOne({ id }).lean();
  if (existing) {
    if (existing.customer.email !== customer.email.toLowerCase()) {
      return res.status(409).json({ error: 'This order number is already in use.' });
    }
    if (req.user?.id) {
      db.prepare("UPDATE carts SET items = '[]', updated_at = datetime('now') WHERE user_id = ?").run(req.user.id);
    }
    return res.status(200).json({ success: true, order: existing });
  }

  const menuIds = [...new Set(requestedItems.map((item) => item.menu_item_id))];
  const menuItems = await MenuItem.find({ id: { $in: menuIds } }).lean();
  const menuById = new Map(menuItems.map((item) => [item.id, item]));
  const items = requestedItems.map((requested) => {
    const menuItem = menuById.get(requested.menu_item_id);
    if (!menuItem || !menuItem.available) {
      const error = new Error(`Menu item ${requested.menu_item_id} not found or unavailable.`);
      error.status = 400;
      throw error;
    }
    const unitPriceCents = Math.round(Number(menuItem.price) * 100);
    if (requested.unitPriceCents !== unitPriceCents) {
      const error = new Error(`The price for ${menuItem.name} has changed. Refresh the menu and try again.`);
      error.status = 409;
      throw error;
    }
    return {
      menu_item_id: menuItem.id,
      name: menuItem.name,
      unitPriceCents,
      qty: requested.qty,
      lineTotalCents: unitPriceCents * requested.qty,
    };
  });

  const itemCount = items.reduce((sum, item) => sum + item.qty, 0);
  const subtotalCents = items.reduce((sum, item) => sum + item.lineTotalCents, 0);
  const discountCents = totals.discountCents;
  if (totals.itemCount !== itemCount || totals.subtotalCents !== subtotalCents ||
      totals.totalCents !== subtotalCents - discountCents || discountCents > subtotalCents) {
    return res.status(400).json({ error: 'Order totals do not match the current menu prices.' });
  }

  const document = await Order.create({
    id,
    userId: req.user?.id || null,
    createdAt: new Date(),
    status: 'pending',
    paymentStatus: 'unverified',
    payment,
    lang,
    customer: { ...customer, email: customer.email.toLowerCase() },
    items,
    totals: { itemCount, subtotalCents, discountCents, totalCents: subtotalCents - discountCents, currency: 'USD' },
    storeId,
    orderType,
    promoCode,
    pointsSyncStatus: req.user?.id ? 'pending' : 'not-applicable',
  });

  if (req.user?.id) {
    db.prepare("UPDATE carts SET items = '[]', updated_at = datetime('now') WHERE user_id = ?").run(req.user.id);
  }
  res.status(201).json({ success: true, order: document.toObject() });
}

function createLegacySqliteOrder(req, res) {
  const { items: inputItems, order_type, store_id, promo_code, guest_email } = req.body;
  const store = db.prepare('SELECT id FROM stores WHERE id = ?').get(store_id);
  if (!store) {
    return res.status(400).json({ error: 'Store not found' });
  }

  if (!req.user?.id && !guest_email) {
    return res.status(400).json({ error: 'guest_email is required for guest checkout' });
  }

  const items = getValidatedItems(inputItems);
  const subtotal = Number(items.reduce((sum, item) => sum + item.price * item.qty, 0).toFixed(2));

  let discount = 0;
  let normalizedPromoCode = null;
  if (promo_code) {
    const activeDeal = getActiveDealByCode(promo_code);
    if (!activeDeal) {
      return res.status(400).json({ error: 'Promo code is invalid or expired' });
    }
    normalizedPromoCode = promo_code.trim().toUpperCase();
    discount = calculateDiscount(normalizedPromoCode, subtotal);
  }

  const total = Number(Math.max(0, subtotal - discount).toFixed(2));

  let pointsEarned = 0;
  if (req.user?.id) {
    const user = db.prepare('SELECT id, points FROM users WHERE id = ?').get(req.user.id);
    const tierInfo = getTierForPoints(user.points);
    pointsEarned = Math.floor(total * tierInfo.multiplier);
  }

  const insert = db.prepare(`
    INSERT INTO orders (user_id, guest_email, items, subtotal, total, status, order_type, store_id, promo_code, discount, points_earned)
    VALUES (?, ?, ?, ?, ?, 'pending', ?, ?, ?, ?, ?)
  `);

  const result = insert.run(
    req.user?.id || null,
    req.user?.id ? null : guest_email || null,
    JSON.stringify(items),
    subtotal,
    total,
    order_type,
    store_id,
    normalizedPromoCode,
    discount,
    pointsEarned,
  );

  if (req.user?.id) {
    const user = db.prepare('SELECT points FROM users WHERE id = ?').get(req.user.id);
    recalculateUserTier(req.user.id, user.points + pointsEarned);

    db.prepare(`
      UPDATE carts SET items = '[]', updated_at = datetime('now') WHERE user_id = ?
    `).run(req.user.id);
  }

  const order = db.prepare('SELECT * FROM orders WHERE id = ?').get(result.lastInsertRowid);
  res.status(201).json({
    success: true,
    order: {
      ...parseOrder(order),
      estimated_ready: estimateReady(order_type),
    },
  });
}

export async function getOrders(req, res) {
  if (isMongoMenuConnected()) {
    const orders = await Order.find({ userId: req.user.id }).sort({ createdAt: -1, _id: -1 }).lean();
    return res.json({ success: true, count: orders.length, orders });
  }
  const orders = db.prepare('SELECT * FROM orders WHERE user_id = ? ORDER BY datetime(created_at) DESC, id DESC').all(req.user.id);
  res.json({ success: true, count: orders.length, orders: orders.map(parseOrder) });
}

export async function getAdminOrders(req, res) {
  if (!isMongoMenuConnected()) {
    return res.status(503).json({ error: 'Order storage is unavailable. Configure MongoDB and try again.' });
  }
  const orders = await Order.find().sort({ createdAt: -1, _id: -1 }).lean();
  res.json({ success: true, count: orders.length, orders });
}

export async function getOrderById(req, res) {
  if (isMongoMenuConnected()) {
    const order = await Order.findOne({ id: req.params.id, userId: req.user.id }).lean();
    if (!order) return res.status(404).json({ error: 'Order not found' });
    return res.json({ success: true, order });
  }
  const order = db.prepare('SELECT * FROM orders WHERE id = ? AND user_id = ?').get(req.params.id, req.user.id);
  if (!order) {
    return res.status(404).json({ error: 'Order not found' });
  }
  res.json({ success: true, order: parseOrder(order) });
}

export async function updateOrderStatus(req, res) {
  const { status } = req.body;
  if (!ORDER_STATUSES.includes(status)) {
    return res.status(400).json({ error: 'Invalid order status' });
  }

  if (isMongoMenuConnected()) {
    const order = await Order.findOneAndUpdate(
      { id: req.params.id },
      { $set: { status } },
      { new: true, runValidators: true }
    );
    if (order) return res.json({ success: true, order: order.toObject() });
  }

  const existing = db.prepare('SELECT * FROM orders WHERE id = ?').get(req.params.id);
  if (!existing) {
    return res.status(404).json({ error: 'Order not found' });
  }

  db.prepare('UPDATE orders SET status = ? WHERE id = ?').run(status, req.params.id);
  const updated = db.prepare('SELECT * FROM orders WHERE id = ?').get(req.params.id);
  res.json({ success: true, order: parseOrder(updated) });
}

export async function updateOrderPayment(req, res) {
  if (!isMongoMenuConnected()) {
    return res.status(503).json({ error: 'Order storage is unavailable. Configure MongoDB and try again.' });
  }
  const order = await Order.findOneAndUpdate(
    { id: req.params.id },
    { $set: { paymentStatus: req.body.paymentStatus } },
    { new: true, runValidators: true }
  );
  if (!order) return res.status(404).json({ error: 'Order not found' });
  res.json({ success: true, order: order.toObject() });
}

export async function updateOrderPoints(req, res) {
  if (!isMongoMenuConnected()) {
    return res.status(503).json({ error: 'Order storage is unavailable. Configure MongoDB and try again.' });
  }
  const order = await Order.findOneAndUpdate(
    { id: req.params.id },
    { $set: req.body },
    { new: true, runValidators: true }
  );
  if (!order) return res.status(404).json({ error: 'Order not found' });
  res.json({ success: true, order: order.toObject() });
}

export async function deleteOrder(req, res) {
  if (!isMongoMenuConnected()) {
    return res.status(503).json({ error: 'Order storage is unavailable. Configure MongoDB and try again.' });
  }
  const order = await Order.findOneAndDelete({ id: req.params.id });
  if (!order) return res.status(404).json({ error: 'Order not found' });
  res.json({ success: true });
}

export async function clearAdminOrders(req, res) {
  if (!isMongoMenuConnected()) {
    return res.status(503).json({ error: 'Order storage is unavailable. Configure MongoDB and try again.' });
  }
  const result = await Order.deleteMany({});
  res.json({ success: true, deletedCount: result.deletedCount });
}
