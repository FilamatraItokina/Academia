import { relations, sql } from 'drizzle-orm';
import {
  index,
  integer,
  primaryKey,
  sqliteTable,
  text,
  uniqueIndex,
  real,
} from 'drizzle-orm/sqlite-core';

const nowMsSql = sql`(unixepoch() * 1000)`;

export const users = sqliteTable(
  'users',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    uid: text('uid').unique(),
    email: text('email').notNull().unique(),
    firstName: text('first_name').notNull(),
    lastName: text('last_name').notNull(),
    phone: text('phone'),
    avatarUrl: text('avatar_url'),
    isActive: integer('is_active', { mode: 'boolean' }).notNull().default(true),
    tokenVersion: integer('token_version').notNull().default(1),
    lastLoginAt: integer('last_login_at', { mode: 'timestamp_ms' }),
    createdAt: integer('created_at', { mode: 'timestamp_ms' })
      .default(nowMsSql)
      .$defaultFn(() => new Date())
      .notNull(),
    updatedAt: integer('updated_at', { mode: 'timestamp_ms' })
      .default(nowMsSql)
      .$defaultFn(() => new Date())
      .$onUpdate(() => new Date())
      .notNull(),
  },
  (table) => [
    index('users_email_idx').on(table.email),
    index('users_is_active_idx').on(table.isActive),
  ]
);

export const localCredentials = sqliteTable('local_credentials', {
  userId: integer('user_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .primaryKey(),
  passwordHash: text('password_hash').notNull(),
  updatedAt: integer('updated_at', { mode: 'timestamp_ms' })
    .default(nowMsSql)
    .$defaultFn(() => new Date())
    .$onUpdate(() => new Date())
    .notNull(),
});

export const roles = sqliteTable('roles', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  code: text('code').notNull().unique(),
  name: text('name').notNull(),
  description: text('description').notNull(),
  isSystem: integer('is_system', { mode: 'boolean' }).notNull().default(true),
  createdAt: integer('created_at', { mode: 'timestamp_ms' })
    .default(nowMsSql)
    .$defaultFn(() => new Date())
    .notNull(),
});

export const permissions = sqliteTable('permissions', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  code: text('code').notNull().unique(),
  module: text('module').notNull(),
  description: text('description').notNull(),
});

export const rolePermissions = sqliteTable(
  'role_permissions',
  {
    roleId: integer('role_id')
      .references(() => roles.id, { onDelete: 'cascade' })
      .notNull(),
    permissionId: integer('permission_id')
      .references(() => permissions.id, { onDelete: 'cascade' })
      .notNull(),
  },
  (table) => [primaryKey({ columns: [table.roleId, table.permissionId] })]
);

export const userRoles = sqliteTable(
  'user_roles',
  {
    userId: integer('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    roleId: integer('role_id')
      .references(() => roles.id, { onDelete: 'cascade' })
      .notNull(),
    assignedAt: integer('assigned_at', { mode: 'timestamp_ms' })
      .default(nowMsSql)
      .$defaultFn(() => new Date())
      .notNull(),
  },
  (table) => [primaryKey({ columns: [table.userId, table.roleId] })]
);

export const schoolSettings = sqliteTable('school_settings', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  schoolName: text('school_name').notNull().default('Lycée Académia'),
  schoolType: text('school_type').notNull().default('LYCEE_COLLEGE'),
  academicSystem: text('academic_system').notNull().default('TRIMESTER'),
  gradingScale: integer('grading_scale').notNull().default(20),
  currency: text('currency').notNull().default('MGA'),
  address: text('address').notNull().default(''),
  phone: text('phone').notNull().default(''),
  email: text('email').notNull().default(''),
  prefectName: text('prefect_name').notNull().default(''),
  prefectTitle: text('prefect_title').notNull().default('Préfet d’études'),
  schoolSlogan: text('school_slogan').notNull().default(''),
  headerSubtitle: text('header_subtitle').notNull().default(''),
  reportCardSigningSecret: text('report_card_signing_secret').notNull().default(''),
  updatedAt: integer('updated_at', { mode: 'timestamp_ms' })
    .default(nowMsSql)
    .$defaultFn(() => new Date())
    .$onUpdate(() => new Date())
    .notNull(),
});

export const auditLogs = sqliteTable(
  'audit_logs',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    actorUserId: integer('actor_user_id').references(() => users.id, {
      onDelete: 'set null',
    }),
    actorEmail: text('actor_email'),
    action: text('action').notNull(),
    entityType: text('entity_type').notNull(),
    entityId: text('entity_id'),
    details: text('details', { mode: 'json' }).$type<Record<string, unknown> | null>(),
    ipAddress: text('ip_address'),
    createdAt: integer('created_at', { mode: 'timestamp_ms' })
      .default(nowMsSql)
      .$defaultFn(() => new Date())
      .notNull(),
  },
  (table) => [
    index('audit_logs_actor_idx').on(table.actorUserId),
    index('audit_logs_action_idx').on(table.action),
    index('audit_logs_created_at_idx').on(table.createdAt),
  ]
);

// ==========================================
// MODULE 2 : ANNÉES SCOLAIRES & PÉRIODES
// ==========================================

export const academicYears = sqliteTable(
  'academic_years',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    name: text('name').notNull().unique(),
    slogan: text('slogan'),
    startDate: text('start_date').notNull(),
    endDate: text('end_date').notNull(),
    status: text('status').notNull().default('DRAFT'), // DRAFT | ACTIVE | CLOSED
    closedAt: integer('closed_at', { mode: 'timestamp_ms' }),
    createdAt: integer('created_at', { mode: 'timestamp_ms' })
      .default(nowMsSql)
      .$defaultFn(() => new Date())
      .notNull(),
    updatedAt: integer('updated_at', { mode: 'timestamp_ms' })
      .default(nowMsSql)
      .$defaultFn(() => new Date())
      .$onUpdate(() => new Date())
      .notNull(),
  },
  (table) => [index('academic_years_status_idx').on(table.status)]
);

export const terms = sqliteTable(
  'terms',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    academicYearId: integer('academic_year_id')
      .references(() => academicYears.id, { onDelete: 'cascade' })
      .notNull(),
    name: text('name').notNull(),
    termType: text('term_type').notNull().default('TRIMESTER'), // TRIMESTER | SEMESTER | BIMESTER
    orderIndex: integer('order_index').notNull(),
    startDate: text('start_date').notNull(),
    endDate: text('end_date').notNull(),
    isCurrent: integer('is_current', { mode: 'boolean' }).notNull().default(false),
    createdAt: integer('created_at', { mode: 'timestamp_ms' })
      .default(nowMsSql)
      .$defaultFn(() => new Date())
      .notNull(),
    updatedAt: integer('updated_at', { mode: 'timestamp_ms' })
      .default(nowMsSql)
      .$defaultFn(() => new Date())
      .$onUpdate(() => new Date())
      .notNull(),
  },
  (table) => [
    uniqueIndex('terms_year_order_uidx').on(table.academicYearId, table.orderIndex),
  ]
);

// ==========================================
// MODULE 3 : NIVEAUX, SÉRIES, SALLES & CLASSES
// ==========================================

export const levels = sqliteTable(
  'levels',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    code: text('code').notNull().unique(),
    name: text('name').notNull(),
    cycle: text('cycle').notNull().default('COLLEGE'), // COLLEGE | LYCEE | TECHNIQUE
    categoryCode: text('category_code').notNull().default(''), // FM | EN | GN | custom
    orderIndex: integer('order_index').notNull(),
    createdAt: integer('created_at', { mode: 'timestamp_ms' })
      .default(nowMsSql)
      .$defaultFn(() => new Date())
      .notNull(),
    updatedAt: integer('updated_at', { mode: 'timestamp_ms' })
      .default(nowMsSql)
      .$defaultFn(() => new Date())
      .$onUpdate(() => new Date())
      .notNull(),
  },
  (table) => [index('levels_order_idx').on(table.orderIndex)]
);

