/** Event, file-activity, and command-execution cards for the Context dashboard. */
import { useMemo, useState, type ReactNode } from 'react'
import type {
  ContextCommand, ContextCommandStats, ContextEventItem, ContextEventKind,
  ContextFileActivity, ContextFileEntry,
} from './context-model.ts'
import {
  cx, formatClock, formatDelta, formatDuration, formatTokens, type ContextTranslate,
} from './format.ts'
import type { ContextKey } from './locales.ts'
import css from './ContextView.module.css'

const EVENT_KINDS: readonly ContextEventKind[] = ['injection', 'compaction', 'prune', 'modelSwitch']

function eventKindKey(kind: ContextEventKind): ContextKey {
  switch (kind) {
    case 'injection': return 'events.kind.injection'
    case 'compaction': return 'events.kind.compaction'
    case 'prune': return 'events.kind.prune'
    case 'modelSwitch': return 'events.kind.modelSwitch'
  }
}

function eventSummary(event: ContextEventItem, t: ContextTranslate): { title: string; detail: string } {
  if (event.kind === 'injection') {
    return {
      title: event.label ?? t('events.injectionLabel'),
      detail: event.detail || t('events.injectionGeneric'),
    }
  }
  if (event.kind === 'compaction') {
    const meta = event.shadowedItems !== null && event.shadowedTokens !== null
      ? t('events.compactionMeta', {
        items: String(event.shadowedItems),
        tokens: formatTokens(event.shadowedTokens, t),
      })
      : ''
    return { title: t('events.compactionLabel'), detail: event.detail || meta || t('events.compactionGeneric') }
  }
  if (event.kind === 'prune') {
    const detail = event.shadowedTokens !== null
      ? t('events.pruneMeta', {
        items: String(event.shadowedItems ?? 0),
        tokens: formatTokens(event.shadowedTokens, t),
      })
      : event.detail || t('events.pruneGeneric')
    return {
      title: event.label === null ? t('events.pruneLabel') : t('events.pruneWithTool', { tool: event.label }),
      detail,
    }
  }
  return {
    title: t('events.modelSwitchLabel'),
    detail: event.from !== null && event.to !== null
      ? t('events.modelSwitchDetail', { from: event.from, to: event.to })
      : event.label ?? t('events.modelSwitchGeneric'),
  }
}

function eventStep(event: ContextEventItem, t: ContextTranslate): string | null {
  if (event.turn === null) return null
  return event.step === null
    ? t('events.turnOnly', { turn: String(event.turn) })
    : t('events.turnStep', { turn: String(event.turn), step: String(event.step) })
}

/** Context events card with family filters, step tags, token deltas, and clocks. */
export function ContextEventsCard({ events, t }: {
  events: readonly ContextEventItem[]
  t: ContextTranslate
}): ReactNode {
  const [filter, setFilter] = useState<'all' | ContextEventKind>('all')
  const counts = useMemo(() => {
    const map = new Map<ContextEventKind, number>()
    for (const event of events) map.set(event.kind, (map.get(event.kind) ?? 0) + 1)
    return map
  }, [events])
  const visible = useMemo(() => events
    .filter(event => filter === 'all' || event.kind === filter)
    .slice()
    .sort((left, right) => right.time - left.time || right.seq - left.seq), [events, filter])
  return (
    <section className={css.card} data-context-section="events" aria-label={t('events.title')}>
      <div className={css.cardHead}>
        <div>
          <h2 className={css.cardTitle}>{t('events.title')}</h2>
          <p className={css.cardSub}>{t('events.subtitle')}</p>
        </div>
        <span className={css.pill}>{t('events.count', { count: String(events.length) })}</span>
      </div>
      <div className={css.toggleGroup} role="group" aria-label={t('events.filtersAria')}>
        <button
          type="button"
          className={css.toggle}
          aria-pressed={filter === 'all'}
          onClick={() => { setFilter('all') }}
        >
          {t('events.filter.all')}
          <span className={css.filterCount}>{events.length}</span>
        </button>
        {EVENT_KINDS.map((kind) => {
          const count = counts.get(kind) ?? 0
          return (
            <button
              key={kind}
              type="button"
              className={css.toggle}
              aria-pressed={filter === kind}
              onClick={() => { setFilter(kind) }}
            >
              {t(eventKindKey(kind))}
              <span className={css.filterCount}>{count}</span>
            </button>
          )
        })}
      </div>
      {events.length === 0
        ? <div className={css.empty}>{t('events.empty')}</div>
        : visible.length === 0
          ? <div className={css.empty}>{t('events.emptyFiltered')}</div>
          : (
            <ul className={css.recordList}>
              {visible.map((event) => {
                const summary = eventSummary(event, t)
                const step = eventStep(event, t)
                const delta = event.tokenDelta === null
                  ? t('events.unknownDelta')
                  : formatDelta(event.tokenDelta, t)
                const deltaClass = event.tokenDelta === null || event.tokenDelta === 0
                  ? css.deltaNeutral
                  : event.tokenDelta > 0 ? css.deltaPositive : css.deltaNegative
                return (
                  <li key={event.id} className={css.recordRow}>
                    <span className={cx(css.eventBadge, css[event.kind === 'modelSwitch' ? 'eventModelSwitch' : event.kind === 'compaction' ? 'eventCompaction' : event.kind === 'prune' ? 'eventPrune' : 'eventInjection'])}>
                      {t(eventKindKey(event.kind))}
                    </span>
                    <div className={css.recordMain}>
                      <div className={css.recordTitle}>{summary.title}</div>
                      {summary.detail !== '' && <div className={css.recordDetail}>{summary.detail}</div>}
                    </div>
                    <div className={css.recordMeta}>
                      {step !== null && <span className={css.stepTag}>{step}</span>}
                      <span className={cx(css.recordDelta, deltaClass)} title={t('events.tokenDelta')}>{delta}</span>
                      <span className={css.recordTime}>{formatClock(event.time)}</span>
                    </div>
                  </li>
                )
              })}
            </ul>
          )}
    </section>
  )
}

