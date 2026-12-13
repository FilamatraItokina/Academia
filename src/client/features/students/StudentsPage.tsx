import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  AlertTriangle,
  Archive,
  Download,
  Edit3,
  FileSpreadsheet,
  FolderOpen,
  ImagePlus,
  Plus,
  Search,
  Trash2,
  UserPlus,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import { useForm } from 'react-hook-form';
import { Link, useSearchParams } from 'react-router-dom';
import { z } from 'zod';
import { AppLayout } from '../../components/layout/AppLayout.tsx';
import {
  Avatar,
  Badge,
  Button,
  Card,
  CardContent,
  ConfirmModal,
  DataTable,
  DetailDrawer,
  ErrorBanner,
  FormField,
  FormSection,
  Input,
  Modal,
  Select,
  TableSkeleton,
  Textarea,
  type DataTableColumn,
} from '../../components/ui/index.ts';
import { useAuth } from '../../context/AuthContext.tsx';
import { useToast } from '../../context/ToastContext.tsx';
import { saveBinaryFile } from '../../lib/tauri.ts';
import { apiFetch, apiFetchBlob, ApiClientError } from '../../services/apiClient.ts';
import { sanitizeImageSrc } from '../../utils/safeUrl.ts';
import type {
  AcademicYearItem,
  ClassItem,
  CsvImportSummary,
  EnrollmentStatus,
  LevelItem,
  PaginatedResponse,
  StudentDossier,
  StudentItem,
} from '../../types/api.ts';

const studentFormSchema = z.object({
  firstName: z.string().trim().min(1, 'Prénom requis.').max(80),
  lastName: z.string().trim().min(1, 'Nom requis.').max(80),
  gender: z.enum(['M', 'F']),
  dateOfBirth: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Date requise (AAAA-MM-JJ).'),
  placeOfBirth: z.string().trim().max(100),
  nationality: z.string().trim().max(80),
  address: z.string().trim().max(240),
  phone: z.string().trim().max(30),
  email: z.union([z.string().trim().email('E-mail invalide.'), z.literal('')]),
  medicalNotes: z.string().trim().max(500),
  photoUrl: z.string().nullable(),
  enrollYearId: z.number().int().min(0),
  enrollClassId: z.number().int().min(0),
});

const enrollmentFormSchema = z.object({
  academicYearId: z.number().int().positive('Année scolaire requise.'),
  classId: z.number().int().positive('Classe requise.'),
  notes: z.string().trim().max(300),
});

const ENROLLMENT_STATUS_LABELS: Record<EnrollmentStatus, string> = {
  ACTIVE: 'Inscrit',
  TRANSFERRED: 'Transféré',
  WITHDRAWN: 'Radié / Retiré',
  COMPLETED: 'Terminé',
};

const RELATIONSHIP_LABELS: Record<string, string> = {
  FATHER: 'Père',
  MOTHER: 'Mère',
  LEGAL_GUARDIAN: 'Tuteur légal',
  OTHER: 'Autre responsable',
};

const SAMPLE_CSV = [
  'firstName;lastName;gender;dateOfBirth;placeOfBirth;nationality;phone;email;address',
  'Camille;Durand;F;2011-04-12;Lyon;Française;0612345678;camille.durand@exemple.fr;12 rue Victor Hugo',
  'Lucas;Morel;M;2010-09-23;Marseille;Française;0698765432;;8 avenue Jean Jaurès',
].join('\n');

function compressPhotoFile(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Impossible de lire l’image.'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('Format d’image non pris en charge.'));
      img.onload = () => {
        const maxSize = 320;
        const scale = Math.min(1, maxSize / Math.max(img.width, img.height));
        const canvas = document.createElement('canvas');
        canvas.width = Math.max(1, Math.round(img.width * scale));
        canvas.height = Math.max(1, Math.round(img.height * scale));
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          reject(new Error('Canvas indisponible.'));
          return;
        }
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        resolve(canvas.toDataURL('image/jpeg', 0.82));
      };
      img.src = String(reader.result);
    };
    reader.readAsDataURL(file);
  });
}

