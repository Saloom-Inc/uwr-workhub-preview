// Finds the answer to a question in the list of steps and topics (guideList.js). It runs in the browser and costs nothing: no AI service is used.
// Rare words count more than common ones, other words for the same thing are treated as one, and small typing mistakes are forgiven.
import { GUIDES, TOPICS } from './guideList.js'

const SAME = [
  'class session lesson classe', 'trainer teacher instructor tutor faculty', 'student child kid pupil learner children kids', 'parent mother father guardian mom dad',
  'enquiry inquiry lead prospect enquirie', 'report feedback review', 'book schedule arrange plan reserve', 'add create make new enter register insert', 'change edit update modify correct reschedule move shift',
  'delete remove erase', 'cancel postpone', 'todo task issue ticket checklist', 'see view show find check open look display', 'alert notification notify reminder remind alarm notice',
  'access permission right', 'login signin', 'logout signout', 'file document worksheet ppt slide material folder', 'photo picture image', 'print pdf download export', 'price fee cost', 'free available availability',
  'competition tournament ftc wro fll', 'post instagram reel social', 'campaign advert ads', 'meeting minute', 'assign give delegate', 'trial demo', 'person member employee staff colleague', 'phone mobile', 'send submit share', 'cannot cant couldnt',
]
const STOP = new Set('a an the i me my we us our you your it its is are am was be been do does did done can could should would will how what which when where why to of in on at for from by with and or if so then this that these those there here have has had want need please tell explain about get let not no yes any some all just also bro sir hi hey hello workhub way possible able way between reach go tomorrow robotics month monthly'.split(' '))
const stem = (w) => {
  const s = w.replace(/ies$/, 'y').replace(/(?<=.{3})(ing|ed|es|(?<!s)s)$/, '').replace(/(?<=.{3})e$/, '')
  return s.length > 4 ? s.replace(/(.)\1$/, (d, c) => ('ls'.includes(c) ? d : c)) : s
}
const canon = new Map(SAME.flatMap((g) => { const w = g.split(' ').map(stem); return w.map((x) => [x, w[0]]) }))
const plain = (text) => text.toLowerCase().replace(/[’']/g, '').replace(/to[- ]do/g, 'todo').replace(/log[- ]?in\b/g, 'login').replace(/log[- ]?out\b/g, 'logout').replace(/follow[- ]?up/g, 'followup').replace(/year[- ]?long/g, 'yearlong').replace(/after[- ]?school/g, 'afterschool')
const words = (text) => plain(text).split(/[^a-z0-9]+/).filter((w) => w && !STOP.has(w)).map(stem)
const tokens = (text) => words(text).map((w) => canon.get(w) ?? w)

const LIST = [
  ...GUIDES.map((g) => ({ ...g, strong: tokens(g.title), good: tokens(g.words.join(' ')), weak: tokens(g.steps.join(' ')) })),
  ...TOPICS.map((t) => ({ ...t, strong: tokens(t.title), good: tokens(t.ask), weak: tokens(t.text) })),
].map((d) => ({ ...d, strong: new Set(d.strong), good: new Set(d.good), weak: new Set(d.weak) }))
const seen = new Map()
for (const d of LIST) for (const t of new Set([...d.strong, ...d.good, ...d.weak])) seen.set(t, (seen.get(t) ?? 0) + 1)
const worth = (t) => Math.log(1 + LIST.length / (seen.get(t) ?? 2))
const known = [...new Set([...seen.keys(), ...canon.keys()])]

/** How many letters differ; two swapped letters count as one mistake. */
const mistakes = (a, b) => {
  const m = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)])
  for (let j = 1; j <= b.length; j++) m[0][j] = j
  for (let i = 1; i <= a.length; i++) for (let j = 1; j <= b.length; j++) {
    m[i][j] = Math.min(m[i - 1][j] + 1, m[i][j - 1] + 1, m[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1))
    if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) m[i][j] = Math.min(m[i][j], m[i - 2][j - 2] + 1)
  }
  return m[a.length][b.length]
}
const understood = (w) => {
  if (canon.has(w)) return canon.get(w)
  if (seen.has(w) || w.length < 4) return w
  const most = w.length > 7 ? 2 : 1
  const near = known.filter((k) => k[0] === w[0] && Math.abs(k.length - w.length) <= most).map((k) => [k, mistakes(w, k)]).filter(([, n]) => n <= most).sort((a, b) => a[1] - b[1])[0]?.[0]
  return near ? canon.get(near) ?? near : w
}

/** {hit, more}: the answer, or only close ones in more when nothing fits well. page is where the person is, for "what is this page". */
export function search(question, page) {
  const exact = LIST.find((d) => d.title.toLowerCase() === question.trim().toLowerCase())
  const q = exact ? [...exact.strong] : [...new Set(words(question).map(understood))]
  if (!exact && /\b(this|here)\b/i.test(question) && q.every((t) => ['pag', 'screen', 'tab', 'see', 'us', 'help', 'mean', 'work'].includes(t))) {
    const here = LIST.find((d) => d.page === page)
    if (here) return { hit: here, more: [] }
  }
  if (!q.length) return { hit: null, more: [] }
  const all = q.reduce((n, t) => n + worth(t), 0), asksSteps = /\bhow\b/i.test(question), asksWhat = /\bwhat(s| is| are|’s|'s)\b/i.test(question)
  const ranked = LIST.map((d) => {
    let score = 0, met = 0
    for (const t of q) {
      const by = d.strong.has(t) ? 1 : d.good.has(t) ? 0.75 : d.weak.has(t) ? 0.3 : 0
      score += worth(t) * by; if (by) met += worth(t) * (by >= 0.75 ? 1 : 0.5)
    }
    // Of two answers with the same words, the one whose title has little else in it fits better.
    const extra = [...d.strong].filter((t) => !q.includes(t)).length
    return { d, met: met / all, score: score / all - extra * 0.03 + (asksWhat && d.page ? 0.12 : 0) + (asksSteps && d.steps ? 0.05 : 0) }
  }).filter((x) => x.score > 0.2).sort((a, b) => b.score - a.score)
  const top = exact ? { d: exact } : ranked[0]?.met >= 0.6 && ranked[0].score >= 0.45 ? ranked[0] : null
  const near = ranked.filter((x) => x.d !== top?.d && x.score >= (top ? Math.max(0.4, ranked[0].score * 0.6) : 0.2))
  return { hit: top?.d ?? null, more: near.slice(0, 3).map((x) => x.d) }
}