export const series = sqliteTable('series', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  code: text('code').notNull().unique(),
  name: text('name').notNull(),
  description: text('description').notNull().default(''),
  createdAt: integer('created_at', { mode: 'timestamp_ms' })
    .default(nowMsSql)
    .$defaultFn(() => new Date())
    .notNull(),
  updatedAt: integer('updated_at', { mode: 'timestamp_ms' })
    .default(nowMsSql)
    .$defaultFn(() => new Date())
    .$onUpdate(() => new Date())
    .notNull(),
});

export const classrooms = sqliteTable('classrooms', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  code: text('code').notNull().unique(),
  name: text('name').notNull(),
  building: text('building').notNull().default('Bâtiment principal'),
  capacity: integer('capacity').notNull().default(35),
  roomType: text('room_type').notNull().default('CLASSROOM'), // CLASSROOM | LAB | IT_ROOM | EXAM_HALL
  isActive: integer('is_active', { mode: 'boolean' }).notNull().default(true),
  createdAt: integer('created_at', { mode: 'timestamp_ms' })
    .default(nowMsSql)
    .$defaultFn(() => new Date())
    .notNull(),
  updatedAt: integer('updated_at', { mode: 'timestamp_ms' })
    .default(nowMsSql)
    .$defaultFn(() => new Date())
    .$onUpdate(() => new Date())
    .notNull(),
});

export const classes = sqliteTable(
  'classes',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    name: text('name').notNull(),
    academicYearId: integer('academic_year_id')
      .references(() => academicYears.id, { onDelete: 'restrict' })
      .notNull(),
    levelId: integer('level_id')
      .references(() => levels.id, { onDelete: 'restrict' })
      .notNull(),
    seriesId: integer('series_id').references(() => series.id, {
      onDelete: 'set null',
    }),
    classroomId: integer('classroom_id').references(() => classrooms.id, {
      onDelete: 'set null',
    }),
    homeroomTeacherId: integer('homeroom_teacher_id').references(() => teachers.id, {
      onDelete: 'set null',
    }),
    capacity: integer('capacity').notNull().default(35),
    isArchived: integer('is_archived', { mode: 'boolean' }).notNull().default(false),
    createdAt: integer('created_at', { mode: 'timestamp_ms' })
      .default(nowMsSql)
      .$defaultFn(() => new Date())
      .notNull(),
    updatedAt: integer('updated_at', { mode: 'timestamp_ms' })
      .default(nowMsSql)
      .$defaultFn(() => new Date())
      .$onUpdate(() => new Date())
      .notNull(),
  },
  (table) => [
    uniqueIndex('classes_year_name_uidx').on(table.academicYearId, table.name),
    index('classes_level_idx').on(table.levelId),
    index('classes_year_idx').on(table.academicYearId),
  ]
);

export const usersRelations = relations(users, ({ one, many }) => ({
  localCredential: one(localCredentials, {
    fields: [users.id],
    references: [localCredentials.userId],
  }),
  userRoles: many(userRoles),
  auditLogs: many(auditLogs),
}));

export const localCredentialsRelations = relations(localCredentials, ({ one }) => ({
  user: one(users, {
    fields: [localCredentials.userId],
    references: [users.id],
  }),
}));

export const rolesRelations = relations(roles, ({ many }) => ({
  rolePermissions: many(rolePermissions),
  userRoles: many(userRoles),
}));

export const permissionsRelations = relations(permissions, ({ many }) => ({
  rolePermissions: many(rolePermissions),
}));

export const rolePermissionsRelations = relations(rolePermissions, ({ one }) => ({
  role: one(roles, {
    fields: [rolePermissions.roleId],
    references: [roles.id],
  }),
  permission: one(permissions, {
    fields: [rolePermissions.permissionId],
    references: [permissions.id],
  }),
}));

export const userRolesRelations = relations(userRoles, ({ one }) => ({
  user: one(users, {
    fields: [userRoles.userId],
    references: [users.id],
  }),
  role: one(roles, {
    fields: [userRoles.roleId],
    references: [roles.id],
  }),
}));

export const auditLogsRelations = relations(auditLogs, ({ one }) => ({
  actor: one(users, {
    fields: [auditLogs.actorUserId],
    references: [users.id],
  }),
}));

export const academicYearsRelations = relations(academicYears, ({ many }) => ({
  terms: many(terms),
  classes: many(classes),
}));

export const termsRelations = relations(terms, ({ one }) => ({
  academicYear: one(academicYears, {
    fields: [terms.academicYearId],
    references: [academicYears.id],
  }),
}));

export const levelsRelations = relations(levels, ({ many }) => ({
  classes: many(classes),
}));

export const seriesRelations = relations(series, ({ many }) => ({
  classes: many(classes),
}));

export const classroomsRelations = relations(classrooms, ({ many }) => ({
  classes: many(classes),
  timetableSlots: many(timetableSlots),
}));

export const classesRelations = relations(classes, ({ one, many }) => ({
  academicYear: one(academicYears, {
    fields: [classes.academicYearId],
    references: [academicYears.id],
  }),
  level: one(levels, {
    fields: [classes.levelId],
    references: [levels.id],
  }),
  series: one(series, {
    fields: [classes.seriesId],
    references: [series.id],
  }),
  classroom: one(classrooms, {
    fields: [classes.classroomId],
    references: [classrooms.id],
  }),
  homeroomTeacher: one(teachers, {
    fields: [classes.homeroomTeacherId],
    references: [teachers.id],
  }),
  enrollments: many(enrollments),
}));

// ==========================================
// MODULE 4 : ÉLÈVES & INSCRIPTIONS ANNUELLES
// ==========================================

export const students = sqliteTable(
  'students',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    matricule: text('matricule').notNull().unique(),
    userId: integer('user_id').references(() => users.id, { onDelete: 'set null' }),
    firstName: text('first_name').notNull(),
    lastName: text('last_name').notNull(),
    gender: text('gender').notNull(), // M | F
    dateOfBirth: text('date_of_birth').notNull(),
    placeOfBirth: text('place_of_birth').notNull().default(''),
    nationality: text('nationality').notNull().default(''),
    address: text('address').notNull().default(''),
    phone: text('phone').notNull().default(''),
    email: text('email').notNull().default(''),
    photoUrl: text('photo_url'),
    medicalNotes: text('medical_notes').notNull().default(''),
    isArchived: integer('is_archived', { mode: 'boolean' }).notNull().default(false),
    archivedAt: integer('archived_at', { mode: 'timestamp_ms' }),
    createdAt: integer('created_at', { mode: 'timestamp_ms' })
      .default(nowMsSql)
      .$defaultFn(() => new Date())
      .notNull(),
    updatedAt: integer('updated_at', { mode: 'timestamp_ms' })
      .default(nowMsSql)
      .$defaultFn(() => new Date())
      .$onUpdate(() => new Date())
      .notNull(),
  },
  (table) => [
    index('students_name_idx').on(table.lastName, table.firstName),
    index('students_archived_idx').on(table.isArchived),
  ]
);

export const enrollments = sqliteTable(
  'enrollments',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    studentId: integer('student_id')
      .references(() => students.id, { onDelete: 'cascade' })
      .notNull(),
    academicYearId: integer('academic_year_id')
      .references(() => academicYears.id, { onDelete: 'restrict' })
      .notNull(),
    classId: integer('class_id')
      .references(() => classes.id, { onDelete: 'restrict' })
      .notNull(),
    enrollmentDate: text('enrollment_date').notNull(),
    status: text('status').notNull().default('ACTIVE'), // ACTIVE | TRANSFERRED | WITHDRAWN | COMPLETED
    notes: text('notes').notNull().default(''),
    createdAt: integer('created_at', { mode: 'timestamp_ms' })
      .default(nowMsSql)
      .$defaultFn(() => new Date())
      .notNull(),
    updatedAt: integer('updated_at', { mode: 'timestamp_ms' })
      .default(nowMsSql)
      .$defaultFn(() => new Date())
      .$onUpdate(() => new Date())
      .notNull(),
  },
  (table) => [
    uniqueIndex('enrollments_student_year_uidx').on(table.studentId, table.academicYearId),
    index('enrollments_class_idx').on(table.classId),
    index('enrollments_year_idx').on(table.academicYearId),
  ]
);

