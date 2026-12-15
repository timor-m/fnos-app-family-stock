import { randomUUID } from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';

export function validateLocationTree(db:DatabaseSync){
  const nodes=db.prepare('SELECT id,family_id AS familyId,parent_id AS parentId,name FROM locations').all() as Array<{id:string;familyId:string;parentId:string|null;name:string}>;
  const byId=new Map(nodes.map(node=>[node.id,node])),names=new Set<string>(),checked=new Set<string>();
  for(const node of nodes){
    const key=JSON.stringify([node.familyId,node.parentId,node.name]);
    if(names.has(key))throw new Error('位置树存在同级重名');names.add(key);
    const chain=new Set<string>();let current:typeof node|undefined=node;
    while(current&&!checked.has(current.id)){
      if(chain.has(current.id))throw new Error('位置树存在循环关联');chain.add(current.id);
      if(!current.parentId)break;
      const parent=byId.get(current.parentId);
      if(!parent||parent.familyId!==node.familyId)throw new Error('位置树存在无效的上级或家庭关联');
      current=parent;
    }
    for(const id of chain)checked.add(id);
  }
}

export function migrateLocations(db:DatabaseSync) {
  if (!(db.prepare('PRAGMA table_info(locations)').all() as Array<{name:string}>).some(c=>c.name==='parent_id')) {
    const foreignKeys=Number(db.prepare('PRAGMA foreign_keys').get()!.foreign_keys);
    db.exec('PRAGMA foreign_keys=OFF; BEGIN IMMEDIATE');
    try {
      if(db.prepare('PRAGMA foreign_key_check').all().length)throw new Error('位置迁移失败：旧数据库存在无效关联，请保留数据并检查备份');
      if(db.prepare(`SELECT 1 FROM inventory_batches b JOIN storage_places s ON s.id=b.storage_place_id JOIN locations l ON l.id=b.location_id JOIN products p ON p.id=b.product_id WHERE s.location_id!=b.location_id OR p.family_id!=l.family_id LIMIT 1`).get())throw new Error('位置迁移失败：库存位置归属不一致');
      if(db.prepare('SELECT 1 FROM inventory_batches b JOIN products p ON p.id=b.product_id JOIN locations l ON l.id=b.location_id WHERE p.family_id!=l.family_id LIMIT 1').get()||db.prepare('SELECT 1 FROM intake_drafts d JOIN locations l ON l.id=d.location_id WHERE d.family_id!=l.family_id LIMIT 1').get())throw new Error('位置迁移失败：位置与家庭归属不一致');
      const before=db.prepare('SELECT COUNT(*) AS count,SUM(current_quantity) AS quantity FROM inventory_batches').get()!;
      const places=db.prepare('SELECT * FROM storage_places').all() as Array<Record<string,any>>;
      const originalLocations=db.prepare('SELECT id,family_id AS familyId FROM locations').all() as Array<{id:string;familyId:string}>;
      const ids=new Set(originalLocations.map(r=>r.id));
      const mapping=new Map<string,string>();
      for(const place of places){let id=place.id;while(ids.has(id))id=`location-${randomUUID()}`;ids.add(id);mapping.set(place.id,id);}
      db.exec(`CREATE TABLE locations_next (
        id TEXT PRIMARY KEY,family_id TEXT NOT NULL REFERENCES families(id) ON DELETE CASCADE,
        name TEXT NOT NULL,parent_id TEXT REFERENCES locations(id),photo_path TEXT,photo_sha256 TEXT,photo_version INTEGER NOT NULL DEFAULT 0,
        kind TEXT NOT NULL DEFAULT 'home',is_default INTEGER NOT NULL DEFAULT 0 CHECK(is_default IN(0,1)),
        created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
        CHECK(parent_id IS NULL OR parent_id!=id));
        INSERT INTO locations_next(id,family_id,name,kind,is_default,created_at,updated_at) SELECT id,family_id,name,kind,is_default,created_at,updated_at FROM locations;`);
      const insert=db.prepare(`INSERT INTO locations_next(id,family_id,name,parent_id,photo_path,photo_sha256,photo_version,created_at)
        SELECT ?,family_id,?,?,?,?,?,? FROM locations WHERE id=?`);
      for(const place of places){const result=insert.run(mapping.get(place.id)!,place.name,place.location_id,place.photo_path,place.photo_sha256,place.photo_version,place.created_at,place.location_id);if(!result.changes)throw new Error('位置迁移失败：具体位置缺少所属地点');}
      db.exec('CREATE TEMP TABLE location_mapping(old_id TEXT PRIMARY KEY,new_id TEXT NOT NULL)');
      for(const [oldId,newId] of mapping)db.prepare('INSERT INTO location_mapping VALUES(?,?)').run(oldId,newId);
      db.exec(`DROP TRIGGER IF EXISTS inventory_batch_version;
        UPDATE inventory_batches SET location_id=(SELECT new_id FROM location_mapping WHERE old_id=storage_place_id) WHERE storage_place_id IS NOT NULL;
        ALTER TABLE inventory_batches DROP COLUMN storage_place_id;
        DROP TABLE storage_places;
        DROP TABLE locations;
        ALTER TABLE locations_next RENAME TO locations;`);
      for(const row of db.prepare('SELECT id,family_id AS familyId,location_id AS locationId,user_values_json AS value FROM intake_drafts').all() as Array<{id:string;familyId:string;locationId:string|null;value:string}>){
        const value=JSON.parse(row.value);
        if(value.storagePlaceId){
          const id=mapping.get(value.storagePlaceId),originalPlace=places.find(place=>place.id===value.storagePlaceId);
          const originalLocation=originalLocations.find(location=>location.id===originalPlace?.location_id);
          if(!id||!originalLocation||originalLocation.familyId!==row.familyId||((value.locationId||row.locationId)&&originalPlace!.location_id!==(value.locationId||row.locationId)))throw new Error('位置迁移失败：草稿引用不存在或归属不一致的位置');
          value.locationId=id;delete value.storagePlaceId;
          db.prepare('UPDATE intake_drafts SET location_id=?,user_values_json=? WHERE id=?').run(id,JSON.stringify(value),row.id);
        }
      }
      db.prepare("UPDATE agent_operations SET status='expired' WHERE status='pending'").run();
      db.prepare("INSERT INTO app_settings(setting_key,value_json)VALUES('location.legacy-place-ids',?) ON CONFLICT(setting_key) DO UPDATE SET value_json=excluded.value_json").run(JSON.stringify(Object.fromEntries(mapping)));
      db.exec('DROP TABLE location_mapping');
      const after=db.prepare('SELECT COUNT(*) AS count,SUM(current_quantity) AS quantity FROM inventory_batches').get()!;
      if(after.count!==before.count||after.quantity!==before.quantity)throw new Error('位置迁移后的库存数量校验失败');
      if(db.prepare('PRAGMA foreign_key_check').all().length)throw new Error('位置迁移后的关联校验失败');
      db.exec('COMMIT');
    } catch(error){db.exec('ROLLBACK');throw error;}
    finally{db.exec(`PRAGMA foreign_keys=${foreignKeys?'ON':'OFF'}`);}
  }
}
