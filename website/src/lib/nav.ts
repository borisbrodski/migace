export interface NavItem { title: string; href: string; }
export interface NavGroup { title: string; items: NavItem[]; }

/** Documentation sidebar. The order here also drives the previous/next links. */
export const docsNav: NavGroup[] = [
  {
    title: 'Start here',
    items: [
      { title: 'How MIG-Ace works', href: '/docs/' },
      { title: 'For developers: writing migrations', href: '/docs/developer/' },
      { title: 'For hosts: running an application', href: '/docs/host/' },
      { title: 'Getting started', href: '/docs/getting-started/' },
      { title: 'The bookshop example', href: '/docs/bookshop/' },
      { title: 'What exists today', href: '/docs/status/' },
    ],
  },
  {
    title: 'Writing migrations',
    items: [
      { title: 'Generated snippets', href: '/docs/generated-snippets/' },
      { title: 'Snippets', href: '/docs/snippets/' },
      { title: 'Statements', href: '/docs/statements/' },
      { title: 'Actions', href: '/docs/actions/' },
      { title: 'Data migrations', href: '/docs/data-migrations/' },
      { title: 'Conditions', href: '/docs/conditions/' },
      { title: 'Test data', href: '/docs/test-data/' },
      { title: 'Native SQL', href: '/docs/native-sql/' },
      { title: 'Views, functions and triggers', href: '/docs/views-functions-triggers/' },
    ],
  },
  {
    title: 'How it is proven',
    items: [
      { title: 'The proof loop', href: '/docs/proof-loop/' },
      { title: 'The desired schema', href: '/docs/desired-schema/' },
    ],
  },
  {
    title: 'Life after release',
    items: [
      { title: 'Running migrations', href: '/docs/running-migrations/' },
      { title: 'New and existing databases', href: '/docs/first-run/' },
      { title: 'Fixing mistakes', href: '/docs/fixing-mistakes/' },
      { title: 'Releases and branches', href: '/docs/releases-and-branches/' },
      { title: 'Zero-downtime changes', href: '/docs/zero-downtime/' },
      { title: 'Switching rolling upgrades on and off', href: '/docs/switching-rolling-upgrades/' },
      { title: 'Rolling upgrades in Kubernetes', href: '/docs/kubernetes/' },
      { title: 'Rolling upgrades in OpenShift', href: '/docs/openshift/' },
    ],
  },
  {
    title: 'Reference',
    items: [
      { title: 'Complete example', href: '/docs/complete-example/' },
      { title: 'Commands', href: '/docs/commands/' },
      { title: 'The Gradle plugin', href: '/docs/gradle-plugin/' },
      { title: 'With Spring Boot', href: '/docs/spring-boot/' },
      { title: 'Configuration', href: '/docs/configuration/' },
      { title: 'Editor support', href: '/docs/editor-support/' },
      { title: 'How MIG-Ace is tested', href: '/docs/quality/' },
      { title: 'Glossary', href: '/docs/glossary/' },
    ],
  },
];

export const docsFlat: NavItem[] = docsNav.flatMap((g) => g.items);
