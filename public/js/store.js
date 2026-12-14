import { CONFIG, useDemoMode } from './config.js';
import { getSupabase } from './supabase-client.js';

const DEMO_KEY = 'rp_v2_demo_db_v2';
const SESSION_KEY = 'rp_v2_demo_session';
const RESTAURANT_KEY = 'rp_v2_restaurant_id';

const listeners = new Set();
let realtimeChannel = null;
let realtimeSeq = 0;

function emit(event = 'change', detail = {}) {
  for (const fn of listeners) {
    try { fn({ event, detail }); } catch (err) { console.error(err); }
  }
}

function uid() {
  if (globalThis.crypto?.randomUUID) return crypto.randomUUID();
  return 'id-' + Math.random().toString(36).slice(2) + Date.now().toString(36);
}

function round2(n) {
  return Math.round((Number(n) + Number.EPSILON) * 100) / 100;
}

function nowIso() {
  return new Date().toISOString();
}

function minutesAgo(n) {
  return new Date(Date.now() - n * 60000).toISOString();
}

function camelKey(key) {
  return key.replace(/_([a-z])/g, (_, c) => c.toUpperCase());
}

function toCamel(value) {
  if (Array.isArray(value)) return value.map(toCamel);
  if (value && typeof value === 'object' && !(value instanceof Date)) {
    const out = {};
    for (const [k, v] of Object.entries(value)) out[camelKey(k)] = toCamel(v);
    return out;
  }
  return value;
}

function safeJson(value) {
  try { return JSON.parse(value); } catch { return null; }
}

/* ============================================================
   DEMO DATA
   ============================================================ */
function createDemoData() {
  const restaurantId = 'demo-restaurant';
  const categories = [
    { id: 'cat-entradas', restaurantId, name: 'Entradas', icon: '🥗', sortOrder: 1, active: true },
    { id: 'cat-pizzas', restaurantId, name: 'Pizzas', icon: '🍕', sortOrder: 2, active: true },
    { id: 'cat-burgers', restaurantId, name: 'Hamburguesas', icon: '🍔', sortOrder: 3, active: true },
    { id: 'cat-pastas', restaurantId, name: 'Pastas', icon: '🍝', sortOrder: 4, active: true },
    { id: 'cat-carnes', restaurantId, name: 'Carnes', icon: '🥩', sortOrder: 5, active: true },
    { id: 'cat-bebidas', restaurantId, name: 'Bebidas', icon: '🥤', sortOrder: 6, active: true },
    { id: 'cat-postres', restaurantId, name: 'Postres', icon: '🍰', sortOrder: 7, active: true },
  ];

  const products = [
    { id: 'prod-pizza', restaurantId, categoryId: 'cat-pizzas', name: 'Pizza Especial', description: 'Salsa casera, mozzarella fresca y pepperoni artesanal.', price: 12, cost: 4.2, imageUrl: '/public/img/pizza.svg', modelUrl: null, videoUrl: null, ingredients: ['masa artesanal', 'mozzarella', 'pepperoni'], allergens: ['gluten', 'lactosa'], isAvailable: true, isFeatured: true, prepTime: 18, tags: ['popular', 'italiana'], sortOrder: 1 },
    { id: 'prod-burger', restaurantId, categoryId: 'cat-burgers', name: 'Hamburguesa Clásica', description: '200g de res premium, cheddar y pan brioche.', price: 10, cost: 3.5, imageUrl: '/public/img/burger.svg', modelUrl: null, videoUrl: null, ingredients: ['res 200g', 'cheddar', 'pan brioche'], allergens: ['gluten', 'lactosa'], isAvailable: true, isFeatured: true, prepTime: 15, tags: ['popular', 'parrilla'], sortOrder: 2 },
    { id: 'prod-pasta', restaurantId, categoryId: 'cat-pastas', name: 'Pasta Alfredo', description: 'Fettuccine en crema de parmesano y hierbas finas.', price: 11, cost: 3.1, imageUrl: '/public/img/pasta.svg', modelUrl: null, videoUrl: null, ingredients: ['fettuccine', 'crema', 'parmesano'], allergens: ['gluten', 'lactosa'], isAvailable: true, isFeatured: false, prepTime: 16, tags: ['italiana'], sortOrder: 3 },
    { id: 'prod-salad', restaurantId, categoryId: 'cat-entradas', name: 'Ensalada César', description: 'Lechuga romana, crutones dorados y parmesano.', price: 8.5, cost: 2.4, imageUrl: '/public/img/ensalada.svg', modelUrl: 'https://raw.githubusercontent.com/KhronosGroup/glTF-Sample-Models/master/2.0/Avocado/glTF-Binary/Avocado.glb', videoUrl: null, ingredients: ['lechuga romana', 'crutones', 'parmesano'], allergens: ['gluten', 'lactosa'], isAvailable: true, isFeatured: true, prepTime: 8, tags: ['ligera', '4d'], sortOrder: 4 },
    { id: 'prod-pollo', restaurantId, categoryId: 'cat-carnes', name: 'Pollo a la Brasa', description: 'Pollo marinado con especias, papas rústicas y ensalada.', price: 14.5, cost: 5, imageUrl: '/public/img/pollo.svg', modelUrl: null, videoUrl: null, ingredients: ['pollo', 'papas', 'especias'], allergens: [], isAvailable: true, isFeatured: true, prepTime: 25, tags: ['parrilla', 'familiar'], sortOrder: 5 },
    { id: 'prod-tiramisu', restaurantId, categoryId: 'cat-postres', name: 'Tiramisú', description: 'Clásico italiano con café, mascarpone y cacao.', price: 6, cost: 1.8, imageUrl: '/public/img/tiramisu.svg', modelUrl: null, videoUrl: null, ingredients: ['mascarpone', 'café', 'cacao'], allergens: ['gluten', 'lactosa', 'huevo'], isAvailable: true, isFeatured: false, prepTime: 5, tags: ['dulce'], sortOrder: 6 },
    { id: 'prod-refresco', restaurantId, categoryId: 'cat-bebidas', name: 'Refresco de la Casa', description: 'Limón, hierbabuena y soda, servido bien frío.', price: 3.5, cost: 0.7, imageUrl: '/public/img/refresco.svg', modelUrl: null, videoUrl: null, ingredients: ['limón', 'hierbabuena', 'soda'], allergens: [], isAvailable: true, isFeatured: false, prepTime: 3, tags: ['frío'], sortOrder: 7 },
    { id: 'prod-cerveza', restaurantId, categoryId: 'cat-bebidas', name: 'Cerveza Artesanal', description: 'Lager local de 330 ml.', price: 5, cost: 1.5, imageUrl: '/public/img/cerveza.svg', modelUrl: null, videoUrl: null, ingredients: ['cebada', 'lúpulo'], allergens: ['gluten'], isAvailable: true, isFeatured: false, prepTime: 2, tags: ['frío', 'alcohol'], sortOrder: 8 },
    { id: 'prod-alitas', restaurantId, categoryId: 'cat-entradas', name: 'Alitas BBQ', description: 'Alitas glaseadas con salsa BBQ y dip de la casa.', price: 9, cost: 2.9, imageUrl: '/public/img/pollo.svg', modelUrl: null, videoUrl: null, ingredients: ['alitas', 'salsa bbq', 'miel'], allergens: [], isAvailable: true, isFeatured: false, prepTime: 14, tags: ['para compartir'], sortOrder: 9 },
    { id: 'prod-margarita', restaurantId, categoryId: 'cat-pizzas', name: 'Pizza Margarita', description: 'Tomate San Marzano, mozzarella y albahaca fresca.', price: 10.5, cost: 3, imageUrl: '/public/img/pizza.svg', modelUrl: null, videoUrl: null, ingredients: ['masa', 'tomate', 'mozzarella', 'albahaca'], allergens: ['gluten', 'lactosa'], isAvailable: true, isFeatured: false, prepTime: 16, tags: ['vegetariana'], sortOrder: 10 },
  ];

  const tables = Array.from({ length: 10 }, (_, i) => ({
    id: `table-${i + 1}`,
    restaurantId,
    number: i + 1,
    name: i === 8 ? 'Barra 1' : i === 9 ? 'Terraza 1' : `Mesa ${i + 1}`,
    seats: [4, 4, 2, 6, 4, 2, 8, 4, 2, 4][i],
    status: 'available',
    qrToken: `demo-token-${i + 1}`,
    currentOrderId: null,
    occupiedSince: null,
    positionX: 0,
    positionY: 0,
    active: true,
  }));

  const orders = [
    {
      id: 'order-demo-1', restaurantId, orderNumber: 1001, tableId: 'table-1', sessionId: null,
      customerName: 'Ana Torres', customerPhone: null, status: 'preparing', kitchenStatus: 'preparing',
      paymentStatus: 'unpaid', subtotal: 22, tax: 2.64, serviceCharge: 0, tip: 0, discount: 0, total: 24.64,
      paymentMethod: null, source: 'qr', publicToken: 'demo-public-1', notes: 'Sin cebolla en la pizza',
      createdBy: null, createdAt: minutesAgo(12), updatedAt: minutesAgo(12), readyAt: null, paidAt: null,
      items: [
        { id: 'oi-1', orderId: 'order-demo-1', productId: 'prod-pizza', productName: 'Pizza Especial', unitPrice: 12, quantity: 1, notes: 'Sin cebolla', status: 'preparing' },
        { id: 'oi-2', orderId: 'order-demo-1', productId: 'prod-refresco', productName: 'Refresco de la Casa', unitPrice: 3.5, quantity: 2, notes: null, status: 'served' },
        { id: 'oi-3', orderId: 'order-demo-1', productId: 'prod-tiramisu', productName: 'Tiramisú', unitPrice: 6, quantity: 1, notes: null, status: 'pending' },
      ],
    },
    {
      id: 'order-demo-2', restaurantId, orderNumber: 1002, tableId: 'table-2', sessionId: null,
      customerName: 'Carlos Ruiz', customerPhone: null, status: 'ready', kitchenStatus: 'ready',
      paymentStatus: 'unpaid', subtotal: 14.5, tax: 1.74, serviceCharge: 0, tip: 0, discount: 0, total: 16.24,
      paymentMethod: null, source: 'pos', publicToken: 'demo-public-2', notes: null,
      createdBy: 'user-admin', createdAt: minutesAgo(25), updatedAt: minutesAgo(4), readyAt: minutesAgo(4), paidAt: null,
      items: [
        { id: 'oi-4', orderId: 'order-demo-2', productId: 'prod-pollo', productName: 'Pollo a la Brasa', unitPrice: 14.5, quantity: 1, notes: null, status: 'ready' },
      ],
    },
    {
      id: 'order-demo-3', restaurantId, orderNumber: 1003, tableId: 'table-4', sessionId: null,
      customerName: 'Mesa 4', customerPhone: null, status: 'completed', kitchenStatus: 'served',
      paymentStatus: 'paid', subtotal: 31, tax: 3.72, serviceCharge: 0, tip: 0, discount: 0, total: 34.72,
      paymentMethod: 'card', source: 'pos', publicToken: 'demo-public-3', notes: null,
      createdBy: 'user-admin', createdAt: new Date(Date.now() - 86400000).toISOString(), updatedAt: new Date(Date.now() - 86400000).toISOString(), readyAt: null, paidAt: new Date(Date.now() - 86400000).toISOString(),
      items: [
        { id: 'oi-5', orderId: 'order-demo-3', productId: 'prod-burger', productName: 'Hamburguesa Clásica', unitPrice: 10, quantity: 2, notes: null, status: 'served' },
        { id: 'oi-6', orderId: 'order-demo-3', productId: 'prod-pasta', productName: 'Pasta Alfredo', unitPrice: 11, quantity: 1, notes: null, status: 'served' },
      ],
    },
    {
      id: 'order-demo-4', restaurantId, orderNumber: 1004, tableId: 'table-3', sessionId: null,
      customerName: 'Lucía M.', customerPhone: null, status: 'pending', kitchenStatus: 'pending',
      paymentStatus: 'unpaid', subtotal: 20, tax: 2.4, serviceCharge: 0, tip: 0, discount: 0, total: 22.4,
      paymentMethod: null, source: 'qr', publicToken: 'demo-public-4', notes: null,
      createdBy: null, createdAt: minutesAgo(3), updatedAt: minutesAgo(3), readyAt: null, paidAt: null,
      items: [
        { id: 'oi-7', orderId: 'order-demo-4', productId: 'prod-burger', productName: 'Hamburguesa Clásica', unitPrice: 10, quantity: 2, notes: 'Una sin queso', status: 'pending' },
      ],
    },
  ];

  tables[0].status = 'occupied'; tables[0].currentOrderId = 'order-demo-1'; tables[0].occupiedSince = minutesAgo(12);
  tables[1].status = 'occupied'; tables[1].currentOrderId = 'order-demo-2'; tables[1].occupiedSince = minutesAgo(25);
  tables[2].status = 'occupied'; tables[2].currentOrderId = 'order-demo-4'; tables[2].occupiedSince = minutesAgo(3);

  const payments = [
    { id: 'pay-demo-1', restaurantId, orderId: 'order-demo-3', amount: 34.72, method: 'card', status: 'completed', provider: 'manual', providerRef: null, splitLabel: null, createdAt: new Date(Date.now() - 86400000).toISOString() },
  ];

  const waiterCalls = [
    { id: 'call-demo-1', restaurantId, tableId: 'table-2', orderId: 'order-demo-2', reason: 'Cuenta', status: 'pending', createdAt: minutesAgo(2), resolvedAt: null, resolvedBy: null },
    { id: 'call-demo-2', restaurantId, tableId: 'table-5', orderId: null, reason: 'Asistencia', status: 'attending', createdAt: minutesAgo(7), resolvedAt: null, resolvedBy: 'user-waiter' },
  ];

  const reviews = [
    { id: 'review-demo-1', restaurantId, orderId: 'order-demo-3', tableId: 'table-4', rating: 5, comment: 'Excelente servicio y la hamburguesa espectacular.', customerName: 'Mesa 4', createdAt: new Date(Date.now() - 86400000).toISOString() },
    { id: 'review-demo-2', restaurantId, orderId: null, tableId: 'table-7', rating: 4, comment: 'Muy rico todo, la atención podría ser más rápida.', customerName: 'Andrea', createdAt: minutesAgo(240) },
    { id: 'review-demo-3', restaurantId, orderId: null, tableId: 'table-9', rating: 5, comment: 'La carta 4D sorprendió a mis hijos.', customerName: 'Familia Gómez', createdAt: minutesAgo(1500) },
  ];

  const inventory = [
    { id: 'inv-1', restaurantId, name: 'Harina', stock: 25, minStock: 10, unit: 'kg', cost: 1.2, status: 'normal', updatedAt: nowIso() },
    { id: 'inv-2', restaurantId, name: 'Queso mozzarella', stock: 8, minStock: 5, unit: 'kg', cost: 7.5, status: 'normal', updatedAt: nowIso() },
    { id: 'inv-3', restaurantId, name: 'Carne de res', stock: 12, minStock: 8, unit: 'kg', cost: 9.8, status: 'normal', updatedAt: nowIso() },
    { id: 'inv-4', restaurantId, name: 'Pollo', stock: 6, minStock: 7, unit: 'kg', cost: 5.2, status: 'low', updatedAt: nowIso() },
    { id: 'inv-5', restaurantId, name: 'Tomate', stock: 15, minStock: 6, unit: 'kg', cost: 1.8, status: 'normal', updatedAt: nowIso() },
    { id: 'inv-6', restaurantId, name: 'Lechuga', stock: 4, minStock: 5, unit: 'kg', cost: 1.1, status: 'low', updatedAt: nowIso() },
    { id: 'inv-7', restaurantId, name: 'Café en grano', stock: 3, minStock: 2, unit: 'kg', cost: 12, status: 'normal', updatedAt: nowIso() },
    { id: 'inv-8', restaurantId, name: 'Cerveza artesanal', stock: 24, minStock: 12, unit: 'botellas', cost: 1.4, status: 'normal', updatedAt: nowIso() },
  ];

  const purchases = [
    { id: 'purchase-1', restaurantId, supplier: 'Distribuidora Central', total: 245, date: new Date(Date.now() - 172800000).toISOString().slice(0, 10), status: 'received', notes: 'Reposición semanal', createdAt: minutesAgo(2880) },
    { id: 'purchase-2', restaurantId, supplier: 'Lácteos del Valle', total: 120.5, date: new Date(Date.now() - 86400000).toISOString().slice(0, 10), status: 'pending', notes: 'Queso y crema', createdAt: minutesAgo(1440) },
    { id: 'purchase-3', restaurantId, supplier: 'Carnes Premium', total: 380, date: new Date().toISOString().slice(0, 10), status: 'pending', notes: 'Res y pollo', createdAt: minutesAgo(180) },
  ];

  const users = [
    { id: 'user-admin', email: 'admin@restaurantpro.app', password: 'admin123', fullName: 'Administrador Demo', role: 'owner' },
    { id: 'user-waiter', email: 'mesero@restaurantpro.app', password: 'mesero123', fullName: 'Mesero Demo', role: 'waiter' },
    { id: 'user-cashier', email: 'cajero@restaurantpro.app', password: 'cajero123', fullName: 'Cajero Demo', role: 'cashier' },
    { id: 'user-kitchen', email: 'cocina@restaurantpro.app', password: 'cocina123', fullName: 'Cocinero Demo', role: 'kitchen' },
  ];

  const profiles = users.map((u) => ({ id: u.id, fullName: u.fullName, email: u.email, phone: null, avatarUrl: null }));
  const memberships = users.map((u) => ({ id: `mem-${u.id}`, restaurantId, userId: u.id, role: u.role, active: true, createdAt: nowIso(), profile: profiles.find((p) => p.id === u.id) }));

  return {
    _version: 2,
    restaurant: {
      id: restaurantId,
      name: 'Restaurant Pro Demo',
      slug: 'demo',
      address: 'Av. Principal 123, Ciudad',
      phone: '+1 555 0100',
      email: 'demo@restaurantpro.app',
      currency: 'USD',
      taxRate: 12,
      serviceCharge: 0,
      logoUrl: '/public/img/logo.svg',
      coverUrl: null,
      plan: 'pro',
      commissionRate: 1.5,
      active: true,
      settings: { tipOptions: [0, 10, 15, 20], paymentMethods: ['cash', 'card', 'transfer', 'qr', 'online'], welcomeMessage: 'Bienvenido a Restaurant Pro' },
      createdAt: nowIso(),
    },
    categories,
    products,
    tables,
    orders,
    payments,
    waiterCalls,
    reviews,
    inventory,
    purchases,
    users,
    profiles,
    memberships,
    plans: [
      { id: 'free', name: 'Free', priceMonthly: 0, commissionRate: 3, maxLocales: 1, maxUsers: 3, featureKeys: [], features: ['1 local', '3 usuarios', 'Carta QR', 'Pedidos', 'Cocina'] },
      { id: 'pro', name: 'Pro', priceMonthly: 49, commissionRate: 1.5, maxLocales: 3, maxUsers: 15, featureKeys: ['menu_4d', 'product_video', 'split_payments', 'reviews', 'reports'], features: ['3 locales', '15 usuarios', 'Carta 4D', 'Video de platos', 'Pagos divididos', 'Reseñas', 'Reportes'] },
      { id: 'business', name: 'Business', priceMonthly: 149, commissionRate: 0.5, maxLocales: null, maxUsers: null, featureKeys: ['menu_4d', 'product_video', 'split_payments', 'reviews', 'reports', 'priority_support'], features: ['Locales ilimitados', 'Usuarios ilimitados', 'Multi-local sin límite', 'Soporte prioritario'] },
    ],
    subscription: { restaurantId, planId: 'pro', status: 'active', currentPeriodEnd: new Date(Date.now() + 2592000000).toISOString() },
    movements: [],
    session: null,
    nextOrderNumber: 1005,
    createdAt: nowIso(),
  };
}

