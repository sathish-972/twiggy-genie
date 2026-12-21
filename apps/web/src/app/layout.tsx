import type { Metadata } from 'next';
import { APP_NAME } from '@twiggy-genie/shared';
import './globals.css';

export const metadata: Metadata = {
  title: APP_NAME,
  description:
    'AI-powered food delivery platform with a Genie web app and Streamable HTTP MCP server.',
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <body className="min-h-screen antialiased">{children}</body>
    </html>
  );
}
