export const STYLE_VERSION = 2;
export const EDITORIAL_REVISION = 3;
// From December 2026 Bondnote is a weekly desk note with the same evidence ledger.
// A weekly entry covers at least five topics, one note each, so a week's note is not
// thinner than one daily briefing used to be. Daily entries keep the five-note contract.
export const WEEKLY_STYLE_VERSION = 3;
export const WEEKLY_MIN_NOTES = 5;
export const WEEKLY_MAX_NOTES = 10;
export const WEEKLY_EDITORIAL_REVISION = 4;
export const isWeekly = entry => entry?.styleVersion === WEEKLY_STYLE_VERSION;
// The existing archive was restyled on this date; later notes require primary evidence.
export const ARCHIVE_CUTOFF = '2026-10-04';
export const stripFacts = text => String(text || '').replace(/<!--\s*F\d+(?:\s+F\d+)*\s*-->/g, '').trim();
const normalized = text => String(text || '').replace(/\s+/g, ' ').trim();
const refs = text => [...String(text).matchAll(/<!--\s*(F\d+(?:\s+F\d+)*)\s*-->/g)].flatMap(m => m[1].split(/\s+/));

// English month names in primary passages support the same Korean numeric dates.
// The 1 in the metric name macro-F1 is an identifier, not a reported magnitude.
// Abbreviated month-day anchors such as "Oct. 30" likewise support "10월 30일".
const numericTokens = text => {
 const months=['January','February','March','April','May','June','July','August','September','October','November','December'];
 const short=['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sept?','Oct','Nov','Dec'];
 const expanded=String(text).replace(/\bmacro-F1\b/gi,'macro-F').replace(new RegExp('\\b('+months.join('|')+')\\s+(\\d{4})\\b','g'),(_,month,year)=>String(months.indexOf(month)+1)+' '+year)
  .replace(new RegExp('\\b('+short.join('|')+')\\.\\s+(\\d{1,2})\\b','g'),(_,month,day)=>String(short.findIndex(m=>new RegExp('^'+m+'$').test(month))+1)+' '+day);
 return expanded.match(/\d+(?:[,.]\d+)*/g)||[];
};

// Ignore tracking and fragment variants while retaining the original first URL.
const publicationKey=value=>{
 const url=new URL(value);url.hash='';
 for(const key of [...url.searchParams.keys()])if(/^utm_/i.test(key)||['gclid','fbclid'].includes(key))url.searchParams.delete(key);
 url.searchParams.sort();return url.href;
};

export function sourceLinks(source) {
 const links = [...(source.links || [])];
 for (const match of source.body.matchAll(/https?:\/\/[^\s<>)]+/g)) {
  const url = match[0].replace(/[),.;]+$/, '');
  if (!links.some(l => l.url === url)) links.push({url, label: 'Read the source'});
 }
 const seen = new Set();
 return links.filter(link => {
  const url = new URL(link.url);
  if (!['http:', 'https:'].includes(url.protocol)) throw new Error('Unsafe source URL');
  const key = publicationKey(link.url);
  if (seen.has(key)) return false;
  seen.add(key);
  return true;
 });
}