type FileFilter = 'all' | 'read' | 'write' | 'search' | 'image'
type FileSort = 'count' | 'lines' | 'latest' | 'path' | 'name'

const FILE_FILTERS: readonly FileFilter[] = ['all', 'read', 'write', 'search', 'image']
const FILE_SORTS: readonly FileSort[] = ['count', 'lines', 'latest', 'path', 'name']

function fileFilterKey(filter: FileFilter): ContextKey {
  switch (filter) {
    case 'all': return 'files.all'
    case 'read': return 'files.read'
    case 'write': return 'files.write'
    case 'search': return 'files.search'
    case 'image': return 'files.image'
  }
}

function fileSortKey(sort: FileSort): ContextKey {
  switch (sort) {
    case 'count': return 'files.sort.count'
    case 'lines': return 'files.sort.lines'
    case 'latest': return 'files.sort.latest'
    case 'path': return 'files.sort.path'
    case 'name': return 'files.sort.name'
  }
}

function fileKindCount(entry: ContextFileEntry, filter: FileFilter): number {
  if (filter === 'all') return entry.count
  if (filter === 'read') return entry.reads
  if (filter === 'write') return entry.writes
  if (filter === 'search') return entry.searches
  return entry.images
}

function fileBaseName(path: string): string {
  return path.split(/[\\/]/u).at(-1) ?? path
}

function compareFiles(sort: FileSort): (left: ContextFileEntry, right: ContextFileEntry) => number {
  return (left, right) => {
    if (sort === 'count') return right.count - left.count || left.path.localeCompare(right.path)
    if (sort === 'lines') return right.lines - left.lines || left.path.localeCompare(right.path)
    if (sort === 'latest') return right.lastTime - left.lastTime || left.path.localeCompare(right.path)
    if (sort === 'path') return left.path.localeCompare(right.path)
    return fileBaseName(left.path).localeCompare(fileBaseName(right.path)) || left.path.localeCompare(right.path)
  }
}

