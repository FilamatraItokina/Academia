"""Exceptions métier typées pour Académia Desktop."""

from __future__ import annotations


class DomainError(Exception):
    """Erreur métier générique."""


class ValidationError(DomainError):
    """Données saisies invalides."""


class NotFoundError(DomainError):
    """Ressource introuvable."""


class ConflictError(DomainError):
    """Conflit d'unicité, de capacité ou d'horaire."""


class ForbiddenError(DomainError):
    """Action interdite par les droits ou l'état de l'année scolaire."""


class AuthError(DomainError):
    """Échec d'authentification."""
