export * from './schema/model.js';
export { canonicalForm, fingerprint } from './schema/canonical.js';
export { compare, differencesText, namesThatDifferOnlyInCase, type Difference, type NamesInAnotherCase } from './schema/compare.js';
export { stillWorks, type Incompatibility } from './schema/still-works.js';
export { canBeEmpty, connected, insertOrder, referringTables, ringsOf, ringText, type Reference, type Referring, type Ring } from './schema/rings.js';
export type { Plan, PlanBatch, PlanCondition, PlanHa, PlanObject, PlanPart, PlanSnippet, PlanStatement, PlanStep, PlanTestRow, PlanTestValue } from './plan/plan.js';
export type { Database, DatabaseProvider, DatabaseRow } from './database/database.js';
