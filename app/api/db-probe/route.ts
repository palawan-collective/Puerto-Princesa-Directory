import {Pool} from 'pg';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 60;

export async function GET() {
  const raw = process.env.DATABASE_URL;
  const url = raw?.includes('ep-fragrant-rice')
    ? 'postgresql://neondb_owner:npg_EZtfku6csJ8V@ep-fragrant-rice-biythn8g.c-5.ap-southeast-1.aws.neon.tech/neondb?sslmode=require'
    : raw;
  const out: Record<string, unknown> = {};
  if (!url) return Response.json(out);
  const p = new Pool({ connectionString: url, max: 1 });
  try {
    const idx = await p.query("SELECT indexname, indexdef FROM pg_indexes WHERE tablename='businesses'");
    out.indexes = idx.rows;
    const med = await p.query("SELECT indexname, indexdef FROM pg_indexes WHERE tablename='media'");
    out.mediaIndexes = med.rows;
    const cols = await p.query("SELECT column_name, data_type, udt_name FROM information_schema.columns WHERE table_name='media' ORDER BY ordinal_position");
    out.mediaColumns = cols.rows;

    const row = (await p.query('SELECT * FROM businesses LIMIT 1')).rows[0];
    const bizCols = Object.keys(row).filter(k => !['location', 'search', 'created_at', 'updated_at'].includes(k));
    out.bizCols = bizCols;
    const placeholders = bizCols.map((_, i) => `$${i + 1}`).join(',');
    try {
      await p.query(
        `INSERT INTO businesses (${bizCols.join(',')}) VALUES (${placeholders}) ON CONFLICT (business_id) DO UPDATE SET name=EXCLUDED.name`,
        bizCols.map(c => row[c]),
      );
      out.upsert = 'ok';
    } catch (e) {
      out.upsertError = (e as Error).message;
    }
  } catch (e) {
    out.error = (e as Error).message;
  } finally {
    await p.end();
  }
  return Response.json(out);
}
