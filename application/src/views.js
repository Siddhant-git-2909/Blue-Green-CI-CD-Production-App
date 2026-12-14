const os = require('os');

function escapeHtml(value) {
  return String(value)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

function getMajorVersion(appVersion) {
  const match = String(appVersion || '').match(/^(\d+)/);
  return match ? Number.parseInt(match[1], 10) : 1;
}

/**
 * Legacy v1 Blue environment serves the basic storefront;
 * Green (and v2+ releases) serve the upgraded modern storefront.
 */
function isModernExperience(config) {
  const slot = String(config.environmentSlot || '').toLowerCase();
  if (slot === 'green') {
    return true;
  }
  return getMajorVersion(config.appVersion) >= 2 && config.enableNewUi !== false;
}

function getSlotLabel(environmentSlot) {
  const normalized = String(environmentSlot || '').trim().toUpperCase();
  return `${normalized || 'LOCAL'} ENVIRONMENT`;
}

function getCatalog(modern) {
  const baseCatalog = [
    {
      id: 'ck-101',
      name: 'AeroBook Pro 14" Laptop',
      category: 'Laptops',
      price: 74999,
      mrp: 89999,
      rating: 4.8,
      reviews: 312,
      badge: 'Bestseller',
      stock: 14,
      icon: '💻',
      description: '16GB RAM, 512GB NVMe SSD, 14-hour battery life for developers.'
    },
    {
      id: 'ck-102',
      name: 'Pulse ANC Wireless Headphones',
      category: 'Audio',
      price: 4999,
      mrp: 6999,
      rating: 4.7,
      reviews: 540,
      badge: 'Top Rated',
      stock: 28,
      icon: '🎧',
      description: '40dB hybrid active noise cancellation with 45h playback.'
    },
    {
      id: 'ck-103',
      name: 'KeyCraft Mechanical Keyboard',
      category: 'Accessories',
      price: 3299,
      mrp: 4499,
      rating: 4.6,
      reviews: 198,
      badge: 'Hot Deal',
      stock: 19,
      icon: '⌨️',
      description: 'Hot-swappable tactile switches with compact 75% layout.'
    },
    {
      id: 'ck-104',
      name: 'ErgoGlide Wireless Mouse',
      category: 'Accessories',
      price: 1499,
      mrp: 2199,
      rating: 4.5,
      reviews: 274,
      badge: 'Value Pick',
      stock: 42,
      icon: '🖱️',
      description: 'Dual-mode Bluetooth + 2.4GHz silent clicks, USB-C rechargeable.'
    }
  ];

  if (!modern) {
    return baseCatalog.map(({ id, name, category, price, icon }) => ({
      id,
      name,
      category,
      price,
      icon
    }));
  }

  return [
    ...baseCatalog,
    {
      id: 'ck-105',
      name: 'ChronoFit AMOLED Smartwatch',
      category: 'Wearables',
      price: 3999,
      mrp: 5999,
      rating: 4.9,
      reviews: 418,
      badge: 'New v2',
      stock: 21,
      icon: '⌚',
      description: 'Always-on AMOLED display, SpO2 tracking, and 10-day battery.'
    },
    {
      id: 'ck-106',
      name: 'DockMaster 8-in-1 USB-C Hub',
      category: 'Accessories',
      price: 2199,
      mrp: 2999,
      rating: 4.7,
      reviews: 165,
      badge: '30% Off',
      stock: 33,
      icon: '🔌',
      description: '4K HDMI, Gigabit Ethernet, 100W PD charging & SD card reader.'
    }
  ];
}

function renderLegacyBluePage(config) {
  const safeVersion = escapeHtml(config.appVersion);
  const safeSha = escapeHtml(config.gitSha);
  const safeHost = escapeHtml(os.hostname());
  const safeSlotLabel = escapeHtml(getSlotLabel(config.environmentSlot));
  const products = getCatalog(false);

  const productCards = products
    .map(
      (p) => `
      <div class="product">
        <div class="thumb">${p.icon}</div>
        <h3>${escapeHtml(p.name)}</h3>
        <div class="cat">${escapeHtml(p.category)}</div>
        <div class="price">Rs. ${p.price.toLocaleString('en-IN')}</div>
        <button onclick="addToCart('${escapeHtml(p.name)}', ${p.price})">Add to Cart</button>
      </div>`
    )
    .join('\n');

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>CloudKart v${safeVersion} - ${safeSlotLabel}</title>
  <style>
    * { box-sizing: border-box; }
    body {
      margin: 0;
      font-family: Arial, Helvetica, sans-serif;
      background: #f1f5f9;
      color: #1e293b;
    }
    header {
      background: #1d4ed8;
      color: #ffffff;
      padding: 14px 24px;
      display: flex;
      justify-content: space-between;
      align-items: center;
      flex-wrap: wrap;
      gap: 10px;
      border-bottom: 3px solid #1e3a8a;
    }
    .logo { font-size: 1.25rem; font-weight: bold; }
    .env-tag {
      background: #ffffff;
      color: #1e3a8a;
      padding: 4px 10px;
      border-radius: 4px;
      font-size: 0.8rem;
      font-weight: bold;
    }
    .container { max-width: 900px; margin: 24px auto; padding: 0 16px; }
    .banner {
      background: #dbeafe;
      border: 1px solid #93c5fd;
      padding: 14px 18px;
      margin-bottom: 20px;
      display: flex;
      justify-content: space-between;
      align-items: center;
      flex-wrap: wrap;
      gap: 10px;
    }
    .grid {
      display: grid;
      grid-template-columns: repeat(2, 1fr);
      gap: 16px;
    }
    @media (max-width: 640px) { .grid { grid-template-columns: 1fr; } }
    .product {
      background: #ffffff;
      border: 1px solid #cbd5e1;
      padding: 18px;
      text-align: center;
    }
    .thumb { font-size: 2.2rem; margin-bottom: 8px; }
    .product h3 { margin: 6px 0; font-size: 1.05rem; color: #0f172a; }
    .cat { font-size: 0.85rem; color: #64748b; margin-bottom: 8px; }
    .price { font-size: 1.15rem; font-weight: bold; color: #1d4ed8; margin-bottom: 12px; }
    button {
      background: #1d4ed8;
      color: #ffffff;
      border: none;
      padding: 8px 16px;
      cursor: pointer;
      font-size: 0.9rem;
    }
    button:hover { background: #1e40af; }
    footer {
      margin-top: 32px;
      padding: 16px;
      text-align: center;
      font-size: 0.82rem;
      color: #475569;
      border-top: 1px solid #cbd5e1;
      background: #e2e8f0;
    }
    footer a { color: #1d4ed8; margin: 0 8px; }
  </style>
</head>
<body>
  <header>
    <div class="logo">CloudKart Store (Classic v${safeVersion})</div>
    <div>
      <span class="env-tag">${safeSlotLabel}</span>
      <span class="env-tag" id="cart-badge">Cart: 0</span>
    </div>
  </header>

  <div class="container">
    <div class="banner">
      <div><strong>Welcome to CloudKart v${safeVersion}</strong> &mdash; Basic Catalog (4 items, standard checkout)</div>
      <div style="font-size:0.85rem;">Total: <strong>Rs. <span id="cart-total">0</span></strong></div>
    </div>

    <div class="grid">
      ${productCards}
    </div>
  </div>

  <footer>
    <span>Release: <strong>v${safeVersion}</strong> | SHA: <code>${safeSha}</code> | Host: <code>${safeHost}</code></span>
    <br /><br />
    <a href="/health">/health</a>
    <a href="/version">/version</a>
    <a href="/api/products">/api/products</a>
  </footer>

  <script>
    let count = 0;
    let total = 0;
    function addToCart(name, price) {
      count += 1;
      total += price;
      document.getElementById('cart-badge').textContent = 'Cart: ' + count;
      document.getElementById('cart-total').textContent = total.toLocaleString('en-IN');
    }
  </script>
</body>
</html>`;
}

function renderModernGreenPage(config) {
  const slot = String(config.environmentSlot || '').toLowerCase();
  const isGreen = slot === 'green';
  const accent = isGreen ? '#10b981' : '#3b82f6';
  const accentDark = isGreen ? '#059669' : '#2563eb';
  const accentSoft = isGreen ? 'rgba(16, 185, 129, 0.14)' : 'rgba(59, 130, 246, 0.14)';
  const accentGlow = isGreen ? 'rgba(16, 185, 129, 0.25)' : 'rgba(59, 130, 246, 0.25)';

  const safeVersion = escapeHtml(config.appVersion);
  const safeSha = escapeHtml(config.gitSha);
  const safeHost = escapeHtml(os.hostname());
  const safeSlotLabel = escapeHtml(getSlotLabel(config.environmentSlot));
  const catalogJson = JSON.stringify(getCatalog(true)).replaceAll('<', '\\u003c');

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>CloudKart Pro v${safeVersion} - ${safeSlotLabel}</title>
  <style>
    :root {
      --bg: #070d16;
      --surface: #0f172a;
      --surface-2: #1e293b;
      --border: rgba(148, 163, 184, 0.18);
      --text: #f8fafc;
      --muted: #94a3b8;
      --accent: ${accent};
      --accent-dark: ${accentDark};
      --accent-soft: ${accentSoft};
      --accent-glow: ${accentGlow};
    }
    * { box-sizing: border-box; }
    body {
      margin: 0;
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Inter, sans-serif;
      color: var(--text);
      background:
        radial-gradient(950px circle at 10% 0%, var(--accent-glow), transparent 45%),
        radial-gradient(700px circle at 95% 15%, rgba(56, 189, 248, 0.14), transparent 45%),
        var(--bg);
      min-height: 100vh;
    }
    .promo-bar {
      background: linear-gradient(90deg, var(--accent-dark), #0284c7);
      color: #ffffff;
      text-align: center;
      padding: 8px 16px;
      font-size: 0.84rem;
      font-weight: 600;
    }
    header {
      position: sticky;
      top: 0;
      z-index: 20;
      background: rgba(7, 13, 22, 0.88);
      backdrop-filter: blur(12px);
      border-bottom: 1px solid var(--border);
    }
    .nav-inner {
      max-width: 1160px;
      margin: 0 auto;
      padding: 14px 20px;
      display: flex;
      justify-content: space-between;
      align-items: center;
      gap: 14px;
      flex-wrap: wrap;
    }
    .brand {
      display: flex;
      align-items: center;
      gap: 10px;
      font-size: 1.25rem;
      font-weight: 800;
      letter-spacing: -0.02em;
    }
    .brand span.dot {
      width: 10px; height: 10px; border-radius: 999px;
      background: var(--accent);
      box-shadow: 0 0 12px var(--accent);
    }
    .nav-right { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; }
    .env-pill {
      padding: 5px 12px;
      border-radius: 999px;
      font-size: 0.78rem;
      font-weight: 700;
      background: var(--accent-soft);
      color: var(--accent);
      border: 1px solid var(--accent);
    }
    .ver-pill {
      padding: 5px 11px;
      border-radius: 999px;
      font-size: 0.78rem;
      color: #cbd5e1;
      background: var(--surface-2);
      border: 1px solid var(--border);
    }
    .cart-btn {
      cursor: pointer;
      border: 1px solid var(--accent);
      background: var(--accent);
      color: #03150e;
      font-weight: 700;
      padding: 8px 16px;
      border-radius: 10px;
      font-size: 0.88rem;
    }
    .container { max-width: 1160px; margin: 0 auto; padding: 26px 20px 52px; }
    .hero {
      background: linear-gradient(135deg, rgba(15, 23, 42, 0.95), rgba(30, 41, 59, 0.75));
      border: 1px solid var(--border);
      border-radius: 20px;
      padding: 32px;
      display: flex;
      justify-content: space-between;
      align-items: center;
      gap: 24px;
      flex-wrap: wrap;
    }
    .hero h1 { margin: 0 0 8px; font-size: 2rem; }
    .hero p { margin: 0; color: var(--muted); max-width: 600px; line-height: 1.55; }
    .hero-stats { display: flex; gap: 14px; flex-wrap: wrap; }
    .stat-box {
      background: rgba(2, 6, 23, 0.55);
      border: 1px solid var(--border);
      border-radius: 12px;
      padding: 12px 16px;
      min-width: 120px;
    }
    .stat-box strong { display: block; font-size: 1.2rem; color: var(--accent); }
    .stat-box span { font-size: 0.76rem; color: var(--muted); }
    .controls {
      margin: 24px 0 18px;
      display: flex;
      justify-content: space-between;
      align-items: center;
      gap: 12px;
      flex-wrap: wrap;
    }
    .filters { display: flex; gap: 8px; flex-wrap: wrap; }
    .chip {
      cursor: pointer;
      padding: 7px 14px;
      border-radius: 999px;
      border: 1px solid var(--border);
      background: var(--surface);
      color: #cbd5e1;
      font-size: 0.84rem;
      font-weight: 600;
    }
    .chip.active {
      background: var(--accent-soft);
      color: var(--accent);
      border-color: var(--accent);
    }
    .search-sort { display: flex; gap: 10px; flex-wrap: wrap; }
    input, select {
      background: var(--surface);
      border: 1px solid var(--border);
      color: var(--text);
      padding: 8px 13px;
      border-radius: 10px;
      font-size: 0.88rem;
      outline: none;
    }
    input:focus, select:focus { border-color: var(--accent); }
    .grid {
      display: grid;
      grid-template-columns: repeat(3, 1fr);
      gap: 18px;
    }
    @media (max-width: 900px) { .grid { grid-template-columns: repeat(2, 1fr); } }
    @media (max-width: 600px) { .grid { grid-template-columns: 1fr; } }
    .card {
      background: var(--surface);
      border: 1px solid var(--border);
      border-radius: 16px;
      padding: 20px;
      display: flex;
      flex-direction: column;
      justify-content: space-between;
      transition: transform 0.18s ease, border-color 0.18s ease;
    }
    .card:hover { transform: translateY(-3px); border-color: var(--accent); }
    .card-top { display: flex; justify-content: space-between; align-items: center; margin-bottom: 12px; }
    .badge {
      font-size: 0.72rem;
      font-weight: 700;
      padding: 3px 9px;
      border-radius: 999px;
      background: var(--accent-soft);
      color: var(--accent);
    }
    .rating { font-size: 0.82rem; color: #fbbf24; font-weight: 600; }
    .icon-wrap {
      height: 110px;
      border-radius: 12px;
      background: linear-gradient(135deg, rgba(30, 41, 59, 0.9), rgba(15, 23, 42, 0.95));
      display: flex;
      align-items: center;
      justify-content: center;
      font-size: 3.1rem;
      margin-bottom: 14px;
    }
    .card h3 { margin: 0 0 6px; font-size: 1.06rem; }
    .desc { margin: 0 0 14px; font-size: 0.84rem; color: var(--muted); line-height: 1.45; }
    .price-row { display: flex; align-items: baseline; gap: 8px; margin-bottom: 14px; }
    .price { font-size: 1.25rem; font-weight: 800; color: var(--text); }
    .mrp { font-size: 0.86rem; color: var(--muted); text-decoration: line-through; }
    .off { font-size: 0.8rem; font-weight: 700; color: var(--accent); }
    .add-btn {
      width: 100%;
      cursor: pointer;
      padding: 10px;
      border-radius: 10px;
      border: none;
      background: var(--accent);
      color: #03150e;
      font-weight: 700;
      font-size: 0.9rem;
    }
    .add-btn:hover { opacity: 0.92; }
    .drawer-backdrop {
      display: none;
      position: fixed;
      inset: 0;
      background: rgba(2, 6, 23, 0.72);
      z-index: 40;
      justify-content: flex-end;
    }
    .drawer-backdrop.open { display: flex; }
    .drawer {
      width: 100%;
      max-width: 390px;
      background: var(--surface);
      border-left: 1px solid var(--border);
      padding: 22px;
      display: flex;
      flex-direction: column;
      justify-content: space-between;
      height: 100%;
    }
    .cart-items { flex: 1; overflow-y: auto; margin: 14px 0; }
    .cart-row {
      display: flex;
      justify-content: space-between;
      align-items: center;
      gap: 10px;
      padding: 10px 0;
      border-bottom: 1px solid var(--border);
      font-size: 0.88rem;
    }
    .qty-btn {
      cursor: pointer;
      background: var(--surface-2);
      color: var(--text);
      border: 1px solid var(--border);
      border-radius: 6px;
      padding: 2px 8px;
      font-weight: 700;
    }
    .toast {
      position: fixed;
      bottom: 20px;
      right: 20px;
      background: var(--accent);
      color: #03150e;
      padding: 12px 18px;
      border-radius: 12px;
      font-weight: 700;
      font-size: 0.88rem;
      display: none;
      z-index: 50;
      box-shadow: 0 12px 30px rgba(0, 0, 0, 0.4);
    }
    footer {
      max-width: 1160px;
      margin: 24px auto 0;
      padding: 18px 20px;
      border-top: 1px solid var(--border);
      display: flex;
      justify-content: space-between;
      flex-wrap: wrap;
      gap: 10px;
      font-size: 0.8rem;
      color: var(--muted);
    }
    footer a { color: var(--accent); text-decoration: none; margin-left: 12px; }
  </style>
</head>
<body>
  <div class="promo-bar">Next-Gen Storefront v${safeVersion} Live &mdash; Flash Deals Up to 33% Off + Express Checkout</div>

  <header>
    <div class="nav-inner">
      <div class="brand"><span class="dot"></span> CloudKart Pro</div>
      <div class="nav-right">
        <span class="env-pill">${safeSlotLabel}</span>
        <span class="ver-pill">v${safeVersion} &bull; ${safeSha}</span>
        <button class="cart-btn" onclick="toggleCart(true)">Cart (<span id="cart-count">0</span>)</button>
      </div>
    </div>
  </header>

  <main class="container">
    <section class="hero">
      <div>
        <h1>Upgrade Your Tech Setup</h1>
        <p>
          Explore our upgraded CloudKart Pro v${safeVersion} storefront featuring live search, smart category filters, discount pricing, and instant slide-out checkout &mdash; deployed with zero downtime via Blue-Green CI/CD.
        </p>
      </div>
      <div class="hero-stats">
        <div class="stat-box"><strong>6</strong><span>Pro Products</span></div>
        <div class="stat-box"><strong>4.8 ★</strong><span>Avg Rating</span></div>
        <div class="stat-box"><strong>99.9%</strong><span>Health OK</span></div>
      </div>
    </section>

    <section class="controls">
      <div class="filters" id="category-filters"></div>
      <div class="search-sort">
        <input type="text" id="search-input" placeholder="Search gadgets..." oninput="renderProducts()" />
        <select id="sort-select" onchange="renderProducts()">
          <option value="featured">Sort: Featured</option>
          <option value="price-asc">Price: Low to High</option>
          <option value="price-desc">Price: High to Low</option>
          <option value="rating">Top Rated</option>
        </select>
      </div>
    </section>

    <section class="grid" id="product-grid"></section>
  </main>

  <footer>
    <div>Release <strong>v${safeVersion}</strong> &bull; Build <code>${safeSha}</code> &bull; Host <code>${safeHost}</code></div>
    <div>
      <a href="/health">/health</a>
      <a href="/version">/version</a>
      <a href="/api/products">/api/products</a>
      <a href="/metrics">/metrics</a>
    </div>
  </footer>

  <div class="drawer-backdrop" id="cart-backdrop" onclick="if(event.target===this)toggleCart(false)">
    <div class="drawer">
      <div>
        <div style="display:flex;justify-content:space-between;align-items:center;">
          <h2 style="margin:0;font-size:1.2rem;">Your Cart</h2>
          <button class="qty-btn" onclick="toggleCart(false)">Close</button>
        </div>
        <div class="cart-items" id="cart-items"></div>
      </div>
      <div>
        <div style="display:flex;justify-content:space-between;margin-bottom:12px;font-weight:700;font-size:1.05rem;">
          <span>Total Payable</span>
          <span id="cart-total">Rs. 0</span>
        </div>
        <button class="add-btn" onclick="placeOrder()">Place Express Order</button>
      </div>
    </div>
  </div>

  <div class="toast" id="toast"></div>

  <script>
    const PRODUCTS = ${catalogJson};
    const CATEGORIES = ['All', 'Laptops', 'Audio', 'Accessories', 'Wearables'];
    let activeCategory = 'All';
    const cart = new Map();

    function showToast(msg) {
      const el = document.getElementById('toast');
      el.textContent = msg;
      el.style.display = 'block';
      setTimeout(() => { el.style.display = 'none'; }, 2800);
    }

    function renderFilters() {
      const container = document.getElementById('category-filters');
      container.innerHTML = CATEGORIES.map(cat =>
        '<button class="chip ' + (cat === activeCategory ? 'active' : '') + '" onclick="setCategory(\\'' + cat + '\\')">' + cat + '</button>'
      ).join('');
    }

    function setCategory(cat) {
      activeCategory = cat;
      renderFilters();
      renderProducts();
    }

    function renderProducts() {
      const q = document.getElementById('search-input').value.trim().toLowerCase();
      const sort = document.getElementById('sort-select').value;
      let list = PRODUCTS.filter(p =>
        (activeCategory === 'All' || p.category === activeCategory) &&
        (p.name.toLowerCase().includes(q) || p.description.toLowerCase().includes(q))
      );
      if (sort === 'price-asc') list.sort((a, b) => a.price - b.price);
      if (sort === 'price-desc') list.sort((a, b) => b.price - a.price);
      if (sort === 'rating') list.sort((a, b) => b.rating - a.rating);

      const grid = document.getElementById('product-grid');
      if (list.length === 0) {
        grid.innerHTML = '<div style="color:#94a3b8;padding:24px;">No matching products found.</div>';
        return;
      }

      grid.innerHTML = list.map(p => {
        const discount = Math.round((1 - p.price / p.mrp) * 100);
        return '<article class="card">' +
          '<div>' +
            '<div class="card-top"><span class="badge">' + p.badge + '</span><span class="rating">★ ' + p.rating + ' (' + p.reviews + ')</span></div>' +
            '<div class="icon-wrap">' + p.icon + '</div>' +
            '<h3>' + p.name + '</h3>' +
            '<p class="desc">' + p.description + '</p>' +
          '</div>' +
          '<div>' +
            '<div class="price-row"><span class="price">Rs. ' + p.price.toLocaleString('en-IN') + '</span><span class="mrp">Rs. ' + p.mrp.toLocaleString('en-IN') + '</span><span class="off">' + discount + '% OFF</span></div>' +
            '<button class="add-btn" onclick="addToCart(\\'' + p.id + '\\')">Add to Cart</button>' +
          '</div>' +
        '</article>';
      }).join('');
    }

    function addToCart(id) {
      const product = PRODUCTS.find(p => p.id === id);
      if (!product) return;
      const existing = cart.get(id) || { product, qty: 0 };
      existing.qty += 1;
      cart.set(id, existing);
      updateCartUI();
      showToast('Added ' + product.name + ' to cart');
    }

    function changeQty(id, delta) {
      const item = cart.get(id);
      if (!item) return;
      item.qty += delta;
      if (item.qty <= 0) cart.delete(id);
      updateCartUI();
    }

    function updateCartUI() {
      let totalQty = 0;
      let totalAmt = 0;
      const rows = [];
      for (const [id, item] of cart.entries()) {
        totalQty += item.qty;
        totalAmt += item.product.price * item.qty;
        rows.push(
          '<div class="cart-row">' +
            '<div><strong>' + item.product.name + '</strong><div style="color:#94a3b8;font-size:0.8rem;">Rs. ' + item.product.price.toLocaleString('en-IN') + ' each</div></div>' +
            '<div style="display:flex;align-items:center;gap:6px;">' +
              '<button class="qty-btn" onclick="changeQty(\\'' + id + '\\', -1)">-</button>' +
              '<span>' + item.qty + '</span>' +
              '<button class="qty-btn" onclick="changeQty(\\'' + id + '\\', 1)">+</button>' +
            '</div>' +
          '</div>'
        );
      }
      document.getElementById('cart-count').textContent = String(totalQty);
      document.getElementById('cart-total').textContent = 'Rs. ' + totalAmt.toLocaleString('en-IN');
      document.getElementById('cart-items').innerHTML = rows.length ? rows.join('') : '<p style="color:#94a3b8;">Your cart is empty.</p>';
    }

    function toggleCart(open) {
      document.getElementById('cart-backdrop').classList.toggle('open', open);
    }

    async function placeOrder() {
      if (cart.size === 0) {
        showToast('Add at least one item first');
        return;
      }
      const items = Array.from(cart.values()).map(i => ({ id: i.product.id, qty: i.qty }));
      try {
        const res = await fetch('/api/checkout', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ items })
        });
        const data = await res.json();
        cart.clear();
        updateCartUI();
        toggleCart(false);
        showToast('Order ' + data.orderId + ' confirmed! (Rs. ' + data.totalAmount.toLocaleString('en-IN') + ')');
      } catch (err) {
        showToast('Checkout error: ' + err.message);
      }
    }

    renderFilters();
    renderProducts();
    updateCartUI();
  </script>
</body>
</html>`;
}

function renderHomePage(config) {
  return isModernExperience(config)
    ? renderModernGreenPage(config)
    : renderLegacyBluePage(config);
}

module.exports = {
  getCatalog,
  isModernExperience,
  renderHomePage
};