// ==========================================
// MODULE 5 : ENSEIGNANTS
// ==========================================

export const teachers = sqliteTable(
  'teachers',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    employeeCode: text('employee_code').notNull().unique(),
    userId: integer('user_id').references(() => users.id, { onDelete: 'set null' }),
    firstName: text('first_name').notNull(),
    lastName: text('last_name').notNull(),
    email: text('email').notNull().unique(),
    phone: text('phone').notNull().default(''),
    specialty: text('specialty').notNull(),
    qualification: text('qualification').notNull().default(''),
    contractType: text('contract_type').notNull().default('PERMANENT'), // PERMANENT | CONTRACT | PART_TIME
    hireDate: text('hire_date'),
    photoUrl: text('photo_url'),
    isActive: integer('is_active', { mode: 'boolean' }).notNull().default(true),
    createdAt: integer('created_at', { mode: 'timestamp_ms' })
      .default(nowMsSql)
      .$defaultFn(() => new Date())
      .notNull(),
    updatedAt: integer('updated_at', { mode: 'timestamp_ms' })
      .default(nowMsSql)
      .$defaultFn(() => new Date())
      .$onUpdate(() => new Date())
      .notNull(),
  },
  (table) => [
    index('teachers_name_idx').on(table.lastName, table.firstName),
    index('teachers_specialty_idx').on(table.specialty),
  ]
);

// ==========================================
// MODULE 6 : PARENTS & RESPONSABLES LÉGAUX
// ==========================================

export const guardians = sqliteTable(
  'guardians',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    userId: integer('user_id').references(() => users.id, { onDelete: 'set null' }),
    firstName: text('first_name').notNull(),
    lastName: text('last_name').notNull(),
    email: text('email').notNull().default(''),
    phone: text('phone').notNull(),
    secondaryPhone: text('secondary_phone').notNull().default(''),
    address: text('address').notNull().default(''),
    profession: text('profession').notNull().default(''),
    createdAt: integer('created_at', { mode: 'timestamp_ms' })
      .default(nowMsSql)
      .$defaultFn(() => new Date())
      .notNull(),
    updatedAt: integer('updated_at', { mode: 'timestamp_ms' })
      .default(nowMsSql)
      .$defaultFn(() => new Date())
      .$onUpdate(() => new Date())
      .notNull(),
  },
  (table) => [index('guardians_name_idx').on(table.lastName, table.firstName)]
);

export const studentGuardians = sqliteTable(
  'student_guardians',
  {
    studentId: integer('student_id')
      .references(() => students.id, { onDelete: 'cascade' })
      .notNull(),
    guardianId: integer('guardian_id')
      .references(() => guardians.id, { onDelete: 'cascade' })
      .notNull(),
    relationship: text('relationship').notNull().default('LEGAL_GUARDIAN'), // FATHER | MOTHER | LEGAL_GUARDIAN | OTHER
    isPrimaryContact: integer('is_primary_contact', { mode: 'boolean' }).notNull().default(false),
    hasLegalCustody: integer('has_legal_custody', { mode: 'boolean' }).notNull().default(true),
    canPickup: integer('can_pickup', { mode: 'boolean' }).notNull().default(true),
    createdAt: integer('created_at', { mode: 'timestamp_ms' })
      .default(nowMsSql)
      .$defaultFn(() => new Date())
      .notNull(),
  },
  (table) => [primaryKey({ columns: [table.studentId, table.guardianId] })]
);

export const studentsRelations = relations(students, ({ one, many }) => ({
  user: one(users, { fields: [students.userId], references: [users.id] }),
  enrollments: many(enrollments),
  studentGuardians: many(studentGuardians),
}));

export const enrollmentsRelations = relations(enrollments, ({ one }) => ({
  student: one(students, {
    fields: [enrollments.studentId],
    references: [students.id],
  }),
  academicYear: one(academicYears, {
    fields: [enrollments.academicYearId],
    references: [academicYears.id],
  }),
  class: one(classes, {
    fields: [enrollments.classId],
    references: [classes.id],
  }),
}));

export const teachersRelations = relations(teachers, ({ one }) => ({
  user: one(users, { fields: [teachers.userId], references: [users.id] }),
}));

export const guardiansRelations = relations(guardians, ({ one, many }) => ({
  user: one(users, { fields: [guardians.userId], references: [users.id] }),
  studentGuardians: many(studentGuardians),
}));

export const studentGuardiansRelations = relations(studentGuardians, ({ one }) => ({
  student: one(students, {
    fields: [studentGuardians.studentId],
    references: [students.id],
  }),
  guardian: one(guardians, {
    fields: [studentGuardians.guardianId],
    references: [guardians.id],
  }),
}));

// ==========================================
// MODULE 8 (SOCLE TEMPS RÉEL) : PRÉSENCES & ABSENCES
// ==========================================

export const studentAttendances = sqliteTable(
  'student_attendances',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    studentId: integer('student_id')
      .references(() => students.id, { onDelete: 'cascade' })
      .notNull(),
    classId: integer('class_id')
      .references(() => classes.id, { onDelete: 'cascade' })
      .notNull(),
    academicYearId: integer('academic_year_id')
      .references(() => academicYears.id, { onDelete: 'restrict' })
      .notNull(),
    attendanceDate: text('attendance_date').notNull(),
    status: text('status').notNull().default('PRESENT'), // PRESENT | ABSENT | LATE | EXCUSED
    reason: text('reason').notNull().default(''),
    isJustified: integer('is_justified', { mode: 'boolean' }).notNull().default(false),
    recordedByUserId: integer('recorded_by_user_id').references(() => users.id, {
      onDelete: 'set null',
    }),
    createdAt: integer('created_at', { mode: 'timestamp_ms' })
      .default(nowMsSql)
      .$defaultFn(() => new Date())
      .notNull(),
    updatedAt: integer('updated_at', { mode: 'timestamp_ms' })
      .default(nowMsSql)
      .$defaultFn(() => new Date())
      .$onUpdate(() => new Date())
      .notNull(),
  },
  (table) => [
    uniqueIndex('student_attendances_student_date_uidx').on(
      table.studentId,
      table.attendanceDate
    ),
    index('student_attendances_date_status_idx').on(
      table.attendanceDate,
      table.status
    ),
    index('student_attendances_class_date_idx').on(
      table.classId,
      table.attendanceDate
    ),
  ]
);

export const studentAttendancesRelations = relations(studentAttendances, ({ one }) => ({
  student: one(students, {
    fields: [studentAttendances.studentId],
    references: [students.id],
  }),
  class: one(classes, {
    fields: [studentAttendances.classId],
    references: [classes.id],
  }),
  academicYear: one(academicYears, {
    fields: [studentAttendances.academicYearId],
    references: [academicYears.id],
  }),
  recordedBy: one(users, {
    fields: [studentAttendances.recordedByUserId],
    references: [users.id],
  }),
}));

// ==========================================
// NOTIFICATIONS & ÉVÉNEMENTS SCOLAIRES À VENIR
// ==========================================

