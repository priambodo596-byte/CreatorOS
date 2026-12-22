'use client';

import { useState, useEffect, useCallback, useMemo } from 'react';
import { motion } from 'framer-motion';
import {
  Search,
  Hash,
  TrendingUp,
  TrendingDown,
  Minus,
  Eye,
  Target,
  Gauge,
  ArrowUpDown,
  RefreshCw,
  ExternalLink,
  Lightbulb,
} from 'lucide-react';
import { Card } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from '@/components/ui/tooltip';
import {
  PageHeader,
  EmptyState,
  ErrorState,
  LoadingState,
  SkeletonTable,
  formatNumber,
} from '@/components/dashboard/shared';
import { fetchKeywordSuggestions, type KeywordSuggestion } from '@/lib/youtube-research';
import { ResearchActions } from '@/components/research/research-actions';
import { JobQueue } from '@/components/ai-studio/job-queue';
import {
  RESEARCH_JOB_FEATURES,
  formatResearchFetchedAt,
  type ResearchItem,
} from '@/lib/research-processing';

type SortKey = 'searchVolume' | 'competition' | 'difficulty' | 'avgViews';

function getDifficultyColor(score: number): { color: string; bg: string; label: string } {
  if (score >= 70) return { color: 'text-destructive', bg: 'bg-destructive/10', label: 'Sulit' };
  if (score >= 40) return { color: 'text-warning', bg: 'bg-warning/10', label: 'Sedang' };
  return { color: 'text-success', bg: 'bg-success/10', label: 'Mudah' };
}

function getTrendIcon(trend: KeywordSuggestion['trend']) {
  if (trend === 'up') return <TrendingUp className="h-4 w-4 text-success" />;
  if (trend === 'down') return <TrendingDown className="h-4 w-4 text-destructive" />;
  return <Minus className="h-4 w-4 text-muted-foreground" />;
}

