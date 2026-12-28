// Sample library for the demo build.
export const DEMO_SOURCES = [{ id: 'cs1', folder_id: 'root', name: 'UWR Course Content', url: '#', files: 6, error: '', synced_at: null }]
const f = (id, parent_id, name, mime, modified_at) => ({ source_id: 'cs1', id, parent_id, name, mime, url: 'https://drive.google.com/', is_folder: mime === 'folder', modified_at })
export const DEMO_FILES = [
  f('d1', 'root', 'Robotics Level 1', 'folder'), f('d2', 'root', 'Python for Robots', 'folder'), f('d3', 'root', 'Assessments', 'folder'),
  f('f1', 'root', 'Course overview 2026', 'application/vnd.google-apps.presentation', '2026-12-10'),
  f('f2', 'root', 'Kit list', 'application/vnd.google-apps.spreadsheet', '2026-11-28'),
  f('f3', 'd1', 'Session 1: Meet your robot', 'application/vnd.google-apps.presentation', '2026-12-02'),
  f('f4', 'd1', 'Session 1 worksheet.pdf', 'application/pdf', '2026-12-02'),
  f('f5', 'd2', 'Line follower demo.mp4', 'video/mp4', '2026-10-15'),
  f('f6', 'd3', 'Level 1 assessment', 'application/vnd.google-apps.document', '2026-12-18'),
]