function loadDemoData() {
  const saved = safeJson(localStorage.getItem(DEMO_KEY));
  if (saved && saved._version === 2 && saved.restaurant) {
    if (!Array.isArray(saved.restaurants) || !saved.restaurants.length) saved.restaurants = [saved.restaurant];
    if (!saved.restaurants.some((r) => r.id === saved.restaurant.id)) saved.restaurants.push(saved.restaurant);
    return saved;
  }
  const data = createDemoData();
  data.restaurants = [data.restaurant];
  localStorage.setItem(DEMO_KEY, JSON.stringify(data));
  return data;
}

function saveDemo(db) {
  localStorage.setItem(DEMO_KEY, JSON.stringify(db));
}

function tableName(db, tableId) {
  return db.tables.find((t) => t.id === tableId)?.name || 'Sin mesa';
}

function demoRestaurantList(db) {
  if (Array.isArray(db.restaurants) && db.restaurants.length) return db.restaurants;
  return db.restaurant ? [db.restaurant] : [];
}

function demoRestaurantBySlug(db, slug) {
  return demoRestaurantList(db).find((r) => r.slug === slug) || null;
}

function demoRestaurantById(db, id) {
  return demoRestaurantList(db).find((r) => r.id === id) || db.restaurant || null;
}

/* ============================================================
   STORE
   ============================================================ */
class StoreService {
  constructor() {
    this.demo = useDemoMode();
    this.db = null;
    this.sb = null;
    this.state = {
      ready: false,
      user: null,
      profile: null,
      isPlatformAdmin: false,
      restaurants: [],
      restaurant: null,
      membership: null,
      subscription: null,
    };
  }

  onChange(fn) {
    listeners.add(fn);
    return () => listeners.delete(fn);
  }

  async init() {
    this.demo = useDemoMode();
    if (this.demo) {
      this.db = loadDemoData();
      const session = safeJson(localStorage.getItem(SESSION_KEY));
      if (session?.userId) {
        const user = this.db.users.find((u) => u.id === session.userId);
        if (user) this.applyDemoSession(user, session.restaurantId);
      }
      window.addEventListener('storage', (e) => {
        if (e.key === DEMO_KEY) {
          this.db = loadDemoData();
          this.refreshDemoContext();
          emit('realtime', { table: 'storage' });
        }
      });
      this.state.ready = true;
      emit('ready', { demo: true });
      return this.state;
    }

    this.sb = await getSupabase();
    const { data: { session } } = await this.sb.auth.getSession();
    if (session?.user) await this.loadSupabaseContext(session.user);
    this.state.ready = true;
    emit('ready', { demo: false });
    return this.state;
  }

  isDemo() { return this.demo; }
  isPlatformAdmin() { return Boolean(this.state.isPlatformAdmin); }
  canManageLocales() {
    return this.isPlatformAdmin() || ['owner', 'admin'].includes(this.getRole());
  }
  getUser() { return this.state.user; }
  getProfile() { return this.state.profile; }
  getRestaurant() { return this.state.restaurant; }
  getMembership() { return this.state.membership; }
  getRole() { return this.state.membership?.role || null; }
  getRestaurants() { return this.state.restaurants; }
  getSubscription() { return this.state.subscription; }

  isLoggedIn() { return Boolean(this.state.user && this.state.restaurant); }

