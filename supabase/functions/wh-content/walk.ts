// Walk a Drive folder and everything under it. No database or network here, so it can be tested on its own.
// Each folder is asked for by itself: Google leaves out files that are only shared through a parent folder
// when one question names several folders ("'a' in parents or 'b' in parents").
export const FOLDER = 'application/vnd.google-apps.folder'
export const SHORTCUT = 'application/vnd.google-apps.shortcut'
export type DriveFile = { id: string; name: string; mimeType: string; webViewLink?: string; size?: string; modifiedTime?: string; shortcutDetails?: { targetId: string; targetMimeType: string } }
export type Row = { id: string; parent_id: string; name: string; mime: string; url: string; size: number | null; is_folder: boolean; modified_at: string | null }
type Page = { files?: DriveFile[]; nextPageToken?: string }

export async function walk(root: string, list: (folder: string, page: string) => Promise<Page>, save: (rows: Row[]) => Promise<void>,
  { deadline = Infinity, max = 20000, atOnce = 8 } = {}) {
  const rows = new Set<string>(), opened = new Set([root]) // opened holds real folder ids, so a shortcut can't loop
  const parentOf = new Map<string, string>(), folderAt = new Map<string, string>(), filesIn = new Map<string, number>()
  let level = [{ real: root, shown: root }], files = 0, complete = true
  while (level.length && complete) {
    const next: typeof level = []
    let at = 0
    const worker = async () => {
      while (at < level.length && complete) {
        const { real, shown } = level[at++]
        let page = ''
        do {
          if (Date.now() > deadline || files > max) { complete = false; return }
          const r = await list(real, page)
          const fresh: Row[] = []
          for (const f of r.files ?? []) {
            if (rows.has(f.id)) continue
            rows.add(f.id)
            const target = f.mimeType === SHORTCUT ? f.shortcutDetails : undefined
            const mime = target?.targetMimeType ?? f.mimeType, realId = target?.targetId ?? f.id
            const isFolder = mime === FOLDER
            if (isFolder) {
              // The same folder reached twice is listed once.
              if (opened.has(realId)) continue
              opened.add(realId); folderAt.set(realId, f.id); parentOf.set(f.id, shown)
              next.push({ real: realId, shown: f.id })
            } else { files++; filesIn.set(shown, (filesIn.get(shown) ?? 0) + 1) }
            fresh.push({
              id: f.id, parent_id: shown, name: f.name, mime, is_folder: isFolder,
              url: target ? `https://drive.google.com/open?id=${realId}` : f.webViewLink ?? `https://drive.google.com/open?id=${f.id}`,
              size: f.size ? Number(f.size) : null, modified_at: f.modifiedTime ?? null,
            })
          }
          if (fresh.length) await save(fresh)
          page = r.nextPageToken ?? ''
        } while (page)
      }
    }
    await Promise.all(Array.from({ length: Math.min(atOnce, level.length) }, worker))
    level = next
  }
  // Files under each folder, all levels down, by the folder's real Drive id.
  const total = new Map<string, number>()
  for (const [folder, n] of filesIn) for (let x: string | undefined = folder; x; x = parentOf.get(x)) total.set(x, (total.get(x) ?? 0) + n)
  const under = new Map([...folderAt].map(([real, shown]) => [real, total.get(shown) ?? 0]))
  return { files, complete, under }
}