export const schoolEvents = sqliteTable(
  'school_events',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    title: text('title').notNull(),
    category: text('category').notNull().default('OTHER'), // EXAM | MEETING | HOLIDAY | OTHER
    description: text('description').notNull().default(''),
    startDate: text('start_date').notNull(),
    endDate: text('end_date'),
    startTime: text('start_time').notNull().default(''),
    location: text('location').notNull().default(''),
    targetAudience: text('target_audience').notNull().default('ALL'), // ALL | STAFF | TEACHERS | STUDENTS_PARENTS
    isAdministrative: integer('is_administrative', { mode: 'boolean' }).notNull().default(false),
    color: text('color').notNull().default('#1e4ed8'),
    academicYearId: integer('academic_year_id').references(() => academicYears.id, {
      onDelete: 'set null',
    }),
    createdByUserId: integer('created_by_user_id').references(() => users.id, {
      onDelete: 'set null',
    }),
    createdAt: integer('created_at', { mode: 'timestamp_ms' })
      .default(nowMsSql)
      .$defaultFn(() => new Date())
      .notNull(),
    updatedAt: integer('updated_at', { mode: 'timestamp_ms' })
      .default(nowMsSql)
      .$defaultFn(() => new Date())
      .$onUpdate(() => new Date())
      .notNull(),
  },
  (table) => [
    index('school_events_start_date_idx').on(table.startDate),
    index('school_events_category_idx').on(table.category),
  ]
);

export const schoolEventsRelations = relations(schoolEvents, ({ one }) => ({
  academicYear: one(academicYears, {
    fields: [schoolEvents.academicYearId],
    references: [academicYears.id],
  }),
  createdBy: one(users, {
    fields: [schoolEvents.createdByUserId],
    references: [users.id],
  }),
}));

// ==========================================
// PHASE 2 — MODULE 7 : MATIÈRES, COEFFICIENTS & AFFECTATIONS
// ==========================================

export const subjects = sqliteTable(
  'subjects',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    code: text('code').notNull().unique(),
    name: text('name').notNull(),
    department: text('department').notNull().default('Général'),
    color: text('color').notNull().default('#1e4ed8'),
    disciplineColor: text('discipline_color').notNull().default('#1e4ed8'),
    displayOrder: integer('display_order').notNull().default(100),
    seriesGroup: text('series_group').notNull().default('GENERAL'), // GENERAL | SCIENTIFIC | LITERARY | OSE | TECHNICAL
    defaultCoefficient: text('default_coefficient').notNull().default('1.0'),
    description: text('description').notNull().default(''),
    isActive: integer('is_active', { mode: 'boolean' }).notNull().default(true),
    createdAt: integer('created_at', { mode: 'timestamp_ms' })
      .default(nowMsSql)
      .$defaultFn(() => new Date())
      .notNull(),
    updatedAt: integer('updated_at', { mode: 'timestamp_ms' })
      .default(nowMsSql)
      .$defaultFn(() => new Date())
      .$onUpdate(() => new Date())
      .notNull(),
  },
  (table) => [
    index('subjects_name_idx').on(table.name),
    index('subjects_department_idx').on(table.department),
  ]
);

export const classSubjects = sqliteTable(
  'class_subjects',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    classId: integer('class_id')
      .references(() => classes.id, { onDelete: 'cascade' })
      .notNull(),
    subjectId: integer('subject_id')
      .references(() => subjects.id, { onDelete: 'restrict' })
      .notNull(),
    teacherId: integer('teacher_id').references(() => teachers.id, {
      onDelete: 'set null',
    }),
    coefficient: text('coefficient').notNull().default('1.0'),
    weeklyHours: text('weekly_hours').notNull().default('2.0'),
    displayOrder: integer('display_order').notNull().default(100),
    isOptional: integer('is_optional', { mode: 'boolean' }).notNull().default(false),
    createdAt: integer('created_at', { mode: 'timestamp_ms' })
      .default(nowMsSql)
      .$defaultFn(() => new Date())
      .notNull(),
    updatedAt: integer('updated_at', { mode: 'timestamp_ms' })
      .default(nowMsSql)
      .$defaultFn(() => new Date())
      .$onUpdate(() => new Date())
      .notNull(),
  },
  (table) => [
    uniqueIndex('class_subjects_class_subject_uidx').on(table.classId, table.subjectId),
    index('class_subjects_class_idx').on(table.classId),
    index('class_subjects_subject_idx').on(table.subjectId),
    index('class_subjects_teacher_idx').on(table.teacherId),
  ]
);

export const subjectsRelations = relations(subjects, ({ many }) => ({
  classSubjects: many(classSubjects),
}));

export const classSubjectsRelations = relations(classSubjects, ({ one, many }) => ({
  class: one(classes, {
    fields: [classSubjects.classId],
    references: [classes.id],
  }),
  subject: one(subjects, {
    fields: [classSubjects.subjectId],
    references: [subjects.id],
  }),
  teacher: one(teachers, {
    fields: [classSubjects.teacherId],
    references: [teachers.id],
  }),
  assessments: many(assessments),
  timetableSlots: many(timetableSlots),
}));

// ==========================================
// PHASE 2 — MODULE 8 : ÉVALUATIONS & NOTES
// ==========================================

export const assessmentGroups = sqliteTable(
  'assessment_groups',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    academicYearId: integer('academic_year_id')
      .references(() => academicYears.id, { onDelete: 'cascade' })
      .notNull(),
    termId: integer('term_id')
      .references(() => terms.id, { onDelete: 'restrict' })
      .notNull(),
    levelId: integer('level_id')
      .references(() => levels.id, { onDelete: 'restrict' })
      .notNull(),
    seriesId: integer('series_id').references(() => series.id, {
      onDelete: 'set null',
    }),
    title: text('title').notNull(),
    assessmentType: text('assessment_type').notNull().default('TEST'), // QUIZ | TEST | EXAM | ORAL | PRACTICAL
    assessmentDate: text('assessment_date').notNull(),
    maxScore: text('max_score').notNull().default('20.00'),
    weight: text('weight').notNull().default('1.00'),
    description: text('description').notNull().default(''),
    isPublished: integer('is_published', { mode: 'boolean' }).notNull().default(false),
    createdByUserId: integer('created_by_user_id').references(() => users.id, {
      onDelete: 'set null',
    }),
    createdAt: integer('created_at', { mode: 'timestamp_ms' })
      .default(nowMsSql)
      .$defaultFn(() => new Date())
      .notNull(),
    updatedAt: integer('updated_at', { mode: 'timestamp_ms' })
      .default(nowMsSql)
      .$defaultFn(() => new Date())
      .$onUpdate(() => new Date())
      .notNull(),
  },
  (table) => [
    index('assessment_groups_cohort_term_idx').on(
      table.academicYearId,
      table.termId,
      table.levelId
    ),
    index('assessment_groups_term_idx').on(table.termId),
    index('assessment_groups_date_idx').on(table.assessmentDate),
  ]
);

export const assessments = sqliteTable(
  'assessments',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    groupId: integer('group_id').references(() => assessmentGroups.id, {
      onDelete: 'cascade',
    }),
    classSubjectId: integer('class_subject_id')
      .references(() => classSubjects.id, { onDelete: 'cascade' })
      .notNull(),
    termId: integer('term_id')
      .references(() => terms.id, { onDelete: 'restrict' })
      .notNull(),
    title: text('title').notNull(),
    assessmentType: text('assessment_type').notNull().default('TEST'), // QUIZ | TEST | EXAM | ORAL | PRACTICAL
    assessmentDate: text('assessment_date').notNull(),
    maxScore: text('max_score').notNull().default('20.00'),
    weight: text('weight').notNull().default('1.00'),
    description: text('description').notNull().default(''),
    isPublished: integer('is_published', { mode: 'boolean' }).notNull().default(false),
    createdByUserId: integer('created_by_user_id').references(() => users.id, {
      onDelete: 'set null',
    }),
    createdAt: integer('created_at', { mode: 'timestamp_ms' })
      .default(nowMsSql)
      .$defaultFn(() => new Date())
      .notNull(),
    updatedAt: integer('updated_at', { mode: 'timestamp_ms' })
      .default(nowMsSql)
      .$defaultFn(() => new Date())
      .$onUpdate(() => new Date())
      .notNull(),
  },
  (table) => [
    index('assessments_group_idx').on(table.groupId),
    index('assessments_class_subject_idx').on(table.classSubjectId),
    index('assessments_term_idx').on(table.termId),
    index('assessments_date_idx').on(table.assessmentDate),
  ]
);

