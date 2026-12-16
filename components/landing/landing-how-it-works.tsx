import { STEPS } from '@/lib/landing-data';

export default function LandingHowItWorks() {
  return (
    <section id="cara-kerja" className="scroll-mt-20 border-b border-border">
      <div className="mx-auto w-full max-w-6xl px-4 py-14 sm:px-6 sm:py-20 lg:px-8">
        <div className="max-w-2xl">
          <h2 className="text-3xl font-semibold tracking-tight text-foreground sm:text-4xl">
            Cara kerja
          </h2>
          <p className="mt-4 leading-relaxed text-muted-foreground">
            Alur satu video di CreatorOS, dari mencari topik sampai melihat
            hasil tayangnya.
          </p>
        </div>

        <ol className="mt-10 grid grid-cols-1 gap-x-8 gap-y-8 sm:grid-cols-2 lg:grid-cols-4">
          {STEPS.map((step) => (
            <li
              key={step.number}
              className="min-w-0 border-t-2 border-border pt-5"
            >
              <span className="text-sm font-semibold text-primary">
                Langkah {step.number}
              </span>
              <h3 className="mt-2 font-semibold text-foreground">
                {step.title}
              </h3>
              <p className="mt-1.5 text-sm leading-relaxed text-muted-foreground">
                {step.description}
              </p>
            </li>
          ))}
        </ol>
      </div>
    </section>
  );
}
