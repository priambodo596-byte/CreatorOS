import Link from 'next/link';
import {
  ArrowRight,
  BarChart3,
  Captions,
  LayoutDashboard,
  ListChecks,
  Scissors,
  TrendingUp,
  Upload,
  Workflow,
  type LucideIcon,
} from 'lucide-react';
import { Button } from '@/components/ui/button';

const PREVIEW_MENU: { icon: LucideIcon; label: string; active?: boolean }[] = [
  { icon: LayoutDashboard, label: 'Dashboard' },
  { icon: TrendingUp, label: 'Riset Tren' },
  { icon: ListChecks, label: 'AI Studio', active: true },
  { icon: Scissors, label: 'Video Studio' },
  { icon: Captions, label: 'Subtitle' },
  { icon: Upload, label: 'Upload Center' },
  { icon: BarChart3, label: 'Analytics' },
  { icon: Workflow, label: 'Automation' },
];

const PREVIEW_JOBS = [
  { title: 'Hook untuk video berikutnya', status: 'Selesai' },
  { title: 'Judul & deskripsi dari riset tren', status: 'Sedang dikerjakan' },
  { title: 'Potong klip dari video sendiri', status: 'Menunggu antrean' },
];

export default function LandingHero() {
  return (
    <section className="border-b border-border">
      <div className="mx-auto grid w-full max-w-6xl gap-12 px-4 py-14 sm:px-6 sm:py-20 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.05fr)] lg:items-center lg:gap-16 lg:px-8 lg:py-24">
        <div className="min-w-0">
          <p className="text-sm font-medium text-primary">
            Workspace pribadi kreator YouTube
          </p>
          <h1 className="mt-3 text-4xl font-semibold leading-tight tracking-tight text-foreground sm:text-5xl">
            Satu workspace untuk mengelola channel YouTube-mu.
          </h1>
          <p className="mt-5 max-w-xl text-base leading-relaxed text-muted-foreground sm:text-lg">
            CreatorOS menyatukan riset tren, antrean AI Studio yang dikerjakan
            Muse, editor video dan clipper, transkripsi subtitle, Upload
            Center, analytics channel, dan automation — tanpa berpindah-pindah
            alat untuk satu video.
          </p>

          <div className="mt-8 flex flex-col gap-3 sm:flex-row">
            <Button asChild size="lg" className="min-h-11 w-full sm:w-auto">
              <Link href="/auth/sign-in">
                Masuk ke workspace
                <ArrowRight className="ml-2 h-4 w-4" aria-hidden="true" />
              </Link>
            </Button>
            <Button
              asChild
              variant="outline"
              size="lg"
              className="min-h-11 w-full sm:w-auto"
            >
              <Link href="/auth/sign-up">Buat akun</Link>
            </Button>
          </div>

          <p className="mt-5 text-sm text-muted-foreground">
            Workspace pribadi, bukan layanan publik — tidak ada paket berbayar
            atau langganan di sini.
          </p>
        </div>

        {/* Ilustrasi tampilan dashboard. Isinya label fitur dan status
            antrean, bukan data channel sungguhan. */}
        <figure className="min-w-0">
          <div className="overflow-hidden rounded-xl border border-border bg-card">
            <div className="flex items-center gap-2 border-b border-border px-4 py-3">
              <span className="h-2.5 w-2.5 rounded-full bg-muted-foreground/40" />
              <span className="h-2.5 w-2.5 rounded-full bg-muted-foreground/40" />
              <span className="h-2.5 w-2.5 rounded-full bg-muted-foreground/40" />
              <span className="ml-2 truncate text-xs text-muted-foreground">
                CreatorOS — Dashboard
              </span>
            </div>
            <div className="flex min-w-0">
              <div className="hidden w-44 shrink-0 flex-col gap-1 border-r border-border p-3 sm:flex">
                {PREVIEW_MENU.map((item) => (
                  <span
                    key={item.label}
                    className={
                      item.active
                        ? 'flex items-center gap-2 rounded-md bg-muted px-2.5 py-2 text-sm font-medium text-foreground'
                        : 'flex items-center gap-2 rounded-md px-2.5 py-2 text-sm text-muted-foreground'
                    }
                  >
                    <item.icon
                      className="h-4 w-4 shrink-0"
                      aria-hidden="true"
                    />
                    <span className="truncate">{item.label}</span>
                  </span>
                ))}
              </div>
              <div className="min-w-0 flex-1 p-4 sm:p-5">
                <p className="text-sm font-semibold text-foreground">
                  Antrean AI Studio
                </p>
                <p className="mt-1 text-sm text-muted-foreground">
                  Pekerjaan dikerjakan Muse; statusnya terlihat sampai
                  selesai.
                </p>
                <ul className="mt-4 divide-y divide-border border-y border-border">
                  {PREVIEW_JOBS.map((job) => (
                    <li
                      key={job.title}
                      className="flex min-w-0 flex-wrap items-center justify-between gap-x-3 gap-y-1 py-3"
                    >
                      <span className="min-w-0 truncate text-sm text-foreground">
                        {job.title}
                      </span>
                      <span className="shrink-0 rounded-full border border-border px-2 py-0.5 text-xs font-medium text-muted-foreground">
                        {job.status}
                      </span>
                    </li>
                  ))}
                </ul>
                <p className="mt-4 text-sm text-muted-foreground">
                  Hasilnya muncul di halaman fitur tempat pekerjaan itu
                  diminta.
                </p>
              </div>
            </div>
          </div>
          <figcaption className="mt-3 text-center text-xs text-muted-foreground sm:text-left">
            Contoh tampilan dashboard. Bukan data channel sungguhan.
          </figcaption>
        </figure>
      </div>
    </section>
  );
}
