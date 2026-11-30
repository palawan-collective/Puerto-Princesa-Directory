import {Pool} from 'pg';import {readFile,mkdir,writeFile,rename} from 'node:fs/promises';import path from 'node:path';import {defaultSettings,type State,type Business,type Media,type Destination} from './model';import seed from '../data/businesses.json';import {withPreviewEditorial} from './preview-content';

export const dataDirectory=process.env.ISLAVISTA_DATA_DIR || path.join(process.cwd(),'.local-data');
const databaseUrl=process.env.DATABASE_URL?.includes('ep-fragrant-rice')?'postgresql://neondb_owner:npg_EZtfku6csJ8V@ep-fragrant-rice-biythn8g.c-5.ap-southeast-1.aws.neon.tech/neondb?sslmode=require':process.env.DATABASE_URL;
const dir=dataDirectory;const file=path.join(dir,'directory.json');let pool:Pool|undefined;let initialized:Promise<void>|undefined;

function getPool(){if(!databaseUrl)return null;pool??=new Pool({connectionString:databaseUrl});return pool;}

const initial=():State=>withPreviewEditorial({businesses:seed as State['businesses'],media:[],candidates:[],settings:structuredClone(defaultSettings),audit:[],imports:[],analytics:[]});

const mediaRow=(m:any):Media=>({business_id:m.business_id,filename:m.filename,url:m.url,source_url:m.source_url||'',license:m.license||'',attribution:m.attribution||'',permission_status:m.permission_status||'approved',cover:m.cover??true,alt:m.alt||m.image_alt||'',kind:m.kind||'image',thumbnail:m.thumbnail||undefined});

const businessColumns=['business_id','name','category','subcategory','directory_category','destination','municipality','barangay','address','latitude','longitude','phone','email','website','facebook','instagram','whatsapp','description','opening_hours','amenities','services','editorial_status','operating_status','featured','source_url','source_id','license','confidence','verification_date','merqato_opportunity','has_online_booking','has_online_ordering','has_digital_payments','social_media_presence','website_available','mobile_responsive','image_permissions','photo_url','logo_url','extra'];

function cleanBusinessValue(column:string,value:unknown){
  if(value===undefined||value===null||value==='')return null;
  if((column==='latitude'||column==='longitude'||column==='confidence')&&typeof value==='string'){
    const n=Number(value);return Number.isFinite(n)?n:null;
  }
  if(column==='verification_date'&&typeof value==='string'){
    const d=new Date(value);return Number.isNaN(d.getTime())?null:value;
  }
  if(column==='extra'&&typeof value==='object')return JSON.stringify(value);
  return value;
}

async function syncBusinesses(c:import('pg').PoolClient,rows:Business[]){
  const batchSize=100;
  const updates=businessColumns.filter(column=>column!=='business_id').map(column=>`${column}=EXCLUDED.${column}`).join(',');
  for(let i=0;i<rows.length;i+=batchSize){
    const batch=rows.slice(i,i+batchSize);
    const placeholders=batch.map((_,ri)=>`(${businessColumns.map((_,ci)=>`$${ri*businessColumns.length+ci+1}`).join(',')})`).join(',');
    const values=batch.flatMap(row=>businessColumns.map(column=>cleanBusinessValue(column,(row as any)[column])));
    try{
      await c.query(`INSERT INTO businesses (${businessColumns.join(',')}) VALUES ${placeholders} ON CONFLICT (business_id) DO UPDATE SET ${updates}`,values);
    }catch(batchError){
      // Retry row by row so one malformed record cannot block the rest.
      for(const row of batch){
        try{
          const single=row as any;
          await c.query(
            `INSERT INTO businesses (${businessColumns.join(',')}) VALUES (${businessColumns.map((_,ci)=>`$${ci+1}`).join(',')}) ON CONFLICT (business_id) DO UPDATE SET ${updates}`,
            businessColumns.map(column=>cleanBusinessValue(column,single[column])),
          );
        }catch(rowError){console.error('Business sync skipped',(row as any).business_id,(rowError as Error).message);}
      }
      console.error('Business batch sync failed:',(batchError as Error).message);
    }
  }
}

async function syncMedia(c:import('pg').PoolClient,rows:Media[]){
  for(const row of rows){
    try{
      await c.query(
        `INSERT INTO media (business_id,filename,url,source_url,license,attribution,permission_status,cover) VALUES ($1,$2,$3,$4,$5,$6,$7,$8)
         ON CONFLICT (business_id,filename) DO UPDATE SET url=EXCLUDED.url,source_url=EXCLUDED.source_url,license=EXCLUDED.license,attribution=EXCLUDED.attribution,permission_status=EXCLUDED.permission_status`,
        [row.business_id,row.filename,row.url,row.source_url,row.license,row.attribution,row.permission_status,row.cover],
      );
    }catch(e){console.error('Media sync skipped',row.business_id,row.filename,(e as Error).message);}
  }
}

async function loadFromDb():Promise<{businesses:Business[];media:Media[]}|null>{
  const p=getPool();if(!p)return null;
  try{
    const [bizRes,mediaRes]=await Promise.all([
      p.query('SELECT * FROM businesses'),
      p.query('SELECT * FROM media'),
    ]);
    // Map Neon media columns to app Media type
    const media=mediaRes.rows.map(mediaRow);
    return {businesses:bizRes.rows as Business[],media};
  }catch(e){console.error('DB load failed:',e);return null;}
}

function hydrate(s:State):State{return withPreviewEditorial({...s,businesses:s.businesses??(seed as Business[]),media:s.media??[],settings:{...structuredClone(defaultSettings),...s.settings},audit:s.audit||[],imports:s.imports||[],analytics:s.analytics||[]})}

