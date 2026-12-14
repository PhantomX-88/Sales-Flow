"use client";

import { ArrowRight, BarChart3, KanbanSquare, ListChecks, Target } from "lucide-react";
import Link from "next/link";

import { FollowUpPreview, PipelinePreview } from "@/components/marketing/dashboard-preview";
import { Button } from "@/components/ui/button";

const VALUE_POINTS = [
  {
    icon: KanbanSquare,
    title: "Deals in table or Kanban",
  },
  {
    icon: ListChecks,
    title: "Follow-ups that stay visible",
  },
  {
    icon: Target,
    title: "Revenue targets you can watch",
  },
] as const;

const STEPS = [
  {
    title: "Add your first deals",
    body: "Enter the opportunities you are working on now.",
  },
  {
    title: "See the pipeline and target view",
    body: "Open pipeline value, target progress, and what closes soon.",
  },
  {
    title: "Record the next step",
    body: "Log calls, meetings, and emails with a due date.",
  },
] as const;

const FAQS = [
  {
    question: "Who is SalesFlow for?",
    answer: "Owners and sales managers at small B2B businesses who want one place for deals, follow-ups, and targets.",
  },
  {
    question: "What does it track?",
    answer: "Deals, activities, next steps, tasks, company and contact records, and revenue targets.",
  },
  {
    question: "Which currencies are supported?",
    answer: "NGN and USD. Your organization chooses one during setup.",
  },
  {
    question: "Can my team use it?",
    answer: "Yes. Invite teammates by email. Each member works their own deals and target.",
  },
  {
    question: "Can I import and export data?",
    answer: "Yes. Import deals from CSV with a preview, and export your pipeline to CSV.",
  },
] as const;

