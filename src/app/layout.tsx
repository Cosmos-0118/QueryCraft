import type { Metadata } from 'next';
import { Suspense } from 'react';
import { Geist, Geist_Mono } from 'next/font/google';
import { ThemeProvider } from '@/shared/ui/theme/provider';
import { buildThemeBootScript, buildThemeStylesheet, DEFAULT_THEME } from '@/shared/ui/theme/theme';
import { LoadingOverlay } from '@/shared/ui/loading/overlay';
import { RouteChangeLoader } from '@/shared/ui/loading/route-change-loader';
import './globals.css';

const geistSans = Geist({
  variable: '--font-geist-sans',
  subsets: ['latin'],
});

const geistMono = Geist_Mono({
  variable: '--font-geist-mono',
  subsets: ['latin'],
});

export const metadata: Metadata = {
  title: 'QueryCraft | Visual DBMS Learning Platform',
  description:
    'An interactive, visual DBMS learning platform that teaches database concepts by showing, not just telling. Master SQL, relational algebra, normalization, and ER diagrams.',
  openGraph: {
    title: 'QueryCraft | Visual DBMS Learning Platform',
    description:
      'Master DBMS visually. SQL sandbox, relational algebra playground, ER diagram builder, and normalization wizard, all in one platform.',
    type: 'website',
  },
};

const themeStylesheet = buildThemeStylesheet();
const themeBootScript = buildThemeBootScript();

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" data-color-theme={DEFAULT_THEME} suppressHydrationWarning>
      <head>
        <style id="qc-themes" dangerouslySetInnerHTML={{ __html: themeStylesheet }} />
        <script dangerouslySetInnerHTML={{ __html: themeBootScript }} />
      </head>
      <body className={`${geistSans.variable} ${geistMono.variable} antialiased`}>
        <ThemeProvider>
          <LoadingOverlay />
          <Suspense>
            <RouteChangeLoader />
          </Suspense>
          {children}
        </ThemeProvider>
      </body>
    </html>
  );
}
