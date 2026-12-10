import mongoose from 'mongoose';
import db from './database.js';
import { MenuCounter, MenuItem } from './menu-model.js';

export function isMongoMenuConnected() {
  return mongoose.connection.readyState === 1;
}

export async function connectMongoMenu() {
  const uri = process.env.MONGODB_URI;
  if (!uri) {
    console.warn('MONGODB_URI is not configured; menu reads will use SQLite and menu writes are disabled.');
    return false;
  }

  await mongoose.connect(uri, { serverSelectionTimeoutMS: 10000 });
  console.log('MongoDB connected for menu persistence.');
  return true;
}

function mapLegacyCategory(category) {
  return String(category || '').trim().toLowerCase();
}

export async function ensureMongoMenuCatalog() {
  if (!isMongoMenuConnected()) return;

  if (await MenuItem.estimatedDocumentCount() === 0) {
    const legacyItems = db.prepare('SELECT * FROM menu_items ORDER BY id ASC').all();
    if (legacyItems.length) {
      await MenuItem.insertMany(legacyItems.map((item) => ({
        id: item.id,
        name: item.name,
        category: mapLegacyCategory(item.category),
        price: item.price,
        description: item.description || '',
        calories: item.calories,
        rating: item.rating || 4.5,
        image: item.image_url || '',
        available: Boolean(item.is_available),
        is_featured: Boolean(item.is_featured),
      })), { ordered: true });
    }
  }

  const highestId = await MenuItem.findOne().sort({ id: -1 }).select('id').lean();
  await MenuCounter.findOneAndUpdate(
    { _id: 'menu' },
    { $max: { sequence: highestId?.id || 0 } },
    { upsert: true, new: true, setDefaultsOnInsert: true }
  );

  const items = await MenuItem.find().sort({ id: 1 }).lean();
  const replaceSqliteMenu = db.transaction(() => {
    db.prepare('DELETE FROM menu_items').run();
    const insert = db.prepare(`
      INSERT INTO menu_items (
        id, name, category, price, description, calories, rating, image_url, is_available, is_featured
      ) VALUES (
        @id, @name, @category, @price, @description, @calories, @rating, @image_url, @is_available, @is_featured
      )
    `);
    for (const item of items) {
      insert.run({
        id: item.id,
        name: item.name,
        category: mapLegacyCategory(item.category),
        price: item.price,
        description: item.description || '',
        calories: item.calories ?? null,
        rating: item.rating ?? 4.5,
        image_url: item.image || '',
        is_available: item.available ? 1 : 0,
        is_featured: item.is_featured ? 1 : 0,
      });
    }
  });
  replaceSqliteMenu();
}
