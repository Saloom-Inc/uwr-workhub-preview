export const LEVELS = ['Junior', 'Intermediate', 'Senior']

/** What kind of course this is, read from its name and platform. Decides the cover picture. First match wins. */
const KINDS = [
  ['solid', /\b(3d|fusion|cad|tinker\w*|model+ing)\b/i, '3D design'],
  ['app', /\b(apps?|flutter|mit app|unity|roblox|game\w*)\b/i, 'Apps and games'],
  ['ai', /\b(ai|intelligence|machine learning)\b/i, 'AI'],
  ['bricks', /\b(spike|lego|ftc|fll|robogenius|robotics)\b/i, 'Robotics'],
  ['circuit', /\b(electronics?|arduino|embedded|iot|esp32|rpi|raspberry|micro:?bit|circuits?)\b/i, 'Electronics'],
  ['code', /\b(python|py\w*|java|coder)\b/i, 'Coding'],
  ['blocks', /\b(scratch|pictoblox|blocks?|kubo|code maker)\b/i, 'Block coding'],
]

/** The kind read from a name alone, or null when the name says nothing. */
export const kindOfName = (name) => { const hit = KINDS.find(([, re]) => re.test(name)); return hit ? { key: hit[0], label: hit[2] } : null }

export const courseKind = (c) => {
  const hit = KINDS.find(([, re]) => re.test(c.name)) || KINDS.find(([, re]) => re.test(c.description || ''))
  return hit ? { key: hit[0], label: hit[2] } : { key: 'bricks', label: 'Robotics' }
}
