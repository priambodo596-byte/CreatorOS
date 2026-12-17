import Link from 'next/link';
import { ArrowRight } from 'lucide-react';
import { FAQS } from '@/lib/landing-data';
import type { LandingContent } from '@/lib/landing-content';
import { Button } from '@/components/ui/button';
import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from '@/components/ui/accordion';

export function LandingFAQ() {
  return (
    <section id="faq" className="scroll-mt-20 border-b border-border">
      <div className="mx-auto grid w-full max-w-6xl gap-10 px-4 py-14 sm:px-6 sm:py-20 lg:grid-cols-[minmax(0,0.85fr)_minmax(0,1.4fr)] lg:gap-16 lg:px-8">
        <div className="min-w-0">
          <h2 className="text-3xl font-semibold tracking-tight text-foreground sm:text-4xl">
            Pertanyaan umum
          </h2>
          <p className="mt-4 max-w-md leading-relaxed text-muted-foreground">
            Hal-hal yang paling sering ditanyakan tentang workspace ini.
          </p>
        </div>

        <Accordion
          type="single"
          collapsible
          className="min-w-0 border-y border-border"
        >
          {FAQS.map((faq, i) => (
            <AccordionItem
              key={faq.question}
              value={`item-${i}`}
              className="border-border"
            >
              <AccordionTrigger className="min-h-11 text-left text-base font-medium text-foreground hover:no-underline">
                {faq.question}
              </AccordionTrigger>
              <AccordionContent className="text-sm leading-relaxed text-muted-foreground">
                {faq.answer}
              </AccordionContent>
            </AccordionItem>
          ))}
        </Accordion>
      </div>
    </section>
  );
}

export function LandingCTA({ content }: { content: LandingContent }) {
  return (
    <section aria-label="Masuk ke CreatorOS">
      <div className="mx-auto w-full max-w-6xl px-4 py-14 sm:px-6 sm:py-20 lg:px-8">
        <div className="rounded-xl border border-border bg-card px-5 py-10 text-center sm:px-10 sm:py-12">
          <h2 className="mx-auto max-w-xl text-2xl font-semibold tracking-tight text-foreground sm:text-3xl">
            {content.ctaTitle}
          </h2>
          <p className="mx-auto mt-3 max-w-xl leading-relaxed text-muted-foreground">
            {content.ctaDescription}
          </p>
          <div className="mt-7 flex flex-col items-center justify-center gap-3 sm:flex-row">
            <Button asChild size="lg" className="min-h-11 w-full sm:w-auto">
              <Link href={content.ctaPrimaryButton.href}>
                {content.ctaPrimaryButton.label}
                <ArrowRight className="ml-2 h-4 w-4" aria-hidden="true" />
              </Link>
            </Button>
            <Button
              asChild
              variant="outline"
              size="lg"
              className="min-h-11 w-full sm:w-auto"
            >
              <Link href={content.ctaSecondaryButton.href}>
                {content.ctaSecondaryButton.label}
              </Link>
            </Button>
          </div>
        </div>
      </div>
    </section>
  );
}