  async signIn(email, password) {
    if (this.demo) {
      const user = this.db.users.find((u) => u.email.toLowerCase() === String(email).toLowerCase());
      if (!user || user.password !== password) throw new Error('Correo o contraseña incorrectos');
      const membership = this.db.memberships.find((m) => m.userId === user.id && m.active);
      if (!membership) throw new Error('Este usuario no tiene acceso a ningún local');
      localStorage.setItem(SESSION_KEY, JSON.stringify({ userId: user.id, restaurantId: membership.restaurantId }));
      this.applyDemoSession(user, membership.restaurantId);
      emit('login', { demo: true });
      return this.state;
    }

    const { data, error } = await this.sb.auth.signInWithPassword({ email, password });
    if (error) throw new Error(this.translateAuthError(error.message));
    await this.loadSupabaseContext(data.user);
    if (!this.state.restaurant) {
      await this.sb.auth.signOut();
      throw new Error('Tu usuario no tiene un local asignado. Pide una invitación al administrador.');
    }
    this.subscribeRealtime();
    emit('login', { demo: false });
    return this.state;
  }

  async signOut() {
    if (this.demo) {
      localStorage.removeItem(SESSION_KEY);
      this.state.user = null;
      this.state.profile = null;
      this.state.isPlatformAdmin = false;
      this.state.membership = null;
      this.state.restaurant = null;
      this.state.restaurants = [];
      emit('logout');
      return;
    }
    await this.removePushSubscription();
    if (this.sb) await this.sb.auth.signOut();
    this.state.user = null;
    this.state.profile = null;
    this.state.isPlatformAdmin = false;
    this.state.membership = null;
    this.state.restaurant = null;
    this.state.restaurants = [];
    if (realtimeChannel) { this.sb.removeChannel(realtimeChannel); realtimeChannel = null; }
    emit('logout');
  }

  async savePushSubscription(subscription) {
    if (this.demo) throw new Error('Las notificaciones push requieren una cuenta conectada a Supabase.');
    const restaurant = this.requireRestaurant();
    const user = this.state.user;
    const role = this.getRole();
    if (!user?.id || !['waiter', 'kitchen'].includes(role)) {
      throw new Error('Solo Cocina y Mesero pueden activar estos avisos.');
    }

    const payload = typeof subscription?.toJSON === 'function' ? subscription.toJSON() : subscription;
    if (!payload?.endpoint || !payload?.keys?.p256dh || !payload?.keys?.auth) {
      throw new Error('El navegador devolvió una suscripción de notificaciones inválida.');
    }

    const { error } = await this.sb.from('push_subscriptions').upsert({
      user_id: user.id,
      restaurant_id: restaurant.id,
      role,
      endpoint: payload.endpoint,
      subscription: payload,
    }, { onConflict: 'user_id,restaurant_id,endpoint' });
    if (error) throw new Error(`No se pudo registrar este teléfono: ${error.message}`);
  }

  async removePushSubscription() {
    if (this.demo || !this.sb || !this.state.user?.id || !this.state.restaurant?.id
      || !('serviceWorker' in navigator) || !('PushManager' in window)) return;

    const registration = await navigator.serviceWorker.ready;
    const subscription = await registration.pushManager.getSubscription();
    if (!subscription) return;

    const { error } = await this.sb.from('push_subscriptions').delete()
      .eq('user_id', this.state.user.id)
      .eq('restaurant_id', this.state.restaurant.id)
      .eq('endpoint', subscription.endpoint);
    if (error) throw new Error(`No se pudo desactivar este teléfono: ${error.message}`);
    const unsubscribed = await subscription.unsubscribe();
    if (!unsubscribed) throw new Error('No se pudo cancelar la suscripción de este teléfono.');
  }

  async resetPassword(email) {
    if (this.demo) return { demo: true };
    const { error } = await this.sb.auth.resetPasswordForEmail(email, {
      redirectTo: `${window.location.origin}/reset-password.html`,
    });
    if (error) throw new Error(error.message);
    return { demo: false };
  }

  async updatePassword(newPassword) {
    if (this.demo) throw new Error('Modo demo no tiene recuperación por correo');
    if (!newPassword || newPassword.length < 12 || newPassword.length > 200) throw new Error('Contraseña inválida (12-200 caracteres)');
    const { error } = await this.sb.auth.updateUser({ password: newPassword });
    if (error) throw new Error(error.message);
    // Cerrar otras sesiones tras cambio de contraseña si la versión soporta signOut({scope:'others'}).
    try { await this.sb.auth.signOut({ scope: 'others' }); } catch { /* noop */ }
    return { ok: true };
  }

  translateAuthError(message) {
    const map = {
      'Invalid login credentials': 'Correo o contraseña incorrectos',
      'Email not confirmed': 'Debes confirmar tu correo antes de entrar',
      'Too many requests': 'Demasiados intentos. Espera un momento.',
    };
    return map[message] || message;
  }

  applyDemoSession(user, restaurantId) {
    if (!Array.isArray(this.db.restaurants) || !this.db.restaurants.length) {
      this.db.restaurants = [this.db.restaurant];
    }
    const isPlatformAdmin = user.id === 'user-admin' || Boolean(user.isPlatformAdmin);
    const mine = this.db.memberships.filter((m) => m.userId === user.id && m.active);
    const allowedIds = isPlatformAdmin
      ? this.db.restaurants.map((r) => r.id)
      : mine.map((m) => m.restaurantId);
    const restaurant = this.db.restaurants.find((r) => r.id === restaurantId && allowedIds.includes(r.id))
      || this.db.restaurants.find((r) => allowedIds.includes(r.id))
      || this.db.restaurant
      || this.db.restaurants[0];
    this.db.restaurant = restaurant;

    const membership = mine.find((m) => m.restaurantId === restaurant.id)
      || (isPlatformAdmin ? { id: null, restaurantId: restaurant.id, userId: user.id, role: 'owner', active: true } : mine[0] || null);
    const restaurants = (isPlatformAdmin ? this.db.restaurants : this.db.restaurants.filter((r) => mine.some((m) => m.restaurantId === r.id)))
      .map((r) => ({ ...r, role: mine.find((m) => m.restaurantId === r.id)?.role || (isPlatformAdmin ? 'owner' : 'waiter') }));

    this.state.user = { id: user.id, email: user.email };
    this.state.profile = this.db.profiles.find((p) => p.id === user.id) || { id: user.id, fullName: user.fullName, email: user.email };
    this.state.isPlatformAdmin = isPlatformAdmin;
    this.state.restaurant = restaurant;
    this.state.restaurants = restaurants.length ? restaurants : [{ ...restaurant, role: membership?.role || 'waiter' }];
    this.state.membership = membership;
    this.state.subscription = this.db.subscription;
  }

  refreshDemoContext() {
    const session = safeJson(localStorage.getItem(SESSION_KEY));
    if (!session?.userId) return;
    const user = this.db.users.find((u) => u.id === session.userId);
    if (user) this.applyDemoSession(user, session.restaurantId);
  }

  async loadSupabaseContext(user) {
    this._caps = null; this._capsRestaurantId = null;
    const [{ data: profile }, { data: memberships }, platformAdminResult] = await Promise.all([
      this.sb.from('profiles').select('*').eq('id', user.id).maybeSingle(),
      this.sb.from('memberships').select('*, restaurants(*)').eq('user_id', user.id).eq('active', true),
      this.sb.rpc('is_platform_admin').then((r) => r, () => ({ data: false, error: null })),
    ]);

    const isPlatformAdmin = Boolean(platformAdminResult?.data === true);
    let restaurants = (memberships || []).filter((m) => m.restaurants).map((m) => ({
      ...toCamel(m.restaurants),
      role: m.role,
      membershipId: m.id,
    }));

    if (isPlatformAdmin) {
      const { data: allRestaurants } = await this.sb.from('restaurants').select('*').eq('active', true).order('created_at');
      if (Array.isArray(allRestaurants) && allRestaurants.length) {
        const memByRest = new Map((memberships || []).map((m) => [m.restaurant_id, m]));
        restaurants = allRestaurants.map((r) => {
          const m = memByRest.get(r.id);
          return {
            ...toCamel(r),
            role: m?.role || 'owner',
            membershipId: m?.id || null,
          };
        });
      }
    }

    const savedId = localStorage.getItem(RESTAURANT_KEY);
    const chosen = restaurants.find((r) => r.id === savedId) || restaurants[0] || null;
    if (chosen) localStorage.setItem(RESTAURANT_KEY, chosen.id);
    const membership = (memberships || []).find((m) => m.restaurant_id === chosen?.id);

    this.state.user = { id: user.id, email: user.email };
    this.state.profile = profile ? toCamel(profile) : { id: user.id, fullName: user.email?.split('@')[0], email: user.email };
    this.state.isPlatformAdmin = isPlatformAdmin;
    this.state.restaurants = restaurants;
    this.state.restaurant = chosen;
    // El superadministrador siempre opera con acceso completo, aunque su
    // membresía en el local tenga un rol limitado (mesero, cajero, etc.).
    this.state.membership = membership
      ? { id: membership.id, role: isPlatformAdmin ? 'owner' : membership.role, active: membership.active }
      : (isPlatformAdmin && chosen ? { id: null, role: 'owner', active: true } : null);

    if (chosen) {
      const { data: sub } = await this.sb.from('subscriptions').select('*').eq('restaurant_id', chosen.id).maybeSingle();
      this.state.subscription = sub ? toCamel(sub) : null;
      this.subscribeRealtime();
    }
  }

  async switchRestaurant(id) {
    const target = this.state.restaurants.find((r) => r.id === id);
    if (!target) return;
    if (!this.state.isPlatformAdmin && !target.role) throw new Error('No tienes acceso a ese local');
    if (this.demo) {
      const demoTarget = this.db.restaurants.find((r) => r.id === id);
      if (!demoTarget) throw new Error('Local no encontrado');
      localStorage.setItem(SESSION_KEY, JSON.stringify({ userId: this.state.user.id, restaurantId: id }));
      this.applyDemoSession(this.db.users.find((u) => u.id === this.state.user.id), id);
      emit('restaurant', { id });
      return;
    }

    const restaurant = this.state.restaurants.find((r) => r.id === id);
    if (!restaurant) return;
    localStorage.setItem(RESTAURANT_KEY, id);
    this.state.restaurant = restaurant;
    this._caps = null; this._capsRestaurantId = null;
    const { data: row } = await this.sb.from('memberships').select('*')
      .eq('restaurant_id', id).eq('user_id', this.state.user.id).eq('active', true).maybeSingle();
    this.state.membership = row
      ? { id: row.id, role: this.state.isPlatformAdmin ? 'owner' : row.role, active: row.active }
      : { id: null, role: 'owner', active: true };
    const { data: sub } = await this.sb.from('subscriptions').select('*').eq('restaurant_id', id).maybeSingle();
    this.state.subscription = sub ? toCamel(sub) : null;
    this.subscribeRealtime();
    emit('restaurant', { id });
  }

  subscribeRealtime() {
    if (this.demo || !this.sb || !this.state.restaurant) return;
    if (realtimeChannel) this.sb.removeChannel(realtimeChannel);
    const restaurantId = this.state.restaurant.id;
    // Nombre único: el canal anterior puede tardar en cerrarse y reutilizar el tema rompe la suscripción.
    realtimeSeq += 1;
    let channel = this.sb.channel(`restaurant-${restaurantId}-${realtimeSeq}`);
    for (const table of ['orders', 'order_items', 'restaurant_tables', 'waiter_calls', 'reviews', 'payments', 'inventory_items']) {
      channel = channel.on('postgres_changes', {
        event: '*', schema: 'public', table,
        ...(table === 'order_items' ? {} : { filter: `restaurant_id=eq.${restaurantId}` }),
      }, (payload) => emit('realtime', { table, payload }));
    }
    // Tasa del dólar y ajustes del local: se sincronizan entre dispositivos.
    channel = channel.on('postgres_changes', {
      event: 'UPDATE', schema: 'public', table: 'restaurants', filter: `id=eq.${restaurantId}`,
    }, (payload) => {
      if (payload.new?.id === restaurantId) {
        const row = toCamel(payload.new);
        this.state.restaurant = { ...this.state.restaurant, ...row };
        const entry = (this.state.restaurants || []).find((r) => r.id === restaurantId);
        if (entry) Object.assign(entry, row);
        emit('restaurant', { id: restaurantId });
      }
    });
    realtimeChannel = channel.subscribe();
  }

