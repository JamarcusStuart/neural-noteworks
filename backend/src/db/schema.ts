import { sql } from 'drizzle-orm'
import {
  pgTable,
  uuid,
  varchar,
  integer,
  text,
  timestamp,
  boolean,
  jsonb,
  uniqueIndex,
  unique,
  index,
  foreignKey,
  check
} from 'drizzle-orm/pg-core'

export const users = pgTable('users', {
  id: uuid('id').defaultRandom().primaryKey(),
  email: varchar('email', { length: 320 }).notNull(),
  passwordHash: text('password_hash').notNull(),
  role: varchar('role', { length: 20 }).notNull().default('user'),
  disabledAt: timestamp('disabled_at', { withTimezone: true }),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow()
}, (table) => [
  uniqueIndex('users_email_lower_idx').on(sql`lower(${table.email})`)
])

export const sessions = pgTable('sessions', {
  id: uuid('id').defaultRandom().primaryKey(),
  userId: uuid('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  tokenHash: text('token_hash').notNull().unique(),
  expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  lastSeenAt: timestamp('last_seen_at', { withTimezone: true }).notNull().defaultNow()
}, (table) => [
  index('sessions_user_id_idx').on(table.userId),
  index('sessions_expires_at_idx').on(table.expiresAt)
])

export const workspaces = pgTable('workspaces', {
  id: uuid('id').defaultRandom().primaryKey(),
  ownerId: uuid('owner_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  name: varchar('name', { length: 120 }).notNull().default('Personal Workspace'),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow()
}, (table) => [
  index('workspaces_owner_id_idx').on(table.ownerId),
  uniqueIndex('workspaces_owner_id_id_idx').on(table.ownerId, table.id)
])

export const folders = pgTable('folders', {
  id: uuid('id').defaultRandom().primaryKey(),
  workspaceId: uuid('workspace_id').notNull().references(() => workspaces.id, { onDelete: 'cascade' }),
  parentId: uuid('parent_id'),
  name: varchar('name', { length: 200 }).notNull(),
  color: varchar('color', { length: 7 }).notNull().default('#83def4'),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow()
}, (table) => [
  unique('folders_workspace_id_id_unique').on(table.workspaceId, table.id),
  index('folders_workspace_id_idx').on(table.workspaceId),
  foreignKey({
    name: 'folders_parent_same_workspace_fk',
    columns: [table.workspaceId, table.parentId],
    foreignColumns: [table.workspaceId, table.id]
  })
])

export const notes = pgTable('notes', {
  id: uuid('id').defaultRandom().primaryKey(),
  workspaceId: uuid('workspace_id').notNull().references(() => workspaces.id, { onDelete: 'cascade' }),
  folderId: uuid('folder_id'),
  title: varchar('title', { length: 500 }).notNull().default('Untitled'),
  color: varchar('color', { length: 7 }).notNull().default('#8B7CFF'),
  content: jsonb('content').notNull().default({}),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow()
}, (table) => [
  unique('notes_workspace_id_id_unique').on(table.workspaceId, table.id),
  index('notes_workspace_id_idx').on(table.workspaceId),
  index('notes_updated_at_idx').on(table.updatedAt),
  foreignKey({
    name: 'notes_folder_same_workspace_fk',
    columns: [table.workspaceId, table.folderId],
    foreignColumns: [folders.workspaceId, folders.id]
  })
])

export const noteLinks = pgTable('note_links', {
  id: uuid('id').defaultRandom().primaryKey(),
  workspaceId: uuid('workspace_id').notNull().references(() => workspaces.id, { onDelete: 'cascade' }),
  sourceNoteId: uuid('source_note_id').notNull(),
  targetNoteId: uuid('target_note_id').notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow()
}, (table) => [
  index('note_links_workspace_id_idx').on(table.workspaceId),
  uniqueIndex('note_links_unique_idx').on(table.sourceNoteId, table.targetNoteId),
  foreignKey({
    name: 'note_links_source_same_workspace_fk',
    columns: [table.workspaceId, table.sourceNoteId],
    foreignColumns: [notes.workspaceId, notes.id]
  }).onDelete('cascade'),
  foreignKey({
    name: 'note_links_target_same_workspace_fk',
    columns: [table.workspaceId, table.targetNoteId],
    foreignColumns: [notes.workspaceId, notes.id]
  }).onDelete('cascade')
])

export const calendarEvents = pgTable('calendar_events', {
  scheduleKey: text('schedule_key'),
  version: uuid('version').defaultRandom().notNull(),
  color: text('color').notNull().default('#4285f4'),
  id: uuid('id').defaultRandom().primaryKey(),
  workspaceId: uuid('workspace_id').notNull().references(() => workspaces.id, { onDelete: 'cascade' }),
  title: varchar('title', { length: 300 }).notNull(),
  description: text('description'),
  startsAt: timestamp('starts_at', { withTimezone: true }).notNull(),
  endsAt: timestamp('ends_at', { withTimezone: true }),
  allDay: boolean('all_day').notNull().default(false),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow()
}, (table) => [
  index('calendar_events_workspace_id_idx').on(table.workspaceId),
  index('calendar_events_starts_at_idx').on(table.startsAt)
])

export const userPreferences = pgTable('user_preferences', {
  id: uuid('id').defaultRandom().primaryKey(),
  userId: uuid('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  preferences: jsonb('preferences').notNull().default({}),
  uiOptions: jsonb('ui_options').notNull().default({}),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow()
}, (table) => [
  uniqueIndex('user_preferences_user_id_idx').on(table.userId)
])

export const attachments = pgTable('attachments', {
  id: uuid('id').defaultRandom().primaryKey(),
  workspaceId: uuid('workspace_id').notNull().references(() => workspaces.id, { onDelete: 'cascade' }),
  storageKey: varchar('storage_key', { length: 64 }).notNull(),
  originalName: varchar('original_name', { length: 255 }).notNull(),
  kind: varchar('kind', { length: 16 }).notNull(),
  mediaType: varchar('media_type', { length: 100 }).notNull(),
  sizeBytes: integer('size_bytes').notNull(),
  sha256: varchar('sha256', { length: 64 }).notNull(),
  status: varchar('status', { length: 16 }).notNull().default('ready'),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow()
}, (table) => [
  unique('attachments_workspace_id_id_unique').on(table.workspaceId, table.id),
  uniqueIndex('attachments_storage_key_idx').on(table.storageKey),
  index('attachments_workspace_id_idx').on(table.workspaceId),
  check('attachments_kind_check', sql`${table.kind} in ('image', 'pdf') OR (${table.kind} = 'video' AND ${table.mediaType} = 'video/mp4')`),
  check('attachments_status_check', sql`${table.status} in ('ready', 'quarantined', 'rejected')`),
  check('attachments_size_check', sql`${table.sizeBytes} > 0 and ${table.sizeBytes} <= 26214400`),
  check('attachments_storage_key_check', sql`${table.storageKey} ~ '^[a-f0-9]{64}$'`),
  check('attachments_sha256_check', sql`${table.sha256} ~ '^[a-f0-9]{64}$'`),
  check('attachments_original_name_check', sql`length(trim(${table.originalName})) > 0`)
])

export const attachmentCleanupJobs = pgTable('attachment_cleanup_jobs', {
  id: uuid('id').defaultRandom().primaryKey(),
  storageKey: varchar('storage_key', { length: 64 }).notNull().unique(),
  status: varchar('status', { length: 16 }).notNull().default('pending'),
  attempts: integer('attempts').notNull().default(0),
  availableAt: timestamp('available_at', { withTimezone: true }).notNull().defaultNow(),
  leaseToken: uuid('lease_token'),
  leaseExpiresAt: timestamp('lease_expires_at', { withTimezone: true }),
  lastErrorCode: varchar('last_error_code', { length: 64 }),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow()
}, (table) => [
  index('attachment_cleanup_jobs_claim_idx').on(table.status, table.availableAt, table.createdAt),
  index('attachment_cleanup_jobs_lease_idx')
    .on(table.leaseExpiresAt)
    .where(sql`${table.status} = 'processing'`),
  check('attachment_cleanup_jobs_status_check', sql`${table.status} in ('pending', 'processing', 'completed', 'failed')`),
  check('attachment_cleanup_jobs_key_check', sql`${table.storageKey} ~ '^[a-f0-9]{64}$'`),
  check('attachment_cleanup_jobs_attempts_check', sql`${table.attempts} >= 0 and ${table.attempts} <= 12`),
  check(
    'attachment_cleanup_jobs_lease_check',
    sql`(${table.status} = 'processing' and ${table.leaseToken} is not null and ${table.leaseExpiresAt} is not null) or (${table.status} <> 'processing' and ${table.leaseToken} is null and ${table.leaseExpiresAt} is null)`
  )
])

export const noteAttachments = pgTable('note_attachments', {
  id: uuid('id').defaultRandom().primaryKey(),
  workspaceId: uuid('workspace_id').notNull().references(() => workspaces.id, { onDelete: 'cascade' }),
  noteId: uuid('note_id').notNull(),
  attachmentId: uuid('attachment_id').notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow()
}, (table) => [
  unique('note_attachments_workspace_note_attachment_unique')
    .on(table.workspaceId, table.noteId, table.attachmentId),
  index('note_attachments_workspace_note_idx').on(table.workspaceId, table.noteId),
  index('note_attachments_workspace_attachment_idx').on(table.workspaceId, table.attachmentId),
  foreignKey({
    name: 'note_attachments_note_same_workspace_fk',
    columns: [table.workspaceId, table.noteId],
    foreignColumns: [notes.workspaceId, notes.id]
  }).onDelete('cascade'),
  foreignKey({
    name: 'note_attachments_attachment_same_workspace_fk',
    columns: [table.workspaceId, table.attachmentId],
    foreignColumns: [attachments.workspaceId, attachments.id]
  }).onDelete('cascade')
])
