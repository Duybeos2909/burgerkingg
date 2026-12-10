# BK Backend

Node.js + Express backend for the Burger King website. Menu items use MongoDB when `MONGODB_URI` is configured; SQLite continues to support carts and orders.

## Setup

Use Node.js 20.19.0 or newer.

1. Install dependencies
   npm install

2. Create environment file
   cp .env.example .env
   # Set JWT_SECRET and MONGODB_URI in .env

3. Seed the database
   npm run seed

4. Start development server
   npm run dev

Server runs on http://localhost:3001

## Menu images and MongoDB

- Create a MongoDB database and set its connection string as `MONGODB_URI`. The first startup imports the existing SQLite menu if the MongoDB `MenuItem` collection is empty.
- Set `MONGODB_URI` in the Render service environment to enable MongoDB-backed menu reads and writes. Without it, public menu reads fall back to SQLite and admin menu writes are unavailable.
- In `admin.html`, replace `YOUR_CLOUD_NAME` and `YOUR_UPLOAD_PRESET` with the Cloudinary cloud name and an unsigned image upload preset. Do not put database credentials or Cloudinary API secrets in the client.
- Uploaded menu images are saved as Cloudinary `secure_url` values in MongoDB. Existing SQLite tables are updated as a compatibility mirror for cart and order operations.

## API Base URL
http://localhost:3001/api

## Test the API
curl http://localhost:3001/health
curl http://localhost:3001/api/menu
curl http://localhost:3001/api/deals
curl http://localhost:3001/api/stores

## Register a user
curl -X POST http://localhost:3001/api/auth/register \
  -H "Content-Type: application/json" \
  -d '{"first_name":"Jake","email":"jake@test.com","password":"Test123!","dob":"1995-01-01","postcode":"NY 10001"}'

## Place an order
curl -X POST http://localhost:3001/api/orders \
  -H "Content-Type: application/json" \
  -d '{"items":[{"menu_item_id":1,"name":"Whopper","price":5.49,"qty":1}],"order_type":"pickup","store_id":1,"guest_email":"guest@test.com"}'