  requireRestaurant() {
    if (!this.state.restaurant) throw new Error('No hay un local seleccionado');
    return this.state.restaurant;
  }

  /* ==========================================================
     MESAS
     ========================================================== */
  async getTables() {
    if (this.demo) return this.db.tables.filter((t) => t.restaurantId === this.requireRestaurant().id).sort((a, b) => a.number - b.number);
    const { data, error } = await this.sb.from('restaurant_tables').select('*')
      .eq('restaurant_id', this.requireRestaurant().id).eq('active', true).order('number');
    if (error) throw error;
    return data.map(toCamel);
  }

  async createTable(payload) {
    const restaurant = this.requireRestaurant();
    if (this.demo) {
      const table = {
        id: uid(), restaurantId: restaurant.id, number: Number(payload.number), name: payload.name || `Mesa ${payload.number}`,
        seats: Number(payload.seats || 4), status: 'available', qrToken: uid(), currentOrderId: null,
        occupiedSince: null, positionX: 0, positionY: 0, active: true,
      };
      this.db.tables.push(table); saveDemo(this.db); emit(); return table;
    }
    const { data, error } = await this.sb.from('restaurant_tables').insert({
      restaurant_id: restaurant.id,
      number: Number(payload.number),
      name: payload.name || `Mesa ${payload.number}`,
      seats: Number(payload.seats || 4),
    }).select().single();
    if (error) throw error;
    emit(); return toCamel(data);
  }

  async updateTable(id, patch) {
    if (this.demo) {
      const table = this.db.tables.find((t) => t.id === id);
      Object.assign(table, patch); saveDemo(this.db); emit(); return table;
    }
    const snake = {};
    for (const [k, v] of Object.entries(patch)) snake[k.replace(/[A-Z]/g, (m) => '_' + m.toLowerCase())] = v;
    const { data, error } = await this.sb.from('restaurant_tables').update(snake).eq('id', id).select().single();
    if (error) throw error;
    emit(); return toCamel(data);
  }

  async deleteTable(id) {
    if (this.demo) {
      this.db.tables = this.db.tables.filter((t) => t.id !== id); saveDemo(this.db); emit(); return;
    }
    const { error } = await this.sb.from('restaurant_tables').delete().eq('id', id);
    if (error) throw error; emit();
  }

  async regenerateTableToken(id) {
    if (this.demo) {
      const table = this.db.tables.find((t) => t.id === id);
      table.qrToken = uid(); saveDemo(this.db); emit(); return table.qrToken;
    }
    const { data, error } = await this.sb.rpc('regenerate_table_token', { p_table_id: id });
    if (error) throw error; emit(); return data;
  }

  /* ==========================================================
     CATEGORÍAS Y PRODUCTOS
     ========================================================== */
  async getCategories() {
    if (this.demo) return this.db.categories.filter((c) => c.restaurantId === this.requireRestaurant().id && c.active).sort((a, b) => a.sortOrder - b.sortOrder);
    const { data, error } = await this.sb.from('categories').select('*')
      .eq('restaurant_id', this.requireRestaurant().id).eq('active', true).order('sort_order');
    if (error) throw error;
    return data.map(toCamel);
  }

  async createCategory(payload) {
    const restaurant = this.requireRestaurant();
    if (this.demo) {
      const cat = { id: uid(), restaurantId: restaurant.id, name: payload.name, icon: payload.icon || '🍽️', sortOrder: Number(payload.sortOrder || 99), active: true };
      this.db.categories.push(cat); saveDemo(this.db); emit(); return cat;
    }
    const { data, error } = await this.sb.from('categories').insert({
      restaurant_id: restaurant.id, name: payload.name, icon: payload.icon || '🍽️', sort_order: Number(payload.sortOrder || 99),
    }).select().single();
    if (error) throw error; emit(); return toCamel(data);
  }

  async updateCategory(id, patch) {
    if (this.demo) {
      const cat = this.db.categories.find((c) => c.id === id); Object.assign(cat, patch); saveDemo(this.db); emit(); return cat;
    }
    const snake = { name: patch.name, icon: patch.icon, sort_order: patch.sortOrder, active: patch.active };
    Object.keys(snake).forEach((k) => snake[k] === undefined && delete snake[k]);
    const { data, error } = await this.sb.from('categories').update(snake).eq('id', id).select().single();
    if (error) throw error; emit(); return toCamel(data);
  }

  async deleteCategory(id) {
    if (this.demo) {
      this.db.categories = this.db.categories.filter((c) => c.id !== id);
      this.db.products.forEach((p) => { if (p.categoryId === id) p.categoryId = null; });
      saveDemo(this.db); emit(); return;
    }
    const { error } = await this.sb.from('categories').delete().eq('id', id);
    if (error) throw error; emit();
  }

  async getProducts() {
    if (this.demo) {
      return this.db.products.filter((p) => p.restaurantId === this.requireRestaurant().id)
        .map((p) => ({ ...p, categoryName: this.db.categories.find((c) => c.id === p.categoryId)?.name || 'Sin categoría' }))
        .sort((a, b) => a.sortOrder - b.sortOrder);
    }
    const { data, error } = await this.sb.from('products').select('*, categories(name)')
      .eq('restaurant_id', this.requireRestaurant().id).order('sort_order');
    if (error) throw error;
    return data.map((row) => {
      const p = toCamel(row);
      p.categoryName = row.categories?.name || 'Sin categoría';
      delete p.categories;
      return p;
    });
  }

  productPayload(payload) {
    return {
      category_id: payload.categoryId || null,
      name: payload.name,
      description: payload.description || null,
      price: Number(payload.price || 0),
      cost: Number(payload.cost || 0),
      image_url: payload.imageUrl || null,
      model_url: payload.modelUrl || null,
      video_url: payload.videoUrl || null,
      ingredients: payload.ingredients || [],
      allergens: payload.allergens || [],
      is_available: payload.isAvailable !== false,
      is_featured: Boolean(payload.isFeatured),
      prep_time: Number(payload.prepTime || 15),
      tags: payload.tags || [],
      sort_order: Number(payload.sortOrder || 0),
    };
  }

  async createProduct(payload) {
    const restaurant = this.requireRestaurant();
    if (this.demo) {
      const product = { id: uid(), restaurantId: restaurant.id, ...payload, ingredients: payload.ingredients || [], allergens: payload.allergens || [], tags: payload.tags || [], sortOrder: Number(payload.sortOrder || 99), isAvailable: payload.isAvailable !== false, isFeatured: Boolean(payload.isFeatured), prepTime: Number(payload.prepTime || 15) };
      this.db.products.push(product); saveDemo(this.db); emit(); return product;
    }
    const { data, error } = await this.sb.from('products').insert({ restaurant_id: restaurant.id, ...this.productPayload(payload) }).select().single();
    if (error) throw error; emit(); return toCamel(data);
  }

  async updateProduct(id, payload) {
    if (this.demo) {
      const product = this.db.products.find((p) => p.id === id);
      Object.assign(product, payload, { sortOrder: payload.sortOrder ?? product.sortOrder });
      saveDemo(this.db); emit(); return product;
    }
    const { data, error } = await this.sb.from('products').update(this.productPayload(payload)).eq('id', id).select().single();
    if (error) throw error; emit(); return toCamel(data);
  }

  async deleteProduct(id) {
    if (this.demo) {
      this.db.products = this.db.products.filter((p) => p.id !== id); saveDemo(this.db); emit(); return;
    }
    const { error } = await this.sb.from('products').delete().eq('id', id);
    if (error) throw error; emit();
  }

