import {migrateLocations,validateLocationTree} from './location-migration';
import {migrateDocumentTypes} from './document-schema';
import {rollbackInterruptedRestore} from "./restore-journal";
import { chmodSync, existsSync, mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import metadata from "../../../package.json" with { type: "json" };
import { DatabaseSync } from "node:sqlite";
import { getAppConfig } from "../utils/runtime-config";
import { schemaSql, legacySchemaSql, schemaVersion, systemCategories } from "./schema";

let database: DatabaseSync | null = null;
let startupRecovered=false;

function ensureStorageDirectories(storageDir: string) {
  for (const directory of ["db", "images", "documents", "models", "backups", "logs"]) {
    mkdirSync(join(storageDir, directory), { recursive: true, mode: directory === "documents" ? 0o700 : 0o755 });
  }
}

function seedSystemData(db: DatabaseSync) {
  const insertCategory = db.prepare(`
    INSERT INTO category_templates (id, system_key, name, icon, fields_json, sort_order)
    VALUES (?, ?, ?, ?, ?, ?)
    ON CONFLICT(system_key) DO UPDATE SET
      name = excluded.name,
      icon = excluded.icon,
      fields_json = excluded.fields_json,
      sort_order = excluded.sort_order,
      updated_at = CURRENT_TIMESTAMP
  `);

  for (const category of systemCategories) {
    insertCategory.run(
      category.id,
      category.key,
      category.name,
      category.icon,
      JSON.stringify(category.fields),
      category.sortOrder
    );
  }

  if(db.prepare("SELECT 1 FROM app_settings WHERE setting_key='restore.access-managed'").get())return;
  db.prepare(`
    INSERT OR IGNORE INTO users (id, display_name)
    VALUES ('local-owner', '家庭管理员')
  `).run();
  db.prepare(`
    INSERT OR IGNORE INTO families (id, name, owner_user_id)
    VALUES ('default-family', '我的家庭', 'local-owner')
  `).run();
  db.prepare(`
    INSERT OR IGNORE INTO family_members (family_id, user_id, role)
    VALUES ('default-family', 'local-owner', 'owner')
  `).run();
  db.prepare(`
    INSERT OR IGNORE INTO locations (id, family_id, name, kind, is_default)
    SELECT 'default-location', 'default-family', '家中', 'home', 1
    WHERE NOT EXISTS(SELECT 1 FROM locations WHERE family_id='default-family')
  `).run();
}

export function migrateDatabase(db: DatabaseSync) {
  const legacy=Boolean(db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='storage_places'").get()) || ((db.prepare('PRAGMA table_info(locations)').all() as Array<{name:string}>).length>0 && !(db.prepare('PRAGMA table_info(locations)').all() as Array<{name:string}>).some(c=>c.name==='parent_id'));
  const wardrobeItemColumns=db.prepare('PRAGMA table_info(wardrobe_items)').all() as Array<{name:string}>;
  if(wardrobeItemColumns.length&&!wardrobeItemColumns.some(column=>column.name==='location_id'))db.exec('ALTER TABLE wardrobe_items ADD COLUMN location_id TEXT REFERENCES locations(id)');
  db.exec(legacy?legacySchemaSql:schemaSql);
  const migratedWardrobeItemColumns=db.prepare('PRAGMA table_info(wardrobe_items)').all() as Array<{name:string}>;
  if(migratedWardrobeItemColumns.length&&!migratedWardrobeItemColumns.some(column=>column.name==='location_id'))db.exec('ALTER TABLE wardrobe_items ADD COLUMN location_id TEXT REFERENCES locations(id)');
  for(const table of ['products','wardrobe_profiles','wardrobe_items','wardrobe_brands','wardrobe_outfits']){
    const columns=db.prepare(`PRAGMA table_info(${table})`).all() as Array<{name:string}>;
    const fields=[['deleted_at','TEXT'],['deleted_by','TEXT REFERENCES users(id)'],['trash_revision','INTEGER NOT NULL DEFAULT 0'],...(table==='products'?[]:[['deleted_name','TEXT']])];
    for(const [name,type] of fields)if(!columns.some(column=>column.name===name))db.exec(`ALTER TABLE ${table} ADD COLUMN ${name} ${type}`);
  }
  const documentColumns=db.prepare('PRAGMA table_info(documents)').all() as Array<{name:string}>;
  for(const [name,type] of [['cover_file_id','TEXT'],['cover_page','INTEGER NOT NULL DEFAULT 1 CHECK(cover_page BETWEEN 1 AND 500)']]){
    if(!documentColumns.some(column=>column.name===name))db.exec(`ALTER TABLE documents ADD COLUMN ${name} ${type}`);
  }
  const assetColumns=db.prepare('PRAGMA table_info(inventory_assets)').all() as Array<{name:string}>;
  migrateDocumentTypes(db);
  if(!assetColumns.some(column=>column.name==='installation_position'))db.exec("ALTER TABLE inventory_assets ADD COLUMN installation_position TEXT NOT NULL DEFAULT ''");
  if(legacy){
  const placeColumns = db.prepare('PRAGMA table_info(storage_places)').all() as Array<{name:string}>;
  for(const [name,type] of [['photo_path','TEXT'],['photo_sha256','TEXT'],['photo_version','INTEGER NOT NULL DEFAULT 0']]) {
    if(!placeColumns.some(column=>column.name===name))db.exec(`ALTER TABLE storage_places ADD COLUMN ${name} ${type}`);
  }
  migrateLocations(db);
  db.exec(schemaSql);
  }
  const subscriptionColumns=db.prepare('PRAGMA table_info(subscriptions)').all() as Array<{name:string}>;
  for(const [name,type] of [['category_key',"TEXT NOT NULL DEFAULT 'other'"],['auto_renew','INTEGER NOT NULL DEFAULT 0 CHECK(auto_renew IN(0,1))'],['reminder_days','INTEGER CHECK(reminder_days IS NULL OR reminder_days BETWEEN 0 AND 365)'],['is_trial','INTEGER NOT NULL DEFAULT 0 CHECK(is_trial IN(0,1))'],['trial_ends_on','TEXT']]){
    if(!subscriptionColumns.some(column=>column.name===name))db.exec(`ALTER TABLE subscriptions ADD COLUMN ${name} ${type}`);
  }
  const subscriptionSql=(db.prepare("SELECT sql FROM sqlite_master WHERE type='table' AND name='subscriptions'").get() as {sql:string}).sql;
  if(!subscriptionSql.includes("'lifetime'")){
    const definition=schemaSql.match(/CREATE TABLE IF NOT EXISTS subscriptions \([\s\S]*?\n\);/)![0];
    const columns=(db.prepare('PRAGMA table_info(subscriptions)').all() as Array<{name:string}>).map(column=>'"'+column.name+'"').join(',');
    const indexes=db.prepare("SELECT sql FROM sqlite_master WHERE tbl_name='subscriptions' AND type IN ('index','trigger') AND sql IS NOT NULL").all() as Array<{sql:string}>;
    db.exec('SAVEPOINT subscription_lifetime_upgrade');
    try{
      db.exec(definition.replace('IF NOT EXISTS subscriptions','subscriptions_upgrade'));
      db.exec(`INSERT INTO subscriptions_upgrade(${columns}) SELECT ${columns} FROM subscriptions; DROP TABLE subscriptions; ALTER TABLE subscriptions_upgrade RENAME TO subscriptions;`);
      for(const index of indexes)db.exec(index.sql);
      db.exec('RELEASE subscription_lifetime_upgrade');
    }catch(error){db.exec('ROLLBACK TO subscription_lifetime_upgrade; RELEASE subscription_lifetime_upgrade');throw error;}
  }
  if(!db.prepare("SELECT 1 FROM app_settings WHERE setting_key='subscription.billing-v1'").get()){
    db.prepare("UPDATE agent_operations SET status='expired' WHERE status='pending' AND tool='prepare_subscription_operation'").run();
    db.prepare("INSERT INTO app_settings(setting_key,value_json)VALUES('subscription.billing-v1','true')").run();
  }
  const operationColumns = db.prepare("PRAGMA table_info(agent_operations)").all() as Array<{name:string}>;
  if (!operationColumns.some(column => column.name === "snapshot_json")) db.exec("ALTER TABLE agent_operations ADD COLUMN snapshot_json TEXT NOT NULL DEFAULT '{}'");
  const batchColumns = db.prepare("PRAGMA table_info(inventory_batches)").all() as Array<{name:string}>;
  if (!batchColumns.some(column => column.name === "medicine_batch_number")) db.exec("ALTER TABLE inventory_batches ADD COLUMN medicine_batch_number TEXT");
  if (!batchColumns.some(column => column.name === "version")) db.exec("ALTER TABLE inventory_batches ADD COLUMN version INTEGER NOT NULL DEFAULT 1");
  db.exec(`CREATE TRIGGER IF NOT EXISTS inventory_batch_version AFTER UPDATE ON inventory_batches
    WHEN NEW.version = OLD.version BEGIN UPDATE inventory_batches SET version = OLD.version + 1 WHERE id = NEW.id; END;
    CREATE TRIGGER IF NOT EXISTS inventory_product_version AFTER UPDATE ON products
    BEGIN UPDATE inventory_batches SET version = version + 1 WHERE product_id = NEW.id; END;`);
  const draftColumns = db.prepare("PRAGMA table_info(intake_drafts)").all() as Array<{ name: string }>;
  if (!draftColumns.some((column) => column.name === "field_versions_json")) {
    db.exec("ALTER TABLE intake_drafts ADD COLUMN field_versions_json TEXT NOT NULL DEFAULT '{}'");
  }
  const productColumns = db.prepare("PRAGMA table_info(products)").all() as Array<{ name: string }>;
  if (!productColumns.some(column=>column.name==='tracking_mode')) db.exec("ALTER TABLE products ADD COLUMN tracking_mode TEXT NOT NULL DEFAULT 'stock' CHECK(tracking_mode IN ('stock','record'))");
  if (!productColumns.some((column) => column.name === "ingredients")) {
    db.exec("ALTER TABLE products ADD COLUMN ingredients TEXT");
  }
  const mediaColumns = db.prepare("PRAGMA table_info(media_assets)").all() as Array<{ name: string }>;
  if (!mediaColumns.some((column) => column.name === "thumbnail_path")) {
    db.exec("ALTER TABLE media_assets ADD COLUMN thumbnail_path TEXT");
  }
  if (!mediaColumns.some((column) => column.name === "width")) {
    db.exec("ALTER TABLE media_assets ADD COLUMN width INTEGER");
  }
  if (!mediaColumns.some((column) => column.name === "height")) {
    db.exec("ALTER TABLE media_assets ADD COLUMN height INTEGER");
  }
  const current = db.prepare("SELECT MAX(version) AS version FROM schema_migrations").get() as
    | { version: number | null }
    | undefined;

  if ((current?.version ?? 0) < schemaVersion) {
    db.prepare("INSERT INTO schema_migrations (version) VALUES (?)").run(schemaVersion);
  }

  seedSystemData(db);
  validateLocationTree(db);
}

export function getDatabase() {
  if (database) {
    return database;
  }

  const config = getAppConfig();
  if(!startupRecovered){rollbackInterruptedRestore(config.storageDir);startupRecovered=true;}
  ensureStorageDirectories(config.storageDir);
  const databasePath = join(config.storageDir, "db", "family-stock.sqlite");
  mkdirSync(dirname(databasePath), { recursive: true });

  const existing = existsSync(databasePath);
  const db = new DatabaseSync(databasePath);
  try {
    db.exec("PRAGMA busy_timeout = 5000");
    if (existing && process.env.NODE_ENV === "production") {
      const backup = join(config.storageDir, "backups", `before-update-${metadata.version}-schema-${schemaVersion}.sqlite`);
      if (!existsSync(backup)) { db.prepare("VACUUM INTO ?").run(backup); chmodSync(backup, 0o600); }
    }
    db.exec("PRAGMA foreign_keys = ON");
    db.exec("PRAGMA journal_mode = WAL");
    migrateDatabase(db);
    database = db;
  } catch (error) { db.close(); throw error; }

  return database;
}

export function getDatabaseStatus() {
  const config = getAppConfig();
  const db = getDatabase();
  const result = db.prepare("PRAGMA integrity_check").get() as { integrity_check: string };

  return {
    driver: "node:sqlite",
    path: join(config.storageDir, "db", "family-stock.sqlite"),
    integrity: result.integrity_check,
    schemaVersion
  };
}

export function closeDatabaseForRestore(){
  if(database){database.exec('PRAGMA wal_checkpoint(TRUNCATE)');database.close();database=null;}
}
