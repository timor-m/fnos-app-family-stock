import {documentSchemaSql} from './document-schema';
export const schemaVersion = 22;

export const legacySchemaSql = `
CREATE TABLE IF NOT EXISTS wardrobe_profiles (
 id TEXT PRIMARY KEY,owner_user_id TEXT NOT NULL REFERENCES users(id),name TEXT NOT NULL COLLATE NOCASE,gender TEXT NOT NULL DEFAULT 'unisex',version INTEGER NOT NULL DEFAULT 1,
 deleted_at TEXT,deleted_by TEXT REFERENCES users(id),deleted_name TEXT,trash_revision INTEGER NOT NULL DEFAULT 0,
 created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,UNIQUE(owner_user_id,name)
);
CREATE INDEX IF NOT EXISTS wardrobe_profiles_owner ON wardrobe_profiles(owner_user_id);
CREATE TABLE IF NOT EXISTS wardrobe_profile_shares (
 profile_id TEXT PRIMARY KEY REFERENCES wardrobe_profiles(id) ON DELETE CASCADE,
 family_id TEXT NOT NULL REFERENCES families(id) ON DELETE CASCADE,
 mode TEXT NOT NULL CHECK(mode IN ('view','collaborate'))
);
CREATE INDEX IF NOT EXISTS wardrobe_shares_family ON wardrobe_profile_shares(family_id);

CREATE TABLE IF NOT EXISTS wardrobe_brands (
 deleted_at TEXT,deleted_by TEXT REFERENCES users(id),deleted_name TEXT,trash_revision INTEGER NOT NULL DEFAULT 0,
 id TEXT PRIMARY KEY,profile_id TEXT NOT NULL REFERENCES wardrobe_profiles(id) ON DELETE CASCADE,name TEXT NOT NULL COLLATE NOCASE,
 image_path TEXT,image_sha256 TEXT,version INTEGER NOT NULL DEFAULT 1,created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,UNIQUE(profile_id,name)
);
CREATE TABLE IF NOT EXISTS wardrobe_items (
 deleted_at TEXT,deleted_by TEXT REFERENCES users(id),deleted_name TEXT,trash_revision INTEGER NOT NULL DEFAULT 0,
 id TEXT PRIMARY KEY,profile_id TEXT NOT NULL REFERENCES wardrobe_profiles(id) ON DELETE CASCADE,brand_id TEXT REFERENCES wardrobe_brands(id) ON DELETE SET NULL,
 name TEXT NOT NULL,category_key TEXT NOT NULL,gender TEXT NOT NULL DEFAULT 'unisex',seasons_json TEXT NOT NULL,price_cents INTEGER,
 size TEXT NOT NULL DEFAULT '',storage_note TEXT NOT NULL DEFAULT '',notes TEXT NOT NULL DEFAULT '',tags_json TEXT NOT NULL DEFAULT '[]',
 image_path TEXT,image_sha256 TEXT,version INTEGER NOT NULL DEFAULT 1,created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS wardrobe_items_profile ON wardrobe_items(profile_id,updated_at,id);
CREATE INDEX IF NOT EXISTS wardrobe_items_brand ON wardrobe_items(brand_id);
CREATE TABLE IF NOT EXISTS wardrobe_outfits (
 deleted_at TEXT,deleted_by TEXT REFERENCES users(id),deleted_name TEXT,trash_revision INTEGER NOT NULL DEFAULT 0,
 id TEXT PRIMARY KEY,profile_id TEXT NOT NULL REFERENCES wardrobe_profiles(id) ON DELETE CASCADE,name TEXT NOT NULL COLLATE NOCASE,
 seasons_json TEXT NOT NULL,notes TEXT NOT NULL DEFAULT '',version INTEGER NOT NULL DEFAULT 1,created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,UNIQUE(profile_id,name)
);
CREATE INDEX IF NOT EXISTS wardrobe_outfits_profile ON wardrobe_outfits(profile_id,updated_at,id);
CREATE TABLE IF NOT EXISTS wardrobe_outfit_items (
 outfit_id TEXT NOT NULL REFERENCES wardrobe_outfits(id) ON DELETE CASCADE,item_id TEXT NOT NULL REFERENCES wardrobe_items(id) ON DELETE CASCADE,sort_order INTEGER NOT NULL DEFAULT 0,PRIMARY KEY(outfit_id,item_id)
);
CREATE INDEX IF NOT EXISTS wardrobe_outfit_items_item ON wardrobe_outfit_items(item_id);

CREATE TABLE IF NOT EXISTS recycle_events (
 id TEXT PRIMARY KEY,resource_type TEXT NOT NULL CHECK(resource_type IN ('inventory','profiles','items','brands','outfits')),
 resource_id TEXT NOT NULL,action TEXT NOT NULL CHECK(action IN ('delete','restore')),
 detail_json TEXT NOT NULL DEFAULT '{}',operator_user_id TEXT NOT NULL REFERENCES users(id),occurred_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS recycle_events_resource ON recycle_events(resource_type,resource_id,occurred_at);

CREATE TABLE IF NOT EXISTS subscriptions (
 id TEXT PRIMARY KEY, family_id TEXT NOT NULL REFERENCES families(id),
 name TEXT NOT NULL, amount_cents INTEGER NOT NULL CHECK(amount_cents>=0), currency TEXT NOT NULL,
 cycle TEXT NOT NULL CHECK(cycle IN ('weekly','monthly','quarterly','yearly')),
 next_payment_date TEXT NOT NULL, billing_anchor_day INTEGER NOT NULL,
 platform_url TEXT NOT NULL DEFAULT '', cancel_url TEXT NOT NULL DEFAULT '', notes TEXT NOT NULL DEFAULT '',
 status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active','cancelled')),
 logo_path TEXT, logo_sha256 TEXT,
 created_by TEXT NOT NULL REFERENCES users(id), updated_by TEXT NOT NULL REFERENCES users(id),
 version INTEGER NOT NULL DEFAULT 1, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS subscriptions_family_due ON subscriptions(family_id,status,next_payment_date);

CREATE TABLE IF NOT EXISTS agent_grants (
 id TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id), family_id TEXT NOT NULL REFERENCES families(id),
 name TEXT NOT NULL, scopes_json TEXT NOT NULL, token_hash TEXT NOT NULL UNIQUE, token_hint TEXT NOT NULL,
 created_at TEXT NOT NULL, expires_at TEXT NOT NULL, revoked_at TEXT, last_used_at TEXT
);
CREATE TABLE IF NOT EXISTS agent_operations (
 id TEXT PRIMARY KEY, grant_id TEXT NOT NULL REFERENCES agent_grants(id), request_id TEXT NOT NULL,
 tool TEXT NOT NULL, params_json TEXT NOT NULL, snapshot_json TEXT NOT NULL DEFAULT '{}', fingerprint TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'pending',
 created_at TEXT NOT NULL, expires_at TEXT NOT NULL, result_json TEXT, decided_at TEXT,
 UNIQUE(grant_id, request_id)
);
CREATE TABLE IF NOT EXISTS agent_call_logs (
 id TEXT PRIMARY KEY, grant_id TEXT NOT NULL REFERENCES agent_grants(id), tool TEXT NOT NULL,
 status TEXT NOT NULL, elapsed_ms INTEGER NOT NULL, operation_id TEXT, created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS agent_call_logs_grant_time ON agent_call_logs(grant_id, created_at);
CREATE TABLE IF NOT EXISTS schema_migrations (
  version INTEGER PRIMARY KEY,
  applied_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  display_name TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS families (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  owner_user_id TEXT NOT NULL REFERENCES users(id),
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS family_members (
  family_id TEXT NOT NULL REFERENCES families(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  role TEXT NOT NULL CHECK (role IN ('owner', 'admin', 'member')),
  joined_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (family_id, user_id)
);

CREATE TABLE IF NOT EXISTS locations (
  id TEXT PRIMARY KEY,
  family_id TEXT NOT NULL REFERENCES families(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  kind TEXT NOT NULL DEFAULT 'home',
  is_default INTEGER NOT NULL DEFAULT 0 CHECK (is_default IN (0, 1)),
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE (family_id, name)
);

CREATE TABLE IF NOT EXISTS storage_places (
  id TEXT PRIMARY KEY,
  location_id TEXT NOT NULL REFERENCES locations(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  photo_path TEXT,
  photo_sha256 TEXT,
  photo_version INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE (location_id, name)
);

CREATE TABLE IF NOT EXISTS category_templates (
  id TEXT PRIMARY KEY,
  system_key TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  icon TEXT NOT NULL,
  fields_json TEXT NOT NULL,
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS products (
  id TEXT PRIMARY KEY,
  family_id TEXT NOT NULL REFERENCES families(id) ON DELETE CASCADE,
  category_id TEXT NOT NULL REFERENCES category_templates(id),
  name TEXT NOT NULL,
  brand TEXT,
  barcode TEXT,
  specification TEXT,
  ingredients TEXT,
  default_unit TEXT NOT NULL DEFAULT '件',
  low_stock_threshold REAL,
  tracking_mode TEXT NOT NULL DEFAULT 'stock' CHECK(tracking_mode IN ('stock','record')),
  cover_image_id TEXT,
  deleted_at TEXT,
  deleted_by TEXT REFERENCES users(id),
  trash_revision INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE UNIQUE INDEX IF NOT EXISTS products_family_barcode_unique
  ON products(family_id, barcode)
  WHERE barcode IS NOT NULL AND deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS products_family_name_idx ON products(family_id, name);

CREATE TABLE IF NOT EXISTS inventory_batches (
  id TEXT PRIMARY KEY,
  product_id TEXT NOT NULL REFERENCES products(id),
  location_id TEXT NOT NULL REFERENCES locations(id),
  storage_place_id TEXT REFERENCES storage_places(id),
  medicine_batch_number TEXT,
  current_quantity REAL NOT NULL DEFAULT 0 CHECK (current_quantity >= 0),
  unit TEXT NOT NULL,
  purchased_at TEXT,
  production_date TEXT,
  shelf_life_value INTEGER,
  shelf_life_unit TEXT CHECK (shelf_life_unit IS NULL OR shelf_life_unit IN ('day', 'month', 'year')),
  expiration_date TEXT,
  unit_price REAL,
  channel TEXT,
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'depleted', 'discarded')),
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS inventory_batches_location_idx ON inventory_batches(location_id, status);
CREATE INDEX IF NOT EXISTS inventory_batches_expiration_idx ON inventory_batches(expiration_date, status);

CREATE TABLE IF NOT EXISTS product_assets (
  product_id TEXT PRIMARY KEY REFERENCES products(id),
  model TEXT NOT NULL DEFAULT ''
);
CREATE TABLE IF NOT EXISTS inventory_assets (
  batch_id TEXT PRIMARY KEY REFERENCES inventory_batches(id),
  origin_batch_id TEXT NOT NULL REFERENCES inventory_batches(id),
  managed INTEGER NOT NULL DEFAULT 0 CHECK (managed IN (0,1)),
  device_number TEXT UNIQUE,
  serial_number TEXT NOT NULL DEFAULT '',
  started_at TEXT,
  installation_position TEXT NOT NULL DEFAULT '',
  warranty_start TEXT,
  warranty_until TEXT,
  warranty_provider TEXT NOT NULL DEFAULT '',
  warranty_notes TEXT NOT NULL DEFAULT '',
  device_status TEXT NOT NULL DEFAULT 'in_use' CHECK(device_status IN ('in_use','idle','transferred','retired')),
  ended_at TEXT,
  CHECK ((managed=0 AND device_number IS NULL) OR (managed=1 AND device_number IS NOT NULL))
);
CREATE INDEX IF NOT EXISTS inventory_assets_warranty ON inventory_assets(warranty_until);
CREATE TABLE IF NOT EXISTS asset_events (
  id TEXT PRIMARY KEY,
  batch_id TEXT NOT NULL REFERENCES inventory_batches(id),
  action TEXT NOT NULL,
  detail_json TEXT NOT NULL DEFAULT '{}',
  operator_user_id TEXT NOT NULL REFERENCES users(id),
  occurred_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS asset_events_batch ON asset_events(batch_id,occurred_at);

CREATE TABLE IF NOT EXISTS asset_maintenance (
  id TEXT PRIMARY KEY,
  batch_id TEXT NOT NULL REFERENCES inventory_assets(batch_id),
  name TEXT NOT NULL,
  interval_value INTEGER NOT NULL CHECK(interval_value BETWEEN 1 AND 36500),
  interval_unit TEXT NOT NULL CHECK(interval_unit IN ('days','months')),
  next_due TEXT NOT NULL,
  last_completed_at TEXT,
  enabled INTEGER NOT NULL DEFAULT 1 CHECK(enabled IN (0,1)),
  UNIQUE(batch_id,name)
);
CREATE INDEX IF NOT EXISTS asset_maintenance_due ON asset_maintenance(enabled,next_due);

CREATE TABLE IF NOT EXISTS medicine_profiles (
  product_id TEXT PRIMARY KEY REFERENCES products(id),
  data_json TEXT NOT NULL DEFAULT '{}'
);
CREATE TABLE IF NOT EXISTS medicine_lots (
  batch_id TEXT PRIMARY KEY REFERENCES inventory_batches(id),
  origin_batch_id TEXT NOT NULL REFERENCES inventory_batches(id),
  batch_number TEXT NOT NULL DEFAULT '',
  units_per_stock REAL NOT NULL CHECK (units_per_stock > 0),
  base_unit TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS medicine_packages (
  id TEXT PRIMARY KEY,
  batch_id TEXT NOT NULL REFERENCES inventory_batches(id),
  parent_id TEXT REFERENCES medicine_packages(id),
  label TEXT NOT NULL,
  quantity REAL NOT NULL CHECK (quantity >= 0),
  seal_state TEXT NOT NULL DEFAULT 'unknown' CHECK (seal_state IN ('unknown','sealed','opened')),
  opened_at TEXT,
  opened_days INTEGER CHECK (opened_days IS NULL OR opened_days > 0),
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','used_up','discarded'))
);
CREATE INDEX IF NOT EXISTS medicine_packages_batch_idx ON medicine_packages(batch_id);
CREATE TABLE IF NOT EXISTS medicine_events (
  id TEXT PRIMARY KEY,
  batch_id TEXT NOT NULL REFERENCES inventory_batches(id),
  package_id TEXT REFERENCES medicine_packages(id),
  event_type TEXT NOT NULL,
  detail_json TEXT NOT NULL DEFAULT '{}',
  operator_user_id TEXT NOT NULL REFERENCES users(id),
  occurred_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS medicine_events_batch_idx ON medicine_events(batch_id);

CREATE TABLE IF NOT EXISTS inventory_transactions (
  id TEXT PRIMARY KEY,
  family_id TEXT NOT NULL REFERENCES families(id),
  product_id TEXT NOT NULL REFERENCES products(id),
  batch_id TEXT NOT NULL REFERENCES inventory_batches(id),
  transaction_type TEXT NOT NULL CHECK (
    transaction_type IN ('stock_in', 'consume', 'discard', 'transfer_out', 'transfer_in', 'adjust')
  ),
  quantity REAL NOT NULL,
  unit TEXT NOT NULL,
  from_location_id TEXT REFERENCES locations(id),
  to_location_id TEXT REFERENCES locations(id),
  reason TEXT,
  operator_user_id TEXT NOT NULL REFERENCES users(id),
  occurred_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS inventory_transactions_batch_idx
  ON inventory_transactions(batch_id, occurred_at DESC);

CREATE TABLE IF NOT EXISTS intake_drafts (
  id TEXT PRIMARY KEY,
  family_id TEXT NOT NULL REFERENCES families(id) ON DELETE CASCADE,
  created_by TEXT NOT NULL REFERENCES users(id),
  location_id TEXT REFERENCES locations(id),
  category_id TEXT REFERENCES category_templates(id),
  status TEXT NOT NULL DEFAULT 'draft' CHECK (
    status IN (
      'draft', 'uploading', 'queued', 'ocr_processing', 'rule_parsing',
      'ai_processing', 'needs_review', 'completed', 'failed', 'cancelled'
    )
  ),
  processing_stage TEXT,
  user_values_json TEXT NOT NULL DEFAULT '{}',
  field_versions_json TEXT NOT NULL DEFAULT '{}',
  version INTEGER NOT NULL DEFAULT 1,
  review_required INTEGER NOT NULL DEFAULT 0 CHECK (review_required IN (0, 1)),
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS media_assets (
  id TEXT PRIMARY KEY,
  intake_id TEXT NOT NULL REFERENCES intake_drafts(id) ON DELETE CASCADE,
  image_role TEXT NOT NULL CHECK (image_role IN ('product', 'label', 'date')),
  storage_path TEXT NOT NULL,
  thumbnail_path TEXT,
  mime_type TEXT NOT NULL,
  file_size INTEGER NOT NULL,
  sha256 TEXT NOT NULL,
  width INTEGER,
  height INTEGER,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE UNIQUE INDEX IF NOT EXISTS media_assets_intake_role_unique
  ON media_assets(intake_id, image_role);

CREATE TABLE IF NOT EXISTS processing_jobs (
  id TEXT PRIMARY KEY,
  intake_id TEXT NOT NULL REFERENCES intake_drafts(id) ON DELETE CASCADE,
  image_id TEXT REFERENCES media_assets(id) ON DELETE CASCADE,
  job_type TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'queued' CHECK (
    status IN ('queued', 'processing', 'completed', 'failed', 'cancelled')
  ),
  stage TEXT,
  attempts INTEGER NOT NULL DEFAULT 0,
  pipeline_version TEXT NOT NULL,
  deduplication_key TEXT NOT NULL UNIQUE,
  locked_at TEXT,
  lease_expires_at TEXT,
  next_retry_at TEXT,
  error_code TEXT,
  error_message TEXT,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  started_at TEXT,
  finished_at TEXT
);

CREATE INDEX IF NOT EXISTS processing_jobs_claim_idx
  ON processing_jobs(status, next_retry_at, created_at);

CREATE TABLE IF NOT EXISTS ocr_results (
  id TEXT PRIMARY KEY,
  job_id TEXT NOT NULL UNIQUE REFERENCES processing_jobs(id) ON DELETE CASCADE,
  image_id TEXT NOT NULL REFERENCES media_assets(id) ON DELETE CASCADE,
  engine TEXT NOT NULL,
  model_version TEXT NOT NULL,
  lines_json TEXT NOT NULL,
  elapsed_ms INTEGER,
  raw_json TEXT,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS ocr_results_image_idx
  ON ocr_results(image_id, created_at DESC);

CREATE TABLE IF NOT EXISTS field_candidates (
  id TEXT PRIMARY KEY,
  intake_id TEXT NOT NULL REFERENCES intake_drafts(id) ON DELETE CASCADE,
  field_key TEXT NOT NULL,
  value_json TEXT NOT NULL,
  source TEXT NOT NULL CHECK (source IN ('barcode', 'ocr_rule', 'ai', 'computed')),
  confidence REAL,
  evidence_json TEXT NOT NULL DEFAULT '{}',
  based_on_version INTEGER NOT NULL,
  accepted_at TEXT,
  rejected_at TEXT,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS field_candidates_intake_idx
  ON field_candidates(intake_id, field_key, created_at DESC);

CREATE TABLE IF NOT EXISTS restored_users (
  historical_id TEXT PRIMARY KEY REFERENCES users(id), source_id TEXT NOT NULL, display_name TEXT NOT NULL, restore_id TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS restored_memberships (
  restore_id TEXT NOT NULL, family_id TEXT NOT NULL REFERENCES families(id), historical_id TEXT NOT NULL REFERENCES users(id), role TEXT NOT NULL,
  PRIMARY KEY(restore_id,family_id,historical_id)
);
CREATE TABLE IF NOT EXISTS restore_assignments (
  family_id TEXT NOT NULL REFERENCES families(id), user_id TEXT NOT NULL REFERENCES users(id), role TEXT NOT NULL,
  assigned_by TEXT NOT NULL REFERENCES users(id), assigned_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY(family_id,user_id)
);
CREATE TABLE IF NOT EXISTS app_settings (
  setting_key TEXT PRIMARY KEY,
  value_json TEXT NOT NULL,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS ai_extraction_runs (
  id TEXT PRIMARY KEY,
  job_id TEXT UNIQUE REFERENCES processing_jobs(id) ON DELETE SET NULL,
  intake_id TEXT REFERENCES intake_drafts(id) ON DELETE CASCADE,
  purpose TEXT NOT NULL CHECK (purpose IN ('extraction', 'connection_test')),
  provider TEXT NOT NULL,
  model TEXT NOT NULL,
  based_on_version INTEGER,
  status TEXT NOT NULL CHECK (status IN ('queued', 'processing', 'completed', 'failed', 'cancelled')),
  prompt_tokens INTEGER,
  completion_tokens INTEGER,
  total_tokens INTEGER,
  elapsed_ms INTEGER,
  error_code TEXT,
  error_message TEXT,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  started_at TEXT,
  finished_at TEXT
);

CREATE INDEX IF NOT EXISTS ai_extraction_runs_intake_idx
  ON ai_extraction_runs(intake_id, created_at DESC);
CREATE INDEX IF NOT EXISTS ai_extraction_runs_stats_idx
  ON ai_extraction_runs(created_at, status);
${documentSchemaSql}
`;