/** File activity card with kind filters, path search, sort modes, and line deltas. */
export function FileActivityCard({ activity, t }: {
  activity: ContextFileActivity
  t: ContextTranslate
}): ReactNode {
  const [filter, setFilter] = useState<FileFilter>('all')
  const [query, setQuery] = useState('')
  const [sort, setSort] = useState<FileSort>('latest')
  const visible = useMemo(() => {
    const needle = query.trim().toLowerCase()
    return activity.entries
      .filter(entry => fileKindCount(entry, filter) > 0)
      .filter(entry => needle === '' || entry.path.toLowerCase().includes(needle))
      .slice()
      .sort(compareFiles(sort))
  }, [activity.entries, filter, query, sort])
  const filterCount = (candidate: FileFilter): number => {
    if (candidate === 'all') return activity.total
    if (candidate === 'read') return activity.reads
    if (candidate === 'write') return activity.writes
    if (candidate === 'search') return activity.searches
    return activity.images
  }

  return (
    <section className={cx(css.card, css.span, css.recordsCard, css.filesCard)} data-context-section="files" aria-label={t('files.title')}>
      <div className={css.cardHead}>
        <div>
          <h2 className={css.cardTitle}>{t('files.title')}</h2>
          <p className={css.cardSub}>{t('files.subtitle')}</p>
        </div>
        <span className={css.pill}>{t('files.summary', {
          total: String(activity.total), files: String(activity.files),
        })}</span>
      </div>
      <div className={css.panelToolbar}>
        <div className={css.toggleGroup} role="group" aria-label={t('files.filtersAria')}>
          {FILE_FILTERS.map(candidate => (
            <button
              key={candidate}
              type="button"
              className={css.toggle}
              aria-pressed={filter === candidate}
              onClick={() => { setFilter(candidate) }}
            >
              {t(fileFilterKey(candidate))}
              <span className={css.filterCount}>{filterCount(candidate)}</span>
            </button>
          ))}
        </div>
        <div className={css.panelControls}>
          <input
            type="search"
            className={css.input}
            value={query}
            placeholder={t('files.filterPlaceholder')}
            aria-label={t('files.pathFilterAria')}
            onChange={(event) => { setQuery(event.target.value) }}
          />
          <select
            className={css.select}
            value={sort}
            aria-label={t('files.sortAria')}
            onChange={(event) => { setSort(event.target.value as FileSort) }}
          >
            {FILE_SORTS.map(option => (
              <option key={option} value={option}>{t(fileSortKey(option))}</option>
            ))}
          </select>
        </div>
      </div>
      {activity.entries.length === 0
        ? <div className={css.empty}>{t('files.empty')}</div>
        : visible.length === 0
          ? <div className={css.empty}>{t('files.emptyFiltered')}</div>
          : (
            <ul className={css.recordList}>
              {visible.map(entry => (
                <li key={entry.path} className={css.fileItem}>
                  <div className={css.fileMain}>
                    <span className={css.filePath} title={entry.path}>{entry.path}</span>
                    <div className={css.fileTags}>
                      {entry.reads > 0 && <span className={css.fileTag}>{t('files.read')} {entry.reads}</span>}
                      {entry.writes > 0 && <span className={css.fileTag}>{t('files.write')} {entry.writes}</span>}
                      {entry.searches > 0 && <span className={css.fileTag}>{t('files.search')} {entry.searches}</span>}
                      {entry.images > 0 && <span className={css.fileTag}>{t('files.image')} {entry.images}</span>}
                    </div>
                  </div>
                  <div className={css.fileMeta}>
                    <span className={css.fileCount}>{t('files.times', { count: String(entry.count) })}</span>
                    {entry.writes > 0 && (
                      <>
                        <span className={css.deltaPositive}>{t('files.added', { count: String(entry.added) })}</span>
                        <span className={css.deltaNegative}>{t('files.deleted', { count: String(entry.deleted) })}</span>
                      </>
                    )}
                    {entry.writes === 0 && entry.lines > 0 && (
                      <span className={css.fileLines}>{t('files.lines', { count: String(entry.lines) })}</span>
                    )}
                    <span className={css.recordTime}>{formatClock(entry.lastTime)}</span>
                  </div>
                </li>
              ))}
            </ul>
          )}
    </section>
  )
}

function commandStatusKey(status: ContextCommand['status']): ContextKey {
  switch (status) {
    case 'success': return 'commands.status.success'
    case 'error': return 'commands.status.error'
    case 'background': return 'commands.status.background'
  }
}

function shortCommand(command: string, limit = 44): string {
  const compact = command.replace(/\s+/gu, ' ').trim()
  return compact.length <= limit ? compact : `${compact.slice(0, limit)}…`
}

