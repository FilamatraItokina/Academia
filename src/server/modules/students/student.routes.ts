import { eq } from 'drizzle-orm';
import { Router } from 'express';
import { db } from '../../../db/index.ts';
import { guardians, studentGuardians, students } from '../../../db/schema.ts';
import {
  assertClassInScope,
  assertStudentInScope,
  getAllowedStudentIdsForScope,
  resolveUserAccessScope,
} from '../../middleware/accessScope.ts';
import { hasPermission, requireAuth, requirePermission } from '../../middleware/auth.ts';
import { ForbiddenError, ValidationError } from '../../shared/errors.ts';
import {
  createEnrollmentSchema,
  createStudentSchema,
  importCsvStudentsSchema,
  listStudentsQuerySchema,
  updateEnrollmentSchema,
  updateStudentSchema,
} from './student.schema.ts';
import * as service from './student.service.ts';

export const studentsRouter = Router();

studentsRouter.get(
  '/check-matricule',
  requireAuth,
  requirePermission('students:read'),
  async (req, res, next) => {
    try {
      const value = String(req.query.value ?? '').trim().toUpperCase();
      if (!value) {
        res.json({ available: true, matricule: '' });
        return;
      }
      const [existing] = await db
        .select({ id: students.id })
        .from(students)
        .where(eq(students.matricule, value))
        .limit(1);
      res.json({ available: !existing, matricule: value });
    } catch (error) {
      next(error);
    }
  }
);

studentsRouter.get(
  '/',
  requireAuth,
  requirePermission('students:read'),
  async (req, res, next) => {
    try {
      const parsed = listStudentsQuerySchema.safeParse(req.query);
      if (!parsed.success) {
        throw new ValidationError('Critères de recherche invalides.', parsed.error.flatten());
      }
      const result = await service.listStudents(parsed.data);
      const scope = await resolveUserAccessScope(req.currentUser!);
      const allowedIds = await getAllowedStudentIdsForScope(scope);
      const scopedItems =
        allowedIds === null
          ? result.items
          : result.items.filter((item) => allowedIds.includes(item.id));
      const canReadMedical = hasPermission(req.currentUser!, 'students:medical_read');
      const finalItems = canReadMedical
        ? scopedItems
        : scopedItems.map((item) => ({ ...item, medicalNotes: '' }));
      res.json(
        allowedIds === null
          ? { ...result, items: finalItems }
          : {
              items: finalItems,
              pagination: {
                ...result.pagination,
                total: finalItems.length,
                totalPages: Math.max(1, Math.ceil(finalItems.length / result.pagination.limit)),
              },
            }
      );
    } catch (error) {
      next(error);
    }
  }
);

studentsRouter.get(
  '/export',
  requireAuth,
  requirePermission('students:read'),
  async (req, res, next) => {
    try {
      const parsed = listStudentsQuerySchema.safeParse(req.query);
      if (!parsed.success) {
        throw new ValidationError('Paramètres d’export invalides.', parsed.error.flatten());
      }
      const csv = await service.exportStudentsCsv(parsed.data);
      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader('Content-Disposition', 'attachment; filename="eleves-academia.csv"');
      res.send(csv);
    } catch (error) {
      next(error);
    }
  }
);

studentsRouter.post(
  '/import',
  requireAuth,
  requirePermission('students:write'),
  async (req, res, next) => {
    try {
      const parsed = importCsvStudentsSchema.safeParse(req.body);
      if (!parsed.success) {
        throw new ValidationError('Fichier CSV invalide.', parsed.error.flatten());
      }
      const summary = await service.importStudentsFromCsv(parsed.data, {
        id: req.currentUser!.id,
        email: req.currentUser!.email,
        ipAddress: req.ip,
      });
      res.status(201).json(summary);
    } catch (error) {
      next(error);
    }
  }
);

studentsRouter.post(
  '/',
  requireAuth,
  requirePermission('students:write'),
  async (req, res, next) => {
    try {
      const parsed = createStudentSchema.safeParse(req.body);
      if (!parsed.success) {
        throw new ValidationError('Données élève invalides.', parsed.error.flatten());
      }
      if (
        parsed.data.medicalNotes &&
        !hasPermission(req.currentUser!, 'students:medical_write')
      ) {
        throw new ForbiddenError(
          'Permission requise (students:medical_write) pour renseigner des notes médicales.'
        );
      }
      if (parsed.data.initialEnrollment?.classId) {
        await assertClassInScope(req.currentUser!, parsed.data.initialEnrollment.classId);
      }
      const created = await service.createStudent(parsed.data, {
        id: req.currentUser!.id,
        email: req.currentUser!.email,
        ipAddress: req.ip,
      });

      // Atomically link/create inline guardians synced with Organisation > Parents & Tuteurs
      if (parsed.data.guardians && parsed.data.guardians.length > 0) {
        for (const g of parsed.data.guardians) {
          let guardianId = g.existingGuardianId ?? null;
          if (!guardianId && g.firstName && g.lastName && g.phone) {
            const [inserted] = await db
              .insert(guardians)
              .values({
                firstName: g.firstName,
                lastName: g.lastName,
                phone: g.phone,
                email: g.email ?? '',
                address: g.address ?? '',
                profession: g.profession ?? '',
              })
              .returning({ id: guardians.id });
            guardianId = inserted.id;
          }
          if (guardianId) {
            await db
              .insert(studentGuardians)
              .values({
                studentId: created.id,
                guardianId,
                relationship: g.relationship,
                isPrimaryContact: g.isPrimaryContact,
                hasLegalCustody: g.hasLegalCustody,
                canPickup: g.canPickup,
              })
              .onConflictDoNothing();
          }
        }
      }

      const refreshed =
        parsed.data.guardians && parsed.data.guardians.length > 0
          ? await service.getStudentDossier(created.id)
          : created;

      res.status(201).json(
        hasPermission(req.currentUser!, 'students:medical_read')
          ? refreshed
          : { ...refreshed, medicalNotes: '' }
      );
    } catch (error) {
      next(error);
    }
  }
);

