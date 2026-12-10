import mongoose from 'mongoose';

const orderItemSchema = new mongoose.Schema({
  menu_item_id: { type: Number, required: true, min: 1 },
  name: { type: String, required: true, trim: true, maxlength: 200 },
  unitPriceCents: { type: Number, required: true, min: 0 },
  qty: { type: Number, required: true, min: 1 },
  lineTotalCents: { type: Number, required: true, min: 0 },
}, { _id: false });

const orderSchema = new mongoose.Schema({
  id: { type: String, required: true, unique: true, index: true, maxlength: 100 },
  userId: { type: Number, default: null, index: true },
  createdAt: { type: Date, required: true, default: Date.now, index: true },
  status: {
    type: String,
    enum: ['pending', 'preparing', 'ready', 'completed', 'cancelled'],
    default: 'pending',
  },
  paymentStatus: { type: String, enum: ['verified', 'unverified'], default: 'unverified' },
  payment: {
    method: { type: String, enum: ['cash', 'bank_transfer_qr'], required: true },
    providersShown: { type: [String], default: [] },
    amountVnd: { type: Number, default: 0, min: 0 },
    usdToVnd: { type: Number, default: null, min: 0 },
    transferNote: { type: String, default: '', maxlength: 160 },
    paidClaimedAt: { type: String, default: '', maxlength: 40 },
    infoConfirmed: { type: Boolean, default: false },
  },
  lang: { type: String, enum: ['vi', 'en'], default: 'vi' },
  customer: {
    name: { type: String, default: '', trim: true, maxlength: 160 },
    email: { type: String, required: true, lowercase: true, trim: true, maxlength: 254 },
  },
  items: { type: [orderItemSchema], required: true },
  totals: {
    itemCount: { type: Number, required: true, min: 1 },
    subtotalCents: { type: Number, required: true, min: 0 },
    discountCents: { type: Number, required: true, min: 0 },
    totalCents: { type: Number, required: true, min: 0 },
    currency: { type: String, enum: ['USD'], default: 'USD' },
  },
  storeId: { type: Number, default: null, min: 1 },
  orderType: { type: String, enum: ['pickup', 'delivery'], default: 'pickup' },
  promoCode: { type: String, default: '', maxlength: 30 },
  pointsSyncStatus: {
    type: String,
    enum: ['synced', 'revoked', 'not-registered', 'pending', 'not-applicable', 'local-only'],
    default: 'pending',
  },
  pointsEarned: { type: Number, default: 0, min: 0 },
  demo: { type: Boolean, default: false },
}, { timestamps: true, versionKey: false });

orderSchema.index({ createdAt: -1, _id: -1 });
orderSchema.index({ userId: 1, createdAt: -1 });

export const Order = mongoose.models.Order || mongoose.model('Order', orderSchema);
