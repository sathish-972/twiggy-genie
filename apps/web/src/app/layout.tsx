import type { Metadata } from 'next';
import { APP_NAME } from '@twiggy-genie/shared';
import '@fontsource-variable/dm-sans';
import '@fontsource-variable/fraunces/wght-italic.css';
import { Shell } from '@/components/shell';
import './globals.css';

export const metadata: Metadata = {
  title: APP_NAME,
  description: 'Find a meal that fits your tastes, dietary preferences and budget with Twiggy Genie.',
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <body className="min-h-screen antialiased">
        <Shell>{children}</Shell>
      </body>
    </html>
  );
}