studentsRouter.get(
  '/:id',
  requireAuth,
  requirePermission('students:read'),
  async (req, res, next) => {
    try {
      const id = Number(req.params.id);
      if (!Number.isInteger(id) || id <= 0) throw new ValidationError('Identifiant invalide.');
      await assertStudentInScope(req.currentUser!, id);
      const dossier = await service.getStudentDossier(id);
      res.json(
        hasPermission(req.currentUser!, 'students:medical_read')
          ? dossier
          : { ...dossier, medicalNotes: '' }
      );
    } catch (error) {
      next(error);
    }
  }
);

studentsRouter.patch(
  '/:id',
  requireAuth,
  requirePermission('students:write'),
  async (req, res, next) => {
    try {
      const id = Number(req.params.id);
      if (!Number.isInteger(id) || id <= 0) throw new ValidationError('Identifiant invalide.');
      await assertStudentInScope(req.currentUser!, id);
      const parsed = updateStudentSchema.safeParse(req.body);
      if (!parsed.success) {
        throw new ValidationError('Données de mise à jour invalides.', parsed.error.flatten());
      }
      if (
        parsed.data.medicalNotes !== undefined &&
        !hasPermission(req.currentUser!, 'students:medical_write')
      ) {
        throw new ForbiddenError(
          'Permission requise (students:medical_write) pour modifier des notes médicales.'
        );
      }
      const updated = await service.updateStudent(id, parsed.data, {
        id: req.currentUser!.id,
        email: req.currentUser!.email,
        ipAddress: req.ip,
      });
      res.json(
        hasPermission(req.currentUser!, 'students:medical_read')
          ? updated
          : { ...updated, medicalNotes: '' }
      );
    } catch (error) {
      next(error);
    }
  }
);

studentsRouter.delete(
  '/:id',
  requireAuth,
  requirePermission('students:write'),
  async (req, res, next) => {
    try {
      const id = Number(req.params.id);
      if (!Number.isInteger(id) || id <= 0) throw new ValidationError('Identifiant invalide.');
      await assertStudentInScope(req.currentUser!, id);
      const force = req.query.force === 'true';
      await service.deleteStudent(id, force, {
        id: req.currentUser!.id,
        email: req.currentUser!.email,
        ipAddress: req.ip,
      });
      res.status(204).send();
    } catch (error) {
      next(error);
    }
  }
);

studentsRouter.post(
  '/:id/enrollments',
  requireAuth,
  requirePermission('students:write'),
  async (req, res, next) => {
    try {
      const id = Number(req.params.id);
      if (!Number.isInteger(id) || id <= 0) throw new ValidationError('Identifiant invalide.');
      const parsed = createEnrollmentSchema.safeParse(req.body);
      if (!parsed.success) {
        throw new ValidationError('Données d’inscription invalides.', parsed.error.flatten());
      }
      const enrollment = await service.enrollStudent(id, parsed.data, {
        id: req.currentUser!.id,
        email: req.currentUser!.email,
        ipAddress: req.ip,
      });
      res.status(201).json(enrollment);
    } catch (error) {
      next(error);
    }
  }
);

studentsRouter.patch(
  '/enrollments/:enrollmentId',
  requireAuth,
  requirePermission('students:write'),
  async (req, res, next) => {
    try {
      const enrollmentId = Number(req.params.enrollmentId);
      if (!Number.isInteger(enrollmentId) || enrollmentId <= 0) {
        throw new ValidationError('Identifiant d’inscription invalide.');
      }
      const parsed = updateEnrollmentSchema.safeParse(req.body);
      if (!parsed.success) {
        throw new ValidationError('Données invalides.', parsed.error.flatten());
      }
      const updated = await service.updateEnrollment(enrollmentId, parsed.data, {
        id: req.currentUser!.id,
        email: req.currentUser!.email,
        ipAddress: req.ip,
      });
      res.json(updated);
    } catch (error) {
      next(error);
    }
  }
);

studentsRouter.delete(
  '/enrollments/:enrollmentId',
  requireAuth,
  requirePermission('students:write'),
  async (req, res, next) => {
    try {
      const enrollmentId = Number(req.params.enrollmentId);
      if (!Number.isInteger(enrollmentId) || enrollmentId <= 0) {
        throw new ValidationError('Identifiant d’inscription invalide.');
      }
      await service.deleteEnrollment(enrollmentId, {
        id: req.currentUser!.id,
        email: req.currentUser!.email,
        ipAddress: req.ip,
      });
      res.status(204).send();
    } catch (error) {
      next(error);
    }
  }
);

