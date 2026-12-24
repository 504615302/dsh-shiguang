import { existsSync, mkdirSync } from 'node:fs'
import { basename, dirname, isAbsolute, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { DatabaseSync } from 'node:sqlite'

export const inject = ['connection']

const fields = ['id', 'date', 'content', 'createdAt', 'updatedAt', 'isFavorite', 'deletedAt']

function validDay(day) {
  if (typeof day !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(day)) return false
  const date = new Date(day)
  return Number.isFinite(date.getTime()) && date.toISOString().startsWith(day)
}

function validTime(time) {
  return typeof time === 'string' &&
    /^\d{4}-\d{2}-\d{2}T(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/.test(time) &&
    validDay(time.slice(0, 10)) && Number.isFinite(Date.parse(time))
}

// Restores and ordinary edits use the same all-or-nothing snapshot validation.
function validate(notes) {
  if (!Array.isArray(notes)) return '笔记列表格式不正确。'
  const ids = new Set()
  for (const [i, note] of notes.entries()) {
    if (!note || typeof note !== 'object' || Object.keys(note).length !== fields.length ||
        !fields.every(key => Object.hasOwn(note, key)) ||
        typeof note.id !== 'string' || !note.id.trim() || ids.has(note.id) ||
        typeof note.content !== 'string' || !note.content.trim() ||
        typeof note.isFavorite !== 'boolean' || !validDay(note.date) ||
        !validTime(note.createdAt) || !validTime(note.updatedAt) ||
        !(note.deletedAt === null || validTime(note.deletedAt))) {
      return `第 ${i + 1} 条笔记格式不正确或编号重复。`
    }
    ids.add(note.id)
  }
}

function failure(code, message) {
  return { ok: false, error: { code, message, details: {} } }
}

function request(db, input) {
  db.exec(`PRAGMA busy_timeout = 500;
    CREATE TABLE IF NOT EXISTS notebook (
      id INTEGER PRIMARY KEY CHECK(id = 1), revision INTEGER NOT NULL, notes TEXT NOT NULL
    ) STRICT;
    INSERT OR IGNORE INTO notebook VALUES (1, 0, '[]');`)
  const current = db.prepare('SELECT revision, notes FROM notebook WHERE id = 1').get()
  const notes = JSON.parse(current.notes)
  if (validate(notes) || !Number.isSafeInteger(current.revision) || current.revision < 0) {
    return failure('STORAGE_ERROR', '本地笔记数据异常，已停止写入。')
  }
  if (input.action === 'load') return { ok: true, value: { revision: current.revision, notes } }

  // Compare and swap in one SQLite statement, including across Host processes.
  const result = db.prepare(`UPDATE notebook SET revision = revision + 1, notes = ?
    WHERE id = 1 AND revision = ? RETURNING revision`).get(JSON.stringify(input.notes), input.revision)
  if (!result) return failure('REVISION_CONFLICT', '笔记已在其他窗口更新，请重新加载后再试。')
  return { ok: true, value: { revision: result.revision, notes: input.notes } }
}

function profileDirectory(runtimeDir) {
  const explicit = runtimeDir || process.env.DSH_PROFILE_DIR
  if (explicit && isAbsolute(explicit)) return explicit
  // Desktop may expose DSH_PROFILE_DIR only to child processes. Walk the
  // installed package's ancestors, including nested pnpm node_modules.
  for (let dir = dirname(fileURLToPath(import.meta.url)); dir !== dirname(dir); dir = dirname(dir)) {
    if (basename(dir) !== 'node_modules') continue
    const root = dirname(dir)
    if (existsSync(join(root, 'cordis.yml')) && existsSync(join(root, 'cordis.patch.yml'))) return root
  }
}

async function handle(_endpoint, input, signal, peer, runtimeDir) {
  if (peer?.principal?.kind !== 'owner') return failure('FORBIDDEN', '仅允许所有者访问笔记。')
  if (signal.aborted) return failure('CANCELLED', '请求已取消。')
  if (input?.action === 'save') {
    if (!Number.isSafeInteger(input.revision) || input.revision < 0) {
      return failure('INVALID_INPUT', '缺少有效的笔记版本号。')
    }
    const error = validate(input.notes)
    if (error) return failure('INVALID_INPUT', error)
  } else if (input?.action !== 'load') {
    return failure('INVALID_INPUT', '不支持的笔记操作。')
  }
  try {
    const profile = profileDirectory(runtimeDir)
    if (!profile || !isAbsolute(profile)) return failure('STORAGE_ERROR', '无法定位 DSH 配置目录。')
    const dir = join(profile, 'data', 'dsh-shiguang')
    mkdirSync(dir, { recursive: true, mode: 0o700 })
    const db = new DatabaseSync(join(dir, 'notes.sqlite'))
    try {
      return request(db, input)
    } finally {
      db.close()
    }
  } catch {
    return failure('STORAGE_ERROR', '无法读写本地笔记，请检查数据库、磁盘空间和目录权限。')
  }
}

export function apply(ctx) {
  // The shared /api interceptor belongs to Harness. handle owns its lifecycle.
  // Wait for the web server before registering its HTTP route.
  ctx.inject(['connection', 'webServer'], scope => {
    scope.connection.rpc.handle('/dsh-shiguang', (name, ...args) =>
      name === 'notes'
        ? handle(name, ...args, scope.get('profileContext')?.dir)
        : Promise.resolve(failure('NOT_FOUND', '未知接口。')))
  })
}
