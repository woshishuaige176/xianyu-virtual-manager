import 'dotenv/config';
import express from 'express';
import helmet from 'helmet';
import rateLimit from 'express-rate-limit';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import pg from 'pg';
import crypto from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const { Pool } = pg;
const app = express();
// Railway terminates HTTPS at its proxy; trust the single platform proxy for client IP/rate-limit handling.
app.set('trust proxy', 1);
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const pool = new Pool({ connectionString: process.env.DATABASE_URL, ssl: process.env.PGSSL === 'true' ? { rejectUnauthorized: false } : undefined });

app.use(helmet({ contentSecurityPolicy: false }));
app.use(express.json({ limit: '1mb' }));
app.use('/api/auth/login', rateLimit({ windowMs: 15 * 60 * 1000, limit: 10, standardHeaders: true, legacyHeaders: false }));
app.use(express.static(path.join(__dirname, 'public')));

const schema = `
CREATE TABLE IF NOT EXISTS users (
 id UUID PRIMARY KEY,
 username TEXT UNIQUE NOT NULL,
 password_hash TEXT NOT NULL,
 created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE TABLE IF NOT EXISTS products (
 id UUID PRIMARY KEY,
 user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 name TEXT NOT NULL, category TEXT NOT NULL DEFAULT '其他',
 price NUMERIC(12,2) NOT NULL DEFAULT 0,
 link TEXT NOT NULL DEFAULT '', code TEXT NOT NULL DEFAULT '',
 stock TEXT NOT NULL DEFAULT '不限/按需',
 license TEXT NOT NULL, notes TEXT NOT NULL DEFAULT '',
 created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE TABLE IF NOT EXISTS orders (
 id UUID PRIMARY KEY,
 user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 product_id UUID REFERENCES products(id) ON DELETE SET NULL,
 product_name TEXT NOT NULL, platform_id TEXT NOT NULL DEFAULT '',
 buyer TEXT NOT NULL, amount NUMERIC(12,2) NOT NULL DEFAULT 0,
 status TEXT NOT NULL DEFAULT '待确认付款',
 notes TEXT NOT NULL DEFAULT '',
 created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
 delivered_at TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS products_user_idx ON products(user_id);
CREATE INDEX IF NOT EXISTS orders_user_idx ON orders(user_id);
`;
await pool.query(schema);

if (!process.env.JWT_SECRET || process.env.JWT_SECRET.length < 32) {
  console.error('JWT_SECRET must be set to a random value of at least 32 characters.');
  process.exit(1);
}
if (process.env.ADMIN_USERNAME && process.env.ADMIN_PASSWORD) {
  const exists = await pool.query('SELECT id FROM users WHERE username=$1', [process.env.ADMIN_USERNAME]);
  if (!exists.rowCount) {
    const hash = await bcrypt.hash(process.env.ADMIN_PASSWORD, 12);
    await pool.query('INSERT INTO users(id,username,password_hash) VALUES($1,$2,$3)', [crypto.randomUUID(), process.env.ADMIN_USERNAME, hash]);
    console.log('Initial administrator account created.');
  }
}

function auth(req, res, next) {
  const token = (req.headers.authorization || '').replace(/^Bearer\s+/i, '');
  try {
    if (!token) throw new Error('missing');
    req.user = jwt.verify(token, process.env.JWT_SECRET);
    next();
  } catch { res.status(401).json({ error: '登录已失效，请重新登录' }); }
}
const asyncRoute = fn => (req,res,next) => Promise.resolve(fn(req,res,next)).catch(next);

app.post('/api/auth/login', asyncRoute(async (req,res) => {
  const { username, password } = req.body || {};
  if (!username || !password) return res.status(400).json({ error: '请输入账号和密码' });
  const r = await pool.query('SELECT id,username,password_hash FROM users WHERE username=$1', [String(username).trim()]);
  if (!r.rowCount || !(await bcrypt.compare(String(password), r.rows[0].password_hash))) return res.status(401).json({ error: '账号或密码错误' });
  const user = r.rows[0];
  const token = jwt.sign({ sub: user.id, username: user.username }, process.env.JWT_SECRET, { expiresIn: '12h' });
  res.json({ token, username: user.username, expiresIn: 43200 });
}));
app.get('/api/me', auth, (req,res) => res.json({ username: req.user.username }));

