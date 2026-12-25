import { defineConfig } from 'astro/config';

export default defineConfig({
  site: 'https://migace.openbrod.org',
  // The pages for a cluster moved into the path of the host.
  redirects: {
    '/docs/kubernetes/': '/docs/host/kubernetes/',
    '/docs/openshift/': '/docs/host/openshift/',
  },
  markdown: {
    shikiConfig: { themes: { light: 'github-light', dark: 'one-dark-pro' } },
  },
});