export default function KeywordResearchPage() {
  const [keyword, setKeyword] = useState('');
  const [region, setRegion] = useState<'ID' | 'US'>('ID');
  const [activeKeyword, setActiveKeyword] = useState('');
  const [suggestions, setSuggestions] = useState<KeywordSuggestion[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sortBy, setSortBy] = useState<SortKey>('searchVolume');
  const [hasSearched, setHasSearched] = useState(false);
  // Metadata hasil pencarian terakhir (seed/region/waktu ambil) supaya label
  // cakupan tidak berubah saat user mengganti filter setelah mencari.
  const [resultMeta, setResultMeta] = useState<{
    keyword: string;
    region: 'ID' | 'US';
    fetchedAt: string;
  } | null>(null);

  const handleSearch = useCallback(async () => {
    const trimmed = keyword.trim();
    if (!trimmed) return;

    setLoading(true);
    setError(null);
    setHasSearched(true);
    setActiveKeyword(trimmed);

    try {
      const result = await fetchKeywordSuggestions(trimmed, region);
      setSuggestions(result.suggestions);
      setResultMeta({ keyword: trimmed, region, fetchedAt: result.fetchedAt });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal mengambil data kata kunci');
      setSuggestions([]);
    } finally {
      setLoading(false);
    }
  }, [keyword, region]);

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Enter') handleSearch();
  };

  const sortedSuggestions = useMemo(() => {
    return [...suggestions].sort((a, b) => {
      switch (sortBy) {
        case 'competition': return b.competition - a.competition;
        case 'difficulty': return b.difficulty - a.difficulty;
        case 'avgViews': return b.avgViews - a.avgViews;
        case 'searchVolume':
        default: return b.searchVolume - a.searchVolume;
      }
    });
  }, [suggestions, sortBy]);

  // Aggregate stats for summary cards
  const summaryStats = useMemo(() => {
    if (sortedSuggestions.length === 0) {
      return { totalVolume: 0, avgDifficulty: 0, easyKeywords: 0, trendingUp: 0 };
    }
    const totalVolume = sortedSuggestions.reduce((s, k) => s + k.searchVolume, 0);
    const avgDifficulty = Math.round(
      sortedSuggestions.reduce((s, k) => s + k.difficulty, 0) / sortedSuggestions.length,
    );
    const easyKeywords = sortedSuggestions.filter((k) => k.difficulty < 40).length;
    const trendingUp = sortedSuggestions.filter((k) => k.trend === 'up').length;
    return { totalVolume, avgDifficulty, easyKeywords, trendingUp };
  }, [sortedSuggestions]);

  const scopeLabel = resultMeta
    ? `Keyword Research seed "${resultMeta.keyword}", region ${resultMeta.region} (volume/difficulty/trend = estimasi heuristik lokal)`
    : 'Keyword Research';

  const toResearchItem = (kw: KeywordSuggestion): ResearchItem => ({
    source: 'keyword',
    title: kw.keyword,
    metrics: {
      estimasi_volume_views_video_terkait: kw.searchVolume,
      kompetisi_jumlah_hasil_pencarian: kw.competition,
      difficulty_estimasi_heuristik_0_100: kw.difficulty,
      rata_rata_views_video_teratas: kw.avgViews,
      trend_estimasi_heuristik: kw.trend,
      ...(kw.topVideoTitle ? { video_teratas_terkait: kw.topVideoTitle } : {}),
    },
    description: kw.topVideoId
      ? `Keyword terkait seed "${resultMeta?.keyword ?? activeKeyword}". Video teratas terkait: ${kw.topVideoTitle} (https://www.youtube.com/watch?v=${kw.topVideoId})`
      : `Keyword terkait seed "${resultMeta?.keyword ?? activeKeyword}".`,
    tags: kw.relatedKeywords,
    fetchedAt: resultMeta?.fetchedAt ?? new Date().toISOString(),
    scopeLabel,
  });

  return (
    <div className="space-y-6 p-4 md:p-6 lg:p-8">
      <PageHeader
        title="Riset Kata Kunci"
        description="Saran keyword dari data YouTube asli. Search volume = total views video terkait (estimasi heuristik, bukan volume pencarian resmi); difficulty & trend juga rumus lokal dari kompetisi/views video terkait."
      />

      {/* Search Bar */}
      <Card className="p-5">
        <div className="flex flex-col gap-3 sm:flex-row">
          <div className="relative w-full min-w-0 sm:flex-1">
            <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              value={keyword}
              onChange={(e) => setKeyword(e.target.value)}
              onKeyDown={handleKeyDown}
              placeholder="Kata kunci (mis. 'pejuang rupiah', 'drama chat')…"
              className="pl-9"
            />
          </div>
          <Select value={region} onValueChange={(v) => setRegion(v as 'ID' | 'US')}>
            <SelectTrigger className="w-full sm:w-44" aria-label="Region">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="ID">Indonesia (ID)</SelectItem>
              <SelectItem value="US">United States (US)</SelectItem>
            </SelectContent>
          </Select>
          <Button onClick={handleSearch} disabled={loading || !keyword.trim()}>
            {loading ? (
              <RefreshCw className="mr-2 h-4 w-4 animate-spin" />
            ) : (
              <Search className="mr-2 h-4 w-4" />
            )}
            {loading ? 'Researching...' : 'Research'}
          </Button>
        </div>
      </Card>

      {/* States */}
      {loading && (
        <>
          <LoadingState message={`Meriset kata kunci "${activeKeyword}"…`} />
          <SkeletonTable rows={8} cols={6} />
        </>
      )}

      {!loading && error && (
        <ErrorState message={error} onRetry={handleSearch} />
      )}

      {!loading && !error && !hasSearched && (
        <EmptyState
          icon={Hash}
          title="Mulai riset kata kunci"
          description="Masukkan keyword untuk melihat istilah terkait. Volume/difficulty/trend adalah estimasi heuristik dari data video YouTube terkait, bukan metrik resmi."
        />
      )}

      {!loading && !error && hasSearched && sortedSuggestions.length === 0 && (
        <EmptyState
          icon={Hash}
          title="Tidak ada saran kata kunci"
          description="Try a different keyword or check your connection."
          action={
            <Button variant="outline" size="sm" onClick={handleSearch}>
              <RefreshCw className="mr-2 h-4 w-4" />
              Retry
            </Button>
          }
        />
      )}

      {/* Results */}
      {!loading && !error && sortedSuggestions.length > 0 && (
        <>
          {/* Summary Stats */}
          <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
            {[
              {
                label: 'Total Views Video Terkait (estimasi volume)',
                value: formatNumber(summaryStats.totalVolume),
                icon: Eye,
                color: 'text-primary',
                bg: 'bg-primary/10',
              },
              {
                label: 'Rata-rata Kesulitan (heuristik lokal)',
                value: `${summaryStats.avgDifficulty}/100`,
                icon: Gauge,
                color: 'text-warning',
                bg: 'bg-warning/10',
              },
              {
                label: 'Kata Kunci Mudah',
                value: summaryStats.easyKeywords,
                icon: Target,
                color: 'text-success',
                bg: 'bg-success/10',
              },
              {
                label: 'Sedang Naik',
                value: summaryStats.trendingUp,
                icon: TrendingUp,
                color: 'text-primary',
                bg: 'bg-primary/10',
              },
            ].map((stat, i) => (
              <motion.div
                key={stat.label}
                initial={{ opacity: 0, y: 20 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ delay: i * 0.1 }}
              >
                <Card className="transition-colors hover:border-primary/40 p-5">
                  <div className={`flex h-10 w-10 items-center justify-center rounded-xl ${stat.bg}`}>
                    <stat.icon className={`h-5 w-5 ${stat.color}`} />
                  </div>
                  <p className="mt-4 font-display text-2xl font-bold">{stat.value}</p>
                  <p className="text-sm text-muted-foreground">{stat.label}</p>
                </Card>
              </motion.div>
            ))}
          </div>

          {/* Sort Controls */}
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="min-w-0">
              <p className="text-sm text-muted-foreground">
                {sortedSuggestions.length} keyword suggestions (region {resultMeta?.region ?? region}) for{' '}
                <span className="font-medium text-foreground">&quot;{activeKeyword}&quot;</span>
              </p>
              <p className="text-xs text-muted-foreground">
                Cakupan: {scopeLabel}
                {resultMeta && <> · data diambil {formatResearchFetchedAt(resultMeta.fetchedAt)}</>}
              </p>
            </div>
            <Select value={sortBy} onValueChange={(v) => setSortBy(v as SortKey)}>
              <SelectTrigger className="w-full sm:w-44">
                <ArrowUpDown className="mr-2 h-4 w-4 text-muted-foreground" />
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="searchVolume">Est. Volume (views terkait)</SelectItem>
                <SelectItem value="competition">Kompetisi</SelectItem>
                <SelectItem value="difficulty">Difficulty (heuristik)</SelectItem>
                <SelectItem value="avgViews">Rata-rata Views</SelectItem>
              </SelectContent>
            </Select>
          </div>

          {/* Results cards (mobile <md) */}
          <div className="space-y-3 md:hidden">
            {sortedSuggestions.map((kw, i) => {
              const diff = getDifficultyColor(kw.difficulty);
              return (
                <Card key={`card-${kw.keyword}-${i}`} className="p-4">
                  <div className="flex items-start gap-2">
                    <Hash className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" />
                    <p className="min-w-0 flex-1 break-words text-sm font-medium">{kw.keyword}</p>
                    {getTrendIcon(kw.trend)}
                  </div>
                  {kw.relatedKeywords.length > 0 && (
                    <div className="mt-2 flex flex-wrap gap-1">
                      {kw.relatedKeywords.slice(0, 3).map((rel) => (
                        <Badge key={rel} variant="outline" className="text-xs">{rel}</Badge>
                      ))}
                    </div>
                  )}
                  <dl className="mt-3 grid grid-cols-2 gap-2 text-xs">
                    <div className="rounded-lg bg-muted/30 p-2">
                      <dt className="text-muted-foreground">Est. Volume (views terkait)</dt>
                      <dd className="mt-0.5 font-medium">{formatNumber(kw.searchVolume)}</dd>
                    </div>
                    <div className="rounded-lg bg-muted/30 p-2">
                      <dt className="text-muted-foreground">Kompetisi</dt>
                      <dd className="mt-0.5 font-medium">{formatNumber(kw.competition)}</dd>
                    </div>
                    <div className="rounded-lg bg-muted/30 p-2">
                      <dt className="text-muted-foreground">Difficulty (heuristik)</dt>
                      <dd className={`mt-0.5 font-medium ${diff.color}`}>{kw.difficulty} · {diff.label}</dd>
                    </div>
                    <div className="rounded-lg bg-muted/30 p-2">
                      <dt className="text-muted-foreground">Rata-rata Views</dt>
                      <dd className="mt-0.5 font-medium">{formatNumber(kw.avgViews)}</dd>
                    </div>
                  </dl>
                  {kw.topVideoId && (
                    <a
                      href={`https://www.youtube.com/watch?v=${kw.topVideoId}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="mt-3 flex items-center gap-1 text-xs text-muted-foreground hover:text-primary"
                    >
                      <span className="line-clamp-2 min-w-0">{kw.topVideoTitle}</span>
                      <ExternalLink className="h-3 w-3 shrink-0" />
                    </a>
                  )}
                  <div className="mt-3 border-t border-border/50 pt-3">
                    <ResearchActions item={toResearchItem(kw)} />
                  </div>
                </Card>
              );
            })}
          </div>

          {/* Results Table (md+) */}
          <Card className="hidden p-5 md:block">
            <div className="overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead className="min-w-[200px]">Keyword</TableHead>
                    <TableHead className="text-right">Est. Volume (views terkait)</TableHead>
                    <TableHead className="text-right">Kompetisi</TableHead>
                    <TableHead className="text-right">Difficulty (heuristik)</TableHead>
                    <TableHead className="text-right">Rata-rata Views</TableHead>
                    <TableHead className="text-center">Trend (heuristik)</TableHead>
                    <TableHead className="min-w-[200px]">Video Teratas</TableHead>
                    <TableHead className="min-w-[220px]">Olah riset</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {sortedSuggestions.map((kw, i) => {
                    const diff = getDifficultyColor(kw.difficulty);
                    return (
                      <motion.tr
                        key={`${kw.keyword}-${i}`}
                        initial={{ opacity: 0 }}
                        animate={{ opacity: 1 }}
                        transition={{ delay: i * 0.03 }}
                        className="border-b border-border/30 hover:bg-muted/20"
                      >
                        <TableCell className="font-medium">
                          <div className="flex items-start gap-2">
                            <Hash className="mt-0.5 h-3.5 w-3.5 shrink-0 text-muted-foreground" />
                            <span className="text-sm">{kw.keyword}</span>
                          </div>
                          {kw.relatedKeywords.length > 0 && (
                            <div className="mt-1 flex flex-wrap gap-1 pl-5">
                              {kw.relatedKeywords.slice(0, 3).map((rel) => (
                                <Badge key={rel} variant="outline" className="text-xs">
                                  {rel}
                                </Badge>
                              ))}
                            </div>
                          )}
                        </TableCell>
                        <TableCell className="text-right font-medium">
                          {formatNumber(kw.searchVolume)}
                        </TableCell>
                        <TableCell className="text-right text-muted-foreground">
                          {formatNumber(kw.competition)}
                        </TableCell>
                        <TableCell className="text-right">
                          <div className="flex items-center justify-end gap-2">
                            <div className="h-2 w-16 overflow-hidden rounded-full bg-muted/40">
                              <div
                                className={`h-full rounded-full ${diff.bg.replace('/10', '')}`}
                                style={{ width: `${kw.difficulty}%` }}
                              />
                            </div>
                            <span className={`text-xs font-medium ${diff.color}`}>
                              {diff.label}
                            </span>
                          </div>
                        </TableCell>
                        <TableCell className="text-right text-muted-foreground">
                          {formatNumber(kw.avgViews)}
                        </TableCell>
                        <TableCell className="text-center">
                          <TooltipProvider>
                            <Tooltip>
                              <TooltipTrigger>{getTrendIcon(kw.trend)}</TooltipTrigger>
                              <TooltipContent>
                                <span className="capitalize">{kw.trend}</span>
                              </TooltipContent>
                            </Tooltip>
                          </TooltipProvider>
                        </TableCell>
                        <TableCell>
                          {kw.topVideoId ? (
                            <a
                              href={`https://www.youtube.com/watch?v=${kw.topVideoId}`}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="flex items-center gap-1 text-xs text-muted-foreground hover:text-primary transition-colors"
                            >
                              <span className="truncate max-w-[180px]">{kw.topVideoTitle}</span>
                              <ExternalLink className="h-3 w-3 shrink-0" />
                            </a>
                          ) : (
                            <span className="text-xs text-muted-foreground">—</span>
                          )}
                        </TableCell>
                        <TableCell className="align-top">
                          <ResearchActions item={toResearchItem(kw)} />
                        </TableCell>
                      </motion.tr>
                    );
                  })}
                </TableBody>
              </Table>
            </div>
          </Card>

          {/* AI Insight */}
          <motion.div initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.3 }}>
            <Card className="p-5">
              <div className="mb-4 flex items-center gap-2">
                <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-primary text-primary-foreground">
                  <Lightbulb className="h-4 w-4 text-white" />
                </div>
                <h2 className="font-display text-lg font-semibold">Wawasan Kata Kunci</h2>
              </div>
              <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                {[
                  {
                    title: 'Best opportunity',
                    detail: summaryStats.easyKeywords > 0
                      ? `${summaryStats.easyKeywords} keywords have low difficulty (under 40). Target these first for quick wins.`
                      : 'All keywords have medium-to-high difficulty. Consider long-tail variations for better chances.',
                    icon: Target,
                    color: 'text-success',
                  },
                  {
                    title: 'Keyword trending (estimasi heuristik)',
                    detail: summaryStats.trendingUp > 0
                      ? `${summaryStats.trendingUp} keywords are trending up. Create content around these topics while momentum is building.`
                      : 'Belum ada kata kunci yang sedang naik. Pantau lagi nanti.',
                    icon: TrendingUp,
                    color: 'text-primary',
                  },
                ].map((insight, i) => (
                  <div key={i} className="rounded-xl border border-border bg-muted/40 p-4 hover:border-primary/30 transition-colors">
                    <insight.icon className={`mb-2 h-5 w-5 ${insight.color}`} />
                    <p className="text-sm font-medium">{insight.title}</p>
                    <p className="mt-1 text-xs text-muted-foreground">{insight.detail}</p>
                  </div>
                ))}
              </div>
            </Card>
          </motion.div>
        </>
      )}

      <JobQueue
        feature={RESEARCH_JOB_FEATURES}
        title="Hasil olah riset dari agen server"
      />
    </div>
  );
}