export const schemaSql = legacySchemaSql
  .replace("cycle IN ('weekly','monthly','quarterly','yearly')", "cycle IN ('weekly','monthly','quarterly','yearly','lifetime')")
  .replace('next_payment_date TEXT NOT NULL', 'next_payment_date TEXT')
  .replace(" size TEXT NOT NULL DEFAULT '',storage_note", " location_id TEXT REFERENCES locations(id),size TEXT NOT NULL DEFAULT '',storage_note")
  .replace('CREATE INDEX IF NOT EXISTS wardrobe_items_brand ON wardrobe_items(brand_id);', 'CREATE INDEX IF NOT EXISTS wardrobe_items_brand ON wardrobe_items(brand_id);\nCREATE INDEX IF NOT EXISTS wardrobe_items_location ON wardrobe_items(location_id);')
  .replace(' name TEXT NOT NULL, amount_cents', ` category_key TEXT NOT NULL DEFAULT 'other',auto_renew INTEGER NOT NULL DEFAULT 0 CHECK(auto_renew IN(0,1)),
 reminder_days INTEGER CHECK(reminder_days IS NULL OR reminder_days BETWEEN 0 AND 365),is_trial INTEGER NOT NULL DEFAULT 0 CHECK(is_trial IN(0,1)),trial_ends_on TEXT,
 name TEXT NOT NULL, amount_cents`)
  .replace(/CREATE TABLE IF NOT EXISTS storage_places \([\s\S]*?\n\);/, '')
  .replace('  storage_place_id TEXT REFERENCES storage_places(id),\n', '')
  .replace('  kind TEXT NOT NULL DEFAULT \'home\',', `  parent_id TEXT REFERENCES locations(id),
  photo_path TEXT,
  photo_sha256 TEXT,
  photo_version INTEGER NOT NULL DEFAULT 0,
  kind TEXT NOT NULL DEFAULT 'home',`)
  .replace('  UNIQUE (family_id, name)', '  CHECK (parent_id IS NULL OR parent_id != id)')
  + `
CREATE UNIQUE INDEX IF NOT EXISTS locations_root_name ON locations(family_id,name) WHERE parent_id IS NULL;
CREATE UNIQUE INDEX IF NOT EXISTS locations_child_name ON locations(parent_id,name) WHERE parent_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS locations_parent ON locations(parent_id);
CREATE TABLE IF NOT EXISTS subscription_payments (
 id TEXT PRIMARY KEY,subscription_id TEXT NOT NULL,
 family_id TEXT NOT NULL REFERENCES families(id) ON DELETE CASCADE,
 subscription_name TEXT NOT NULL,category_key TEXT NOT NULL DEFAULT 'other',amount_cents INTEGER NOT NULL CHECK(amount_cents>=0),currency TEXT NOT NULL,
 paid_at TEXT NOT NULL,notes TEXT NOT NULL DEFAULT '',source TEXT NOT NULL CHECK(source IN ('renewal','manual')),
 request_id TEXT NOT NULL,created_by TEXT NOT NULL REFERENCES users(id),created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
 UNIQUE(family_id,request_id)
);
CREATE INDEX IF NOT EXISTS subscription_payments_family_date ON subscription_payments(family_id,paid_at,id);
`;