export const grades = sqliteTable(
  'grades',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    assessmentId: integer('assessment_id')
      .references(() => assessments.id, { onDelete: 'cascade' })
      .notNull(),
    studentId: integer('student_id')
      .references(() => students.id, { onDelete: 'cascade' })
      .notNull(),
    score: text('score'),
    isAbsent: integer('is_absent', { mode: 'boolean' }).notNull().default(false),
    comment: text('comment').notNull().default(''),
    gradedByUserId: integer('graded_by_user_id').references(() => users.id, {
      onDelete: 'set null',
    }),
    createdAt: integer('created_at', { mode: 'timestamp_ms' })
      .default(nowMsSql)
      .$defaultFn(() => new Date())
      .notNull(),
    updatedAt: integer('updated_at', { mode: 'timestamp_ms' })
      .default(nowMsSql)
      .$defaultFn(() => new Date())
      .$onUpdate(() => new Date())
      .notNull(),
  },
  (table) => [
    uniqueIndex('grades_assessment_student_uidx').on(table.assessmentId, table.studentId),
    index('grades_student_idx').on(table.studentId),
  ]
);

export const assessmentGroupsRelations = relations(assessmentGroups, ({ one, many }) => ({
  academicYear: one(academicYears, {
    fields: [assessmentGroups.academicYearId],
    references: [academicYears.id],
  }),
  term: one(terms, {
    fields: [assessmentGroups.termId],
    references: [terms.id],
  }),
  level: one(levels, {
    fields: [assessmentGroups.levelId],
    references: [levels.id],
  }),
  series: one(series, {
    fields: [assessmentGroups.seriesId],
    references: [series.id],
  }),
  createdBy: one(users, {
    fields: [assessmentGroups.createdByUserId],
    references: [users.id],
  }),
  assessments: many(assessments),
}));

export const assessmentsRelations = relations(assessments, ({ one, many }) => ({
  group: one(assessmentGroups, {
    fields: [assessments.groupId],
    references: [assessmentGroups.id],
  }),
  classSubject: one(classSubjects, {
    fields: [assessments.classSubjectId],
    references: [classSubjects.id],
  }),
  term: one(terms, {
    fields: [assessments.termId],
    references: [terms.id],
  }),
  createdBy: one(users, {
    fields: [assessments.createdByUserId],
    references: [users.id],
  }),
  grades: many(grades),
}));

export const gradesRelations = relations(grades, ({ one }) => ({
  assessment: one(assessments, {
    fields: [grades.assessmentId],
    references: [assessments.id],
  }),
  student: one(students, {
    fields: [grades.studentId],
    references: [students.id],
  }),
  gradedBy: one(users, {
    fields: [grades.gradedByUserId],
    references: [users.id],
  }),
}));

// ==========================================
// PHASE 2 — MODULE 9 : BULLETINS SCOLAIRES & PDF
// ==========================================

export const reportCards = sqliteTable(
  'report_cards',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    studentId: integer('student_id')
      .references(() => students.id, { onDelete: 'cascade' })
      .notNull(),
    classId: integer('class_id')
      .references(() => classes.id, { onDelete: 'cascade' })
      .notNull(),
    termId: integer('term_id')
      .references(() => terms.id, { onDelete: 'restrict' })
      .notNull(),
    generalAverage: text('general_average'),
    classAverage: text('class_average'),
    cohortLabel: text('cohort_label').notNull().default(''),
    cohortAverage: text('cohort_average'),
    cohortClassCount: integer('cohort_class_count').notNull().default(1),
    rank: integer('rank'),
    totalStudents: integer('total_students').notNull().default(0),
    levelRank: integer('level_rank'),
    levelTotalStudents: integer('level_total_students').notNull().default(0),
    promotionDecision: text('promotion_decision').notNull().default('A_DELIBERER'), // ADMIS | REDOUBLE | ORIENTE | EXCLU | A_DELIBERER
    absencesCount: integer('absences_count').notNull().default(0),
    latesCount: integer('lates_count').notNull().default(0),
    honorMention: text('honor_mention').notNull().default(''),
    councilRemark: text('council_remark').notNull().default(''),
    status: text('status').notNull().default('DRAFT'), // DRAFT | VALIDATED
    validatedByUserId: integer('validated_by_user_id').references(() => users.id, {
      onDelete: 'set null',
    }),
    validatedAt: integer('validated_at', { mode: 'timestamp_ms' }),
    verificationCode: text('verification_code'),
    verificationSeal: text('verification_seal'),
    verificationQrText: text('verification_qr_text'),
    signatureVersion: integer('signature_version').notNull().default(1),
    signingKeyId: text('signing_key_id').notNull().default('legacy'),
    createdAt: integer('created_at', { mode: 'timestamp_ms' })
      .default(nowMsSql)
      .$defaultFn(() => new Date())
      .notNull(),
    updatedAt: integer('updated_at', { mode: 'timestamp_ms' })
      .default(nowMsSql)
      .$defaultFn(() => new Date())
      .$onUpdate(() => new Date())
      .notNull(),
  },
  (table) => [
    uniqueIndex('report_cards_student_term_uidx').on(table.studentId, table.termId),
    uniqueIndex('report_cards_verification_code_uidx').on(table.verificationCode),
    index('report_cards_class_term_idx').on(table.classId, table.termId),
  ]
);

export const revokedReportCardCodes = sqliteTable(
  'revoked_report_card_codes',
  {
    code: text('code').primaryKey(),
    reportCardId: integer('report_card_id'),
    reason: text('reason').notNull().default('REOPENED'),
    revokedAt: integer('revoked_at', { mode: 'timestamp_ms' })
      .default(nowMsSql)
      .$defaultFn(() => new Date())
      .notNull(),
  },
  (table) => [index('revoked_report_card_codes_card_idx').on(table.reportCardId)]
);

export const revokedSessionJtis = sqliteTable(
  'revoked_session_jtis',
  {
    jti: text('jti').primaryKey(),
    userId: integer('user_id').references(() => users.id, { onDelete: 'cascade' }),
    expiresAt: integer('expires_at').notNull(), // epoch seconds
    revokedAt: integer('revoked_at', { mode: 'timestamp_ms' })
      .default(nowMsSql)
      .$defaultFn(() => new Date())
      .notNull(),
  },
  (table) => [index('revoked_session_jtis_expires_idx').on(table.expiresAt)]
);

export const loginAttempts = sqliteTable(
  'login_attempts',
  {
    attemptKey: text('attempt_key').primaryKey(),
    email: text('email').notNull(),
    ipAddress: text('ip_address').notNull(),
    failures: integer('failures').notNull().default(0),
    lockedUntil: integer('locked_until').notNull().default(0), // epoch ms
    lastSeenAt: integer('last_seen_at').notNull().default(0), // epoch ms
  },
  (table) => [index('login_attempts_locked_idx').on(table.lockedUntil)]
);