/** Command execution card with totals, notes, program filter, and status rows. */
export function CommandExecutionCard({ stats, t }: {
  stats: ContextCommandStats
  t: ContextTranslate
}): ReactNode {
  const [program, setProgram] = useState<string | null>(null)
  const [sort, setSort] = useState<'latest' | 'oldest'>('latest')
  const programs = useMemo(() => stats.programs, [stats.programs])
  const visible = useMemo(() => stats.commands
    .filter(command => program === null || command.program === program)
    .slice()
    .sort((left, right) => {
      const leftTime = left.startedAt ?? left.completedAt
      const rightTime = right.startedAt ?? right.completedAt
      const order = sort === 'latest' ? rightTime - leftTime : leftTime - rightTime
      return order || right.seq - left.seq
    }), [program, sort, stats.commands])
  const notes: { key: string; text: string; warn?: boolean }[] = []
  if (stats.slowest !== null) {
    notes.push({
      key: 'slowest',
      text: t('commands.slowest', {
        command: shortCommand(stats.slowest.command),
        duration: formatDuration(stats.slowest.durationMs ?? 0, t),
      }),
    })
  }
  if (stats.failures > 0) {
    notes.push({
      key: 'failures',
      text: t('commands.failedNote', { count: String(stats.failures) }),
      warn: true,
    })
  }
  const repeated = stats.repeated[0]
  if (repeated !== undefined) {
    notes.push({
      key: 'repeated',
      text: t('commands.repeatedNote', {
        command: shortCommand(repeated.command), count: String(repeated.count),
      }),
    })
  }
  if (stats.background > 0) {
    notes.push({
      key: 'background',
      text: t('commands.backgroundNote', { count: String(stats.background) }),
    })
  }

  return (
    <section className={cx(css.card, css.span, css.recordsCard, css.commandsCard)} data-context-section="commands" aria-label={t('commands.title')}>
      <div className={css.cardHead}>
        <div>
          <h2 className={css.cardTitle}>{t('commands.title')}</h2>
          <p className={css.cardSub}>{t('commands.subtitle')}</p>
        </div>
        <span className={css.pill}>{t('commands.summary', {
          count: String(stats.total), duration: formatDuration(stats.totalMs, t),
        })}</span>
      </div>
      {notes.length > 0 && (
        <div className={css.noteRow}>
          {notes.map(note => (
            <span key={note.key} className={cx(css.noteChip, note.warn && css.noteChipWarn)}>{note.text}</span>
          ))}
        </div>
      )}
      <div className={css.panelToolbar}>
        <div className={css.programList} role="group" aria-label={t('commands.programsAria')}>
          <button
            type="button"
            className={cx(css.programButton, program === null && css.buttonActive)}
            aria-pressed={program === null}
            onClick={() => { setProgram(null) }}
          >
            {t('commands.allPrograms')}
            <span className={css.filterCount}>{stats.total}</span>
          </button>
          {programs.map(entry => (
            <button
              key={entry.name}
              type="button"
              className={cx(css.programButton, program === entry.name && css.buttonActive)}
              aria-pressed={program === entry.name}
              onClick={() => { setProgram(program === entry.name ? null : entry.name) }}
            >
              {entry.name}
              <span className={css.filterCount}>{entry.count}</span>
            </button>
          ))}
        </div>
        <div className={css.toggleGroup} role="group" aria-label={t('commands.sortAria')}>
          <button
            type="button"
            className={css.toggle}
            aria-pressed={sort === 'latest'}
            onClick={() => { setSort('latest') }}
          >
            {t('commands.sort.latest')}
          </button>
          <button
            type="button"
            className={css.toggle}
            aria-pressed={sort === 'oldest'}
            onClick={() => { setSort('oldest') }}
          >
            {t('commands.sort.oldest')}
          </button>
        </div>
      </div>
      {stats.total === 0
        ? <div className={css.empty}>{t('commands.empty')}</div>
        : visible.length === 0
          ? <div className={css.empty}>{t('commands.emptyFiltered')}</div>
          : (
            <ul className={css.recordList}>
              {visible.map(command => (
                <li key={command.id} className={css.commandItem}>
                  <span
                    className={cx(
                      css.commandStatus,
                      command.status === 'error' && css.commandStatusError,
                      command.status === 'background' && css.commandStatusBackground,
                    )}
                    role="img"
                    aria-label={t(commandStatusKey(command.status))}
                    title={t(commandStatusKey(command.status))}
                  />
                  <div className={css.commandMain}>
                    <div className={css.commandHeadline}>
                      <span className={css.commandDescription}>
                        {command.description ?? t('commands.noDescription')}
                      </span>
                      <span className={css.commandTag}>{command.program}</span>
                      {command.background && <span className={css.commandTag}>{t('commands.tag.background')}</span>}
                      {command.timedOut && <span className={cx(css.commandTag, css.commandTagWarn)}>{t('commands.tag.timeout')}</span>}
                      {command.exitCode !== null && command.exitCode !== 0 && (
                        <span className={cx(css.commandTag, css.commandTagWarn)}>
                          {t('commands.tag.exit', { code: String(command.exitCode) })}
                        </span>
                      )}
                    </div>
                    <code className={css.commandCode} title={command.command}>{command.command}</code>
                  </div>
                  <div className={css.commandMeta}>
                    <span className={css.recordTime}>{formatClock(command.completedAt)}</span>
                    <span className={css.commandDuration}>{formatDuration(command.durationMs ?? 0, t)}</span>
                    <span className={css.commandOutput} title={command.output}>
                      {command.outputLines === 0
                        ? t('commands.noOutput')
                        : t('commands.outputLines', { count: String(command.outputLines) })}
                    </span>
                  </div>
                </li>
              ))}
            </ul>
          )}
    </section>
  )
}
