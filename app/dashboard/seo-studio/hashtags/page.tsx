'use client';

import { useState, useCallback, useMemo } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import {
  Hash,
  Sparkles,
  Copy,
  Check,
  Loader2,
  Search,
  Filter,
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
import { cn } from '@/lib/utils';
import { useToast } from '@/hooks/use-toast';
import { generateHashtags, SEO_TEMPLATE_NOTE, type GeneratedHashtag } from '@/lib/seo-tools';
import { ApplyToDraftButton } from '@/components/seo-studio/apply-to-draft-button';

type RelevanceLevel = 'High' | 'Medium' | 'Low';

// Tags are derived locally from the entered words. There is no
// search-volume/competition data source, so none is displayed.
type Hashtag = GeneratedHashtag;

interface HashtagResult {
  hashtags: Hashtag[];
}

const RELEVANCE_COLORS: Record<RelevanceLevel, string> = {
  High: 'bg-primary/15 text-primary border-primary/30',
  Medium: 'bg-info/15 text-info border-info/30',
  Low: 'bg-muted text-muted-foreground border-border',
};

const RELEVANCE_FILTERS: Array<RelevanceLevel | 'All'> = ['All', 'High', 'Medium', 'Low'];


export default function HashtagGeneratorPage() {
  const { toast } = useToast();
  const [title, setTitle] = useState('');
  const [topic, setTopic] = useState('');
  const [niche, setNiche] = useState('');
  const [generating, setGenerating] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<HashtagResult | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [relevanceFilter, setRelevanceFilter] = useState<RelevanceLevel | 'All'>('All');
  const [selectedTags, setSelectedTags] = useState<Set<string>>(new Set());
  const [copiedAll, setCopiedAll] = useState(false);
  const [copiedSelected, setCopiedSelected] = useState(false);

  const filteredHashtags = useMemo(() => {
    if (!result) return [];
    return result.hashtags.filter((h) => {
      const matchesSearch = !searchQuery || h.tag.toLowerCase().includes(searchQuery.toLowerCase());
      const matchesRelevance = relevanceFilter === 'All' || h.relevance === relevanceFilter;
      return matchesSearch && matchesRelevance;
    });
  }, [result, searchQuery, relevanceFilter]);

  const groupedHashtags = useMemo(() => {
    const groups: Record<RelevanceLevel, Hashtag[]> = { High: [], Medium: [], Low: [] };
    filteredHashtags.forEach((h) => {
      groups[h.relevance].push(h);
    });
    return groups;
  }, [filteredHashtags]);

  const toggleSelect = useCallback((tag: string) => {
    setSelectedTags((prev) => {
      const next = new Set(prev);
      if (next.has(tag)) {
        next.delete(tag);
      } else {
        next.add(tag);
      }
      return next;
    });
  }, []);

  const handleGenerate = useCallback(async () => {
    if (!title.trim() || !topic.trim()) {
      toast({ title: 'Please enter a video title and topic', variant: 'destructive' });
      return;
    }
    setGenerating(true);
    setError(null);
    setResult(null);
    setSelectedTags(new Set());
    try {
      const data = await generateHashtags({
        title: title.trim(),
        topic: topic.trim(),
        niche: niche.trim(),
      });
      const hashtags: Hashtag[] = data.hashtags || [];
      setResult({ hashtags });
      toast({ title: 'Hashtags built from your words', description: `${hashtags.length} hashtags (local template, not AI)` });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unknown error';
      setError(msg);
      toast({ title: 'Generation failed', description: msg, variant: 'destructive' });
    } finally {
      setGenerating(false);
    }
  }, [title, topic, niche, toast]);

  const handleCopyAll = useCallback(async () => {
    if (!filteredHashtags.length) return;
    const text = filteredHashtags.map((h) => `#${h.tag}`).join(' ');
    await navigator.clipboard.writeText(text);
    setCopiedAll(true);
    setTimeout(() => setCopiedAll(false), 2000);
    toast({ title: 'All hashtags copied', description: `${filteredHashtags.length} hashtags` });
  }, [filteredHashtags, toast]);

  const handleCopySelected = useCallback(async () => {
    if (!selectedTags.size) {
      toast({ title: 'No hashtags selected', variant: 'destructive' });
      return;
    }
    const text = Array.from(selectedTags).map((t) => `#${t}`).join(' ');
    await navigator.clipboard.writeText(text);
    setCopiedSelected(true);
    setTimeout(() => setCopiedSelected(false), 2000);
    toast({ title: 'Selected hashtags copied', description: `${selectedTags.size} hashtags` });
  }, [selectedTags, toast]);

  return (
    <div className="space-y-6 p-4 md:p-6 lg:p-8">
      <PageHeader
        title="Generator Hashtag (Template)"
        description="Susun hashtag dari judul, topik, dan kata niche-mu. Data volume/kompetisi tidak tersedia, jadi tidak ditampilkan."
      />
      <p className="rounded-xl border border-border bg-muted/20 p-3 text-xs text-muted-foreground">{SEO_TEMPLATE_NOTE}</p>

      {/* Input form */}
      <Card className="bg-card border border-border shadow-xs p-5">
        <div className="space-y-4">
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
            <div>
              <Label htmlFor="hash-title" className="mb-2 block">Judul Video</Label>
              <Input
                id="hash-title"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="e.g. React Tutorial 2024"
              />
            </div>
            <div>
              <Label htmlFor="hash-topic" className="mb-2 block">Topic</Label>
              <Input
                id="hash-topic"
                value={topic}
                onChange={(e) => setTopic(e.target.value)}
                placeholder="e.g. Web development basics"
              />
            </div>
            <div>
              <Label htmlFor="hash-niche" className="mb-2 block">Niche</Label>
              <Input
                id="hash-niche"
                value={niche}
                onChange={(e) => setNiche(e.target.value)}
                placeholder="e.g. Technology, Education"
              />
            </div>
          </div>
          <Button
            onClick={handleGenerate}
            disabled={generating || !title.trim() || !topic.trim()}
            className="w-full sm:w-auto"
          >
            {generating ? (
              <>
                <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                Generating...
              </>
            ) : (
              <>
                <Sparkles className="mr-2 h-4 w-4" />
                Build Hashtags
              </>
            )}
          </Button>
        </div>
      </Card>

      {/* Results */}
      <AnimatePresence mode="wait">
        {generating ? (
          <motion.div key="loading" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
            <Card className="bg-card border border-border shadow-xs p-8">
              <div className="flex flex-col items-center justify-center text-center">
                <Loader2 className="h-10 w-10 animate-spin text-primary" />
                <p className="mt-4 text-sm font-medium">Building hashtags from your words...</p>
                <p className="mt-1 text-xs text-muted-foreground">
                  Deriving tags from your title, topic, and niche
                </p>
              </div>
            </Card>
          </motion.div>
        ) : error ? (
          <motion.div key="error" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
            <ErrorState message={error} onRetry={handleGenerate} />
          </motion.div>
        ) : result ? (
          <motion.div key="result" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
            <div className="space-y-4">
              {/* Toolbar */}
              <Card className="bg-card border border-border shadow-xs p-4">
                <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
                  <div className="flex items-center gap-2">
                    <Hash className="h-5 w-5 text-primary" />
                    <span className="font-display text-lg font-semibold">
                      {result.hashtags.length} Hashtags
                    </span>
                    {selectedTags.size > 0 && (
                      <Badge variant="secondary">{selectedTags.size} selected</Badge>
                    )}
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <ApplyToDraftButton
                      disabled={!filteredHashtags.length && !selectedTags.size}
                      getPayload={() => ({
                        title: title.trim() || undefined,
                        hashtags: selectedTags.size
                          ? Array.from(selectedTags)
                          : filteredHashtags.map((h) => h.tag),
                        source: 'seo-hashtags',
                      })}
                    />
                    <Button variant="outline" size="sm" onClick={handleCopyAll} disabled={!filteredHashtags.length}>
                      {copiedAll ? (
                        <>
                          <Check className="mr-2 h-3.5 w-3.5 text-success" />
                          Copied All!
                        </>
                      ) : (
                        <>
                          <Copy className="mr-2 h-3.5 w-3.5" />
                          Salin Semua
                        </>
                      )}
                    </Button>
                    <Button variant="outline" size="sm" onClick={handleCopySelected} disabled={!selectedTags.size}>
                      {copiedSelected ? (
                        <>
                          <Check className="mr-2 h-3.5 w-3.5 text-success" />
                          Copied!
                        </>
                      ) : (
                        <>
                          <Copy className="mr-2 h-3.5 w-3.5" />
                          Copy Selected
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
                      placeholder="Cari hashtag..."
                    />
                  </div>
                  <div className="flex min-w-0 items-center gap-2">
                    <Filter className="h-4 w-4 text-muted-foreground" />
                    <Select value={relevanceFilter} onValueChange={(v) => setRelevanceFilter(v as RelevanceLevel | 'All')}>
                      <SelectTrigger className="w-full min-w-0 sm:w-[170px]">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {RELEVANCE_FILTERS.map((f) => (
                          <SelectItem key={f} value={f}>
                            {f === 'All' ? 'All Relevance' : `${f} Relevance`}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                </div>
              </Card>

              {/* Hashtag groups */}
              {(['High', 'Medium', 'Low'] as RelevanceLevel[]).map((relevance) => {
                const tags = groupedHashtags[relevance];
                if (!tags.length) return null;
                return (
                  <Card key={relevance} className="bg-card border border-border shadow-xs p-5">
                    <div className="mb-3 flex flex-wrap items-center gap-2">
                      <Badge variant="outline" className={cn('gap-1 border', RELEVANCE_COLORS[relevance])}>
                        <Target className="h-3 w-3" />
                        {relevance} Relevance
                      </Badge>
                      <span className="text-xs text-muted-foreground">{tags.length} hashtags</span>
                    </div>
                    <div className="space-y-2">
                      {tags.map((h, i) => {
                        const isSelected = selectedTags.has(h.tag);
                        return (
                          <motion.div
                            key={`${h.tag}-${i}`}
                            initial={{ opacity: 0, y: 10 }}
                            animate={{ opacity: 1, y: 0 }}
                            transition={{ delay: i * 0.02 }}
                          >
                            <div
                              className={cn(
                                'flex items-center gap-3 rounded-xl border p-3 transition-colors cursor-pointer',
                                isSelected
                                  ? 'border-primary/50 bg-primary/5'
                                  : 'border-border transition-colors hover:border-muted-foreground/40'
                              )}
                              onClick={() => toggleSelect(h.tag)}
                            >
                              <div
                                className={cn(
                                  'flex h-5 w-5 shrink-0 items-center justify-center rounded border',
                                  isSelected
                                    ? 'border-primary bg-primary text-primary-foreground'
                                    : 'border-muted-foreground/30'
                                )}
                              >
                                {isSelected && <Check className="h-3 w-3" />}
                              </div>
                              <span className="min-w-0 flex-1 truncate text-sm font-medium">
                                #{h.tag}
                              </span>
                              <Badge variant="outline" className="shrink-0 text-xs">
                                from {h.source}
                              </Badge>
                            </div>
                          </motion.div>
                        );
                      })}
                    </div>
                  </Card>
                );
              })}

              {filteredHashtags.length === 0 && (
                <EmptyState
                  icon={Search}
                  title="Tidak ada hashtag yang cocok dengan filter"
                  description="Coba ubah pencarian atau filter relevansi."
                />
              )}
            </div>
          </motion.div>
        ) : (
          <motion.div key="empty" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
            <EmptyState
              icon={Hash}
              title="Belum ada hashtag"
              description="Masukkan judul video, topik, dan niche di atas, lalu klik Susun Hashtag. Tag diturunkan lokal dari kata-kata itu."
            />
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