app.get('/api/products', auth, asyncRoute(async (req,res) => {
 const r = await pool.query('SELECT * FROM products WHERE user_id=$1 ORDER BY created_at DESC',[req.user.sub]); res.json(r.rows);
}));
app.post('/api/products', auth, asyncRoute(async (req,res) => {
 const p=req.body||{}; if(!p.name || !p.license || !Number.isFinite(Number(p.price)) || Number(p.price)<0) return res.status(400).json({error:'商品名称、合法授权说明和有效价格为必填项'});
 const id=crypto.randomUUID();
 await pool.query(`INSERT INTO products(id,user_id,name,category,price,link,code,stock,license,notes)
 VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`,[id,req.user.sub,p.name,p.category||'其他',p.price,p.link||'',p.code||'',p.stock||'不限/按需',p.license,p.notes||'']);
 res.status(201).json({id});
}));
app.put('/api/products/:id', auth, asyncRoute(async (req,res) => {
 const p=req.body||{}; if(!p.name || !p.license || !Number.isFinite(Number(p.price)) || Number(p.price)<0) return res.status(400).json({error:'请检查商品名称、价格和授权说明'});
 const r=await pool.query(`UPDATE products SET name=$1,category=$2,price=$3,link=$4,code=$5,stock=$6,license=$7,notes=$8 WHERE id=$9 AND user_id=$10`,
 [p.name,p.category||'其他',p.price,p.link||'',p.code||'',p.stock||'',p.license,p.notes||'',req.params.id,req.user.sub]);
 if(!r.rowCount)return res.status(404).json({error:'商品不存在'});res.json({ok:true});
}));
app.delete('/api/products/:id', auth, asyncRoute(async (req,res) => {
 const r=await pool.query('DELETE FROM products WHERE id=$1 AND user_id=$2',[req.params.id,req.user.sub]); if(!r.rowCount)return res.status(404).json({error:'商品不存在'});res.json({ok:true});
}));

app.get('/api/orders', auth, asyncRoute(async (req,res) => {
 const r=await pool.query('SELECT * FROM orders WHERE user_id=$1 ORDER BY created_at DESC',[req.user.sub]);res.json(r.rows);
}));
app.post('/api/orders', auth, asyncRoute(async (req,res) => {
 const o=req.body||{}; if(!o.product_id||!o.buyer||!Number.isFinite(Number(o.amount))||Number(o.amount)<0)return res.status(400).json({error:'请选择商品、填写买家和有效金额'});
 const p=await pool.query('SELECT id,name FROM products WHERE id=$1 AND user_id=$2',[o.product_id,req.user.sub]); if(!p.rowCount)return res.status(400).json({error:'商品不存在'});
 const id=crypto.randomUUID();
 await pool.query(`INSERT INTO orders(id,user_id,product_id,product_name,platform_id,buyer,amount,status,notes)
 VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9)`,[id,req.user.sub,o.product_id,p.rows[0].name,o.platform_id||'',o.buyer,o.amount,o.status||'待确认付款',o.notes||'']);
 res.status(201).json({id});
}));
app.patch('/api/orders/:id/status', auth, asyncRoute(async (req,res) => {
 const allowed=['待确认付款','待交付','已交付','售后处理中','已关闭']; const s=req.body?.status;
 if(!allowed.includes(s))return res.status(400).json({error:'无效订单状态'});
 const r=await pool.query('UPDATE orders SET status=$1, delivered_at=CASE WHEN $1=$2 THEN NOW() ELSE delivered_at END WHERE id=$3 AND user_id=$4',[s,'已交付',req.params.id,req.user.sub]);
 if(!r.rowCount)return res.status(404).json({error:'订单不存在'});res.json({ok:true});
}));
app.delete('/api/orders/:id', auth, asyncRoute(async (req,res) => {
 const r=await pool.query('DELETE FROM orders WHERE id=$1 AND user_id=$2',[req.params.id,req.user.sub]);if(!r.rowCount)return res.status(404).json({error:'订单不存在'});res.json({ok:true});
}));
app.get('/api/health', (req,res)=>res.json({ok:true}));
app.use((err,req,res,next)=>{console.error(err);res.status(500).json({error:'服务器内部错误'});});
const port=Number(process.env.PORT||3000);
app.listen(port,'0.0.0.0',()=>console.log(`Xianyu V2 listening on ${port}`));
