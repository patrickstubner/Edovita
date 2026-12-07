/**
 * Speicher-Schicht (ADR-001, ADR-002, ADR-004).
 * Stellt austauschbare Repositories (Dexie/IndexedDB und Memory), Schema-Migrationen,
 * Whitelist-Normalisierung (`coerceSettings`), Export/Import (`format: 1`) und `wipeAll` bereit.
 */
import { LANGUAGES_REGISTRY } from '../../content/generated/locales-index.ts';
import {
  coerceSettings as coerceSettingsWithRegistry,
  type LanguagesRegistry,
  type Settings,
} from '../domain/index.ts';

export const STORAGE_LAYER_VERSION = 1;

/**
 * Normalisiert gelesene Einstellungen standardmässig gegen `LANGUAGES_REGISTRY` (ADR-002, F1, F3a).
 */
export function coerceSettings(
  raw: unknown,
  registry: LanguagesRegistry = LANGUAGES_REGISTRY,
): Settings {
  return coerceSettingsWithRegistry(raw, registry);
}

export {
  CURRENT_DB_VERSION,
  DEFAULT_DB_NAME,
  EDOVITA_MIGRATIONS,
  EDOVITA_SCHEMA_V1,
  EDOVITA_SCHEMA_V3,
  EDOVITA_SCHEMA_V5,
  EDOVITA_SCHEMA_V6,
  EDOVITA_SCHEMA_V7,
  EdovitaDb,
  applyMigrations,
  type SchemaMigration,
  type StoredPlanRow,
  type StoredProfileRow,
  type StoredRatingRow,
  type StoredReceivedRow,
  type StoredShareHistoryRow,
  type StoredSavedRow,
  type StoredSettingsRow,
} from './db.ts';

export {
  StorageOperationError,
  isStorageQuotaError,
  toGenericStorageError,
  type StorageFailureCode,
} from './errors.ts';

export type {
  JournalRepository,
  PlanRepository,
  ProfileRepository,
  RatingsRepository,
  SettingsRepository,
  ReceivedShareRepository,
  ShareHistoryRepository,
  ShoppingRepository,
  StorageBundle,
  StorageSnapshotPatch,
  WeightDayChange,
  WeightDayResult,
} from './repositories.ts';

export {
  DexieJournalRepository,
  DexieProfileRepository,
} from './dexieHealthRepositories.ts';

export {
  MemoryJournalRepository,
  MemoryProfileRepository,
} from './memoryHealthRepositories.ts';

export {
  DexieReceivedShareRepository,
  MemoryReceivedShareRepository,
} from './receivedShareRepository.ts';

export {
  DexieShareHistoryRepository,
  MemoryShareHistoryRepository,
} from './shareHistoryRepository.ts';

export {
  DexiePlanRepository,
  DexieRatingsRepository,
  DexieSettingsRepository,
  DexieShoppingRepository,
  createDexieStorage,
  type DexieStorageBundle,
} from './dexieRepositories.ts';

export {
  MemoryPlanRepository,
  MemoryRatingsRepository,
  MemorySettingsRepository,
  MemoryShoppingRepository,
  createMemoryStorage,
} from './memoryRepositories.ts';

export {
  applyWeightDayChange,
  saveProfileAndTodayWeight,
} from './weightDay.ts';

export {
  clearEdovitaLocalStorage,
  exportAll,
  exportBundleV1Schema,
  exportPlanTransferBundle,
  importAll,
  importPlanTransferBundle,
  settingsSchema,
  wipeAll,
  type ImportErrorCode,
  type PlanTransferImportErrorCode,
} from './exportImport.ts';
