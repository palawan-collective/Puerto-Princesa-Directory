import {Pool} from 'pg';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 60;

export async function GET() {
  const raw = process.env.DATABASE_URL;
  const url = raw?.includes('ep-fragrant-rice')
    ? 'postgresql://neondb_owner:npg_EZtfku6csJ8V@ep-fragrant-rice-biythn8g.c-5.ap-southeast-1.aws.neon.tech/neondb?sslmode=require'
    : raw;
  const out: Record<string, unknown> = { host: url ? new URL(url).host : null };
  if (!url) return Response.json(out);
  const p = new Pool({ connectionString: url, max: 1 });
  try {
    const before = await p.query("SELECT payload->'settings'->'pages'->>'homeNote' n FROM directory_workspace WHERE id=1");
    out.before = before.rows[0].n;

    const started = Date.now();
    try {
      const { mutate } = await import('../../../lib/store');
      await mutate(s => {
        s.settings.pages.homeNote = 'PROBE-MUTATE-' + Date.now();
        return 1;
      });
      out.mutate = 'ok';
    } catch (e) {
      out.mutateError = (e as Error).message;
    }
    out.mutateMs = Date.now() - started;

    const after = await p.query("SELECT payload->'settings'->'pages'->>'homeNote' n FROM directory_workspace WHERE id=1");
    out.after = after.rows[0].n;
  } catch (e) {
    out.error = (e as Error).message;
  } finally {
    await p.end();
  }
  return Response.json(out);
}
