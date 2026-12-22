export interface LocalSchoolStatusResponse<TSchool> {
  hasSchool: boolean;
  schools: TSchool[];
}

/**
 * Charge et valide le statut de l’école locale.
 * Une erreur réseau ou une réponse incohérente est propagée afin que l’appelant
 * n’interprète jamais une vérification échouée comme une installation vierge.
 */
export async function detectLocalSchools<TSchool>(
  fetchStatus: () => Promise<unknown>
): Promise<TSchool[]> {
  const response: unknown = await fetchStatus();
  if (typeof response !== 'object' || response === null) {
    throw new Error('Réponse de statut d’école invalide.');
  }

  const status = response as Partial<LocalSchoolStatusResponse<unknown>>;
  if (typeof status.hasSchool !== 'boolean' || !Array.isArray(status.schools)) {
    throw new Error('Réponse de statut d’école invalide.');
  }

  if (status.hasSchool !== (status.schools.length > 0)) {
    throw new Error('Réponse de statut d’école incohérente.');
  }

  return status.schools as TSchool[];
}
