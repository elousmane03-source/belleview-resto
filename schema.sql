-- BelleView Resto — schéma D1 (Cloudflare)
-- Commandes de table : la caisse lit les commandes côté serveur, le propriétaire suit tout sur le tableau de bord.
-- Les dates sont stockées en UTC au format SQLite « YYYY-MM-DD HH:MM:SS ».

CREATE TABLE IF NOT EXISTS orders (
  id              TEXT PRIMARY KEY,               -- identifiant interne (UUID)
  ref             TEXT NOT NULL UNIQUE,           -- référence lisible : BV-261225-7K3M
  table_id        INTEGER NOT NULL,               -- numéro de table (QR code)
  customer_name   TEXT,                           -- prénom facultatif
  note            TEXT,                           -- précision cuisine facultative
  subtotal        INTEGER NOT NULL,               -- sous-total recalculé côté serveur (FCFA)
  total           INTEGER NOT NULL,               -- total à payer (FCFA)
  payment_method  TEXT NOT NULL DEFAULT 'cash'
                  CHECK (payment_method IN ('wave', 'orange_money', 'cash')),
  payment_status  TEXT NOT NULL DEFAULT 'unpaid'
                  CHECK (payment_status IN ('unpaid', 'pending', 'paid', 'failed')),
  status          TEXT NOT NULL DEFAULT 'new'
                  CHECK (status IN ('new', 'preparing', 'served', 'cancelled')),
  payment_ref     TEXT,                           -- session Wave / token Orange Money / 'demo'
  paid_at         TEXT,
  created_at      TEXT NOT NULL,
  updated_at      TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS order_items (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  order_id    TEXT NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  item_id     TEXT NOT NULL,                      -- identifiant du plat (catalogue)
  name_fr     TEXT NOT NULL,                      -- nom figé au moment de la commande
  name_en     TEXT NOT NULL,
  price       INTEGER NOT NULL,                   -- prix unitaire (FCFA) issu du catalogue serveur
  qty         INTEGER NOT NULL,
  line_total  INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_orders_created ON orders (created_at);
CREATE INDEX IF NOT EXISTS idx_orders_status ON orders (status);
CREATE INDEX IF NOT EXISTS idx_orders_payment_ref ON orders (payment_ref);
CREATE INDEX IF NOT EXISTS idx_order_items_order ON order_items (order_id);

-- Sessions du tableau de bord : le PIN n'est plus envoyé à chaque requête.
-- Seul le SHA-256 du jeton de session (aléatoire, 256 bits) est stocké ; durée de vie 12 h.
CREATE TABLE IF NOT EXISTS admin_sessions (
  token_hash  TEXT PRIMARY KEY,
  created_at  INTEGER NOT NULL,                 -- epoch (secondes)
  expires_at  INTEGER NOT NULL,                 -- epoch (secondes)
  ip          TEXT,
  ua          TEXT
);

CREATE INDEX IF NOT EXISTS idx_admin_sessions_expires ON admin_sessions (expires_at);

-- Limitation de débit partagée entre tous les isolates (connexions admin, création de commandes).
CREATE TABLE IF NOT EXISTS rate_limits (
  key       TEXT PRIMARY KEY,
  count     INTEGER NOT NULL DEFAULT 0,
  reset_at  INTEGER NOT NULL                    -- epoch (secondes)
);

CREATE INDEX IF NOT EXISTS idx_rate_limits_reset ON rate_limits (reset_at);
