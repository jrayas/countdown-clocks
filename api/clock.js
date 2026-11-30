// Reads Notion and returns clock data. The Notion token stays on the server.
//   /api/clock?page=<page id>  -> one row: { name, start, end, clock }
//   /api/clock?db=<database id> -> every row with Clock ticked: { clocks: [{ id, name, start, end }] }
const HEX = /^[0-9a-f]{32}$/i;

function read(page) {
  const props = page.properties || {};
  const list = Object.entries(props);
  const titleProp = list.find(([, p]) => p.type === 'title');
  const name = titleProp ? titleProp[1].title.map(t => t.plain_text).join('') : '';
  const byName = n => { const e = list.find(([k, p]) => k.trim().toLowerCase() === n && p.type === 'date'); return e ? e[1].date : null; };
  const s = byName('start date'), e = byName('end date');
  let start = s && s.start, end = e && e.start;
  if (!start || !end) {   // fall back to a single date range property
    const range = list.map(([, p]) => p).find(p => p.type === 'date' && p.date && p.date.start && p.date.end);
    if (range) { start = range.date.start; end = range.date.end; }
  }
  const clock = props.Clock && props.Clock.type === 'checkbox' ? props.Clock.checkbox : null;
  return { id: String(page.id || '').replace(/-/g, ''), name, start: start || null, end: end || null, clock };
}

module.exports = async function handler(req, res) {
  const q = req.query || {};
  const token = process.env.NOTION_TOKEN;
  if (!token) return res.status(500).json({ error: 'The Notion token is not set on the server.' });
  const headers = { Authorization: 'Bearer ' + token, 'Notion-Version': '2022-06-28', 'Content-Type': 'application/json' };
  const fail = (r, what) => res.status(r.status === 404 ? 404 : 502).json({
    error: r.status === 404
      ? 'Notion cannot see this ' + what + '. Share its database with the Countdown clocks connection.'
      : 'Notion returned an error (' + r.status + ').'
  });
  try {
    const db = String(q.db || '').replace(/-/g, '');
    if (db) {
      if (!HEX.test(db)) return res.status(400).json({ error: 'Invalid Notion database id.' });
      const r = await fetch('https://api.notion.com/v1/databases/' + db + '/query', {
        method: 'POST', headers,
        body: JSON.stringify({ filter: { property: 'Clock', checkbox: { equals: true } }, page_size: 50 })
      });
      if (!r.ok) return fail(r, 'database');
      const data = await r.json();
      const clocks = (data.results || []).map(read).filter(c => c.start && c.end)
        .map(({ id, name, start, end }) => ({ id, name, start, end }))
        .sort((a, b) => String(a.end).localeCompare(String(b.end)));
      res.setHeader('Cache-Control', 's-maxage=30, stale-while-revalidate=60');
      return res.status(200).json({ clocks });
    }
    const id = String(q.page || '').replace(/-/g, '');
    if (!HEX.test(id)) return res.status(400).json({ error: 'Invalid Notion page id.' });
    const r = await fetch('https://api.notion.com/v1/pages/' + id, { headers });
    if (!r.ok) return fail(r, 'page');
    const c = read(await r.json());
    res.setHeader('Cache-Control', 's-maxage=30, stale-while-revalidate=60');
    return res.status(200).json({ name: c.name, start: c.start, end: c.end, clock: c.clock });
  } catch (e) {
    return res.status(502).json({ error: 'Could not reach Notion.' });
  }
};
