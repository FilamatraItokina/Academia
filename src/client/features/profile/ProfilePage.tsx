import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation } from '@tanstack/react-query';
import { Check, KeyRound, Moon, Palette, Save, Shield, Sun } from 'lucide-react';
import { type FormEvent, useEffect, useState } from 'react';
import { useForm } from 'react-hook-form';
import { z } from 'zod';
import { AppLayout } from '../../components/layout/AppLayout.tsx';
import {
  Avatar,
  Badge,
  Button,
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  CardDescription,
  FormField,
  Input,
} from '../../components/ui/index.ts';
import { useAuth } from '../../context/AuthContext.tsx';
import { PALETTE_OPTIONS, useTheme } from '../../context/ThemeContext.tsx';
import { useToast } from '../../context/ToastContext.tsx';
import { apiFetch, ApiClientError } from '../../services/apiClient.ts';
import type { UserProfile } from '../../types/api.ts';

const profileSchema = z.object({
  firstName: z.string().trim().min(1, 'Prénom requis.').max(80),
  lastName: z.string().trim().min(1, 'Nom requis.').max(80),
  phone: z.string().trim().max(30).optional(),
});

type ProfileFormValues = z.infer<typeof profileSchema>;

export function ProfilePage() {
  const { profile, refreshProfile, authMode } = useAuth();
  const { theme, setTheme, palette, setPalette, isDark } = useTheme();
  const toast = useToast();

  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmNewPassword, setConfirmNewPassword] = useState('');

  const form = useForm<ProfileFormValues>({
    resolver: zodResolver(profileSchema),
    defaultValues: {
      firstName: profile?.firstName ?? '',
      lastName: profile?.lastName ?? '',
      phone: profile?.phone ?? '',
    },
  });

  useEffect(() => {
    if (profile) {
      form.reset({
        firstName: profile.firstName,
        lastName: profile.lastName,
        phone: profile.phone ?? '',
      });
    }
  }, [profile, form]);

  const mutation = useMutation({
    mutationFn: (values: ProfileFormValues) =>
      apiFetch<{ user: UserProfile }>('/auth/me', {
        method: 'PATCH',
        body: JSON.stringify({
          firstName: values.firstName,
          lastName: values.lastName,
          phone: values.phone || null,
        }),
      }),
    onSuccess: async () => {
      await refreshProfile();
      toast.success('Votre profil a été mis à jour.');
    },
    onError: (err) => {
      toast.error(err instanceof ApiClientError ? err.message : 'Erreur lors de la mise à jour.');
    },
  });

  const passwordMutation = useMutation({
    mutationFn: () =>
      apiFetch<void>('/auth/local-password', {
        method: 'POST',
        body: JSON.stringify({
          currentPassword: currentPassword || undefined,
          newPassword,
        }),
      }),
    onSuccess: () => {
      setCurrentPassword('');
      setNewPassword('');
      setConfirmNewPassword('');
      toast.success('Mot de passe local mis à jour avec succès.');
    },
    onError: (err) => {
      toast.error(
        err instanceof ApiClientError ? err.message : 'Impossible de modifier le mot de passe.'
      );
    },
  });

  const handlePasswordSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (newPassword.length < 8) {
      toast.error('Le nouveau mot de passe doit contenir au moins 8 caractères.');
      return;
    }
    if (newPassword !== confirmNewPassword) {
      toast.error('La confirmation du mot de passe ne correspond pas.');
      return;
    }
    passwordMutation.mutate();
  };

  const fullName = profile ? `${profile.firstName} ${profile.lastName}` : 'Utilisateur';

  return (
    <AppLayout
      title="Mon profil"
      subtitle="Informations personnelles, thème, palette de couleurs et autorisations actives"
    >
      <div className="space-y-6 max-w-3xl">
        {/* Identity Summary Header */}
        <Card className="p-5 sm:p-6">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="flex items-center gap-4 min-w-0">
              <Avatar name={fullName} src={profile?.avatarUrl} size="lg" />
              <div className="min-w-0">
                <h2 className="font-display text-lg font-semibold text-[var(--ui-text)] truncate">
                  {fullName}
                </h2>
                <p className="text-xs font-mono text-[var(--ui-text-secondary)] break-all">
                  {profile?.email}
                </p>
                <div className="mt-2 flex flex-wrap items-center gap-1.5">
                  {profile?.roles.map((r) => (
                    <Badge key={r.id} variant="primary">
                      {r.name}
                    </Badge>
                  ))}
                </div>
              </div>
            </div>
          </div>
        </Card>

        {/* Personal Information Form */}
        <Card>
          <CardHeader>
            <CardTitle>Informations personnelles</CardTitle>
            <CardDescription>
              Mettez à jour votre nom complet et votre numéro de téléphone de contact.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <form
              onSubmit={form.handleSubmit((vals) => mutation.mutate(vals))}
              className="space-y-5"
            >
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <FormField
                  label="Prénom"
                  required
                  htmlFor="prof-firstName"
                  error={form.formState.errors.firstName?.message}
                >
                  <Input
                    id="prof-firstName"
                    type="text"
                    hasError={Boolean(form.formState.errors.firstName)}
                    {...form.register('firstName')}
                  />
                </FormField>

                <FormField
                  label="Nom"
                  required
                  htmlFor="prof-lastName"
                  error={form.formState.errors.lastName?.message}
                >
                  <Input
                    id="prof-lastName"
                    type="text"
                    hasError={Boolean(form.formState.errors.lastName)}
                    {...form.register('lastName')}
                  />
                </FormField>
              </div>

              <FormField label="Téléphone" htmlFor="prof-phone">
                <Input id="prof-phone" type="text" {...form.register('phone')} />
              </FormField>

              <div className="pt-2 flex justify-end">
                <Button
                  type="submit"
                  variant="primary"
                  loading={mutation.isPending}
                  leftIcon={<Save className="w-4 h-4" />}
                  className="w-full sm:w-auto"
                >
                  Enregistrer
                </Button>
              </div>
            </form>
          </CardContent>
        </Card>

        {/* Appearance & Palette Card */}
        <Card>
          <CardHeader>
            <div className="flex items-center gap-2">
              <Palette className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
              <CardTitle>Apparence &amp; Palette</CardTitle>
            </div>
            <CardDescription>
              Personnalisez le mode d’affichage et la palette colorimétrique de votre espace.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-5">
            <div>
              <p className="text-xs font-medium text-[var(--ui-text-secondary)] mb-2.5">
                Mode d’affichage
              </p>
              <div className="grid grid-cols-2 gap-3 max-w-md">
                <button
                  type="button"
                  onClick={() => setTheme('light')}
                  className={`flex items-center justify-center gap-2 px-4 py-2.5 min-h-[44px] text-sm font-medium rounded-xl border transition-colors cursor-pointer ${
                    theme === 'light'
                      ? 'bg-indigo-50 dark:bg-indigo-950/60 border-indigo-300 dark:border-indigo-700 text-indigo-700 dark:text-indigo-300'
                      : 'bg-[var(--ui-surface)] border-[var(--ui-border)] text-[var(--ui-text-secondary)] hover:bg-[var(--ui-surface-subtle)]'
                  }`}
                >
                  <Sun className="w-4 h-4 shrink-0" />
                  Mode clair
                </button>
                <button
                  type="button"
                  onClick={() => setTheme('dark')}
                  className={`flex items-center justify-center gap-2 px-4 py-2.5 min-h-[44px] text-sm font-medium rounded-xl border transition-colors cursor-pointer ${
                    theme === 'dark'
                      ? 'bg-indigo-50 dark:bg-indigo-950/60 border-indigo-300 dark:border-indigo-700 text-indigo-700 dark:text-indigo-300'
                      : 'bg-[var(--ui-surface)] border-[var(--ui-border)] text-[var(--ui-text-secondary)] hover:bg-[var(--ui-surface-subtle)]'
                  }`}
                >
                  <Moon className="w-4 h-4 shrink-0" />
                  Mode sombre
                </button>
              </div>
            </div>

            <div>
              <p className="text-xs font-medium text-[var(--ui-text-secondary)] mb-2.5">
                Palette de couleurs
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {PALETTE_OPTIONS.map((option) => {
                  const selected = palette === option.key;
                  return (
                    <button
                      key={option.key}
                      type="button"
                      onClick={() => setPalette(option.key)}
                      className={`flex items-center justify-between gap-3 px-3.5 py-3 rounded-xl border text-left transition-colors cursor-pointer ${
                        selected
                          ? 'bg-indigo-50/70 dark:bg-indigo-950/40 border-indigo-400 dark:border-indigo-600'
                          : 'bg-[var(--ui-surface)] border-[var(--ui-border)] hover:bg-[var(--ui-surface-subtle)]'
                      }`}
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <span
                          className="w-4 h-4 rounded-full shrink-0 ring-2 ring-black/10 dark:ring-white/15"
                          style={{ backgroundColor: isDark ? option.darkSwatch : option.swatch }}
                          aria-hidden="true"
                        />
                        <div className="min-w-0">
                          <p className="text-sm font-semibold text-[var(--ui-text)] truncate">
                            {option.label}
                          </p>
                          <p className="text-[11px] text-[var(--ui-text-secondary)] truncate">
                            {option.description}
                          </p>
                        </div>
                      </div>
                      {selected && (
                        <Check className="w-4 h-4 text-indigo-600 dark:text-indigo-400 shrink-0" />
                      )}
                    </button>
                  );
                })}
              </div>
            </div>
          </CardContent>
        </Card>

        {authMode.localSinglePcMode && (
          <Card>
            <CardHeader>
              <div className="flex items-center gap-2">
                <KeyRound className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
                <CardTitle>Mot de passe local du logiciel</CardTitle>
              </div>
              <CardDescription>
                Modifiez le mot de passe utilisé pour vous connecter hors ligne sur ce poste.
              </CardDescription>
            </CardHeader>
            <CardContent>
              <form onSubmit={handlePasswordSubmit} className="space-y-4">
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                  <FormField label="Mot de passe actuel" htmlFor="prof-curr-pwd">
                    <Input
                      id="prof-curr-pwd"
                      type="password"
                      value={currentPassword}
                      onChange={(e) => setCurrentPassword(e.target.value)}
                    />
                  </FormField>
                  <FormField label="Nouveau mot de passe" required hint="8+ car." htmlFor="prof-new-pwd">
                    <Input
                      id="prof-new-pwd"
                      type="password"
                      required
                      minLength={8}
                      value={newPassword}
                      onChange={(e) => setNewPassword(e.target.value)}
                    />
                  </FormField>
                  <FormField label="Confirmer" required htmlFor="prof-conf-pwd">
                    <Input
                      id="prof-conf-pwd"
                      type="password"
                      required
                      minLength={8}
                      value={confirmNewPassword}
                      onChange={(e) => setConfirmNewPassword(e.target.value)}
                    />
                  </FormField>
                </div>
                <div className="flex justify-end">
                  <Button
                    type="submit"
                    variant="primary"
                    loading={passwordMutation.isPending}
                    leftIcon={<KeyRound className="w-4 h-4" />}
                  >
                    Mettre à jour le mot de passe
                  </Button>
                </div>
              </form>
            </CardContent>
          </Card>
        )}

        <Card>
          <CardHeader>
            <div className="flex items-center gap-2">
              <Shield className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
              <CardTitle>Rôles &amp; Permissions actives</CardTitle>
            </div>
            <CardDescription>
              Rôles attribués : {profile?.roles.map((r) => r.name).join(' · ') || 'Aucun'}
            </CardDescription>
          </CardHeader>
          <CardContent>
            <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-2">
              {profile?.permissions.map((perm) => (
                <div
                  key={perm}
                  className="px-3 py-2 flex items-center border border-[var(--ui-border)] rounded-lg text-xs font-mono text-[var(--ui-text-secondary)] bg-[var(--ui-surface-subtle)]/70"
                >
                  {perm}
                </div>
              ))}
            </div>
          </CardContent>
        </Card>
      </div>
    </AppLayout>
  );
}