export function LandingPage() {
  return (
    <div className="min-h-screen bg-background text-foreground">
      <a
        href="#main"
        className="sr-only focus:not-sr-only focus:absolute focus:left-4 focus:top-4 focus:z-50 focus:rounded-md focus:bg-primary focus:px-4 focus:py-2 focus:text-sm focus:text-primary-foreground"
      >
        Skip to main content
      </a>

      <header className="border-b border-border bg-card">
        <div className="mx-auto flex h-14 max-w-5xl items-center justify-between gap-3 px-4 sm:px-6">
          <Link href="/" className="flex items-center gap-2 text-[15px] font-semibold tracking-tight" aria-label="SalesFlow home">
            <span className="flex size-7 items-center justify-center rounded-md bg-primary text-primary-foreground">
              <BarChart3 className="size-4" aria-hidden="true" />
            </span>
            SalesFlow
          </Link>
          <nav aria-label="Page sections" className="hidden items-center gap-5 text-sm text-muted-foreground sm:flex">
            <a href="#product" className="hover:text-foreground">Product</a>
            <a href="#how-it-works" className="hover:text-foreground">How it works</a>
            <a href="#faq" className="hover:text-foreground">FAQ</a>
          </nav>
          <div className="flex items-center gap-1.5">
            <Button asChild variant="ghost" size="sm" className="text-muted-foreground hover:text-foreground">
              <Link href="/login">Log in</Link>
            </Button>
            <Button asChild size="sm" className="h-9 px-3.5">
              <Link href="/signup">Create an account</Link>
            </Button>
          </div>
        </div>
      </header>

      <main id="main">
        <section aria-labelledby="hero-heading" className="mx-auto w-full max-w-6xl px-4 pb-4 pt-10 sm:px-6 sm:pt-14">
          <div className="grid gap-4 lg:grid-cols-12">
            <div className="flex flex-col justify-center rounded-2xl border border-border bg-card px-6 py-9 shadow-card sm:px-10 sm:py-12 lg:col-span-6">
              <h1
                id="hero-heading"
                className="font-display text-4xl leading-[1.05] text-foreground sm:text-6xl"
              >
                Know where revenue stands—and what needs to happen next.
              </h1>
              <p className="mt-5 max-w-xl text-[15px] leading-6 text-muted-foreground sm:text-base">
                Track deals, follow-ups, and revenue targets in one clear workspace.
              </p>
              <div className="mt-8 flex flex-wrap items-center gap-3">
                <Button asChild size="lg" className="h-11 px-6">
                  <Link href="/signup">
                    Create an account
                    <ArrowRight aria-hidden="true" />
                  </Link>
                </Button>
              </div>
            </div>

            <div className="lg:col-span-6">
              <PipelinePreview />
            </div>
          </div>
        </section>

        <section id="product" aria-labelledby="product-heading" className="border-t border-border">
          <div className="mx-auto max-w-6xl px-4 py-12 sm:px-6 sm:py-16">
            <h2 id="product-heading" className="max-w-2xl font-display text-3xl leading-tight sm:text-4xl">
              One workspace for the three things that move revenue
            </h2>
            <div className="mt-8 grid gap-4 sm:grid-cols-3">
              {VALUE_POINTS.map((point) => (
                <div key={point.title} className="rounded-xl border border-border bg-card p-5 shadow-card">
                  <span className="inline-flex size-9 items-center justify-center rounded-lg bg-primary-soft text-primary">
                    <point.icon className="size-4" aria-hidden="true" />
                  </span>
                  <h3 className="mt-4 text-[17px] font-semibold leading-snug">{point.title}</h3>
                </div>
              ))}
            </div>
          </div>
        </section>

        <section id="how-it-works" aria-labelledby="steps-heading" className="border-t border-border bg-muted/50">
          <div className="mx-auto max-w-6xl px-4 py-12 sm:px-6 sm:py-16">
            <h2 id="steps-heading" className="max-w-2xl font-display text-3xl leading-tight sm:text-4xl">
              From first deal to daily routine
            </h2>
            <ol className="mt-8 grid gap-4 sm:grid-cols-3">
              {STEPS.map((step, index) => (
                <li key={step.title} className="rounded-xl border border-border bg-card p-5 shadow-card">
                  <p className="flex size-7 items-center justify-center rounded-full bg-primary text-xs font-bold text-primary-foreground" aria-hidden="true">
                    {index + 1}
                  </p>
                  <h3 className="mt-4 text-[17px] font-semibold leading-snug">{step.title}</h3>
                  <p className="mt-2 text-sm leading-6 text-muted-foreground">{step.body}</p>
                </li>
              ))}
            </ol>
          </div>
        </section>

        <section aria-labelledby="proof-heading" className="border-t border-border">
          <div className="mx-auto max-w-6xl px-4 py-12 sm:px-6 sm:py-16">
            <h2 id="proof-heading" className="max-w-2xl font-display text-3xl leading-tight sm:text-4xl">
              The next step is part of the deal record
            </h2>
            <div className="mt-8">
              <FollowUpPreview />
            </div>
          </div>
        </section>

        <section id="faq" aria-labelledby="faq-heading" className="border-t border-border bg-muted/50">
          <div className="mx-auto max-w-6xl px-4 py-12 sm:px-6 sm:py-16">
            <div className="grid gap-6 lg:grid-cols-12">
              <div className="lg:col-span-4">
                <h2 id="faq-heading" className="font-display text-3xl leading-tight sm:text-4xl">
                  Questions, answered plainly
                </h2>
              </div>
              <dl className="divide-y divide-border rounded-xl border border-border bg-card px-5 shadow-card lg:col-span-8">
                {FAQS.map((faq) => (
                  <div key={faq.question} className="py-5">
                    <dt className="text-[15px] font-semibold">{faq.question}</dt>
                    <dd className="mt-1.5 text-sm leading-6 text-muted-foreground">{faq.answer}</dd>
                  </div>
                ))}
              </dl>
            </div>
          </div>
        </section>

        <section aria-labelledby="cta-heading" className="border-t border-border">
          <div className="mx-auto max-w-6xl px-4 py-12 sm:px-6 sm:py-16">
            <div className="rounded-2xl bg-primary px-6 py-12 text-center text-primary-foreground shadow-card sm:px-10">
              <h2 id="cta-heading" className="font-display text-3xl leading-tight sm:text-4xl">
                See your pipeline clearly — starting today
              </h2>
              <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
                <Button
                  asChild
                  size="lg"
                  className="h-11 bg-primary-foreground px-6 text-primary hover:bg-primary-foreground/90"
                >
                  <Link href="/signup">Create an account</Link>
                </Button>
              </div>
            </div>
          </div>
        </section>
      </main>

      <footer className="border-t border-border bg-card">
        <div className="mx-auto flex max-w-5xl flex-col gap-6 px-4 py-8 sm:flex-row sm:items-start sm:justify-between sm:px-6">
          <div>
            <p className="flex items-center gap-2 text-sm font-semibold tracking-tight">
              <span className="flex size-6 items-center justify-center rounded-md bg-primary text-primary-foreground">
                <BarChart3 className="size-3.5" aria-hidden="true" />
              </span>
              SalesFlow
            </p>
          </div>
          <nav aria-label="Footer" className="flex flex-wrap gap-x-6 gap-y-2 text-sm text-muted-foreground">
            <a href="#product" className="hover:text-foreground">Product</a>
            <a href="#how-it-works" className="hover:text-foreground">How it works</a>
            <a href="#faq" className="hover:text-foreground">FAQ</a>
            <Link href="/login" className="hover:text-foreground">Log in</Link>
            <Link href="/signup" className="font-medium text-primary hover:underline">Create an account</Link>
            <Link href="/privacy" className="hover:text-foreground">Privacy</Link>
            <Link href="/terms" className="hover:text-foreground">Terms</Link>
          </nav>
        </div>
        <div className="mx-auto max-w-5xl border-t border-border px-4 py-4 sm:px-6">
          <p className="text-2xs text-muted-foreground">© 2026 SalesFlow.</p>
        </div>
      </footer>
    </div>
  );
}
