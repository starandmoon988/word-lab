function cleanYoudaoGloss(raw) {
  if (!raw || typeof raw !== 'string') return { pos: '', zh: '' };
  let s = raw.trim().replace(/．/g, '.');
  let pos = '';
  const m = s.match(/^(?<p>(?:phr\.?\s*v|n\.pl|vt|vi|adj|adv|prep|pron|conj|interj|int|det|art|num|aux|v|n)\.?(?:\s*[,/&]\s*(?:phr\.?\s*v|n\.pl|vt|vi|adj|adv|prep|pron|conj|interj|int|det|art|num|aux|v|n)\.?)*)[\s.]*(?<rest>.+)$/i);
  if (m && m.groups) {
    pos = m.groups.p.trim()
      .replace(/\bvt\b/gi, 'v')
      .replace(/\bvi\b/gi, 'v')
      .replace(/\bint\./gi, 'interj.')
      .replace(/\s+/g, '');
    s = m.groups.rest.trim();
  }
  s = s.replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim();
  const parts = s.split(/[；;]/).map(x => x.trim()).filter(Boolean);
  let top = parts.slice(0, 3).join('；');
  if (top.length > 48) top = parts.slice(0, 2).join('；');
  return { pos, zh: top };
}

async function fetchJson(url, timeoutMs = 5000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const resp = await fetch(url, {
      signal: controller.signal,
      headers: { 'User-Agent': 'Mozilla/5.0 (compatible; WordLab/1.0)' }
    });
    if (!resp.ok) return null;
    return await resp.json();
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

async function resolveYoudaoSuggest(word) {
  const url = 'https://dict.youdao.com/suggest?num=1&doctype=json&q=' + encodeURIComponent(word);
  const j = await fetchJson(url, 3500);
  const exp = j?.data?.entries?.[0]?.explain;
  if (!exp) return null;
  return cleanYoudaoGloss(exp);
}

async function resolveDictEntry(word) {
  const w = String(word || '').trim().toLowerCase();
  if (!w) return null;

  const zhParts = [];
  const posList = [];
  let phonetic = '';
  let example = '';
  let cnExample = '';
  let enDef = '';
  let audioUrl = '';
  const youdaoSyns = new Map();
  const synCandidates = [];

  const dictsParam = JSON.stringify({ count: 3, dicts: [['ec', 'syno', 'blng_sents_part']] });
  const ydUrl = `https://dict.youdao.com/jsonapi?q=${encodeURIComponent(w)}&dicts=${encodeURIComponent(dictsParam)}`;
  const daUrl = `https://api.dictionaryapi.dev/api/v2/entries/en/${encodeURIComponent(w)}`;
  const dmUrl = `https://api.datamuse.com/words?rel_syn=${encodeURIComponent(w)}&max=6`;

  const [yd, da, dm] = await Promise.all([
    fetchJson(ydUrl, 5500),
    fetchJson(daUrl, 5000),
    fetchJson(dmUrl, 4000)
  ]);

  const wObj = yd?.ec?.word?.[0];
  if (wObj) {
    if (wObj.ukphone) phonetic = '/' + String(wObj.ukphone).replace(/^\/+|\/+$/g, '') + '/';
    else if (wObj.usphone) phonetic = '/' + String(wObj.usphone).replace(/^\/+|\/+$/g, '') + '/';
    for (const t of (wObj.trs || []).slice(0, 3)) {
      const rawTr = t?.tr?.[0]?.l?.i?.[0];
      if (!rawTr) continue;
      const parsed = cleanYoudaoGloss(rawTr);
      if (parsed.pos) {
        const cleanPos = parsed.pos.replace(/\./g, '');
        if (!posList.includes(cleanPos)) posList.push(cleanPos);
      }
      if (parsed.zh) {
        zhParts.push(parsed.pos ? `${parsed.pos} ${parsed.zh}` : parsed.zh);
      }
    }
  }

  if (!zhParts.length) {
    const sug = await resolveYoudaoSuggest(w);
    if (sug?.zh) {
      if (sug.pos) posList.push(sug.pos.replace(/\./g, ''));
      zhParts.push(sug.zh);
    }
  }

  for (const sp of yd?.blng_sents_part?.['sentence-pair'] || []) {
    const se = String(sp?.sentence || '').trim();
    const st = String(sp?.['sentence-translation'] || '').trim();
    if (se && st && se.length <= 140) {
      example = se;
      cnExample = st;
      break;
    }
  }

  for (const grp of yd?.syno?.synos || []) {
    const sPos = String(grp?.syno?.pos || '').trim();
    const sTran = String(grp?.syno?.tran || '').trim();
    for (const ws of grp?.syno?.ws || []) {
      const sw = String(ws?.w || '').trim().toLowerCase();
      if (sw && sw !== w && /^[a-z][a-z\s-]{1,28}$/.test(sw)) {
        if (!youdaoSyns.has(sw)) youdaoSyns.set(sw, { pos: sPos, zh: sTran });
        if (!synCandidates.includes(sw)) synCandidates.push(sw);
      }
    }
  }

  const daEntry = Array.isArray(da) && da.length ? da[0] : null;
  if (daEntry) {
    if (!phonetic) {
      if (daEntry.phonetic) phonetic = daEntry.phonetic;
      else {
        for (const p of daEntry.phonetics || []) {
          if (p?.text) { phonetic = p.text; break; }
        }
      }
    }
    for (const p of daEntry.phonetics || []) {
      if (p?.audio && /^https:\/\//i.test(p.audio)) {
        audioUrl = p.audio;
        break;
      }
    }
    for (const m of daEntry.meanings || []) {
      for (const s of m?.synonyms || []) {
        const sw = String(s || '').trim().toLowerCase();
        if (sw && sw !== w && !synCandidates.includes(sw)) synCandidates.push(sw);
      }
      for (const d of m?.definitions || []) {
        if (!enDef && d?.definition) enDef = d.definition;
        if (!example && d?.example) example = d.example;
        for (const s of d?.synonyms || []) {
          const sw = String(s || '').trim().toLowerCase();
          if (sw && sw !== w && !synCandidates.includes(sw)) synCandidates.push(sw);
        }
      }
    }
  }

  const dmList = [];
  for (const item of dm || []) {
    const sw = String(item?.word || '').trim().toLowerCase();
    if (sw && sw !== w && /^[a-z][a-z\s-]{1,24}$/.test(sw) && !dmList.includes(sw)) dmList.push(sw);
  }
  if (dmList.length < 2) {
    const dmMl = await fetchJson(`https://api.datamuse.com/words?ml=${encodeURIComponent(w)}&max=5`, 4000);
    for (const item of dmMl || []) {
      const sw = String(item?.word || '').trim().toLowerCase();
      if (sw && sw !== w && /^[a-z][a-z\s-]{1,24}$/.test(sw) && !dmList.includes(sw)) dmList.push(sw);
    }
  }

  const orderedSyns = [];
  for (const sw of dmList) if (!orderedSyns.includes(sw)) orderedSyns.push(sw);
  for (const sw of synCandidates) if (!orderedSyns.includes(sw)) orderedSyns.push(sw);
  const finalSyns = orderedSyns.slice(0, 4);

  const synDetails = await Promise.all(finalSyns.map(async sw => {
    const sug = await resolveYoudaoSuggest(sw);
    if (sug?.zh) return { w: sw, pos: sug.pos, zh: sug.zh };
    if (youdaoSyns.has(sw)) {
      const info = youdaoSyns.get(sw);
      return { w: sw, pos: info.pos, zh: info.zh };
    }
    return { w: sw, pos: '', zh: '' };
  }));

  const zhFinal = zhParts.slice(0, 2).join(' ') || enDef || '';
  const posFinal = posList.slice(0, 2).join(',') || daEntry?.meanings?.[0]?.partOfSpeech || '';

  return {
    w,
    zh: zhFinal,
    cnDefinition: zhFinal,
    pos: posFinal,
    phonetic,
    syn: finalSyns.join(';'),
    synDetails,
    example,
    cnExample,
    definition: enDef,
    audioUrl,
    source: 'youdao+dictapi'
  };
}

export async function onRequestGet({ request }) {
  const url = new URL(request.url);
  const q = (url.searchParams.get('q') || '').trim();
  const headers = {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'public, max-age=86400',
    'Access-Control-Allow-Origin': '*'
  };
  if (!q) {
    return new Response(JSON.stringify({ error: 'missing q' }), { status: 400, headers });
  }
  const entry = await resolveDictEntry(q);
  if (!entry) {
    return new Response(JSON.stringify({ error: 'not found' }), { status: 404, headers });
  }
  return new Response(JSON.stringify(entry), { status: 200, headers });
}
