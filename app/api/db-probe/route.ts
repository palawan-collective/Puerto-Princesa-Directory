import {Pool} from 'pg';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET() {
  const raw = process.env.DATABASE_URL;
  const url = raw?.includes('ep-fragrant-rice')
    ? 'postgresql://neondb_owner:npg_EZtfku6csJ8V@ep-fragrant-rice-biythn8g.c-5.ap-southeast-1.aws.neon.tech/neondb?sslmode=require'
    : raw;
  const out: Record<string, unknown> = { hasRaw: !!raw, host: url ? new URL(url).host : null, vercel: !!process.env.VERCEL };
  if (!url) return Response.json(out);
  const p = new Pool({ connectionString: url, max: 1 });
  try {
    const info = await p.query('SELECT current_database() db, current_schema() sch, inet_server_addr()::text addr');
    out.info = info.rows[0];
    const c = await p.connect();
    try {
      await c.query('BEGIN');
      const r = await c.query('SELECT payload FROM directory_workspace WHERE id=1 FOR UPDATE');
      out.rows = r.rows.length;
      const payload = r.rows[0].payload;
      payload.settings.pages.homeNote = 'PROBE-ROUTE-' + Date.now();
      const u = await c.query('UPDATE directory_workspace SET payload=$1 WHERE id=1', [JSON.stringify(payload)]);
      out.updated = u.rowCount;
      await c.query('COMMIT');
      out.committed = true;
    } catch (e) {
      out.txError = (e as Error).message;
      try { await c.query('ROLLBACK'); } catch {}
    } finally {
      c.release();
    }
    const after = await p.query("SELECT payload->'settings'->'pages'->>'homeNote' n FROM directory_workspace WHERE id=1");
    out.after = after.rows[0].n;
  } catch (e) {
    out.error = (e as Error).message;
  } finally {
    await p.end();
  }
  return Response.json(out);
}
