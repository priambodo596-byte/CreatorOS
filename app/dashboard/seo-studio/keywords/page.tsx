'use client';

import { useState, useEffect, useCallback, useMemo } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import {
  Search,
  Sparkles,
  Loader2,
  TrendingUp,
  TrendingDown,
  Minus,
  Download,
  Save,
  ArrowUp,
  ArrowDown,
  Filter,
  History,
  Trash2,
  Target,
} from 'lucide-react';
import {
  PageHeader,
  EmptyState,
  ErrorState,
  SearchInput,
} from '@/components/dashboard/shared';
import { Card } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Badge } from '@/components/ui/badge';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { cn } from '@/lib/utils';
import { useToast } from '@/hooks/use-toast';
import { supabase, supabaseUrl, supabaseAnonKey } from '@/lib/supabase-client';
import { ResearchActions } from '@/components/research/research-actions';
import { JobQueue } from '@/components/ai-studio/job-queue';
import {
  RESEARCH_JOB_FEATURES,
  formatResearchFetchedAt,
  type ResearchItem,
} from '@/lib/research-processing';

type TrendDirection = 'up' | 'down' | 'stable';
type SortField = 'volume' | 'difficulty' | 'competition' | 'avgViews';
type DifficultyBand = 'Easy' | 'Medium' | 'Hard';

// Kontrak Edge Function youtube-keywords:
//   request  { keyword, region, language }
//   response { keyword, suggestions: [{ keyword, searchVolume, competition,
//              difficulty, trend, avgViews, topVideoTitle, topVideoId,
//              relatedKeywords }], fetchedAt }
// searchVolume = total views video teratas terkait (estimasi, BUKAN volume
// pencarian resmi); competition = jumlah hasil pencarian YouTube;
// difficulty = rumus lokal dari kompetisi + rata-rata views. Backend tidak
// menyediakan CPC/opportunity, jadi keduanya tidak ditampilkan/dikarang.
interface KeywordIdea {
  keyword: string;
  searchVolume: number;
  competition: number;
  difficulty: number;
  trendDirection: TrendDirection;
  avgViews: number;
  topVideoTitle: string;
  topVideoId: string;
}

interface SearchHistoryEntry {
  keyword: string;
  country: string;
  language: string;
  resultCount: number;
  searchedAt: string;
}

const COUNTRIES = [
  { value: 'ID', label: 'Indonesia' },
  { value: 'US', label: 'United States' },
  { value: 'GB', label: 'United Kingdom' },
  { value: 'CA', label: 'Canada' },
  { value: 'AU', label: 'Australia' },
  { value: 'DE', label: 'Germany' },
  { value: 'FR', label: 'France' },
  { value: 'JP', label: 'Japan' },
  { value: 'IN', label: 'India' },
  { value: 'BR', label: 'Brazil' },
  { value: 'MX', label: 'Mexico' },
  { value: 'ES', label: 'Spain' },
  { value: 'IT', label: 'Italy' },
  { value: 'KR', label: 'South Korea' },
  { value: 'NL', label: 'Netherlands' },
];

const LANGUAGES = [
  { value: 'id', label: 'Bahasa Indonesia' },
  { value: 'en', label: 'English' },
  { value: 'es', label: 'Spanish' },
  { value: 'fr', label: 'French' },
  { value: 'de', label: 'German' },
  { value: 'ja', label: 'Japanese' },
  { value: 'ko', label: 'Korean' },
  { value: 'pt', label: 'Portuguese' },
  { value: 'it', label: 'Italian' },
  { value: 'hi', label: 'Hindi' },
  { value: 'zh', label: 'Chinese' },
];

const DIFFICULTY_COLORS: Record<DifficultyBand, string> = {
  Easy: 'bg-success/15 text-success border-success/30',
  Medium: 'bg-warning/15 text-warning border-warning/30',
  Hard: 'bg-destructive/15 text-destructive border-destructive/30',
};

function difficultyBand(difficulty: number): DifficultyBand {
  if (difficulty >= 70) return 'Hard';
  if (difficulty >= 40) return 'Medium';
  return 'Easy';
}

