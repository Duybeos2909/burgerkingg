import mongoose from 'mongoose';

const menuItemSchema = new mongoose.Schema({
  id: { type: Number, required: true, unique: true, index: true },
  name: { type: String, required: true, trim: true, maxlength: 120 },
  category: { type: String, required: true, lowercase: true },
  price: { type: Number, required: true, min: 0, max: 10000 },
  description: { type: String, default: '', maxlength: 1000 },
  calories: { type: Number, default: null, min: 0 },
  rating: { type: Number, default: 4.5, min: 0, max: 5 },
  image: { type: String, default: '' },
  emoji: { type: String, default: '🍔', maxlength: 16 },
  color: { type: String, default: '' },
  available: { type: Boolean, default: true },
  stock: { type: Number, default: null, min: 0, max: 10000000 },
  expiresAt: { type: Date, default: null },
  active: { type: Boolean, default: true },
  is_featured: { type: Boolean, default: false },
}, { timestamps: true, versionKey: false });

export const MenuItem = mongoose.models.MenuItem
  || mongoose.model('MenuItem', menuItemSchema);

const menuCounterSchema = new mongoose.Schema({
  _id: { type: String, required: true },
  sequence: { type: Number, required: true, default: 0 },
}, { versionKey: false });

export const MenuCounter = mongoose.models.MenuCounter
  || mongoose.model('MenuCounter', menuCounterSchema);