export const reportCardSubjectRemarks = sqliteTable(
  'report_card_subject_remarks',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    reportCardId: integer('report_card_id')
      .references(() => reportCards.id, { onDelete: 'cascade' })
      .notNull(),
    classSubjectId: integer('class_subject_id')
      .references(() => classSubjects.id, { onDelete: 'cascade' })
      .notNull(),
    subjectAverage: text('subject_average'),
    classSubjectAverage: text('class_subject_average'),
    coefficient: text('coefficient').notNull().default('1.0'),
    teacherRemark: text('teacher_remark').notNull().default(''),
    updatedAt: integer('updated_at', { mode: 'timestamp_ms' })
      .default(nowMsSql)
      .$defaultFn(() => new Date())
      .$onUpdate(() => new Date())
      .notNull(),
  },
  (table) => [
    uniqueIndex('report_card_remarks_card_cs_uidx').on(
      table.reportCardId,
      table.classSubjectId
    ),
  ]
);

export const reportCardsRelations = relations(reportCards, ({ one, many }) => ({
  student: one(students, {
    fields: [reportCards.studentId],
    references: [students.id],
  }),
  class: one(classes, {
    fields: [reportCards.classId],
    references: [classes.id],
  }),
  term: one(terms, {
    fields: [reportCards.termId],
    references: [terms.id],
  }),
  validatedBy: one(users, {
    fields: [reportCards.validatedByUserId],
    references: [users.id],
  }),
  subjectRemarks: many(reportCardSubjectRemarks),
}));

export const reportCardSubjectRemarksRelations = relations(
  reportCardSubjectRemarks,
  ({ one }) => ({
    reportCard: one(reportCards, {
      fields: [reportCardSubjectRemarks.reportCardId],
      references: [reportCards.id],
    }),
    classSubject: one(classSubjects, {
      fields: [reportCardSubjectRemarks.classSubjectId],
      references: [classSubjects.id],
    }),
  })
);

// ==========================================
// PHASE 3 : EMPLOIS DU TEMPS HEBDOMADAIRES
// ==========================================

export const timetableSlots = sqliteTable(
  'timetable_slots',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    classSubjectId: integer('class_subject_id')
      .references(() => classSubjects.id, { onDelete: 'cascade' })
      .notNull(),
    classroomId: integer('classroom_id').references(() => classrooms.id, {
      onDelete: 'set null',
    }),
    dayOfWeek: integer('day_of_week').notNull(), // 1 = Lundi ... 6 = Samedi
    startTime: text('start_time').notNull(), // HH:MM
    endTime: text('end_time').notNull(), // HH:MM
    slotType: text('slot_type').notNull().default('COURSE'), // COURSE | LAB | TUTORIAL | EXAM_PREP
    notes: text('notes').notNull().default(''),
    createdByUserId: integer('created_by_user_id').references(() => users.id, {
      onDelete: 'set null',
    }),
    createdAt: integer('created_at', { mode: 'timestamp_ms' })
      .default(nowMsSql)
      .$defaultFn(() => new Date())
      .notNull(),
    updatedAt: integer('updated_at', { mode: 'timestamp_ms' })
      .default(nowMsSql)
      .$defaultFn(() => new Date())
      .$onUpdate(() => new Date())
      .notNull(),
  },
  (table) => [
    index('timetable_slots_class_subject_idx').on(table.classSubjectId),
    index('timetable_slots_classroom_idx').on(table.classroomId),
    index('timetable_slots_day_time_idx').on(table.dayOfWeek, table.startTime),
  ]
);

export const timetableSlotsRelations = relations(timetableSlots, ({ one }) => ({
  classSubject: one(classSubjects, {
    fields: [timetableSlots.classSubjectId],
    references: [classSubjects.id],
  }),
  classroom: one(classrooms, {
    fields: [timetableSlots.classroomId],
    references: [classrooms.id],
  }),
  createdBy: one(users, {
    fields: [timetableSlots.createdByUserId],
    references: [users.id],
  }),
}));

// ==========================================
// MODULE MULTI-ÉCOLES & SYNCHRONISATION
// ==========================================

export const schools = sqliteTable(
  'schools',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    name: text('name').notNull(),
    normalizedName: text('normalized_name').notNull().unique(),
    passwordHash: text('password_hash').notNull(),
    appName: text('app_name').notNull().default(''),
    appIconUrl: text('app_icon_url').notNull().default(''),
    schoolType: text('school_type').notNull().default('LYCEE_COLLEGE'),
    academicSystem: text('academic_system').notNull().default('TRIMESTER'),
    gradingScale: integer('grading_scale').notNull().default(20),
    currency: text('currency').notNull().default('MGA'),
    address: text('address').notNull().default(''),
    phone: text('phone').notNull().default(''),
    email: text('email').notNull().default(''),
    isActive: integer('is_active', { mode: 'boolean' }).notNull().default(true),
    createdAt: integer('created_at', { mode: 'timestamp_ms' })
      .default(nowMsSql)
      .$defaultFn(() => new Date())
      .notNull(),
    updatedAt: integer('updated_at', { mode: 'timestamp_ms' })
      .default(nowMsSql)
      .$defaultFn(() => new Date())
      .$onUpdate(() => new Date())
      .notNull(),
  },
  (table) => [
    uniqueIndex('schools_normalized_name_idx').on(table.normalizedName),
    index('schools_is_active_idx').on(table.isActive),
  ]
);

export const idempotencyKeys = sqliteTable(
  'idempotency_keys',
  {
    key: text('key').notNull(),
    userId: integer('user_id').notNull().default(0),
    method: text('method').notNull(),
    path: text('path').notNull(),
    requestHash: text('request_hash').notNull(),
    state: text('state').notNull().default('IN_PROGRESS'),
    statusCode: integer('status_code'),
    responseBody: text('response_body'),
    expiresAt: integer('expires_at').notNull(),
    lockedUntil: integer('locked_until'),
    createdAt: integer('created_at', { mode: 'timestamp_ms' })
      .default(nowMsSql)
      .$defaultFn(() => new Date())
      .notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.key, table.userId, table.method, table.path] }),
    index('idempotency_keys_created_at_idx').on(table.createdAt),
    index('idempotency_keys_expires_at_idx').on(table.expiresAt),
  ]
);

export const rateLimitBuckets = sqliteTable(
  'rate_limit_buckets',
  {
    bucketKey: text('bucket_key').primaryKey(),
    hits: integer('hits').notNull().default(0),
    resetAt: integer('reset_at').notNull(), // epoch ms
    updatedAt: integer('updated_at').notNull(), // epoch ms
  },
  (table) => [index('rate_limit_buckets_reset_at_idx').on(table.resetAt)]
);

// ==========================================
// FILIÈRES / CATÉGORIES CYCLE TECHNIQUE (FM, EN, GN, ...)
// ==========================================

export const technicalCategories = sqliteTable('technical_categories', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  code: text('code').notNull().unique(),
  name: text('name').notNull(),
  description: text('description').notNull().default(''),
  isActive: integer('is_active', { mode: 'boolean' }).notNull().default(true),
  createdAt: integer('created_at', { mode: 'timestamp_ms' })
    .default(nowMsSql)
    .$defaultFn(() => new Date())
    .notNull(),
  updatedAt: integer('updated_at', { mode: 'timestamp_ms' })
    .default(nowMsSql)
    .$defaultFn(() => new Date())
    .$onUpdate(() => new Date())
    .notNull(),
});

// ==========================================
// EMPLOIS DU TEMPS — PAUSES & RÉCRÉATIONS
// ==========================================

export const timetableBreaks = sqliteTable(
  'timetable_breaks',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    academicYearId: integer('academic_year_id')
      .references(() => academicYears.id, { onDelete: 'cascade' })
      .notNull(),
    label: text('label').notNull(),
    breakType: text('break_type').notNull().default('RECESS'), // RECESS | LUNCH | OTHER
    dayOfWeek: integer('day_of_week'), // null = tous les jours, ou 1..6
    startTime: text('start_time').notNull(),
    endTime: text('end_time').notNull(),
    sortOrder: integer('sort_order').notNull().default(1),
    isActive: integer('is_active', { mode: 'boolean' }).notNull().default(true),
    createdAt: integer('created_at', { mode: 'timestamp_ms' })
      .default(nowMsSql)
      .$defaultFn(() => new Date())
      .notNull(),
    updatedAt: integer('updated_at', { mode: 'timestamp_ms' })
      .default(nowMsSql)
      .$defaultFn(() => new Date())
      .$onUpdate(() => new Date())
      .notNull(),
  },
  (table) => [
    index('timetable_breaks_year_idx').on(table.academicYearId),
    index('timetable_breaks_day_time_idx').on(table.dayOfWeek, table.startTime),
  ]
);

