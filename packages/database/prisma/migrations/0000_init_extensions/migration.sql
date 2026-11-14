-- =====================================================================
--  NUVORA — Migration 0000 : prérequis SQL hors de portée de Prisma
--  À exécuter AVANT la première migration générée par Prisma
--  (prisma migrate dev --create-only, puis coller ce fichier en tête).
-- =====================================================================

CREATE EXTENSION IF NOT EXISTS pgcrypto;    -- gen_random_bytes / gen_random_uuid
CREATE EXTENSION IF NOT EXISTS unaccent;    -- recherche insensible aux accents
CREATE EXTENSION IF NOT EXISTS pg_trgm;     -- tolérance aux fautes (ILIKE / similarity)

-- ---------------------------------------------------------------------
--  UUID v7 (PostgreSQL 16 n'en fournit pas nativement ; PG18 oui).
--  48 bits de timestamp ms + 74 bits aléatoires. Ordonné dans le temps,
--  donc insertions séquentielles dans l'index B-tree.
-- ---------------------------------------------------------------------
CREATE OR REPLACE FUNCTION uuid_generate_v7()
RETURNS uuid
LANGUAGE sql
VOLATILE PARALLEL SAFE
AS $$
  SELECT encode(
    set_bit(
      set_bit(
        overlay(
          uuid_send(gen_random_uuid())
          PLACING substring(int8send(floor(extract(epoch FROM clock_timestamp()) * 1000)::bigint) FROM 3)
          FROM 1 FOR 6
        ),
        52, 1),
      53, 1),
    'hex')::uuid;
$$;

-- ---------------------------------------------------------------------
--  Configuration de recherche FR/AR : unaccent + simple (pas de stemming
--  arabe fiable en natif ; la normalisation hamza/ta marbouta est faite
--  dans normalize_search_text()).
-- ---------------------------------------------------------------------
CREATE TEXT SEARCH CONFIGURATION nuvora_search ( COPY = simple );
ALTER TEXT SEARCH CONFIGURATION nuvora_search
  ALTER MAPPING FOR hword, hword_part, word WITH unaccent, simple;

CREATE OR REPLACE FUNCTION normalize_search_text(txt text)
RETURNS text
LANGUAGE sql IMMUTABLE PARALLEL SAFE
AS $$
  -- unaccent qualifié + dictionnaire explicite : obligatoire car la fonction
  -- est IMMUTABLE et utilisée dans un index d'expression (PG17+ construit
  -- les index avec search_path = pg_catalog, pg_temp).
  SELECT lower(public.unaccent('public.unaccent'::regdictionary,
    translate(
      regexp_replace(coalesce(txt, ''), '[ً-ْـ]', '', 'g'), -- diacritiques + tatweel
      'أإآةىؤئ',
      'اااهيوي'
    )
  ));
$$;