  async uploadProductImage(file) {
    if (!file || !(file instanceof Blob)) throw new Error('Archivo inválido');
    const MAX_BYTES = 5 * 1024 * 1024;
    const allowedTypes = ['image/png', 'image/jpeg', 'image/webp'];
    if (!allowedTypes.includes(file.type)) throw new Error('Tipo no permitido: PNG, JPEG o WebP');
    if (file.size > MAX_BYTES) throw new Error('Archivo demasiado grande (máx 5 MB)');
    if (this.demo) {
      return await new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(reader.result);
        reader.onerror = reject;
        reader.readAsDataURL(file);
      });
    }
    const restaurant = this.requireRestaurant();
    const ext = ({ 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp' })[file.type];
    const safeName = `${uid()}.${ext}`;
    const path = `${restaurant.id}/${safeName}`;
    const { error } = await this.sb.storage.from('product-media').upload(path, file, { upsert: false, cacheControl: '3600', contentType: file.type });
    if (error) throw error;
    const { data } = this.sb.storage.from('product-media').getPublicUrl(path);
    return data.publicUrl;
  }

  async uploadProductModel(file) {
    if (!file || !(file instanceof Blob)) throw new Error('Archivo inválido');
    const MAX_BYTES = 20 * 1024 * 1024;
    const ext = String(file.name || '').toLowerCase().endsWith('.gltf') ? 'gltf' : 'glb';
    const contentType = file.type || (ext === 'gltf' ? 'model/gltf+json' : 'model/gltf-binary');
    if (!['model/gltf-binary', 'model/gltf+json', 'application/octet-stream'].includes(contentType)) {
      throw new Error('Tipo no permitido: .glb o .gltf');
    }
    if (file.size > MAX_BYTES) throw new Error('Archivo demasiado grande (máx 20 MB)');
    if (this.demo) {
      return await new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(reader.result);
        reader.onerror = reject;
        reader.readAsDataURL(file);
      });
    }
    const restaurant = this.requireRestaurant();
    const path = `${restaurant.id}/${uid()}.${ext}`;
    const { error } = await this.sb.storage.from('product-models').upload(path, file, { upsert: false, cacheControl: '3600', contentType });
    if (error) throw error;
    return this.sb.storage.from('product-models').getPublicUrl(path).data.publicUrl;
  }

  async uploadProductVideo(file) {
    if (!file || !(file instanceof Blob)) throw new Error('Archivo inválido');
    const MAX_BYTES = 50 * 1024 * 1024;
    const allowed = { 'video/mp4': 'mp4', 'video/webm': 'webm', 'video/quicktime': 'mov' };
    const contentType = file.type || 'video/mp4';
    const ext = allowed[contentType];
    if (!ext) throw new Error('Tipo no permitido: MP4, WebM o MOV');
    if (file.size > MAX_BYTES) throw new Error('Archivo demasiado grande (máx 50 MB)');
    if (this.demo) {
      return await new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(reader.result);
        reader.onerror = reject;
        reader.readAsDataURL(file);
      });
    }
    const restaurant = this.requireRestaurant();
    const path = `${restaurant.id}/${uid()}.${ext}`;
    const { error } = await this.sb.storage.from('product-videos').upload(path, file, { upsert: false, cacheControl: '3600', contentType });
    if (error) throw error;
    return this.sb.storage.from('product-videos').getPublicUrl(path).data.publicUrl;
  }

  /* ==========================================================
     PEDIDOS
     ========================================================== */
  async getOrders({ from = null, to = null, status = null, limit = 200 } = {}) {
    if (this.demo) {
      let rows = this.db.orders.filter((o) => o.restaurantId === this.requireRestaurant().id);
      if (from) rows = rows.filter((o) => new Date(o.createdAt) >= new Date(from));
      if (to) rows = rows.filter((o) => new Date(o.createdAt) <= new Date(to));
      if (status) rows = rows.filter((o) => o.status === status);
      return rows.sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt)).slice(0, limit)
        .map((o) => ({ ...o, table: this.db.tables.find((t) => t.id === o.tableId) || null, items: o.items || [] }));
    }
    let query = this.sb.from('orders')
      .select('*, restaurant_tables!orders_table_id_fkey(number,name), order_items(id,product_id,product_name,unit_price,quantity,notes,status)')
      .eq('restaurant_id', this.requireRestaurant().id)
      .order('created_at', { ascending: false })
      .limit(limit);
    if (from) query = query.gte('created_at', from);
    if (to) query = query.lte('created_at', to);
    if (status) query = query.eq('status', status);
    const { data, error } = await query;
    if (error) throw error;
    return data.map((row) => {
      const order = toCamel(row);
      order.table = row.restaurant_tables ? toCamel(row.restaurant_tables) : null;
      order.items = (row.order_items || []).map(toCamel);
      delete order.restaurantTables; delete order.orderItems;
      return order;
    });
  }

  async getSalesSummary(from, to = new Date()) {
    const restaurant = this.requireRestaurant();
    if (this.demo) {
      const orders = this.db.orders.filter((o) => o.restaurantId === restaurant.id && new Date(o.createdAt) >= from && o.status !== 'cancelled');
      const paid = orders.filter((o) => o.paymentStatus === 'paid' || o.status === 'completed');
      const sales = paid.reduce((s, o) => s + Number(o.total || 0), 0);
      return {
        orders: orders.length,
        paid: paid.length,
        sales,
        gross: orders.reduce((s, o) => s + Number(o.total || 0), 0),
        itemsSold: orders.reduce((s, o) => s + (o.items || []).reduce((x, i) => x + Number(i.quantity || 0), 0), 0),
        cost: 0,
        avg: paid.length ? sales / paid.length : 0,
        paidPct: orders.length ? Math.round(paid.length / orders.length * 100) : 0,
        series: [],
        methods: {},
        top: [],
      };
    }
    const { data, error } = await this.sb.rpc('restaurant_sales_summary', {
      p_restaurant_id: restaurant.id,
      p_from: from.toISOString(),
      p_to: to.toISOString(),
      p_tz_offset_minutes: -new Date().getTimezoneOffset(),
    });
    if (error) throw error;
    return toCamel(data);
  }

  getUsdRate() {
    return Number(this.state.restaurant?.settings?.usdRate || 0);
  }

  async updateUsdRate(rate) {
    const restaurant = this.requireRestaurant();
    const value = Math.max(0, Number(rate) || 0);
    const settings = { ...(restaurant.settings || {}), usdRate: value, usdRateUpdatedAt: nowIso() };
    if (this.demo) {
      this.db.restaurant.settings = settings;
      this.state.restaurant = { ...this.state.restaurant, settings };
      saveDemo(this.db); emit('restaurant', { id: restaurant.id }); return value;
    }
    const { error } = await this.sb.from('restaurants').update({ settings }).eq('id', restaurant.id);
    if (error) throw error;
    this.state.restaurant = { ...this.state.restaurant, settings };
    const entry = (this.state.restaurants || []).find((r) => r.id === restaurant.id);
    if (entry) entry.settings = settings;
    this._caps = null; this._capsRestaurantId = null;
    emit('restaurant', { id: restaurant.id });
    return value;
  }

  async getOrder(id) {
    if (this.demo) {
      const order = this.db.orders.find((o) => o.id === id);
      if (!order) return null;
      return { ...order, table: this.db.tables.find((t) => t.id === order.tableId) || null, items: order.items || [], payments: this.db.payments.filter((p) => p.orderId === id) };
    }
    const { data, error } = await this.sb.from('orders')
      .select('*, restaurant_tables!orders_table_id_fkey(number,name), order_items(*), payments(*)')
      .eq('id', id).single();
    if (error) throw error;
    const order = toCamel(data);
    order.table = data.restaurant_tables ? toCamel(data.restaurant_tables) : null;
    order.items = (data.order_items || []).map(toCamel);
    order.payments = (data.payments || []).map(toCamel);
    delete order.restaurantTables; delete order.orderItems;
    return order;
  }

  async createOrder({ tableId, items, customerName = null, notes = null, source = 'pos' }) {
    if (this.demo) return this.demoCreateOrder({ tableId, items, customerName, notes, source });
    const restaurant = this.requireRestaurant();
    const { data, error } = await this.sb.rpc('create_staff_order', {
      p_restaurant_id: restaurant.id,
      p_table_id: tableId || null,
      p_items: items.map((i) => ({ product_id: i.productId, quantity: i.quantity, notes: i.notes || null })),
      p_customer_name: customerName,
      p_notes: notes,
      p_source: source,
    });
    if (error) throw error;
    emit(); return toCamel(data);
  }

  demoCreateOrder({ tableId, items, customerName, notes, source, restaurantId = null }) {
    // En la carta pública no hay sesión iniciada: resolvemos el local desde la mesa.
    let restaurant = this.state.restaurant || this.db.restaurant;
    if (restaurantId) restaurant = this.db.restaurants?.find((r) => r.id === restaurantId) || restaurant;
    if (!restaurant && tableId) {
      const table = this.db.tables.find((t) => t.id === tableId);
      if (table) restaurant = this.db.restaurants?.find((r) => r.id === table.restaurantId) || this.db.restaurant;
    }
    if (!restaurant) throw new Error('No hay un local seleccionado');
    const orderId = uid();
    const orderNumber = this.db.nextOrderNumber++;
    const rows = [];
    let subtotal = 0;
    for (const item of items) {
      const product = this.db.products.find((p) => p.id === item.productId && p.isAvailable !== false);
      if (!product) throw new Error('Producto no disponible');
      const qty = Math.max(Number(item.quantity || 1), 1);
      subtotal += product.price * qty;
      rows.push({
        id: uid(), orderId, productId: product.id, productName: product.name,
        unitPrice: product.price, quantity: qty, notes: item.notes || null, status: 'pending',
      });
    }
    const tax = round2(subtotal * (Number(restaurant.taxRate) || 0) / 100);
    const service = round2(subtotal * (Number(restaurant.serviceCharge) || 0) / 100);
    const total = round2(subtotal + tax + service);
    const order = {
      id: orderId, restaurantId: restaurant.id, orderNumber, tableId: tableId || null, sessionId: null,
      customerName: customerName || null, customerPhone: null, status: 'pending', kitchenStatus: 'pending',
      paymentStatus: 'unpaid', subtotal: round2(subtotal), tax, serviceCharge: service, tip: 0, discount: 0,
      total, paymentMethod: null, source, publicToken: uid(), notes: notes || null,
      createdBy: this.state.user?.id || null, createdAt: nowIso(), updatedAt: nowIso(), readyAt: null, paidAt: null,
      items: rows,
    };
    this.db.orders.push(order);
    if (tableId) {
      const table = this.db.tables.find((t) => t.id === tableId);
      if (table) {
        table.status = 'occupied';
        table.currentOrderId = order.id;
        table.occupiedSince = table.occupiedSince || nowIso();
      }
    }
    saveDemo(this.db); emit('order', { order });
    return { orderId: order.id, orderNumber, publicToken: order.publicToken, subtotal: order.subtotal, tax, serviceCharge: service, total, status: 'pending' };
  }

  async updateOrder(id, patch) {
    if (this.demo) {
      const order = this.db.orders.find((o) => o.id === id);
      Object.assign(order, patch, { updatedAt: nowIso() });
      if (patch.status && ['completed', 'cancelled'].includes(patch.status)) this.demoRecalcTable(order.tableId);
      saveDemo(this.db); emit('order', { order }); return order;
    }
    const { data, error } = await this.sb.rpc('update_order_status', {
      p_order_id: id,
      p_status: patch.status ?? null,
      p_kitchen_status: patch.kitchenStatus ?? null,
    });
    if (error) throw error; emit(); return toCamel(data);
  }

  async updateKitchenStatus(id, kitchenStatus) {
    const allowed = ['pending', 'preparing', 'ready', 'served'];
    if (!allowed.includes(kitchenStatus)) throw new Error('Estado de cocina inválido');
    const statusMap = { pending: 'pending', preparing: 'preparing', ready: 'ready', served: 'served' };
    return this.updateOrder(id, { kitchenStatus, status: statusMap[kitchenStatus] });
  }

  async completeOrder(id) {
    return this.updateOrder(id, { status: 'completed', kitchenStatus: 'served' });
  }

  async cancelOrder(id) {
    if (this.demo) return this.updateOrder(id, { status: 'cancelled', kitchenStatus: 'served' });
    const { data, error } = await this.sb.rpc('cancel_order', { p_order_id: id });
    if (error) throw error; emit(); return toCamel(data);
  }

  async confirmQrOrder(id) {
    if (this.demo) return this.updateOrder(id, { status: 'confirmed' });
    const { data, error } = await this.sb.rpc('confirm_qr_order', { p_order_id: id });
    if (error) throw error; emit(); return toCamel(data);
  }

  async rejectQrOrder(id) {
    if (this.demo) return this.updateOrder(id, { status: 'cancelled', kitchenStatus: 'served' });
    const { data, error } = await this.sb.rpc('reject_qr_order', { p_order_id: id });
    if (error) throw error; emit(); return toCamel(data);
  }

  async openTable(id) {
    if (this.demo) {
      const table = this.db.tables.find((t) => t.id === id);
      if (table) {
        table.status = 'occupied';
        table.occupiedSince = table.occupiedSince || nowIso();
        saveDemo(this.db);
        emit('table', { table });
      }
      return { sessionId: null };
    }
    const { data, error } = await this.sb.rpc('open_table', { p_table_id: id });
    if (error) throw error; emit(); return toCamel(data);
  }

  async closeTable(id) {
    if (this.demo) {
      const table = this.db.tables.find((t) => t.id === id);
      if (table) {
        table.status = 'available';
        table.currentOrderId = null;
        table.occupiedSince = null;
        saveDemo(this.db);
        emit('table', { table });
      }
      return { tableId: id, status: 'available' };
    }
    const { data, error } = await this.sb.rpc('close_table', { p_table_id: id });
    if (error) throw error; emit(); return toCamel(data);
  }

  async applyOrderAdjustments(orderId, { tip = 0, discount = 0 } = {}) {
    if (this.demo) {
      const order = this.db.orders.find((o) => o.id === orderId);
      if (!order) throw new Error('Pedido no encontrado');
      const tipAmount = round2(Number(tip) || 0);
      const discountAmount = round2(Number(discount) || 0);
      if (tipAmount < 0 || discountAmount < 0) throw new Error('Propina y descuento no pueden ser negativos');
      if (discountAmount > order.subtotal + order.tax + order.serviceCharge + tipAmount + 0.009) throw new Error('Descuento excede el total');
      order.tip = tipAmount; order.discount = discountAmount;
      order.total = round2(order.subtotal + order.tax + order.serviceCharge + tipAmount - discountAmount);
      order.updatedAt = nowIso();
      saveDemo(this.db); emit('order', { order }); return order;
    }
    const { data, error } = await this.sb.rpc('apply_order_adjustments', {
      p_order_id: orderId, p_tip: Number(tip) || 0, p_discount: Number(discount) || 0,
    });
    if (error) throw error; emit(); return toCamel(data);
  }

  demoRecalcTable(tableId) {
    if (!tableId) return;
    const table = this.db.tables.find((t) => t.id === tableId);
    if (!table) return;
    const open = this.db.orders.filter((o) => o.tableId === tableId && !['completed', 'cancelled'].includes(o.status));
    if (open.length) {
      const latest = open.sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt))[0];
      table.status = 'occupied'; table.currentOrderId = latest.id; table.occupiedSince = table.occupiedSince || latest.createdAt;
    } else {
      table.status = 'available'; table.currentOrderId = null; table.occupiedSince = null;
    }
  }

  async getPayments(orderId) {
    if (this.demo) return this.db.payments.filter((p) => p.orderId === orderId);
    const { data, error } = await this.sb.from('payments').select('*').eq('order_id', orderId).order('created_at');
    if (error) throw error;
    return data.map(toCamel);
  }

  async getPendingMobilePayments() {
    if (this.demo) return [];
    if (!['owner', 'admin'].includes(this.getRole())) throw new Error('Solo el administrador puede revisar pagos');
    const restaurant = this.requireRestaurant();
    const { data: payments, error } = await this.sb.from('payments')
      .select('id, order_id, amount, transfer_reference, proof_path, created_at')
      .eq('restaurant_id', restaurant.id)
      .eq('provider', 'mobile_payment')
      .eq('status', 'pending')
      .order('created_at', { ascending: true });
    if (error) throw error;
    if (!payments.length) return [];

    const { data: orders, error: ordersError } = await this.sb.from('orders')
      .select('id, order_number, customer_name, restaurant_tables!orders_table_id_fkey(number, name)')
      .in('id', payments.map((payment) => payment.order_id));
    if (ordersError) throw ordersError;
    const orderById = new Map((orders || []).map((row) => [row.id, {
      ...toCamel(row),
      table: row.restaurant_tables ? toCamel(row.restaurant_tables) : null,
    }]));
    return payments.map((payment) => ({
      ...toCamel(payment),
      order: orderById.get(payment.order_id) || null,
    }));
  }

  async getMobileProofUrl(path) {
    if (this.demo) throw new Error('Los comprobantes privados requieren Supabase');
    if (!['owner', 'admin'].includes(this.getRole())) throw new Error('Solo el administrador puede ver comprobantes');
    const { data, error } = await this.sb.storage.from('payment-proofs').createSignedUrl(path, 300);
    if (error) throw error;
    return data.signedUrl;
  }

  async submitMobilePaymentProof(orderId, publicToken, restaurantId, file, transferReference = '') {
    if (this.demo || !this.sb) throw new Error('El envío de Pago Móvil requiere una conexión con Supabase');
    if (!file || !['image/jpeg', 'image/png', 'image/webp'].includes(file.type) || file.size < 1 || file.size > 5242880) {
      throw new Error('Adjunta una imagen JPG, PNG o WEBP de hasta 5 MB');
    }
    if (!restaurantId) throw new Error('No se pudo identificar el local para este comprobante');
    const extension = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' }[file.type];
    const fileId = globalThis.crypto?.randomUUID
      ? crypto.randomUUID()
      : 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (char) => {
        const random = Math.random() * 16 | 0;
        return (char === 'x' ? random : (random & 0x3 | 0x8)).toString(16);
      });
    const path = `${restaurantId}/${orderId}/${publicToken}/${fileId}.${extension}`;
    const { error: uploadError } = await this.sb.storage.from('payment-proofs').upload(path, file, {
      cacheControl: '3600',
      contentType: file.type,
      upsert: false,
    });
    if (uploadError) throw uploadError;

    const { data, error } = await this.sb.rpc('submit_mobile_payment_proof', {
      p_order_id: orderId,
      p_public_token: publicToken,
      p_proof_path: path,
      p_transfer_reference: transferReference.trim() || null,
    });
    if (error) {
      const { error: cleanupError } = await this.sb.storage.from('payment-proofs').remove([path]);
      if (cleanupError) console.error('No se pudo limpiar el comprobante rechazado por el servidor', cleanupError);
      throw error;
    }
    emit('payment', { orderId });
    return data;
  }

  async reviewMobilePayment(paymentId, approved) {
    if (this.demo) throw new Error('La verificación de pagos requiere una cuenta conectada a Supabase');
    if (!['owner', 'admin'].includes(this.getRole())) throw new Error('Solo el administrador puede revisar pagos');
    const { data, error } = await this.sb.rpc('review_mobile_payment', {
      p_payment_id: paymentId,
      p_approved: approved,
    });
    if (error) throw error;
    emit('payment', { paymentId, approved });
    return toCamel(data);
  }

  async addPayment(orderId, amount, method = 'cash', splitLabel = null) {
    if (this.demo) {
      const order = this.db.orders.find((o) => o.id === orderId);
      if (!order) throw new Error('Pedido no encontrado');
      const paidBefore = this.db.payments.filter((p) => p.orderId === orderId && p.status === 'completed').reduce((s, p) => s + p.amount, 0);
      const amountNum = round2(Number(amount));
      if (amountNum <= 0) throw new Error('Monto inválido');
      if (paidBefore >= order.total) throw new Error('El pedido ya está pagado');
      const payment = { id: uid(), restaurantId: order.restaurantId, orderId, amount: amountNum, method, status: 'completed', provider: 'manual', providerRef: null, splitLabel, createdAt: nowIso() };
      this.db.payments.push(payment);
      const paid = round2(paidBefore + amountNum);
      if (paid >= order.total) {
        order.paymentStatus = 'paid'; order.paymentMethod = order.paymentMethod || method; order.paidAt = nowIso();
        order.status = 'completed'; order.kitchenStatus = 'served';
        this.demoRecalcTable(order.tableId);
      } else {
        order.paymentStatus = 'partial';
      }
      order.updatedAt = nowIso();
      saveDemo(this.db); emit('payment', { orderId });
      return { paid, remaining: round2(Math.max(order.total - paid, 0)), status: order.paymentStatus, total: order.total };
    }
    const { data, error } = await this.sb.rpc('add_payment', {
      p_order_id: orderId, p_amount: amount, p_method: method, p_split_label: splitLabel,
    });
    if (error) throw error; emit(); return toCamel(data);
  }

  /* ==========================================================
     LLAMADOS Y RESEÑAS
     ========================================================== */
  async getWaiterCalls() {
    if (this.demo) {
      return this.db.waiterCalls.filter((c) => c.restaurantId === this.requireRestaurant().id)
        .sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt))
        .map((c) => ({ ...c, table: this.db.tables.find((t) => t.id === c.tableId) || null }));
    }
    const { data, error } = await this.sb.from('waiter_calls')
      .select('*, restaurant_tables!waiter_calls_table_id_fkey(number,name)')
      .eq('restaurant_id', this.requireRestaurant().id)
      .order('created_at', { ascending: false }).limit(100);
    if (error) throw error;
    return data.map((row) => {
      const call = toCamel(row);
      call.table = row.restaurant_tables ? toCamel(row.restaurant_tables) : null;
      delete call.restaurantTables;
      return call;
    });
  }

  async updateWaiterCall(id, status) {
    if (this.demo) {
      const call = this.db.waiterCalls.find((c) => c.id === id);
      call.status = status;
      if (status === 'resolved') { call.resolvedAt = nowIso(); call.resolvedBy = this.state.user?.id || null; }
      saveDemo(this.db); emit('call', { call }); return call;
    }
    const patch = { status };
    if (status === 'resolved') { patch.resolved_at = nowIso(); patch.resolved_by = this.state.user.id; }
    const { data, error } = await this.sb.from('waiter_calls').update(patch).eq('id', id).select().single();
    if (error) throw error; emit(); return toCamel(data);
  }

  async getReviews() {
    if (this.demo) {
      return this.db.reviews.filter((r) => r.restaurantId === this.requireRestaurant().id)
        .sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt))
        .map((r) => ({ ...r, table: this.db.tables.find((t) => t.id === r.tableId) || null }));
    }
    const { data, error } = await this.sb.from('reviews')
      .select('*, restaurant_tables!reviews_table_id_fkey(number,name)')
      .eq('restaurant_id', this.requireRestaurant().id)
      .order('created_at', { ascending: false }).limit(200);
    if (error) throw error;
    return data.map((row) => {
      const review = toCamel(row);
      review.table = row.restaurant_tables ? toCamel(row.restaurant_tables) : null;
      delete review.restaurantTables;
      return review;
    });
  }

  async deleteReview(id) {
    if (this.demo) { this.db.reviews = this.db.reviews.filter((r) => r.id !== id); saveDemo(this.db); emit(); return; }
    const { error } = await this.sb.from('reviews').delete().eq('id', id);
    if (error) throw error; emit();
  }

  /* ==========================================================
     INVENTARIO / COMPRAS
     ========================================================== */
  async getInventory() {
    if (this.demo) return this.db.inventory.filter((i) => i.restaurantId === this.requireRestaurant().id).sort((a, b) => a.name.localeCompare(b.name));
    const { data, error } = await this.sb.from('inventory_items').select('*')
      .eq('restaurant_id', this.requireRestaurant().id).order('name');
    if (error) throw error;
    return data.map(toCamel);
  }

  async createInventoryItem(payload) {
    const restaurant = this.requireRestaurant();
    if (this.demo) {
      const item = { id: uid(), restaurantId: restaurant.id, name: payload.name, stock: Number(payload.stock || 0), minStock: Number(payload.minStock || 0), unit: payload.unit || 'unidad', cost: Number(payload.cost || 0), status: 'normal', updatedAt: nowIso() };
      item.status = item.stock <= 0 ? 'out' : item.stock <= item.minStock ? 'low' : 'normal';
      this.db.inventory.push(item); saveDemo(this.db); emit(); return item;
    }
    const { data, error } = await this.sb.from('inventory_items').insert({
      restaurant_id: restaurant.id, name: payload.name, stock: Number(payload.stock || 0),
      min_stock: Number(payload.minStock || 0), unit: payload.unit || 'unidad', cost: Number(payload.cost || 0),
    }).select().single();
    if (error) throw error; emit(); return toCamel(data);
  }

  async updateInventoryItem(id, patch) {
    if (this.demo) {
      const item = this.db.inventory.find((i) => i.id === id);
      Object.assign(item, patch, { updatedAt: nowIso() });
      item.status = item.stock <= 0 ? 'out' : item.stock <= item.minStock ? 'low' : 'normal';
      saveDemo(this.db); emit(); return item;
    }
    const snake = { name: patch.name, stock: patch.stock, min_stock: patch.minStock, unit: patch.unit, cost: patch.cost };
    Object.keys(snake).forEach((k) => snake[k] === undefined && delete snake[k]);
    const { data, error } = await this.sb.from('inventory_items').update(snake).eq('id', id).select().single();
    if (error) throw error; emit(); return toCamel(data);
  }

  async adjustStock(id, delta, reason = 'Ajuste manual') {
    if (this.demo) {
      const item = this.db.inventory.find((i) => i.id === id);
      item.stock = round2(Number(item.stock) + Number(delta));
      item.status = item.stock <= 0 ? 'out' : item.stock <= item.minStock ? 'low' : 'normal';
      item.updatedAt = nowIso();
      this.db.movements.push({ id: uid(), restaurantId: item.restaurantId, itemId: id, delta: Number(delta), reason, createdAt: nowIso() });
      saveDemo(this.db); emit(); return item;
    }
    const item = (await this.getInventory()).find((i) => i.id === id);
    if (!item) throw new Error('Ingrediente no encontrado');
    const newStock = round2(Number(item.stock) + Number(delta));
    const { data, error } = await this.sb.from('inventory_items').update({ stock: newStock }).eq('id', id).select().single();
    if (error) throw error;
    await this.sb.from('inventory_movements').insert({
      restaurant_id: this.requireRestaurant().id, item_id: id, delta: Number(delta), reason, created_by: this.state.user.id,
    });
    emit(); return toCamel(data);
  }

  async deleteInventoryItem(id) {
    if (this.demo) { this.db.inventory = this.db.inventory.filter((i) => i.id !== id); saveDemo(this.db); emit(); return; }
    const { error } = await this.sb.from('inventory_items').delete().eq('id', id);
    if (error) throw error; emit();
  }

  async getPurchases() {
    if (this.demo) return this.db.purchases.filter((p) => p.restaurantId === this.requireRestaurant().id).sort((a, b) => new Date(b.date) - new Date(a.date));
    const { data, error } = await this.sb.from('purchases').select('*')
      .eq('restaurant_id', this.requireRestaurant().id).order('date', { ascending: false });
    if (error) throw error;
    return data.map(toCamel);
  }

  async createPurchase(payload) {
    const restaurant = this.requireRestaurant();
    if (this.demo) {
      const purchase = { id: uid(), restaurantId: restaurant.id, supplier: payload.supplier, total: Number(payload.total || 0), date: payload.date || new Date().toISOString().slice(0, 10), status: payload.status || 'pending', notes: payload.notes || null, createdAt: nowIso() };
      this.db.purchases.push(purchase); saveDemo(this.db); emit(); return purchase;
    }
    const { data, error } = await this.sb.from('purchases').insert({
      restaurant_id: restaurant.id, supplier: payload.supplier, total: Number(payload.total || 0),
      date: payload.date || new Date().toISOString().slice(0, 10), status: payload.status || 'pending',
      notes: payload.notes || null, created_by: this.state.user.id,
    }).select().single();
    if (error) throw error; emit(); return toCamel(data);
  }

  async updatePurchaseStatus(id, status) {
    if (this.demo) {
      const purchase = this.db.purchases.find((p) => p.id === id); purchase.status = status; saveDemo(this.db); emit(); return purchase;
    }
    const { data, error } = await this.sb.from('purchases').update({ status }).eq('id', id).select().single();
    if (error) throw error; emit(); return toCamel(data);
  }

  /* ==========================================================
     USUARIOS / AJUSTES
     ========================================================== */
  async getMemberships() {
    if (this.demo) {
      return this.db.memberships.filter((m) => m.restaurantId === this.requireRestaurant().id && m.active)
        .map((m) => ({ ...m, profile: this.db.profiles.find((p) => p.id === m.userId) || { fullName: 'Usuario', email: '' } }));
    }
    const { data, error } = await this.sb.from('memberships')
      .select('*, profiles(id,full_name,email,phone,avatar_url)')
      .eq('restaurant_id', this.requireRestaurant().id).eq('active', true).order('created_at');
    if (error) throw error;
    return data.map((row) => {
      const m = toCamel(row);
      m.profile = row.profiles ? toCamel(row.profiles) : { fullName: 'Usuario', email: '' };
      delete m.profiles;
      return m;
    });
  }

  async inviteUser({ email, password, fullName, role, restaurantId = null }) {
    const restaurant = restaurantId
      ? (this.state.restaurants.find((r) => r.id === restaurantId) || { id: restaurantId })
      : this.requireRestaurant();
    if (this.demo) {
      if (!this.isPlatformAdmin()) {
        const usage = await this.getPlanUsage();
        if (!usage.canAddUser) {
          throw new Error(`El plan ${usage.planName} permite hasta ${usage.maxUsers} usuarios. Mejora el plan para agregar más.`);
        }
      }
      const existing = this.db.users.find((u) => u.email.toLowerCase() === email.toLowerCase());
      if (existing) {
        const hasOther = this.db.memberships.some((m) => m.userId === existing.id && m.active && m.restaurantId !== restaurant.id);
        if (hasOther) throw new Error('Cada usuario solo puede tener acceso a un local. Usa un correo distinto para cada restaurante.');
        throw new Error('Ese correo ya existe');
      }
      const id = uid();
      const user = { id, email, password, fullName, role };
      this.db.users.push(user);
      this.db.profiles.push({ id, fullName, email, phone: null, avatarUrl: null });
      this.db.memberships.push({ id: uid(), restaurantId: restaurant.id, userId: id, role, active: true, createdAt: nowIso() });
      saveDemo(this.db); emit(); return { id, email, role };
    }

    const session = (await this.sb.auth.getSession()).data.session;
    let res;
    try {
      res = await fetch(`${CONFIG.supabaseUrl}/functions/v1/admin-create-user`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          apikey: CONFIG.supabaseAnonKey,
          Authorization: `Bearer ${session?.access_token || ''}`,
        },
        body: JSON.stringify({ email, password, fullName, role, restaurantId: restaurant.id }),
      });
    } catch {
      throw new Error('No se pudo conectar con el servidor. Revisa tu conexión e inténtalo de nuevo.');
    }
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || 'No se pudo crear el usuario');
    emit(); return data;
  }

  async getPlatformAdmins() {
    if (this.demo) return [];
    const { data, error } = await this.sb.rpc('platform_admin_list');
    if (error) throw error;
    return Array.isArray(data) ? toCamel(data) : [];
  }

  async addPlatformAdmin(email) {
    const { data, error } = await this.sb.rpc('platform_admin_add', { p_email: email });
    if (error) throw error;
    emit();
    return data;
  }

  async removePlatformAdmin(email) {
    const { data, error } = await this.sb.rpc('platform_admin_remove', { p_email: email });
    if (error) throw error;
    emit();
    return data;
  }

  // IDs de miembros del local que son superadministradores. No cuentan como
  // usuarios del equipo ni aparecen en la lista del personal.
  async getPlatformAdminMemberIds(restaurantId = null) {
    if (this.demo) return [];
    const id = restaurantId || this.requireRestaurant().id;
    const { data, error } = await this.sb.rpc('platform_admin_member_ids', { p_restaurant_id: id });
    if (error) return [];
    return Array.isArray(data) ? data : [];
  }

  async updateMembershipRole(id, role) {
    if (this.demo) {
      const m = this.db.memberships.find((x) => x.id === id); m.role = role; saveDemo(this.db); emit(); return m;
    }
    const { data, error } = await this.sb.from('memberships').update({ role }).eq('id', id).select().single();
    if (error) throw error; emit(); return toCamel(data);
  }

  async removeMembership(id) {
    if (this.demo) {
      const m = this.db.memberships.find((x) => x.id === id); if (m) m.active = false; saveDemo(this.db); emit(); return;
    }
    const { error } = await this.sb.from('memberships').update({ active: false }).eq('id', id);
    if (error) throw error; emit();
  }

  async updateRestaurant(patch) {
    const restaurant = this.requireRestaurant();
    if (this.demo) {
      Object.assign(this.db.restaurant, patch);
      const stored = this.db.restaurants?.find((r) => r.id === this.db.restaurant.id);
      if (stored && stored !== this.db.restaurant) Object.assign(stored, patch);
      const listed = this.state.restaurants.find((r) => r.id === this.db.restaurant.id);
      if (listed) Object.assign(listed, patch);
      this.state.restaurant = this.db.restaurant;
      saveDemo(this.db); emit(); return this.db.restaurant;
    }
    const snake = {};
    const map = { name: 'name', slug: 'slug', address: 'address', phone: 'phone', email: 'email', currency: 'currency', taxRate: 'tax_rate', serviceCharge: 'service_charge', logoUrl: 'logo_url', coverUrl: 'cover_url', settings: 'settings', active: 'active' };
    for (const [k, v] of Object.entries(patch)) if (map[k]) snake[map[k]] = v;
    const { data, error } = await this.sb.from('restaurants').update(snake).eq('id', restaurant.id).select().single();
    if (error) throw error;
    this.state.restaurant = { ...this.state.restaurant, ...toCamel(data) };
    const listed = this.state.restaurants.find((r) => r.id === restaurant.id);
    if (listed) Object.assign(listed, toCamel(data));
    emit(); return this.state.restaurant;
  }

  async createRestaurant(name, slug) {
    if (!this.canManageLocales()) throw new Error('Solo un propietario o administrador puede crear locales');
    if (!this.isPlatformAdmin()) {
      const usage = await this.getPlanUsage();
      if (!usage.canAddLocale) {
        throw new Error(`Tu plan ${usage.planName} permite ${usage.maxLocales} ${usage.maxLocales === 1 ? 'local' : 'locales'}. Mejora el plan para crear otro.`);
      }
    }
    if (this.demo) {
      const id = uid();
      const newRestaurant = {
        ...this.db.restaurant, id, name, slug: slug || name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, ''),
        createdAt: nowIso(),
      };
      if (!Array.isArray(this.db.restaurants) || !this.db.restaurants.length) {
        this.db.restaurants = [this.db.restaurant];
      }
      this.db.restaurants.push(newRestaurant);
      this.db.restaurant = newRestaurant;
      this.db.memberships.push({ id: uid(), restaurantId: id, userId: this.state.user.id, role: 'owner', active: true, createdAt: nowIso() });
      this.db.categories = this.db.categories.filter((c) => c.restaurantId !== id);
      this.db.tables = this.db.tables.filter((t) => t.restaurantId !== id);
      for (const cat of ['Entradas', 'Principales', 'Bebidas', 'Postres']) {
        this.db.categories.push({ id: uid(), restaurantId: id, name: cat, icon: '🍽️', sortOrder: this.db.categories.length + 1, active: true });
      }
      for (let i = 1; i <= 6; i++) this.db.tables.push({ id: uid(), restaurantId: id, number: i, name: `Mesa ${i}`, seats: 4, status: 'available', qrToken: uid(), currentOrderId: null, occupiedSince: null, positionX: 0, positionY: 0, active: true });
      saveDemo(this.db);
      this.state.restaurants.push({ ...newRestaurant, role: 'owner' });
      await this.switchRestaurant(id);
      return { id, slug: newRestaurant.slug, name };
    }
    const { data, error } = await this.sb.rpc('create_restaurant', { p_name: name, p_slug: slug || name });
    if (error) throw error;
    const created = toCamel(data);
    localStorage.setItem(RESTAURANT_KEY, created.id);
    await this.loadSupabaseContext({ id: this.state.user.id, email: this.state.user.email });
    emit('restaurant', { id: created.id }); return created;
  }

  async deleteRestaurant(id) {
    if (!this.isPlatformAdmin()) throw new Error('Solo el superadministrador puede eliminar locales');
    if (this.demo) throw new Error('No disponible en modo demostración');
    const { error } = await this.sb.rpc('delete_restaurant', { p_id: id });
    if (error) throw error;
    const wasCurrent = this.state.restaurant?.id === id;
    this.state.restaurants = (this.state.restaurants || []).filter((r) => r.id !== id);
    if (wasCurrent) {
      const next = this.state.restaurants[0];
      if (next) await this.switchRestaurant(next.id);
    }
    emit('restaurant', { id });
  }

  async getPlans() {
    if (this.demo) return this.db.plans;
    const { data, error } = await this.sb.from('plans').select('*').eq('active', true).order('price_monthly');
    if (error) throw error;
    return data.map(toCamel);
  }

  async getPlanUsage() {
    const restaurant = this.requireRestaurant();
    if (this.demo) {
      const planId = this.db.subscription?.planId || restaurant.plan || 'pro';
      const plan = this.db.plans.find((p) => p.id === planId) || {};
      const users = this.db.memberships.filter((m) => m.restaurantId === restaurant.id && m.active !== false).length;
      const locales = (this.state.restaurants || []).length || 1;
      const admin = this.isPlatformAdmin();
      const maxUsers = plan.maxUsers ?? null;
      const maxLocales = plan.maxLocales ?? null;
      return {
        planId, planName: plan.name || planId, maxUsers, maxLocales, users, locales,
        canAddUser: admin || maxUsers == null || users < maxUsers,
        canAddLocale: admin || maxLocales == null || locales < maxLocales,
      };
    }
    const { data, error } = await this.sb.rpc('plan_usage', { p_restaurant_id: restaurant.id });
    if (error) throw error;
    return toCamel(data);
  }

  async getCapabilities() {
    const restaurant = this.requireRestaurant();
    if (this.demo) {
      const planId = this.db.subscription?.planId || restaurant.plan || 'pro';
      const plan = this.db.plans.find((p) => p.id === planId) || {};
      return { planId, planName: plan.name || planId, features: plan.featureKeys || [] };
    }
    if (this._caps && this._capsRestaurantId === restaurant.id) return this._caps;
    const { data, error } = await this.sb.rpc('plan_capabilities', { p_restaurant_id: restaurant.id });
    if (error) return { planId: null, planName: '', features: [] };
    const caps = toCamel(data);
    this._caps = caps;
    this._capsRestaurantId = restaurant.id;
    return caps;
  }

  async updatePlan(planId) {
    if (!this.demo && !this.isPlatformAdmin()) throw new Error('Solo el administrador de la plataforma puede cambiar el plan');
    if (this.demo && !this.canManageLocales()) throw new Error('Solo un propietario o administrador puede cambiar el plan');
    const restaurant = this.requireRestaurant();
    if (this.demo) {
      const target = this.db.plans.find((p) => p.id === planId);
      const activeUsers = this.db.memberships.filter((m) => m.restaurantId === restaurant.id && m.active !== false).length;
      if (target?.maxUsers != null && activeUsers > target.maxUsers) {
        throw new Error(`El plan ${target.name} permite hasta ${target.maxUsers} usuarios y este local tiene ${activeUsers}. Quita usuarios antes de cambiar de plan.`);
      }
      const locales = (this.state.restaurants || []).length;
      if (!this.isPlatformAdmin() && target?.maxLocales != null && locales > target.maxLocales) {
        throw new Error(`El plan ${target.name} permite hasta ${target.maxLocales} locales y esta cuenta administra ${locales}. Elimina locales antes de cambiar de plan.`);
      }
      this.db.subscription.planId = planId;
      this.db.restaurant.plan = planId;
      this.state.subscription = { ...this.db.subscription };
      this.state.restaurant = { ...this.state.restaurant, plan: planId };
      this._caps = null; this._capsRestaurantId = null;
      saveDemo(this.db); emit(); return this.state.subscription;
    }
    const { data, error } = await this.sb.from('subscriptions')
      .update({ plan_id: planId }).eq('restaurant_id', restaurant.id).select().single();
    if (error) throw error;
    await this.sb.from('restaurants').update({ plan: planId }).eq('id', restaurant.id);
    this.state.subscription = toCamel(data);
    this.state.restaurant = { ...this.state.restaurant, plan: planId };
    this._caps = null; this._capsRestaurantId = null;
    emit(); return this.state.subscription;
  }

  /* ==========================================================
     CARTA PÚBLICA / CLIENTE
     ========================================================== */
  async resolveTable(slug, token, publicToken = null) {
    if (this.demo) {
      const restaurant = demoRestaurantBySlug(this.db, slug);
      if (!restaurant) throw new Error('Restaurante no encontrado');
      const table = this.db.tables.find((t) => t.qrToken === token && t.restaurantId === restaurant.id && t.active);
      if (!table) throw new Error('Código QR inválido');
      const now = Date.now();
      const activeOrder = publicToken ? this.db.orders
        .filter((order) => {
          if (order.tableId !== table.id || order.publicToken !== publicToken) return false;
          if (!['completed', 'cancelled'].includes(order.status)) return true;
          const paidAt = Date.parse(order.paidAt || '');
          return order.paymentStatus === 'paid' && Number.isFinite(paidAt) && now >= paidAt && now - paidAt < 15000;
        })
        .sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt))[0] : null;
      return {
        restaurant: { id: restaurant.id, name: restaurant.name, slug: restaurant.slug, currency: restaurant.currency, logoUrl: restaurant.logoUrl, taxRate: restaurant.taxRate, serviceCharge: restaurant.serviceCharge },
        table,
        activeOrder: activeOrder ? { id: activeOrder.id, publicToken: activeOrder.publicToken } : null,
      };
    }
    const { data, error } = await this.sb.rpc('resolve_table', { p_slug: slug, p_token: token, p_public_token: publicToken });
    if (error) throw error;
    return toCamel(data);
  }

  async getPublicMenu(slug) {
    if (this.demo) {
      const restaurant = demoRestaurantBySlug(this.db, slug);
      if (!restaurant) throw new Error('Restaurante no encontrado');
      const products = this.db.products.filter((p) => p.restaurantId === restaurant.id && p.isAvailable);
      return {
        restaurant: { id: restaurant.id, name: restaurant.name, slug: restaurant.slug, currency: restaurant.currency, logoUrl: restaurant.logoUrl, taxRate: restaurant.taxRate, serviceCharge: restaurant.serviceCharge, address: restaurant.address, phone: restaurant.phone, mobilePayment: restaurant.settings?.mobilePayment || null },
        categories: this.db.categories.filter((c) => c.restaurantId === restaurant.id && c.active).sort((a, b) => a.sortOrder - b.sortOrder),
        products: products.sort((a, b) => a.sortOrder - b.sortOrder),
        featured: products.filter((p) => p.isFeatured),
      };
    }
    const [menuResult, paymentResult] = await Promise.all([
      this.sb.rpc('get_public_menu', { p_slug: slug }),
      this.sb.rpc('get_mobile_payment_config', { p_slug: slug }),
    ]);
    if (menuResult.error) throw menuResult.error;
    if (paymentResult.error) throw paymentResult.error;
    const menu = toCamel(menuResult.data);
    menu.restaurant.mobilePayment = toCamel(paymentResult.data);
    return menu;
  }

  async placeQrOrder({ slug, token, customerName, items, notes }) {
    if (this.demo) {
      const restaurant = demoRestaurantBySlug(this.db, slug);
      if (!restaurant) throw new Error('Restaurante no encontrado');
      const table = this.db.tables.find((t) => t.qrToken === token && t.restaurantId === restaurant.id && t.active);
      if (!table) throw new Error('Mesa no válida');
      const result = this.demoCreateOrder({ tableId: table.id, items, customerName, notes, source: 'qr', restaurantId: restaurant.id });
      return { orderId: result.orderId, publicToken: result.publicToken, orderNumber: result.orderNumber, total: result.total, status: 'pending' };
    }
    const { data, error } = await this.sb.rpc('place_qr_order', {
      p_slug: slug,
      p_table_token: token,
      p_customer_name: customerName,
      p_items: items.map((i) => ({ product_id: i.productId, quantity: i.quantity, notes: i.notes || null })),
      p_notes: notes,
    });
    if (error) throw error;
    const r = toCamel(data);
    return { orderId: r.orderId, publicToken: r.publicToken, orderNumber: r.orderNumber, total: r.total, status: r.status };
  }

  async getOrderTracking(orderId, publicToken) {
    if (this.demo) {
      const order = this.db.orders.find((o) => o.id === orderId && o.publicToken === publicToken);
      if (!order) throw new Error('Pedido no encontrado');
      const paid = this.db.payments.filter((p) => p.orderId === orderId && p.status === 'completed').reduce((s, p) => s + p.amount, 0);
      const mobilePayment = this.db.payments
        .filter((p) => p.orderId === orderId && p.provider === 'mobile_payment')
        .sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt))[0];
      const review = this.db.reviews.find((r) => r.orderId === orderId);
      const restaurant = demoRestaurantById(this.db, order.restaurantId) || this.db.restaurant;
      return {
        order: { ...order, reviewedAt: review?.createdAt || null },
        items: order.items || [],
        paid,
        mobilePaymentStatus: mobilePayment?.status || null,
        restaurant: { name: restaurant.name, currency: restaurant.currency },
        table: this.db.tables.find((t) => t.id === order.tableId) || { number: '—', name: 'Sin mesa' },
      };
    }
    const [trackingResult, paymentStatusResult] = await Promise.all([
      this.sb.rpc('get_order_tracking', { p_order_id: orderId, p_public_token: publicToken }),
      this.sb.rpc('get_mobile_payment_status', { p_order_id: orderId, p_public_token: publicToken }),
    ]);
    if (trackingResult.error) throw trackingResult.error;
    const tracking = toCamel(trackingResult.data);
    if (paymentStatusResult.error) {
      console.warn('No se pudo consultar el estado de Pago Móvil', paymentStatusResult.error);
      const orderTotal = Number(tracking.order?.total || 0);
      const paid = Number(tracking.paid || 0);
      if (tracking.order?.paymentStatus !== 'paid' && !(orderTotal > 0 && paid >= orderTotal)) {
        throw paymentStatusResult.error;
      }
      return { ...tracking, mobilePaymentStatus: null };
    }
    return { ...tracking, mobilePaymentStatus: paymentStatusResult.data };
  }

  async callWaiter(slug, token, reason = 'Asistencia') {
    if (this.demo) {
      const restaurant = demoRestaurantBySlug(this.db, slug);
      if (!restaurant) throw new Error('Restaurante no encontrado');
      const table = this.db.tables.find((t) => t.qrToken === token && t.restaurantId === restaurant.id);
      if (!table) throw new Error('Mesa no válida');
      const latestOrder = this.db.orders
        .filter((order) => order.tableId === table.id)
        .sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt))[0];
      const paid = latestOrder
        ? this.db.payments
          .filter((payment) => payment.orderId === latestOrder.id && payment.status === 'completed')
          .reduce((sum, payment) => sum + Number(payment.amount || 0), 0)
        : 0;
      if (latestOrder && (latestOrder.paymentStatus === 'paid'
        || Number(latestOrder.total || 0) > 0 && paid >= Number(latestOrder.total))) {
        throw new Error('El pago ya fue confirmado. No se pueden enviar llamados ni pedir la cuenta.');
      }
      const existing = this.db.waiterCalls.find((c) => c.tableId === table.id && c.status === 'pending' && Date.now() - new Date(c.createdAt).getTime() < 90000);
      if (existing) {
        if (reason === 'Cuenta' && existing.reason !== 'Cuenta') {
          existing.reason = 'Cuenta';
          saveDemo(this.db);
          emit('call', { call: existing });
        }
        return existing.id;
      }
      const call = { id: uid(), restaurantId: table.restaurantId, tableId: table.id, orderId: null, reason, status: 'pending', createdAt: nowIso(), resolvedAt: null, resolvedBy: null };
      this.db.waiterCalls.push(call); saveDemo(this.db); emit('call', { call }); return call.id;
    }
    const { data, error } = await this.sb.rpc('call_waiter', { p_slug: slug, p_table_token: token, p_reason: reason });
    if (error) throw error; emit(); return data;
  }

  async requestBill(slug, token) {
    if (this.demo) return this.callWaiter(slug, token, 'Cuenta');
    const { data, error } = await this.sb.rpc('request_bill', { p_slug: slug, p_table_token: token });
    if (error) throw error; emit(); return data;
  }

  async submitReview({ slug, orderId, publicToken, rating, comment, customerName }) {
    if (this.demo) {
      const order = this.db.orders.find((o) => o.id === orderId);
      const existing = this.db.reviews.find((r) => r.orderId === orderId);
      if (existing) {
        Object.assign(existing, { rating, comment, customerName });
      } else {
        this.db.reviews.push({ id: uid(), restaurantId: order?.restaurantId || this.db.restaurant.id, orderId, tableId: order?.tableId || null, rating, comment, customerName, createdAt: nowIso() });
      }
      saveDemo(this.db); emit('review'); return true;
    }
    const { error } = await this.sb.rpc('submit_review', {
      p_slug: slug, p_order_id: orderId, p_public_token: publicToken,
      p_rating: rating, p_comment: comment, p_customer_name: customerName,
    });
    if (error) throw error; emit(); return true;
  }

  async getRecommendations(slug) {
    if (this.demo) {
      const restaurant = demoRestaurantBySlug(this.db, slug);
      if (!restaurant) return [];
      const counts = {};
      for (const order of this.db.orders.filter((o) => o.restaurantId === restaurant.id)) {
        for (const item of order.items || []) counts[item.productId] = (counts[item.productId] || 0) + item.quantity;
      }
      const products = this.db.products.filter((p) => p.restaurantId === restaurant.id && p.isAvailable)
        .sort((a, b) => (counts[b.id] || 0) - (counts[a.id] || 0));
      return products.slice(0, 4);
    }
    const menu = await this.getPublicMenu(slug);
    return menu.featured?.length ? menu.featured.slice(0, 4) : menu.products.slice(0, 4);
  }
}

export const store = new StoreService();