export function StudentsPage() {
  const { hasPermission } = useAuth();
  const toast = useToast();
  const queryClient = useQueryClient();
  const [searchParams, setSearchParams] = useSearchParams();
  const canWrite = hasPermission('students:write');

  const [page, setPage] = useState(1);
  const [search, setSearch] = useState('');
  const [yearFilter, setYearFilter] = useState('');
  const [classFilter, setClassFilter] = useState('');
  const [levelFilter, setLevelFilter] = useState('');
  const [genderFilter, setGenderFilter] = useState('');
  const [includeArchived, setIncludeArchived] = useState(false);

  const [selectedStudentId, setSelectedStudentId] = useState<number | null>(null);
  const [formModalOpen, setFormModalOpen] = useState(false);
  const [editingStudent, setEditingStudent] = useState<StudentItem | null>(null);
  const [archiveTarget, setArchiveTarget] = useState<StudentItem | null>(null);
  const [importModalOpen, setImportModalOpen] = useState(false);
  const [csvText, setCsvText] = useState('');
  const [importYearId, setImportYearId] = useState<number>(0);
  const [importClassId, setImportClassId] = useState<number>(0);
  const [importResult, setImportResult] = useState<CsvImportSummary | null>(null);
  const [exporting, setExporting] = useState(false);
  const [showNewEnrollForm, setShowNewEnrollForm] = useState(false);
  const [deleteStudentTarget, setDeleteStudentTarget] = useState<StudentItem | null>(null);
  const [forceDeleteStudentWarning, setForceDeleteStudentWarning] = useState<string | null>(null);
  const [forceDeleteStudentConfirm, setForceDeleteStudentConfirm] = useState(false);
  const [deleteEnrollmentTarget, setDeleteEnrollmentTarget] = useState<
    StudentDossier['enrollments'][number] | null
  >(null);

  useEffect(() => {
    const paramId = Number(searchParams.get('studentId'));
    if (Number.isInteger(paramId) && paramId > 0) {
      setSelectedStudentId(paramId);
      setSearchParams({}, { replace: true });
    }
  }, [searchParams, setSearchParams]);

  const yearsQuery = useQuery({
    queryKey: ['academic-years'],
    queryFn: () => apiFetch<{ items: AcademicYearItem[] }>('/academic-years'),
  });

  const levelsQuery = useQuery({
    queryKey: ['levels'],
    queryFn: () => apiFetch<{ items: LevelItem[] }>('/classes/levels'),
  });

  const classesQuery = useQuery({
    queryKey: ['classes-all'],
    queryFn: () => apiFetch<PaginatedResponse<ClassItem>>('/classes?limit=100'),
  });

  const listParams = new URLSearchParams({
    page: String(page),
    limit: '15',
    includeArchived: String(includeArchived),
  });
  if (search.trim()) listParams.set('search', search.trim());
  if (yearFilter) listParams.set('academicYearId', yearFilter);
  if (classFilter) listParams.set('classId', classFilter);
  if (levelFilter) listParams.set('levelId', levelFilter);
  if (genderFilter) listParams.set('gender', genderFilter);

  const studentsQuery = useQuery({
    queryKey: [
      'students',
      page,
      search,
      yearFilter,
      classFilter,
      levelFilter,
      genderFilter,
      includeArchived,
    ],
    queryFn: () => apiFetch<PaginatedResponse<StudentItem>>(`/students?${listParams.toString()}`),
  });

  const dossierQuery = useQuery({
    queryKey: ['student-dossier', selectedStudentId],
    queryFn: () => apiFetch<StudentDossier>(`/students/${selectedStudentId}`),
    enabled: Boolean(selectedStudentId),
  });

  const studentForm = useForm<z.infer<typeof studentFormSchema>>({
    resolver: zodResolver(studentFormSchema),
    defaultValues: {
      firstName: '',
      lastName: '',
      gender: 'F',
      dateOfBirth: '',
      placeOfBirth: '',
      nationality: '',
      address: '',
      phone: '',
      email: '',
      medicalNotes: '',
      photoUrl: null,
      enrollYearId: 0,
      enrollClassId: 0,
    },
  });

  const enrollForm = useForm<z.infer<typeof enrollmentFormSchema>>({
    resolver: zodResolver(enrollmentFormSchema),
    defaultValues: { academicYearId: 0, classId: 0, notes: '' },
  });

  const watchFormYearId = studentForm.watch('enrollYearId');
  const watchFormPhoto = studentForm.watch('photoUrl');
  const watchDrawerYearId = enrollForm.watch('academicYearId');

  const saveStudentMutation = useMutation({
    mutationFn: async (vals: z.infer<typeof studentFormSchema>) => {
      if (editingStudent) {
        return apiFetch<StudentDossier>(`/students/${editingStudent.id}`, {
          method: 'PATCH',
          body: JSON.stringify({
            firstName: vals.firstName,
            lastName: vals.lastName,
            gender: vals.gender,
            dateOfBirth: vals.dateOfBirth,
            placeOfBirth: vals.placeOfBirth,
            nationality: vals.nationality,
            address: vals.address,
            phone: vals.phone,
            email: vals.email,
            medicalNotes: vals.medicalNotes,
            photoUrl: vals.photoUrl,
          }),
        });
      }

      const payload: Record<string, unknown> = {
        firstName: vals.firstName,
        lastName: vals.lastName,
        gender: vals.gender,
        dateOfBirth: vals.dateOfBirth,
        placeOfBirth: vals.placeOfBirth,
        nationality: vals.nationality,
        address: vals.address,
        phone: vals.phone,
        email: vals.email,
        medicalNotes: vals.medicalNotes,
        photoUrl: vals.photoUrl,
      };
      if (vals.enrollYearId > 0 && vals.enrollClassId > 0) {
        payload.initialEnrollment = {
          academicYearId: vals.enrollYearId,
          classId: vals.enrollClassId,
        };
      }
      return apiFetch<StudentDossier>('/students', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
    },
    onSuccess: (saved) => {
      queryClient.invalidateQueries({ queryKey: ['students'] });
      queryClient.invalidateQueries({ queryKey: ['classes'] });
      queryClient.invalidateQueries({ queryKey: ['classes-all'] });
      queryClient.invalidateQueries({ queryKey: ['student-dossier', saved.id] });
      setFormModalOpen(false);
      toast.success(
        editingStudent
          ? `Dossier de ${saved.firstName} ${saved.lastName} mis à jour.`
          : `Élève ${saved.firstName} ${saved.lastName} inscrit (${saved.matricule}).`
      );
    },
    onError: (err) => {
      toast.error(err instanceof ApiClientError ? err.message : 'Erreur lors de l’enregistrement.');
    },
  });

  const archiveMutation = useMutation({
    mutationFn: (st: StudentItem) =>
      apiFetch<StudentDossier>(`/students/${st.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ isArchived: !st.isArchived }),
      }),
    onSuccess: (updated) => {
      queryClient.invalidateQueries({ queryKey: ['students'] });
      queryClient.invalidateQueries({ queryKey: ['student-dossier', updated.id] });
      setArchiveTarget(null);
      toast.success(
        updated.isArchived
          ? `Dossier ${updated.matricule} archivé.`
          : `Dossier ${updated.matricule} restauré.`
      );
    },
    onError: (err) => {
      setArchiveTarget(null);
      toast.error(err instanceof ApiClientError ? err.message : 'Action refusée.');
    },
  });

  const addEnrollmentMutation = useMutation({
    mutationFn: (vals: z.infer<typeof enrollmentFormSchema>) =>
      apiFetch(`/students/${selectedStudentId}/enrollments`, {
        method: 'POST',
        body: JSON.stringify(vals),
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['students'] });
      queryClient.invalidateQueries({ queryKey: ['classes'] });
      queryClient.invalidateQueries({ queryKey: ['classes-all'] });
      queryClient.invalidateQueries({ queryKey: ['student-dossier', selectedStudentId] });
      setShowNewEnrollForm(false);
      toast.success('Inscription annuelle enregistrée.');
    },
    onError: (err) => {
      toast.error(err instanceof ApiClientError ? err.message : 'Inscription impossible.');
    },
  });

  const updateEnrollmentClassMutation = useMutation({
    mutationFn: ({
      enrollmentId,
      classId,
      status,
    }: {
      enrollmentId: number;
      classId?: number;
      status?: EnrollmentStatus;
    }) =>
      apiFetch(`/students/enrollments/${enrollmentId}`, {
        method: 'PATCH',
        body: JSON.stringify({ classId, status }),
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['students'] });
      queryClient.invalidateQueries({ queryKey: ['classes'] });
      queryClient.invalidateQueries({ queryKey: ['classes-all'] });
      queryClient.invalidateQueries({ queryKey: ['student-dossier', selectedStudentId] });
      toast.success('Inscription mise à jour.');
    },
    onError: (err) => {
      toast.error(err instanceof ApiClientError ? err.message : 'Mise à jour refusée.');
    },
  });

  const deleteStudentMutation = useMutation({
    mutationFn: ({ id, force }: { id: number; force: boolean }) =>
      apiFetch<void>(`/students/${id}${force ? '?force=true' : ''}`, {
        method: 'DELETE',
      }),
    onSuccess: (_data, vars) => {
      queryClient.invalidateQueries({ queryKey: ['students'] });
      queryClient.invalidateQueries({ queryKey: ['classes'] });
      queryClient.invalidateQueries({ queryKey: ['classes-all'] });
      queryClient.invalidateQueries({ queryKey: ['guardians'] });
      queryClient.invalidateQueries({ queryKey: ['student-dossier'] });
      if (selectedStudentId === vars.id) {
        setSelectedStudentId(null);
        setShowNewEnrollForm(false);
      }
      setDeleteStudentTarget(null);
      setForceDeleteStudentWarning(null);
      setForceDeleteStudentConfirm(false);
      toast.success('Dossier élève supprimé définitivement.');
    },
    onError: (err) => {
      if (err instanceof ApiClientError && err.status === 409) {
        setForceDeleteStudentWarning(err.message);
        setForceDeleteStudentConfirm(false);
        return;
      }
      setDeleteStudentTarget(null);
      setForceDeleteStudentWarning(null);
      setForceDeleteStudentConfirm(false);
      toast.error(err instanceof ApiClientError ? err.message : 'Suppression impossible.');
    },
  });

  const deleteEnrollmentMutation = useMutation({
    mutationFn: (enrollmentId: number) =>
      apiFetch<void>(`/students/enrollments/${enrollmentId}`, {
        method: 'DELETE',
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['students'] });
      queryClient.invalidateQueries({ queryKey: ['classes'] });
      queryClient.invalidateQueries({ queryKey: ['classes-all'] });
      queryClient.invalidateQueries({ queryKey: ['student-dossier', selectedStudentId] });
      setDeleteEnrollmentTarget(null);
      toast.success('Inscription annuelle supprimée.');
    },
    onError: (err) => {
      setDeleteEnrollmentTarget(null);
      toast.error(err instanceof ApiClientError ? err.message : 'Suppression impossible.');
    },
  });

  const importMutation = useMutation({
    mutationFn: () =>
      apiFetch<CsvImportSummary>('/students/import', {
        method: 'POST',
        body: JSON.stringify({
          csvContent: csvText,
          ...(importYearId > 0 && importClassId > 0
            ? { academicYearId: importYearId, classId: importClassId }
            : {}),
        }),
      }),
    onSuccess: (summary) => {
      setImportResult(summary);
      queryClient.invalidateQueries({ queryKey: ['students'] });
      queryClient.invalidateQueries({ queryKey: ['classes'] });
      queryClient.invalidateQueries({ queryKey: ['classes-all'] });
      if (summary.createdCount > 0) {
        toast.success(`${summary.createdCount} élève(s) importé(s) avec succès.`);
      }
    },
    onError: (err) => {
      toast.error(err instanceof ApiClientError ? err.message : 'Importation échouée.');
    },
  });

  const handleExportCsv = async () => {
    try {
      setExporting(true);
      const exportParams = new URLSearchParams(listParams);
      exportParams.delete('page');
      exportParams.delete('limit');
      const blob = await apiFetchBlob(`/students/export?${exportParams.toString()}`);
      const saved = await saveBinaryFile(
        blob,
        `eleves-academia-${new Date().toISOString().slice(0, 10)}.csv`
      );
      if (saved) {
        toast.success('Export CSV téléchargé.');
      }
    } catch {
      toast.error('Impossible d’exporter la liste des élèves.');
    } finally {
      setExporting(false);
    }
  };

  const openCreateStudent = () => {
    setEditingStudent(null);
    const activeYear = yearsQuery.data?.items.find((y) => y.status === 'ACTIVE');
    studentForm.reset({
      firstName: '',
      lastName: '',
      gender: 'F',
      dateOfBirth: '',
      placeOfBirth: '',
      nationality: '',
      address: '',
      phone: '',
      email: '',
      medicalNotes: '',
      photoUrl: null,
      enrollYearId: activeYear?.id ?? 0,
      enrollClassId: 0,
    });
    setFormModalOpen(true);
  };

  const openEditStudent = (st: StudentItem) => {
    setEditingStudent(st);
    studentForm.reset({
      firstName: st.firstName,
      lastName: st.lastName,
      gender: st.gender,
      dateOfBirth: st.dateOfBirth,
      placeOfBirth: st.placeOfBirth,
      nationality: st.nationality,
      address: st.address,
      phone: st.phone,
      email: st.email,
      medicalNotes: st.medicalNotes,
      photoUrl: st.photoUrl,
      enrollYearId: 0,
      enrollClassId: 0,
    });
    setFormModalOpen(true);
  };

  const openEnrollmentInDrawer = () => {
    const activeYear =
      yearsQuery.data?.items.find((y) => y.status === 'ACTIVE') ??
      yearsQuery.data?.items.find((y) => y.status !== 'CLOSED');
    enrollForm.reset({
      academicYearId: activeYear?.id ?? 0,
      classId: 0,
      notes: '',
    });
    setShowNewEnrollForm(true);
  };

  const handlePhotoUpload = async (file: File | undefined) => {
    if (!file) return;
    try {
      const compressed = await compressPhotoFile(file);
      studentForm.setValue('photoUrl', compressed, { shouldDirty: true });
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Erreur sur la photo.');
    }
  };

  const activeYears = yearsQuery.data?.items.filter((y) => y.status !== 'CLOSED') ?? [];
  const classesForFormYear =
    classesQuery.data?.items.filter((c) => !c.isArchived && c.academicYearId === watchFormYearId) ??
    [];
  const classesForImportYear =
    classesQuery.data?.items.filter((c) => !c.isArchived && c.academicYearId === importYearId) ??
    [];
  const classesForDrawerYear =
    classesQuery.data?.items.filter(
      (c) => !c.isArchived && c.academicYearId === watchDrawerYearId
    ) ?? [];

  const columns: DataTableColumn<StudentItem>[] = [
    {
      key: 'student',
      header: 'Élève',
      sortValue: (st) => `${st.lastName} ${st.firstName}`,
      render: (st) => (
        <div className="flex items-center gap-3">
          <Avatar
            src={sanitizeImageSrc(st.photoUrl)}
            firstName={st.firstName}
            lastName={st.lastName}
            size="sm"
          />
          <div className="min-w-0">
            <p className="font-semibold text-[var(--ui-text)] truncate">
              {st.lastName} {st.firstName}
            </p>
            <p className="text-xs text-[var(--ui-text-secondary)] truncate">
              {st.gender === 'F' ? 'Féminin' : 'Masculin'}
              {st.phone ? ` · ${st.phone}` : ''}
            </p>
          </div>
        </div>
      ),
    },
    {
      key: 'matricule',
      header: 'Matricule',
      sortValue: (st) => st.matricule,
      render: (st) => (
        <span className="font-mono text-xs font-semibold text-[var(--ui-text)] whitespace-nowrap">
          {st.matricule}
        </span>
      ),
    },
    {
      key: 'dob',
      header: 'Naissance',
      sortValue: (st) => st.dateOfBirth,
      render: (st) => (
        <span className="font-mono text-xs text-[var(--ui-text-secondary)] tabular-nums whitespace-nowrap">
          {st.dateOfBirth}
        </span>
      ),
    },
    {
      key: 'class',
      header: 'Classe actuelle',
      sortValue: (st) => st.currentEnrollment?.className ?? '',
      render: (st) =>
        st.currentEnrollment ? (
          <span className="text-xs whitespace-nowrap">
            <span className="font-medium text-[var(--ui-text)]">
              {st.currentEnrollment.className}
            </span>{' '}
            <span className="text-[var(--ui-text-secondary)]">
              · {st.currentEnrollment.academicYearName}
            </span>
          </span>
        ) : (
          <span className="text-xs text-[var(--ui-text-secondary)]">Non affecté</span>
        ),
    },
    {
      key: 'status',
      header: 'Situation',
      sortValue: (st) =>
        st.isArchived ? 'Archivé' : st.currentEnrollment?.status ?? 'En attente',
      render: (st) =>
        st.isArchived ? (
          <Badge variant="neutral">Archivé</Badge>
        ) : st.currentEnrollment ? (
          <Badge variant="success">
            {ENROLLMENT_STATUS_LABELS[st.currentEnrollment.status]}
          </Badge>
        ) : (
          <Badge variant="warning">En attente de classe</Badge>
        ),
    },
    {
      key: 'actions',
      header: 'Actions',
      align: 'right',
      render: (st) => (
        <div
          className="inline-flex items-center gap-1.5 whitespace-nowrap"
          onClick={(e) => e.stopPropagation()}
        >
          <Button
            size="xs"
            variant="outline"
            leftIcon={<FolderOpen className="w-3.5 h-3.5" />}
            onClick={() => {
              setShowNewEnrollForm(false);
              setSelectedStudentId(st.id);
            }}
          >
            Dossier
          </Button>
          {canWrite && (
            <>
              <Button
                size="xs"
                variant="outline"
                leftIcon={<Edit3 className="w-3.5 h-3.5" />}
                onClick={() => openEditStudent(st)}
              >
                Modifier
              </Button>
              <Button
                size="xs"
                variant="outline"
                leftIcon={<Archive className="w-3.5 h-3.5" />}
                onClick={() => setArchiveTarget(st)}
              >
                {st.isArchived ? 'Restaurer' : 'Archiver'}
              </Button>
              <Button
                size="xs"
                variant="ghost"
                className="text-red-600 dark:text-red-400 hover:bg-red-500/10"
                aria-label={`Supprimer ${st.firstName} ${st.lastName}`}
                title="Supprimer le dossier élève"
                onClick={() => {
                  setDeleteStudentTarget(st);
                  setForceDeleteStudentWarning(null);
                  setForceDeleteStudentConfirm(false);
                }}
              >
                <Trash2 className="w-3.5 h-3.5" />
              </Button>
            </>
          )}
        </div>
      ),
    },
  ];

  const headerActions = (
    <div className="flex flex-wrap items-center gap-2">
      <Button
        size="sm"
        variant="outline"
        loading={exporting}
        leftIcon={<Download className="w-3.5 h-3.5" />}
        onClick={handleExportCsv}
      >
        Exporter CSV
      </Button>
      {canWrite && (
        <>
          <Button
            size="sm"
            variant="outline"
            leftIcon={<FileSpreadsheet className="w-3.5 h-3.5" />}
            onClick={() => {
              setImportResult(null);
              setCsvText('');
              const activeYear = yearsQuery.data?.items.find((y) => y.status === 'ACTIVE');
              setImportYearId(activeYear?.id ?? 0);
              setImportClassId(0);
              setImportModalOpen(true);
            }}
          >
            Importer CSV
          </Button>
          <Button size="sm" leftIcon={<Plus className="w-4 h-4" />} onClick={openCreateStudent}>
            Nouvel élève
          </Button>
        </>
      )}
    </div>
  );

  return (
    <AppLayout
      title="Élèves & Inscriptions annuelles"
      subtitle="Gérez les dossiers scolaires, les matricules uniques, l’affectation en classe et l’historique d’inscription."
      actions={headerActions}
    >
      <div className="space-y-5">
        <Card>
          <CardContent className="p-4 space-y-3">
            <div className="flex flex-col xl:flex-row gap-3">
              <div className="flex-1 min-w-0">
                <Input
                  type="search"
                  controlSize="sm"
                  leftIcon={<Search className="w-4 h-4" />}
                  value={search}
                  onChange={(e) => {
                    setSearch(e.target.value);
                    setPage(1);
                  }}
                  placeholder="Rechercher par matricule, nom, prénom ou e-mail..."
                />
              </div>

              <div className="flex flex-wrap items-center gap-2 shrink-0">
                <Select
                  controlSize="sm"
                  aria-label="Filtrer par année scolaire"
                  value={yearFilter}
                  onChange={(e) => {
                    setYearFilter(e.target.value);
                    setPage(1);
                  }}
                  className="w-auto min-w-[140px]"
                >
                  <option value="">Toutes les années</option>
                  {yearsQuery.data?.items.map((y) => (
                    <option key={y.id} value={y.id}>
                      {y.name}
                    </option>
                  ))}
                </Select>

                <Select
                  controlSize="sm"
                  aria-label="Filtrer par niveau"
                  value={levelFilter}
                  onChange={(e) => {
                    setLevelFilter(e.target.value);
                    setPage(1);
                  }}
                  className="w-auto min-w-[140px]"
                >
                  <option value="">Tous les niveaux</option>
                  {levelsQuery.data?.items.map((l) => (
                    <option key={l.id} value={l.id}>
                      {l.name}
                    </option>
                  ))}
                </Select>

                <Select
                  controlSize="sm"
                  aria-label="Filtrer par classe"
                  value={classFilter}
                  onChange={(e) => {
                    setClassFilter(e.target.value);
                    setPage(1);
                  }}
                  className="w-auto min-w-[155px]"
                >
                  <option value="">Toutes les classes</option>
                  {classesQuery.data?.items.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name} ({c.academicYearName})
                    </option>
                  ))}
                </Select>

                <Select
                  controlSize="sm"
                  aria-label="Filtrer par genre"
                  value={genderFilter}
                  onChange={(e) => {
                    setGenderFilter(e.target.value);
                    setPage(1);
                  }}
                  className="w-auto min-w-[120px]"
                >
                  <option value="">Tous genres</option>
                  <option value="F">Féminin</option>
                  <option value="M">Masculin</option>
                </Select>

                <label className="inline-flex items-center gap-2 px-2 py-1.5 text-xs text-[var(--ui-text-secondary)] cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={includeArchived}
                    onChange={(e) => {
                      setIncludeArchived(e.target.checked);
                      setPage(1);
                    }}
                    className="rounded border-[var(--ui-border)] accent-[var(--ui-accent)]"
                  />
                  <span>Inclure archivés</span>
                </label>
              </div>
            </div>
          </CardContent>
        </Card>

        {studentsQuery.isError ? (
          <ErrorBanner
            message="Impossible de charger les dossiers élèves."
            onRetry={() => studentsQuery.refetch()}
          />
        ) : (
          <DataTable
            rows={studentsQuery.data?.items ?? []}
            columns={columns}
            getRowKey={(st) => st.id}
            isLoading={studentsQuery.isLoading}
            skeletonRows={7}
            onRowClick={(st) => {
              setShowNewEnrollForm(false);
              setSelectedStudentId(st.id);
            }}
            emptyTitle="Aucun élève trouvé"
            emptyDescription="Inscrivez votre premier élève ou importez une cohorte complète via un fichier CSV."
            emptyAction={
              canWrite ? (
                <Button size="sm" onClick={openCreateStudent}>
                  Inscrire un élève
                </Button>
              ) : undefined
            }
            pagination={
              studentsQuery.data
                ? {
                    page: studentsQuery.data.pagination.page,
                    totalPages: studentsQuery.data.pagination.totalPages,
                    total: studentsQuery.data.pagination.total,
                    limit: studentsQuery.data.pagination.limit,
                    itemLabel: 'élèves',
                    onPageChange: setPage,
                  }
                : undefined
            }
            renderMobileCard={(st) => (
              <div className="space-y-3">
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-center gap-3 min-w-0">
                    <Avatar
                      src={sanitizeImageSrc(st.photoUrl)}
                      firstName={st.firstName}
                      lastName={st.lastName}
                      size="md"
                    />
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-[var(--ui-text)] truncate">
                        {st.lastName} {st.firstName}
                      </p>
                      <p className="text-xs font-mono text-[var(--ui-text-secondary)] tabular-nums">
                        {st.matricule} · {st.dateOfBirth}
                      </p>
                    </div>
                  </div>
                  {st.isArchived ? (
                    <Badge variant="neutral">Archivé</Badge>
                  ) : st.currentEnrollment ? (
                    <Badge variant="success">
                      {ENROLLMENT_STATUS_LABELS[st.currentEnrollment.status]}
                    </Badge>
                  ) : (
                    <Badge variant="warning">En attente</Badge>
                  )}
                </div>

                <div className="flex items-center justify-between gap-2 text-xs text-[var(--ui-text-secondary)]">
                  <span>
                    {st.currentEnrollment ? (
                      <>
                        <span className="font-medium text-[var(--ui-text)]">
                          {st.currentEnrollment.className}
                        </span>{' '}
                        · {st.currentEnrollment.academicYearName}
                      </>
                    ) : (
                      'Non affecté en classe'
                    )}
                  </span>
                  <span>{st.gender === 'F' ? 'Féminin' : 'Masculin'}</span>
                </div>

                <div
                  className="flex flex-wrap items-center gap-2 pt-1"
                  onClick={(e) => e.stopPropagation()}
                >
                  <Button
                    size="sm"
                    variant="outline"
                    className="flex-1"
                    leftIcon={<FolderOpen className="w-3.5 h-3.5" />}
                    onClick={() => {
                      setShowNewEnrollForm(false);
                      setSelectedStudentId(st.id);
                    }}
                  >
                    Dossier
                  </Button>
                  {canWrite && (
                    <>
                      <Button
                        size="sm"
                        variant="outline"
                        className="flex-1"
                        leftIcon={<Edit3 className="w-3.5 h-3.5" />}
                        onClick={() => openEditStudent(st)}
                      >
                        Modifier
                      </Button>
                      <Button
                        size="sm"
                        variant="outline"
                        aria-label={st.isArchived ? 'Restaurer' : 'Archiver'}
                        onClick={() => setArchiveTarget(st)}
                      >
                        <Archive className="w-3.5 h-3.5" />
                      </Button>
                      <Button
                        size="sm"
                        variant="outline"
                        className="text-red-600 dark:text-red-400"
                        aria-label={`Supprimer ${st.firstName} ${st.lastName}`}
                        onClick={() => {
                          setDeleteStudentTarget(st);
                          setForceDeleteStudentWarning(null);
                          setForceDeleteStudentConfirm(false);
                        }}
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </Button>
                    </>
                  )}
                </div>
              </div>
            )}
          />
        )}
      </div>

      {/* Panneau latéral : Dossier scolaire complet */}
      <DetailDrawer
        open={Boolean(selectedStudentId)}
        onClose={() => {
          setSelectedStudentId(null);
          setShowNewEnrollForm(false);
        }}
        title={
          dossierQuery.data
            ? `${dossierQuery.data.lastName} ${dossierQuery.data.firstName}`
            : 'Dossier scolaire'
        }
        subtitle={
          dossierQuery.data
            ? `Matricule ${dossierQuery.data.matricule} · Né(e) le ${dossierQuery.data.dateOfBirth}`
            : 'Chargement du dossier...'
        }
        footer={
          dossierQuery.data && canWrite ? (
            <>
              <Button
                size="sm"
                variant="outline"
                className="text-red-600 dark:text-red-400"
                leftIcon={<Trash2 className="w-3.5 h-3.5" />}
                onClick={() => {
                  setDeleteStudentTarget(dossierQuery.data!);
                  setForceDeleteStudentWarning(null);
                  setForceDeleteStudentConfirm(false);
                }}
              >
                Supprimer
              </Button>
              <Button
                size="sm"
                variant="outline"
                onClick={() => openEditStudent(dossierQuery.data!)}
              >
                Modifier la fiche
              </Button>
              <Button
                size="sm"
                variant="outline"
                onClick={() => setArchiveTarget(dossierQuery.data!)}
              >
                {dossierQuery.data.isArchived ? 'Restaurer' : 'Archiver'}
              </Button>
            </>
          ) : undefined
        }
      >
        {dossierQuery.isLoading ? (
          <TableSkeleton rows={4} cols={2} />
        ) : dossierQuery.isError ? (
          <ErrorBanner
            message="Impossible de charger ce dossier élève."
            onRetry={() => dossierQuery.refetch()}
          />
        ) : dossierQuery.data ? (
          <div className="space-y-6">
            <div className="flex items-start gap-4 pb-5 border-b border-[var(--ui-border)]">
              <Avatar
                src={sanitizeImageSrc(dossierQuery.data.photoUrl)}
                firstName={dossierQuery.data.firstName}
                lastName={dossierQuery.data.lastName}
                size="xl"
              />
              <div className="grid grid-cols-2 gap-x-6 gap-y-2 text-xs flex-1 min-w-0">
                <div>
                  <span className="text-[var(--ui-text-secondary)] block">Genre</span>
                  <span className="font-medium text-[var(--ui-text)]">
                    {dossierQuery.data.gender === 'F' ? 'Féminin' : 'Masculin'}
                  </span>
                </div>
                <div>
                  <span className="text-[var(--ui-text-secondary)] block">Lieu de naissance</span>
                  <span className="font-medium text-[var(--ui-text)]">
                    {dossierQuery.data.placeOfBirth || '—'}
                  </span>
                </div>
                <div>
                  <span className="text-[var(--ui-text-secondary)] block">Nationalité</span>
                  <span className="font-medium text-[var(--ui-text)]">
                    {dossierQuery.data.nationality || '—'}
                  </span>
                </div>
                <div>
                  <span className="text-[var(--ui-text-secondary)] block">Téléphone / E-mail</span>
                  <span className="font-medium text-[var(--ui-text)] truncate block">
                    {dossierQuery.data.phone || dossierQuery.data.email || '—'}
                  </span>
                </div>
                <div className="col-span-2">
                  <span className="text-[var(--ui-text-secondary)] block">Adresse</span>
                  <span className="font-medium text-[var(--ui-text)]">
                    {dossierQuery.data.address || '—'}
                  </span>
                </div>
              </div>
            </div>

            {dossierQuery.data.medicalNotes && (
              <div className="p-3.5 bg-amber-500/10 border border-amber-500/25 rounded-[var(--radius-md)]">
                <p className="text-xs font-semibold text-amber-800 dark:text-amber-300">
                  Informations médicales
                </p>
                <p className="mt-1 text-xs text-amber-700 dark:text-amber-200 leading-relaxed">
                  {dossierQuery.data.medicalNotes}
                </p>
              </div>
            )}

            <div className="space-y-3">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-sm font-semibold text-[var(--ui-text)]">
                  Historique des inscriptions annuelles
                </h3>
                {canWrite && !dossierQuery.data.isArchived && (
                  <Button
                    size="xs"
                    variant="ghost"
                    className="text-[var(--ui-accent)]"
                    leftIcon={<UserPlus className="w-3.5 h-3.5" />}
                    onClick={openEnrollmentInDrawer}
                  >
                    Inscrire / Réinscrire
                  </Button>
                )}
              </div>

              {showNewEnrollForm && (
                <form
                  onSubmit={enrollForm.handleSubmit((vals) => addEnrollmentMutation.mutate(vals))}
                  className="p-4 bg-[var(--ui-surface-subtle)] border border-[var(--ui-border)] rounded-[var(--radius-md)] space-y-3"
                >
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <FormField label="Année scolaire" htmlFor="drw-enr-yr">
                      <Select
                        id="drw-enr-yr"
                        controlSize="sm"
                        {...enrollForm.register('academicYearId', { valueAsNumber: true })}
                      >
                        <option value={0}>Choisir...</option>
                        {activeYears.map((y) => (
                          <option key={y.id} value={y.id}>
                            {y.name}
                          </option>
                        ))}
                      </Select>
                    </FormField>
                    <FormField label="Classe d’affectation" htmlFor="drw-enr-cls">
                      <Select
                        id="drw-enr-cls"
                        controlSize="sm"
                        {...enrollForm.register('classId', { valueAsNumber: true })}
                      >
                        <option value={0}>Choisir...</option>
                        {classesForDrawerYear.map((c) => (
                          <option key={c.id} value={c.id}>
                            {c.name} ({c.enrolledCount}/{c.capacity})
                          </option>
                        ))}
                      </Select>
                    </FormField>
                  </div>
                  <div className="flex justify-end gap-2">
                    <Button
                      size="xs"
                      variant="ghost"
                      onClick={() => setShowNewEnrollForm(false)}
                    >
                      Annuler
                    </Button>
                    <Button
                      size="xs"
                      type="submit"
                      loading={addEnrollmentMutation.isPending}
                    >
                      Valider l’inscription
                    </Button>
                  </div>
                </form>
              )}

              {dossierQuery.data.enrollments.length === 0 ? (
                <p className="text-xs text-[var(--ui-text-secondary)] py-4 border border-dashed border-[var(--ui-border)] rounded-[var(--radius-md)] text-center">
                  Aucune inscription enregistrée pour cet élève.
                </p>
              ) : (
                <div className="divide-y divide-[var(--ui-border-subtle)] border border-[var(--ui-border)] rounded-[var(--radius-md)]">
                  {dossierQuery.data.enrollments.map((enr) => {
                    const sameYearClasses =
                      classesQuery.data?.items.filter(
                        (c) => !c.isArchived && c.academicYearId === enr.academicYearId
                      ) ?? [];

                    return (
                      <div
                        key={enr.id}
                        className="p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs"
                      >
                        <div>
                          <p className="font-semibold text-[var(--ui-text)]">
                            {enr.className} · {enr.levelName}
                            {enr.seriesName ? ` (${enr.seriesName})` : ''}
                          </p>
                          <p className="text-[var(--ui-text-secondary)] font-mono tabular-nums mt-0.5">
                            Année {enr.academicYearName} · Inscrit le {enr.enrollmentDate}
                          </p>
                        </div>
                        <div className="flex items-center gap-2">
                          {canWrite && enr.academicYearStatus !== 'CLOSED' ? (
                            <>
                              <Select
                                controlSize="sm"
                                aria-label="Changer de classe"
                                value={enr.classId}
                                onChange={(e) => {
                                  const nextClassId = Number(e.target.value);
                                  if (nextClassId !== enr.classId) {
                                    updateEnrollmentClassMutation.mutate({
                                      enrollmentId: enr.id,
                                      classId: nextClassId,
                                    });
                                  }
                                }}
                                className="w-auto text-xs"
                              >
                                {sameYearClasses.map((c) => (
                                  <option key={c.id} value={c.id}>
                                    {c.name}
                                  </option>
                                ))}
                              </Select>
                              <Select
                                controlSize="sm"
                                aria-label="Statut d’inscription"
                                value={enr.status}
                                onChange={(e) =>
                                  updateEnrollmentClassMutation.mutate({
                                    enrollmentId: enr.id,
                                    status: e.target.value as EnrollmentStatus,
                                  })
                                }
                                className="w-auto text-xs"
                              >
                                <option value="ACTIVE">Inscrit</option>
                                <option value="TRANSFERRED">Transféré</option>
                                <option value="WITHDRAWN">Retiré</option>
                                <option value="COMPLETED">Terminé</option>
                              </Select>
                              <Button
                                size="xs"
                                variant="ghost"
                                className="text-red-600 dark:text-red-400"
                                aria-label={`Supprimer l’inscription ${enr.academicYearName}`}
                                title="Supprimer cette inscription"
                                onClick={() => setDeleteEnrollmentTarget(enr)}
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </Button>
                            </>
                          ) : (
                            <Badge variant="neutral">{ENROLLMENT_STATUS_LABELS[enr.status]}</Badge>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            <div className="space-y-3">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-sm font-semibold text-[var(--ui-text)]">
                  Parents & Responsables légaux
                </h3>
                <Link
                  to="/guardians"
                  className="text-xs font-medium text-[var(--ui-accent)] hover:underline"
                >
                  Gérer dans Parents & Tuteurs
                </Link>
              </div>

              {dossierQuery.data.guardians.length === 0 ? (
                <p className="text-xs text-[var(--ui-text-secondary)] py-4 border border-dashed border-[var(--ui-border)] rounded-[var(--radius-md)] text-center">
                  Aucun responsable légal associé à cet élève.
                </p>
              ) : (
                <div className="divide-y divide-[var(--ui-border-subtle)] border border-[var(--ui-border)] rounded-[var(--radius-md)]">
                  {dossierQuery.data.guardians.map((g) => (
                    <div key={g.guardianId} className="p-3 text-xs space-y-1">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-semibold text-[var(--ui-text)]">
                          {g.firstName} {g.lastName}
                        </span>
                        <span className="text-[var(--ui-text-secondary)]">
                          {RELATIONSHIP_LABELS[g.relationship] ?? g.relationship}
                          {g.isPrimaryContact ? ' · Contact principal' : ''}
                        </span>
                      </div>
                      <p className="text-[var(--ui-text-secondary)] font-mono tabular-nums">
                        {g.phone}
                        {g.email ? ` · ${g.email}` : ''}
                      </p>
                      <p className="text-[var(--ui-text-secondary)]">
                        {g.hasLegalCustody ? 'Autorité parentale' : 'Sans autorité parentale'} ·{' '}
                        {g.canPickup ? 'Autorisé à récupérer l’élève' : 'Sortie non autorisée'}
                      </p>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        ) : null}
      </DetailDrawer>

      {/* Modal Création / Modification d'élève */}
      <Modal
        open={formModalOpen}
        onClose={() => setFormModalOpen(false)}
        title={
          editingStudent
            ? `Modifier le dossier · ${editingStudent.matricule}`
            : 'Inscrire un nouvel élève'
        }
        size="xl"
        footer={
          <>
            <Button variant="outline" onClick={() => setFormModalOpen(false)}>
              Annuler
            </Button>
            <Button type="submit" form="student-form" loading={saveStudentMutation.isPending}>
              Enregistrer
            </Button>
          </>
        }
      >
        <form
          id="student-form"
          onSubmit={studentForm.handleSubmit((vals) => saveStudentMutation.mutate(vals))}
          className="space-y-5"
        >
          <div className="flex items-center gap-4 pb-4 border-b border-[var(--ui-border-subtle)]">
            {sanitizeImageSrc(watchFormPhoto) ? (
              <img
                src={sanitizeImageSrc(watchFormPhoto)!}
                alt="Aperçu élève"
                className="w-16 h-16 rounded-[var(--radius-md)] object-cover border border-[var(--ui-border)] shrink-0"
              />
            ) : (
              <div className="w-16 h-16 rounded-[var(--radius-md)] bg-[var(--ui-surface-subtle)] text-[var(--ui-text-secondary)] flex items-center justify-center shrink-0 border border-[var(--ui-border)]">
                <ImagePlus className="w-6 h-6" />
              </div>
            )}
            <div className="space-y-1.5">
              <div className="flex items-center gap-2">
                <label className="px-3 py-1.5 text-xs font-medium text-[var(--ui-text)] bg-[var(--ui-surface)] border border-[var(--ui-border)] hover:bg-[var(--ui-surface-subtle)] rounded-[var(--radius-md)] cursor-pointer">
                  Choisir une photo
                  <input
                    type="file"
                    accept="image/png,image/jpeg,image/webp"
                    className="sr-only"
                    onChange={(e) => handlePhotoUpload(e.target.files?.[0])}
                  />
                </label>
                {watchFormPhoto && (
                  <Button
                    size="xs"
                    variant="ghost"
                    className="text-red-600 dark:text-red-400"
                    leftIcon={<Trash2 className="w-3.5 h-3.5" />}
                    onClick={() => studentForm.setValue('photoUrl', null)}
                  >
                    Retirer
                  </Button>
                )}
              </div>
              <p className="text-[11px] text-[var(--ui-text-secondary)]">
                JPEG, PNG ou WebP · Redimensionné automatiquement pour le trombinoscope.
              </p>
            </div>
          </div>

          <FormSection title="Identité civile">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <FormField
                label="Prénom"
                htmlFor="st-first"
                required
                error={studentForm.formState.errors.firstName?.message}
              >
                <Input
                  id="st-first"
                  hasError={Boolean(studentForm.formState.errors.firstName)}
                  {...studentForm.register('firstName')}
                />
              </FormField>
              <FormField
                label="Nom"
                htmlFor="st-last"
                required
                error={studentForm.formState.errors.lastName?.message}
              >
                <Input
                  id="st-last"
                  hasError={Boolean(studentForm.formState.errors.lastName)}
                  {...studentForm.register('lastName')}
                />
              </FormField>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <FormField label="Genre" htmlFor="st-gender" required>
                <Select id="st-gender" {...studentForm.register('gender')}>
                  <option value="F">Féminin</option>
                  <option value="M">Masculin</option>
                </Select>
              </FormField>
              <FormField
                label="Date de naissance"
                htmlFor="st-dob"
                required
                error={studentForm.formState.errors.dateOfBirth?.message}
              >
                <Input
                  id="st-dob"
                  type="date"
                  className="font-mono"
                  hasError={Boolean(studentForm.formState.errors.dateOfBirth)}
                  {...studentForm.register('dateOfBirth')}
                />
              </FormField>
              <FormField label="Lieu de naissance" htmlFor="st-pob">
                <Input id="st-pob" {...studentForm.register('placeOfBirth')} />
              </FormField>
            </div>
          </FormSection>

          <FormSection title="Coordonnées & Suivi médical">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <FormField label="Nationalité" htmlFor="st-nat">
                <Input id="st-nat" {...studentForm.register('nationality')} />
              </FormField>
              <FormField label="Téléphone" htmlFor="st-phone">
                <Input id="st-phone" type="tel" {...studentForm.register('phone')} />
              </FormField>
              <FormField
                label="E-mail"
                htmlFor="st-email"
                error={studentForm.formState.errors.email?.message}
              >
                <Input
                  id="st-email"
                  type="email"
                  hasError={Boolean(studentForm.formState.errors.email)}
                  {...studentForm.register('email')}
                />
              </FormField>
            </div>

            <FormField label="Adresse" htmlFor="st-addr">
              <Input id="st-addr" {...studentForm.register('address')} />
            </FormField>

            <FormField label="Notes médicales / Allergies" htmlFor="st-med">
              <Textarea
                id="st-med"
                rows={2}
                placeholder="Allergies, PAI, observations particulières..."
                {...studentForm.register('medicalNotes')}
              />
            </FormField>
          </FormSection>

          {!editingStudent && (
            <div className="p-4 bg-[var(--ui-surface-subtle)] border border-[var(--ui-border)] rounded-[var(--radius-md)] space-y-3">
              <p className="text-xs font-semibold text-[var(--ui-text)]">
                Affectation immédiate en classe (optionnel)
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <FormField label="Année scolaire" htmlFor="st-enr-yr">
                  <Select
                    id="st-enr-yr"
                    {...studentForm.register('enrollYearId', { valueAsNumber: true })}
                  >
                    <option value={0}>Ne pas affecter maintenant</option>
                    {activeYears.map((y) => (
                      <option key={y.id} value={y.id}>
                        {y.name}
                      </option>
                    ))}
                  </Select>
                </FormField>
                <FormField label="Classe" htmlFor="st-enr-cls">
                  <Select
                    id="st-enr-cls"
                    disabled={watchFormYearId === 0}
                    {...studentForm.register('enrollClassId', { valueAsNumber: true })}
                  >
                    <option value={0}>Sélectionner une classe...</option>
                    {classesForFormYear.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name} ({c.enrolledCount}/{c.capacity})
                      </option>
                    ))}
                  </Select>
                </FormField>
              </div>
            </div>
          )}
        </form>
      </Modal>

      {/* Modal Import CSV */}
      <Modal
        open={importModalOpen}
        onClose={() => setImportModalOpen(false)}
        title="Importation CSV d’élèves"
        subtitle="Séparateur point-virgule (;) ou virgule (,). Les matricules manquants sont générés automatiquement."
        size="xl"
        footer={
          <>
            <Button variant="outline" onClick={() => setImportModalOpen(false)}>
              Fermer
            </Button>
            <Button
              loading={importMutation.isPending}
              disabled={csvText.trim().length < 5}
              onClick={() => importMutation.mutate()}
            >
              Lancer l’import
            </Button>
          </>
        }
      >
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <label className="px-3 py-1.5 text-xs font-medium text-[var(--ui-text)] bg-[var(--ui-surface)] border border-[var(--ui-border)] hover:bg-[var(--ui-surface-subtle)] rounded-[var(--radius-md)] cursor-pointer">
              Charger un fichier .csv
              <input
                type="file"
                accept=".csv,text/csv"
                className="sr-only"
                onChange={async (e) => {
                  const file = e.target.files?.[0];
                  if (file) setCsvText(await file.text());
                }}
              />
            </label>
            <button
              type="button"
              onClick={() => setCsvText(SAMPLE_CSV)}
              className="text-xs font-medium text-[var(--ui-accent)] hover:underline cursor-pointer"
            >
              Insérer un exemple CSV
            </button>
          </div>

          <Textarea
            rows={7}
            value={csvText}
            onChange={(e) => setCsvText(e.target.value)}
            placeholder="firstName;lastName;gender;dateOfBirth;placeOfBirth;nationality;phone;email;address"
            className="font-mono text-xs"
          />

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 p-3.5 bg-[var(--ui-surface-subtle)] border border-[var(--ui-border)] rounded-[var(--radius-md)]">
            <FormField label="Inscrire dans l’année (optionnel)" htmlFor="imp-yr">
              <Select
                id="imp-yr"
                controlSize="sm"
                value={importYearId}
                onChange={(e) => {
                  setImportYearId(Number(e.target.value));
                  setImportClassId(0);
                }}
              >
                <option value={0}>Aucune inscription immédiate</option>
                {activeYears.map((y) => (
                  <option key={y.id} value={y.id}>
                    {y.name}
                  </option>
                ))}
              </Select>
            </FormField>
            <FormField label="Classe cible" htmlFor="imp-cls">
              <Select
                id="imp-cls"
                controlSize="sm"
                disabled={importYearId === 0}
                value={importClassId}
                onChange={(e) => setImportClassId(Number(e.target.value))}
              >
                <option value={0}>Sélectionner une classe...</option>
                {classesForImportYear.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name} ({c.enrolledCount}/{c.capacity})
                  </option>
                ))}
              </Select>
            </FormField>
          </div>

          {importResult && (
            <div className="p-4 border border-[var(--ui-border)] rounded-[var(--radius-md)] bg-[var(--ui-surface-subtle)] space-y-2 text-xs">
              <p className="font-semibold text-[var(--ui-text)]">
                Résultat : {importResult.createdCount} créé(s) sur {importResult.totalRows} ligne(s)
                · {importResult.errorCount} erreur(s)
              </p>
              {importResult.errors.length > 0 && (
                <ul className="space-y-1 text-red-600 dark:text-red-400 max-h-32 overflow-y-auto">
                  {importResult.errors.map((err, idx) => (
                    <li key={idx}>
                      Ligne {err.row} : {err.reason}
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}
        </div>
      </Modal>

      <ConfirmModal
        open={Boolean(archiveTarget)}
        title={
          archiveTarget?.isArchived
            ? `Restaurer ${archiveTarget.firstName} ${archiveTarget.lastName} ?`
            : `Archiver ${archiveTarget?.firstName} ${archiveTarget?.lastName} ?`
        }
        description={
          archiveTarget?.isArchived
            ? 'Le dossier élève redeviendra actif dans les listes.'
            : 'Le dossier sera archivé tout en préservant l’historique de ses inscriptions et bulletins.'
        }
        confirmLabel={archiveTarget?.isArchived ? 'Restaurer' : 'Archiver'}
        danger={!archiveTarget?.isArchived}
        isPending={archiveMutation.isPending}
        onConfirm={() => archiveTarget && archiveMutation.mutate(archiveTarget)}
        onCancel={() => setArchiveTarget(null)}
      />

      <Modal
        open={Boolean(deleteStudentTarget)}
        onClose={() => {
          if (deleteStudentMutation.isPending) return;
          setDeleteStudentTarget(null);
          setForceDeleteStudentWarning(null);
          setForceDeleteStudentConfirm(false);
        }}
        title={
          deleteStudentTarget
            ? `Supprimer le dossier de ${deleteStudentTarget.firstName} ${deleteStudentTarget.lastName} ?`
            : 'Supprimer ?'
        }
        subtitle={
          deleteStudentTarget
            ? `Matricule ${deleteStudentTarget.matricule}. Cette suppression est définitive.`
            : undefined
        }
        size="md"
        footer={
          <>
            <Button
              variant="outline"
              disabled={deleteStudentMutation.isPending}
              onClick={() => {
                setDeleteStudentTarget(null);
                setForceDeleteStudentWarning(null);
                setForceDeleteStudentConfirm(false);
              }}
            >
              Annuler
            </Button>
            <Button
              variant="danger"
              loading={deleteStudentMutation.isPending}
              disabled={Boolean(forceDeleteStudentWarning) && !forceDeleteStudentConfirm}
              onClick={() =>
                deleteStudentTarget &&
                deleteStudentMutation.mutate({
                  id: deleteStudentTarget.id,
                  force: Boolean(forceDeleteStudentWarning),
                })
              }
            >
              Supprimer définitivement
            </Button>
          </>
        }
      >
        <div className="space-y-4">
          <div className="flex items-start gap-3">
            <div className="p-2 rounded-[var(--radius-md)] bg-red-500/10 text-red-600 dark:text-red-400 shrink-0">
              <AlertTriangle className="w-5 h-5" />
            </div>
            <p className="text-xs text-[var(--ui-text-secondary)] leading-relaxed">
              Vérifiez l’impact sur les inscriptions, notes et bulletins avant de confirmer.
            </p>
          </div>

          {forceDeleteStudentWarning && (
            <div className="space-y-3">
              <div className="p-3 bg-red-500/10 border border-red-500/25 rounded-[var(--radius-md)] text-xs text-red-700 dark:text-red-300 leading-relaxed">
                {forceDeleteStudentWarning}
              </div>
              <label className="flex items-start gap-2.5 text-xs text-[var(--ui-text)] cursor-pointer">
                <input
                  type="checkbox"
                  checked={forceDeleteStudentConfirm}
                  onChange={(e) => setForceDeleteStudentConfirm(e.target.checked)}
                  className="mt-0.5 rounded border-[var(--ui-border)] accent-red-600"
                />
                <span>
                  Confirmer la suppression définitive du dossier ainsi que de ses inscriptions,
                  présences, notes et bulletins associés.
                </span>
              </label>
            </div>
          )}
        </div>
      </Modal>

      <ConfirmModal
        open={Boolean(deleteEnrollmentTarget)}
        title={
          deleteEnrollmentTarget
            ? `Supprimer l’inscription en ${deleteEnrollmentTarget.className} (${deleteEnrollmentTarget.academicYearName}) ?`
            : 'Supprimer l’inscription ?'
        }
        description="Cette inscription annuelle sera retirée du dossier de l’élève et libérera une place dans la classe."
        confirmLabel="Supprimer l’inscription"
        danger
        isPending={deleteEnrollmentMutation.isPending}
        onConfirm={() =>
          deleteEnrollmentTarget && deleteEnrollmentMutation.mutate(deleteEnrollmentTarget.id)
        }
        onCancel={() => setDeleteEnrollmentTarget(null)}
      />
    </AppLayout>
  );
}
