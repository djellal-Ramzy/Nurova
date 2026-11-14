export default function HomePage() {
  return (
    <main className="mx-auto flex min-h-screen max-w-6xl flex-col justify-center gap-8 px-6 py-16">
      <div className="rounded-2xl border border-slate-200 bg-white p-10 shadow-sm">
        <p className="mb-3 text-sm font-semibold uppercase tracking-[0.2em] text-slate-500">
          NUVORA
        </p>
        <h1 className="text-4xl font-bold tracking-tight text-slate-900">E-commerce architecture ready</h1>
        <p className="mt-4 max-w-2xl text-lg text-slate-600">
          The foundation for the storefront, admin dashboard, API, shared packages, and database layer is in place.
        </p>
      </div>
    </main>
  );
}