export const systemCategories = [
  {
    id: "category-medicine",
    key: "medicine",
    name: "药品保健",
    icon: "pill",
    sortOrder: 10,
    fields: {
      enabled: ["batchNumber", "specification", "expirationDate", "notes"],
      required: ["expirationDate"],
      defaultUnit: "盒",
      expirationEnabled: true
    }
  },
  {
    id: "category-food",
    key: "food",
    name: "囤货食品",
    icon: "utensils",
    sortOrder: 20,
    fields: {
      enabled: ["ingredients", "productionDate", "shelfLife", "expirationDate", "storageCondition"],
      required: [],
      defaultUnit: "件",
      expirationEnabled: true
    }
  },
  {
    id: "category-consumable",
    key: "consumable",
    name: "家电耗材",
    icon: "filter",
    sortOrder: 25,
    fields: {
      enabled: ["model", "specification", "expirationDate", "notes"],
      required: [],
      defaultUnit: "个",
      expirationEnabled: true
    }
  },
  {
    id: "category-daily",
    key: "daily",
    name: "日化母婴",
    icon: "spray-can",
    sortOrder: 30,
    fields: {
      enabled: ["productionDate", "shelfLife", "expirationDate", "openedShelfLife"],
      required: [],
      defaultUnit: "件",
      expirationEnabled: true
    }
  },
  {
    id: "category-tool",
    key: "tool",
    name: "工具设备",
    icon: "wrench",
    sortOrder: 40,
    fields: {
      enabled: ["model", "serialNumber", "warrantyUntil"],
      required: [],
      defaultUnit: "件",
      expirationEnabled: false
    }
  },
  {
    id: "category-digital",
    key: "digital",
    name: "数码家电",
    icon: "monitor-smartphone",
    sortOrder: 50,
    fields: {
      enabled: ["model", "serialNumber", "warrantyUntil", "purchasePrice"],
      required: [],
      defaultUnit: "件",
      expirationEnabled: false
    }
  },
  {
    id: "category-clothing",
    key: "clothing",
    name: "换季收纳",
    icon: "shirt",
    sortOrder: 60,
    fields: {
      enabled: ["size", "color", "material"],
      required: [],
      defaultUnit: "件",
      expirationEnabled: false
    }
  },
  {
    id: "category-other",
    key: "other",
    name: "其他",
    icon: "package",
    sortOrder: 99,
    fields: {
      enabled: ["notes"],
      required: [],
      defaultUnit: "件",
      expirationEnabled: false
    }
  }
] as const;
