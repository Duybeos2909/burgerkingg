import { Router } from 'express';
import { z } from 'zod';
import {
  clearAdminOrders,
  createOrder,
  deleteOrder,
  getAdminOrders,
  getOrders,
  getOrderById,
  updateOrderPayment,
  updateOrderPoints,
  updateOrderStatus,
} from '../controllers/orders.controller.js';
import { attachUserIfPresent, requireAdmin, requireAuth } from '../middleware/auth.js';
import { asyncHandler } from '../middleware/errorHandler.js';
import { validate } from '../middleware/validate.js';

const router = Router();

const legacyOrderSchema = z.object({
  items: z.array(z.object({
    menu_item_id: z.number().int().positive(),
    name: z.string().optional(),
    price: z.number().optional(),
    qty: z.number().int().positive(),
  })).min(1),
  order_type: z.enum(['pickup', 'delivery']).default('pickup'),
  store_id: z.number().int().positive(),
  promo_code: z.string().trim().optional().or(z.literal('')),
  guest_email: z.string().trim().email().optional().or(z.literal('')),
}).superRefine((data, ctx) => {
  if (data.order_type === 'delivery' && !data.guest_email) {
    return;
  }
});

const syncedOrderSchema = z.object({
  id: z.string().regex(/^BK-\d{8}-[A-Z0-9]{4}$/),
  createdAt: z.string().datetime(),
  customer: z.object({
    name: z.string().trim().max(160).default(''),
    email: z.string().trim().email().max(254),
  }),
  items: z.array(z.object({
    menu_item_id: z.number().int().positive(),
    name: z.string().trim().min(1).max(200),
    unitPriceCents: z.number().int().min(0).max(Number.MAX_SAFE_INTEGER),
    qty: z.number().int().min(1).max(100000),
    lineTotalCents: z.number().int().min(0).max(Number.MAX_SAFE_INTEGER),
  })).min(1),
  totals: z.object({
    itemCount: z.number().int().min(1).max(Number.MAX_SAFE_INTEGER),
    subtotalCents: z.number().int().min(0).max(Number.MAX_SAFE_INTEGER),
    discountCents: z.number().int().min(0).max(Number.MAX_SAFE_INTEGER),
    totalCents: z.number().int().min(0).max(Number.MAX_SAFE_INTEGER),
    currency: z.literal('USD'),
  }),
  payment: z.object({
    method: z.enum(['cash', 'bank_transfer_qr']),
    providersShown: z.array(z.string().max(40)).max(10).default([]),
    amountVnd: z.number().int().min(0).max(Number.MAX_SAFE_INTEGER).default(0),
    usdToVnd: z.number().finite().positive().max(100000000).optional(),
    transferNote: z.string().max(160).default(''),
    paidClaimedAt: z.string().max(40).default(''),
    infoConfirmed: z.boolean().default(false),
  }),
  paymentStatus: z.enum(['verified', 'unverified']).default('unverified'),
  status: z.enum(['pending', 'preparing', 'ready', 'completed', 'cancelled']).default('pending'),
  lang: z.enum(['vi', 'en']).default('vi'),
  storeId: z.number().int().positive().nullable().default(null),
  orderType: z.enum(['pickup', 'delivery']).default('pickup'),
  promoCode: z.string().max(30).default(''),
}).superRefine((order, ctx) => {
  for (const [index, item] of order.items.entries()) {
    if (item.lineTotalCents !== item.unitPriceCents * item.qty) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['items', index, 'lineTotalCents'],
        message: 'lineTotalCents must match unitPriceCents multiplied by qty',
      });
    }
  }
});

const statusSchema = z.object({
  status: z.enum(['pending', 'preparing', 'ready', 'completed', 'cancelled']),
});
const paymentSchema = z.object({ paymentStatus: z.enum(['verified', 'unverified']) });
const pointsSchema = z.object({
  pointsSyncStatus: z.enum(['synced', 'revoked', 'not-registered', 'pending', 'not-applicable', 'local-only']),
  pointsEarned: z.number().int().min(0).max(Number.MAX_SAFE_INTEGER),
});

router.get('/admin', requireAuth, requireAdmin, asyncHandler(getAdminOrders));
router.delete('/admin/all', requireAuth, requireAdmin, asyncHandler(clearAdminOrders));
router.post('/', attachUserIfPresent, validate(z.union([syncedOrderSchema, legacyOrderSchema])), asyncHandler(createOrder));
router.get('/', requireAuth, asyncHandler(getOrders));
router.get('/:id', requireAuth, asyncHandler(getOrderById));
router.patch('/:id/status', requireAuth, requireAdmin, validate(statusSchema), asyncHandler(updateOrderStatus));
router.patch('/:id/payment', requireAuth, requireAdmin, validate(paymentSchema), asyncHandler(updateOrderPayment));
router.patch('/:id/points', requireAuth, requireAdmin, validate(pointsSchema), asyncHandler(updateOrderPoints));
router.delete('/:id', requireAuth, requireAdmin, asyncHandler(deleteOrder));

export default router;
