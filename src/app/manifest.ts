import type { MetadataRoute } from 'next';

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: 'QueryCraft',
    short_name: 'QueryCraft',
    description:
      'Visual DBMS learning platform for SQL, relational algebra, tuple calculus, and ER diagrams.',
    start_url: '/',
    display: 'standalone',
    background_color: '#16181b',
    theme_color: '#16181b',
    icons: [
      { src: '/icons/icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
      { src: '/icons/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
    ],
  };
}
