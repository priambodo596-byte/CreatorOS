import {
  BarChart3,
  Captions,
  ListChecks,
  Scissors,
  TrendingUp,
  Upload,
  Workflow,
  type LucideIcon,
} from 'lucide-react';
import { FEATURES } from '@/lib/landing-data';

const iconMap: Record<string, LucideIcon> = {
  TrendingUp,
  ListChecks,
  Scissors,
  Captions,
  Upload,
  BarChart3,
  Workflow,
};

export default function LandingFeatures() {
  return (
    <section id="fitur" className="scroll-mt-20 border-b border-border">
      <div className="mx-auto grid w-full max-w-6xl gap-10 px-4 py-14 sm:px-6 sm:py-20 lg:grid-cols-[minmax(0,0.85fr)_minmax(0,1.4fr)] lg:gap-16 lg:px-8">
        <div className="min-w-0 lg:sticky lg:top-24 lg:self-start">
          <h2 className="text-3xl font-semibold tracking-tight text-foreground sm:text-4xl">
            Fitur yang benar-benar ada
          </h2>
          <p className="mt-4 max-w-md leading-relaxed text-muted-foreground">
            Setiap fitur di samping sudah berjalan di dashboard dan dipakai
            untuk mengelola channel. Tidak ada fitur pajangan: yang belum ada
            tidak ditulis di sini.
          </p>
        </div>

        <ul className="min-w-0 divide-y divide-border border-y border-border">
          {FEATURES.map((feature) => {
            const Icon = iconMap[feature.icon];
            return (
              <li
                key={feature.title}
                className="flex min-w-0 gap-4 py-5 sm:gap-5 sm:py-6"
              >
                <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-border bg-card text-primary">
                  {Icon && <Icon className="h-5 w-5" aria-hidden="true" />}
                </span>
                <div className="min-w-0">
                  <h3 className="font-semibold text-foreground">
                    {feature.title}
                  </h3>
                  <p className="mt-1 text-sm leading-relaxed text-muted-foreground">
                    {feature.description}
                  </p>
                </div>
              </li>
            );
          })}
        </ul>
      </div>
    </section>
  );
}
