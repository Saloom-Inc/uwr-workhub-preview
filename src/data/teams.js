// Who works on what. A person has one main team and can also work on others.
export const teamsOf = (m) => (m ? [...new Set([m.team, ...(m.alsoTeams || [])].filter(Boolean))] : [])
/** The Sales or Marketing head: the person in that team whose job title says so. Mirrors wh_is_head in the database. */
export const isHead = (m) => /\b(head|manager)\b/i.test(m?.role || '')
