import db from '../db/database.js';
import { isMongoMenuConnected } from '../db/mongo.js';
import { MenuCounter, MenuItem } from '../db/menu-model.js';

function requireMongoMenu() {
  if (!isMongoMenuConnected()) {
    const error = new Error('MongoDB menu storage is not configured. Set MONGODB_URI on the backend.');
    error.status = 503;
    throw error;
  }
}

function normalizeCategory(category) {
  return String(category || '').trim().toLowerCase();
}

function escapeRegex(value) {
  return String(value).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function normalizeItem(item) {
  const image = item.image || item.image_url || '';
  const available = Boolean(item.available ?? item.is_available);
  return {
    ...item,
    category: normalizeCategory(item.category),
    image,
    image_url: image,
    available,
    is_available: available,
    is_featured: Boolean(item.is_featured),
  };
}

function serializeMongoItem(item) {
  return normalizeItem(item.toObject ? item.toObject() : item);
}

function syncItemToSqlite(item) {
  db.prepare(`
    INSERT INTO menu_items (
      id, name, category, price, description, calories, rating, image_url, is_available, is_featured
    ) VALUES (
      @id, @name, @category, @price, @description, @calories, @rating, @image_url, @is_available, @is_featured
    )
    ON CONFLICT(id) DO UPDATE SET
      name = excluded.name,
      category = excluded.category,
      price = excluded.price,
      description = excluded.description,
      calories = excluded.calories,
      rating = excluded.rating,
      image_url = excluded.image_url,
      is_available = excluded.is_available,
      is_featured = excluded.is_featured
  `).run({
    id: item.id,
    name: item.name,
    category: item.category,
    price: item.price,
    description: item.description || '',
    calories: item.calories ?? null,
    rating: item.rating ?? 4.5,
    image_url: item.image || '',
    is_available: item.available ? 1 : 0,
    is_featured: item.is_featured ? 1 : 0,
  });
}

function getSqliteMenuItems({ category, featured, search, includeUnavailable = false }) {
  const conditions = includeUnavailable ? [] : ['is_available = 1'];
  const params = [];
  if (category) {
    conditions.push('LOWER(category) = ?');
    params.push(normalizeCategory(category));
  }
  if (featured === 'true') conditions.push('is_featured = 1');
  if (search) {
    conditions.push('(name LIKE ? OR description LIKE ?)');
    params.push(`%${search}%`, `%${search}%`);
  }
  const where = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';
  return db.prepare(`
    SELECT id, name, category, price, description, calories, rating, image_url, is_featured, is_available
    FROM menu_items
    ${where}
    ORDER BY is_featured DESC, name ASC
  `).all(...params).map(normalizeItem);
}

export async function getMenu(req, res) {
  const { category, featured, search } = req.query;
  if (!isMongoMenuConnected()) {
    const items = getSqliteMenuItems({ category, featured, search });
    return res.json({ success: true, count: items.length, items });
  }

  const filter = {};
  if (category) filter.category = normalizeCategory(category);
  if (featured === 'true') filter.is_featured = true;
  if (search) filter.$or = [
    { name: { $regex: escapeRegex(search), $options: 'i' } },
    { description: { $regex: escapeRegex(search), $options: 'i' } },
  ];
  const items = await MenuItem.find({ available: true, ...filter }).sort({ is_featured: -1, name: 1 }).lean();
  const normalized = items.map(normalizeItem);
  res.json({ success: true, count: normalized.length, items: normalized });
}

export async function getAdminMenu(req, res) {
  requireMongoMenu();
  const items = await MenuItem.find().sort({ name: 1 }).lean();
  const normalized = items.map(normalizeItem);
  res.json({ success: true, count: normalized.length, items: normalized });
}

export async function getMenuItem(req, res) {
  const id = Number(req.params.id);
  if (isMongoMenuConnected()) {
    const item = await MenuItem.findOne({ id }).lean();
    if (!item) return res.status(404).json({ error: 'Menu item not found' });
    return res.json({ success: true, item: normalizeItem(item) });
  }

  const item = db.prepare(`
    SELECT id, name, category, price, description, calories, rating, image_url, is_featured, is_available
    FROM menu_items WHERE id = ?
  `).get(id);
  if (!item) return res.status(404).json({ error: 'Menu item not found' });
  res.json({ success: true, item: normalizeItem(item) });
}

export function getCategories(req, res) {
  if (isMongoMenuConnected()) {
    return MenuItem.distinct('category')
      .then((categories) => res.json({ categories: categories.sort() }))
      .catch((error) => res.status(500).json({ error: error.message }));
  }
  const rows = db.prepare('SELECT DISTINCT category FROM menu_items ORDER BY category ASC').all();
  res.json({ categories: rows.map((row) => row.category) });
}

export async function createMenuItem(req, res) {
  requireMongoMenu();
  const counter = await MenuCounter.findOneAndUpdate(
    { _id: 'menu' },
    { $inc: { sequence: 1 } },
    { upsert: true, new: true, setDefaultsOnInsert: true }
  );
  const item = await MenuItem.create({ ...req.body, id: counter.sequence });
  const result = serializeMongoItem(item);
  syncItemToSqlite(result);
  res.status(201).json({ success: true, item: result });
}

export async function updateMenuItem(req, res) {
  requireMongoMenu();
  const id = Number(req.params.id);
  const item = await MenuItem.findOneAndUpdate(
    { id },
    { $set: req.body },
    { new: true, runValidators: true }
  );
  if (!item) return res.status(404).json({ error: 'Menu item not found' });
  const result = serializeMongoItem(item);
  syncItemToSqlite(result);
  res.json({ success: true, item: result });
}

export async function deleteMenuItem(req, res) {
  requireMongoMenu();
  const id = Number(req.params.id);
  const item = await MenuItem.findOneAndDelete({ id });
  if (!item) return res.status(404).json({ error: 'Menu item not found' });
  db.prepare('DELETE FROM menu_items WHERE id = ?').run(id);
  res.json({ success: true, item: serializeMongoItem(item) });
}

export async function replaceMenuItems(req, res) {
  requireMongoMenu();
  const items = req.body;
  const ids = items.map((item) => item.id);
  if (new Set(ids).size !== ids.length) {
    return res.status(400).json({ error: 'Menu item IDs must be unique.' });
  }

  if (items.length) {
    await MenuItem.bulkWrite(items.map((item) => ({
      replaceOne: {
        filter: { id: item.id },
        replacement: item,
        upsert: true,
      },
    })), { ordered: true });
  }
  await MenuItem.deleteMany({ id: { $nin: ids } });
  const highestId = ids.length ? Math.max(...ids) : 0;
  await MenuCounter.findOneAndUpdate(
    { _id: 'menu' },
    { $max: { sequence: highestId } },
    { upsert: true, new: true, setDefaultsOnInsert: true }
  );

  const replaceSqliteMenu = db.transaction(() => {
    db.prepare('DELETE FROM menu_items').run();
    for (const item of items) syncItemToSqlite(item);
  });
  replaceSqliteMenu();
  const saved = await MenuItem.find().sort({ name: 1 }).lean();
  res.json({ success: true, count: saved.length, items: saved.map(normalizeItem) });
}