// Validate the manuscript before either publisher accepts it. Archive evidence
// is deliberately distinct from a passage re-read in the primary publication.
export function validateEditorial(briefing, entry) {
  const fail = message => { throw new Error(`${briefing.date}: ${message}`); };
  if (isWeekly(entry)) {
    if (briefing.articles.length < WEEKLY_MIN_NOTES || briefing.articles.length > WEEKLY_MAX_NOTES) fail(`a weekly entry holds ${WEEKLY_MIN_NOTES} to ${WEEKLY_MAX_NOTES} notes`);
    if (entry.editorialRevision !== WEEKLY_EDITORIAL_REVISION) fail('weekly editorial revision 4 required');
  } else {
    if (briefing.articles.length !== 5) fail('exactly five research notes required');
    if (entry?.styleVersion !== STYLE_VERSION) fail('paper-report editorial version 2 required');
    if (entry.editorialRevision !== EDITORIAL_REVISION) fail('clear research editorial revision 3 required');
  }
  for (const key of ['title', 'intro', 'closing']) if (!entry[key]?.trim()) fail(`${key} missing`);
  if (!Array.isArray(entry.headings) || entry.headings.length !== briefing.articles.length) fail('heading count mismatch');
  if (!Array.isArray(entry.notes) || entry.notes.length !== briefing.articles.length) fail('note count mismatch');
  const ids = new Set();
  const quotedWords = new Map();
  entry.notes.forEach((note, i) => {
    const source = briefing.articles[i];
    if (note.id !== source.id || ids.has(note.id)) fail(`note order or ID mismatch: ${note.id}`);
    ids.add(note.id);
    if (!entry.headings[i]?.trim() || !note.question?.trim() || !note.idea?.trim() || !note.caveat?.trim()) fail(`incomplete note: ${note.id}`);
    if (!note.summary?.trim() || stripFacts(note.summary).length < 80) fail(`standalone summary missing: ${note.id}`);
    if (!Array.isArray(note.parts) || note.parts.length < 3 || note.parts.some(p => !p?.trim())) fail(`manuscript missing: ${note.id}`);
    if (stripFacts(note.parts.join(' ')).length < 350) fail(`research explanation too thin: ${note.id}`);
    if (note.parts.some(p=>normalized(stripFacts(p))===normalized(stripFacts(note.summary)))) fail(`summary repeats the manuscript: ${note.id}`);
    if (note.parts.some(p=>p.includes('기존 브리핑의 해당 대목은 다음과 같이 서술되어 있다'))) fail(`quoted archive padding: ${note.id}`);
    if (!Array.isArray(note.facts) || !note.facts.length) fail(`evidence ledger missing: ${note.id}`);
    const factIds = new Set();
    note.facts.forEach(f => {
      if (!/^F\d+$/.test(f.id) || factIds.has(f.id)) fail(`duplicate or invalid fact: ${note.id}/${f.id}`);
      factIds.add(f.id);
      if (!f.statement?.trim() || !f.quote?.trim() || !f.location?.trim()) fail(`incomplete evidence: ${note.id}/${f.id}`);
      if (!sourceLinks(source).some(l => publicationKey(l.url) === publicationKey(f.url)) && !(f.verification === 'archive' && !sourceLinks(source).length && f.url === `https://changjinhan.github.io/bondnote/${briefing.date}/#original`)) fail(`evidence URL not in source record: ${note.id}/${f.id}`);
      if (briefing.date > ARCHIVE_CUTOFF && f.verification !== 'primary') fail(`new notes require primary evidence: ${note.id}/${f.id}`);
      if (briefing.date > ARCHIVE_CUTOFF && f.verification === 'primary') {
       const key=publicationKey(f.url);
       const words=(quotedWords.get(key)||0)+f.quote.trim().split(/\s+/).length;
       quotedWords.set(key,words);
       if(words>25) fail(`new primary quotation budget exceeded: ${note.id}/${f.id}`);
      }
      if (!['archive', 'primary'].includes(f.verification)) fail(`invalid verification: ${note.id}/${f.id}`);
      if (f.verification === 'primary' && normalized(f.statement) === normalized(f.quote)) fail(`primary passage repeats the claim: ${note.id}/${f.id}`);
      if (f.verification === 'archive' && !normalized(source.body + '\n' + source.summary).includes(normalized(f.quote))) fail(`archive quote does not occur in original: ${note.id}/${f.id}`);
    });
    [note.summary, ...note.parts].forEach((part, j) => {
      const cited = refs(part);
      if (!cited.length || cited.some(id => !factIds.has(id))) fail(`untracked claim: ${note.id}/part ${j + 1}`);
      if (/\[[^\]]+\]\(https?:\/\/[^\s)]+\)|https?:\/\/\S+/.test(part)) fail(`use the unique source list, not repeated manuscript links: ${note.id}/part ${j + 1}`);
      const prose = stripFacts(part).replace(/\[[^\]]*\]\([^)]*\)/g, '').replace(/https?:\/\/\S+/g, '');
      const evidence = cited.map(id => note.facts.find(f => f.id === id).quote).join(' ');
      for (const token of numericTokens(prose)) {
        if (!numericTokens(evidence).includes(token)) fail(`untracked number ${token}: ${note.id}/part ${j + 1}`);
      }
    });
  });
}

export function buildPosts(data, editorial) {
  return data.briefings.map(briefing => {
    const entry = editorial[briefing.date];
    validateEditorial(briefing, entry);
    const articles = briefing.articles.map((source, i) => {
      const note = entry.notes[i];
      return {id: source.id, heading: entry.headings[i], originalTitle: source.title,
        question: note.question, summary: note.summary, paragraphs: note.parts, implications: [note.idea],
        caveats: [note.caveat], facts: note.facts, links: sourceLinks(source).length ? sourceLinks(source) : [{url: `https://changjinhan.github.io/bondnote/${briefing.date}/#original`, label: 'Archive record · original source URL unavailable'}], tags: source.tags};
    });
    const text = [entry.intro, entry.closing, ...articles.flatMap(a => [a.summary, ...a.paragraphs, ...a.implications, ...a.caveats])].join('');
    return {id: briefing.id, date: briefing.date, format: isWeekly(entry) ? 'weekly' : 'daily', styleVersion: entry.styleVersion, editorialRevision: entry.editorialRevision, title: entry.title,
      intro: entry.intro, closing: entry.closing, edited: true, articles,
      sourceIds: articles.map(a => a.id), readMinutes: Math.max(3, Math.ceil(stripFacts(text).length / 550))};
  }).sort((a, b) => b.date.localeCompare(a.date));
}