// ==========================================
// EXAMENS, SURVEILLANTS, DÉLIBÉRATIONS & PV
// ==========================================

export const examSessions = sqliteTable(
  'exam_sessions',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    academicYearId: integer('academic_year_id')
      .references(() => academicYears.id, { onDelete: 'cascade' })
      .notNull(),
    termId: integer('term_id').references(() => terms.id, { onDelete: 'set null' }),
    levelId: integer('level_id').references(() => levels.id, { onDelete: 'set null' }),
    seriesId: integer('series_id').references(() => series.id, { onDelete: 'set null' }),
    name: text('name').notNull(),
    examType: text('exam_type').notNull().default('TRIMESTRIEL'), // TRIMESTRIEL | BLANC | NATIONAL | RATTRAPAGE | INTERNE
    startDate: text('start_date').notNull(),
    endDate: text('end_date').notNull(),
    status: text('status').notNull().default('PLANNED'), // PLANNED | IN_PROGRESS | DELIBERATION | CLOSED
    notes: text('notes').notNull().default(''),
    createdByUserId: integer('created_by_user_id').references(() => users.id, {
      onDelete: 'set null',
    }),
    createdAt: integer('created_at', { mode: 'timestamp_ms' })
      .default(nowMsSql)
      .$defaultFn(() => new Date())
      .notNull(),
    updatedAt: integer('updated_at', { mode: 'timestamp_ms' })
      .default(nowMsSql)
      .$defaultFn(() => new Date())
      .$onUpdate(() => new Date())
      .notNull(),
  },
  (table) => [
    index('exam_sessions_year_idx').on(table.academicYearId),
    index('exam_sessions_dates_idx').on(table.startDate, table.endDate),
  ]
);

export const examPapers = sqliteTable(
  'exam_papers',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    sessionId: integer('session_id')
      .references(() => examSessions.id, { onDelete: 'cascade' })
      .notNull(),
    subjectId: integer('subject_id')
      .references(() => subjects.id, { onDelete: 'restrict' })
      .notNull(),
    classId: integer('class_id').references(() => classes.id, { onDelete: 'set null' }),
    classroomId: integer('classroom_id').references(() => classrooms.id, { onDelete: 'set null' }),
    examDate: text('exam_date').notNull(),
    startTime: text('start_time').notNull(),
    endTime: text('end_time').notNull(),
    maxScore: text('max_score').notNull().default('20.00'),
    coefficient: text('coefficient').notNull().default('1.0'),
    notes: text('notes').notNull().default(''),
    createdAt: integer('created_at', { mode: 'timestamp_ms' })
      .default(nowMsSql)
      .$defaultFn(() => new Date())
      .notNull(),
    updatedAt: integer('updated_at', { mode: 'timestamp_ms' })
      .default(nowMsSql)
      .$defaultFn(() => new Date())
      .$onUpdate(() => new Date())
      .notNull(),
  },
  (table) => [
    index('exam_papers_session_idx').on(table.sessionId),
    index('exam_papers_date_idx').on(table.examDate),
  ]
);

export const examCandidates = sqliteTable(
  'exam_candidates',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    sessionId: integer('session_id')
      .references(() => examSessions.id, { onDelete: 'cascade' })
      .notNull(),
    studentId: integer('student_id')
      .references(() => students.id, { onDelete: 'cascade' })
      .notNull(),
    classId: integer('class_id')
      .references(() => classes.id, { onDelete: 'restrict' })
      .notNull(),
    candidateNumber: text('candidate_number').notNull().default(''),
    status: text('status').notNull().default('REGISTERED'), // REGISTERED | PRESENT | ABSENT | DISQUALIFIED
    finalAverage: text('final_average'),
    rank: integer('rank'),
    decision: text('decision').notNull().default('A_DELIBERER'), // ADMIS | REDOUBLE | ORIENTE | EXCLU | A_DELIBERER
    mention: text('mention').notNull().default(''),
    notes: text('notes').notNull().default(''),
    createdAt: integer('created_at', { mode: 'timestamp_ms' })
      .default(nowMsSql)
      .$defaultFn(() => new Date())
      .notNull(),
    updatedAt: integer('updated_at', { mode: 'timestamp_ms' })
      .default(nowMsSql)
      .$defaultFn(() => new Date())
      .$onUpdate(() => new Date())
      .notNull(),
  },
  (table) => [
    uniqueIndex('exam_candidates_session_student_uidx').on(table.sessionId, table.studentId),
    index('exam_candidates_session_idx').on(table.sessionId),
  ]
);

export const examInvigilators = sqliteTable(
  'exam_invigilators',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    paperId: integer('paper_id')
      .references(() => examPapers.id, { onDelete: 'cascade' })
      .notNull(),
    teacherId: integer('teacher_id').references(() => teachers.id, { onDelete: 'set null' }),
    userId: integer('user_id').references(() => users.id, { onDelete: 'set null' }),
    role: text('role').notNull().default('INVIGILATOR'), // CHIEF | INVIGILATOR
    notes: text('notes').notNull().default(''),
    createdAt: integer('created_at', { mode: 'timestamp_ms' })
      .default(nowMsSql)
      .$defaultFn(() => new Date())
      .notNull(),
  },
  (table) => [index('exam_invigilators_paper_idx').on(table.paperId)]
);

export const examResults = sqliteTable(
  'exam_results',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    paperId: integer('paper_id')
      .references(() => examPapers.id, { onDelete: 'cascade' })
      .notNull(),
    candidateId: integer('candidate_id')
      .references(() => examCandidates.id, { onDelete: 'cascade' })
      .notNull(),
    score: text('score'),
    isAbsent: integer('is_absent', { mode: 'boolean' }).notNull().default(false),
    comment: text('comment').notNull().default(''),
    recordedByUserId: integer('recorded_by_user_id').references(() => users.id, {
      onDelete: 'set null',
    }),
    createdAt: integer('created_at', { mode: 'timestamp_ms' })
      .default(nowMsSql)
      .$defaultFn(() => new Date())
      .notNull(),
    updatedAt: integer('updated_at', { mode: 'timestamp_ms' })
      .default(nowMsSql)
      .$defaultFn(() => new Date())
      .$onUpdate(() => new Date())
      .notNull(),
  },
  (table) => [
    uniqueIndex('exam_results_paper_candidate_uidx').on(table.paperId, table.candidateId),
    index('exam_results_candidate_idx').on(table.candidateId),
  ]
);

export const examDeliberations = sqliteTable(
  'exam_deliberations',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    sessionId: integer('session_id')
      .references(() => examSessions.id, { onDelete: 'cascade' })
      .notNull(),
    deliberationDate: text('deliberation_date').notNull(),
    presidentName: text('president_name').notNull().default(''),
    secretaryName: text('secretary_name').notNull().default(''),
    summaryNotes: text('summary_notes').notNull().default(''),
    passThreshold: text('pass_threshold').notNull().default('10.0'),
    pvNumber: text('pv_number'),
    status: text('status').notNull().default('DRAFT'), // DRAFT | VALIDATED
    validatedByUserId: integer('validated_by_user_id').references(() => users.id, {
      onDelete: 'set null',
    }),
    validatedAt: integer('validated_at', { mode: 'timestamp_ms' }),
    createdAt: integer('created_at', { mode: 'timestamp_ms' })
      .default(nowMsSql)
      .$defaultFn(() => new Date())
      .notNull(),
    updatedAt: integer('updated_at', { mode: 'timestamp_ms' })
      .default(nowMsSql)
      .$defaultFn(() => new Date())
      .$onUpdate(() => new Date())
      .notNull(),
  },
  (table) => [
    uniqueIndex('exam_deliberations_pv_number_uidx').on(table.pvNumber),
    index('exam_deliberations_session_idx').on(table.sessionId),
  ]
);

