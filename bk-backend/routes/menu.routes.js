import { Router } from 'express';
import { z } from 'zod';
import {
  createMenuItem,
  deleteMenuItem,
  getAdminMenu,
  getCategories,
  getMenu,
  getMenuItem,
  replaceMenuItems,
  updateMenuItem,
} from '../controllers/menu.controller.js';
import { requireAdmin, requireAuth } from '../middleware/auth.js';
import { asyncHandler } from '../middleware/errorHandler.js';
import { validate } from '../middleware/validate.js';

const router = Router();

const imageSchema = z.string().trim().max(2048).default('').refine((value) => {
  if (!value) return true;
  if (/^https?:\/\/\S+$/i.test(value)) return true;
  return /^\.\/images\/[A-Za-z0-9._/-]+$/.test(value) && !value.includes('..');
}, 'image must be an HTTP(S) URL or a relative ./images/ path');

const menuItemSchema = z.object({
  name: z.string().trim().min(1).max(120),
  category: z.enum(['burgers', 'chicken', 'sides', 'drinks', 'desserts', 'combos', 'vegetarian']),
  price: z.number().finite().min(0).max(10000),
  description: z.string().max(1000).default(''),
  calories: z.number().int().min(0).nullable().default(null),
  rating: z.number().finite().min(0).max(5).default(4.5),
  image: imageSchema,
  emoji: z.string().max(16).default('🍔'),
  color: z.string().max(80).default(''),
  available: z.boolean().default(true),
  stock: z.number().int().min(0).max(10000000).nullable().default(null),
  expiresAt: z.string().datetime().nullable().default(null),
  active: z.boolean().default(true),
  is_featured: z.boolean().default(false),
});
const replaceMenuSchema = z.array(menuItemSchema.extend({
  id: z.number().int().positive(),
}));

router.get('/categories', getCategories);
router.put('/admin/replace', requireAuth, requireAdmin, validate(replaceMenuSchema), asyncHandler(replaceMenuItems));
router.get('/admin', requireAuth, requireAdmin, asyncHandler(getAdminMenu));
router.get('/', asyncHandler(getMenu));
router.post('/', requireAuth, requireAdmin, validate(menuItemSchema), asyncHandler(createMenuItem));
router.get('/:id', asyncHandler(getMenuItem));
router.put('/:id', requireAuth, requireAdmin, validate(menuItemSchema), asyncHandler(updateMenuItem));
router.delete('/:id', requireAuth, requireAdmin, asyncHandler(deleteMenuItem));

export default router;
