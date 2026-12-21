import { APP_NAME, DEFAULT_PORTS } from '@twiggy-genie/shared';

export default function HomePage() {
  return (
    <main className="mx-auto flex min-h-screen max-w-3xl flex-col justify-center px-6 py-16">
      <span className="mb-3 inline-flex w-fit rounded-full border border-[var(--border)] bg-[var(--card)] px-3 py-1 text-xs font-medium text-[var(--muted-foreground)]">
        Phase 0 · Workspace Initialized
      </span>
      <h1 className="text-4xl font-bold tracking-tight sm:text-5xl">{APP_NAME}</h1>
      <p className="mt-4 max-w-xl text-base leading-relaxed text-[var(--muted-foreground)]">
        AI-powered food delivery platform built for both the Genie web assistant and any
        MCP-compatible client over Streamable HTTP.
      </p>
      <div className="mt-8 grid gap-3 sm:grid-cols-3">
        <div className="rounded-xl border border-[var(--border)] bg-[var(--card)] p-4">
          <div className="text-xs font-medium text-[var(--muted-foreground)]">Web App</div>
          <div className="mt-1 font-mono text-sm font-semibold">:{DEFAULT_PORTS.WEB}</div>
        </div>
        <div className="rounded-xl border border-[var(--border)] bg-[var(--card)] p-4">
          <div className="text-xs font-medium text-[var(--muted-foreground)]">Backend API</div>
          <div className="mt-1 font-mono text-sm font-semibold">:{DEFAULT_PORTS.API}</div>
        </div>
        <div className="rounded-xl border border-[var(--border)] bg-[var(--card)] p-4">
          <div className="text-xs font-medium text-[var(--muted-foreground)]">MCP Server</div>
          <div className="mt-1 font-mono text-sm font-semibold">:{DEFAULT_PORTS.MCP}</div>
        </div>
      </div>
    </main>
  );
}