// ==========================================
// ARCHIVES IMMUABLES DE RÉSULTATS
// ==========================================

export const resultArchives = sqliteTable(
  'result_archives',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    title: text('title').notNull(),
    academicYearId: integer('academic_year_id').notNull(),
    academicYearName: text('academic_year_name').notNull(),
    classId: integer('class_id').notNull(),
    className: text('class_name').notNull(),
    levelName: text('level_name').notNull(),
    seriesName: text('series_name').notNull().default(''),
    termId: integer('term_id'),
    termName: text('term_name').notNull(),
    studentsCount: integer('students_count').notNull().default(0),
    classAverage: text('class_average'),
    cohortAverage: text('cohort_average'),
    archivedByUserId: integer('archived_by_user_id').references(() => users.id, {
      onDelete: 'set null',
    }),
    archivedByName: text('archived_by_name').notNull().default(''),
    notes: text('notes').notNull().default(''),
    createdAt: integer('created_at', { mode: 'timestamp_ms' })
      .default(nowMsSql)
      .$defaultFn(() => new Date())
      .notNull(),
  },
  (table) => [
    index('result_archives_year_class_idx').on(table.academicYearId, table.classId),
    index('result_archives_term_idx').on(table.termId),
  ]
);

export const resultArchiveEntries = sqliteTable(
  'result_archive_entries',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    archiveId: integer('archive_id')
      .references(() => resultArchives.id, { onDelete: 'cascade' })
      .notNull(),
    studentId: integer('student_id').notNull(),
    studentMatricule: text('student_matricule').notNull(),
    studentLastName: text('student_last_name').notNull(),
    studentFirstName: text('student_first_name').notNull(),
    generalAverage: text('general_average'),
    classRank: integer('class_rank'),
    levelRank: integer('level_rank'),
    totalStudents: integer('total_students').notNull().default(0),
    absencesCount: integer('absences_count').notNull().default(0),
    latesCount: integer('lates_count').notNull().default(0),
    honorMention: text('honor_mention').notNull().default(''),
    promotionDecision: text('promotion_decision').notNull().default('A_DELIBERER'),
    councilRemark: text('council_remark').notNull().default(''),
    subjectsJson: text('subjects_json').notNull().default('[]'),
  },
  (table) => [index('result_archive_entries_archive_idx').on(table.archiveId)]
);

// ==========================================
// TO-DO LIST & NOTIFICATIONS INTERNES
// ==========================================

export const tasks = sqliteTable(
  'tasks',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    title: text('title').notNull(),
    description: text('description').notNull().default(''),
    status: text('status').notNull().default('TODO'), // TODO | IN_PROGRESS | DONE | CANCELLED
    priority: text('priority').notNull().default('MEDIUM'), // LOW | MEDIUM | HIGH | URGENT
    dueDate: text('due_date'),
    scheduledAt: text('scheduled_at'),
    assigneeUserId: integer('assignee_user_id').references(() => users.id, {
      onDelete: 'set null',
    }),
    createdByUserId: integer('created_by_user_id').references(() => users.id, {
      onDelete: 'set null',
    }),
    completedAt: integer('completed_at', { mode: 'timestamp_ms' }),
    createdAt: integer('created_at', { mode: 'timestamp_ms' })
      .default(nowMsSql)
      .$defaultFn(() => new Date())
      .notNull(),
    updatedAt: integer('updated_at', { mode: 'timestamp_ms' })
      .default(nowMsSql)
      .$defaultFn(() => new Date())
      .$onUpdate(() => new Date())
      .notNull(),
  },
  (table) => [
    index('tasks_assignee_idx').on(table.assigneeUserId),
    index('tasks_status_idx').on(table.status),
    index('tasks_due_date_idx').on(table.dueDate),
  ]
);

export const internalNotifications = sqliteTable(
  'internal_notifications',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    userId: integer('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    taskId: integer('task_id').references(() => tasks.id, { onDelete: 'set null' }),
    notifType: text('notif_type').notNull().default('TASK_ASSIGNED'), // TASK_ASSIGNED | TASK_UPDATED | TASK_DUE | SYSTEM
    title: text('title').notNull(),
    message: text('message').notNull().default(''),
    isRead: integer('is_read', { mode: 'boolean' }).notNull().default(false),
    readAt: integer('read_at', { mode: 'timestamp_ms' }),
    createdAt: integer('created_at', { mode: 'timestamp_ms' })
      .default(nowMsSql)
      .$defaultFn(() => new Date())
      .notNull(),
  },
  (table) => [index('internal_notifications_user_read_idx').on(table.userId, table.isRead)]
);

// ==========================================
// PERMISSIONS AVANCÉES — PORTÉES D'ACCÈS (SCOPED RBAC)
// ==========================================

export const userAccessScopes = sqliteTable(
  'user_access_scopes',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    userId: integer('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    scopeType: text('scope_type').notNull(), // CYCLE | LEVEL | CLASS
    scopeValue: text('scope_value').notNull(),
    createdAt: integer('created_at', { mode: 'timestamp_ms' })
      .default(nowMsSql)
      .$defaultFn(() => new Date())
      .notNull(),
  },
  (table) => [
    uniqueIndex('user_access_scopes_uidx').on(table.userId, table.scopeType, table.scopeValue),
    index('user_access_scopes_user_idx').on(table.userId),
  ]
);


export const deliberations = sqliteTable(
  'deliberations',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    classId: integer('class_id').references(() => classes.id, { onDelete: 'cascade' }).notNull(),
    termId: integer('term_id').references(() => terms.id, { onDelete: 'cascade' }).notNull(),
    passThreshold: real('pass_threshold').notNull().default(10),
    status: text('status').notNull().default('DRAFT'), // DRAFT | VALIDATED
    version: integer('version').notNull().default(1),
    validatedByUserId: integer('validated_by_user_id').references(() => users.id, { onDelete: 'set null' }),
    validatedAt: integer('validated_at', { mode: 'timestamp_ms' }),
    reopenedByUserId: integer('reopened_by_user_id').references(() => users.id, { onDelete: 'set null' }),
    reopenedAt: integer('reopened_at', { mode: 'timestamp_ms' }),
    reopenReason: text('reopen_reason'),
    createdAt: integer('created_at', { mode: 'timestamp_ms' }).notNull().$defaultFn(() => new Date()),
    updatedAt: integer('updated_at', { mode: 'timestamp_ms' }).notNull().$defaultFn(() => new Date()),
  },
  (table) => [uniqueIndex('deliberations_class_term_uidx').on(table.classId, table.termId)]
);

export const deliberationDecisions = sqliteTable(
  'deliberation_decisions',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    deliberationId: integer('deliberation_id').references(() => deliberations.id, { onDelete: 'cascade' }).notNull(),
    studentId: integer('student_id').references(() => students.id, { onDelete: 'cascade' }).notNull(),
    generalAverage: text('general_average'),
    rank: integer('rank'),
    proposedDecision: text('proposed_decision').notNull().default('A_DELIBERER'),
    manualDecision: text('manual_decision'),
    justification: text('justification'),
    modifiedByUserId: integer('modified_by_user_id').references(() => users.id, { onDelete: 'set null' }),
    modifiedAt: integer('modified_at', { mode: 'timestamp_ms' }),
  },
  (table) => [uniqueIndex('deliberation_decisions_uidx').on(table.deliberationId, table.studentId)]
);