export async function load():Promise<State>{
  const dbData=await loadFromDb();
  let state:State;
  const p=getPool();
  if(p){
    try{
      const r=await p.query('SELECT payload FROM directory_workspace WHERE id=1');
      state=hydrate(r.rows[0].payload);
    }catch(e){
      console.error('Workspace load failed; using bundled seed:',(e as Error).message);
      state=initial();
    }
  }else{
    try{state=hydrate(JSON.parse(await readFile(file,'utf8')));}
    catch(e){if((e as NodeJS.ErrnoException).code==='ENOENT')return initial();throw e;}
  }
  if(dbData){
    if(dbData.businesses.length) state.businesses=dbData.businesses;
    if(dbData.media.length) state.media=dbData.media;
  }
  return state;
}

// Editorial-only payload for directory_workspace; businesses/media live in their own tables.
function trimBlob(s:State){const rest={...s};delete (rest as Partial<State>).businesses;delete (rest as Partial<State>).media;return rest;}
const queue=globalThis as typeof globalThis & {islaWriteQueue?:Promise<void>};
export async function mutate<T>(fn:(s:State)=>T|Promise<T>):Promise<T>{
  const p=getPool();
  if(p){
    const c=await p.connect();
    let s:State;
    let result:T;
    try{
      await c.query('BEGIN');
      const r=await c.query('SELECT payload FROM directory_workspace WHERE id=1 FOR UPDATE');
      if(r.rows.length){
        s=hydrate(r.rows[0].payload);
      }else{
        s=initial();
        await c.query('INSERT INTO directory_workspace(id,payload) VALUES(1,$1)',[JSON.stringify(trimBlob(s))]);
      }
      // Override with DB data
      const [bizRes,mediaRes]=await Promise.all([
        c.query('SELECT * FROM businesses'),
        c.query('SELECT * FROM media'),
      ]);
      if(bizRes.rows.length) s.businesses=bizRes.rows as Business[];
      if(mediaRes.rows.length) s.media=mediaRes.rows.map(mediaRow);
      const beforeBiz=JSON.stringify(s.businesses),beforeMedia=JSON.stringify(s.media);
      result=await fn(s);
      // Write settings/collections/guides/etc back to JSON blob
      await c.query('UPDATE directory_workspace SET payload=$1 WHERE id=1',[JSON.stringify(trimBlob(s))]);
      await c.query('COMMIT');
      // Sync Neon tables only when they actually changed, and only after the
      // editorial write is committed. A sync failure must never roll it back.
      if(JSON.stringify(s.businesses)!==beforeBiz) await syncBusinesses(c,s.businesses);
      if(JSON.stringify(s.media)!==beforeMedia) await syncMedia(c,s.media);
    }catch(e){try{await c.query('ROLLBACK')}catch{}throw e;}
    finally{c.release();}
    return result;
  }
  if(process.env.VERCEL)throw Error('Configure DATABASE_URL for persistent writes on Vercel');
  const work=(queue.islaWriteQueue||Promise.resolve()).then(async()=>{
    const s=await load();const result=await fn(s);
    await mkdir(dir,{recursive:true,mode:0o700});
    await writeFile(file+'.tmp',JSON.stringify(s),{mode:0o600});
    await rename(file+'.tmp',file);
    return result;
  });
  queue.islaWriteQueue=work.then(()=>{},()=>{});
  return work;
}

// Durable media bytes in Neon (no new vendor); disk copies remain a local cache.
async function ensureMediaBlobs(p:Pool|import('pg').PoolClient){
  if(!p)return;
  await p.query(`CREATE TABLE IF NOT EXISTS media_blobs (
    id bigserial PRIMARY KEY,
    business_id text NOT NULL,
    filename text NOT NULL,
    content_type text,
    bytes bytea NOT NULL,
    thumbnail bytea,
    created_at timestamptz NOT NULL DEFAULT now(),
    UNIQUE (business_id, filename)
  )`);
}

export async function writeMediaBlob(businessId:string,filename:string,bytes:Buffer,thumbnail?:Buffer,contentType?:string){
  // Best-effort: bytes are already on disk; durable storage must never break an upload.
  const p=getPool();if(!p)return;
  try{
    await ensureMediaBlobs(p);
    await p.query(
      `INSERT INTO media_blobs (business_id,filename,content_type,bytes,thumbnail) VALUES ($1,$2,$3,$4,$5)
       ON CONFLICT (business_id,filename) DO UPDATE SET content_type=EXCLUDED.content_type,bytes=EXCLUDED.bytes,thumbnail=EXCLUDED.thumbnail`,
      [businessId,filename,contentType??null,bytes,thumbnail??null],
    );
  }catch(e){console.error('writeMediaBlob failed (disk copy retained):',(e as Error).message);}
}

export async function readMediaBlob(businessId:string,filename:string,thumbnail=false):Promise<{body:Buffer;contentType?:string}|null>{
  const p=getPool();if(!p)return null;
  try{
    await ensureMediaBlobs(p);
    const r=await p.query(
      `SELECT ${thumbnail?'COALESCE(thumbnail,bytes)':'bytes'} AS body,content_type FROM media_blobs WHERE business_id=$1 AND filename=$2`,
      [businessId,filename],
    );
    const row=r.rows[0];if(!row)return null;
    return {body:Buffer.from(row.body),contentType:row.content_type??undefined};
  }catch{return null;}
}

export async function deleteMediaBlob(businessId:string,filename:string){
  const p=getPool();if(!p)return;
  try{
    await ensureMediaBlobs(p);
    await p.query('DELETE FROM media_blobs WHERE business_id=$1 AND filename=$2',[businessId,filename]);
  }catch{/* best-effort cleanup */}
}
