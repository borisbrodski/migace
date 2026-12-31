/** Whose a page is: the developer who writes migrations, the host who runs them, or both. Every page says it in its front matter. */
export type Audience = 'developer' | 'host' | 'both';
export interface NavItem { title: string; href: string; }
export interface NavGroup { title: string; audience: Audience; items: NavItem[]; }

/**
 * The documentation: a shared part, the path of the developer and the path of the host. A reader sees the shared part
 * and their own path; the order of a path also drives its previous and next links.
 */
export const docsNav: NavGroup[] = [
  {
    title: 'Start here',
    audience: 'both',
    items: [
      { title: 'How MIG-Ace works', href: '/docs/' },
      { title: 'What exists today', href: '/docs/status/' },
    ],
  },
  {
    title: 'For developers',
    audience: 'developer',
    items: [
      { title: 'Writing migrations', href: '/docs/developer/' },
      { title: 'Getting started', href: '/docs/getting-started/' },
      { title: 'The bookshop example', href: '/docs/bookshop/' },
    ],
  },
  {
    title: 'Snippets and MigQL',
    audience: 'developer',
    items: [
      { title: 'Snippets', href: '/docs/snippets/' },
      { title: 'Statements', href: '/docs/statements/' },
      { title: 'Actions', href: '/docs/actions/' },
      { title: 'Data migrations', href: '/docs/data-migrations/' },
      { title: 'Conditions', href: '/docs/conditions/' },
      { title: 'Native SQL', href: '/docs/native-sql/' },
      { title: 'Views, functions and triggers', href: '/docs/views-functions-triggers/' },
    ],
  },
  {
    title: 'Test data and the proof',
    audience: 'developer',
    items: [
      { title: 'Test data', href: '/docs/test-data/' },
      { title: 'The proof loop', href: '/docs/proof-loop/' },
      { title: 'The desired schema', href: '/docs/desired-schema/' },
      { title: 'Generated snippets', href: '/docs/generated-snippets/' },
      { title: 'Moving columns to another table', href: '/docs/moving-columns/' },
    ],
  },
  {
    title: 'Releases',
    audience: 'developer',
    items: [
      { title: 'Releases and branches', href: '/docs/releases-and-branches/' },
      { title: 'Fixing mistakes', href: '/docs/fixing-mistakes/' },
      { title: 'A release shipped a mistake', href: '/docs/shipped-a-mistake/' },
      { title: 'Running migrations', href: '/docs/running-migrations/' },
      { title: 'New and existing databases', href: '/docs/first-run/' },
    ],
  },
  {
    title: 'Rolling upgrades',
    audience: 'developer',
    items: [
      { title: 'Zero-downtime changes', href: '/docs/zero-downtime/' },
      { title: 'Switching rolling upgrades on and off', href: '/docs/switching-rolling-upgrades/' },
      { title: 'MIG-Ace in the Helm chart of your application', href: '/docs/helm-chart/' },
    ],
  },
  {
    title: 'The build and the editor',
    audience: 'developer',
    items: [
      { title: 'The Gradle plugin', href: '/docs/gradle-plugin/' },
      { title: 'With Spring Boot', href: '/docs/spring-boot/' },
      { title: 'Commands', href: '/docs/commands/' },
      { title: 'Configuration', href: '/docs/configuration/' },
      { title: 'Complete example', href: '/docs/complete-example/' },
      { title: 'Editor support', href: '/docs/editor-support/' },
    ],
  },
  {
    title: 'For hosts',
    audience: 'host',
    items: [
      { title: 'What MIG-Ace does to your database', href: '/docs/host/' },
      { title: 'Upgrading from a command line', href: '/docs/host/command-line/' },
      { title: 'Running the script with psql', href: '/docs/host/with-psql/' },
      { title: 'The first install', href: '/docs/host/first-install/' },
      { title: 'An upgrade with the application stopped', href: '/docs/host/upgrade-stopped/' },
      { title: 'An upgrade without downtime', href: '/docs/host/upgrade-without-downtime/' },
      { title: 'Rolling upgrades in Kubernetes', href: '/docs/host/kubernetes/' },
      { title: 'The values of the chart', href: '/docs/host/chart-values/' },
      { title: 'Which address a migration takes', href: '/docs/host/which-address/' },
      { title: 'Rolling upgrades in OpenShift', href: '/docs/host/openshift/' },
      { title: 'An upgrade failed', href: '/docs/host/upgrade-failed/' },
      { title: 'A database that is too old for a release', href: '/docs/host/database-too-old/' },
      { title: 'What a message means, and what to do', href: '/docs/host/messages/' },
      { title: 'The rights that MIG-Ace needs', href: '/docs/host/rights/' },
    ],
  },
  {
    title: 'Shared',
    audience: 'both',
    items: [
      { title: 'How MIG-Ace is tested', href: '/docs/quality/' },
      { title: 'Glossary', href: '/docs/glossary/' },
    ],
  },
];

/** The pages of one path, in their order. */
export function pathOf(audience: 'developer' | 'host'): NavItem[] {
  return docsNav.filter((group) => group.audience === audience).flatMap((group) => group.items);
}

/** The first page of each path: what a reader of a shared page is offered. */
export const PATHS: Record<'developer' | 'host', NavItem> = {
  developer: { title: 'For developers: writing migrations', href: pathOf('developer')[0].href },
  host: { title: 'For hosts: running an application', href: pathOf('host')[0].href },
};

/**
 * What the sidebar of a page shows: the shared part and the path of the page. On a shared page both paths stand as
 * one line each; on a page of a path the other path does, as the way to the other side.
 */
export function sidebarOf(audience: Audience): NavGroup[] {
  const shared = docsNav.filter((group) => group.audience === 'both');
  const [start, ...rest] = shared;
  const others = (['developer', 'host'] as const).filter((each) => each !== audience);
  const ways: NavGroup = { title: audience === 'both' ? 'Two paths' : 'The other side', audience: 'both', items: others.map((each) => PATHS[each]) };
  return [start, ...(audience === 'both' ? [ways] : docsNav.filter((group) => group.audience === audience)), ...rest, ...(audience === 'both' ? [] : [ways])];
}

/** The page before and the page behind a page: of its path, or of the shared part. */
export function neighboursOf(href: string, audience: Audience): { prev?: NavItem, next?: NavItem } {
  const pages = docsNav.filter((group) => group.audience === audience).flatMap((group) => group.items);
  const index = pages.findIndex((item) => item.href === href);
  return { prev: index > 0 ? pages[index - 1] : undefined, next: index >= 0 && index < pages.length - 1 ? pages[index + 1] : undefined };
}

export const docsFlat: NavItem[] = docsNav.flatMap((g) => g.items);
