// Reads one Notion page and returns its name and dates. The Notion token stays on the server.
module.exports = async function handler(req, res) {
  const id = String((req.query && req.query.page) || '').replace(/-/g, '');
  if (!/^[0-9a-f]{32}$/i.test(id)) return res.status(400).json({ error: 'Invalid Notion page id.' });
  const token = process.env.NOTION_TOKEN;
  if (!token) return res.status(500).json({ error: 'The Notion token is not set on the server.' });
  try {
    const r = await fetch('https://api.notion.com/v1/pages/' + id, {
      headers: { Authorization: 'Bearer ' + token, 'Notion-Version': '2022-06-28' }
    });
    if (!r.ok) {
      const msg = r.status === 404
        ? 'Notion cannot see this page. Share its database with the Countdown clocks connection.'
        : 'Notion returned an error (' + r.status + ').';
      return res.status(r.status === 404 ? 404 : 502).json({ error: msg });
    }
    const page = await r.json();
    const props = page.properties || {};
    const list = Object.entries(props);
    const titleProp = list.find(([, p]) => p.type === 'title');
    const name = titleProp ? titleProp[1].title.map(t => t.plain_text).join('') : '';
    const byName = n => { const e = list.find(([k, p]) => k.trim().toLowerCase() === n && p.type === 'date'); return e ? e[1].date : null; };
    let start = byName('start date'), end = byName('end date');
    let sd = start && start.start, ed = end && end.start;
    if (!sd || !ed) {            // fall back to a single date range property
      const range = list.map(([, p]) => p).find(p => p.type === 'date' && p.date && p.date.start && p.date.end);
      if (range) { sd = range.date.start; ed = range.date.end; }
    }
    const clock = props.Clock && props.Clock.type === 'checkbox' ? props.Clock.checkbox : null;
    res.setHeader('Cache-Control', 's-maxage=30, stale-while-revalidate=60');
    return res.status(200).json({ name, start: sd || null, end: ed || null, clock });
  } catch (e) {
    return res.status(502).json({ error: 'Could not reach Notion.' });
  }
};
