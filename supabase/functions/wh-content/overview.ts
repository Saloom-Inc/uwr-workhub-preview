// Finds course details in the text of an overview file. Plain rules, no AI, so it costs nothing to run.
// It only reports what is written under a clear heading; anything it is unsure about is left for a person.
const HEAD: [string, RegExp][] = [
  ['outcomes', /^(expected |key |course |student |main )?(learning )?(outcomes?|objectives?|goals?|take ?aways?|learnings?)( of (the|this) course)?$|^(course|learning) (outcomes?|objectives?|goals?)|^what (will )?(you|students?|kids|children|they|learners?|your child)( will|'ll| can)? (be )?learn(ing)?|^(students?|you|learners?|by the end).{0,40}(will (learn|be able to)|able to)$|^skills? (gained|covered|developed|learn(ed|t)?|acquired|you.*)$|^(topics?|concepts?)( covered| learn(ed|t)?)?$/i],
  ['builds', /^what (will )?(you|students?|kids|children|they|learners?|your child)( will|'ll| can)? (build|make|create)|^(a )?(glimpse|squint) of (the )?(\w+ )?projects?$|^(sample |student |course |final |hands[- ]on |fun |list of )*(projects?|builds?|activities)( list| covered| included| overview| ideas| they.*| you.*)?$/i],
  ['audience', /^(target )?(age( group| range)?s?|audience|grades?|who (is it|is this|can|should).*|eligibility|suitable for)$/i],
  ['duration', /^(course )?(duration|length)$/i],
  ['', /^(skills? achieved|competition relevance|here is your reward.*|what will (the )?(students?|you) gain|you(r|'re)? are now one step closer.*|mode of .*|pre-?requisites?|requirements?|(course )?(fees?|price|cost|pricing)|contact( us)?|schedule|timings?|materials?( required)?|(software|hardware|tools?|kits?|platforms?)( (used|required|needed|and .*))?|assessments?|certificat(e|ion)s?|about( us| the course| .*)?|(course )?(overview|introduction|description|content|outline|structure|curriculum|syllabus|modules?)|why .*|next steps?|thank ?(you|s).*|q ?(&|and) ?a|faqs?|benefits.*|methodology|references?|agenda|day \d+.*|week \d+.*|module \d+.*|(session|lesson|class) \d+.*)$/i],
]
const clean = (l: string) => l.replace(/[\u000b\t\u00a0]+/g, ' ').replace(/^[\s\-–—•●▪■◦○*✓✔➢➤►→·❖]+/, '').replace(/^\(?\d{1,2}[.)]\s+/, '').replace(/\s+/g, ' ').trim()
const headingOf = (l: string) => {
  const t = l.replace(/[’‘]/g, "'").replace(/[:?!.\-–\s]+$/, '')
  if (!t || t.split(' ').length > 14) return null
  return HEAD.find(([, re]) => re.test(t)) ?? null
}
// Footers, notes to whoever makes the slides, and scraps of the assessment table.
const NOISE = /©|www\.|^replace pictures|^categori[sz]e skills|^key skills students will gain|^and many more|^(concept and|project based|concept and project based|midway|implementation|development|coding|building)$/i
/** Lines cut in two by the page width become one again. */
const joinCut = (lines: string[]) => lines.reduce<string[]>((out, l) => {
  const last = out[out.length - 1]
  if (last && /^[a-z]/.test(l) && last.length > 30 && !/[.:;!?]$/.test(last) && !headingOf(last) && !headingOf(l)) out[out.length - 1] = `${last} ${l}`
  else out.push(l)
  return out
}, [])
const unique = (a: string[]) => a.filter((x, i) => a.findIndex((y) => y.toLowerCase() === x.toLowerCase()) === i)

export function readOverview(text: string) {
  const lines = joinCut(text.split(/[\r\n\f\u000b]+/).map(clean).filter((l) => l && !/^(page )?\d{1,3}$/.test(l) && !/^(https?:|www\.)/i.test(l) && !NOISE.test(l)))
  const found: Record<string, string[]> = { outcomes: [], builds: [], audience: [], duration: [] }
  let now = ''
  for (const l of lines) {
    // "Duration: 12 weeks" on one line.
    const cut = l.match(/^([^:]{3,45}):\s*(\S.*)$/)
    const inline = cut && headingOf(cut[1])
    if (inline) {
      now = inline[0]
      if (now) found[now].push(...((now === 'outcomes' || now === 'builds') && !/\.$/.test(cut![2]) ? cut![2].split(/\s*[;,]\s*/) : [cut![2]]))
      continue
    }
    const h = headingOf(l)
    if (h) { now = h[0]; continue }
    if (now && l.length >= 3 && l.length <= 400) found[now].push(l)
  }
  const list = (k: string) => unique(found[k].map((x) => x.replace(/[;,]$/, '').trim()).filter((x) => x.length >= 3)).slice(0, 12)
  const all = lines.join('\n')
  let builds = list('builds')
  if (!builds.length) {
    // No list of projects: the session titles say what happens in class.
    builds = unique([...all.matchAll(/^(?:session|lesson|class)\s*(?:no\.?\s*)?\d+\s*[:\-–.]\s*(.{4,90})$/gim)].map((m) => m[1].replace(/^\d+\s*:\s*/, '').trim())).slice(0, 15)
  }
  const age = all.match(/\bage[sd]?(?: group| range)?\s*[:\-–]?\s*(\d{1,2})\s*(?:-|–|to)\s*(\d{1,2})\b/i) ?? all.match(/\b(\d{1,2})\s*(?:-|–|to)\s*(\d{1,2})\s*(?:years?|yrs?)(?: old)?\b/i)
  const agePlus = all.match(/\bage[sd]?(?: group| range)?\s*[:\-–]?\s*(\d{1,2})\s*(?:\+|and (?:above|up))/i)
  const okAge = (n: string) => Number(n) >= 3 && Number(n) <= 18
  const audience = age && okAge(age[1]) && okAge(age[2]) ? `Ages ${age[1]} to ${age[2]}` : agePlus && okAge(agePlus[1]) ? `Ages ${agePlus[1]} and up`
    : found.audience[0] && found.audience[0].length <= 120 ? found.audience[0] : ''
  const duration = found.duration[0] && /\d/.test(found.duration[0]) && found.duration[0].length <= 120 ? found.duration[0] : ''
  // Only a total, such as "12 sessions"; "2 sessions a week" is not one.
  const counts = [...`${duration}\n${all}`.matchAll(/\b(\d{1,3})\s*(?:sessions|classes|lessons)\b(?!\s*(?:a|per|every|each|\/)\s*(?:week|day|month)?)/gi)].map((m) => Number(m[1])).filter((n) => n >= 3 && n <= 120)
  return { audience, duration, sessions: new Set(counts).size === 1 ? counts[0] : 0, outcomes: list('outcomes').join('\n'), builds: builds.join('\n') }
}

/** The words of a PowerPoint or Word file, from its slide or document XML. */
export function officeText(xml: string) {
  const say = (s: string) => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n))).replace(/&amp;/g, '&')
  return xml.split(/<\/[aw]:p>|<[aw]:br\s*\/>/).map((p) => say([...p.matchAll(/<[aw]:t(?:\s[^>]*)?>([^<]*)<\/[aw]:t>/g)].map((m) => m[1]).join(''))).filter((l) => l.trim()).join('\n')
}
