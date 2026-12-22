import { describe, expect, it } from 'vitest';
import { detectLocalSchools } from '../src/client/context/localSchoolDetection.ts';

interface TestSchool {
  id: number;
  name: string;
}

describe('détection de l’école locale', () => {
  it('retourne les écoles enregistrées lorsque le statut confirme leur présence', async () => {
    const school: TestSchool = { id: 1, name: 'Collège Saint-Michel' };

    await expect(
      detectLocalSchools<TestSchool>(async () => ({ hasSchool: true, schools: [school] }))
    ).resolves.toEqual([school]);
  });

  it('retourne une liste vide uniquement lorsque le statut confirme une installation vierge', async () => {
    await expect(
      detectLocalSchools<TestSchool>(async () => ({ hasSchool: false, schools: [] }))
    ).resolves.toEqual([]);
  });

  it('propage une erreur réseau au lieu de traiter l’installation comme vierge', async () => {
    const networkError = new Error('Serveur local inaccessible');

    await expect(
      detectLocalSchools<TestSchool>(async () => {
        throw networkError;
      })
    ).rejects.toBe(networkError);
  });

  it('rejette une réponse sans tableau schools', async () => {
    await expect(
      detectLocalSchools<TestSchool>(async () => ({ hasSchool: false }))
    ).rejects.toThrow('Réponse de statut d’école invalide.');
  });

  it('rejette une réponse dont hasSchool contredit le tableau schools', async () => {
    const school: TestSchool = { id: 1, name: 'Collège Saint-Michel' };

    await expect(
      detectLocalSchools<TestSchool>(async () => ({ hasSchool: false, schools: [school] }))
    ).rejects.toThrow('Réponse de statut d’école incohérente.');

    await expect(
      detectLocalSchools<TestSchool>(async () => ({ hasSchool: true, schools: [] }))
    ).rejects.toThrow('Réponse de statut d’école incohérente.');
  });
});