function getTrendIcon(direction: TrendDirection) {
  if (direction === 'up') return <TrendingUp className="h-3.5 w-3.5 text-success" />;
  if (direction === 'down') return <TrendingDown className="h-3.5 w-3.5 text-destructive" />;
  return <Minus className="h-3.5 w-3.5 text-muted-foreground" />;
}

function formatVolume(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(1)}K`;
  return n.toString();
}

function getDifficultyColor(score: number): string {
  if (score >= 70) return 'text-destructive';
  if (score >= 40) return 'text-warning';
  return 'text-success';
}

export default function KeywordResearchPage() {
  const { toast } = useToast();
  const [keyword, setKeyword] = useState('');
  const [country, setCountry] = useState('US');
  const [language, setLanguage] = useState('en');
  const [searching, setSearching] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [results, setResults] = useState<KeywordIdea[]>([]);
  const [hasSearched, setHasSearched] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [difficultyFilter, setDifficultyFilter] = useState<DifficultyBand | 'All'>('All');
  const [sortField, setSortField] = useState<SortField>('volume');
  const [sortDirection, setSortDirection] = useState<'asc' | 'desc'>('desc');
  const [history, setHistory] = useState<SearchHistoryEntry[]>([]);
  const [saving, setSaving] = useState(false);
  // Metadata hasil pencarian terakhir (seed/negara/bahasa/waktu ambil) supaya
  // label cakupan tidak berubah saat user mengganti filter setelah mencari.
  const [resultMeta, setResultMeta] = useState<{
    keyword: string;
    country: string;
    language: string;
    fetchedAt: string;
  } | null>(null);

  // Load search history from localStorage on mount
  useEffect(() => {
    try {
      const stored = localStorage.getItem('seo-keyword-history');
      if (stored) {
        setHistory(JSON.parse(stored));
      }
    } catch {
      // ignore parse errors
    }
  }, []);

  const saveHistory = useCallback((entries: SearchHistoryEntry[]) => {
    setHistory(entries);
    try {
      localStorage.setItem('seo-keyword-history', JSON.stringify(entries.slice(0, 20)));
    } catch {
      // ignore storage errors
    }
  }, []);

  const handleSearch = useCallback(async () => {
    if (!keyword.trim()) {
      toast({ title: 'Please enter a seed keyword', variant: 'destructive' });
      return;
    }
    setSearching(true);
    setError(null);
    setResults([]);
    try {
      const { data: session } = await supabase.auth.getSession();
      const token = session?.session?.access_token;

      if (!token) throw new Error('Authentication required: sign in before keyword research.');
      const res = await fetch(`${supabaseUrl}/functions/v1/youtube-keywords`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          apikey: supabaseAnonKey,
          Authorization: `Bearer ${token}`,
        },
        // Backend membaca `region` (bukan country) + `language`.
        body: JSON.stringify({
          keyword: keyword.trim(),
          region: country,
          language,
        }),
      });

      if (!res.ok) {
        const data = (await res.json().catch(() => null)) as { error?: unknown } | null;
        const msg = typeof data?.error === 'string' ? data.error : '';
        throw new Error(
          msg && !/YOUTUBE_API_KEY|Edge Function|secret/i.test(msg)
            ? msg
            : 'Data keyword YouTube sedang tidak bisa diambil. Pastikan akun YouTube terhubung di menu Integrasi, lalu coba lagi.',
        );
      }

      const data = await res.json();
      // Backend mengembalikan `suggestions`, bukan keywords/results.
      const ideas: KeywordIdea[] = (Array.isArray(data.suggestions) ? data.suggestions : []).map(
        (k: Record<string, unknown>) => ({
          keyword: String(k.keyword || ''),
          searchVolume: Number(k.searchVolume ?? 0),
          competition: Number(k.competition ?? 0),
          difficulty: Number(k.difficulty ?? 0),
          trendDirection: (k.trend as TrendDirection) || 'stable',
          avgViews: Number(k.avgViews ?? 0),
          topVideoTitle: String(k.topVideoTitle || ''),
          topVideoId: String(k.topVideoId || ''),
        })
      );

      setResults(ideas);
      setHasSearched(true);
      setResultMeta({
        keyword: keyword.trim(),
        country,
        language,
        fetchedAt:
          typeof data.fetchedAt === 'string' && data.fetchedAt
            ? data.fetchedAt
            : new Date().toISOString(),
      });

      // Save to history
      const entry: SearchHistoryEntry = {
        keyword: keyword.trim(),
        country,
        language,
        resultCount: ideas.length,
        searchedAt: new Date().toISOString(),
      };
      const newHistory = [entry, ...history.filter((h) => h.keyword !== keyword.trim())].slice(0, 20);
      saveHistory(newHistory);

      toast({ title: 'Keywords found', description: `${ideas.length} keyword ideas` });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unknown error';
      setError(msg);
      toast({ title: 'Search failed', description: msg, variant: 'destructive' });
    } finally {
      setSearching(false);
    }
  }, [keyword, country, language, history, saveHistory, toast]);

  const filteredAndSorted = useMemo(() => {
    const filtered = results.filter((k) => {
      const matchesSearch = !searchQuery || k.keyword.toLowerCase().includes(searchQuery.toLowerCase());
      const matchesDifficulty =
        difficultyFilter === 'All' || difficultyBand(k.difficulty) === difficultyFilter;
      return matchesSearch && matchesDifficulty;
    });

    return filtered.sort((a, b) => {
      let cmp = 0;
      switch (sortField) {
        case 'volume':
          cmp = a.searchVolume - b.searchVolume;
          break;
        case 'difficulty':
          cmp = a.difficulty - b.difficulty;
          break;
        case 'competition':
          cmp = a.competition - b.competition;
          break;
        case 'avgViews':
          cmp = a.avgViews - b.avgViews;
          break;
      }
      return sortDirection === 'desc' ? -cmp : cmp;
    });
  }, [results, searchQuery, difficultyFilter, sortField, sortDirection]);

  const scopeLabel = resultMeta
    ? `Keyword Research (SEO Studio) seed "${resultMeta.keyword}", negara ${resultMeta.country}, bahasa ${resultMeta.language} (volume/kesulitan/trend = estimasi heuristik lokal)`
    : 'Keyword Research (SEO Studio)';

  const toResearchItem = (k: KeywordIdea): ResearchItem => ({
    source: 'keyword',
    title: k.keyword,
    metrics: {
      estimasi_volume_views_video_teratas: k.searchVolume,
      kompetisi_jumlah_hasil_pencarian: k.competition,
      kesulitan_estimasi_heuristik_0_100: k.difficulty,
      rata_rata_views_video_teratas: k.avgViews,
      trend_estimasi_heuristik: k.trendDirection,
      ...(k.topVideoTitle ? { video_teratas_terkait: k.topVideoTitle } : {}),
    },
    description: k.topVideoId
      ? `Keyword terkait seed "${resultMeta?.keyword ?? keyword.trim()}". Video teratas terkait: ${k.topVideoTitle} (https://www.youtube.com/watch?v=${k.topVideoId})`
      : `Keyword terkait seed "${resultMeta?.keyword ?? keyword.trim()}".`,
    fetchedAt: resultMeta?.fetchedAt ?? new Date().toISOString(),
    scopeLabel,
  });

  const handleSort = useCallback((field: SortField) => {
    if (sortField === field) {
      setSortDirection((prev) => (prev === 'desc' ? 'asc' : 'desc'));
    } else {
      setSortField(field);
      setSortDirection('desc');
    }
  }, [sortField]);

  const handleExportCSV = useCallback(() => {
    if (!filteredAndSorted.length) return;
    const headers = [
      'Keyword',
      'Estimasi volume (total views video teratas terkait)',
      'Hasil pencarian (kompetisi)',
      'Kesulitan (estimasi lokal 0-100)',
      'Trend (estimasi)',
      'Rata-rata views video teratas',
      'Video teratas',
    ];
    const rows = filteredAndSorted.map((k) => [
      k.keyword,
      k.searchVolume,
      k.competition,
      k.difficulty,
      k.trendDirection,
      k.avgViews,
      k.topVideoTitle,
    ]);
    const csv = [headers, ...rows].map((row) => row.map((c) => `"${c}"`).join(',')).join('\n');
    const blob = new Blob([csv], { type: 'text/csv' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `keywords-${keyword.trim().toLowerCase().replace(/\s+/g, '-')}-${country}.csv`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    toast({ title: 'CSV exported', description: `${filteredAndSorted.length} keywords` });
  }, [filteredAndSorted, keyword, country, toast]);

  const handleSave = useCallback(async () => {
    if (!filteredAndSorted.length) return;
    setSaving(true);
    try {
      const { data: userData } = await supabase.auth.getUser();
      const userId = userData?.user?.id;
      if (!userId) throw new Error('Not authenticated');

      const inserts = filteredAndSorted.map((k) => ({
        user_id: userId,
        keyword: k.keyword,
        // Estimasi total views video teratas, bukan volume pencarian resmi.
        search_volume: k.searchVolume,
        competition: String(k.competition),
        // Backend tidak menyediakan CPC/opportunity: simpan null, jangan karang.
        cpc: null,
        trend_direction: k.trendDirection,
        opportunity_score: null,
        country,
        language,
      }));

      const { error: saveError } = await supabase
        .from('seo_saved_keywords')
        .insert(inserts);

      if (saveError) throw saveError;
      toast({ title: 'Keywords saved to Supabase', description: `${inserts.length} keywords saved` });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unknown error';
      toast({ title: 'Save failed', description: msg, variant: 'destructive' });
    } finally {
      setSaving(false);
    }
  }, [filteredAndSorted, country, language, toast]);

  const handleHistoryClick = useCallback((entry: SearchHistoryEntry) => {
    setKeyword(entry.keyword);
    setCountry(entry.country);
    setLanguage(entry.language);
  }, []);

  const handleClearHistory = useCallback(() => {
    saveHistory([]);
    toast({ title: 'Search history cleared' });
  }, [saveHistory, toast]);

  return (
    <div className="space-y-6 p-4 md:p-6 lg:p-8">
      <PageHeader
        title="Kata Kunci SEO"
        description="Ide keyword dari data YouTube asli. 'Estimasi volume' = total views video teratas terkait (bukan volume pencarian resmi); kompetisi = jumlah hasil pencarian; kesulitan & trend adalah estimasi rumus lokal. CPC/opportunity tidak tersedia dari backend, jadi tidak ditampilkan."
      />

      {/* Input form */}
      <Card className="bg-card border border-border shadow-xs p-5">
        <div className="space-y-4">
          <div>
            <Label htmlFor="kw-seed" className="mb-2 block">Seed Keyword</Label>
            <Input
              id="kw-seed"
              value={keyword}
              onChange={(e) => setKeyword(e.target.value)}
              placeholder="e.g. react tutorial"
              onKeyDown={(e) => {
                if (e.key === 'Enter') handleSearch();
              }}
            />
          </div>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <Label className="mb-2 block">Negara</Label>
              <Select value={country} onValueChange={setCountry}>
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {COUNTRIES.map((c) => (
                    <SelectItem key={c.value} value={c.value}>{c.label}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div>
              <Label className="mb-2 block">Bahasa</Label>
              <Select value={language} onValueChange={setLanguage}>
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {LANGUAGES.map((l) => (
                    <SelectItem key={l.value} value={l.value}>{l.label}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>
          <Button
            onClick={handleSearch}
            disabled={searching || !keyword.trim()}
            className="w-full sm:w-auto"
          >
            {searching ? (
              <>
                <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                Searching...
              </>
            ) : (
              <>
                <Search className="mr-2 h-4 w-4" />
                Search Keywords
              </>
            )}
          </Button>
        </div>
      </Card>

      {/* Search History */}
      {history.length > 0 && (
        <Card className="bg-card border border-border shadow-xs p-4">
          <div className="mb-3 flex items-center justify-between">
            <div className="flex items-center gap-2">
              <History className="h-4 w-4 text-muted-foreground" />
              <span className="text-sm font-medium">Search History</span>
            </div>
            <Button variant="ghost" size="sm" onClick={handleClearHistory}>
              <Trash2 className="mr-1 h-3 w-3" />
              Bersihkan
            </Button>
          </div>
          <div className="flex flex-wrap gap-2">
            {history.map((entry, i) => (
              <button
                key={i}
                onClick={() => handleHistoryClick(entry)}
                className="group flex items-center gap-2 rounded-lg border border-border bg-muted/30 px-3 py-1.5 text-xs transition-colors hover:border-primary/30 hover:bg-primary/5"
              >
                <span className="font-medium">{entry.keyword}</span>
                <span className="text-muted-foreground">
                  {entry.country} · {entry.resultCount} results
                </span>
              </button>
            ))}
          </div>
        </Card>
      )}

      {/* Results */}
      <AnimatePresence mode="wait">
        {searching ? (
          <motion.div key="loading" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
            <Card className="bg-card border border-border shadow-xs p-8">
              <div className="flex flex-col items-center justify-center text-center">
                <Loader2 className="h-10 w-10 animate-spin text-primary" />
                <p className="mt-4 text-sm font-medium">Searching for keyword ideas...</p>
                <p className="mt-1 text-xs text-muted-foreground">
                  Mengambil video terkait, jumlah hasil pencarian, dan estimasi kesulitan untuk &quot;{keyword}&quot;
                </p>
              </div>
            </Card>
          </motion.div>
        ) : error ? (
          <motion.div key="error" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
            <ErrorState message={error} onRetry={handleSearch} />
          </motion.div>
        ) : hasSearched && results.length > 0 ? (
          <motion.div key="result" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
            <div className="space-y-4">
              {/* Toolbar */}
              <Card className="bg-card border border-border shadow-xs p-4">
                <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
                  <div>
                    <div className="flex items-center gap-2">
                      <Target className="h-5 w-5 text-primary" />
                      <span className="font-display text-lg font-semibold">
                        {filteredAndSorted.length} Keyword Ideas
                      </span>
                    </div>
                    <p className="mt-1 text-xs text-muted-foreground">
                      Cakupan: {scopeLabel}
                      {resultMeta && (
                        <> · data diambil {formatResearchFetchedAt(resultMeta.fetchedAt)}</>
                      )}
                    </p>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <Button variant="outline" size="sm" onClick={handleExportCSV} disabled={!filteredAndSorted.length}>
                      <Download className="mr-2 h-3.5 w-3.5" />
                      Export CSV
                    </Button>
                    <Button variant="outline" size="sm" onClick={handleSave} disabled={saving || !filteredAndSorted.length}>
                      {saving ? (
                        <>
                          <Loader2 className="mr-2 h-3.5 w-3.5 animate-spin" />
                          Saving...
                        </>
                      ) : (
                        <>
                          <Save className="mr-2 h-3.5 w-3.5" />
                          Save to Supabase
                        </>
                      )}
                    </Button>
                  </div>
                </div>

                {/* Filters */}
                <div className="mt-3 flex flex-col gap-3 sm:flex-row sm:items-center">
                  <div className="min-w-0 flex-1">
                    <SearchInput
                      value={searchQuery}
                      onChange={setSearchQuery}
                      placeholder="Cari kata kunci..."
                    />
                  </div>
                  <div className="flex min-w-0 items-center gap-2">
                    <Filter className="h-4 w-4 text-muted-foreground" />
                    <Select value={difficultyFilter} onValueChange={(v) => setDifficultyFilter(v as DifficultyBand | 'All')}>
                      <SelectTrigger className="w-full min-w-0 sm:w-[170px]">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="All">Semua kesulitan (estimasi)</SelectItem>
                        <SelectItem value="Easy">Easy (&lt;40)</SelectItem>
                        <SelectItem value="Medium">Medium (40-69)</SelectItem>
                        <SelectItem value="Hard">Hard (70+)</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                </div>
              </Card>

              {/* Keyword cards (mobile <md) */}
              <div className="space-y-3 md:hidden">
                {filteredAndSorted.map((k, i) => (
                  <Card key={`card-${k.keyword}-${i}`} className="bg-card border border-border shadow-xs p-4">
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <p className="min-w-0 flex-1 break-words text-sm font-medium">{k.keyword}</p>
                      <div className="flex shrink-0 items-center gap-1.5">
                        {getTrendIcon(k.trendDirection)}
                        <span className="text-xs capitalize text-muted-foreground">{k.trendDirection}</span>
                      </div>
                    </div>
                    <dl className="mt-3 grid grid-cols-2 gap-2 text-xs">
                      <div className="rounded-lg bg-muted/30 p-2">
                        <dt className="text-muted-foreground">Estimasi volume*</dt>
                        <dd className="mt-0.5 font-mono font-medium">{formatVolume(k.searchVolume)}</dd>
                      </div>
                      <div className="rounded-lg bg-muted/30 p-2">
                        <dt className="text-muted-foreground">Hasil pencarian</dt>
                        <dd className="mt-0.5 font-mono font-medium">{formatVolume(k.competition)}</dd>
                      </div>
                      <div className="rounded-lg bg-muted/30 p-2">
                        <dt className="text-muted-foreground">Kesulitan (estimasi)</dt>
                        <dd className="mt-1 flex items-center gap-2">
                          <Badge variant="outline" className={cn('border', DIFFICULTY_COLORS[difficultyBand(k.difficulty)])}>
                            {difficultyBand(k.difficulty)}
                          </Badge>
                          <span className={cn('font-display text-sm font-bold', getDifficultyColor(k.difficulty))}>{k.difficulty}</span>
                        </dd>
                      </div>
                      <div className="rounded-lg bg-muted/30 p-2">
                        <dt className="text-muted-foreground">Rata-rata views teratas</dt>
                        <dd className="mt-0.5 font-mono font-medium">{formatVolume(k.avgViews)}</dd>
                      </div>
                    </dl>
                    {k.topVideoId && (
                      <a
                        href={`https://www.youtube.com/watch?v=${k.topVideoId}`}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="mt-3 line-clamp-2 text-xs text-muted-foreground hover:text-primary hover:underline"
                      >
                        {k.topVideoTitle || k.topVideoId}
                      </a>
                    )}
                    <div className="mt-3 border-t border-border/50 pt-3">
                      <ResearchActions item={toResearchItem(k)} />
                    </div>
                  </Card>
                ))}
              </div>

              {/* Keywords Table (md+) */}
              <Card className="bg-card border border-border shadow-xs hidden overflow-hidden p-0 md:block">
                <div className="overflow-x-auto">
                  <Table>
                    <TableHeader>
                      <TableRow className="hover:bg-transparent">
                        <TableHead className="w-[28%]">Kata Kunci</TableHead>
                        <TableHead>
                          <button className="flex items-center gap-1 hover:text-foreground" onClick={() => handleSort('volume')}>
                            Estimasi volume*
                            {sortField === 'volume' && (sortDirection === 'desc' ? <ArrowDown className="h-3 w-3" /> : <ArrowUp className="h-3 w-3" />)}
                          </button>
                        </TableHead>
                        <TableHead>
                          <button className="flex items-center gap-1 hover:text-foreground" onClick={() => handleSort('competition')}>
                            Hasil pencarian
                            {sortField === 'competition' && (sortDirection === 'desc' ? <ArrowDown className="h-3 w-3" /> : <ArrowUp className="h-3 w-3" />)}
                          </button>
                        </TableHead>
                        <TableHead>
                          <button className="flex items-center gap-1 hover:text-foreground" onClick={() => handleSort('difficulty')}>
                            Kesulitan (estimasi)
                            {sortField === 'difficulty' && (sortDirection === 'desc' ? <ArrowDown className="h-3 w-3" /> : <ArrowUp className="h-3 w-3" />)}
                          </button>
                        </TableHead>
                        <TableHead>Trend (estimasi)</TableHead>
                        <TableHead>
                          <button className="flex items-center gap-1 hover:text-foreground" onClick={() => handleSort('avgViews')}>
                            Rata-rata views teratas
                            {sortField === 'avgViews' && (sortDirection === 'desc' ? <ArrowDown className="h-3 w-3" /> : <ArrowUp className="h-3 w-3" />)}
                          </button>
                        </TableHead>
                        <TableHead>Video teratas</TableHead>
                        <TableHead className="min-w-[220px]">Olah riset</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {filteredAndSorted.map((k, i) => (
                        <motion.tr
                          key={`${k.keyword}-${i}`}
                          initial={{ opacity: 0 }}
                          animate={{ opacity: 1 }}
                          transition={{ delay: Math.min(i * 0.02, 0.5) }}
                          className="group"
                        >
                          <TableCell className="font-medium">{k.keyword}</TableCell>
                          <TableCell className="font-mono text-sm">{formatVolume(k.searchVolume)}</TableCell>
                          <TableCell className="font-mono text-sm text-muted-foreground">
                            {formatVolume(k.competition)}
                          </TableCell>
                          <TableCell>
                            <div className="flex items-center gap-2">
                              <Badge variant="outline" className={cn('border', DIFFICULTY_COLORS[difficultyBand(k.difficulty)])}>
                                {difficultyBand(k.difficulty)}
                              </Badge>
                              <span className={cn('font-display text-sm font-bold', getDifficultyColor(k.difficulty))}>
                                {k.difficulty}
                              </span>
                            </div>
                          </TableCell>
                          <TableCell>
                            <div className="flex items-center gap-1.5">
                              {getTrendIcon(k.trendDirection)}
                              <span className="text-xs capitalize text-muted-foreground">{k.trendDirection}</span>
                            </div>
                          </TableCell>
                          <TableCell className="font-mono text-sm text-muted-foreground">
                            {formatVolume(k.avgViews)}
                          </TableCell>
                          <TableCell className="max-w-[220px]">
                            {k.topVideoId ? (
                              <a
                                href={`https://www.youtube.com/watch?v=${k.topVideoId}`}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="line-clamp-2 text-xs text-muted-foreground hover:text-primary hover:underline"
                              >
                                {k.topVideoTitle || k.topVideoId}
                              </a>
                            ) : (
                              <span className="text-xs text-muted-foreground">—</span>
                            )}
                          </TableCell>
                          <TableCell className="align-top">
                            <ResearchActions item={toResearchItem(k)} />
                          </TableCell>
                        </motion.tr>
                      ))}
                    </TableBody>
                  </Table>
                </div>
              </Card>
              <p className="text-xs text-muted-foreground">
                * Estimasi volume = total views video teratas terkait dari YouTube, bukan volume
                pencarian resmi. Kesulitan &amp; trend adalah estimasi rumus lokal dari jumlah hasil
                pencarian dan views video terkait.
              </p>
            </div>
          </motion.div>
        ) : hasSearched && results.length === 0 ? (
          <motion.div key="empty-results" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
            <EmptyState
              icon={Search}
              title="Tidak ada ide kata kunci"
              description="Coba kata kunci awal lain atau ubah pengaturan negara/bahasa."
            />
          </motion.div>
        ) : (
          <motion.div key="empty" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
            <EmptyState
              icon={Search}
              title="Belum ada kata kunci dicari"
              description="Masukkan kata kunci awal di atas, pilih negara dan bahasa, lalu klik Cari untuk menemukan ide kata kunci."
            />
          </motion.div>
        )}
      </AnimatePresence>

      <JobQueue
        feature={RESEARCH_JOB_FEATURES}
        title="Hasil olah riset dari agen server"
      />
    </div>
  );
}
